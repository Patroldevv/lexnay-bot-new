import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  ChannelType, OverwriteType, PermissionFlagsBits,
  type CategoryChannel, type Guild, type GuildMember, type NonThreadGuildBasedChannel,
  type OverwriteResolvable, type TextChannel
} from "discord.js";
import { db } from "../database/index.js";
import { guildLogSetup } from "../database/schema/index.js";
import { canSendLog, getGuildLogSettings, logTypes, saveGuildLogSettings, type LogType } from "./guildLogSettings.js";

export const autoLogCategoryName = "Lexnay Logları";
export const autoLogChannelNames: Record<LogType, string> = {
  messageDelete: "mesaj-silme-log",
  messageUpdate: "mesaj-duzenleme-log",
  messageBulk: "toplu-silme-log",
  voice: "ses-log",
  member: "uye-log",
  moderation: "moderasyon-log",
  channel: "kanal-log",
  role: "rol-log",
  guild: "sunucu-log",
  protection: "koruma-log",
  giveaway: "cekilis-log"
};
const types = Object.keys(autoLogChannelNames) as LogType[];
const running = new Set<string>();
const P = PermissionFlagsBits;
const logPermissions = [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.AttachFiles, P.ReadMessageHistory];
type SetupState = typeof guildLogSetup.$inferSelect;
export type LogSetupProgress = { completed: number; total: number; label: string };
export type LogSetupResult = { categoryId: string; created: number; reused: number };

export async function getGuildLogSetup(guildId: string): Promise<SetupState | null> {
  const [state] = await db.select().from(guildLogSetup).where(eq(guildLogSetup.guildId, guildId)).limit(1);
  return state ?? null;
}

async function saveState(state: SetupState): Promise<void> {
  const value = { ...state, updatedAt: new Date() };
  await db.insert(guildLogSetup).values(value).onConflictDoUpdate({ target: guildLogSetup.guildId, set: value });
}

async function requireSetupAccess(guild: Guild, userId: string) {
  const actor = await guild.members.fetch({ user: userId, force: true });
  if (guild.ownerId !== userId && !actor.permissions.has([P.ManageGuild, P.ManageChannels])) {
    throw new Error("Otomatik kurulum için Sunucuyu Yönet ve Kanalları Yönet yetkileri gerekiyor.");
  }
  const bot = await guild.members.fetchMe({ force: true });
  if (!bot.permissions.has([P.ManageChannels, ...logPermissions])) {
    throw new Error("Botta Kanalları Yönet, Kanalı Gör, Mesaj Gönder, Bağlantı Yerleştir, Dosya Ekle ve Mesaj Geçmişini Oku izinleri gerekiyor.");
  }
  return { actor, bot };
}

function privateOverwrites(guild: Guild, actor: GuildMember, bot: GuildMember): OverwriteResolvable[] {
  return [
    { id: guild.id, type: OverwriteType.Role, deny: [P.ViewChannel, P.SendMessages] },
    { id: bot.id, type: OverwriteType.Member, allow: logPermissions },
    { id: actor.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.ReadMessageHistory] }
  ];
}

function checkExistingAccess(channel: NonThreadGuildBasedChannel, actor: GuildMember, bot: GuildMember): void {
  if (!channel.permissionsFor(actor)?.has([P.ViewChannel, P.ManageChannels]) || !channel.permissionsFor(bot)?.has([P.ViewChannel, P.ManageChannels])) {
    throw new Error(`Mevcut #${channel.name} alanına erişim veya Kanalları Yönet izni yok. İzinleri düzeltip tekrar deneyin.`);
  }
  if (channel.type === ChannelType.GuildText && (!canSendLog(channel, bot) || !channel.permissionsFor(bot)?.has([P.AttachFiles, P.ReadMessageHistory]))) {
    throw new Error(`Bot #${channel.name} kanalına log gönderemiyor. Kanal izinlerini kontrol edin.`);
  }
}

function topic(state: SetupState, type: LogType): string {
  return `Lexnay | ${logTypes[type]} | log-setup:${state.token}:${type}`;
}

export async function setupGuildLogs(
  guild: Guild, userId: string, progress: (value: LogSetupProgress) => Promise<void> = async () => {}
): Promise<LogSetupResult> {
  if (running.has(guild.id)) throw new Error("Bu sunucuda log kurulumu zaten sürüyor.");
  running.add(guild.id);
  try {
    const { actor, bot } = await requireSetupAccess(guild, userId);
    const fetched = await guild.channels.fetch();
    const channels = [...fetched.values()].filter((channel): channel is NonThreadGuildBasedChannel => channel !== null);
    const state = await getGuildLogSetup(guild.id) ?? {
      guildId: guild.id, token: randomBytes(8).toString("hex"), categoryId: null, channels: {}, updatedAt: new Date()
    };
    // The persisted token also recovers a successful Discord create whose response was lost.
    const pendingName = `${autoLogCategoryName} [${state.token}]`;
    const savedCategory = state.categoryId ? fetched.get(state.categoryId) : null;
    if (savedCategory && savedCategory.type !== ChannelType.GuildCategory) throw new Error("Kayıtlı log kategorisinin türü değişmiş. Kurulum durduruldu.");
    const candidates = channels.filter((channel): channel is CategoryChannel => channel.type === ChannelType.GuildCategory && channel.name === pendingName);
    if (!savedCategory && candidates.length > 1) throw new Error("Birden fazla yarım kurulum kategorisi bulundu. Fazla kategorileri kontrol edin.");
    let category = savedCategory ?? candidates[0] ?? null;
    if (category) checkExistingAccess(category, actor, bot);
    const existing = new Map<LogType, TextChannel>();
    for (const type of types) {
      const saved = state.channels[type] ? fetched.get(state.channels[type]!) : null;
      if (saved && saved.type !== ChannelType.GuildText) throw new Error(`Kayıtlı ${logTypes[type]} kanalının türü değişmiş. Kanalı kontrol edin.`);
      const matches = channels.filter((channel): channel is TextChannel => channel.type === ChannelType.GuildText && channel.topic === topic(state, type));
      if (!saved && matches.length > 1) throw new Error(`${logTypes[type]} için birden fazla kurulum kanalı bulundu. Kanalları kontrol edin.`);
      const channel = saved ?? matches[0];
      if (channel) {
        checkExistingAccess(channel, actor, bot);
        existing.set(type, channel);
      }
    }
    if (new Set([...existing.values()].map((channel) => channel.id)).size !== existing.size) throw new Error("Kurulum kaydında aynı kanal birden fazla türe atanmış. Kurulum durduruldu.");
    const needed = types.length - existing.size + (category ? 0 : 1);
    if (channels.length + needed > 500) throw new Error(`Kanal sınırı nedeniyle kurulum başlayamadı. ${needed} boş kanal yeri gerekiyor (kategori dahil).`);
    const categoryId = category?.id;
    const children = categoryId ? channels.filter((channel) => channel.parentId === categoryId) : [];
    const incoming = types.length - [...existing.values()].filter((channel) => channel.parentId === category?.id).length;
    if (children.length + incoming > 50) throw new Error("Log kategorisinde yeterli boş yer yok. Bir kategoride en fazla 50 kanal olabilir.");

    await saveState(state);
    await progress({ completed: 0, total: types.length, label: "Log kategorisi hazırlanıyor" });
    const reason = `Lexnay otomatik log kurulumu | Yetkili: ${userId}`;
    if (!category) {
      category = await guild.channels.create({
        name: pendingName, type: ChannelType.GuildCategory,
        permissionOverwrites: privateOverwrites(guild, actor, bot), reason
      });
    }
    state.categoryId = category.id;
    await saveState(state);
    if (category.name === pendingName) await category.setName(autoLogCategoryName, reason);
    const result: LogSetupResult = { categoryId: category.id, created: 0, reused: 0 };
    for (const type of types) {
      let channel = existing.get(type);
      if (!channel) {
        channel = await guild.channels.create({
          name: autoLogChannelNames[type], type: ChannelType.GuildText, parent: category.id,
          topic: topic(state, type), reason
        });
        result.created++;
      } else {
        if (channel.parentId !== category.id) await channel.setParent(category.id, { lockPermissions: false, reason });
        result.reused++;
      }
      state.channels[type] = channel.id;
      await saveState(state);
      await progress({ completed: result.created + result.reused, total: types.length, label: logTypes[type] });
    }

    // Recheck after slow REST operations; only switch destinations when every channel is ready.
    const access = await requireSetupAccess(guild, userId);
    const current = await guild.channels.fetch();
    const currentCategory = current.get(category.id);
    if (!currentCategory || currentCategory.type !== ChannelType.GuildCategory) throw new Error("Log kategorisi kurulum sırasında silindi.");
    checkExistingAccess(currentCategory, access.actor, access.bot);
    for (const type of types) {
      const channel = current.get(state.channels[type]!);
      if (!channel || channel.type !== ChannelType.GuildText || channel.parentId !== category.id) throw new Error("Log kanallarından biri kurulum sırasında silindi veya taşındı. Tekrar deneyin.");
      checkExistingAccess(channel, access.actor, access.bot);
    }
    const categories = current.filter((channel) => channel?.type === ChannelType.GuildCategory);
    await currentCategory.setPosition(Math.max(0, categories.size - 1), { reason });
    const managed = new Set(types.map((type) => state.channels[type]!));
    const otherChildren = [...current.values()].filter((channel) => channel?.parentId === category.id && !managed.has(channel.id));
    const offset = otherChildren.reduce((max, channel) => Math.max(max, channel!.rawPosition + 1), 0);
    await guild.channels.setPositions(types.map((type, index) => ({ channel: state.channels[type]!, position: offset + index })));
    const settings = await getGuildLogSettings(guild.id, true);
    await saveGuildLogSettings({ ...settings, enabled: true, channels: { ...settings.channels, ...state.channels } });
    return result;
  } finally {
    running.delete(guild.id);
  }
}
