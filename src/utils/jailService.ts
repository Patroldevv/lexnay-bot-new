import { clip } from "./text.js";
import { sendModerationDm } from "./moderationDmService.js";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { ChannelType, EmbedBuilder, PermissionFlagsBits as P, escapeMarkdown, type Guild, type GuildBasedChannel, type GuildMember, type User } from "discord.js";
import { db } from "../database/index.js";
import { jailEntries, jailSettings, jailQuarantines, moderationCases, moderationCaseLogs, type JailRoleSnapshot } from "../database/schema/index.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { emojiler, emojiMention } from "../emojiler.js";
import { parseModerationDuration } from "./moderationActions.js";
import { jailBot, checkJailRole, syncJailChannel, privateRoomOverwrites, memberAccessPatch, restoredOverwrite, overwriteOptions, type JailSettings } from "./jailPermissions.js";
import { sendOwnerModerationLog } from "./ownerPanel.js";
import { logger } from "./logger.js";
import { recordHealthEvent } from "./serverHealth.js";
import { createModerationCaseAtomic } from "./moderationCaseStore.js";

export type JailEntry = typeof jailEntries.$inferSelect;
export type JailInput = { targetId: string; reason?: string; durationMs?: number; notifyDm?: boolean };
export const maxJailDuration = 365 * 86_400_000;
const busyGuilds = new Set<string>();
let sweeping = false;
const entryWhere = (guildId: string, userId: string) => and(eq(jailEntries.guildId, guildId), eq(jailEntries.userId, userId));
const quarantineWhere = (guildId: string, userId: string) => and(eq(jailQuarantines.guildId, guildId), eq(jailQuarantines.userId, userId));
const quarantineScans = new Map<string, number>();
const dayMs = 86_400_000;

export async function withJailLock<T>(guildId: string, task: () => Promise<T>): Promise<T> {
  if (busyGuilds.has(guildId)) throw new Error("Bu sunucuda bir jail işlemi sürüyor. Tamamlandıktan sonra tekrar dene.");
  busyGuilds.add(guildId);
  try { return await task(); } finally { busyGuilds.delete(guildId); }
}

export async function getJailSettings(guildId: string): Promise<JailSettings> {
  await db.insert(jailSettings).values({ guildId }).onConflictDoNothing();
  return (await db.select().from(jailSettings).where(eq(jailSettings.guildId, guildId)))[0]!;
}

export async function saveJailSettings(guildId: string, patch: Partial<Omit<JailSettings, "guildId" | "revision">>): Promise<JailSettings> {
  const current = await getJailSettings(guildId);
  if (patch.quarantineDays !== undefined && (!Number.isInteger(patch.quarantineDays) || patch.quarantineDays < 1 || patch.quarantineDays > 365)) {
    throw new Error("Hesap yaşı sınırı 1 ile 365 gün arasında tam sayı olmalı.");
  }
  if ((patch.quarantineEnabled === true && !current.quarantineEnabled)
    || ((patch.quarantineEnabled ?? current.quarantineEnabled) && patch.quarantineDays !== undefined && patch.quarantineDays !== current.quarantineDays)) {
    patch = { ...patch, quarantineSince: new Date() };
  }
  await db.update(jailSettings).set({ ...patch, revision: sql`${jailSettings.revision} + 1` }).where(eq(jailSettings.guildId, guildId));
  return getJailSettings(guildId);
}

export async function getJailEntry(guildId: string, userId: string): Promise<JailEntry | undefined> {
  return (await db.select().from(jailEntries).where(entryWhere(guildId, userId)))[0];
}

export async function jailEntriesForGuild(guildId: string): Promise<JailEntry[]> {
  return db.select().from(jailEntries).where(eq(jailEntries.guildId, guildId)).orderBy(jailEntries.userId);
}

export async function jailManager(guild: Guild, actorId: string, settings: JailSettings, setup = false): Promise<GuildMember> {
  const actor = await guild.members.fetch({ user: actorId, force: true });
  const isAdmin = actor.id === guild.ownerId || actor.permissions.has(P.Administrator);
  if (!isAdmin && (setup || !settings.managerRoleIds.some((id) => id !== guild.id && actor.roles.cache.has(id)))) {
    throw new Error(setup ? "Jail ayarlarını yalnızca sunucu sahibi veya yöneticiler değiştirebilir." : "Bu işlem için jail yetkili rolüne sahip olmalısın.");
  }
  if (await getJailEntry(guild.id, actor.id)) throw new Error("Jail cezan sürerken jail işlemleri yapamazsın.");
  return actor;
}

async function fetchMember(guild: Guild, id: string): Promise<GuildMember | null> {
  try { return await guild.members.fetch({ user: id, force: true }); }
  catch (error) { if (apiCode(error) === 10007) return null; throw error; }
}

export function apiCode(error: unknown): number | undefined {
  return error && typeof error === "object" && "code" in error ? Number(error.code) : undefined;
}

export function jailError(error: unknown): string {
  if (apiCode(error) === 50013 || apiCode(error) === 50001) return "Botun rol sırası veya kanal izinleri yetersiz. İşlem kaydı korunuyor; izinleri düzelterek yeniden dene.";
  return error instanceof Error ? clip(error.message, 1000) : "Discord işlemi tamamlanamadı. İzinleri kontrol edip tekrar dene.";
}

export function parseJailInput(args: string[]): JailInput {
  const targetId = /^(?:<@!?(\d{17,20})>|(\d{17,20}))$/.exec(args[0] ?? "")?.slice(1).find(Boolean);
  if (!targetId) throw new Error("Geçerli bir kullanıcı etiketi veya ID girmelisin.");
  const tokens = args.slice(1);
  let durationMs: number | undefined;
  let count = 0;
  for (let i = 1; i <= Math.min(tokens.length, 16); i++) {
    const parsed = parseModerationDuration(tokens.slice(0, i).join(" "), maxJailDuration);
    if (parsed) { durationMs = parsed; count = i; }
  }
  if (!count && /^[+-]?\d/.test(tokens[0] ?? "")) {
    throw new Error("Süre 1 saniye ile 365 gün arasında olmalı. Örnek: 10dk, 1 saat, 2 gün 5 saat. Sayıyla başlayan sebepler için süre yerine 'süresiz' yazabilirsin.");
  }
  if (count && /^[+-]?\d/.test(tokens[count] ?? "")) throw new Error("Süre parçaları geçersiz veya toplam süre 365 günü aşıyor.");
  if (tokens[0]?.toLocaleLowerCase("tr-TR") === "süresiz") count = 1;
  const reason = tokens.slice(count).join(" ").trim();
  if (reason.length > 512) throw new Error("Sebep en fazla 512 karakter olabilir.");
  return { targetId, ...(reason ? { reason } : {}), ...(durationMs ? { durationMs } : {}) };
}

export function jailEmbed(actor: Pick<User, "username" | "displayAvatarURL">, title: string, description: string, color = 0x5865f2): EmbedBuilder {
  return new EmbedBuilder().setColor(color).setTitle(title).setDescription(description)
    .setFooter({ text: actor.username, iconURL: actor.displayAvatarURL({ size: 128 }) }).setTimestamp();
}

function metadataTimestamp(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return `<t:${Math.floor(value / 1000)}:f>`;
}

export async function setupJail(guild: Guild, actorId: string, progress: (text: string) => Promise<void> = async () => {}, expectedRevision?: number): Promise<JailSettings> {
  return withJailLock(guild.id, async () => {
    let settings = await getJailSettings(guild.id);
    if (expectedRevision !== undefined && settings.revision !== expectedRevision) throw new Error("Kurulum ayarları değişti. Güncel kurulumu tekrar onayla.");
    await jailManager(guild, actorId, settings, true);
    if (settings.resetPending) throw new Error("Yarım kalan sıfırlama var. Önce jail panelinden sıfırlamayı tamamla.");
    const bot = await jailBot(guild);
    await guild.roles.fetch();
    const missing = [
      !settings.baseRoleId ? "Üye rolü" : "",
      !settings.managerRoleIds.length ? "Jail yetkili rolü" : ""
    ].filter(Boolean);
    if (missing.length) {
      throw new Error(`Otomatik kurulumdan önce ${missing.join(" ve ")} seçilmelidir. Jail rolü, sohbet ve log kanalları boş bırakılırsa bot tarafından oluşturulur.`);
    }
    const base = guild.roles.cache.get(settings.baseRoleId!);
    if (!base) throw new Error("Seçilen üye rolü sunucuda bulunamadı. Roller menüsünden normal bir üye rolü seç.");
    checkJailRole(base, bot);
    if (base.permissions.has(P.Administrator) || base.permissions.has(P.ManageRoles)) throw new Error("Üye rolü yönetici yetkisi taşımamalı.");
    if (settings.managerRoleIds.some((id) => {
      const role = guild.roles.cache.get(id);
      return !role || role.id === guild.id || role.id === base.id || role.managed;
    })) {
      throw new Error("Seçilen jail yetkili rollerinde geçersiz rol var. Roller menüsünden normal yetkili rolleri seç; üye rolü yetkili rol olamaz.");
    }
    settings = await saveJailSettings(guild.id, { ready: false, enabled: false, issue: "Kurulum tamamlanıyor." });
    try {
      let role = settings.roleId ? guild.roles.cache.get(settings.roleId) : undefined;
      if (role) {
        const recorded = new Set((await jailEntriesForGuild(guild.id)).map((entry) => entry.userId));
        let after: string | undefined;
        while (true) {
          const members = await guild.members.list({ limit: 1000, ...(after ? { after } : {}) });
          if (members.some((member) => member.roles.cache.has(role!.id) && !recorded.has(member.id))) {
            throw new Error("Seçilen jail rolü ceza kaydı olmayan üyelerde bulunuyor. Boş bir jail rolü seç veya bu üyelerden rolü kaldır.");
          }
          if (members.size < 1000) break;
          const next = members.map((member) => member.id).sort().at(-1);
          if (!next || next === after) throw new Error("Jail rolü üyeleri doğrulanamadı. Tekrar dene.");
          after = next;
          await progress("Mevcut jail rolünü taşıyan üyeler kontrol ediliyor...");
        }
      }
      if (!role) {
        if ((await jailEntriesForGuild(guild.id)).length) throw new Error("Aktif cezalarda kullanılan jail rolü silinmiş. Önce unjail ile kayıtları kapat.");
        role = await guild.roles.create({ name: "Jailed", permissions: 0n, colors: { primaryColor: 0x992d22 }, reason: `Jail kurulumu | Yetkili: ${actorId}` });
        settings = await saveJailSettings(guild.id, { roleId: role.id,
          managedResources: [...settings.managedResources, { id: role.id, kind: "role" }] });
      }
      checkJailRole(role, bot);
      if (role.permissions.bitfield !== 0n || role.id === base.id || settings.managerRoleIds.includes(role.id)) {
        throw new Error("Jail rolünün sunucu izinleri kapalı olmalı; üye/yetkili rolü jail rolü olarak kullanılamaz.");
      }
      if (role.comparePositionTo(base) <= 0) await role.setPosition(base.position + 1, { reason: "Jail rol sırası" });
      await guild.roles.fetch();
      checkJailRole(guild.roles.cache.get(role.id), await jailBot(guild));
      const channels = await guild.channels.fetch();
      if (!settings.categoryId || !channels.has(settings.categoryId)) {
        const category = await guild.channels.create({ name: "Jail", type: ChannelType.GuildCategory,
          position: Math.max(0, ...channels.filter((c) => c?.type === ChannelType.GuildCategory).map((c) => c!.position)) + 1,
          permissionOverwrites: privateRoomOverwrites(guild, settings, "", bot.id), reason: "Jail kurulumu" });
        settings = await saveJailSettings(guild.id, { categoryId: category.id,
          managedResources: [...settings.managedResources, { id: category.id, kind: "category" }] });
      }
      for (const key of ["channelId", "logChannelId"] as const) {
        const existing = settings[key] ? channels.get(settings[key]!) : null;
        if (existing && existing.type !== ChannelType.GuildText) throw new Error("Jail sohbet ve log kanalları normal metin kanalı olmalı.");
        if (!existing) {
          const channel = await guild.channels.create({ name: key === "channelId" ? "jail-sohbet" : "jail-log", type: ChannelType.GuildText,
            parent: settings.categoryId!, permissionOverwrites: privateRoomOverwrites(guild, settings, "", bot.id), reason: "Jail kurulumu" });
          settings = await saveJailSettings(guild.id, { [key]: channel.id,
            managedResources: [...settings.managedResources, { id: channel.id, kind: "channel" }] });
        }
      }
      if (settings.channelId === settings.logChannelId) throw new Error("Jail sohbet ve log kanalları farklı olmalı.");
      const all = await guild.channels.fetch();
      let count = 0;
      for (const channel of all.values()) {
        if (!channel || channel.isThread()) continue;
        await syncJailChannel(channel, settings, bot);
        if (++count % 10 === 0) await progress(`${count}/${all.size} kanalın izinleri düzenlendi.`);
      }
      await jailManager(guild, actorId, settings, true);
      settings = await saveJailSettings(guild.id, { ready: true, enabled: true, issue: "" });
      return settings;
    } catch (error) {
      await saveJailSettings(guild.id, { ready: false, enabled: false, issue: jailError(error) });
      throw error;
    }
  });
}

async function validateTarget(guild: Guild, actor: GuildMember, target: GuildMember, bot: GuildMember): Promise<void> {
  if (target.id === actor.id || target.id === guild.ownerId || target.user.bot || target.permissions.has(P.Administrator)) {
    throw new Error("Kendine, sunucu sahibine, botlara veya yönetici yetkili üyelere jail uygulanamaz.");
  }
  if ((actor.id !== guild.ownerId && actor.roles.highest.comparePositionTo(target.roles.highest) <= 0)
    || bot.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
    throw new Error("Hedef üyenin en yüksek rolü hem senin hem botun rolünden aşağıda olmalı.");
  }
  checkRetainedRoles(target);
}

function checkRetainedRoles(member: GuildMember): void {
  const unsafe = P.Administrator | P.ManageGuild | P.ManageRoles | P.ManageChannels | P.ManageWebhooks;
  if (member.roles.cache.some((role) => role.managed && (role.permissions.bitfield & unsafe) !== 0n)) {
    throw new Error("Üyenin kaldırılamayan entegrasyon rolü yönetim izni taşıyor; jail izolasyonu sağlanamaz.");
  }
}

type JailEnvironment = { settings: JailSettings; bot: GuildMember; channels: Awaited<ReturnType<Guild["channels"]["fetch"]>> };

async function jailEnvironment(guild: Guild): Promise<JailEnvironment> {
  const settings = await getJailSettings(guild.id);
  const bot = await jailBot(guild);
  await guild.roles.fetch();
  let channels = await guild.channels.fetch();
  let changed = false;
  for (const channel of channels.values()) if (channel) changed = await syncJailChannel(channel, settings, bot) || changed;
  // Overwrite edits return before Gateway cache updates, so refresh from REST after mutations.
  if (changed) channels = await guild.channels.fetch();
  return { settings, bot, channels };
}

export async function applyJail(guild: Guild, actorId: string, input: JailInput, expectedRevision?: number): Promise<JailEntry> {
  return withJailLock(guild.id, async () => {
    const settings = await getJailSettings(guild.id);
    if (expectedRevision !== undefined && settings.revision !== expectedRevision) throw new Error("Jail ayarları değişti. Komutu yeniden kullanarak güncel bilgileri onayla.");
    const actor = await jailManager(guild, actorId, settings);
    return applyJailLocked(guild, actor, input, settings);
  });
}

async function applyJailLocked(guild: Guild, actor: GuildMember, input: JailInput, settings: JailSettings, quarantine = false): Promise<JailEntry> {
    if (!settings.enabled || !settings.ready || !settings.roleId) throw new Error("Jail sistemi hazır veya aktif değil. Jail ayar panelini kontrol et.");
    if (input.durationMs !== undefined && (!Number.isSafeInteger(input.durationMs) || input.durationMs < 1000 || input.durationMs > maxJailDuration)) throw new Error("Geçersiz jail süresi.");
    if (input.reason && input.reason.length > 512) throw new Error("Sebep en fazla 512 karakter olabilir.");
    const bot = await jailBot(guild);
    await guild.roles.fetch();
    const role = guild.roles.cache.get(settings.roleId);
    checkJailRole(role, bot);
    if (role.permissions.bitfield !== 0n) throw new Error("Jail rolünün sunucu izinleri değiştirilmiş. Önce rol izinlerini kapat.");
    const target = await fetchMember(guild, input.targetId);
    if (!target) throw new Error("Bu kullanıcı sunucuda değil.");
    if (quarantine && !isQuarantineCandidate(target, settings)) throw new Error("Üyenin karantina kapsamı değişti; katılım kontrolü yeniden yapılacak.");
    await validateTarget(guild, actor, target, bot);
    if (await getJailEntry(guild.id, target.id)) throw new Error("Bu kullanıcının zaten aktif veya tamamlanmayı bekleyen bir jail kaydı var.");
    if (target.roles.cache.has(settings.roleId)) throw new Error("Kullanıcı jail rolüne zaten sahip ancak ceza kaydı yok. Rolü kontrol et.");
    if (target.voice.channelId && !target.voice.channel?.permissionsFor(bot)?.has(P.MoveMembers)) throw new Error("Kullanıcıyı ses kanalından çıkarmak için Üyeleri Taşı izni gerekli.");
    const caseId = randomUUID();
    const roles = target.roles.cache.filter((r) => r.id !== guild.id && !r.managed).map((r) => ({ id: r.id, permissions: r.permissions.bitfield.toString() }));
    const expiresAt = input.durationMs ? new Date(Date.now() + input.durationMs) : null;
    const entry: JailEntry = { guildId: guild.id, userId: target.id, caseId, roleId: settings.roleId, status: "applying", roles,
      overwrites: {}, expiresAt, releaseActorId: null, releaseReason: null, issue: "" };
    // Reserve the target before any API change; a crash can safely replay this journal.
    await db.insert(jailEntries).values(entry);
    try {
      createModerationCaseAtomic({
        id: caseId,
        guildId: guild.id,
        type: "jail",
        targetId: target.id,
        moderatorId: actor.id,
        status: "pending",
        reason: input.reason?.trim() || settings.reason,
        durationMs: input.durationMs ?? null,
        expiresAt,
        metadata: {
          jailRoleId: settings.roleId,
          originalRoles: roles,
          dmSuppressed: input.notifyDm === false,
          ...(quarantine ? {
            source: "quarantine",
            accountCreatedAt: target.user.createdTimestamp,
            joinedAt: target.joinedTimestamp,
            accountAgeDays: settings.quarantineDays
          } : {})
        }
      });
    } catch (error) {
      await db.delete(jailEntries).where(entryWhere(guild.id, target.id));
      throw error;
    }
    try {
      await enforceJail(guild, target, entry, settings, bot);
      return (await getJailEntry(guild.id, target.id))!;
    } catch (error) {
      await recordEntryIssue(guild, entry, error);
      throw new Error(`${jailError(error)} Jail kaydı ve eski roller saklandı; otomatik kontrol işlemi yeniden deneyecek.`);
    }
}

async function enforceJail(guild: Guild, member: GuildMember, entry: JailEntry, settings: JailSettings, bot: GuildMember, environment?: JailEnvironment): Promise<void> {
  if (entry.roleId !== settings.roleId) throw new Error("Ceza rolü ile ayarlı jail rolü uyuşmuyor.");
  const role = guild.roles.cache.get(entry.roleId);
  checkJailRole(role, bot);
  if (role.permissions.bitfield !== 0n || member.id === guild.ownerId || member.permissions.has(P.Administrator)) throw new Error("Jail izolasyonu uygulanamıyor: yönetici yetkisi veya jail rolü izinleri değişmiş.");
  if (member.roles.highest.comparePositionTo(bot.roles.highest) >= 0) throw new Error("Bot rolü jail üyesinin üzerinde olmalı.");
  checkRetainedRoles(member);
  let channels = (environment ?? await jailEnvironment(guild)).channels;
  if (!settings.channelId || !channels.has(settings.channelId)) throw new Error("Jail sohbet kanalı silinmiş. Ayar panelinden kurulumu onar.");
  const retained = member.roles.cache.filter((r) => r.managed).map((r) => r.id);
  const desired = [...retained, entry.roleId];
  const current = member.roles.cache.filter((r) => r.id !== guild.id).map((r) => r.id);
  if (current.length !== desired.length || desired.some((id) => !current.includes(id))) {
    await member.roles.set(desired, `Jail | Ceza: ${entry.caseId}`);
    member = (await fetchMember(guild, member.id))!;
    if (!member) throw new Error("Üye işlem sırasında sunucudan ayrıldı.");
  }
  let accessChanged = false;
  for (const channel of channels.values()) {
    if (!channel || channel.isThread()) continue;
    const change = memberAccessPatch(channel, member, settings);
    if (!change) continue;
    const overwrite = channel.permissionOverwrites.cache.get(member.id);
    if (!entry.overwrites[channel.id]) {
      entry.overwrites[channel.id] = { allow: (overwrite?.allow.bitfield ?? 0n).toString(), deny: (overwrite?.deny.bitfield ?? 0n).toString(),
        mask: change.mask.toString(), granted: change.granted, existed: Boolean(overwrite) };
      await db.update(jailEntries).set({ overwrites: entry.overwrites }).where(entryWhere(guild.id, member.id));
    }
    const allow = overwrite?.allow.bitfield ?? 0n;
    const deny = overwrite?.deny.bitfield ?? 0n;
    await channel.permissionOverwrites.edit(member.id, overwriteOptions(
      change.granted ? allow | change.mask : allow & ~change.mask,
      change.granted ? deny & ~change.mask : deny | change.mask), { type: 1, reason: "Jail kişisel erişim izolasyonu" });
    accessChanged = true;
  }
  if (accessChanged) channels = await guild.channels.fetch();
  for (const channel of channels.values()) {
    if (!channel || channel.isThread()) continue;
    if (memberAccessPatch(channel, member, settings)) throw new Error(`<#${channel.id}> kanalında jail erişimi doğrulanamadı. Kanal izinlerini kontrol et.`);
  }
  if (member.voice.channelId) await member.voice.disconnect("Jail izolasyonu");
  const justApplied = entry.status === "applying";
  if (justApplied || entry.issue) {
    await db.update(jailEntries).set({ status: "active", issue: "" }).where(entryWhere(guild.id, member.id));
    await db.update(moderationCases).set({ status: "active" }).where(eq(moderationCases.id, entry.caseId));
  }
  if (justApplied) await announceJail(guild, entry, settings, "jail");
}

export async function releaseJail(guild: Guild, actorId: string, userId: string, reason = "Yetkili tarafından kaldırıldı"): Promise<{ pending: boolean }> {
  return withJailLock(guild.id, async () => {
    const settings = await getJailSettings(guild.id);
    const actor = await jailManager(guild, actorId, settings);
    const entry = await getJailEntry(guild.id, userId);
    if (!entry) throw new Error("Bu kullanıcıya ait aktif jail kaydı yok.");
    const member = await fetchMember(guild, userId);
    const bot = await jailBot(guild);
    if (member && (member.id === guild.ownerId || (actor.id !== guild.ownerId && actor.roles.highest.comparePositionTo(member.roles.highest) <= 0)
      || bot.roles.highest.comparePositionTo(member.roles.highest) <= 0)) throw new Error("Hedef kullanıcı rol sıralamasında senin veya botun üzerinde.");
    const releaseReason = clip(reason.trim(), 512) || "Yetkili tarafından kaldırıldı";
    await db.insert(jailQuarantines).values({ guildId: guild.id, userId, status: "approved",
      joinedAt: new Date(member?.joinedTimestamp ?? 0), accountCreatedAt: new Date(member?.user.createdTimestamp ?? 0) })
      .onConflictDoUpdate({ target: [jailQuarantines.guildId, jailQuarantines.userId], set: { status: "approved", issue: "" } });
    await db.update(jailEntries).set({ status: "releasing", releaseActorId: actorId, releaseReason }).where(entryWhere(guild.id, userId));
    Object.assign(entry, { status: "releasing", releaseActorId: actorId, releaseReason });
    await db.update(moderationCases).set({ status: "releasing" }).where(eq(moderationCases.id, entry.caseId));
    try { return { pending: !await restoreJail(guild, member, entry, settings) }; }
    catch (error) { await recordEntryIssue(guild, entry, error); throw new Error(`${jailError(error)} Rol iadesi kaydedildi; otomatik yeniden denenecek.`); }
  });
}

export function restorableRole(snapshot: JailRoleSnapshot, permissions: bigint): boolean {
  return (permissions & ~BigInt(snapshot.permissions)) === 0n;
}

async function restoreJail(guild: Guild, member: GuildMember | null, entry: JailEntry, settings: JailSettings): Promise<boolean> {
  const channels = await guild.channels.fetch();
  for (const [channelId, saved] of Object.entries(entry.overwrites)) {
    const channel = channels.get(channelId);
    if (channel && !channel.isThread()) {
      const current = channel.permissionOverwrites.cache.get(entry.userId);
      if (current) {
        const restored = restoredOverwrite({ allow: current.allow.bitfield, deny: current.deny.bitfield }, saved);
        if (!saved.existed && restored.allow === 0n && restored.deny === 0n) await current.delete("Jail kişisel erişim iadesi");
        else if (restored.allow !== current.allow.bitfield || restored.deny !== current.deny.bitfield) {
          await channel.permissionOverwrites.edit(entry.userId, overwriteOptions(restored.allow, restored.deny), { type: 1, reason: "Jail kişisel erişim iadesi" });
        }
      }
    }
    delete entry.overwrites[channelId];
    await db.update(jailEntries).set({ overwrites: entry.overwrites }).where(entryWhere(guild.id, entry.userId));
  }
  if (!member) return false;
  const bot = await jailBot(guild);
  await guild.roles.fetch();
  if (member.id === guild.ownerId || member.roles.highest.comparePositionTo(bot.roles.highest) >= 0) throw new Error("Rol iadesi için bot rol sırasını düzelt.");
  const muteCases = await db.select().from(moderationCases).where(and(eq(moderationCases.guildId, guild.id), eq(moderationCases.targetId, member.id), eq(moderationCases.type, "mute")));
  const knownMuteRoles = new Set(muteCases.map((c) => c.metadata.muteRoleId).filter((id): id is string => typeof id === "string"));
  const activeMuteRoles = new Set(muteCases.filter((c) => c.status === "active" && (!c.expiresAt || c.expiresAt.getTime() > Date.now()))
    .map((c) => c.metadata.muteRoleId).filter((id): id is string => typeof id === "string"));
  const restore: string[] = [];
  const skipped: string[] = [];
  for (const snapshot of entry.roles) {
    if (snapshot.id === guild.id || snapshot.id === entry.roleId) continue;
    const role = guild.roles.cache.get(snapshot.id);
    if (!role || role.managed || !restorableRole(snapshot, role.permissions.bitfield)) { skipped.push(snapshot.id); continue; }
    if (knownMuteRoles.has(role.id) && !activeMuteRoles.has(role.id)) continue;
    if (role.comparePositionTo(bot.roles.highest) >= 0) throw new Error(`<@&${role.id}> rolü botun üzerinde. Rol iadesi bekletiliyor.`);
    restore.push(role.id);
  }
  for (const roleId of activeMuteRoles) {
    const role = guild.roles.cache.get(roleId);
    if (!role) continue;
    if (role.managed || role.comparePositionTo(bot.roles.highest) >= 0 || role.permissions.has(P.Administrator)) {
      throw new Error("Aktif mute rolü geri verilemiyor. Mute rolünü ve botun rol sırasını kontrol et.");
    }
    restore.push(roleId);
  }
  if (restore.length) await member.roles.add([...new Set(restore)], "Jail öncesi rollerin iadesi");
  if (member.roles.cache.has(entry.roleId)) await member.roles.remove(entry.roleId, "Jail kaldırıldı");
  const status = entry.releaseActorId === guild.client.user?.id ? "expired" : "revoked";
  const record = (await db.select().from(moderationCases).where(eq(moderationCases.id, entry.caseId)))[0];
  await db.update(moderationCases).set({ status, revokedAt: new Date(), revokedBy: entry.releaseActorId,
    metadata: { ...record?.metadata, jailRoleId: entry.roleId, originalRoles: entry.roles, skippedRoleIds: skipped, releaseReason: entry.releaseReason } }).where(eq(moderationCases.id, entry.caseId));
  await db.insert(moderationCaseLogs).values({ id: randomUUID(), caseId: entry.caseId, guildId: guild.id, action: "unjail",
    actorId: entry.releaseActorId ?? guild.client.user!.id, data: { reason: entry.releaseReason, skippedRoleIds: skipped } });
  await db.delete(jailEntries).where(entryWhere(guild.id, entry.userId));
  await announceJail(guild, entry, settings, "unjail", skipped.length ? `${skipped.length} silinmiş veya izinleri artırılmış rol geri verilmedi.` : "");
  return true;
}

async function recordEntryIssue(guild: Guild, entry: JailEntry, error: unknown): Promise<void> {
  const issue = jailError(error);
  await db.update(jailEntries).set({ issue }).where(entryWhere(guild.id, entry.userId));
  if (entry.issue !== issue) {
    logger.warn(`Jail kontrolü (${guild.id}/${entry.userId}): ${issue}`);
    const settings = await getJailSettings(guild.id);
    await sendJailChannel(guild, settings.logChannelId, jailEmbed(guild.client.user!, "Jail İşlemi Bekliyor", `<@${entry.userId}>\n${escapeMarkdown(issue)}`, 0xfee75c));
  }
}

async function announceJail(guild: Guild, entry: JailEntry, settings: JailSettings, action: "jail" | "unjail", extra = ""): Promise<void> {
  try {
    const record = (await db.select().from(moderationCases).where(eq(moderationCases.id, entry.caseId)))[0];
    if (!record) return;
    const actorId = action === "jail" ? record.moderatorId : entry.releaseActorId ?? guild.client.user!.id;
    if (action === "unjail" || record.metadata.dmSuppressed !== true) await sendModerationDm(guild, {
      key: `jail:${entry.caseId}:${action}`, targetId: entry.userId, actorId, action,
      reason: action === "jail" ? record.reason : entry.releaseReason ?? "Süre doldu", phase: "after",
      durationMs: action === "jail" ? record.durationMs : null, caseId: entry.caseId, caseNumber: record.caseNumber
    });
    const user = await guild.client.users.fetch(actorId).catch(() => guild.client.user!);
    const quarantined = record.metadata.source === "quarantine";
    const accountCreated = metadataTimestamp(record.metadata.accountCreatedAt);
    const joinedAt = metadataTimestamp(record.metadata.joinedAt);
    const quarantineLimit = typeof record.metadata.accountAgeDays === "number" ? record.metadata.accountAgeDays : null;
    // Staff see who acted in the log channel; the member in jail never does.
    const staffLine = `● Yetkili: <@${actorId}>`;
    const description = [`● Kullanıcı: <@${entry.userId}> • \`${entry.userId}\``, staffLine,
      `● Sebep: ${escapeMarkdown(action === "jail" ? record.reason : entry.releaseReason ?? "Süre doldu")}`,
      `● Ceza: **#${record.caseNumber}** • Global ID: **#${record.globalCaseNumber}**`,
      ...(action === "jail" ? [`● Bitiş: ${entry.expiresAt ? `<t:${Math.floor(entry.expiresAt.getTime() / 1000)}:F> (<t:${Math.floor(entry.expiresAt.getTime() / 1000)}:R>)` : "Süresiz"}`] : []),
      ...(action === "jail" && quarantined ? [
        accountCreated ? `● Hesap Açılışı: ${accountCreated}` : "",
        joinedAt ? `● Sunucuya Katılım: ${joinedAt}` : "",
        quarantineLimit ? `● Karantina Sınırı: ${quarantineLimit} gün` : ""
      ] : []), extra].filter(Boolean).join("\n");
    const embed = jailEmbed(user, `${emojiMention(action === "jail" ? emojiler.protection.shield : emojiler.common.approve)} ${action === "jail" ? quarantined ? "Yeni Hesap Karantinası" : "Jail Uygulandı" : "Jail Kaldırıldı"}`, description, action === "jail" ? 0xed4245 : 0x2ecc71);
    await sendJailChannel(guild, settings.logChannelId, embed);
    if (action === "jail") {
      const notice = jailEmbed(guild.client.user!, quarantined ? "Hesap İncelemesi" : "Jail Bildirimi", `${description.replace(`${staffLine}\n`, "")}\n\n${quarantined ? "Hesabın yeni olduğu için otomatik olarak bu alana alındın. Yetkililer hesabını inceleyip karantinayı kaldırabilir. Bu kanaldan onlarla iletişim kurabilirsin." : escapeMarkdown(settings.notice)}`, 0xed4245);
      if (settings.imageUrl) notice.setImage(settings.imageUrl);
      await sendJailChannel(guild, settings.channelId, notice);
    }
    await sendOwnerModerationLog(guild.client as LexnayClient, { caseId: entry.caseId, caseNumber: record.caseNumber,
      globalCaseNumber: record.globalCaseNumber, guildId: guild.id, actorId, targetId: entry.userId, action,
      reason: action === "jail" ? record.reason : entry.releaseReason ?? "Süre doldu", status: action === "jail" ? "active" : "revoked",
      createdAt: new Date(), durationMs: record.durationMs, metadata: { jailRoleId: entry.roleId } });
  } catch (error) { logger.error("Jail bildirimi gönderilemedi.", error); }
}

async function sendJailChannel(guild: Guild, channelId: string | null, embed: EmbedBuilder): Promise<void> {
  if (!channelId) return;
  try {
    const channel = await guild.channels.fetch(channelId);
    if (!channel || channel.type !== ChannelType.GuildText) throw new Error("Jail bildirim kanalı bulunamadı.");
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (error) { logger.warn(`Jail bildirimi (${guild.id}/${channelId}): ${jailError(error)}`); }
}

async function reconcileEntry(guild: Guild, entry: JailEntry, environment?: JailEnvironment): Promise<boolean> {
  const settings = await getJailSettings(guild.id);
  const record = (await db.select().from(moderationCases).where(eq(moderationCases.id, entry.caseId)))[0];
  if (!record) {
    // An interrupted reservation has not changed Discord yet.
    await db.delete(jailEntries).where(entryWhere(guild.id, entry.userId));
    return false;
  }
  if (entry.status !== "releasing" && entry.expiresAt && entry.expiresAt.getTime() <= Date.now()) {
    Object.assign(entry, { status: "releasing", releaseActorId: guild.client.user!.id, releaseReason: "Jail süresi doldu" });
    await db.update(jailEntries).set({ status: "releasing", releaseActorId: entry.releaseActorId, releaseReason: entry.releaseReason }).where(entryWhere(guild.id, entry.userId));
  }
  const member = await fetchMember(guild, entry.userId);
  if (entry.status === "releasing") return restoreJail(guild, member, entry, settings);
  if (!member) return false;
  const context = environment ?? await jailEnvironment(guild);
  await enforceJail(guild, member, entry, settings, context.bot, context);
  return false;
}

export async function reconcileJailMember(member: GuildMember): Promise<void> {
  if (busyGuilds.has(member.guild.id)) return;
  await withJailLock(member.guild.id, async () => {
    const entry = await getJailEntry(member.guild.id, member.id);
    if (!entry) return;
    try { await reconcileEntry(member.guild, entry); }
    catch (error) { await recordEntryIssue(member.guild, entry, error); }
  });
}

export async function reconcileJailChannel(channel: GuildBasedChannel): Promise<void> {
  if (channel.isThread() || busyGuilds.has(channel.guild.id)) return;
  await withJailLock(channel.guild.id, async () => {
    const [settings] = await db.select().from(jailSettings).where(eq(jailSettings.guildId, channel.guild.id));
    if (!settings?.roleId || !settings.ready) return;
    try {
      await syncJailChannel(channel, settings, await jailBot(channel.guild));
      // A member-specific allow takes precedence over the jail role deny.
      const affected = (await jailEntriesForGuild(channel.guild.id)).filter((entry) => entry.status !== "releasing"
        && channel.permissionOverwrites.cache.get(entry.userId)?.allow.has(P.ViewChannel));
      if (affected.length) {
        const environment = await jailEnvironment(channel.guild);
        for (const entry of affected) {
          try { await reconcileEntry(channel.guild, entry, environment); }
          catch (error) { await recordEntryIssue(channel.guild, entry, error); }
        }
      }
    }
    catch (error) { await saveJailSettings(channel.guild.id, { issue: jailError(error) }); logger.warn(`Jail kanal izinleri: ${jailError(error)}`); }
  });
}

export function isQuarantineCandidate(member: GuildMember, settings: JailSettings): boolean {
  const joined = member.joinedTimestamp;
  const created = member.user.createdTimestamp;
  return settings.enabled && settings.ready && !settings.resetPending && settings.quarantineEnabled
    && !!settings.quarantineSince && joined !== null && Number.isFinite(joined) && Number.isFinite(created)
    && joined >= settings.quarantineSince.getTime() && joined <= Date.now() && created <= joined
    && joined - created < settings.quarantineDays * dayMs && !member.user.bot && member.id !== member.guild.ownerId
    && !member.permissions.has(P.Administrator) && !settings.managerRoleIds.some((id) => member.roles.cache.has(id));
}

async function queueQuarantine(member: GuildMember, settings: JailSettings): Promise<void> {
  if (!isQuarantineCandidate(member, settings)) return;
  const joinedAt = new Date(member.joinedTimestamp!);
  const accountCreatedAt = new Date(member.user.createdTimestamp);
  await db.insert(jailQuarantines).values({ guildId: member.guild.id, userId: member.id, joinedAt, accountCreatedAt, status: "pending" })
    .onConflictDoUpdate({ target: [jailQuarantines.guildId, jailQuarantines.userId], set: { joinedAt, accountCreatedAt },
      setWhere: eq(jailQuarantines.status, "pending") });
}

export async function handleJailMemberJoin(member: GuildMember): Promise<void> {
  const settings = await getJailSettings(member.guild.id);
  // Save before taking the guild lock: simultaneous joins must not be dropped.
  await queueQuarantine(member, settings);
  await reconcileJailMember(member);
  await processQuarantine(member.guild, member.id);
}

async function processQuarantine(guild: Guild, userId: string): Promise<void> {
  if (busyGuilds.has(guild.id)) return;
  await withJailLock(guild.id, async () => {
    const where = quarantineWhere(guild.id, userId);
    const pending = (await db.select().from(jailQuarantines).where(where))[0];
    if (!pending || pending.status !== "pending") return;
    const settings = await getJailSettings(guild.id);
    if (settings.resetPending || !settings.enabled || !settings.ready || !settings.quarantineEnabled) return;
    if (!settings.quarantineSince || pending.joinedAt < settings.quarantineSince) {
      await db.delete(jailQuarantines).where(where); return;
    }
    try {
      if (await getJailEntry(guild.id, userId)) {
        await db.update(jailQuarantines).set({ status: "applied", issue: "" }).where(where); return;
      }
      const member = await fetchMember(guild, userId);
      if (!member) return;
      if (!isQuarantineCandidate(member, settings)) { await db.delete(jailQuarantines).where(where); return; }
      const age = Math.floor((member.joinedTimestamp! - member.user.createdTimestamp) / dayMs);
      const entry = await applyJailLocked(guild, await jailBot(guild), { targetId: userId,
        reason: `Yeni hesap karantinası: katılımda hesap yaşı ${age} gün, gereken en az ${settings.quarantineDays} gün. Yetkili incelemesi bekleniyor.` }, settings, true);
      await recordHealthEvent(guild.id, "quarantine", "applied", { userId, channelId: settings.channelId, metadata: {
        caseId: entry.caseId,
        accountAgeDays: age,
        limitDays: settings.quarantineDays
      } });
      await db.update(jailQuarantines).set({ status: "applied", issue: "" }).where(where);
    } catch (error) {
      const issue = jailError(error);
      await db.update(jailQuarantines).set({ issue }).where(where);
      if (pending.issue !== issue) {
        logger.warn(`Yeni hesap karantinası (${guild.id}/${userId}): ${issue}`);
        await sendJailChannel(guild, settings.logChannelId, jailEmbed(guild.client.user!, "Karantina İşlemi Bekliyor", `<@${userId}>\n${escapeMarkdown(issue)}`, 0xfee75c));
      }
    }
  });
}

async function sweepQuarantines(client: LexnayClient): Promise<void> {
  const enabled = await db.select().from(jailSettings).where(and(eq(jailSettings.quarantineEnabled, true), eq(jailSettings.enabled, true), eq(jailSettings.ready, true)));
  for (const settings of enabled) {
    const guild = client.guilds.cache.get(settings.guildId);
    const since = settings.quarantineSince?.getTime();
    if (!guild || !since || settings.resetPending || quarantineScans.get(guild.id) === since) continue;
    try {
      // Startup recovery uses REST pages, including members absent from the Gateway cache.
      let after: string | undefined;
      while (true) {
        const members = await guild.members.list({ limit: 1000, ...(after ? { after } : {}) });
        for (const member of members.values()) await queueQuarantine(member, settings);
        if (members.size < 1000) break;
        const next = members.map((member) => member.id).sort().at(-1);
        if (!next || next === after) throw new Error("Üye listesi ilerlemedi.");
        after = next;
      }
      quarantineScans.set(guild.id, since);
    } catch (error) { logger.warn(`Karantina başlangıç kontrolü (${guild.id}): ${jailError(error)}`); }
  }
  let lastGuild = "", lastUser = "";
  while (true) {
    const rows = await db.select().from(jailQuarantines).where(and(eq(jailQuarantines.status, "pending"),
      sql`(${jailQuarantines.guildId}, ${jailQuarantines.userId}) > (${lastGuild}, ${lastUser})`))
      .orderBy(jailQuarantines.guildId, jailQuarantines.userId).limit(100);
    if (!rows.length) break;
    for (const row of rows) {
      lastGuild = row.guildId; lastUser = row.userId;
      const guild = client.guilds.cache.get(row.guildId);
      if (guild) await processQuarantine(guild, row.userId);
    }
  }
}

export async function clearJailQuarantines(guildId: string): Promise<void> {
  await db.delete(jailQuarantines).where(eq(jailQuarantines.guildId, guildId));
  quarantineScans.delete(guildId);
}

export async function sweepJails(client: LexnayClient): Promise<number> {
  if (sweeping) return 0;
  sweeping = true;
  let completed = 0;
  try {
    // Page by primary key so a large guild does not keep every punishment in memory.
    let lastGuild = "";
    let lastUser = "";
    let environment: JailEnvironment | undefined;
    let environmentGuild = "";
    while (true) {
      const entries = await db.select().from(jailEntries)
        .where(sql`(${jailEntries.guildId}, ${jailEntries.userId}) > (${lastGuild}, ${lastUser})`)
        .orderBy(jailEntries.guildId, jailEntries.userId).limit(100);
      if (!entries.length) break;
      for (const entry of entries) {
        lastGuild = entry.guildId; lastUser = entry.userId;
        const guild = client.guilds.cache.get(entry.guildId);
        if (!guild || busyGuilds.has(guild.id)) continue;
        await withJailLock(guild.id, async () => {
          const fresh = await getJailEntry(guild.id, entry.userId);
          if (!fresh) return;
          try {
            const settings = await getJailSettings(guild.id);
            if (fresh.status !== "releasing" && (!fresh.expiresAt || fresh.expiresAt.getTime() > Date.now())) {
              if (environmentGuild !== guild.id || environment?.settings.revision !== settings.revision) {
                environment = await jailEnvironment(guild); environmentGuild = guild.id;
              }
            }
            if (await reconcileEntry(guild, fresh, environmentGuild === guild.id ? environment : undefined)) completed++;
          } catch (error) { await recordEntryIssue(guild, fresh, error); }
        });
      }
    }
    await sweepQuarantines(client);
  } finally { sweeping = false; }
  return completed;
}
