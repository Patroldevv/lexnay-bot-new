import { randomUUID } from "node:crypto";
import {
  PermissionFlagsBits,
  type GuildMember,
  type Message,
} from "discord.js";
import { sqlite } from "../database/index.js";
import { config } from "../config.js";
import { levelFromXp, levelThreshold } from "./levelCurve.js";

export interface LevelSettings {
  enabled: boolean;
  textMin: number;
  textMax: number;
  textCooldown: number;
  voiceRate: number;
  voiceDailyMinutes: number;
  voiceEnabled: boolean;
  voiceMinMembers: number;
  includeVoice: boolean;
  excludedChannelIds: string[];
  excludedRoleIds: string[];
  managerRoleIds: string[];
  announceChannelId: string | null;
  stackRewards: boolean;
  revision: number;
  levelBase: number;
  levelGrowth: number;
  announceTemplate: string;
}
export interface LevelProfile {
  guildId: string;
  userId: string;
  textXp: number;
  voiceXp: number;
  totalXp: number;
  level: number;
  rank: number;
}
export interface LevelAward {
  profile: LevelProfile;
  previousLevel: number;
}
const deliveredMessages = new Map<string, number>();
const defaults: LevelSettings = {
  enabled: false,
  textMin: 15,
  textMax: 25,
  textCooldown: 60,
  voiceRate: 5,
  voiceDailyMinutes: 120,
  voiceEnabled: true,
  voiceMinMembers: 2,
  includeVoice: true,
  excludedChannelIds: [],
  excludedRoleIds: [],
  managerRoleIds: [],
  announceChannelId: null,
  stackRewards: false,
  revision: 0,
  levelBase: 100,
  levelGrowth: 50,
  announceTemplate: "{user} seviye {level} oldu.",
};
export { levelThreshold, levelFromXp };
function transaction<T>(work: () => T): T {
  sqlite.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    sqlite.exec("COMMIT");
    return result;
  } catch (error) {
    sqlite.exec("ROLLBACK");
    throw error;
  }
}
function settings(guildId: string): LevelSettings {
  const row = sqlite
    .prepare("SELECT * FROM level_settings WHERE guild_id=?")
    .get(guildId);
  return {
    ...defaults,
    excludedChannelIds: [],
    excludedRoleIds: [],
    managerRoleIds: [],
    ...(row ? JSON.parse(String(row.settings_json)) : {}),
    revision: Number(row?.revision ?? 0),
  };
}
export async function getLevelSettings(
  guildId: string,
): Promise<LevelSettings> {
  return settings(guildId);
}
export async function saveLevelSettings(
  guildId: string,
  patch: Partial<LevelSettings>,
  actorId = "system",
  expectedRevision?: number,
): Promise<LevelSettings> {
  return transaction(() => {
    if (
      expectedRevision !== undefined &&
      settings(guildId).revision !== expectedRevision
    )
      throw new Error("Bu panel eski. Paneli yeniden açın.");
    const previous = settings(guildId);
    const next = { ...previous, ...patch };
    for (const [key, min, max] of [
      ["textMin", 1, 1000],
      ["textMax", 1, 1000],
      ["textCooldown", 5, 86400],
      ["voiceRate", 1, 1000],
      ["voiceDailyMinutes", 1, 1440],
      ["voiceMinMembers", 1, 99],
      ["levelBase", 1, 10000],
      ["levelGrowth", 1, 10000],
    ] as const)
      if (
        !Number.isSafeInteger(next[key]) ||
        next[key] < min ||
        next[key] > max
      )
        throw new Error(`Geçersiz ${key} değeri.`);
    if (next.textMin > next.textMax)
      throw new Error("Minimum XP maksimumdan büyük olamaz.");
    for (const key of [
      "enabled",
      "voiceEnabled",
      "includeVoice",
      "stackRewards",
    ] as const)
      if (typeof next[key] !== "boolean")
        throw new Error("Geçersiz aktiflik değeri.");
    for (const key of [
      "excludedChannelIds",
      "excludedRoleIds",
      "managerRoleIds",
    ] as const) {
      if (
        !Array.isArray(next[key]) ||
        next[key].length > 100 ||
        next[key].some(
          (id) => typeof id !== "string" || !/^\d{17,20}$/.test(id),
        )
      )
        throw new Error("Geçersiz rol veya kanal listesi.");
      next[key] = [...new Set(next[key])];
    }
    if (
      typeof next.announceTemplate !== "string" ||
      !next.announceTemplate.trim() ||
      next.announceTemplate.length > 1000
    )
      throw new Error("Bildirim şablonu 1-1000 karakter olmalı.");
    if (
      next.announceChannelId !== null &&
      !/^\d{17,20}$/.test(next.announceChannelId)
    )
      throw new Error("Geçersiz bildirim kanalı.");
    next.revision = previous.revision + 1;
    sqlite
      .prepare(
        "INSERT INTO level_settings VALUES(?,?,?) ON CONFLICT(guild_id) DO UPDATE SET settings_json=excluded.settings_json,revision=excluded.revision",
      )
      .run(guildId, JSON.stringify(next), next.revision);
    // Only settings that change a member's level or reward role force a guild-wide resync.
    if (next.includeVoice !== previous.includeVoice)
      sqlite
        .prepare(
          "UPDATE level_profiles SET total_xp=text_xp + CASE WHEN ? THEN voice_xp ELSE 0 END WHERE guild_id=?",
        )
        .run(Number(next.includeVoice), guildId);
    if (
      (
        [
          "enabled",
          "includeVoice",
          "stackRewards",
          "levelBase",
          "levelGrowth",
        ] as const
      ).some((key) => next[key] !== previous[key])
    )
      sqlite
        .prepare("UPDATE level_profiles SET reward_pending=1 WHERE guild_id=?")
        .run(guildId);
    audit(guildId, "", actorId, "settings", { before: previous, after: next });
    return next;
  });
}
function profile(
  guildId: string,
  userId: string,
  s: LevelSettings = settings(guildId),
  knownRank?: number,
): LevelProfile {
  const row = sqlite
    .prepare("SELECT * FROM level_profiles WHERE guild_id=? AND user_id=?")
    .get(guildId, userId);
  const totalXp = Number(row?.total_xp ?? 0);
  const rank =
    knownRank ??
    Number(
      sqlite
        .prepare(
          "SELECT COUNT(*) AS n FROM level_profiles WHERE guild_id=? AND present=1 AND (total_xp>? OR (total_xp=? AND user_id<?))",
        )
        .get(guildId, totalXp, totalXp, userId)?.n ?? 0,
    ) + 1;
  return {
    guildId,
    userId,
    textXp: Number(row?.text_xp ?? 0),
    voiceXp: Number(row?.voice_xp ?? 0),
    totalXp,
    level: levelFromXp(totalXp, s.levelBase, s.levelGrowth),
    rank,
  };
}
export async function getLevelProfile(
  guildId: string,
  userId: string,
): Promise<LevelProfile> {
  return profile(guildId, userId);
}
function ensureProfile(guildId: string, userId: string) {
  sqlite
    .prepare(
      "INSERT INTO level_profiles(guild_id,user_id)VALUES(?,?) ON CONFLICT(guild_id,user_id) DO UPDATE SET present=1",
    )
    .run(guildId, userId);
}
function audit(
  guildId: string,
  userId: string,
  actorId: string,
  action: string,
  details: unknown,
) {
  sqlite
    .prepare("INSERT INTO level_audit_logs VALUES(?,?,?,?,?,?,?)")
    .run(
      randomUUID(),
      guildId,
      userId,
      actorId,
      action,
      JSON.stringify(details),
      Date.now(),
    );
}
export async function awardTextXp(
  message: Message,
): Promise<LevelAward | null> {
  if (
    !message.guild ||
    message.author.bot ||
    message.webhookId ||
    !message.content.trim() ||
    message.content.startsWith(config.prefix)
  )
    return null;
  const guildId = message.guild.id,
    userId = message.author.id,
    initialSettings = settings(guildId);
  let s = initialSettings;
  if (!s.enabled) return null;
  if (s.excludedRoleIds.length && message.guild.members?.fetch) {
    const member = await message.guild.members.fetch(userId).catch(() => null);
    s = settings(guildId);
    if (!member || s.excludedRoleIds.some((id) => member.roles.cache.has(id)))
      return null;
  }
  if (
    !s.enabled ||
    s.excludedChannelIds.includes(message.channelId) ||
    (message.channel &&
      "parentId" in message.channel &&
      message.channel.parentId !== null &&
      s.excludedChannelIds.includes(message.channel.parentId)) ||
    (message.channel?.isThread?.() && message.channel.parent?.parentId && s.excludedChannelIds.includes(message.channel.parent.parentId)) ||
    s.excludedRoleIds.some((id) => message.member?.roles.cache.has(id))
  )
    return null;
  const messageKey = message.id ? `${guildId}:${message.id}` : null;
  const stamp = Date.now();
  for (const [key, expiry] of deliveredMessages) {
    if (expiry > stamp) break;
    deliveredMessages.delete(key);
  }
  if (messageKey && deliveredMessages.has(messageKey)) return null;
  const award = transaction(() => {
    const now = Date.now();
    ensureProfile(guildId, userId);
    const previousLevel = profile(guildId, userId).level;
    const xp =
      s.textMin + Math.floor(Math.random() * (s.textMax - s.textMin + 1));
    const result = sqlite
      .prepare(
        "UPDATE level_profiles SET reward_pending=1,text_xp=text_xp+?,total_xp=total_xp+?,last_text_xp_at=?,updated_at=? WHERE guild_id=? AND user_id=? AND last_text_xp_at<=?",
      )
      .run(xp, xp, now, now, guildId, userId, now - s.textCooldown * 1000);
    return Number(result.changes)
      ? { profile: profile(guildId, userId), previousLevel }
      : null;
  });
  if (award && messageKey) {
    if (deliveredMessages.size >= 10000)
      deliveredMessages.delete(deliveredMessages.keys().next().value!);
    deliveredMessages.set(messageKey, stamp + 3600000);
  }
  return award;
}

export async function awardVoiceXp(
  guildId: string,
  userId: string,
  seconds: number,
  now = Date.now(),
  expectedAccountedAt?: number,
): Promise<LevelAward | null> {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const s = settings(guildId);
  if (!s.enabled || !s.voiceEnabled) return null;
  return transaction(() => {
    if (expectedAccountedAt !== undefined) {
      const claim = sqlite
        .prepare(
          "UPDATE level_voice_sessions SET accounted_at=? WHERE guild_id=? AND user_id=? AND accounted_at=?",
        )
        .run(now, guildId, userId, expectedAccountedAt);
      if (!Number(claim.changes)) return null;
    }
    ensureProfile(guildId, userId);
    const row = sqlite
      .prepare("SELECT * FROM level_profiles WHERE guild_id=? AND user_id=?")
      .get(guildId, userId)!;
    const day = new Date(now).toISOString().slice(0, 10);
    const used = row.voice_day === day ? Number(row.voice_seconds) : 0;
    const add = Math.max(
      0,
      Math.min(Math.floor(seconds), s.voiceDailyMinutes * 60 - used),
    );
    const xp =
      Math.floor(((used + add) * s.voiceRate) / 60) -
      Math.floor((used * s.voiceRate) / 60);
    const previousLevel = profile(guildId, userId).level;
    sqlite
      .prepare(
        "UPDATE level_profiles SET reward_pending=1,voice_xp=voice_xp+?,total_xp=total_xp+?,voice_day=?,voice_seconds=?,updated_at=? WHERE guild_id=? AND user_id=?",
      )
      .run(xp, s.includeVoice ? xp : 0, day, used + add, now, guildId, userId);
    return xp ? { profile: profile(guildId, userId), previousLevel } : null;
  });
}
export async function adjustLevelXp(
  guildId: string,
  userId: string,
  delta: number,
  actorId: string,
  reason: string,
): Promise<LevelProfile> {
  if (!Number.isSafeInteger(delta) || Math.abs(delta) > 100000000)
    throw new Error("XP miktarı geçersiz.");
  return transaction(() => {
    ensureProfile(guildId, userId);
    const before = profile(guildId, userId),
      initialSettings = settings(guildId);
    let s = initialSettings;
    const desired = Math.max(0, before.totalXp + delta);
    const voiceXp = s.includeVoice
      ? Math.min(before.voiceXp, desired)
      : before.voiceXp;
    const textXp = s.includeVoice ? desired - voiceXp : desired;
    sqlite
      .prepare(
        "UPDATE level_profiles SET reward_pending=1,text_xp=?,voice_xp=?,total_xp=?,updated_at=? WHERE guild_id=? AND user_id=?",
      )
      .run(textXp, voiceXp, desired, Date.now(), guildId, userId);
    audit(guildId, userId, actorId, "xp-adjust", {
      delta,
      reason,
      before: before.totalXp,
      after: desired,
    });
    return profile(guildId, userId);
  });
}
export async function resetLevelProfile(
  guildId: string,
  userId: string,
  actorId: string,
): Promise<LevelProfile> {
  return transaction(() => {
    ensureProfile(guildId, userId);
    sqlite
      .prepare(
        "UPDATE level_profiles SET reward_pending=1,text_xp=0,voice_xp=0,total_xp=0 WHERE guild_id=? AND user_id=?",
      )
      .run(guildId, userId);
    audit(guildId, userId, actorId, "reset", { after: 0 });
    return profile(guildId, userId);
  });
}
export async function getLevelLeaderboard(
  guildId: string,
  page = 0,
): Promise<{ entries: LevelProfile[]; page: number; total: number }> {
  const s = settings(guildId);
  const total = Number(
    sqlite
      .prepare(
        "SELECT count(*) AS n FROM level_profiles WHERE guild_id=? AND present=1",
      )
      .get(guildId)?.n ?? 0,
  );
  page = Math.max(
    0,
    Math.min(Math.floor(page) || 0, Math.max(0, Math.ceil(total / 10) - 1)),
  );
  const rows = sqlite
    .prepare(
      "SELECT user_id FROM level_profiles WHERE guild_id=? AND present=1 ORDER BY total_xp DESC,user_id ASC LIMIT 10 OFFSET ?",
    )
    .all(guildId, page * 10);
  return {
    entries: rows.map((row, index) =>
      profile(guildId, String(row.user_id), s, page * 10 + index + 1),
    ),
    page,
    total,
  };
}
export async function getLevelRewards(
  guildId: string,
): Promise<{ level: number; roleId: string }[]> {
  return sqlite
    .prepare(
      "SELECT level,role_id FROM level_rewards WHERE guild_id=? ORDER BY level",
    )
    .all(guildId)
    .map((row) => ({ level: Number(row.level), roleId: String(row.role_id) }));
}
export async function saveLevelReward(
  guildId: string,
  level: number,
  roleId: string | null,
  actorId = "system",
  expectedRevision?: number,
): Promise<void> {
  return transaction(() => {
    const current = settings(guildId);
    if (expectedRevision !== undefined && current.revision !== expectedRevision) throw new Error("Ayarlar başka bir panelden değişti. Paneli yenileyin.");
    sqlite.prepare("INSERT OR IGNORE INTO level_settings VALUES(?,?,?)").run(guildId, JSON.stringify(current), current.revision);
    if (!Number.isSafeInteger(level) || level < 1 || level > 10000)
      throw new Error("Seviye 1-10000 arasında olmalı.");
    if (roleId === null)
      sqlite
        .prepare("DELETE FROM level_rewards WHERE guild_id=? AND level=?")
        .run(guildId, level);
    else {
      if (!/^\d{17,20}$/.test(roleId) || roleId === guildId)
        throw new Error("Geçersiz rol.");
      sqlite
        .prepare(
          "INSERT INTO level_rewards VALUES(?,?,?) ON CONFLICT(guild_id,level) DO UPDATE SET role_id=excluded.role_id",
        )
        .run(guildId, level, roleId);
    }
    sqlite
      .prepare("UPDATE level_profiles SET reward_pending=1 WHERE guild_id=?")
      .run(guildId);
    sqlite
      .prepare("UPDATE level_settings SET revision=revision+1 WHERE guild_id=?")
      .run(guildId);
    audit(guildId, "", actorId, "reward", { level, roleId });
  });
}
export async function syncLevelRewards(member: GuildMember): Promise<void> {
  const s = settings(member.guild.id);
  if (!s.enabled) return;
  const me = member.guild.members.me ?? (await member.guild.members.fetchMe());
  if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) return;
  const p = profile(member.guild.id, member.id);
  const rewards = await getLevelRewards(member.guild.id);
  const eligible = rewards.filter((r) => r.level <= p.level);
  const wanted = new Set(
    (s.stackRewards ? eligible : eligible.slice(-1)).map((r) => r.roleId),
  );
  const tracked = new Set(
    sqlite
      .prepare(
        "SELECT role_id FROM level_reward_assignments WHERE guild_id=? AND user_id=?",
      )
      .all(member.guild.id, member.id)
      .map((r) => String(r.role_id)),
  );
  let blocked = false;
  for (const roleId of new Set([...wanted, ...tracked])) {
    const role = await member.guild.roles.fetch(roleId);
    if (!role) {
      sqlite
        .prepare(
          "DELETE FROM level_reward_assignments WHERE guild_id=? AND user_id=? AND role_id=?",
        )
        .run(member.guild.id, member.id, roleId);
      continue;
    }
    const dangerous = role.permissions.any(
      PermissionFlagsBits.Administrator |
        PermissionFlagsBits.ManageRoles |
        PermissionFlagsBits.ManageGuild |
        PermissionFlagsBits.BanMembers |
        PermissionFlagsBits.KickMembers |
        PermissionFlagsBits.ManageWebhooks |
        PermissionFlagsBits.ManageChannels |
        PermissionFlagsBits.ModerateMembers,
    );
    if (
      role.managed ||
      role.id === member.guild.id ||
      role.position >= me.roles.highest.position ||
      dangerous
    ) {
      blocked = true;
      continue;
    }
    if (wanted.has(roleId)) {
      if (!member.roles.cache.has(roleId)) {
        await member.roles.add(role, "Seviye ödülü");
        sqlite
          .prepare(
            "INSERT OR IGNORE INTO level_reward_assignments VALUES(?,?,?)",
          )
          .run(member.guild.id, member.id, roleId);
      }
    } else if (tracked.has(roleId)) {
      if (member.roles.cache.has(roleId))
        await member.roles.remove(role, "Seviye ödülü güncellemesi");
      sqlite
        .prepare(
          "DELETE FROM level_reward_assignments WHERE guild_id=? AND user_id=? AND role_id=?",
        )
        .run(member.guild.id, member.id, roleId);
    }
  }
  if (!blocked && settings(member.guild.id).revision === s.revision) {
    sqlite
      .prepare(
        "UPDATE level_profiles SET reward_pending=0 WHERE guild_id=? AND user_id=? AND total_xp=?",
      )
      .run(member.guild.id, member.id, p.totalXp);
  }
}

export function setLevelMemberPresent(
  guildId: string,
  userId: string,
  present: boolean,
): void {
  sqlite
    .prepare(
      "UPDATE level_profiles SET present=? WHERE guild_id=? AND user_id=?",
    )
    .run(Number(present), guildId, userId);
}
