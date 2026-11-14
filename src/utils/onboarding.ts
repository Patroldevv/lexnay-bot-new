import { sqlite } from "../database/index.js";
import { logger } from "./logger.js";

/** Bump to ask every server to read and approve again (for example after a privacy change). */
export const TERMS_VERSION = 1;
/** Data of a server that removed the bot is deleted after this many days, unless the bot returns. */
export const GUILD_RETENTION_DAYS = 30;

export interface Onboarding { approved: boolean; acceptedBy: string | null; acceptedAt: number | null; version: number }

const cache = new Map<string, { value: Onboarding; at: number }>();
const cacheMs = 30_000;
const dayMs = 86_400_000;

export function getOnboarding(guildId: string, now = Date.now()): Onboarding {
  const hit = cache.get(guildId);
  if (hit && now - hit.at < cacheMs) return hit.value;
  const row = sqlite.prepare("SELECT version,accepted_by,accepted_at FROM guild_onboarding WHERE guild_id=?").get(guildId);
  const version = Number(row?.version ?? 0);
  const value: Onboarding = {
    approved: version >= TERMS_VERSION && row?.accepted_at != null, version,
    acceptedBy: row?.accepted_by == null ? null : String(row.accepted_by), acceptedAt: row?.accepted_at == null ? null : Number(row.accepted_at)
  };
  if (cache.size >= 5000) cache.delete(cache.keys().next().value!);
  cache.set(guildId, { value, at: now });
  return value;
}

export const isGuildApproved = (guildId: string): boolean => getOnboarding(guildId).approved;

export function approveGuild(guildId: string, userId: string, now = Date.now()): void {
  sqlite.prepare("INSERT INTO guild_onboarding(guild_id,version,accepted_by,accepted_at) VALUES(?,?,?,?) ON CONFLICT(guild_id) DO UPDATE SET version=excluded.version,accepted_by=excluded.accepted_by,accepted_at=excluded.accepted_at,left_at=NULL")
    .run(guildId, TERMS_VERSION, userId, now);
  cache.delete(guildId);
}

/** True when the welcome message was not sent before; the caller then sends it. */
export function claimWelcome(guildId: string, now = Date.now()): boolean {
  sqlite.prepare("INSERT OR IGNORE INTO guild_onboarding(guild_id) VALUES(?)").run(guildId);
  return Number(sqlite.prepare("UPDATE guild_onboarding SET welcomed_at=? WHERE guild_id=? AND welcomed_at IS NULL").run(now, guildId).changes) > 0;
}

export function markGuildLeft(guildId: string, now = Date.now()): void {
  sqlite.prepare("INSERT INTO guild_onboarding(guild_id,left_at) VALUES(?,?) ON CONFLICT(guild_id) DO UPDATE SET left_at=excluded.left_at").run(guildId, now);
  cache.delete(guildId);
}

export function markGuildReturned(guildId: string): void {
  sqlite.prepare("UPDATE guild_onboarding SET left_at=NULL WHERE guild_id=?").run(guildId);
}

/** Deletes every row that belongs to the server. Returns the number of rows removed. */
export function purgeGuildData(guildId: string): number {
  const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;
  const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%drizzle%'").all().map(row => String(row.name));
  const scoped = tables.filter(name => name !== "guild_onboarding" && sqlite.prepare(`PRAGMA table_info(${quote(name)})`).all().some(column => column.name === "guild_id"));
  let removed = 0;
  sqlite.exec("BEGIN IMMEDIATE");
  try {
    // Giveaway child rows are keyed by giveaway id, so they go first.
    for (const child of ["giveaway_entries", "giveaway_condition_stats", "giveaway_winners"]) {
      if (tables.includes(child) && tables.includes("giveaways")) removed += Number(sqlite.prepare(`DELETE FROM ${quote(child)} WHERE giveaway_id IN (SELECT id FROM giveaways WHERE guild_id=?)`).run(guildId).changes);
    }
    for (const name of scoped) removed += Number(sqlite.prepare(`DELETE FROM ${quote(name)} WHERE guild_id=?`).run(guildId).changes);
    sqlite.prepare("DELETE FROM guild_onboarding WHERE guild_id=?").run(guildId);
    sqlite.exec("COMMIT");
  } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
  cache.delete(guildId);
  return removed;
}

/** Purges servers that left more than the retention period ago and are not currently connected. */
export function purgeAbsentGuilds(isPresent: (guildId: string) => boolean, now = Date.now()): string[] {
  const due = sqlite.prepare("SELECT guild_id FROM guild_onboarding WHERE left_at IS NOT NULL AND left_at<?").all(now - GUILD_RETENTION_DAYS * dayMs).map(row => String(row.guild_id));
  const purged: string[] = [];
  for (const guildId of due) {
    if (isPresent(guildId)) { markGuildReturned(guildId); continue; }
    try { logger.info(`Sunucu verisi siliniyor (${guildId}): ${purgeGuildData(guildId)} kayıt.`); purged.push(guildId); }
    catch (error) { logger.error(`Sunucu verisi silinemedi (${guildId}).`, error); }
  }
  return purged;
}
