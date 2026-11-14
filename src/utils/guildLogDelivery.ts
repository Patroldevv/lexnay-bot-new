import { clip as safeClip } from "./text.js";
import { AttachmentBuilder, EmbedBuilder, escapeMarkdown, type Guild, type User, type PartialUser } from "discord.js";
import { emojiler, emojiMention } from "../emojiler.js";
import { canSendLog, getGuildLogSettings, isLogChannel, logDestination, logTypes, type LogType } from "./guildLogSettings.js";
import { logger } from "./logger.js";
import { componentsV2Flags, infoPanel } from "./componentsV2.js";

export type LogUser = Pick<User | PartialUser, "id" | "username" | "displayAvatarURL">;
export type GuildLogEntry = {
  componentsV2?: boolean;
  title: string;
  description?: string;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  user?: LogUser | null;
  color?: number;
  timestamp?: Date;
  transcript?: string;
};

type Job = { type: LogType; entry: GuildLogEntry };
type Queue = { jobs: Job[]; dropped: number; done: Promise<void> };
const queues = new Map<string, Queue>();
const failures = new Map<string, { at: number; message: string }>();
let pending = 0;

export function safeLogText(value: string, max = 900): string {
  return clip(escapeMarkdown(value).replace(/@/g, "@\u200b"), max);
}

function clip(value: string, max: number): string {
  return value.length > max ? `${safeClip(value, max - 3)}...` : value;
}

export function buildGuildLogEmbed(guild: Guild, type: LogType, entry: GuildLogEntry): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(entry.color ?? 0x5865f2)
    .setTitle(`${emojiMention(emojiler.common.list)} ${clip(entry.title, 180)}`)
    .setTimestamp(entry.timestamp ?? new Date())
    .setFooter({ text: clip(`${guild.name} • ${logTypes[type]}`, 200), ...(entry.user ? { iconURL: entry.user.displayAvatarURL({ size: 128 }) } : {}) });
  const icon = guild.iconURL({ size: 128 });
  if (icon) embed.setThumbnail(icon);
  if (entry.user) embed.setAuthor({ name: clip(entry.user.username ?? entry.user.id, 100), iconURL: entry.user.displayAvatarURL({ size: 128 }) });
  if (entry.description) embed.setDescription(clip(entry.description, 1500));
  let remaining = 5400 - embed.length;
  for (const field of (entry.fields ?? []).slice(0, 20)) {
    if (remaining < 50) break;
    const name = clip(field.name, 150);
    if (remaining <= name.length + 3) break;
    const value = clip(field.value || "Yok", Math.min(1024, remaining - name.length));
    embed.addFields({ name, value, inline: field.inline ?? false });
    remaining -= name.length + value.length;
  }
  return embed;
}

export function lastLogFailure(guildId: string): string | null {
  return failures.get(guildId)?.message ?? null;
}

function recordFailure(guildId: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  const previous = failures.get(guildId);
  if (!previous || Date.now() - previous.at > 60_000) logger.warn(`Sunucu logu gönderilemedi (${guildId}): ${message}`);
  if (failures.size >= 1000) failures.delete(failures.keys().next().value!);
  failures.set(guildId, { at: previous && Date.now() - previous.at < 60_000 ? previous.at : Date.now(), message });
}

export async function queueGuildLog(guild: Guild, type: LogType, entry: GuildLogEntry): Promise<void> {
  try {
    const settings = await getGuildLogSettings(guild.id);
    if (!logDestination(settings, type)) return;
    let queue = queues.get(guild.id);
    if (!queue && pending >= 2000) {
      recordFailure(guild.id, new Error("Log kuyruğu dolu; bu olay gönderilemedi."));
      return;
    }
    if (!queue) {
      queue = { jobs: [], dropped: 0, done: Promise.resolve() };
      queues.set(guild.id, queue);
    }
    if (queue.jobs.length >= 200 || pending >= 2000) {
      queue.dropped++;
      return;
    }
    queue.jobs.push({ type, entry: { ...entry, timestamp: entry.timestamp ?? new Date() } });
    pending++;
    if (queue.jobs.length === 1) {
      // The running job stays in the array until sent, so only one worker owns each guild.
      queue.done = drain(guild, queue);
    }
  } catch (error) {
    recordFailure(guild.id, error);
  }
}

async function drain(guild: Guild, queue: Queue): Promise<void> {
  try {
    while (queue.jobs.length) {
      const job = queue.jobs[0]!;
      try {
        const settings = await getGuildLogSettings(guild.id);
        const channelId = logDestination(settings, job.type);
        if (!channelId) continue;
        const channel = guild.channels.cache.get(channelId) ?? await guild.channels.fetch(channelId);
        const member = guild.members.me ?? await guild.members.fetchMe();
        if (!channel || channel.guild.id !== guild.id || (job.entry.componentsV2 ? !isLogChannel(channel) || !channel.permissionsFor(member)?.has(["ViewChannel", "SendMessages"]) : !canSendLog(channel, member)) || !channel.isTextBased() || !channel.isSendable()) {
          throw new Error(job.entry.componentsV2 ? "Log kanalı bulunamadı veya Kanalı Gör / Mesaj Gönder izni eksik." : "Log kanalı bulunamadı veya Kanalı Gör / Mesaj Gönder / Bağlantı Yerleştir izni eksik.");
        }
        const embed = job.entry.componentsV2 ? null : buildGuildLogEmbed(guild, job.type, job.entry);
        const dropped = queue.dropped;
        if (dropped && embed) embed.addFields({ name: "Yoğunluk Bildirimi", value: `${dropped} olay kuyruk sınırı nedeniyle ayrıntılı gönderilemedi.` });
        const files = job.entry.transcript && channel.permissionsFor(member)?.has("AttachFiles")
          ? [new AttachmentBuilder(Buffer.from(job.entry.transcript.slice(0, 150_000), "utf8"), { name: "silinen-mesajlar.txt" })]
          : [];
        if (job.entry.componentsV2) await channel.send({ components: infoPanel(`${emojiMention(emojiler.common.message)} ${job.entry.title}`, [job.entry.description ?? "", ...(job.entry.fields ?? []).map(f => `**${f.name}:** ${f.value}`), ...(dropped ? [`Yoğunluk: ${dropped} olay kuyruk sınırı nedeniyle ayrıntılı gönderilemedi.`] : [])].filter(Boolean)) as never, flags: componentsV2Flags, allowedMentions: { parse: [] } });
        else await channel.send({ embeds: [embed!], files, allowedMentions: { parse: [], repliedUser: false } });
        queue.dropped -= dropped;
        failures.delete(guild.id);
      } catch (error) {
        recordFailure(guild.id, error);
      } finally {
        queue.jobs.shift();
        pending--;
      }
    }
  } finally {
    queues.delete(guild.id);
  }
}

export async function flushGuildLogs(): Promise<void> {
  await Promise.all([...queues.values()].map((queue) => queue.done));
}

export async function logProtectionEvent(guild: Guild, title: string, fields: NonNullable<GuildLogEntry["fields"]>, user?: User | PartialUser | null): Promise<void> {
  await queueGuildLog(guild, "protection", { title, fields, user: user ?? null, color: 0xe74c3c });
}
