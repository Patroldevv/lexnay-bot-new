import { randomBytes, randomUUID } from "node:crypto";
import { and, asc, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import {
  ButtonStyle, EmbedBuilder, MessageFlags, PermissionFlagsBits as P, ShardClientUtil, WebhookType,
  type ButtonInteraction, type Guild, type GuildMember, type StringSelectMenuInteraction, type User
} from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { db } from "../database/index.js";
import {
  managerAlertActions as actions, managerAlertDeliveries as deliveries, managerAlertIncidents as incidents,
  managerAlertState as states, moderationCaseLogs, moderationCases, protectionSettings
} from "../database/schema/index.js";
import { emojiler, emojiMention, type LexnayEmoji } from "../emojiler.js";
import { logProtectionEvent, safeLogText } from "./guildLogDelivery.js";
import { logger } from "./logger.js";
import { isOwner } from "./ownerOnly.js";
import { acquireProtectionAction } from "./protectionActionLock.js";

const prefix = "lexnay-alert";
const hour = 3_600_000;
const day = 24 * hour;
const durationOptions: readonly number[] = [60, 600, 3600, 86400, 604800];
const durationNames = ["1 dakika", "10 dakika", "1 saat", "1 gün", "7 gün"];
const jobs = new Map<string, Promise<void>>();
const recipients = new Map<string, { ids: string[]; expiresAt: number }>();
const interactionWork = new Set<string>();
let lastPrune = 0;
let sweepRunning = false;
type Incident = typeof incidents.$inferSelect;
type Delivery = typeof deliveries.$inferSelect;
type AlertAction = typeof actions.$inferSelect;
type AlertInteraction = ButtonInteraction | StringSelectMenuInteraction;

export type ManagerAlertEvent = {
  channelId: string;
  targetId?: string | null;
  targetName: string;
  webhookId?: string | null;
  reason: string;
  content?: string;
  outcome: string;
};

type AlertRequest = {
  token: string; revision: number; userId: string; channelId: string; messageId: string;
  action: string; incidentId: string; seconds?: number | undefined;
};

export function isManagerAlertComponent(customId: string): boolean {
  return customId.startsWith(prefix + ":");
}

export function isAlertAdministrator(member: GuildMember): boolean {
  return !member.user.bot && (member.id === member.guild.ownerId || member.permissions.has(P.Administrator));
}

export async function requireAlertAdministrator(guild: Guild, userId: string): Promise<GuildMember> {
  await guild.fetch();
  await guild.roles.fetch();
  const member = await guild.members.fetch({ user: userId, force: true, cache: false });
  if (!isAlertAdministrator(member)) throw new Error("Bu işlem için sunucu sahibi veya Yönetici yetkili olmalısın.");
  return member;
}

async function settings(guildId: string) {
  const [row] = await db.select({ enabled: protectionSettings.managerAlertsEnabled,
    cooldown: protectionSettings.managerAlertCooldownSeconds, generation: protectionSettings.managerAlertGeneration }).from(protectionSettings).where(eq(protectionSettings.guildId, guildId));
  return { enabled: Boolean(row?.enabled), cooldown: Math.min(3600, Math.max(30, row?.cooldown ?? 120)) * 1000, generation: row?.generation ?? 0 };
}

export async function managerAlertStatus(guildId: string): Promise<string> {
  const [state] = await db.select().from(states).where(eq(states.guildId, guildId));
  if (!state?.lastSentAt) return "Henüz bildirim gönderilmedi.";
  return `<t:${Math.floor(state.lastSentAt / 1000)}:R> • ${state.sent} gönderildi / ${state.failed} ulaştırılamadı` +
    (state.note ? "\n" + state.note : "");
}

export async function clearManagerAlerts(guildId: string): Promise<void> {
  recipients.delete(guildId);
  await db.update(incidents).set({ notifiedCount: sql`${incidents.count}` }).where(eq(incidents.guildId, guildId));
  await db.delete(deliveries).where(eq(deliveries.guildId, guildId));
}

export async function recordManagerAlert(guild: Guild, event: ManagerAlertEvent): Promise<void> {
  try {
    const config = await settings(guild.id);
    if (!config.enabled) return;
    const now = Date.now();
    const bucket = [guild.id, config.generation, event.channelId, event.targetId ?? "", event.webhookId ?? "", Math.floor(now / 300_000)].join(":");
    const [existing] = await db.select({ id: incidents.id }).from(incidents).where(eq(incidents.bucket, bucket));
    if (!existing) {
      const [local] = await db.select({ count: sql<number>`count(*)` }).from(incidents).where(eq(incidents.guildId, guild.id));
      const [total] = await db.select({ count: sql<number>`count(*)` }).from(incidents);
      if ((local?.count ?? 0) >= 250 || (total?.count ?? 0) >= 10_000) {
        await db.insert(states).values({ guildId: guild.id, note: "Yoğunluk sınırı: bazı yeni olayların DM ayrıntıları kaydedilemedi. Koruma işlemleri devam ediyor." })
          .onConflictDoUpdate({ target: states.guildId, set: { note: "Yoğunluk sınırı: bazı yeni olayların DM ayrıntıları kaydedilemedi. Koruma işlemleri devam ediyor." } });
        return;
      }
    }
    await db.insert(incidents).values({ id: randomBytes(8).toString("hex"), bucket, generation: config.generation, guildId: guild.id,
      channelId: event.channelId, targetId: event.targetId ?? null, targetName: event.targetName.slice(0, 100),
      webhookId: event.webhookId ?? null, reason: event.reason.slice(0, 400), content: (event.content ?? "").slice(0, 600),
      outcome: event.outcome.slice(0, 600), createdAt: now, updatedAt: now })
      .onConflictDoUpdate({ target: incidents.bucket, set: { count: sql`${incidents.count} + 1`, updatedAt: now,
        reason: event.reason.slice(0, 400), content: (event.content ?? "").slice(0, 600), outcome: event.outcome.slice(0, 600) } });
    startDelivery(guild);
  } catch (error) { logger.error("Yönetici bildirimi kaydedilemedi.", error); }
}

function startDelivery(guild: Guild): void {
  if (jobs.has(guild.id) || jobs.size >= 4) return;
  const task = deliverPending(guild).catch((error) => logger.error("Yönetici DM bildirimi gönderilemedi.", error))
    .finally(() => { jobs.delete(guild.id); });
  jobs.set(guild.id, task);
}

export async function flushManagerAlerts(): Promise<void> {
  await Promise.all([...jobs.values()]);
}

export async function sweepManagerAlerts(client: LexnayClient): Promise<void> {
  if (sweepRunning) return;
  sweepRunning = true;
  try { await runSweep(client); }
  finally { sweepRunning = false; }
}

async function runSweep(client: LexnayClient): Promise<void> {
  const now = Date.now();
  if (now - lastPrune > 300_000) {
    lastPrune = now;
    await db.delete(deliveries).where(lt(deliveries.expiresAt, now));
    await db.delete(incidents).where(lt(incidents.updatedAt, now - day));
    await db.delete(actions).where(lt(actions.createdAt, now - day));
    for (const [id, value] of recipients) if (value.expiresAt <= now) recipients.delete(id);
  }
  const guildIds = [...client.guilds.cache.keys()];
  const unfinished = guildIds.length ? await db.select().from(actions).where(and(inArray(actions.guildId, guildIds),
    eq(actions.status, "pending"), lt(actions.createdAt, now - 120_000))).limit(50) : [];
  for (const operation of unfinished) {
    const guild = client.guilds.cache.get(operation.guildId);
    if (guild) await reconcileOperation(guild, operation);
  }
  const pending = await db.selectDistinct({ guildId: incidents.guildId }).from(incidents)
    .innerJoin(protectionSettings, eq(incidents.guildId, protectionSettings.guildId))
    .leftJoin(states, eq(incidents.guildId, states.guildId))
    .where(and(eq(protectionSettings.managerAlertsEnabled, true), eq(incidents.generation, protectionSettings.managerAlertGeneration),
      gt(incidents.count, incidents.notifiedCount), gt(incidents.updatedAt, now - hour),
      sql`coalesce(${states.lastSentAt}, 0) < ${now} - ${protectionSettings.managerAlertCooldownSeconds} * 1000`));
  for (const { guildId } of pending) {
    const guild = client.guilds.cache.get(guildId);
    if (guild) startDelivery(guild);
  }
}

async function reconcileOperation(guild: Guild, operation: AlertAction): Promise<void> {
  const release = acquireProtectionAction(guild.id, operation.targetId, operation.kind);
  if (!release) return;
  try {
    let observed = "Hedefin güncel durumuna erişilemedi.";
    if (operation.kind === "timeout") {
      const member = await guild.members.fetch({ user: operation.targetId, force: true, cache: false }).catch(() => null);
      if (member) observed = (member.communicationDisabledUntilTimestamp ?? 0) > Date.now()
        ? "Hedefte aktif timeout var." : "Hedefte aktif timeout yok.";
    } else {
      const [incident] = await db.select().from(incidents).where(eq(incidents.id, operation.incidentId));
      const channel = incident ? await guild.channels.fetch(incident.channelId).catch(() => null) : null;
      const parent = channel?.isThread() ? channel.parent : channel;
      const hooks = parent && "fetchWebhooks" in parent ? await parent.fetchWebhooks().catch(() => null) : null;
      if (hooks) observed = hooks.has(operation.targetId) ? "Webhook hâlâ mevcut." : "Webhook artık mevcut değil.";
    }
    const result = "Önceki müdahalenin yanıtı kaydedilemedi. " + observed + " Aynı olaydan tekrar işlem yapılmadı; gerekirse sunucudan müdahale et.";
    await db.update(actions).set({ status: "uncertain", result }).where(and(eq(actions.id, operation.id), eq(actions.status, "pending")));
    await logProtectionEvent(guild, "Yarım Kalan DM Müdahalesi", [
      { name: "İsteği Başlatan", value: `<@${operation.actorId}>` }, { name: "Kontrol Sonucu", value: result }
    ]);
  } finally { release(); }
}

async function recipientIds(guild: Guild): Promise<{ ids: string[]; note: string }> {
  const cached = recipients.get(guild.id);
  if (cached && cached.expiresAt > Date.now()) return { ids: cached.ids, note: "" };
  const ids = new Set<string>([guild.ownerId]);
  try {
    await guild.roles.fetch();
    let after: string | undefined;
    for (;;) {
      const page = await guild.members.list({ limit: 1000, ...(after ? { after } : {}), cache: false });
      for (const member of page.values()) if (isAlertAdministrator(member)) ids.add(member.id);
      const last = page.lastKey();
      if (page.size < 1000 || !last || last === after) break;
      after = last;
    }
    if (recipients.size >= 2000) recipients.delete(recipients.keys().next().value!);
    recipients.set(guild.id, { ids: [...ids], expiresAt: Date.now() + 300_000 });
    return { ids: [...ids], note: "" };
  } catch {
    for (const member of guild.members.cache.values()) if (isAlertAdministrator(member)) ids.add(member.id);
    return { ids: [...ids], note: "Üye listesi tam alınamadı; bilinen yöneticiler denendi. Server Members Intent ve erişimi kontrol edin." };
  }
}

async function deliverPending(guild: Guild): Promise<void> {
  const config = await settings(guild.id);
  if (!config.enabled) return;
  const now = Date.now();
  const batch = await db.select().from(incidents).where(and(eq(incidents.guildId, guild.id),
    eq(incidents.generation, config.generation), gt(incidents.count, incidents.notifiedCount), gt(incidents.updatedAt, now - hour))).orderBy(asc(incidents.updatedAt)).limit(25);
  if (!batch.length) return;
  await db.insert(states).values({ guildId: guild.id }).onConflictDoNothing();
  // Claim the notification interval before any network calls, including across processes.
  const claimed = await db.update(states).set({ lastSentAt: now }).where(and(eq(states.guildId, guild.id),
    lt(states.lastSentAt, now - config.cooldown))).returning({ id: states.guildId });
  if (!claimed.length) return;
  const audience = await recipientIds(guild);
  await guild.fetch();
  await guild.roles.fetch();
  let sent = 0;
  let failed = 0;
  for (const userId of audience.ids) {
    const currentSettings = await settings(guild.id);
    if (!currentSettings.enabled || currentSettings.generation !== config.generation) break;
    // A revoked role or a departed administrator must not receive queued evidence.
    const member = await guild.members.fetch({ user: userId, force: true, cache: false }).catch(() => null);
    if (!member || !isAlertAdministrator(member)) continue;
    const delivery: Delivery = { id: randomBytes(8).toString("hex"), generation: config.generation, guildId: guild.id, userId,
      channelId: null, messageId: null, incidentIds: batch.map((item) => item.id), revision: 0,
      view: "view", selectedId: batch[0]!.id, seconds: null, expiresAt: Date.now() + hour };
    await db.insert(deliveries).values(delivery);
    try {
      const payload = await buildAlertView(guild, member.user, delivery, batch[0]!, "view");
      const message = await member.user.send(payload as never);
      await db.update(deliveries).set({ channelId: message.channelId, messageId: message.id, expiresAt: Date.now() + hour })
        .where(eq(deliveries.id, delivery.id));
      sent++;
    } catch {
      failed++;
      await db.delete(deliveries).where(eq(deliveries.id, delivery.id));
    }
  }
  for (const item of batch) await db.update(incidents).set({ notifiedCount: item.count }).where(eq(incidents.id, item.id));
  await db.update(states).set({ sent, failed, note: audience.note || (failed ? "DM kapalı veya Discord gönderime izin vermedi." : "") }).where(eq(states.guildId, guild.id));
  if (failed || audience.note) await logProtectionEvent(guild, "Yönetici Bildirimi Teslim Durumu", [
    { name: "Gönderildi / Ulaştırılamadı", value: sent + " / " + failed },
    { name: "Bilgi", value: audience.note || "Bazı yöneticilere DM ulaştırılamadı. Koruma işlemleri çalışmaya devam ediyor." }
  ]);
}

export async function sendManagerAlertTest(guild: Guild, user: User): Promise<void> {
  await requireAlertAdministrator(guild, user.id);
  const embed = notice(user, "Test Bildirimi", "**" + safeLogText(guild.name, 100) + "** için yönetici bildirimleri bu DM'ye ulaşabiliyor.\nBu bir testtir; ceza uygulanmadı.", true);
  try { await user.send({ embeds: [embed], allowedMentions: { parse: [] } }); }
  catch { throw new Error("Test DM'si gönderilemedi. Sunucu üyelerinden özel mesajlara izin verdiğini kontrol et."); }
}

function notice(user: User, title: string, description: string, success = false): EmbedBuilder {
  return new EmbedBuilder().setColor(success ? 0x2ecc71 : 0xe74c3c)
    .setTitle(emojiMention(success ? emojiler.common.approve : emojiler.protection.warning) + " " + title)
    .setDescription(description).setFooter({ text: user.username, iconURL: user.displayAvatarURL({ size: 128 }) }).setTimestamp();
}

function componentId(delivery: Delivery, incident: Incident, action: string, seconds?: number): string {
  return [prefix, action, delivery.id, delivery.revision, incident.id, ...(seconds === undefined ? [] : [seconds])].join(":");
}

async function buildAlertView(guild: Guild, user: User, delivery: Delivery, incident: Incident, mode: string, seconds?: number, result?: string) {
  const known = await db.select().from(incidents).where(and(eq(incidents.guildId, guild.id), inArray(incidents.id, delivery.incidentIds)));
  const actionRows = await db.select().from(actions).where(and(eq(actions.incidentId, incident.id), ne(actions.status, "failed")));
  const timeoutDone = actionRows.some((item) => item.kind === "timeout");
  const webhookDone = actionRows.some((item) => item.kind === "webhook");
  const embed = new EmbedBuilder().setColor(0xe74c3c).setTitle(emojiMention(emojiler.protection.shield) + " Koruma Bildirimi")
    .setAuthor({ name: guild.name.slice(0, 100), ...(guild.iconURL() ? { iconURL: guild.iconURL({ size: 128 })! } : {}) })
    .setDescription("**" + safeLogText(incident.reason, 400) + "**")
    .addFields(
      { name: "Kaynak", value: incident.targetId ? `<@${incident.targetId}> • ${safeLogText(incident.targetName, 100)}\n\`${incident.targetId}\`` : "Webhook • " + safeLogText(incident.targetName, 100), inline: false },
      { name: "Kanal", value: `<#${incident.channelId}>`, inline: true },
      { name: "Tespit", value: String(incident.count) + " ihlal", inline: true },
      { name: "Son Görülme", value: `<t:${Math.floor(incident.updatedAt / 1000)}:R>`, inline: true },
      { name: "Koruma Sonucu", value: safeLogText(incident.outcome, 600) || "İhlal kaydedildi." }
    );
  if (incident.webhookId) embed.addFields({ name: "Webhook", value: "`" + incident.webhookId + "`" + (!incident.targetId ? "\nMesajı gönderen kullanıcı doğrulanamadı." : "\nKullanıcı, webhook denetim kaydından doğrulandı.") });
  if (incident.content) embed.addFields({ name: "Son İçerik", value: safeLogText(incident.content, 900) });
  for (const item of actionRows) embed.addFields({ name: item.kind === "timeout" ? "Timeout İşlemi" : "Webhook Müdahalesi",
    value: `<@${item.actorId}> • ` + safeLogText(item.result || "İşlem kontrol ediliyor.", 500) });
  if (result && !actionRows.some((item) => item.result === result)) embed.addFields({ name: "İşlem Sonucu", value: result.slice(0, 1000) });
  embed.setFooter({ text: user.username + " • " + known.length + " olay • Müdahale: 1 saat", iconURL: user.displayAvatarURL({ size: 128 }) })
    .setTimestamp(incident.updatedAt);
  const button = (action: string, label: string, emoji: LexnayEmoji, style = ButtonStyle.Secondary, value?: number) =>
    ({ type: 2, style, label, emoji, custom_id: componentId(delivery, incident, action, value) });
  const rows: Array<{ type: number; components: object[] }> = [];
  if (known.length > 1) rows.push({ type: 1, components: [{ type: 3, custom_id: componentId(delivery, incident, "select"),
    placeholder: "Bildirilen olaylar (" + known.length + ")", options: known.map((item) => ({ label: (item.targetName + " • " + item.reason).slice(0, 100),
      value: item.id, description: item.count + " ihlal • " + (item.webhookId ? "Webhook" : "Kullanıcı"), default: item.id === incident.id })) }] });
  if (mode === "intervene" && incident.targetId && !timeoutDone) rows.push({ type: 1, components: [{ type: 3,
    custom_id: componentId(delivery, incident, "duration"), placeholder: "Timeout süresi seç", options: durationOptions.map((value, index) =>
      ({ label: durationNames[index], value: String(value), emoji: emojiler.common.time })) }] });
  if (mode === "confirm-timeout") {
    embed.addFields({ name: "Onay", value: `<@${incident.targetId}> için **${durationNames[durationOptions.indexOf(seconds ?? 0)]}** timeout uygulansın mı?` });
    rows.push({ type: 1, components: [button("timeout", "Timeout Onayla", emojiler.common.approve, ButtonStyle.Danger, seconds), button("view", "Vazgeç", emojiler.common.reject)] });
  } else if (mode === "confirm-webhook") {
    embed.addFields({ name: "Onay", value: "Bu olaydaki webhook kalıcı olarak silinsin mi?" });
    rows.push({ type: 1, components: [button("webhook", "Silmeyi Onayla", emojiler.common.reject, ButtonStyle.Danger), button("view", "Vazgeç", emojiler.common.list)] });
  } else {
    const controls: object[] = [];
    if (mode === "view" && ((incident.targetId && !timeoutDone) || (incident.webhookId && !webhookDone))) controls.push(button("intervene", "Müdahale Et", emojiler.protection.shield, ButtonStyle.Primary));
    if (mode === "intervene" && incident.webhookId && !webhookDone) controls.push(button("confirm-webhook", "Webhook'u Sil", emojiler.common.reject, ButtonStyle.Danger));
    controls.push(button("view", mode === "intervene" ? "Geri" : "Yenile", emojiler.common.refresh), button("close", "Kapat", emojiler.common.reject));
    controls.push({ type: 2, style: ButtonStyle.Link, label: "Kanala Git", emoji: emojiler.common.channel,
      url: `https://discord.com/channels/${guild.id}/${incident.channelId}` });
    rows.push({ type: 1, components: controls });
  }
  return { embeds: [embed.toJSON()], components: rows, allowedMentions: { parse: [] as never[] } };
}

export async function handleManagerAlertComponent(interaction: AlertInteraction, client: LexnayClient): Promise<void> {
  const [, action, token, revision, incidentId, seconds] = interaction.customId.split(":");
  const [delivery] = token ? await db.select().from(deliveries).where(eq(deliveries.id, token)) : [];
  if (!delivery || interaction.guildId || delivery.userId !== interaction.user.id || delivery.messageId !== interaction.message.id || delivery.channelId !== interaction.channelId ||
      delivery.expiresAt <= Date.now() || delivery.revision !== Number(revision) || interactionWork.has(delivery.id)) {
    await interaction.reply({ embeds: [notice(interaction.user, "Bildirim Kullanılamıyor", "Bu bildirim sana ait değil veya artık geçerli değil.")], flags: MessageFlags.Ephemeral });
    return;
  }
  interactionWork.add(delivery.id);
  try {
    await interaction.update({ embeds: [notice(interaction.user, "Yönetici Bildirimi", "Yetkiler ve olay kontrol ediliyor...", true)], components: [] });
    const request: AlertRequest = { token: delivery.id, revision: Number(revision), userId: interaction.user.id,
      channelId: interaction.channelId, messageId: interaction.message.id, action: action ?? "", incidentId: incidentId ?? "", seconds: seconds ? Number(seconds) : undefined };
    if (action === "select" && interaction.isStringSelectMenu()) request.incidentId = interaction.values[0] ?? "";
    if (action === "duration" && interaction.isStringSelectMenu()) request.seconds = Number(interaction.values[0]);
    let payload: Awaited<ReturnType<typeof executeManagerAlertRequest>>;
    if (client.guilds.cache.has(delivery.guildId)) payload = await executeManagerAlertRequest(client, request);
    else if (client.shard) {
      // DMs arrive on shard 0; execute against the shard that owns this guild.
      payload = await client.shard.broadcastEval(async (shardClient, context) => {
        const api = await import(context.moduleUrl);
        return api.executeManagerAlertRequest(shardClient, context.request);
      }, { shard: ShardClientUtil.shardIdForGuildId(delivery.guildId, client.shard.count), context: { moduleUrl: import.meta.url, request } });
    } else throw new Error("Bot bu sunucuya şu anda erişemiyor.");
    await interaction.editReply(payload as never);
  } catch (error) {
    await interaction.editReply({ embeds: [notice(interaction.user, "İşlem Uygulanamadı", safeLogText(error instanceof Error ? error.message : "İşlem tamamlanamadı.", 1800))], components: [] });
  } finally { interactionWork.delete(delivery.id); }
}

export async function executeManagerAlertRequest(client: LexnayClient, request: AlertRequest) {
  const [delivery] = await db.select().from(deliveries).where(eq(deliveries.id, request.token));
  if (!delivery || delivery.userId !== request.userId || delivery.channelId !== request.channelId || delivery.messageId !== request.messageId ||
      delivery.expiresAt <= Date.now() || !delivery.incidentIds.includes(request.incidentId)) throw new Error("Bildirim geçersiz veya bir saatlik müdahale süresi doldu.");
  const guild = client.guilds.cache.get(delivery.guildId);
  if (!guild) throw new Error("Bot sunucuya erişemiyor.");
  const actor = await requireAlertAdministrator(guild, request.userId);
  const currentSettings = await settings(guild.id);
  if (!currentSettings.enabled || currentSettings.generation !== delivery.generation) throw new Error("Yönetici bildirimleri kapatıldı veya yeniden açıldı. Bu eski DM'den müdahale edilemez.");
  const [incident] = await db.select().from(incidents).where(and(eq(incidents.id, request.incidentId), eq(incidents.guildId, guild.id)));
  if (!incident) throw new Error("Olay kaydı bulunamadı.");
  const claimed = await db.update(deliveries).set({ revision: sql`${deliveries.revision} + 1` })
    .where(and(eq(deliveries.id, delivery.id), eq(deliveries.revision, request.revision))).returning();
  if (!claimed.length) throw new Error("Bildirim değişti veya başka bir işlem sürüyor. Güncel bildirimi kullan.");
  const current = claimed[0]!;
  if (request.action === "close") {
    await db.delete(deliveries).where(eq(deliveries.id, current.id));
    return { embeds: [notice(actor.user, "Bildirim Kapatıldı", "Bu DM'nin müdahale butonları kapatıldı. Yeni saldırı bildirimleri gelmeye devam eder.", true).toJSON()], components: [], allowedMentions: { parse: [] as never[] } };
  }
  let mode = "view";
  let result: string | undefined;
  try {
    if (["timeout", "duration", "webhook", "confirm-webhook"].includes(request.action) && delivery.selectedId !== incident.id) throw new Error("Önce bu olayı seçmelisin.");
    if (request.action === "duration" || request.action === "timeout") {
      if (!durationOptions.includes(request.seconds ?? 0) || !incident.targetId) throw new Error("Geçersiz timeout süresi veya doğrulanmamış kullanıcı.");
      if (request.action === "duration") {
        if (delivery.view !== "intervene") throw new Error("Önce Müdahale Et bölümünü açmalısın.");
        mode = "confirm-timeout";
      } else {
        if (delivery.view !== "confirm-timeout" || delivery.seconds !== request.seconds) throw new Error("Önce süreyi seçip timeout işlemini onaylamalısın.");
        result = await intervene(guild, actor, incident, "timeout", request.seconds!);
      }
    } else if (request.action === "webhook") {
      if (delivery.view !== "confirm-webhook") throw new Error("Önce webhook silme işlemini onaylamalısın.");
      result = await intervene(guild, actor, incident, "webhook");
    } else if (request.action === "intervene" || request.action === "confirm-webhook") {
      if (request.action === "confirm-webhook" && (delivery.view !== "intervene" || !incident.webhookId)) throw new Error("Önce webhook müdahalesini açmalısın.");
      mode = request.action;
    }
    else if (!["select", "view"].includes(request.action)) throw new Error("Geçersiz müdahale işlemi.");
  } catch (error) { result = safeLogText(error instanceof Error ? error.message : "İşlem tamamlanamadı.", 900); }
  await db.update(deliveries).set({ view: mode, selectedId: incident.id, seconds: mode === "confirm-timeout" ? request.seconds! : null })
    .where(eq(deliveries.id, current.id));
  return buildAlertView(guild, actor.user, current, incident, mode, request.seconds, result);
}

async function intervene(guild: Guild, actor: GuildMember, incident: Incident, kind: "timeout" | "webhook", seconds = 0): Promise<string> {
  const targetId = kind === "timeout" ? incident.targetId : incident.webhookId;
  if (!targetId) throw new Error("Bu olay için doğrulanmış bir hedef yok.");
  const release = acquireProtectionAction(guild.id, targetId, kind);
  if (!release) throw new Error("Bu hedef için başka bir koruma işlemi veya yönetici müdahalesi sürüyor.");
  try {
    const [previous] = await db.select().from(actions).where(and(eq(actions.incidentId, incident.id), eq(actions.kind, kind), ne(actions.status, "failed")));
    if (previous) return previous.result || "Bu olay için işlem daha önce başlatıldı; tekrar uygulanmadı.";
    const bot = await guild.members.fetchMe({ force: true });
    let apply: () => Promise<unknown>;
    let until: number | null = null;
    let target: GuildMember | null = null;
    if (kind === "timeout") {
      target = await guild.members.fetch({ user: targetId, force: true, cache: false });
      if (!actor.permissions.has(P.ModerateMembers) || !bot.permissions.has(P.ModerateMembers)) throw new Error("Yetkilinin veya botun Üyeleri Zaman Aşımına Uğrat yetkisi yok.");
      if (targetId === actor.id || targetId === guild.ownerId || target.user.bot || isOwner(targetId) || target.permissions.has(P.Administrator)) throw new Error("Bu kullanıcıya timeout uygulanamaz.");
      if ((actor.id !== guild.ownerId && actor.roles.highest.comparePositionTo(target.roles.highest) <= 0) || bot.roles.highest.comparePositionTo(target.roles.highest) <= 0) throw new Error("Hedefin rolü yetkilinin veya botun rolünden yüksek ya da eşit.");
      until = Date.now() + seconds * 1000;
      if ((target.communicationDisabledUntilTimestamp ?? 0) >= until - 1000) return "Kullanıcının mevcut timeout süresi zaten seçilen süreden uzun veya eşit. Değiştirilmedi.";
      const member = target;
      const end = until;
      apply = () => member.edit({ communicationDisabledUntil: new Date(end), reason: `Lexnay yönetici DM müdahalesi | Yetkili: ${actor.id} | Olay: ${incident.id}` });
    } else {
      const channel = await guild.channels.fetch(incident.channelId);
      const parent = channel?.isThread() ? channel.parent : channel;
      if (!parent || !parent.permissionsFor(actor)?.has(P.ManageWebhooks) || !parent.permissionsFor(bot)?.has(P.ManageWebhooks)) throw new Error("Bu kanalda yetkilinin ve botun Webhookları Yönet izni gerekiyor.");
      if (!("fetchWebhooks" in parent)) throw new Error("Webhook kanalına erişilemiyor.");
      const hooks = await parent.fetchWebhooks();
      const hook = hooks.get(targetId);
      if (!hook) return "Webhook zaten silinmiş; ek işlem yapılmadı.";
      if (hook.guildId !== guild.id || hook.channelId !== parent.id || hook.type !== WebhookType.Incoming || hook.applicationId || (hook.owner && (hook.owner.id === bot.id || isOwner(hook.owner.id)))) throw new Error("Bu webhook bu olay üzerinden silinemez.");
      apply = () => hook.delete(`Lexnay yönetici DM müdahalesi | Yetkili: ${actor.id} | Olay: ${incident.id}`);
    }
    // Reserve before Discord mutations. Unique indexes prevent two administrators from applying the same action.
    const operation: AlertAction = { id: randomUUID(), guildId: guild.id, incidentId: incident.id, kind, actorId: actor.id,
      targetId, status: "pending", until, result: "İşlem başlatıldı. Sonuç doğrulanıyor.", createdAt: Date.now() };
    const reserved = await db.insert(actions).values(operation).onConflictDoNothing().returning();
    if (!reserved.length) return "Bu hedef veya olay için başka bir müdahale kaydı var. Tekrar işlem yapılmadı.";
    try { await apply(); }
    catch (error) {
      const code = (error as { code?: number | string }).code;
      const definite = typeof code === "number";
      const message = definite ? "Discord işlemi reddetti. İzinleri ve hedefi kontrol ederek yeniden deneyebilirsin." : "Bağlantı kesildi; işlem sonucu doğrulanamadı. Tekrar ceza vermeden sunucudaki durumu kontrol et.";
      await db.update(actions).set({ status: definite ? "failed" : "uncertain", result: message }).where(eq(actions.id, operation.id));
      return message;
    }
    let result = kind === "timeout" ? `<@${targetId}> için timeout uygulandı. Bitiş: <t:${Math.floor(until! / 1000)}:F>` : "Saldıran webhook silindi.";
    // Persist the Discord result before secondary log delivery.
    await db.update(actions).set({ status: "succeeded", result }).where(eq(actions.id, operation.id));
    if (kind === "timeout" && target) {
      try { await saveTimeoutCase(guild, actor, target, operation, incident); }
      catch (error) {
        logger.error("Yönetici DM timeout sicili kaydedilemedi.", error);
        result += "\nTimeout uygulandı fakat sicil kaydı yazılamadı.";
        await db.update(actions).set({ result }).where(eq(actions.id, operation.id));
      }
    }
    await logProtectionEvent(guild, "Yönetici DM Müdahalesi", [
      { name: "Yetkili", value: `<@${actor.id}>` }, { name: "Olay", value: incident.id },
      { name: "İşlem", value: result }, { name: "Kanal", value: `<#${incident.channelId}>` }
    ], actor.user);
    return result;
  } finally { release(); }
}

async function saveTimeoutCase(guild: Guild, actor: GuildMember, target: GuildMember, operation: AlertAction, incident: Incident): Promise<void> {
  const now = new Date();
  const [record] = await db.insert(moderationCases).values({ id: operation.id, guildId: guild.id,
    caseNumber: sql`(select coalesce(max(case_number), 0) + 1 from moderation_cases where guild_id = ${guild.id})`,
    globalCaseNumber: sql`(select coalesce(max(global_case_number), 0) + 1 from moderation_cases)`,
    type: "timeout", targetId: target.id, moderatorId: actor.id, reason: "Yönetici bildirimi: " + incident.reason,
    durationMs: operation.until! - operation.createdAt, expiresAt: new Date(operation.until!), createdAt: now,
    metadata: { source: "manager-alert", incidentId: incident.id, targetTag: target.user.tag } }).onConflictDoNothing().returning();
  if (record) await db.insert(moderationCaseLogs).values({ id: randomUUID(), caseId: record.id, guildId: guild.id,
    action: "timeout", actorId: actor.id, data: { targetId: target.id, incidentId: incident.id, caseNumber: record.caseNumber, globalCaseNumber: record.globalCaseNumber }, createdAt: now });
}
