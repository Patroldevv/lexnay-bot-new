import { clip } from "./text.js";
import { PermissionFlagsBits as P, type Guild, type GuildMember } from "discord.js";
import { sqlite } from "../database/index.js";
import { componentsV2Flags, infoPanel } from "./componentsV2.js";
import { emojiler, emojiMention } from "../emojiler.js";
import { logger } from "./logger.js";
import type { LexnayClient } from "../client/LexnayClient.js";

export interface TagRewardSettings {
  enabled: boolean;
  roleEnabled: boolean;
  roleId: string | null;
  messageEnabled: boolean;
  channelId: string | null;
  messageTemplate: string;
  revision: number;
}

const defaults: TagRewardSettings = {
  enabled: false,
  roleEnabled: false,
  roleId: null,
  messageEnabled: false,
  channelId: null,
  messageTemplate: "{user} artık **{tag}** sunucu tagını taşıyor!",
  revision: 0,
};

const busy = new Map<string, Promise<void>>();

function read(guildId: string): TagRewardSettings {
  const row = sqlite.prepare("SELECT * FROM tag_reward_settings WHERE guild_id=?").get(guildId);
  return { ...defaults, ...(row ? JSON.parse(String(row.settings_json)) : {}), revision: Number(row?.revision ?? 0) };
}

export async function getTagRewardSettings(guildId: string): Promise<TagRewardSettings> {
  return read(guildId);
}

export async function saveTagRewardSettings(
  guildId: string,
  patch: Partial<TagRewardSettings>,
  expectedRevision?: number,
): Promise<TagRewardSettings> {
  return transact(() => {
    const current = read(guildId);
    if (expectedRevision !== undefined && current.revision !== expectedRevision) throw new Error("Ayarlar başka bir panelden değişti. Paneli yenileyin.");
    const next = { ...current, ...patch };
    for (const key of ["enabled", "roleEnabled", "messageEnabled"] as const) if (typeof next[key] !== "boolean") throw new Error("Geçersiz açık/kapalı ayarı.");
    for (const [key, value] of [["roleId", next.roleId], ["channelId", next.channelId]] as const) if (value !== null && !/^\d{17,20}$/.test(value)) throw new Error(`Geçersiz ${key}.`);
    if (typeof next.messageTemplate !== "string" || !next.messageTemplate.trim() || next.messageTemplate.length > 1000) throw new Error("Mesaj şablonu 1–1000 karakter olmalı.");
    next.revision = current.revision + 1;
    sqlite.prepare("INSERT INTO tag_reward_settings VALUES(?,?,?) ON CONFLICT(guild_id) DO UPDATE SET settings_json=excluded.settings_json,revision=excluded.revision").run(guildId, JSON.stringify(next), next.revision);
    return next;
  });
}

function transact<T>(fn: () => T): T {
  sqlite.exec("BEGIN IMMEDIATE");
  try { const result = fn(); sqlite.exec("COMMIT"); return result; }
  catch (error) { sqlite.exec("ROLLBACK"); throw error; }
}

async function serialize<T>(key: string, work: () => Promise<T>): Promise<T> {
  const previous = busy.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const queued = previous.catch(() => {}).then(() => gate);
  busy.set(key, queued);
  await previous.catch(() => {});
  try { return await work(); }
  finally { release(); if (busy.get(key) === queued) busy.delete(key); }
}

function safeTag(value: string): string {
  return clip(value.replace(/[@*_`~<>]/g, ""), 16);
}

async function announce(member: GuildMember, settings: TagRewardSettings, tag: string): Promise<void> {
  if (!settings.messageEnabled || !settings.channelId) return;
  const channel = await member.guild.channels.fetch(settings.channelId).catch(() => null);
  if (!channel?.isSendable()) return;
  const content = settings.messageTemplate.replaceAll("{user}", `<@${member.id}>`).replaceAll("{tag}", safeTag(tag)).replaceAll("{guild}", member.guild.name);
  const me = member.guild.members.me ?? await member.guild.members.fetchMe();
  if (read(member.guild.id).revision !== settings.revision) return;
  if ("permissionsFor" in channel && !channel.permissionsFor(me)?.has(P.ViewChannel | P.SendMessages)) return;
  await channel.send({ components: infoPanel(`${emojiMention(emojiler.common.active)} Sunucu Tagı Alındı`, [content]) as never, flags: componentsV2Flags, allowedMentions: { users: [member.id], parse: [] } });
}

async function removeTrackedRoles(member: GuildMember, keepRoleId: string | null): Promise<void> {
  const rows = sqlite.prepare("SELECT role_id FROM tag_reward_assignments WHERE guild_id=? AND user_id=?").all(member.guild.id, member.id);
  for (const row of rows) {
    const roleId = String(row.role_id);
    if (roleId === keepRoleId) continue;
    if (member.roles.cache.has(roleId)) {
      const me = member.guild.members.me ?? await member.guild.members.fetchMe();
      const role = await member.guild.roles.fetch(roleId);
      if (role && role.position < me.roles.highest.position && me.permissions.has(P.ManageRoles)) await member.roles.remove(role, "Sunucu tagı ödülü kaldırıldı");
      else throw new Error("Tag ödül rolü kaldırılamıyor; bot izinlerini ve rol sırasını kontrol edin.");
    }
    sqlite.prepare("DELETE FROM tag_reward_assignments WHERE guild_id=? AND user_id=? AND role_id=?").run(member.guild.id, member.id, roleId);
  }
}

/** Reconcile a member's current Discord profile tag against this guild's settings. */
export async function reconcileGuildTag(member: GuildMember, notify = true): Promise<void> {
  await serialize(`${member.guild.id}:${member.id}`, async () => {
    if (member.user.bot) return;
    if (!read(member.guild.id).enabled && !sqlite.prepare("SELECT 1 FROM tag_reward_assignments WHERE guild_id=? AND user_id=? LIMIT 1").get(member.guild.id, member.id)) return;
    const freshUser = await member.user.fetch();
    const settings = read(member.guild.id);
    const identity = freshUser.primaryGuild;
    const tag = identity?.identityEnabled && identity.identityGuildId === member.guild.id && identity.tag ? identity.tag : null;
    const matches = settings.enabled && tag !== null;
    const old = sqlite.prepare("SELECT matched FROM tag_reward_members WHERE guild_id=? AND user_id=?").get(member.guild.id, member.id);
    const justMatched = matches && !Boolean(old?.matched);
    const desiredRole = matches && settings.roleEnabled ? settings.roleId : null;
    let roleError: unknown;
    try {
    // Jail owns temporary member roles until its restoration journal is closed.
    const jailed = sqlite.prepare("SELECT 1 FROM jail_entries WHERE guild_id=? AND user_id=?").get(member.guild.id, member.id);
    if (!jailed) {
    await removeTrackedRoles(member, desiredRole);
    if (desiredRole && !member.roles.cache.has(desiredRole)) {
      const role = await member.guild.roles.fetch(desiredRole).catch(() => null);
      const me = member.guild.members.me ?? await member.guild.members.fetchMe();
      const dangerous = role?.permissions.any(P.Administrator | P.ManageGuild | P.ManageRoles | P.BanMembers | P.KickMembers | P.ManageChannels | P.ManageWebhooks | P.ModerateMembers);
      if (read(member.guild.id).revision !== settings.revision) throw new Error("Tag ayarları işlem sırasında değişti; rol eşitlemesi yeniden denenecek.");
      if (!role || role.id === member.guild.id || role.managed || role.position >= me.roles.highest.position || dangerous || !me.permissions.has(P.ManageRoles)) throw new Error("Ödül rolü artık bot tarafından verilemiyor. Panelden rol ve bot izinlerini kontrol edin.");
      transact(() => sqlite.prepare("INSERT OR IGNORE INTO tag_reward_assignments(guild_id,user_id,role_id,status) VALUES(?,?,?,'pending')").run(member.guild.id, member.id, desiredRole));
      try {
        await member.roles.add(role, "Sunucu tagı ödülü");
        sqlite.prepare("UPDATE tag_reward_assignments SET status='granted' WHERE guild_id=? AND user_id=? AND role_id=?").run(member.guild.id, member.id, desiredRole);
      } catch (error) {
        if (member.roles.cache.has(desiredRole)) sqlite.prepare("UPDATE tag_reward_assignments SET status='granted' WHERE guild_id=? AND user_id=? AND role_id=?").run(member.guild.id, member.id, desiredRole);
        throw error;
      }
    }
    }
    } catch (error) { roleError = error; }
    sqlite.prepare("INSERT INTO tag_reward_members(guild_id,user_id,matched) VALUES(?,?,?) ON CONFLICT(guild_id,user_id) DO UPDATE SET matched=excluded.matched").run(member.guild.id, member.id, Number(matches));
    if (notify && justMatched && tag) await announce(member, settings, tag).catch(error => logger.error("Sunucu tagı duyurusu gönderilemedi.", error));
    if (roleError) throw roleError;
  });
}

/** Apply role enable/disable or role replacement to members previously touched by this feature. */
export async function reconcileTrackedGuildTagRoles(guild: Guild): Promise<void> {
  const rows = sqlite.prepare("SELECT user_id FROM tag_reward_members WHERE guild_id=? AND matched=1 UNION SELECT user_id FROM tag_reward_assignments WHERE guild_id=?").all(guild.id, guild.id);
  let failed = false;
  for (const row of rows) {
    try {
    const userId = String(row.user_id);
    const member = await guild.members.fetch({ user: userId, force: true }).catch((error) => {
      if ((error as { code?: number }).code === 10007) {
        sqlite.prepare("DELETE FROM tag_reward_assignments WHERE guild_id=? AND user_id=?").run(guild.id, userId);
        return null;
      }
      throw error;
    });
    if (member) await reconcileGuildTag(member, false);
    } catch (error) { failed = true; logger.error("Tag rolü yeniden denenecek.", error); }
  }
  if (failed) throw new Error("Bazı tag rolleri eşitlenemedi; otomatik kontrol yeniden deneyecek.");
}

const sweepCursors = new Map<string, string>();
/** Bounded repair of known users; no full server member scans or historical announcements. */
export async function sweepTagRewards(client: LexnayClient): Promise<void> {
  for (const id of sweepCursors.keys()) if (!client.guilds.cache.has(id)) sweepCursors.delete(id);
  for (const guild of client.guilds.cache.values()) {
    const query = sqlite.prepare("SELECT user_id FROM (SELECT user_id FROM tag_reward_members WHERE guild_id=? UNION SELECT user_id FROM tag_reward_assignments WHERE guild_id=?) WHERE user_id>? ORDER BY user_id LIMIT 20");
    let rows = query.all(guild.id, guild.id, sweepCursors.get(guild.id) ?? "");
    if (!rows.length) rows = query.all(guild.id, guild.id, "");
    for (const row of rows) {
      const id = String(row.user_id);
      sweepCursors.set(guild.id, id);
      try {
        const member = await guild.members.fetch({ user: id, force: true });
        await reconcileGuildTag(member, false);
      } catch (error) {
        if ((error as { code?: number }).code === 10007) forgetTagRewardMember(guild.id, id);
        else logger.error("Tag ödül kontrolü yeniden denenecek.", error);
      }
    }
  }
}

export function forgetTagRewardMember(guildId: string, userId: string): void {
  transact(() => {
    sqlite.prepare("DELETE FROM tag_reward_members WHERE guild_id=? AND user_id=?").run(guildId, userId);
    sqlite.prepare("DELETE FROM tag_reward_assignments WHERE guild_id=? AND user_id=?").run(guildId, userId);
  });
}

export async function reconcileTagUserUpdate(client: LexnayClient, userId: string, guildIds: (string | null | undefined)[]): Promise<void> {
  const tracked = sqlite.prepare("SELECT guild_id FROM tag_reward_assignments WHERE user_id=? UNION SELECT guild_id FROM tag_reward_members WHERE user_id=?").all(userId, userId);
  for (const guildId of new Set([...guildIds, ...tracked.map(r => String(r.guild_id))])) {
    if (!guildId) continue;
    const guild = client.guilds.cache.get(guildId);
    if (!guild || !read(guildId).enabled && !tracked.some(r => r.guild_id === guildId)) continue;
    try {
      const member = await guild.members.fetch({ user: userId, force: true });
      await reconcileGuildTag(member);
    } catch (error) {
      if ((error as { code?: number }).code === 10007) forgetTagRewardMember(guildId, userId);
      else logger.error("Tag profil değişikliği işlenemedi.", error);
    }
  }
}
