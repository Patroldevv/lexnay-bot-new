import { AuditLogEvent, PermissionFlagsBits, type Client, type Guild, type GuildAuditLogsEntry } from "discord.js";
import { queueGuildLog, safeLogText } from "./guildLogDelivery.js";
import type { MessageSnapshot } from "./guildLogArchive.js";
import { getGuildLogSettings, logDestination } from "./guildLogSettings.js";
import { logger } from "./logger.js";

type DeleteAction = AuditLogEvent.MessageDelete | AuditLogEvent.MessageBulkDelete;
type DeletedMessageAuditCandidate = {
  guildId: string;
  channelId: string;
  authorId: string | null;
  messageId: string;
  content: string | null;
  attachments: string;
  deletedAt: number;
};
type AuditState = {
  since: number;
  counts: Map<string, number>;
  timer: ReturnType<typeof setTimeout> | null;
  running: Promise<void> | null;
  until: number;
  retryAfter: number;
};
const states = new Map<string, AuditState>();
const actions: DeleteAction[] = [AuditLogEvent.MessageDelete, AuditLogEvent.MessageBulkDelete];
const recentDeletedMessages: DeletedMessageAuditCandidate[] = [];
const recentDeletedRetention = 60_000;

export function isDeleteAuditEntry(entry: GuildAuditLogsEntry): boolean {
  return actions.includes(entry.action as DeleteAction);
}

function stateFor(guildId: string): AuditState {
  let state = states.get(guildId);
  if (!state) {
    if (states.size >= 1000) {
      const idle = [...states].find(([, value]) => !value.timer && !value.running);
      if (idle) states.delete(idle[0]);
    }
    state = { since: Date.now(), counts: new Map(), timer: null, running: null, until: 0, retryAfter: 0 };
    states.set(guildId, state);
  }
  return state;
}

function pruneRecentDeletedMessages(): void {
  const oldest = Date.now() - recentDeletedRetention;
  while (recentDeletedMessages.length && recentDeletedMessages[0]!.deletedAt < oldest) recentDeletedMessages.shift();
  while (recentDeletedMessages.length > 1000) recentDeletedMessages.shift();
}

export function rememberDeletedMessageForAudit(snapshot: MessageSnapshot | null, fallback: {
  guildId?: string | null;
  channelId?: string | null;
  messageId: string;
  authorId?: string | null;
}): void {
  const guildId = snapshot?.guildId ?? fallback.guildId;
  const channelId = snapshot?.channelId ?? fallback.channelId;
  if (!guildId || !channelId) return;
  recentDeletedMessages.push({
    guildId, channelId, messageId: snapshot?.messageId ?? fallback.messageId,
    authorId: snapshot?.authorId ?? fallback.authorId ?? null,
    content: snapshot?.content ?? null,
    attachments: snapshot?.attachments ?? "",
    deletedAt: Date.now()
  });
  pruneRecentDeletedMessages();
}

function takeAuditMessageMatches(guildId: string, channelId: string | undefined, targetId: string | null | undefined, increment: number, createdTimestamp: number): DeletedMessageAuditCandidate[] {
  pruneRecentDeletedMessages();
  if (!channelId || increment < 1) return [];
  const candidates = recentDeletedMessages.filter((message) =>
    message.guildId === guildId
    && message.channelId === channelId
    && (!targetId || message.authorId === targetId)
    && Math.abs(message.deletedAt - createdTimestamp) <= 20_000
  );
  if (!candidates.length || candidates.length < increment) return [];
  const matches = candidates.slice(-Math.min(increment, 5));
  for (const match of matches) {
    const index = recentDeletedMessages.indexOf(match);
    if (index >= 0) recentDeletedMessages.splice(index, 1);
  }
  return matches;
}

function auditMessageFields(matches: DeletedMessageAuditCandidate[]): Array<{ name: string; value: string; inline?: boolean }> {
  if (!matches.length) return [];
  if (matches.length === 1) {
    const message = matches[0]!;
    return [
      { name: "Mesaj ID", value: `\`${message.messageId}\``, inline: true },
      { name: "Mesaj İçeriği", value: message.content ? safeLogText(message.content, 1000) : "Mesaj arşivde var ama metin içeriği yok." },
      ...(message.attachments ? [{ name: "Ekler", value: safeLogText(message.attachments, 1000) }] : [])
    ];
  }
  return [{
    name: "Eşleşen Mesajlar",
    value: matches.map((message) => `\`${message.messageId}\` • ${message.content ? safeLogText(message.content, 180) : "Metin yok."}`).join("\n")
  }];
}

export async function logDeleteAuditEntry(entry: GuildAuditLogsEntry, guild: Guild, baseline = false): Promise<void> {
  if (!isDeleteAuditEntry(entry)) return;
  const state = stateFor(guild.id);
  const extra = entry.extra as { count: number; channel?: { id: string } } | null;
  const count = Number(extra?.count);
  if (!Number.isSafeInteger(count) || count < 1) return;
  const previous = state.counts.get(entry.id);
  if (previous !== undefined && count <= previous) return;
  if (state.counts.size >= 200 && !state.counts.has(entry.id)) state.counts.delete(state.counts.keys().next().value!);
  state.counts.set(entry.id, count);

  // An old entry can keep its ID/date while Discord increments its deletion count.
  // Seed unknown historical counts; never label old activity as a new deletion.
  if (previous === undefined && entry.createdTimestamp < state.since - (baseline ? 0 : 1000)) return;
  const bulk = entry.action === AuditLogEvent.MessageBulkDelete;
  const channelId = bulk ? entry.targetId : extra?.channel?.id;
  const increment = count - (previous ?? 0);
  const matchedMessages = takeAuditMessageMatches(guild.id, channelId ?? undefined, bulk ? null : entry.targetId, increment, entry.createdTimestamp);
  await queueGuildLog(guild, bulk ? "messageBulk" : "messageDelete", {
    title: "Mesaj Silme • Denetim Kaydı", user: entry.executor,
    timestamp: previous === undefined ? new Date(entry.createdTimestamp) : new Date(),
    description: matchedMessages.length === 1
      ? "Discord'un yetkili işlem kaydıdır. Mesaj arşiviyle eşleştiği için içerik aşağıya eklendi."
      : "Discord'un yetkili işlem kaydıdır. Tekil mesaj ID'si bildirilmediğinden belirli bir mesaja bağlanmaz.",
    fields: [
      { name: "Silen Yetkili", value: entry.executorId ? `<@${entry.executorId}>` : "Discord bildirmedi.", inline: true },
      { name: "Kanal", value: channelId ? `<#${channelId}>` : "Discord bildirmedi.", inline: true },
      { name: "Mesaj Sayısı", value: String(increment), inline: true },
      ...(!bulk && entry.targetId ? [{ name: "Mesaj Sahibi", value: `<@${entry.targetId}> • \`${entry.targetId}\`` }] : []),
      ...auditMessageFields(matchedMessages),
      ...(previous !== undefined ? [{ name: "Kayıttaki Toplam", value: String(count), inline: true }] : []),
      { name: "Denetim Kaydı", value: `\`${entry.id}\`` }
    ]
  });
}

export async function reconcileDeleteAudit(guild: Guild, baseline = false): Promise<void> {
  const state = stateFor(guild.id);
  if (state.running) return state.running;
  if (state.retryAfter > Date.now()) return;
  state.running = (async () => {
    const settings = await getGuildLogSettings(guild.id);
    if (!logDestination(settings, "messageDelete") && !logDestination(settings, "messageBulk")) return;
    const bot = guild.members.me ?? await guild.members.fetchMe();
    if (!bot.permissions.has(PermissionFlagsBits.ViewAuditLog)) {
      state.retryAfter = Date.now() + 30_000;
      return;
    }
    for (const type of actions) {
      const entries = await guild.fetchAuditLogs({ type, limit: 100 });
      for (const entry of [...entries.entries.values()].reverse()) await logDeleteAuditEntry(entry, guild, baseline);
    }
  })().catch((error: unknown) => {
    state.retryAfter = Date.now() + 30_000;
    logger.warn(`Mesaj silme denetim kaydı okunamadı (${guild.id}): ${error instanceof Error ? error.message : "Discord API hatası"}`);
  }).finally(() => { state.running = null; });
  return state.running;
}

export async function requestDeleteAuditCheck(guild: Guild): Promise<void> {
  const settings = await getGuildLogSettings(guild.id);
  if (!logDestination(settings, "messageDelete") && !logDestination(settings, "messageBulk")) return;
  const state = stateFor(guild.id);
  if (state.retryAfter > Date.now()) return;
  state.until = Date.now() + 7000;
  if (state.timer) return;
  schedule(guild, state, 1500);
}

function schedule(guild: Guild, state: AuditState, delay: number): void {
  state.timer = setTimeout(() => {
    // Keep the timer marker until the request ends so bursts share one REST poll.
    void reconcileDeleteAudit(guild).catch((error) => logger.error("Mesaj denetim kontrolü başarısız.", error)).finally(() => {
      state.timer = null;
      if (states.get(guild.id) === state && state.until > Date.now() && state.retryAfter <= Date.now()) schedule(guild, state, 4000);
    });
  }, delay);
  state.timer.unref();
}

export async function primeDeleteAuditTracking(client: Client): Promise<void> {
  for (const guild of client.guilds.cache.values()) await reconcileDeleteAudit(guild, true);
}

export async function stopDeleteAuditTracking(): Promise<void> {
  const running = [...states.values()].flatMap((state) => {
    if (state.timer) clearTimeout(state.timer);
    state.until = 0;
    return state.running ? [state.running] : [];
  });
  await Promise.all(running);
  states.clear();
}

export function deleteAuditInformation(guild: Guild): string {
  if (guild.members.me && !guild.members.me.permissions.has(PermissionFlagsBits.ViewAuditLog)) {
    return "Yetkili silmelerini kontrol etmek için botta Denetim Kaydını Gör izni gerekiyor.";
  }
  return "Bu log silinen mesajı gösterir; silen kişi bu olayda bildirilmez. Yetkili başka birinin mesajını sildiyse denetim kaydından ayrı log düşer. Kendi mesajını silmek denetim kaydı oluşturmaz.";
}
