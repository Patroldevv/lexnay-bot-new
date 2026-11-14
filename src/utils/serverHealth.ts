import { clip } from "./text.js";
import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import {
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits as P,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type Message,
  type User
} from "discord.js";
import { db } from "../database/index.js";
import {
  guildHealthEvents,
  guildLogSettings,
  jailEntries,
  jailQuarantines,
  jailSettings,
  managerAlertIncidents,
  moderationCases,
  protectionSettings,
  type GuildHealthKind
} from "../database/schema/index.js";
import { emojiler, emojiMention, type LexnayEmoji } from "../emojiler.js";
import { componentsV2Flags, section, textDisplay, thumbnail } from "./componentsV2.js";
import { logger } from "./logger.js";

type HealthSource = ChatInputCommandInteraction | Message;
type HealthView = "main" | "protection" | "moderation" | "members";
type HealthSession = { id: string; ownerId: string; guildId: string; channelId: string; messageId: string; view: HealthView; revision: number; expires: number; busy: boolean };
type CountRow = { key: string; total: number };
type ChannelRow = { channelId: string | null; total: number };
type UserRow = { userId: string | null; total: number };

const prefix = "lexnay-health:";
const lifetimeMs = 10 * 60_000;
const dayMs = 86_400_000;
const retentionMs = 30 * dayMs;
const sessions = new Map<string, HealthSession>();
let lastPruneAt = 0;

const row = (...components: Record<string, unknown>[]) => ({ type: 1, components });
const idFor = (session: HealthSession, action: string) => `${prefix}${session.id}:${session.revision}:${action}`;
const button = (session: HealthSession, action: string, label: string, emoji: LexnayEmoji, style = ButtonStyle.Secondary, disabled = false) =>
  ({ type: 2, custom_id: idFor(session, action), label, emoji, style, disabled });

export function isServerHealthComponent(customId: string): boolean {
  return customId.startsWith(prefix);
}

export async function recordHealthEvent(
  guildId: string,
  kind: GuildHealthKind,
  key: string,
  options: { userId?: string | null; channelId?: string | null; count?: number; metadata?: Record<string, unknown> } = {}
): Promise<void> {
  if (!/^\d{17,20}$/.test(guildId) || !key || !Number.isFinite(options.count ?? 1)) return;
  try {
    const now = Date.now();
    if (now - lastPruneAt > 10 * 60_000) {
      lastPruneAt = now;
      await db.delete(guildHealthEvents).where(lt(guildHealthEvents.createdAt, now - retentionMs));
    }
    await db.insert(guildHealthEvents).values({
      id: randomUUID(),
      guildId,
      kind,
      key: clip(key, 48),
      userId: options.userId ?? null,
      channelId: options.channelId ?? null,
      count: Math.max(1, Math.min(10_000, Math.floor(options.count ?? 1))),
      metadata: trimMetadata(options.metadata ?? {}),
      createdAt: now
    });
  } catch (error) {
    logger.warn("Sunucu sağlık olayı yazılamadı: " + formatError(error));
  }
}

export async function showServerHealthPanel(source: HealthSource, view: HealthView = "main"): Promise<void> {
  if (!source.guild) {
    await replyHealthNotice(source, "Sunucu Gerekli", "Sağlık paneli yalnızca sunucuda kullanılabilir.", true);
    return;
  }
  const user = "author" in source ? source.author : source.user;
  if (!("author" in source) && !source.deferred) await source.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    await requireHealthManager(source.guild, user.id);
    pruneSessions();
    const session: HealthSession = { id: randomUUID(), ownerId: user.id, guildId: source.guild.id, channelId: source.channelId,
      messageId: "", view, revision: 0, expires: Date.now() + lifetimeMs, busy: false };
    const payload = await buildHealthPayload(source.guild, user, session);
    const message = "author" in source ? await source.reply(payload) : await source.editReply(payload);
    session.messageId = message.id;
    sessions.set(session.id, session);
  } catch (error) {
    await replyHealthNotice(source, "Sağlık Paneli", formatError(error), true);
  }
}

export async function handleServerHealthComponent(interaction: ButtonInteraction): Promise<void> {
  const [, token, revision, action] = interaction.customId.split(":");
  const session = token ? sessions.get(token) : undefined;
  const deny = async (message: string) => {
    const payload = noticePayload(interaction.user, "Sağlık Paneli", message, true, MessageFlags.Ephemeral | componentsV2Flags);
    if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
    else await interaction.reply(payload);
  };
  if (!session || session.expires < Date.now()) { await deny("Bu panelin süresi doldu. Komutu yeniden kullan."); return; }
  if (session.ownerId !== interaction.user.id || session.guildId !== interaction.guildId || session.channelId !== interaction.channelId
    || !interaction.message || session.messageId !== interaction.message.id) { await deny("Bu panel sana ait değil."); return; }
  if (session.busy || String(session.revision) !== revision) { await deny("Panel güncellendi veya işlem sürüyor. Güncel kontrolleri kullan."); return; }

  session.busy = true;
  try {
    await interaction.deferUpdate();
    await interaction.editReply(noticePayload(interaction.user, "Sağlık Paneli", "Veriler yenileniyor..."));
    await requireHealthManager(interaction.guild!, interaction.user.id);
    if (["main", "protection", "moderation", "members"].includes(action ?? "")) session.view = action as HealthView;
    else if (action !== "refresh") throw new Error("Geçersiz sağlık paneli işlemi.");
    session.revision++;
    session.expires = Date.now() + lifetimeMs;
    await interaction.editReply(await buildHealthPayload(interaction.guild!, interaction.user, session));
  } catch (error) {
    await interaction.editReply(noticePayload(interaction.user, "Sağlık Paneli", formatError(error), true)).catch(() => null);
  } finally {
    session.busy = false;
  }
}

export async function getServerHealthStats(guild: Guild, windowMs = dayMs) {
  const now = Date.now();
  const since = now - windowMs;
  const sinceDate = new Date(since);
  const [events, protectionCounts, memberCounts, quarantineCounts, topChannels, topUsers, moderationRows,
    activeCases, activeJails, logSettings, protection, jail, alertIncidentCount] = await Promise.all([
      db.select().from(guildHealthEvents).where(and(eq(guildHealthEvents.guildId, guild.id), gte(guildHealthEvents.createdAt, since))).orderBy(desc(guildHealthEvents.createdAt)).limit(25),
      countHealthByKey(guild.id, "protection", since),
      countHealthByKey(guild.id, "member", since),
      countHealthByKey(guild.id, "quarantine", since),
      db.select({ channelId: guildHealthEvents.channelId, total: sql<number>`coalesce(sum(${guildHealthEvents.count}), 0)` })
        .from(guildHealthEvents).where(and(eq(guildHealthEvents.guildId, guild.id), gte(guildHealthEvents.createdAt, since)))
        .groupBy(guildHealthEvents.channelId).orderBy(desc(sql`coalesce(sum(${guildHealthEvents.count}), 0)`)).limit(5) as Promise<ChannelRow[]>,
      db.select({ userId: guildHealthEvents.userId, total: sql<number>`coalesce(sum(${guildHealthEvents.count}), 0)` })
        .from(guildHealthEvents).where(and(eq(guildHealthEvents.guildId, guild.id), gte(guildHealthEvents.createdAt, since), sql`${guildHealthEvents.userId} is not null`))
        .groupBy(guildHealthEvents.userId).orderBy(desc(sql`coalesce(sum(${guildHealthEvents.count}), 0)`)).limit(5) as Promise<UserRow[]>,
      db.select().from(moderationCases).where(and(eq(moderationCases.guildId, guild.id), gte(moderationCases.createdAt, sinceDate))).orderBy(desc(moderationCases.createdAt)).limit(500),
      db.select({ total: sql<number>`count(*)` }).from(moderationCases).where(and(eq(moderationCases.guildId, guild.id), eq(moderationCases.status, "active"))),
      db.select({ total: sql<number>`count(*)` }).from(jailEntries).where(eq(jailEntries.guildId, guild.id)),
      db.select().from(guildLogSettings).where(eq(guildLogSettings.guildId, guild.id)).limit(1),
      db.select().from(protectionSettings).where(eq(protectionSettings.guildId, guild.id)).limit(1),
      db.select().from(jailSettings).where(eq(jailSettings.guildId, guild.id)).limit(1),
      db.select({ total: sql<number>`coalesce(sum(${managerAlertIncidents.count}), 0)` }).from(managerAlertIncidents)
        .where(and(eq(managerAlertIncidents.guildId, guild.id), gte(managerAlertIncidents.updatedAt, since)))
    ]);
  const quarantineRows = await db.select().from(jailQuarantines)
    .where(and(eq(jailQuarantines.guildId, guild.id), gte(jailQuarantines.joinedAt, sinceDate)))
    .orderBy(desc(jailQuarantines.joinedAt)).limit(100);
  const moderationCounts = countRows(moderationRows.map((entry) => ({ key: entry.type, total: 1 })));
  const protectionTotal = sumCounts(protectionCounts);
  const newMembers = countValue(memberCounts, "join");
  const quarantined = countValue(quarantineCounts, "applied");
  const suspicious = protectionTotal + quarantined + Number(alertIncidentCount[0]?.total ?? 0);
  const score = healthScore({ suspicious, moderation: moderationRows.length, activeCases: Number(activeCases[0]?.total ?? 0) + Number(activeJails[0]?.total ?? 0) });
  return {
    now,
    since,
    windowMs,
    score,
    status: score >= 85 ? "Sakin" : score >= 65 ? "Dikkat" : "Yoğun",
    protectionCounts,
    moderationCounts,
    moderationRows,
    activePunishments: Number(activeCases[0]?.total ?? 0) + Number(activeJails[0]?.total ?? 0),
    memberCounts,
    quarantineCounts,
    quarantineRows,
    topChannels,
    topUsers,
    recentEvents: events,
    totals: { protection: protectionTotal, moderation: moderationRows.length, newMembers, quarantined, suspicious },
    settings: { log: logSettings[0] ?? null, protection: protection[0] ?? null, jail: jail[0] ?? null }
  };
}

async function countHealthByKey(guildId: string, kind: GuildHealthKind, since: number): Promise<CountRow[]> {
  return db.select({ key: guildHealthEvents.key, total: sql<number>`coalesce(sum(${guildHealthEvents.count}), 0)` })
    .from(guildHealthEvents)
    .where(and(eq(guildHealthEvents.guildId, guildId), eq(guildHealthEvents.kind, kind), gte(guildHealthEvents.createdAt, since)))
    .groupBy(guildHealthEvents.key)
    .orderBy(desc(sql`coalesce(sum(${guildHealthEvents.count}), 0)`)) as Promise<CountRow[]>;
}

async function buildHealthPayload(guild: Guild, user: User, session: HealthSession) {
  const stats = await getServerHealthStats(guild);
  const e = emojiler.common;
  const accent = stats.score >= 85 ? 0x2ecc71 : stats.score >= 65 ? 0xfee75c : 0xed4245;
  const icon = guild.iconURL({ size: 256 }) ?? guild.client.user?.displayAvatarURL({ size: 256 }) ?? user.displayAvatarURL({ size: 128 });
  const body = session.view === "protection" ? protectionBody(stats)
    : session.view === "moderation" ? moderationBody(stats)
      : session.view === "members" ? membersBody(stats)
        : mainBody(guild, stats);
  const controls = [
    row(
      button(session, "main", "Genel", e.list, session.view === "main" ? ButtonStyle.Primary : ButtonStyle.Secondary),
      button(session, "protection", "Koruma", emojiler.protection.shield, session.view === "protection" ? ButtonStyle.Primary : ButtonStyle.Secondary),
      button(session, "moderation", "Cezalar", e.warning, session.view === "moderation" ? ButtonStyle.Primary : ButtonStyle.Secondary),
      button(session, "members", "Üyeler", e.user, session.view === "members" ? ButtonStyle.Primary : ButtonStyle.Secondary),
      button(session, "refresh", "Yenile", e.refresh)
    )
  ];
  return {
    components: [{
      type: 17,
      accent_color: accent,
      components: [
        section(thumbnail(icon, `${guild.name} sunucu görseli`), textDisplay([
          `## ${emojiMention(emojiler.protection.system)} Sunucu Sağlık Paneli`,
          `Son 24 saat • **${stats.status}** • Skor **${stats.score}/100**`
        ].join("\n"))),
        ...body,
        separator(),
        ...controls,
        textDisplay(`-# ${clean(guild.name)} • ${clean(user.username)} • <t:${Math.floor(Date.now() / 1000)}:t>`)
      ]
    }] as never,
    flags: componentsV2Flags as never,
    allowedMentions: { parse: [] as never[], repliedUser: false }
  };
}

function mainBody(guild: Guild, stats: Awaited<ReturnType<typeof getServerHealthStats>>): Record<string, unknown>[] {
  const enabled = enabledProtectionCount(stats.settings.protection);
  const logText = stats.settings.log?.enabled && stats.settings.log.channelId ? `<#${stats.settings.log.channelId}>` : "Kapalı veya kanal yok";
  const jailText = stats.settings.jail?.enabled && stats.settings.jail.ready ? "Aktif" : stats.settings.jail?.ready ? "Hazır ama kapalı" : "Kurulum gerekli";
  return [
    textDisplay([
      `**Genel Özet:** ${stats.totals.suspicious} şüpheli hareket • ${stats.totals.moderation} ceza • ${stats.totals.newMembers} yeni üye`,
      `**Koruma:** ${stats.totals.protection} ihlal • ${enabled}/7 sistem aktif`,
      `**Karantina:** ${stats.totals.quarantined} otomatik jail • ${stats.settings.jail?.quarantineEnabled ? `${stats.settings.jail.quarantineDays} gün sınır` : "Kapalı"}`,
      `**Aktif Cezalar:** ${stats.activePunishments}`,
      `**Log Kanalı:** ${logText}`,
      `**Jail:** ${jailText}`
    ].join("\n")),
    textDisplay([
      `**En Yoğun Kanallar**`,
      topChannels(stats.topChannels),
      "",
      `**En Çok Tetikleyen Kullanıcılar**`,
      topUsers(stats.topUsers)
    ].join("\n")),
    textDisplay([
      `**Son Olaylar**`,
      recentEvents(stats.recentEvents)
    ].join("\n")),
    textDisplay(`-# Sağlık kayıtları bu özellik eklendikten sonraki koruma/üye/karantina olaylarını sayar; ceza geçmişi mevcut sicilden okunur.`)
  ];
}

function protectionBody(stats: Awaited<ReturnType<typeof getServerHealthStats>>): Record<string, unknown>[] {
  const labels: Record<string, string> = { link: "Link Engel", spam: "Spam Engel", caps: "Büyük Harf", emoji: "Emoji Spam",
    mention: "Mention Spam", everyone: "@everyone/@here", webhook: "Webhook Engel" };
  const lines = Object.entries(labels).map(([key, label]) => `● **${label}:** ${countValue(stats.protectionCounts, key)}`);
  const active = activeProtectionLabels(stats.settings.protection);
  return [
    textDisplay([`## ${emojiMention(emojiler.protection.shield)} Koruma Sağlığı`, ...lines].join("\n")),
    textDisplay([
      `**Aktif Sistemler:** ${active.length ? active.join(", ") : "Yok"}`,
      `**Yönetici Bildirim:** ${stats.settings.protection?.managerAlertsEnabled ? "Aktif" : "Kapalı"}`,
      `**Şüpheli Hareket:** ${stats.totals.suspicious}`
    ].join("\n"))
  ];
}

function moderationBody(stats: Awaited<ReturnType<typeof getServerHealthStats>>): Record<string, unknown>[] {
  const labels = ["ban", "tempban", "kick", "timeout", "untimeout", "mute", "unmute", "jail", "nick", "clear"];
  const lines = labels.map((key) => `● **${formatCaseType(key)}:** ${countValue(stats.moderationCounts, key)}`);
  return [
    textDisplay([`## ${emojiMention(emojiler.common.warning)} Moderasyon Sağlığı`, ...lines].join("\n")),
    textDisplay([
      `**Aktif / bekleyen ceza:** ${stats.activePunishments}`,
      `**Son kayıtlar:**`,
      stats.moderationRows.slice(0, 8).map((entry) => `● #${entry.caseNumber} ${formatCaseType(entry.type)} • <@${entry.targetId}> • ${entry.status}`).join("\n") || "Ceza kaydı yok."
    ].join("\n"))
  ];
}

function membersBody(stats: Awaited<ReturnType<typeof getServerHealthStats>>): Record<string, unknown>[] {
  const byStatus = countRows(stats.quarantineRows.map((entry) => ({ key: entry.status, total: 1 })));
  return [
    textDisplay([
      `## ${emojiMention(emojiler.common.user)} Üye ve Karantina`,
      `● **Yeni üye:** ${stats.totals.newMembers}`,
      `● **Karantina uygulandı:** ${stats.totals.quarantined}`,
      `● **Bekleyen karantina:** ${countValue(byStatus, "pending")}`,
      `● **Yetkili onayı:** ${countValue(byStatus, "approved")}`
    ].join("\n")),
    textDisplay([
      `**Karantina Ayarı:** ${stats.settings.jail?.quarantineEnabled ? `Aktif • ${stats.settings.jail.quarantineDays} gün` : "Kapalı"}`,
      `**Jail Durumu:** ${stats.settings.jail?.enabled && stats.settings.jail.ready ? "Aktif ve hazır" : "Kapalı veya hazır değil"}`
    ].join("\n"))
  ];
}

function separator(): Record<string, unknown> {
  return { type: 14, divider: true, spacing: 1 };
}

function noticePayload(user: User, title: string, description: string, error = false, flags = componentsV2Flags) {
  return {
    components: [{
      type: 17,
      accent_color: error ? 0xed4245 : 0x5865f2,
      components: [textDisplay(`## ${title}`), textDisplay(description), textDisplay(`-# ${clean(user.username)} • <t:${Math.floor(Date.now() / 1000)}:t>`)]
    }] as never,
    flags: flags as never,
    allowedMentions: { parse: [] as never[], repliedUser: false }
  };
}

async function replyHealthNotice(source: HealthSource, title: string, description: string, error = false): Promise<void> {
  const user = "author" in source ? source.author : source.user;
  const flags = "author" in source ? componentsV2Flags : MessageFlags.Ephemeral | componentsV2Flags;
  const payload = noticePayload(user, title, description, error, flags);
  if ("author" in source) await source.reply(payload);
  else if (source.deferred || source.replied) await source.editReply(payload);
  else await source.reply(payload);
}

async function requireHealthManager(guild: Guild, userId: string): Promise<void> {
  const member = await guild.members.fetch({ user: userId, force: true });
  if (member.id !== guild.ownerId && !member.permissions.has(P.Administrator) && !member.permissions.has(P.ManageGuild)) {
    throw new Error("Sunucu sağlık panelini görmek için Sunucuyu Yönet veya Yönetici izni gerekli.");
  }
}

function healthScore(input: { suspicious: number; moderation: number; activeCases: number }): number {
  return Math.max(0, Math.min(100, 100 - input.suspicious * 2 - input.moderation - input.activeCases * 2));
}

function countRows(rows: CountRow[]): CountRow[] {
  const map = new Map<string, number>();
  for (const row of rows) map.set(row.key, (map.get(row.key) ?? 0) + Number(row.total ?? 0));
  return [...map.entries()].map(([key, total]) => ({ key, total })).sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
}

function countValue(rows: CountRow[], key: string): number {
  return Number(rows.find((row) => row.key === key)?.total ?? 0);
}

function sumCounts(rows: CountRow[]): number {
  return rows.reduce((total, row) => total + Number(row.total ?? 0), 0);
}

function topChannels(rows: ChannelRow[]): string {
  return rows.filter((row) => row.channelId).map((row) => `● <#${row.channelId}> • ${row.total}`).join("\n") || "Kayıt yok.";
}

function topUsers(rows: UserRow[]): string {
  return rows.filter((row) => row.userId).map((row) => `● <@${row.userId}> • ${row.total}`).join("\n") || "Kayıt yok.";
}

function recentEvents(events: Array<typeof guildHealthEvents.$inferSelect>): string {
  return events.slice(0, 6).map((event) => `● <t:${Math.floor(event.createdAt / 1000)}:t> ${formatHealthKind(event.kind)} / ${formatHealthKey(event.key)}${event.channelId ? ` • <#${event.channelId}>` : ""}`).join("\n") || "Kayıt yok.";
}

function enabledProtectionCount(settings: typeof protectionSettings.$inferSelect | null): number {
  if (!settings) return 0;
  return ["link", "spam", "caps", "emoji", "mention", "webhook", "everyone"]
    .filter((key) => Boolean(settings[(key + "Enabled") as keyof typeof settings])).length;
}

function activeProtectionLabels(settings: typeof protectionSettings.$inferSelect | null): string[] {
  if (!settings) return [];
  const labels: Record<string, string> = { link: "Link", spam: "Spam", caps: "Büyük Harf", emoji: "Emoji", mention: "Mention", webhook: "Webhook", everyone: "Toplu Etiket" };
  return Object.entries(labels).filter(([key]) => Boolean(settings[(key + "Enabled") as keyof typeof settings])).map(([, label]) => label);
}

function formatHealthKind(kind: string): string {
  return kind === "member" ? "Üye" : kind === "quarantine" ? "Karantina" : "Koruma";
}

function formatHealthKey(key: string): string {
  const labels: Record<string, string> = { join: "Katılım", applied: "Uygulandı", link: "Link", spam: "Spam", caps: "Büyük Harf",
    emoji: "Emoji", mention: "Mention", everyone: "Toplu Etiket", webhook: "Webhook" };
  return labels[key] ?? key;
}

function formatCaseType(type: string): string {
  const labels: Record<string, string> = { ban: "Ban", tempban: "Tempban", unban: "Unban", kick: "Kick", timeout: "Timeout",
    untimeout: "Untimeout", mute: "Mute", unmute: "Unmute", jail: "Jail", unjail: "Unjail", nick: "Nick", clear: "Clear" };
  return labels[type] ?? type;
}

function trimMetadata(metadata: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(metadata).slice(0, 12).map(([key, value]) =>
    [clip(key, 40), typeof value === "string" ? clip(value, 250) : value]));
}

function clean(text: string): string {
  return clip(text.replace(/[*_`~|>]/g, "").replace(/@/g, "@\u200b"), 100);
}

function formatError(error: unknown): string {
  return error instanceof Error ? clip(error.message, 1000) : clip(String(error), 1000);
}

function pruneSessions(): void {
  for (const [id, session] of sessions) if (session.expires < Date.now() && !session.busy) sessions.delete(id);
}
