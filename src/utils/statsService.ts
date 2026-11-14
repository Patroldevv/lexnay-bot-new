import type { Guild } from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { sqlite } from "../database/index.js";
import { isGuildApproved } from "./onboarding.js";
import { TEMPVOICE_BUCKET, isTempRoom } from "./tempVoiceStore.js";
import { logger } from "./logger.js";

export const LOOKBACK_DAYS = 14;
export const RETENTION_DAYS = 30;
export type StatsRange = 1 | 7 | 14;
export type StatsKind = "messages" | "voice";
export interface RankedRow { id: string; value: number }
export interface UserStats {
  rank: { messages: number | null; voice: number | null };
  messages: Record<StatsRange, number>;
  voice: Record<StatsRange, number>;
  topTextChannel: RankedRow | null;
  topVoiceChannel: RankedRow | null;
  /** Oldest to newest, LOOKBACK_DAYS entries. */
  dailyMessages: number[];
  dailyVoice: number[];
}

const DAY = 86_400_000;
const table = { messages: { name: "stats_messages", column: "count" }, voice: { name: "stats_voice", column: "seconds" } } as const;
export const dayKey = (time: number) => new Date(time).toISOString().slice(0, 10);
/** First UTC day included in a window that ends today. */
export const rangeStart = (range: number, now = Date.now()) => dayKey(now - (range - 1) * DAY);

export function recordMessage(guildId: string, userId: string, channelId: string, now = Date.now()): void {
  sqlite
    .prepare("INSERT INTO stats_messages(guild_id,user_id,channel_id,day,count) VALUES(?,?,?,?,1) ON CONFLICT(guild_id,user_id,channel_id,day) DO UPDATE SET count=count+1")
    .run(guildId, userId, channelId, dayKey(now));
}

export function recordVoiceSeconds(guildId: string, userId: string, channelId: string, seconds: number, now = Date.now()): void {
  const whole = Math.floor(seconds);
  if (!Number.isFinite(whole) || whole <= 0) return;
  sqlite
    .prepare("INSERT INTO stats_voice(guild_id,user_id,channel_id,day,seconds) VALUES(?,?,?,?,?) ON CONFLICT(guild_id,user_id,channel_id,day) DO UPDATE SET seconds=seconds+excluded.seconds")
    .run(guildId, userId, channelId, dayKey(now), whole);
}

function total(kind: StatsKind, guildId: string, userId: string, since: string): number {
  const { name, column } = table[kind];
  return Number(sqlite.prepare(`SELECT COALESCE(SUM(${column}),0) AS n FROM ${name} WHERE guild_id=? AND user_id=? AND day>=?`).get(guildId, userId, since)?.n ?? 0);
}

function rankOf(kind: StatsKind, guildId: string, userId: string, since: string, own: number): number | null {
  if (own <= 0) return null;
  const { name, column } = table[kind];
  const ahead = sqlite
    .prepare(`SELECT COUNT(*) AS n FROM (SELECT user_id,SUM(${column}) AS s FROM ${name} WHERE guild_id=? AND day>=? GROUP BY user_id) WHERE s>? OR (s=? AND user_id<?)`)
    .get(guildId, since, own, own, userId);
  return Number(ahead?.n ?? 0) + 1;
}

function topChannel(kind: StatsKind, guildId: string, userId: string, since: string): RankedRow | null {
  const { name, column } = table[kind];
  const row = sqlite
    .prepare(`SELECT channel_id AS id,SUM(${column}) AS value FROM ${name} WHERE guild_id=? AND user_id=? AND day>=? GROUP BY channel_id ORDER BY value DESC,channel_id ASC LIMIT 1`)
    .get(guildId, userId, since);
  return row ? { id: String(row.id), value: Number(row.value) } : null;
}

function daily(kind: StatsKind, guildId: string, userId: string, now: number): number[] {
  const { name, column } = table[kind];
  const rows = sqlite
    .prepare(`SELECT day,SUM(${column}) AS n FROM ${name} WHERE guild_id=? AND user_id=? AND day>=? GROUP BY day`)
    .all(guildId, userId, rangeStart(LOOKBACK_DAYS, now));
  const byDay = new Map(rows.map(row => [String(row.day), Number(row.n)]));
  return Array.from({ length: LOOKBACK_DAYS }, (_, index) => byDay.get(dayKey(now - (LOOKBACK_DAYS - 1 - index) * DAY)) ?? 0);
}

export function getUserStats(guildId: string, userId: string, now = Date.now()): UserStats {
  const since = rangeStart(LOOKBACK_DAYS, now);
  const ranges: StatsRange[] = [1, 7, 14];
  const messages = {} as Record<StatsRange, number>;
  const voice = {} as Record<StatsRange, number>;
  for (const range of ranges) {
    messages[range] = total("messages", guildId, userId, rangeStart(range, now));
    voice[range] = total("voice", guildId, userId, rangeStart(range, now));
  }
  return {
    rank: { messages: rankOf("messages", guildId, userId, since, messages[14]), voice: rankOf("voice", guildId, userId, since, voice[14]) },
    messages, voice,
    topTextChannel: topChannel("messages", guildId, userId, since),
    topVoiceChannel: topChannel("voice", guildId, userId, since),
    dailyMessages: daily("messages", guildId, userId, now),
    dailyVoice: daily("voice", guildId, userId, now),
  };
}

export const PAGE_SIZE = 10;
export interface Page { rows: RankedRow[]; page: number; pages: number; total: number }

function groupedPage(kind: StatsKind, by: "user_id" | "channel_id", guildId: string, range: number, page: number, size: number, now: number): Page {
  const { name, column } = table[kind];
  const since = rangeStart(range, now);
  const count = Number(sqlite.prepare(`SELECT COUNT(*) AS n FROM (SELECT ${by} FROM ${name} WHERE guild_id=? AND day>=? GROUP BY ${by})`).get(guildId, since)?.n ?? 0);
  const pages = Math.max(1, Math.ceil(count / size));
  const current = Math.max(0, Math.min(Math.floor(page) || 0, pages - 1));
  const rows = sqlite
    .prepare(`SELECT ${by} AS id,SUM(${column}) AS value FROM ${name} WHERE guild_id=? AND day>=? GROUP BY ${by} ORDER BY value DESC,${by} ASC LIMIT ? OFFSET ?`)
    .all(guildId, since, size, current * size)
    .map(row => ({ id: String(row.id), value: Number(row.value) }));
  return { rows, page: current, pages, total: count };
}

export const getTopMembers = (kind: StatsKind, guildId: string, range: number, page = 0, size = PAGE_SIZE, now = Date.now()) => groupedPage(kind, "user_id", guildId, range, page, size, now);
export const getTopChannels = (kind: StatsKind, guildId: string, range: number, page = 0, size = PAGE_SIZE, now = Date.now()) => groupedPage(kind, "channel_id", guildId, range, page, size, now);

export function pruneStats(now = Date.now()): void {
  const cutoff = dayKey(now - RETENTION_DAYS * DAY);
  sqlite.prepare("DELETE FROM stats_messages WHERE day<?").run(cutoff);
  sqlite.prepare("DELETE FROM stats_voice WHERE day<?").run(cutoff);
}

type VoiceRow = { user_id: string; channel_id: string; accounted_at: number };
const pending = new Map<string, Promise<void>>();
const botUsers = new Map<string, boolean>();

/** Voice states lose their member once the member cache is swept, so unknown members are fetched once and remembered. */
async function isBotMember(guild: Guild, state: { id: string; member?: { user: { bot: boolean } } | null }): Promise<boolean> {
  if (state.member) return state.member.user.bot;
  const known = botUsers.get(state.id);
  if (known !== undefined) return known;
  const member = await guild.members.fetch(state.id).catch(() => null);
  if (!member) return false;
  if (botUsers.size >= 5000) botUsers.delete(botUsers.keys().next().value!);
  botUsers.set(state.id, member.user.bot);
  return member.user.bot;
}

/** Credits the interval since the previous heartbeat to the channel the member was in, then snapshots who is in voice now. */
export async function reconcileStatsVoice(guild: Guild, reset = false, now = Date.now()): Promise<void> {
  const previous = pending.get(guild.id) ?? Promise.resolve();
  const operation = previous.catch(() => {}).then(async () => {
    // Resolve who is in voice first, so credit and the new snapshot are written together without awaits in between.
    const active: { userId: string; channelId: string }[] = [];
    // Activity is only recorded once the server has approved the bot.
    for (const state of isGuildApproved(guild.id) ? guild.voiceStates.cache.values() : []) {
      if (!state.channelId || state.channelId === guild.afkChannelId || await isBotMember(guild, state)) continue;
      // Rooms come and go, so all of them share one entry in the activity rankings.
      active.push({ userId: state.id, channelId: isTempRoom(state.channelId) ? TEMPVOICE_BUCKET : state.channelId });
    }
    const rows = reset ? [] : (sqlite.prepare("SELECT user_id,channel_id,accounted_at FROM stats_voice_sessions WHERE guild_id=?").all(guild.id) as unknown as VoiceRow[]);
    for (const row of rows) {
      // Unobserved time is never credited: only the latest heartbeat interval counts.
      const elapsed = Math.max(0, Math.min(90_000, now - row.accounted_at)) / 1000;
      recordVoiceSeconds(guild.id, row.user_id, row.channel_id, elapsed, now);
    }
    sqlite.exec("BEGIN IMMEDIATE");
    try {
      sqlite.prepare("DELETE FROM stats_voice_sessions WHERE guild_id=?").run(guild.id);
      const insert = sqlite.prepare("INSERT INTO stats_voice_sessions(guild_id,user_id,channel_id,accounted_at) VALUES(?,?,?,?)");
      for (const item of active) insert.run(guild.id, item.userId, item.channelId, now);
      sqlite.exec("COMMIT");
    } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
  });
  pending.set(guild.id, operation);
  try { await operation; } finally { if (pending.get(guild.id) === operation) pending.delete(guild.id); }
}

export async function startStatsTracking(client: LexnayClient): Promise<void> {
  pruneStats();
  for (const guild of client.guilds.cache.values()) await reconcileStatsVoice(guild, true).catch(error => logger.error("İstatistik ses başlangıcı başarısız.", error));
  let running = false;
  setInterval(() => {
    if (running) return;
    running = true;
    void (async () => {
      for (const guild of client.guilds.cache.values()) await reconcileStatsVoice(guild).catch(error => logger.error("İstatistik ses kontrolü başarısız.", error));
    })().finally(() => { running = false; });
  }, 60_000).unref();
  setInterval(() => { try { pruneStats(); } catch (error) { logger.error("İstatistik temizliği başarısız.", error); } }, 6 * 3_600_000).unref();
}
