import { clip } from "./text.js";
import { eq, and, desc, sql } from "drizzle-orm";
import type { Message, GuildMember } from "discord.js";
import { db } from "../database/index.js";
import {
  autoResponderSettings,
  autoResponders,
  type AutoResponder,
  type AutoResponderSettings,
  type InsertAutoResponder,
  type InsertAutoResponderSettings,
  type AutoResponderMatchType,
  type AutoResponderReplyMode
} from "../database/schema/autoResponders.js";
import { config } from "../config.js";
import { isOwner } from "./ownerOnly.js";
import { logger } from "./logger.js";

// Bellek İçi Önbellek (O(1) Sorgu Hızı)
const guildRespondersCache = new Map<string, AutoResponder[]>();
const userCooldowns = new Map<string, number>();

export function clearAutoResponderCache(guildId?: string): void {
  if (guildId) {
    guildRespondersCache.delete(guildId);
  } else {
    guildRespondersCache.clear();
  }
}

export async function getAutoResponderSettings(guildId: string): Promise<AutoResponderSettings> {
  const [existing] = await db
    .select()
    .from(autoResponderSettings)
    .where(eq(autoResponderSettings.guildId, guildId))
    .limit(1);

  if (existing) {
    return existing;
  }

  const defaultSettings: InsertAutoResponderSettings = {
    guildId,
    enabled: true,
    cooldownSeconds: 3,
    defaultReplyMode: "reply",
    defaultDeleteTrigger: false,
    ignoredChannelIds: [],
    ignoredRoleIds: [],
    managerRoleIds: [],
    updatedAt: new Date()
  };

  await db.insert(autoResponderSettings).values(defaultSettings).onConflictDoNothing();

  const [created] = await db
    .select()
    .from(autoResponderSettings)
    .where(eq(autoResponderSettings.guildId, guildId))
    .limit(1);

  return created ?? (defaultSettings as AutoResponderSettings);
}

export async function saveAutoResponderSettings(
  guildId: string,
  updates: Partial<InsertAutoResponderSettings>
): Promise<AutoResponderSettings> {
  await getAutoResponderSettings(guildId);

  await db
    .update(autoResponderSettings)
    .set({
      ...updates,
      updatedAt: new Date()
    })
    .where(eq(autoResponderSettings.guildId, guildId));

  const [saved] = await db
    .select()
    .from(autoResponderSettings)
    .where(eq(autoResponderSettings.guildId, guildId))
    .limit(1);

  return saved!;
}

export async function getAutoResponders(guildId: string, forceRefresh = false): Promise<AutoResponder[]> {
  if (!forceRefresh && guildRespondersCache.has(guildId)) {
    return guildRespondersCache.get(guildId)!;
  }

  const list = await db
    .select()
    .from(autoResponders)
    .where(eq(autoResponders.guildId, guildId))
    .orderBy(desc(autoResponders.createdAt));

  guildRespondersCache.set(guildId, list);
  return list;
}

export async function getAutoResponderById(guildId: string, id: string): Promise<AutoResponder | null> {
  const cached = guildRespondersCache.get(guildId)?.find((item) => item.id === id);
  if (cached) return cached;

  const [found] = await db
    .select()
    .from(autoResponders)
    .where(and(eq(autoResponders.guildId, guildId), eq(autoResponders.id, id)))
    .limit(1);

  return found ?? null;
}

export async function createAutoResponder(
  guildId: string,
  data: {
    trigger: string;
    response: string;
    matchType?: AutoResponderMatchType;
    caseSensitive?: boolean;
    enabled?: boolean;
    replyMode?: AutoResponderReplyMode | "default";
    deleteTrigger?: boolean;
    embed?: boolean;
    createdByUserId: string;
  }
): Promise<AutoResponder> {
  const trimmedTrigger = data.trigger.trim();
  const trimmedResponse = data.response.trim();

  if (!trimmedTrigger || !trimmedResponse) {
    throw new Error("Tetikleyici veya yanıt metni boş olamaz.");
  }

  const id = `ar_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 6)}`;

  const insertData: InsertAutoResponder = {
    id,
    guildId,
    trigger: trimmedTrigger,
    response: trimmedResponse,
    matchType: data.matchType ?? "exact",
    caseSensitive: data.caseSensitive ?? false,
    enabled: data.enabled ?? true,
    replyMode: data.replyMode ?? "default",
    deleteTrigger: data.deleteTrigger ?? false,
    embed: data.embed ?? false,
    triggerCount: 0,
    createdByUserId: data.createdByUserId,
    createdAt: new Date(),
    updatedAt: new Date()
  };

  await db.insert(autoResponders).values(insertData);
  clearAutoResponderCache(guildId);

  return (await getAutoResponderById(guildId, id))!;
}

export async function updateAutoResponder(
  guildId: string,
  id: string,
  updates: Partial<InsertAutoResponder>
): Promise<AutoResponder | null> {
  const existing = await getAutoResponderById(guildId, id);
  if (!existing) return null;

  await db
    .update(autoResponders)
    .set({
      ...updates,
      updatedAt: new Date()
    })
    .where(and(eq(autoResponders.guildId, guildId), eq(autoResponders.id, id)));

  clearAutoResponderCache(guildId);
  return await getAutoResponderById(guildId, id);
}

export async function deleteAutoResponder(guildId: string, id: string): Promise<boolean> {
  const existing = await getAutoResponderById(guildId, id);
  if (!existing) return false;

  await db
    .delete(autoResponders)
    .where(and(eq(autoResponders.guildId, guildId), eq(autoResponders.id, id)));

  clearAutoResponderCache(guildId);
  return true;
}

export async function toggleAutoResponder(guildId: string, id: string): Promise<AutoResponder | null> {
  const existing = await getAutoResponderById(guildId, id);
  if (!existing) return null;

  return await updateAutoResponder(guildId, id, {
    enabled: !existing.enabled
  });
}

export async function toggleAutoResponderSystem(guildId: string): Promise<AutoResponderSettings> {
  const current = await getAutoResponderSettings(guildId);
  return await saveAutoResponderSettings(guildId, {
    enabled: !current.enabled
  });
}

export function matchesTrigger(content: string, item: AutoResponder): boolean {
  if (!item.enabled) return false;

  const text = item.caseSensitive ? content.trim() : content.trim().toLocaleLowerCase("tr-TR");
  const target = item.caseSensitive ? item.trigger.trim() : item.trigger.trim().toLocaleLowerCase("tr-TR");

  if (!target) return false;

  switch (item.matchType) {
    case "exact":
      return text === target;
    case "startsWith":
      return text.startsWith(target);
    case "endsWith":
      return text.endsWith(target);
    case "contains": {
      if (text === target) return true;
      // Kısa kelimelerde (<= 3 karakter, örn: "sa", "ip", "as") kelime sınırlarına bakarak "kasa", "kitap" gibi sahte pozitifleri önle
      if (target.length <= 3 && !/[^a-z0-9ğüşıöç]/i.test(target)) {
        const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const regex = new RegExp(`(?:^|\\s|[.,!?;:()"-])${escaped}(?:$|\\s|[.,!?;:()"-])`, "i");
        return regex.test(text);
      }
      return text.includes(target);
    }
    default:
      return text === target;
  }
}

export function interpolateResponse(template: string, message: Message): string {
  if (!message.guild) return template;

  return template
    .replace(/{user}/g, `<@${message.author.id}>`)
    .replace(/{user\.mention}/g, `<@${message.author.id}>`)
    .replace(/{user\.name}/g, message.author.username)
    .replace(/{user\.tag}/g, message.author.tag ?? message.author.username)
    .replace(/{user\.id}/g, message.author.id)
    .replace(/{guild\.name}/g, message.guild.name)
    .replace(/{guild\.id}/g, message.guild.id)
    .replace(/{guild\.memberCount}/g, String(message.guild.memberCount ?? 0))
    .replace(/{channel}/g, `<#${message.channel.id}>`)
    .replace(/{channel\.name}/g, "name" in message.channel ? String((message.channel as { name: string }).name) : "")
    .replace(/{channel\.id}/g, message.channel.id)
    .replace(/{prefix}/g, config.prefix);
}

export function canManageAutoResponders(member: GuildMember): boolean {
  if (isOwner(member.id)) return true;
  if (member.guild.ownerId === member.id) return true;
  if (member.permissions.has("Administrator") || member.permissions.has("ManageGuild")) return true;
  return false;
}

export async function handleAutoResponderMessage(message: Message): Promise<boolean> {
  if (!message.guild || message.author.bot || message.webhookId) {
    return false;
  }

  // Komut kontrolü: Mesaj prefix ile başlıyorsa oto-cevap tetiklenmez
  if (message.content.startsWith(config.prefix)) {
    return false;
  }

  const settings = await getAutoResponderSettings(message.guild.id);
  if (!settings.enabled) {
    return false;
  }

  // Muaf kanal kontrolü
  if (settings.ignoredChannelIds.includes(message.channel.id)) {
    return false;
  }

  // Muaf rol kontrolü
  if (message.member) {
    const hasIgnoredRole = settings.ignoredRoleIds.some((rId) => message.member?.roles.cache.has(rId));
    if (hasIgnoredRole) {
      return false;
    }
  }

  const responders = await getAutoResponders(message.guild.id);
  if (responders.length === 0) {
    return false;
  }

  // Eşleşen ilk aktif oto-cevabı bul
  const matched = responders.find((r) => matchesTrigger(message.content, r));
  if (!matched) {
    return false;
  }

  // Cooldown bellek sızıntısını önlemek için periyodik temizlik (2000 kaydı aşarsa eski kayıtları sil)
  if (userCooldowns.size > 2000) {
    const pruneThreshold = Date.now() - 60_000;
    for (const [key, timestamp] of userCooldowns.entries()) {
      if (timestamp < pruneThreshold) {
        userCooldowns.delete(key);
      }
    }
  }

  // Cooldown (Bekleme Süresi) Kontrolü
  const cooldownKey = `${message.guild.id}:${message.author.id}:${matched.id}`;
  const now = Date.now();
  const lastTime = userCooldowns.get(cooldownKey) ?? 0;
  const cooldownMs = settings.cooldownSeconds * 1000;

  if (now - lastTime < cooldownMs) {
    return false;
  }

  userCooldowns.set(cooldownKey, now);

  const rawFormatted = interpolateResponse(matched.response, message);
  // Discord 2000 karakter sınırına karşı koruma
  const safeResponse = rawFormatted.length > 2000 ? clip(rawFormatted, 1997) + "..." : rawFormatted;
  const effectiveReplyMode = matched.replyMode === "default" ? settings.defaultReplyMode : matched.replyMode;
  const shouldDeleteTrigger = matched.deleteTrigger || settings.defaultDeleteTrigger;

  // Mass Mention (@everyone, @here, rol etiketleri) istismarını önleme
  const safeAllowedMentions = {
    repliedUser: true,
    parse: ["users"] as ("users" | "roles" | "everyone")[]
  };

  try {
    if (effectiveReplyMode === "dm") {
      await message.author.send({
        content: safeResponse,
        allowedMentions: { parse: ["users"] }
      }).catch(async () => {
        // DM kapalıysa kanala güvenli yanıt olarak dön
        return message.reply({
          content: safeResponse,
          allowedMentions: safeAllowedMentions,
          failIfNotExists: false
        }).catch(() => null);
      });
    } else if (effectiveReplyMode === "send") {
      if ("send" in message.channel) {
        await message.channel.send({
          content: safeResponse,
          allowedMentions: safeAllowedMentions
        });
      }
    } else {
      // reply mode
      await message.reply({
        content: safeResponse,
        allowedMentions: safeAllowedMentions,
        failIfNotExists: false
      });
    }

    if (shouldDeleteTrigger && message.deletable) {
      await message.delete().catch(() => null);
    }

    // Sayaç artırma (asenkron, akışı bekletmez)
    db.update(autoResponders)
      .set({
        triggerCount: sql`${autoResponders.triggerCount} + 1`,
        updatedAt: new Date()
      })
      .where(eq(autoResponders.id, matched.id))
      .catch((err) => logger.warn(`Oto-cevap sayaç güncellenemedi: ${matched.id} - ${String(err)}`));

    return true;
  } catch (error) {
    logger.error(`Oto-cevap yürütülürken hata oluştu: ${matched.id}`, error);
    return false;
  }
}
