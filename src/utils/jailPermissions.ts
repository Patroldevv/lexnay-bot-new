import { ChannelType, PermissionFlagsBits as P, PermissionsBitField, type Guild, type GuildMember, type GuildBasedChannel, type OverwriteResolvable, type PermissionOverwriteOptions, type Role } from "discord.js";
import type { jailSettings, JailOverwriteSnapshot } from "../database/schema/jail.js";

export type JailSettings = typeof jailSettings.$inferSelect;
export type JailChannel = Exclude<GuildBasedChannel, { type: ChannelType.PublicThread | ChannelType.PrivateThread | ChannelType.AnnouncementThread }>;
const hidden = { ViewChannel: false, Connect: false, SendMessages: false, SendMessagesInThreads: false, Speak: false } as const;
const roomAccess = P.ViewChannel | P.SendMessages | P.ReadMessageHistory;
const roomDeny = P.MentionEveryone | P.CreatePublicThreads | P.CreatePrivateThreads | P.ManageWebhooks;

export async function jailBot(guild: Guild): Promise<GuildMember> {
  const bot = await guild.members.fetchMe({ force: true });
  if (!bot.permissions.has([P.ManageRoles, P.ManageChannels])) {
    throw new Error("Botta Rolleri Yönet ve Kanalları Yönet izinleri bulunmalı.");
  }
  return bot;
}

export function checkJailRole(role: Role | undefined, bot: GuildMember): asserts role is Role {
  if (!role || role.id === role.guild.id || role.managed || role.comparePositionTo(bot.roles.highest) >= 0) {
    throw new Error("Jail/üye rolü normal bir sunucu rolü olmalı ve bot rolünün altında bulunmalı.");
  }
}

export function jailChannelAllowed(channelId: string, settings: JailSettings): boolean {
  return channelId === settings.channelId || channelId === settings.categoryId;
}

export function privateRoomOverwrites(guild: Guild, settings: JailSettings, channelId: string, botId: string): OverwriteResolvable[] {
  const allowJail = jailChannelAllowed(channelId, settings);
  return [
    { id: guild.id, type: 0, allow: 0n, deny: P.ViewChannel },
    { id: botId, type: 1, allow: roomAccess | P.ManageChannels | P.ManageRoles | P.EmbedLinks | P.AttachFiles, deny: 0n },
    ...settings.managerRoleIds.filter((id) => guild.roles.cache.has(id) && id !== settings.roleId && id !== guild.id)
      .map((id) => ({ id, type: 0 as const, allow: roomAccess, deny: 0n })),
    ...(settings.roleId ? [{ id: settings.roleId, type: 0 as const, allow: allowJail ? roomAccess : 0n,
      deny: allowJail ? roomDeny : P.ViewChannel }] : [])
  ];
}

export async function syncJailChannel(channel: GuildBasedChannel, settings: JailSettings, bot: GuildMember): Promise<boolean> {
  if (channel.isThread() || !settings.roleId) return false;
  if (!channel.permissionsFor(bot)?.has([P.ViewChannel, P.ManageRoles])) {
    throw new Error(`<#${channel.id}> kanalının izinleri düzenlenemiyor. Botun kanal erişimini ve Rolleri Yönet iznini kontrol et.`);
  }
  if ([settings.channelId, settings.logChannelId, settings.categoryId].includes(channel.id)) {
    const desired = privateRoomOverwrites(channel.guild, settings, channel.id, bot.id);
    const same = channel.permissionOverwrites.cache.size === desired.length && desired.every((value) => {
      const current = channel.permissionOverwrites.cache.get(String(value.id));
      return current && current.allow.bitfield === new PermissionsBitField(value.allow).bitfield
        && current.deny.bitfield === new PermissionsBitField(value.deny).bitfield;
    });
    if (!same) await channel.permissionOverwrites.set(desired, "Lexnay jail alanı erişim ayarları");
    return !same;
  }
  const current = channel.permissionOverwrites.cache.get(settings.roleId);
  if (Object.keys(hidden).some((key) => !current?.deny.has(key as keyof typeof hidden) || current.allow.has(key as keyof typeof hidden))) {
    await channel.permissionOverwrites.edit(settings.roleId, hidden, { reason: "Lexnay jail izolasyonu" });
    return true;
  }
  return false;
}

// Only restore bits still carrying our value; unrelated permission edits stay intact.
export function restoredOverwrite(current: { allow: bigint; deny: bigint }, saved: JailOverwriteSnapshot): { allow: bigint; deny: bigint } {
  const mask = BigInt(saved.mask);
  const unchanged = saved.granted ? current.allow & ~current.deny & mask : current.deny & ~current.allow & mask;
  return { allow: (current.allow & ~unchanged) | (BigInt(saved.allow) & unchanged),
    deny: (current.deny & ~unchanged) | (BigInt(saved.deny) & unchanged) };
}

export function overwriteOptions(allow: bigint, deny: bigint): PermissionOverwriteOptions {
  return Object.fromEntries(Object.entries(P).map(([name, bit]) => [name, (allow & bit) !== 0n ? true : (deny & bit) !== 0n ? false : null]));
}

export function memberAccessPatch(channel: JailChannel, member: GuildMember, settings: JailSettings): { mask: bigint; granted: boolean } | null {
  const allowed = jailChannelAllowed(channel.id, settings);
  const perms = channel.permissionsFor(member);
  if (allowed) {
    if (member.isCommunicationDisabled() && perms?.has(P.ViewChannel)) return null;
    const mask = channel.id === settings.channelId ? roomAccess : P.ViewChannel;
    return perms?.has(mask) ? null : { mask, granted: true };
  }
  return perms?.has(P.ViewChannel) ? { mask: P.ViewChannel | P.Connect, granted: false } : null;
}
