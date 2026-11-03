import { eq } from "drizzle-orm";
import { ChannelType, PermissionFlagsBits, type GuildBasedChannel, type GuildMember } from "discord.js";
import { db } from "../database/index.js";
import { guildLogSettings } from "../database/schema/index.js";

export const logTypes = {
  messageDelete: "Mesaj Silme",
  messageUpdate: "Mesaj Düzenleme",
  messageBulk: "Toplu Mesaj Silme",
  voice: "Ses Hareketleri",
  member: "Üye Hareketleri",
  moderation: "Moderasyon",
  channel: "Kanal ve Konular",
  role: "Rol Değişiklikleri",
  guild: "Sunucu Ayarları",
  protection: "Koruma Olayları",
  giveaway: "Çekiliş Olayları"
} as const;

export type LogType = keyof typeof logTypes;
export type LogSettings = typeof guildLogSettings.$inferSelect;
const cache = new Map<string, { value: LogSettings; expires: number }>();

export async function getGuildLogSettings(guildId: string, fresh = false): Promise<LogSettings> {
  const cached = cache.get(guildId);
  if (!fresh && cached && cached.expires > Date.now()) return cached.value;
  const [row] = await db.select().from(guildLogSettings).where(eq(guildLogSettings.guildId, guildId)).limit(1);
  const value = row ?? { guildId, enabled: false, channelId: null, disabledEvents: [], channels: {}, updatedAt: new Date() };
  if (cache.size >= 5000) cache.delete(cache.keys().next().value!);
  cache.set(guildId, { value, expires: Date.now() + 15_000 });
  return value;
}

export async function saveGuildLogSettings(value: LogSettings): Promise<void> {
  const updated = { ...value, updatedAt: new Date() };
  await db.insert(guildLogSettings).values(updated).onConflictDoUpdate({ target: guildLogSettings.guildId, set: updated });
  cache.set(value.guildId, { value: updated, expires: Date.now() + 15_000 });
}

export function logDestination(settings: LogSettings, type: LogType): string | null {
  if (!settings.enabled || settings.disabledEvents.includes(type)) return null;
  return settings.channels[type] ?? settings.channelId;
}

export function isLogType(value: string): value is LogType {
  return Object.hasOwn(logTypes, value);
}

export function isLogChannel(channel: GuildBasedChannel): boolean {
  return channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement;
}

export function canSendLog(channel: GuildBasedChannel, member: GuildMember): boolean {
  return isLogChannel(channel) && Boolean(channel.permissionsFor(member)?.has([
    PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks
  ]));
}

export function logChannelSummary(settings: LogSettings): string {
  const target = settings.channelId ? `<#${settings.channelId}>` : Object.keys(settings.channels).length ? "Türlere özel kanallar" : "Ayarlanmamış";
  return settings.enabled ? target : `${target}${target === "Ayarlanmamış" ? "" : " • Kapalı"}`;
}
