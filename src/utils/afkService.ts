import { clip } from "./text.js";
import {
  escapeMarkdown,
  type GuildMember,
  type Message,
  type User
} from "discord.js";
import { sqlite } from "../database/index.js";
import { componentsV2Flags, section, textDisplay, thumbnail } from "./componentsV2.js";
import { emojiler, emojiMention } from "../emojiler.js";
import { logger } from "./logger.js";
import { config } from "../config.js";

export interface AfkData {
  userId: string;
  reason: string;
  originalNickname: string | null;
  originalGuildId: string | null;
  createdAt: number;
}

const mentionCooldowns = new Map<string, number>();

export const AFK_GRACE_PERIOD_MS = 5000;
export const MENTION_COOLDOWN_MS = 10000;

export function cleanText(text: string): string {
  return escapeMarkdown(text).replace(/@/g, "@\u200b");
}

export function formatAfkDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) {
    return `${Math.max(seconds, 1)} saniye`;
  }
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (minutes < 60) {
    return remainingSeconds > 0 ? `${minutes} dakika ${remainingSeconds} saniye` : `${minutes} dakika`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours < 24) {
    return remainingMinutes > 0 ? `${hours} saat ${remainingMinutes} dakika` : `${hours} saat`;
  }
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  return remainingHours > 0 ? `${days} gün ${remainingHours} saat` : `${days} gün`;
}

// AFK is global across shards. SQLite is the authoritative state on every read.
export async function initAfkCache(): Promise<void> {
  const row = sqlite.prepare("SELECT count(*) AS count FROM afk_users").get();
  logger.info(`AFK storage initialized with ${row?.count ?? 0} active users.`);
}

export async function setAfk(
  userId: string,
  reasonInput?: string | null,
  originalNickname?: string | null,
  originalGuildId?: string | null
): Promise<AfkData> {
  const normalizedReason = reasonInput?.trim() ? clip(reasonInput.trim(), 250) : "Belirtilmedi";
  const now = Date.now();

  const data: AfkData = {
    userId,
    reason: normalizedReason,
    originalNickname: originalNickname ?? null,
    originalGuildId: originalGuildId ?? null,
    createdAt: now
  };

  sqlite.prepare(`
    INSERT INTO afk_users (user_id, reason, original_nickname, original_guild_id, created_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      reason = excluded.reason,
      original_nickname = coalesce(afk_users.original_nickname, excluded.original_nickname),
      original_guild_id = coalesce(afk_users.original_guild_id, excluded.original_guild_id),
      created_at = excluded.created_at;
  `).run(data.userId, data.reason, data.originalNickname, data.originalGuildId, data.createdAt);
  return getAfk(userId)!;
}

function readAfkRow(row: Record<string, unknown> | undefined): AfkData | null {
  if (!row) return null;
  return {
    userId: String(row.user_id),
    reason: String(row.reason),
    originalNickname: row.original_nickname as string | null,
    originalGuildId: row.original_guild_id as string | null,
    createdAt: Number(row.created_at)
  };
}

export async function removeAfk(userId: string): Promise<AfkData | null> {
  // Atomic consumption prevents two shards from announcing the same return.
  return readAfkRow(sqlite.prepare("DELETE FROM afk_users WHERE user_id = ? RETURNING *").get(userId));
}

export function getAfk(userId: string): AfkData | null {
  return readAfkRow(sqlite.prepare("SELECT * FROM afk_users WHERE user_id = ?").get(userId));
}

export function isAfk(userId: string): boolean {
  return getAfk(userId) !== null;
}

export async function applyAfkNickname(member: GuildMember): Promise<string | null> {
  try {
    const guild = member.guild;
    const me = guild.members.me;
    if (!me?.permissions.has("ManageNicknames")) {
      return null;
    }

    if (guild.ownerId === member.id) {
      return null;
    }

    if (me.roles.highest.comparePositionTo(member.roles.highest) <= 0) {
      return null;
    }

    const currentName = member.nickname ?? member.user.displayName ?? member.user.username;
    if (currentName.startsWith("[AFK]")) {
      return currentName;
    }

    const targetNick = clip(`[AFK] ${currentName}`, 32);
    await member.setNickname(targetNick, "AFK moduna girdi.");
    return currentName;
  } catch (error) {
    // Ignore hierarchy or permission errors when updating nickname
    return null;
  }
}

export async function restoreAfkNickname(member: GuildMember, originalNickname?: string | null): Promise<void> {
  try {
    const guild = member.guild;
    const me = guild.members.me;
    if (!me?.permissions.has("ManageNicknames")) {
      return;
    }

    if (guild.ownerId === member.id) {
      return;
    }

    if (me.roles.highest.comparePositionTo(member.roles.highest) <= 0) {
      return;
    }

    const currentNick = member.nickname;
    if (!currentNick || !currentNick.startsWith("[AFK]")) {
      return;
    }

    let targetNick: string | null = null;
    if (originalNickname) {
      targetNick = originalNickname === member.user?.username ? null : clip(originalNickname, 32);
    } else {
      const cleaned = currentNick.replace(/^\[AFK\]\s*/i, "").trim();
      targetNick = cleaned === member.user?.username || cleaned.length === 0 ? null : clip(cleaned, 32);
    }

    await member.setNickname(targetNick, "AFK modundan çıktı.");
  } catch (error) {
    // Ignore hierarchy or permission errors when restoring nickname
  }
}

export function shouldNotifyMention(channelId: string, afkUserId: string): boolean {
  const key = `${channelId}:${afkUserId}`;
  const now = Date.now();
  const lastTime = mentionCooldowns.get(key) ?? 0;

  if (now - lastTime < MENTION_COOLDOWN_MS) {
    return false;
  }

  mentionCooldowns.set(key, now);

  if (mentionCooldowns.size > 200) {
    for (const [k, time] of mentionCooldowns.entries()) {
      if (now - time > MENTION_COOLDOWN_MS * 2) {
        mentionCooldowns.delete(k);
      }
    }
  }

  return true;
}

export function buildAfkSetPayload(
  user: User,
  reason: string,
  timestamp: number
): {
  components: Record<string, unknown>[];
  flags: number;
} {
  const avatarUrl = user.displayAvatarURL({ size: 128 });
  const cleanedReason = cleanText(reason);
  const tsSeconds = Math.floor(timestamp / 1000);

  const containerCard = {
    type: 17,
    accent_color: 0x5865f2,
    components: [
      section(
        thumbnail(avatarUrl, user.tag),
        textDisplay([
          `### ${emojiMention(emojiler.bot.idle)} Artık AFK Modundasın!`,
          `> **Sebep:** ${cleanedReason}`,
          `> **Başlangıç:** <t:${tsSeconds}:R> (<t:${tsSeconds}:t>)`,
          ``,
          `-# Bir mesaj gönderdiğinde AFK modundan otomatik çıkacaksın.`
        ].join("\n"))
      )
    ]
  };

  return {
    components: [containerCard],
    flags: componentsV2Flags
  };
}

export function buildAfkReturnPayload(
  user: User,
  afkData: AfkData
): {
  components: Record<string, unknown>[];
  flags: number;
} {
  const avatarUrl = user.displayAvatarURL({ size: 128 });
  const duration = Date.now() - afkData.createdAt;
  const durationText = formatAfkDuration(duration);
  const cleanedReason = cleanText(afkData.reason);
  const startTs = Math.floor(afkData.createdAt / 1000);

  const containerCard = {
    type: 17,
    accent_color: 0x2ecc71,
    components: [
      section(
        thumbnail(avatarUrl, user.tag),
        textDisplay([
          `### ${emojiMention(emojiler.common.approve)} Tekrar Hoş Geldin, ${user.displayName}!`,
          `> **AFK Süren:** \`${durationText}\` (<t:${startTs}:R> geçmiştin)`,
          `> **Son Sebep:** ${cleanedReason}`,
          ``,
          `-# AFK modun sonlandırıldı ve varsa takma adın eski haline getirildi.`
        ].join("\n"))
      )
    ]
  };

  return {
    components: [containerCard],
    flags: componentsV2Flags
  };
}

export function buildAfkMentionPayload(
  user: User,
  afkData: AfkData
): {
  components: Record<string, unknown>[];
  flags: number;
} {
  const avatarUrl = user.displayAvatarURL({ size: 128 });
  const cleanedReason = cleanText(afkData.reason);
  const startTs = Math.floor(afkData.createdAt / 1000);

  const containerCard = {
    type: 17,
    accent_color: 0xf1c40f,
    components: [
      section(
        thumbnail(avatarUrl, user.tag),
        textDisplay([
          `### ${emojiMention(emojiler.bot.idle)} ${user.displayName} Şu Anda AFK!`,
          `> **Sebep:** ${cleanedReason}`,
          `> **AFK Kalma Süresi:** <t:${startTs}:R> (<t:${startTs}:t>)`
        ].join("\n"))
      )
    ]
  };

  return {
    components: [containerCard],
    flags: componentsV2Flags
  };
}

export async function handleAfkMessage(message: Message): Promise<void> {
  if (message.author.bot || !message.guild) {
    return;
  }

  // 1. AFK'dan Çıkış Kontrolü
  const isAfkCommand = message.content
    .trim()
    .toLocaleLowerCase("tr-TR")
    .startsWith(`${config.prefix}afk`);

  if (!isAfkCommand) {
    const afkData = getAfk(message.author.id);
    if (afkData) {
      const elapsed = Date.now() - afkData.createdAt;
      if (elapsed >= AFK_GRACE_PERIOD_MS) {
        const removed = await removeAfk(message.author.id);
        if (removed) {
          if (message.member) {
            await restoreAfkNickname(message.member, removed.originalNickname);
          }
          const returnPayload = buildAfkReturnPayload(message.author, removed);
          const replyMsg = await message.reply({
            components: returnPayload.components as never,
            flags: returnPayload.flags
          }).catch(() => null);

          if (replyMsg) {
            setTimeout(() => {
              replyMsg.delete().catch(() => {});
            }, 8000).unref();
          }
        }
      }
    }
  }

  // 2. Mention Edilen AFK Kullanıcıları Kontrolü
  if (message.mentions.users.size > 0) {
    let notifiedCount = 0;
    for (const [targetId, targetUser] of message.mentions.users) {
      if (targetUser.bot || targetId === message.author.id) {
        continue;
      }
      if (notifiedCount >= 3) {
        break;
      }

      const targetAfk = getAfk(targetId);
      if (targetAfk) {
        if (shouldNotifyMention(message.channel.id, targetId)) {
          notifiedCount++;
          const mentionPayload = buildAfkMentionPayload(targetUser, targetAfk);
          const alertMsg = await message.reply({
            components: mentionPayload.components as never,
            flags: mentionPayload.flags
          }).catch(() => null);

          if (alertMsg) {
            setTimeout(() => {
              alertMsg.delete().catch(() => {});
            }, 8000).unref();
          }
        }
      }
    }
  }
}
