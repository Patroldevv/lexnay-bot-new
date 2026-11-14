import { clip } from "./text.js";
import { and, eq, lte, sql } from "drizzle-orm";
import { PermissionFlagsBits, type Client, type Guild, type Message, type PartialMessage } from "discord.js";
import { db } from "../database/index.js";
import { guildLogMessages } from "../database/schema/index.js";
import { getGuildLogSettings, logDestination } from "./guildLogSettings.js";
import { logger } from "./logger.js";

export type MessageSnapshot = typeof guildLogMessages.$inferSelect;
export const archiveRetentionDays = 30;
const retention = archiveRetentionDays * 24 * 60 * 60_000;
const deleted = new Map<string, number>();
const scanning = new Set<string>();
let lastPrune = 0;
let pruning: Promise<void> | null = null;

export function messageSnapshot(message: Message | PartialMessage): MessageSnapshot {
  return {
    messageId: message.id, guildId: message.guildId!, channelId: message.channelId,
    authorId: message.author?.id ?? null, authorName: message.author?.username ?? null,
    authorAvatar: message.author?.displayAvatarURL({ size: 128 }) ?? null,
    content: message.content ? clip(message.content, 4000) : null,
    attachments: clip([...message.attachments.values()].slice(0, 10).map((file) => `${file.name}: ${file.url}`).join("\n"), 4000),
    version: message.editedTimestamp ?? message.createdTimestamp ?? Date.now(), recordedAt: Date.now()
  };
}

export async function shouldArchive(guildId: string): Promise<boolean> {
  const settings = await getGuildLogSettings(guildId);
  return (["messageDelete", "messageUpdate", "messageBulk"] as const).some((type) => Boolean(logDestination(settings, type)));
}

export async function rememberLogMessage(message: Message): Promise<void> {
  if (!message.guildId || message.author.id === message.client.user.id || !(await shouldArchive(message.guildId))) return;
  if ((deleted.get(message.id) ?? 0) > Date.now() - 5 * 60_000) return;
  const value = messageSnapshot(message);
  await db.insert(guildLogMessages).values(value).onConflictDoUpdate({
    target: guildLogMessages.messageId, set: value,
    setWhere: lte(guildLogMessages.version, value.version)
  });
  await pruneLogArchive();
}

export async function getMessageSnapshot(message: Message | PartialMessage): Promise<MessageSnapshot | null> {
  const [saved] = await db.select().from(guildLogMessages).where(and(eq(guildLogMessages.messageId, message.id), eq(guildLogMessages.guildId, message.guildId ?? ""))).limit(1);
  if (saved && Date.now() - saved.recordedAt <= retention) return saved;
  return !message.partial ? messageSnapshot(message) : null;
}

export async function forgetLogMessage(message: Message | PartialMessage): Promise<void> {
  if (deleted.size >= 10_000) deleted.delete(deleted.keys().next().value!);
  deleted.set(message.id, Date.now());
  await db.delete(guildLogMessages).where(and(eq(guildLogMessages.messageId, message.id), eq(guildLogMessages.guildId, message.guildId ?? "")));
}

export async function pruneLogArchive(force = false): Promise<void> {
  if (pruning) return pruning;
  if (!force && Date.now() - lastPrune < 5 * 60_000) return;
  lastPrune = Date.now();
  pruning = (async () => {
    for (const [id, at] of deleted) if (Date.now() - at > 5 * 60_000) deleted.delete(id);
    await db.delete(guildLogMessages).where(lte(guildLogMessages.recordedAt, Date.now() - retention));
    // Keep disk usage bounded without loading message bodies into RAM.
    await db.run(sql`DELETE FROM guild_log_messages WHERE message_id IN (
      SELECT message_id FROM (SELECT message_id, ROW_NUMBER() OVER (PARTITION BY guild_id ORDER BY recorded_at DESC) AS n FROM guild_log_messages) WHERE n > 20000
    )`);
    await db.run(sql`DELETE FROM guild_log_messages WHERE message_id IN (SELECT message_id FROM guild_log_messages ORDER BY recorded_at DESC LIMIT -1 OFFSET 100000)`);
  })().finally(() => { pruning = null; });
  return pruning;
}

export type HistoryScan = { channels: number; messages: number; skipped: number; failed: number; busy: boolean };

export async function scanGuildLogHistory(guild: Guild, progress?: (result: HistoryScan) => Promise<void>): Promise<HistoryScan> {
  const result: HistoryScan = { channels: 0, messages: 0, skipped: 0, failed: 0, busy: false };
  if (scanning.has(guild.id)) return { ...result, busy: true };
  if (!(await shouldArchive(guild.id))) return result;
  scanning.add(guild.id);
  try {
    const bot = await guild.members.fetchMe();
    const channels = await guild.channels.fetch();
    const activeThreads = await guild.channels.fetchActiveThreads().catch(() => null);
    const readable = [...channels.values(), ...(activeThreads?.threads.values() ?? [])];
    let updatedAt = Date.now();
    for (const channel of readable) {
      if (!(await shouldArchive(guild.id))) break;
      if (!channel || !channel.isTextBased() || !channel.permissionsFor(bot)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory])) {
        result.skipped++;
        continue;
      }
      try {
        const history = await channel.messages.fetch({ limit: 100, cache: false });
        for (const message of history.values()) {
          if (message.author.id === guild.client.user.id) continue;
          await rememberLogMessage(message);
          result.messages++;
        }
        result.channels++;
      } catch (error) {
        result.failed++;
        logger.warn(`Log geçmişi okunamadı (${guild.id}/${channel.id}): ${error instanceof Error ? error.message : "Discord API hatası"}`);
      }
      if (progress && Date.now() - updatedAt > 4000) { await progress({ ...result }); updatedAt = Date.now(); }
      // Discord REST manages route limits; yield between channels during large scans.
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await pruneLogArchive(true);
    return result;
  } finally {
    scanning.delete(guild.id);
  }
}

export async function restoreGuildLogArchives(client: Client): Promise<void> {
  await pruneLogArchive(true);
  for (const guild of client.guilds.cache.values()) {
    if (!(await shouldArchive(guild.id))) continue;
    await scanGuildLogHistory(guild).catch((error) => logger.error(`Log başlangıç taraması başarısız: ${guild.id}`, error));
  }
}
