import {
  AuditLogEvent,
  escapeMarkdown,
  PermissionFlagsBits,
  type Guild,
  type GuildAuditLogsEntry,
  type GuildMember,
  type Role
} from "discord.js";
import { eq } from "drizzle-orm";
import { db } from "../database/index.js";
import {
  antinukeSettings,
  type AntinukeAction,
  type AntinukeSettings
} from "../database/schema/index.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { emojiler, emojiMention } from "../emojiler.js";
import { isOwner } from "./ownerOnly.js";
import { logger } from "./logger.js";
import { formatAuditReason } from "./moderationActions.js";
import { applyJail } from "./jailService.js";
import { sendOwnerModerationLog } from "./ownerPanel.js";
import { queueGuildLog } from "./guildLogDelivery.js";
import { createModerationCaseAtomic } from "./moderationCaseStore.js";

export type { AntinukeAction, AntinukeSettings };

export type AntinukeTriggerType =
  | "channel_delete"
  | "channel_create"
  | "role_delete"
  | "role_create"
  | "role_update_dangerous"
  | "ban"
  | "kick"
  | "bot_add"
  | "webhook"
  | "guild_update";

const settingsCache = new Map<string, AntinukeSettings>();
const actionTimestamps = new Map<string, number[]>();
const incidentLocks = new Set<string>();

const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [key, timestamps] of actionTimestamps) {
    const valid = timestamps.filter((t) => now - t < 120_000);
    if (!valid.length) {
      actionTimestamps.delete(key);
    } else {
      actionTimestamps.set(key, valid);
    }
  }
}, 60_000);
cleanupInterval.unref();

export function clean(text: string): string {
  return escapeMarkdown(text).replace(/@/g, "@\u200b");
}

export function antinukeActionDisplayName(action: AntinukeAction): string {
  switch (action) {
    case "roles_remove":
      return "Rolleri Alma (Yetki Sıfırlama)";
    case "quarantine":
      return "Karantina (Jail)";
    case "ban":
      return "Kalıcı Yasaklama (Ban)";
    case "kick":
      return "Sunucudan Atma (Kick)";
    default:
      return action;
  }
}

export function antinukeTriggerDisplayName(type: AntinukeTriggerType): string {
  switch (type) {
    case "channel_delete":
      return "Toplu Kanal Silme";
    case "channel_create":
      return "Hızlı Kanal Açma Saldırısı";
    case "role_delete":
      return "Toplu Rol Silme";
    case "role_create":
      return "Hızlı Rol Açma Saldırısı";
    case "role_update_dangerous":
      return "Role Tehlikeli / Yönetici Yetkisi Verme";
    case "ban":
      return "Toplu Ban Saldırısı";
    case "kick":
      return "Toplu Kick Saldırısı";
    case "bot_add":
      return "İzinsiz Bot Ekleme";
    case "webhook":
      return "Webhook Saldırısı";
    case "guild_update":
      return "Sunucu Ayarları Saldırısı";
    default:
      return type;
  }
}

export function defaultAntinukeSettings(guildId: string): AntinukeSettings {
  return {
    guildId,
    enabled: false,
    action: "roles_remove",
    whitelistUserIds: [],
    whitelistRoleIds: [],
    channelDeleteLimit: 3,
    channelCreateLimit: 3,
    roleDeleteLimit: 3,
    roleCreateLimit: 3,
    roleUpdateProtect: true,
    banLimit: 3,
    kickLimit: 3,
    botAddProtect: true,
    webhookLimit: 3,
    guildUpdateProtect: true,
    windowSeconds: 10,
    revertChanges: true,
    dmAlerts: true,
    logChannelId: null,
    incidentCount: 0,
    lastIncidentAt: null,
    lastIncidentUserId: null,
    lastIncidentType: null,
    updatedAt: new Date()
  };
}

export async function getAntinukeSettings(guildId: string, fresh = false): Promise<AntinukeSettings> {
  if (!fresh && settingsCache.has(guildId)) {
    return { ...settingsCache.get(guildId)! };
  }

  const [row] = await db
    .select()
    .from(antinukeSettings)
    .where(eq(antinukeSettings.guildId, guildId));

  if (!row) {
    const defaults = defaultAntinukeSettings(guildId);
    settingsCache.set(guildId, defaults);
    return { ...defaults };
  }

  const parsed: AntinukeSettings = {
    ...row,
    whitelistUserIds: Array.isArray(row.whitelistUserIds) ? row.whitelistUserIds : [],
    whitelistRoleIds: Array.isArray(row.whitelistRoleIds) ? row.whitelistRoleIds : []
  };

  settingsCache.set(guildId, parsed);
  return { ...parsed };
}

export async function saveAntinukeSettings(
  guildId: string,
  patch: Partial<AntinukeSettings>
): Promise<AntinukeSettings> {
  const current = await getAntinukeSettings(guildId);
  const updated: AntinukeSettings = {
    ...current,
    ...patch,
    whitelistUserIds: Array.isArray(patch.whitelistUserIds) ? patch.whitelistUserIds : current.whitelistUserIds,
    whitelistRoleIds: Array.isArray(patch.whitelistRoleIds) ? patch.whitelistRoleIds : current.whitelistRoleIds,
    updatedAt: new Date()
  };

  await db
    .insert(antinukeSettings)
    .values({
      ...updated
    })
    .onConflictDoUpdate({
      target: antinukeSettings.guildId,
      set: {
        ...updated
      }
    });

  settingsCache.set(guildId, updated);
  return { ...updated };
}

export function clearAntinukeCache(guildId?: string): void {
  if (guildId) {
    settingsCache.delete(guildId);
  } else {
    settingsCache.clear();
  }
}

type GuildLikeForBypass =
  | Guild
  | {
      id: string;
      ownerId?: string | null;
      members?: {
        cache?: { get: (id: string) => unknown };
        fetch?: (id: string) => Promise<unknown>;
      };
    };

function hasWhitelistedRole(member: unknown, whitelistRoleIds: string[]): boolean {
  const rolesCache = (member as { roles?: { cache?: { has: (id: string) => boolean } } } | null | undefined)?.roles?.cache;
  if (!rolesCache) return false;
  return whitelistRoleIds.some((roleId) => rolesCache.has(roleId));
}

export function isBypassed(
  guild: GuildLikeForBypass,
  executorId: string,
  settings: AntinukeSettings,
  botId?: string
): boolean {
  if (!executorId) return true;
  if (executorId === guild.ownerId) return true;
  if (botId && executorId === botId) return true;
  if (isOwner(executorId)) return true;
  if (settings.whitelistUserIds.includes(executorId)) return true;

  if (settings.whitelistRoleIds.length > 0 && guild.members?.cache) {
    const member = guild.members.cache.get(executorId);
    if (hasWhitelistedRole(member, settings.whitelistRoleIds)) {
      return true;
    }
  }

  return false;
}

export async function isExecutorBypassed(
  guild: GuildLikeForBypass,
  executorId: string,
  settings: AntinukeSettings,
  botId?: string
): Promise<boolean> {
  if (isBypassed(guild, executorId, settings, botId)) {
    return true;
  }

  if (settings.whitelistRoleIds.length === 0) {
    return false;
  }

  if (guild.members?.cache?.get(executorId) || typeof guild.members?.fetch !== "function") {
    return false;
  }

  const member = await guild.members.fetch(executorId).catch(() => null);
  return hasWhitelistedRole(member, settings.whitelistRoleIds);
}

export function recordAndCheckRateLimit(
  guildId: string,
  executorId: string,
  actionType: AntinukeTriggerType,
  limit: number,
  windowSeconds: number
): boolean {
  const now = Date.now();
  const windowMs = Math.max(1, windowSeconds) * 1000;
  const key = `${guildId}:${executorId}:${actionType}`;

  const current = (actionTimestamps.get(key) ?? []).filter((t) => now - t <= windowMs);
  current.push(now);
  actionTimestamps.set(key, current);

  return current.length > limit;
}

export const DANGEROUS_PERMISSIONS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageWebhooks
] as const;

export function hasDangerousPermissionAdded(oldPerms: bigint, newPerms: bigint): boolean {
  for (const perm of DANGEROUS_PERMISSIONS) {
    const had = (oldPerms & perm) === perm;
    const hasNow = (newPerms & perm) === perm;
    if (!had && hasNow) return true;
  }
  return false;
}

export async function handleAntinukeIncident(
  guild: Guild,
  client: LexnayClient | { user?: { id?: string } | null; users?: { fetch: (id: string) => Promise<{ bot?: boolean; send: (options: { content: string }) => Promise<unknown> } | null> } },
  details: {
    executorId: string;
    triggerType: AntinukeTriggerType;
    targetId?: string | null;
    extraInfo?: string | null;
    revertWork?: () => Promise<void>;
  }
): Promise<boolean> {
  const botId = client.user?.id;
  if (!botId || !details.executorId || details.executorId === botId) return false;

  const settings = await getAntinukeSettings(guild.id);
  if (!settings.enabled) return false;

  if (await isExecutorBypassed(guild, details.executorId, settings, botId)) {
    return false;
  }

  const lockKey = `${guild.id}:${details.executorId}:${details.triggerType}`;
  if (incidentLocks.has(lockKey)) return false;
  incidentLocks.add(lockKey);

  try {
    const executorMember = await guild.members.fetch(details.executorId).catch(() => null);
    const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);

    logger.warn(`[Anti-Nuke] İhlal tespit edildi! Sunucu: ${guild.name} (${guild.id}), Saldırgan: ${details.executorId}, Tür: ${details.triggerType}`);

    const reason = `[Anti-Nuke] ${antinukeTriggerDisplayName(details.triggerType)}${details.extraInfo ? ` (${details.extraInfo})` : ""}`;
    const auditReason = formatAuditReason(reason, botId);

    // 1. Zararlı işlemi geri alma (Revert)
    if (settings.revertChanges && typeof details.revertWork === "function") {
      try {
        await details.revertWork();
      } catch (revertErr) {
        logger.error(`[Anti-Nuke] Geri alma işlemi başarısız (${guild.name}):`, revertErr);
      }
    }

    // 2. Saldırgan yetkiliye yaptırım uygula
    let penaltySuccess = false;
    let penaltyError: string | null = null;

    if (executorMember && botMember) {
      const canManage = botMember.permissions.has(PermissionFlagsBits.ManageRoles) &&
        botMember.roles.highest.comparePositionTo(executorMember.roles.highest) > 0;

      if (!canManage && settings.action !== "ban") {
        penaltyError = "Botun rol hiyerarşisi saldırgan yetkiliden düşük olduğu için işlem yapılamadı!";
      } else {
        try {
          if (settings.action === "roles_remove") {
            const manageableRoles = executorMember.roles.cache.filter(
              (r) => r.id !== guild.id && !r.managed && botMember.roles.highest.comparePositionTo(r) > 0
            );
            if (manageableRoles.size > 0) {
              await executorMember.roles.remove(manageableRoles, auditReason);
            }
            penaltySuccess = true;
          } else if (settings.action === "quarantine") {
            try {
              await applyJail(guild, botId, {
                targetId: details.executorId,
                reason,
                durationMs: 7 * 24 * 60 * 60 * 1000
              });
              penaltySuccess = true;
            } catch (jailErr) {
              logger.error("[Anti-Nuke] Jail uygulanamadı, rolleri alma deneniyor:", jailErr);
              const manageableRoles = executorMember.roles.cache.filter(
                (r) => r.id !== guild.id && !r.managed && botMember.roles.highest.comparePositionTo(r) > 0
              );
              if (manageableRoles.size > 0) {
                await executorMember.roles.remove(manageableRoles, auditReason);
              }
              penaltySuccess = true;
            }
          } else if (settings.action === "ban") {
            if (botMember.permissions.has(PermissionFlagsBits.BanMembers)) {
              await guild.bans.create(details.executorId, {
                reason: auditReason,
                deleteMessageSeconds: 86400
              });
              penaltySuccess = true;
            } else {
              penaltyError = "Botun üyeleri yasaklama (`BanMembers`) yetkisi yok!";
            }
          } else if (settings.action === "kick") {
            if (botMember.permissions.has(PermissionFlagsBits.KickMembers)) {
              await executorMember.kick(auditReason);
              penaltySuccess = true;
            } else {
              penaltyError = "Botun üyeleri atma (`KickMembers`) yetkisi yok!";
            }
          }
        } catch (penErr) {
          penaltyError = penErr instanceof Error ? penErr.message : "Yaptırım uygulanırken hata oluştu.";
          logger.error(`[Anti-Nuke] Ceza infazı başarısız (${details.executorId}):`, penErr);
        }
      }
    } else if (settings.action === "ban") {
      // Üye sunucuda değilse bile ID üzerinden ban atılabilir
      try {
        await guild.bans.create(details.executorId, {
          reason: auditReason,
          deleteMessageSeconds: 86400
        });
        penaltySuccess = true;
      } catch (err) {
        penaltyError = err instanceof Error ? err.message : "Banlanamadı.";
      }
    }

    // 3. Veritabanı & Moderasyon Sicil Kaydı
    const caseType = settings.action === "roles_remove" ? "warn" : settings.action === "quarantine" ? "jail" : settings.action;
    const { caseId, caseNumber, globalCaseNumber, createdAt: now } = createModerationCaseAtomic({
      guildId: guild.id,
      type: caseType,
      targetId: details.executorId,
      moderatorId: botId,
      reason,
      durationMs: settings.action === "quarantine" ? 7 * 24 * 60 * 60 * 1000 : null,
      status: "active",
      metadata: {
        antinuke: true,
        triggerType: details.triggerType,
        targetId: details.targetId ?? null,
        extraInfo: details.extraInfo ?? null,
        penaltySuccess,
        penaltyError
      },
      buildLogs: ({ caseNumber: allocatedCaseNumber, globalCaseNumber: allocatedGlobalCaseNumber }) => [{
        action: caseType,
        actorId: botId,
        data: {
          caseNumber: allocatedCaseNumber,
          globalCaseNumber: allocatedGlobalCaseNumber,
          targetId: details.executorId,
          reason,
          system: "antinuke"
        }
      }]
    });

    await sendOwnerModerationLog(client as LexnayClient, {
      caseId,
      caseNumber,
      globalCaseNumber,
      guildId: guild.id,
      actorId: botId,
      targetId: details.executorId,
      action: caseType,
      reason,
      durationMs: settings.action === "quarantine" ? 7 * 24 * 60 * 60 * 1000 : null,
      status: "active",
      createdAt: now,
      metadata: { antinuke: true, triggerType: details.triggerType }
    }).catch(() => null);

    // 4. İstatistik Güncelleme
    settings.incidentCount += 1;
    settings.lastIncidentAt = now;
    settings.lastIncidentUserId = details.executorId;
    settings.lastIncidentType = details.triggerType;
    await saveAntinukeSettings(guild.id, settings);

    // 5. Sunucu Log Kanalına Bildirim
    await queueGuildLog(guild, "protection", {
      title: "🛡️ Anti-Nuke Saldırı Tespiti!",
      color: 0xe74c3c,
      fields: [
        { name: "Saldırgan Yetkili", value: `<@${details.executorId}>\n\`${details.executorId}\``, inline: true },
        { name: "Saldırı Türü", value: antinukeTriggerDisplayName(details.triggerType), inline: true },
        { name: "Uygulanan Ceza", value: antinukeActionDisplayName(settings.action), inline: true },
        ...(details.extraInfo ? [{ name: "Detay", value: details.extraInfo }] : []),
        ...(penaltyError ? [{ name: "⚠️ Yaptırım Uyarısı", value: penaltyError }] : [])
      ]
    }).catch(() => null);

    // 6. Sunucu Sahibi & Yöneticilere Acil Durum DM Bildirimi
    if (settings.dmAlerts) {
      await notifyAdminsAntinuke(guild, client, {
        executorId: details.executorId,
        executorTag: executorMember?.user?.tag ?? executorMember?.user?.username ?? details.executorId,
        triggerType: details.triggerType,
        action: settings.action,
        penaltySuccess,
        ...(details.extraInfo ? { extraInfo: details.extraInfo } : {}),
        ...(penaltyError ? { penaltyError } : {})
      }).catch((err) => {
        logger.warn(`[Anti-Nuke] Yönetici DM uyarısı gönderilemedi (${guild.name}): ${err instanceof Error ? err.message : String(err)}`);
      });
    }

    return true;
  } finally {
    setTimeout(() => incidentLocks.delete(lockKey), 5000).unref?.();
  }
}

export async function notifyAdminsAntinuke(
  guild: Guild | { id: string; name: string; ownerId?: string | null; memberCount?: number; members?: { cache?: { [Symbol.iterator](): IterableIterator<[string, unknown]> }; fetch?: (id?: unknown) => Promise<unknown> } },
  client: LexnayClient | { user?: { id?: string } | null; users?: { fetch: (id: string) => Promise<{ bot?: boolean; send: (options: { content: string }) => Promise<unknown> } | null> } },
  details: {
    executorId: string;
    executorTag: string;
    triggerType: AntinukeTriggerType;
    action: AntinukeAction;
    penaltySuccess: boolean;
    penaltyError?: string | null | undefined;
    extraInfo?: string | null | undefined;
  }
): Promise<string[]> {
  const adminIds = new Set<string>();
  const botId = client.user?.id;

  if (guild.ownerId && guild.ownerId !== details.executorId && guild.ownerId !== botId) {
    adminIds.add(guild.ownerId);
  }

  if (guild.memberCount && guild.memberCount < 250 && typeof guild.members?.fetch === "function") {
    await guild.members.fetch().catch(() => null);
  } else if (guild.ownerId && typeof guild.members?.fetch === "function") {
    await guild.members.fetch(guild.ownerId).catch(() => null);
  }

  const memberCache = guild.members?.cache as Map<string, { user?: { bot?: boolean }; permissions?: { has: (bit: bigint) => boolean } }> | undefined;
  if (memberCache && typeof memberCache[Symbol.iterator] === "function") {
    for (const [id, m] of memberCache) {
      if (id === details.executorId || id === botId) continue;
      if (m.user?.bot) continue;
      if (m.permissions?.has(PermissionFlagsBits.Administrator)) {
        adminIds.add(id);
      }
    }
  }

  const statusText = details.penaltySuccess
    ? `**Başarıyla Uygulandı:** ${antinukeActionDisplayName(details.action)}`
    : `**Başarısız Oldu:** ${details.penaltyError ?? "Rol hiyerarşisi veya izin yetersiz"}`;

  const messageLines = [
    `# ${emojiMention(emojiler.protection.shield)} **ACİL GÜVENLİK ALARMI • ANTİ-NUKE**`,
    `**${clean(guild.name)}** sunucunuzda kritik bir yetkili kötüye kullanımı / baskın girişimi tespit edildi ve engellendi!`,
    "",
    `● **Saldırgan Yetkili:** <@${details.executorId}> (\`${clean(details.executorTag)}\` • \`${details.executorId}\`)`,
    `● **Saldırı Türü:** **${antinukeTriggerDisplayName(details.triggerType)}**`,
    `● **Yaptırım Sonucu:** ${statusText}`,
    ...(details.extraInfo ? [`● **Açıklama / Hedef:** ${clean(details.extraInfo)}`] : []),
    "",
    `> **Önemli Tavsiye:** Sunucunuzdaki rollerin izinlerini, audit logları (denetim kaydını) ve bu yetkilinin hesap güvenliğini acilen kontrol etmeniz önerilir.`,
    `-# Bu bildirim sunucu sahibi ve yöneticilere acil koruma protokolü kapsamında otomatik iletilmiştir.`
  ];

  const content = messageLines.join("\n");
  const notifiedIds: string[] = [];
  const recipients = Array.from(adminIds).slice(0, 10);

  await Promise.allSettled(
    recipients.map(async (adminId) => {
      try {
        const user = typeof client.users?.fetch === "function" ? await client.users.fetch(adminId).catch(() => null) : null;
        if (user && !("bot" in user && user.bot) && typeof user.send === "function") {
          await user.send({ content }).catch(() => null);
          notifiedIds.push(adminId);
        }
      } catch {
        // DM kapalıysa devam et
      }
    })
  );

  return notifiedIds;
}

export async function handleAuditLogEntryForAntinuke(
  entry: GuildAuditLogsEntry,
  guild: Guild,
  client: LexnayClient | { user?: { id?: string } | null; users?: { fetch: (id: string) => Promise<{ bot?: boolean; send: (options: { content: string }) => Promise<unknown> } | null> } }
): Promise<void> {
  const executorId = entry.executorId;
  const botId = client.user?.id;
  if (!executorId || !botId || executorId === botId) return;

  const settings = await getAntinukeSettings(guild.id);
  if (!settings.enabled) return;

  if (await isExecutorBypassed(guild, executorId, settings, botId)) return;

  let triggered = false;
  let triggerType: AntinukeTriggerType | null = null;
  let extraInfo: string | null = null;
  let revertWork: (() => Promise<void>) | undefined = undefined;

  switch (entry.action) {
    case AuditLogEvent.ChannelDelete: {
      triggerType = "channel_delete";
      triggered = recordAndCheckRateLimit(guild.id, executorId, triggerType, settings.channelDeleteLimit, settings.windowSeconds);
      extraInfo = `Hedef Kanal ID: ${entry.targetId ?? "Bilinmiyor"}`;
      break;
    }
    case AuditLogEvent.ChannelCreate: {
      triggerType = "channel_create";
      triggered = recordAndCheckRateLimit(guild.id, executorId, triggerType, settings.channelCreateLimit, settings.windowSeconds);
      extraInfo = `Hedef Kanal ID: ${entry.targetId ?? "Bilinmiyor"}`;
      break;
    }
    case AuditLogEvent.RoleDelete: {
      triggerType = "role_delete";
      triggered = recordAndCheckRateLimit(guild.id, executorId, triggerType, settings.roleDeleteLimit, settings.windowSeconds);
      extraInfo = `Hedef Rol ID: ${entry.targetId ?? "Bilinmiyor"}`;
      break;
    }
    case AuditLogEvent.RoleCreate: {
      triggerType = "role_create";
      triggered = recordAndCheckRateLimit(guild.id, executorId, triggerType, settings.roleCreateLimit, settings.windowSeconds);
      extraInfo = `Hedef Rol ID: ${entry.targetId ?? "Bilinmiyor"}`;
      break;
    }
    case AuditLogEvent.MemberBanAdd: {
      triggerType = "ban";
      triggered = recordAndCheckRateLimit(guild.id, executorId, triggerType, settings.banLimit, settings.windowSeconds);
      extraInfo = `Yasaklanan Kullanıcı ID: ${entry.targetId ?? "Bilinmiyor"}`;
      break;
    }
    case AuditLogEvent.MemberKick: {
      triggerType = "kick";
      triggered = recordAndCheckRateLimit(guild.id, executorId, triggerType, settings.kickLimit, settings.windowSeconds);
      extraInfo = `Atılan Kullanıcı ID: ${entry.targetId ?? "Bilinmiyor"}`;
      break;
    }
    case AuditLogEvent.WebhookCreate:
    case AuditLogEvent.WebhookDelete: {
      triggerType = "webhook";
      triggered = recordAndCheckRateLimit(guild.id, executorId, triggerType, settings.webhookLimit, settings.windowSeconds);
      extraInfo = `Webhook ID: ${entry.targetId ?? "Bilinmiyor"}`;
      break;
    }
    case AuditLogEvent.BotAdd: {
      if (settings.botAddProtect) {
        triggerType = "bot_add";
        triggered = true;
        const addedBotId = entry.targetId;
        if (addedBotId) {
          extraInfo = `Eklenen Bot ID: ${addedBotId}`;
          revertWork = async () => {
            await guild.bans.create(addedBotId, {
              reason: "[Anti-Nuke] Yetkisiz bot ekleme otomatik engellendi"
            }).catch(() => null);
          };
        }
      }
      break;
    }
    case AuditLogEvent.GuildUpdate: {
      if (settings.guildUpdateProtect) {
        triggerType = "guild_update";
        triggered = recordAndCheckRateLimit(guild.id, executorId, triggerType, 2, settings.windowSeconds);
      }
      break;
    }
  }

  if (triggered && triggerType) {
    await handleAntinukeIncident(guild, client, {
      executorId,
      triggerType,
      ...(entry.targetId ? { targetId: entry.targetId } : {}),
      ...(extraInfo ? { extraInfo } : {}),
      ...(revertWork ? { revertWork } : {})
    });
  }
}

export async function handleAntinukeRoleUpdate(
  before: Role,
  after: Role,
  client: LexnayClient | { user?: { id?: string } | null }
): Promise<void> {
  const settings = await getAntinukeSettings(after.guild.id);
  if (!settings.enabled || !settings.roleUpdateProtect) return;

  const dangerousAdded = hasDangerousPermissionAdded(before.permissions.bitfield, after.permissions.bitfield);
  if (!dangerousAdded) return;

  const logs = await after.guild.fetchAuditLogs({
    type: AuditLogEvent.RoleUpdate,
    limit: 1
  }).catch(() => null);

  const entry = logs?.entries.first();
  if (!entry || entry.targetId !== after.id || Date.now() - entry.createdTimestamp > 10_000) {
    return;
  }

  const executorId = entry.executorId;
  const botId = client.user?.id;
  if (!executorId || !botId || executorId === botId) return;

  if (await isExecutorBypassed(after.guild, executorId, settings, botId)) return;

  const revertWork = async () => {
    await after.setPermissions(before.permissions.bitfield, "[Anti-Nuke] Tehlikeli yetki açma geri alındı").catch(() => null);
  };

  await handleAntinukeIncident(after.guild, client, {
    executorId,
    triggerType: "role_update_dangerous",
    targetId: after.id,
    extraInfo: `Rol: ${after.name} (${after.id})`,
    revertWork
  });
}

export async function handleAntinukeBotJoin(
  member: GuildMember | { id: string; user: { bot: boolean; tag?: string; username: string }; guild: Guild; ban?: (opts?: unknown) => Promise<unknown>; kick?: (reason?: string) => Promise<unknown> },
  client: LexnayClient | { user?: { id?: string } | null }
): Promise<void> {
  if (!member.user.bot) return;

  const settings = await getAntinukeSettings(member.guild.id);
  if (!settings.enabled || !settings.botAddProtect) return;

  const logs = await member.guild.fetchAuditLogs({
    type: AuditLogEvent.BotAdd,
    limit: 1
  }).catch(() => null);

  const entry = logs?.entries.first();
  if (!entry || entry.targetId !== member.id || Date.now() - entry.createdTimestamp > 15_000) {
    return;
  }

  const executorId = entry.executorId;
  const botId = client.user?.id;
  if (!executorId || !botId || executorId === botId) return;

  if (await isExecutorBypassed(member.guild, executorId, settings, botId)) return;

  const revertWork = async () => {
    if (typeof member.ban === "function") {
      await member.ban({ reason: "[Anti-Nuke] Yetkisiz bot ekleme engellendi" }).catch(async () => {
        if (typeof member.kick === "function") {
          await member.kick("[Anti-Nuke]");
        }
      });
    } else if (typeof member.kick === "function") {
      await member.kick("[Anti-Nuke]");
    }
  };

  await handleAntinukeIncident(member.guild, client, {
    executorId,
    triggerType: "bot_add",
    targetId: member.id,
    extraInfo: `Eklenen Bot: ${member.user.tag ?? member.user.username} (${member.id})`,
    revertWork
  });
}

