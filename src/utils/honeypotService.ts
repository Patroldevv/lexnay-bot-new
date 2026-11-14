import { clip } from "./text.js";
import { linkModerationDmCase, sendModerationDm } from "./moderationDmService.js";
import { randomUUID } from "node:crypto";
import {
  ButtonStyle,
  ChannelType,
  escapeMarkdown,
  MessageFlags,
  PermissionFlagsBits,
  type Guild,
  type Message,
  type TextChannel
} from "discord.js";
import { eq } from "drizzle-orm";
import { db } from "../database/index.js";
import {
  honeypotSettings,
  type HoneypotAction,
  type HoneypotSettings
} from "../database/schema/index.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { componentsV2Flags, section, textDisplay, thumbnail } from "./componentsV2.js";
import { emojiler, emojiMention, emojiObject, type LexnayEmoji } from "../emojiler.js";
import { isOwner } from "./ownerOnly.js";
import { logger } from "./logger.js";
import { formatAuditReason } from "./moderationActions.js";
import { applyJail } from "./jailService.js";
import { sendOwnerModerationLog } from "./ownerPanel.js";
import { createModerationCaseAtomic } from "./moderationCaseStore.js";

export type { HoneypotAction, HoneypotSettings };

const honeypotChannelCache = new Map<string, string>();

export function clean(text: string): string {
  return escapeMarkdown(text).replace(/@/g, "@\u200b");
}

export function honeypotActionDisplayName(action: HoneypotAction): string {
  switch (action) {
    case "ban": return "Kalıcı Yasaklama (Ban)";
    case "kick": return "Sunucudan Atma (Kick)";
    case "jail": return "Karantina (Jail)";
    case "timeout": return "Zamanaşımı (Timeout)";
    default: return action;
  }
}

export function honeypotActionEmoji(action: HoneypotAction): LexnayEmoji {
  switch (action) {
    case "ban": return emojiler.moderation.reject;
    case "kick": return emojiler.moderation.reject;
    case "jail": return emojiler.protection.shield;
    case "timeout": return emojiler.moderation.time;
    default: return emojiler.protection.warning;
  }
}

export async function getHoneypotSettings(guildId: string): Promise<HoneypotSettings> {
  const [existing] = await db
    .select()
    .from(honeypotSettings)
    .where(eq(honeypotSettings.guildId, guildId))
    .limit(1);

  if (existing) {
    if (existing.channelId) {
      honeypotChannelCache.set(guildId, existing.channelId);
    } else {
      honeypotChannelCache.delete(guildId);
    }
    return existing;
  }

  const defaultRow: HoneypotSettings = {
    guildId,
    enabled: false,
    channelId: null,
    warningMessageId: null,
    action: "ban",
    timeoutDurationMs: 7 * 24 * 60 * 60 * 1000,
    deleteMessage: true,
    dmNotification: true,
    logChannelId: null,
    exemptRoleIds: [],
    triggerCount: 0,
    banCount: 0,
    kickCount: 0,
    jailCount: 0,
    timeoutCount: 0,
    lastTriggeredAt: null,
    lastTriggeredUserId: null,
    updatedAt: new Date()
  };

  honeypotChannelCache.delete(guildId);
  return defaultRow;
}

export async function saveHoneypotSettings(
  guildId: string,
  patch: Partial<HoneypotSettings>
): Promise<HoneypotSettings> {
  const current = await getHoneypotSettings(guildId);
  const updated: HoneypotSettings = {
    ...current,
    ...patch,
    guildId,
    updatedAt: new Date()
  };

  const [existing] = await db
    .select({ guildId: honeypotSettings.guildId })
    .from(honeypotSettings)
    .where(eq(honeypotSettings.guildId, guildId))
    .limit(1);

  if (existing) {
    await db
      .update(honeypotSettings)
      .set({
        enabled: updated.enabled,
        channelId: updated.channelId,
        warningMessageId: updated.warningMessageId,
        action: updated.action,
        timeoutDurationMs: updated.timeoutDurationMs,
        deleteMessage: updated.deleteMessage,
        dmNotification: updated.dmNotification,
        logChannelId: updated.logChannelId,
        exemptRoleIds: updated.exemptRoleIds,
        triggerCount: updated.triggerCount,
        banCount: updated.banCount,
        kickCount: updated.kickCount,
        jailCount: updated.jailCount,
        timeoutCount: updated.timeoutCount,
        lastTriggeredAt: updated.lastTriggeredAt,
        lastTriggeredUserId: updated.lastTriggeredUserId,
        updatedAt: updated.updatedAt
      })
      .where(eq(honeypotSettings.guildId, guildId));
  } else {
    await db.insert(honeypotSettings).values({
      guildId,
      enabled: updated.enabled,
      channelId: updated.channelId,
      warningMessageId: updated.warningMessageId,
      action: updated.action,
      timeoutDurationMs: updated.timeoutDurationMs,
      deleteMessage: updated.deleteMessage,
      dmNotification: updated.dmNotification,
      logChannelId: updated.logChannelId,
      exemptRoleIds: updated.exemptRoleIds,
      triggerCount: updated.triggerCount,
      banCount: updated.banCount,
      kickCount: updated.kickCount,
      jailCount: updated.jailCount,
      timeoutCount: updated.timeoutCount,
      lastTriggeredAt: updated.lastTriggeredAt,
      lastTriggeredUserId: updated.lastTriggeredUserId,
      updatedAt: updated.updatedAt
    });
  }

  if (updated.channelId) {
    honeypotChannelCache.set(guildId, updated.channelId);
  } else {
    honeypotChannelCache.delete(guildId);
  }

  return updated;
}

export function buildHoneypotWarningPayload(
  client: LexnayClient,
  guild: Guild,
  settings: HoneypotSettings
): {
  components: Record<string, unknown>[];
  flags: number;
} {
  const avatarUrl = client.user?.displayAvatarURL({ size: 128 }) ?? "https://cdn.discordapp.com/embed/avatars/0.png";
  const actionText = settings.action === "ban"
    ? "SUNUCUDAN YASAKLANMAK (BAN)"
    : settings.action === "kick"
    ? "SUNUCUDAN ATILMAK (KICK)"
    : settings.action === "jail"
    ? "KARANTİNAYA ALINMAK (JAIL)"
    : "ZAMANAŞIMI ALMAK (TIMEOUT)";

  const actionStatLabel = settings.action === "kick"
    ? `Kicks: ${settings.kickCount}`
    : settings.action === "ban"
    ? `Bans: ${settings.banCount}`
    : settings.action === "jail"
    ? `Jails: ${settings.jailCount}`
    : `Timeouts: ${settings.timeoutCount}`;

  const botName = clean(client.user?.username ?? "Lexnay");

  const contentLines: string[] = [
    `### ${emojiMention(emojiler.bot.icon)} HONEYPOT AI - BURAYA MESAJ GÖNDERMEYİN`,
    "",
    `Bu kanal **AI destekli** güvenlik sistemi ile korunmaktadır. Bu kanal botlar ve çalınmış hesapları tespit etmek içindir, şüpheli bir mesaj yazarsanız ve bot tarafından tespit edilirseniz **${actionText}** ile sonuçlanacaktır.`
  ];

  const containerCard = {
    type: 17,
    accent_color: 0x00a8fc,
    components: [
      section(
        thumbnail(avatarUrl, botName),
        textDisplay(`-# **${botName}**\n${contentLines.join("\n")}`)
      )
    ]
  };

  const statusButtonsRow = {
    type: 1,
    components: [
      {
        type: 2,
        custom_id: "lexnay-hp:stat:action",
        label: actionStatLabel,
        style: ButtonStyle.Secondary,
        disabled: true
      },
      {
        type: 2,
        custom_id: "lexnay-hp:stat:status",
        label: settings.enabled ? "AI: Aktif" : "AI: Devre Dışı",
        emoji: emojiObject(emojiler.bot.icon),
        style: settings.enabled ? ButtonStyle.Secondary : ButtonStyle.Danger,
        disabled: true
      },
      {
        type: 2,
        custom_id: "lexnay-hp:stat:total",
        label: `Toplam: ${settings.triggerCount}`,
        style: ButtonStyle.Secondary,
        disabled: true
      }
    ]
  };

  return {
    components: [containerCard, statusButtonsRow],
    flags: componentsV2Flags
  };
}

export async function setupHoneypotChannel(
  guild: Guild,
  client: LexnayClient,
  options?: {
    channelName?: string;
    action?: HoneypotAction;
  }
): Promise<{ channel: TextChannel; messageId: string }> {
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  const botId = client.user?.id ?? botMember?.id;
  if (!botMember || !botId || !botMember.permissions.has(PermissionFlagsBits.ManageChannels)) {
    throw new Error("Botun kanalları yönetme (`ManageChannels`) yetkisi bulunmuyor.");
  }

  const name = options?.channelName ?? "honeypot";
  const channel = await guild.channels.create({
    name,
    type: ChannelType.GuildText,
    topic: "HoneyPot AI Tuzak Kanalı - Normal üyeler buraya mesaj yazmamalıdır.",
    permissionOverwrites: [
      {
        id: guild.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages],
        deny: [
          PermissionFlagsBits.AddReactions,
          PermissionFlagsBits.CreatePublicThreads,
          PermissionFlagsBits.CreatePrivateThreads,
          PermissionFlagsBits.UseApplicationCommands
        ]
      },
      {
        id: botId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ManageMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.AttachFiles
        ]
      }
    ]
  });

  const settings = await getHoneypotSettings(guild.id);
  const updatedSettings: HoneypotSettings = {
    ...settings,
    enabled: true,
    channelId: channel.id,
    action: options?.action ?? settings.action ?? "ban"
  };

  const payload = buildHoneypotWarningPayload(client, guild, updatedSettings);
  const warningMsg = await channel.send(payload as never);

  updatedSettings.warningMessageId = warningMsg.id;
  await saveHoneypotSettings(guild.id, updatedSettings);

  return { channel, messageId: warningMsg.id };
}

export async function refreshHoneypotWarningMessage(
  client: LexnayClient,
  guild: Guild,
  settings: HoneypotSettings
): Promise<void> {
  if (!settings.channelId || !settings.warningMessageId) return;

  const channel = guild.channels.cache.get(settings.channelId) as TextChannel | undefined
    ?? await guild.channels.fetch(settings.channelId).catch(() => null) as TextChannel | null;

  if (!channel) return;

  const msg = await channel.messages.fetch(settings.warningMessageId).catch(() => null);
  if (!msg) return;

  const payload = buildHoneypotWarningPayload(client, guild, settings);
  await msg.edit(payload as never).catch(() => null);
}

export async function handleHoneypotMessage(
  message: Message,
  client: LexnayClient
): Promise<boolean> {
  const botId = client.user?.id ?? message.client.user?.id;
  if (!message.guild || !botId || message.author.id === botId) {
    return false;
  }

  let targetChannelId = honeypotChannelCache.get(message.guild.id);
  if (targetChannelId === undefined) {
    const s = await getHoneypotSettings(message.guild.id);
    targetChannelId = s.channelId ?? "";
    honeypotChannelCache.set(message.guild.id, targetChannelId);
  }

  if (!targetChannelId || message.channel.id !== targetChannelId) {
    return false;
  }

  const settings = await getHoneypotSettings(message.guild.id);
  if (!settings.enabled || settings.channelId !== message.channel.id) {
    return false;
  }

  // Exemptions
  if (isOwner(message.author.id)) return false;
  if (message.guild.ownerId === message.author.id) return false;

  const member = message.member ?? await message.guild.members.fetch(message.author.id).catch(() => null);
  if (member) {
    if (member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      return false;
    }
    if (settings.exemptRoleIds.some((rId) => member.roles.cache.has(rId))) {
      return false;
    }
  }

  logger.info(`HoneyPot tetiklendi: Sunucu: ${message.guild.name} (${message.guild.id}), Kullanıcı: ${message.author.tag} (${message.author.id})`);

  if (settings.deleteMessage) {
    await message.delete().catch(() => null);
  }

  const guild = message.guild;
  const targetId = message.author.id;
  const targetUser = message.author;
  const reason = "[HoneyPot AI] - Tuzak Kanala Mesaj Gönderildi (Otomatik Yakalama)";
  const auditReason = formatAuditReason(reason, botId);

  if (!member && settings.action !== "ban") {
    logger.warn(`HoneyPot hedefi artık sunucuda değil (${guild.id}/${targetId}); ceza ve hedef DM'si gönderilmedi.`);
    return true;
  }

  const beforeDm = settings.action === "ban" || settings.action === "kick";
  const dmKey = `honeypot:${message.id ?? randomUUID()}`;
  const notifyTarget = (action: string, phase: "before" | "after", caseId: string | null = null, caseNumber: number | null = null) => sendModerationDm(guild, { key: dmKey, targetId, actorId: botId, action, reason, phase, durationMs: action === "timeout" ? Math.min(settings.timeoutDurationMs, 28 * 24 * 60 * 60 * 1000) : action === "jail" ? settings.timeoutDurationMs : null, caseId, caseNumber });
  if (settings.dmNotification && beforeDm) await notifyTarget(settings.action, "before");
  let punishmentSucceeded = false;
  let dmAction: string = settings.action;

  try {
    if (settings.action === "ban") {
      await guild.bans.create(targetId, {
        reason: auditReason,
        deleteMessageSeconds: 24 * 60 * 60 // 86400 saniye (1 gün) içindeki tüm mesajlar Discord tarafından otomatik silinir
      });
      settings.banCount += 1;
    } else if (settings.action === "kick") {
      if (member) {
        await member.kick(auditReason);
      }
      settings.kickCount += 1;
    } else if (settings.action === "jail") {
      try {
        await applyJail(guild, botId, {
          targetId,
          ...(settings.timeoutDurationMs !== undefined ? { durationMs: settings.timeoutDurationMs } : {}),
          reason, notifyDm: false
        });
      } catch (jailErr) {
        logger.error(`HoneyPot jail uygulanamadı, zamanaşımına dönüştürülüyor (${targetId}):`, jailErr);
        if (member) {
          await member.timeout(
            Math.min(settings.timeoutDurationMs, 28 * 24 * 60 * 60 * 1000),
            `${auditReason} (Jail hatası, zamanaşımı uygulandı)`
          );
          dmAction = "timeout";
        }
      }
      settings.jailCount += 1;
    } else if (settings.action === "timeout") {
      if (member) {
        await member.timeout(
          Math.min(settings.timeoutDurationMs, 28 * 24 * 60 * 60 * 1000),
          auditReason
        );
      }
      settings.timeoutCount += 1;
    }
    punishmentSucceeded = true;
  } catch (error) {
    logger.error(`HoneyPot işlemi infaz edilemedi (${targetId}):`, error);
  }
  if (!punishmentSucceeded) return true;

  const { caseId, caseNumber, globalCaseNumber, createdAt: now } = createModerationCaseAtomic({
    guildId: guild.id,
    type: settings.action,
    targetId,
    moderatorId: botId,
    reason,
    durationMs: settings.action === "timeout" || settings.action === "jail" ? settings.timeoutDurationMs : null,
    status: settings.action === "kick" ? "completed" : "active",
    metadata: {
      honeypot: true,
      channelId: message.channel.id,
      contentSnippet: message.content ? clip(message.content, 100) : null
    },
    buildLogs: ({ caseNumber: allocatedCaseNumber, globalCaseNumber: allocatedGlobalCaseNumber }) => [{
      action: settings.action,
      actorId: botId,
      data: {
        caseNumber: allocatedCaseNumber,
        globalCaseNumber: allocatedGlobalCaseNumber,
        targetId,
        reason,
        system: "honeypot"
      }
    }]
  });

  if (settings.dmNotification && beforeDm) linkModerationDmCase(guild.id, dmKey, caseId);
  if (settings.dmNotification && !beforeDm && punishmentSucceeded) await notifyTarget(dmAction, "after", caseId, caseNumber);

  await sendOwnerModerationLog(client, {
    caseId,
    caseNumber,
    globalCaseNumber,
    guildId: guild.id,
    actorId: botId,
    targetId,
    action: settings.action,
    reason,
    durationMs: settings.action === "timeout" || settings.action === "jail" ? settings.timeoutDurationMs : null,
    status: settings.action === "kick" ? "completed" : "active",
    createdAt: now,
    metadata: { honeypot: true }
  }).catch(() => null);

  // Sunucu yöneticilerine güvenlik amaçlı otomatik DM bildirimi ilet
  await notifyAdminsHoneypotTrigger(guild, client, {
    targetUser,
    channelId: message.channel.id,
    action: settings.action,
    reason
  }).catch((err) => {
    logger.warn(`HoneyPot yönetici DM bildirimi gönderilemedi (${guild.name}): ${err instanceof Error ? err.message : String(err)}`);
  });

  settings.triggerCount += 1;
  settings.lastTriggeredAt = now;
  settings.lastTriggeredUserId = targetId;

  await saveHoneypotSettings(guild.id, settings);

  refreshHoneypotWarningMessage(client, guild, settings).catch(() => null);

  return true;
}

export async function notifyAdminsHoneypotTrigger(
  guild: Guild | { id: string; name: string; ownerId?: string | null; memberCount?: number; members?: { cache?: { [Symbol.iterator](): IterableIterator<[string, unknown]> }; fetch?: (id?: unknown) => Promise<unknown> } },
  client: LexnayClient | { user?: { id?: string } | null; users?: { fetch: (id: string) => Promise<{ bot?: boolean; send: (options: { content: string }) => Promise<unknown> } | null> } },
  details: {
    targetUser: { id: string; username: string; tag?: string };
    channelId: string;
    action: HoneypotAction;
    reason: string;
  }
): Promise<string[]> {
  const adminIds = new Set<string>();
  const botId = client.user?.id;

  if (guild.ownerId && guild.ownerId !== details.targetUser.id && guild.ownerId !== botId) {
    adminIds.add(guild.ownerId);
  }

  // Üye sayısı makul ise veya sunucu sahibi önbellekte yoksa tamamla
  if (guild.memberCount && guild.memberCount < 250 && typeof guild.members?.fetch === "function") {
    await guild.members.fetch().catch(() => null);
  } else if (guild.ownerId && typeof guild.members?.fetch === "function") {
    await guild.members.fetch(guild.ownerId).catch(() => null);
  }

  const memberCache = guild.members?.cache as Map<string, { user?: { bot?: boolean }; permissions?: { has: (bit: bigint) => boolean } }> | undefined;
  if (memberCache && typeof memberCache[Symbol.iterator] === "function") {
    for (const [id, m] of memberCache) {
      if (id === details.targetUser.id || id === botId) continue;
      if (m.user?.bot) continue;
      if (m.permissions?.has(PermissionFlagsBits.Administrator)) {
        adminIds.add(id);
      }
    }
  }

  const actionText = `${honeypotActionDisplayName(details.action)}${
    details.action === "ban" ? " *(Son 1 günlük mesajlar Discord tarafından otomatik silindi)*" : ""
  }`;

  const adminNotice = [
    `${emojiMention(emojiler.protection.shield)} **${clean(guild.name)}** sunucusunda bir kullanıcı güvenlik tuzağına takıldı!`,
    `● **Kullanıcı:** <@${details.targetUser.id}> (\`${clean(details.targetUser.tag ?? details.targetUser.username)}\` • \`${details.targetUser.id}\`)`,
    `● **Sebep:** ${clean(details.reason)}`,
    `● **İşlem:** ${actionText}`,
    `● **Tuzak Kanalı:** <#${details.channelId}>`,
    `Bu işlem botlar, selfbotlar ve yetkisiz spam hesapları engellemek amacıyla otomatik olarak uygulanmıştır.`,
    `-# Bu bildirim sunucu güvenliği kapsamında yönetici yetkisine sahip yetkililere iletilmiştir.`
  ].join("\n");

  const notifiedAdminIds: string[] = [];
  const targetRecipients = Array.from(adminIds).slice(0, 10);

  await Promise.allSettled(
    targetRecipients.map(async (adminId) => {
      try {
        const user = typeof client.users?.fetch === "function" ? await client.users.fetch(adminId).catch(() => null) : null;
        if (user && !("bot" in user && user.bot) && typeof user.send === "function") {
          await user.send({ content: adminNotice }).catch(() => null);
          notifiedAdminIds.push(adminId);
        }
      } catch {
        // DM kapalıysa veya hata alınırsa güvenle devam et
      }
    })
  );

  return notifiedAdminIds;
}
