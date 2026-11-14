import { moderationDmEntryButton, moderationDmEntryRow } from "./moderationDmEntry.js";
import { sendModerationDm } from "./moderationDmService.js";
import { randomUUID } from "node:crypto";
import { and, inArray, eq, sql } from "drizzle-orm";
import {
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type Message,
  type Role,
  type StringSelectMenuInteraction
} from "discord.js";
import { db } from "../database/index.js";
import { moderationCaseLogs, moderationCases, moderationSettings } from "../database/schema/index.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { emojiler, emojiMention } from "../emojiler.js";
import { componentsV2Flags, container, section, textDisplay, thumbnail } from "./componentsV2.js";
import { isOwner } from "./ownerOnly.js";
import { getModerationManagerRoleIds } from "./moderationActions.js";
import { prefixUsage } from "./commandUsage.js";
import { sendOwnerModerationLog } from "./ownerPanel.js";
import { logger } from "./logger.js";
import { createModerationCaseAtomic } from "./moderationCaseStore.js";

const customIdPrefix = "lexnay-mute-settings";
const maxRoleMuteDurationMs = 365 * 24 * 60 * 60 * 1000;
const roleSelectSize = 25;
const roleSelectsPerPage = 3;
const rolePageSize = roleSelectSize * roleSelectsPerPage;
const emojis = {
  approve: emojiMention(emojiler.moderation.approve),
  reject: emojiMention(emojiler.moderation.reject),
  time: emojiMention(emojiler.moderation.time),
  message: emojiMention(emojiler.moderation.message),
  user: emojiMention(emojiler.moderation.user),
  edit: emojiMention(emojiler.moderation.edit),
  channel: emojiMention(emojiler.moderation.channel)
} as const;

type MuteMode = "role";
type MuteSource = ChatInputCommandInteraction | Message;

type MuteSettings = {
  guildId: string;
  managerRoleIds: string[];
  muteMode: MuteMode;
  muteRoleId: string | null;
  muteBaseRoleId: string | null;
};

type MuteInput = {
  targetId: string;
  reason: string;
  durationMs?: number;
};

type CaseResult = {
  caseId: string | null;
  caseNumber: number | null;
  globalCaseNumber: number | null;
  createdAt: Date | null;
  caseSaved: boolean;
};

export function isMuteSettingsComponent(customId: string): boolean {
  return customId.startsWith(`${customIdPrefix}:`);
}

export async function handleMuteSettingsComponent(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  client: LexnayClient
): Promise<void> {
  const [, action, ownerId, pageValue] = interaction.customId.split(":");
  const page = Math.max(Number(pageValue ?? 0) || 0, 0);

  if (!interaction.guild || !ownerId || interaction.user.id !== ownerId) {
    await interaction.reply({
      embeds: [buildInfoEmbed(interaction, "Yetki Hatası", ["Bu mute ayar paneli sana ait değil."], 0xed4245)],
      ephemeral: true
    });
    return;
  }

  const permissionError = await muteSettingsPermissionError(interaction.guild, interaction.user.id);

  if (permissionError) {
    await interaction.reply({
      embeds: [buildInfoEmbed(interaction, "Yetki Hatası", [permissionError], 0xed4245)],
      ephemeral: true
    });
    return;
  }

  if (interaction.isButton()) {
    if (action === "noop") {
      await interaction.deferUpdate().catch(() => null);
      return;
    }

    if (
      action === "role-panel" ||
      action === "auto-panel" ||
      action === "refresh-role" ||
      action === "refresh-auto" ||
      action === "page-role-prev" ||
      action === "page-role-next" ||
      action === "page-auto-prev" ||
      action === "page-auto-next"
    ) {
      const selectMode = action === "auto-panel" || action === "refresh-auto" || action === "page-auto-prev" || action === "page-auto-next" ? "auto" : "role";
      await interaction.update({
        components: buildMuteProcessingPanel(
          interaction,
          action === "refresh-role" || action === "refresh-auto" ? "Roller yenileniyor..." : "Panel hazırlanıyor..."
        ) as never,
        flags: componentsV2Flags
      });

      const notice = action === "role-panel"
        ? ["Aşağıdaki menüden kullanılacak mute rolünü seç."]
        : action === "auto-panel"
          ? ["Aşağıdaki menüden üye rolünü seç; mute rolü bu rolün üstüne açılacak."]
          : action === "page-role-prev" || action === "page-role-next" || action === "page-auto-prev" || action === "page-auto-next"
            ? ["Rol listesi sayfası güncellendi."]
          : ["Panel güncellendi."];

      await interaction.editReply({
        components: (await buildMuteSettingsPanel(interaction, client, notice, selectMode, page)) as never,
      });
      return;
    }

    await interaction.deferUpdate().catch(() => null);
    return;
  }

  if (!interaction.isStringSelectMenu()) {
    return;
  }

  const selectedRoleId = interaction.values[0];

  if (!selectedRoleId) {
    await interaction.deferUpdate().catch(() => null);
    return;
  }

  if (action === "set-role") {
    await interaction.update({
      components: buildMuteProcessingPanel(interaction, "Mute rolü kaydediliyor...") as never,
      flags: componentsV2Flags
    });

    const role = await interaction.guild.roles.fetch(selectedRoleId).catch(() => null);

    if (!role || role.managed || role.id === interaction.guild.roles.everyone.id) {
      await interaction.editReply({
        components: (await buildMuteSettingsPanel(interaction, client, ["Geçerli ve yönetilebilir bir mute rolü seçmelisin."], "role", page)) as never
      });
      return;
    }

    const hierarchyError = await roleHierarchyError(interaction.guild, role.id);

    if (hierarchyError) {
      await interaction.editReply({
        components: (await buildMuteSettingsPanel(interaction, client, [hierarchyError], "role", page)) as never
      });
      return;
    }

    await saveMuteSettings(interaction.guild.id, { muteMode: "role", muteRoleId: role.id });
    await interaction.editReply({
      components: (await buildMuteSettingsPanel(interaction, client, [`Mute rolü ${role} olarak ayarlandı.`], "role", page)) as never,
    });
    return;
  }

  if (action === "auto-role") {
    await interaction.update({
      components: buildMuteProcessingPanel(interaction, "Mute rolü oluşturuluyor ve kanal izinleri ayarlanıyor...") as never,
      flags: componentsV2Flags
    });

    const result = await autoConfigureMuteRole(interaction.guild, selectedRoleId, interaction.user.id);
    await interaction.editReply({
      components: (await buildMuteSettingsPanel(interaction, client, result.lines)) as never
    });
  }
}

export async function showMuteSettingsPanel(
  source: MuteSource,
  client: LexnayClient,
  lines: string[] = ["Mute sistemi için kullanılacak rolü buradan ayarlayabilirsin."]
): Promise<void> {
  const guild = source.guild;
  const actorId = "author" in source ? source.author.id : source.user.id;

  if (!guild) {
    await replyInfo(source, "Sunucu Gerekli", ["Bu komut sadece sunucularda kullanılabilir."], 0xed4245);
    return;
  }

  const permissionError = await muteSettingsPermissionError(guild, actorId);

  if (permissionError) {
    await replyInfo(source, "Yetki Hatası", [permissionError], 0xed4245);
    return;
  }

  await replySource(source, {
    components: (await buildMuteSettingsPanel(source, client, lines)) as never,
    flags: "user" in source ? MessageFlags.Ephemeral | componentsV2Flags : componentsV2Flags
  });
}

export async function showMuteEntryPanel(source: MuteSource, client: LexnayClient): Promise<void> {
  const guild = source.guild;

  if (!guild) {
    await replyInfo(source, "Sunucu Gerekli", ["Bu komut sadece sunucularda kullanılabilir."], 0xed4245);
    return;
  }

  const settings = await getFreshMuteSettings(guild);
  const isConfigured = Boolean(settings.muteRoleId);

  if (!isConfigured) {
    await showMuteSettingsPanel(source, client, [
      "Bu sunucuda mute sistemi ilk kez ayarlanıyor.",
      "Mute için bir rol seçebilir veya otomatik kurulum yapabilirsin.",
      `Timeout işlemleri ayrı komuttur: \`${prefixUsage("timeout")} <kullanıcı-id> <süre> [sebep]\`.`
    ]);
    return;
  }

  await replyEmbed(source, buildMuteUsageEmbed(source, settings));
}

export async function executeMute(source: MuteSource, client: LexnayClient, input: MuteInput): Promise<void> {
  const guild = source.guild;
  const actor = "author" in source ? source.author : source.user;
  const actorName = actor.username;

  if (!guild) {
    await replyInfo(source, "İşlem Başarısız", ["Bu komut sadece sunucularda kullanılabilir."], 0xed4245);
    return;
  }

  const settings = await getFreshMuteSettings(guild);

  if (!settings.muteRoleId) {
    await showMuteSettingsPanel(source, client, ["Mute rolü ayarlı değil. Devam etmek için bir mute rolü seç veya otomatik kurulum yap."]);
    return;
  }

  const targetMember = await guild.members.fetch(input.targetId).catch(() => null);

  if (!targetMember) {
    await replyInfo(source, "İşlem Başarısız", ["Mute işlemi sadece sunucuda bulunan kullanıcılar için yapılabilir."], 0xed4245);
    return;
  }

  const permissionError = await mutePermissionError(guild, actor.id, targetMember, settings, "mute");

  if (permissionError) {
    await replyInfo(source, "Yetki Hatası", [permissionError], 0xed4245);
    return;
  }

  const stateError = muteStateError(targetMember, settings);

  if (stateError) {
    await replyInfo(source, "İşlem Gerekmiyor", [stateError], 0xed4245);
    return;
  }

  if ("deferReply" in source) {
    await source.deferReply({ flags: MessageFlags.Ephemeral });
  }

  const expiresAt = input.durationMs ? new Date(Date.now() + input.durationMs) : null;
  const auditReason = formatAuditReason(input.reason, actor.id);

  try {
    await targetMember.roles.add(settings.muteRoleId, auditReason);
  } catch (error) {
    await replyDeferredInfo(source, "Mute İşlemi Başarısız", [
      formatDiscordRoleError(error)
    ], 0xed4245, actorName);
    return;
  }

  const caseResult = await createMuteCase(guild.id, actor.id, targetMember.id, "mute", input, settings, expiresAt);
  await maybeSendOwnerLog(client, guild.id, actor.id, targetMember.id, "mute", input, caseResult, expiresAt, settings);
  await sendModerationDm(guild, { key: `mute:${caseResult.caseId ?? randomUUID()}`, targetId: targetMember.id, actorId: actor.id, action: "mute", reason: input.reason, phase: "after", durationMs: input.durationMs ?? null, caseId: caseResult.caseId, caseNumber: caseResult.caseNumber });

  await replyDeferredInfo(source, "Mute İşlemi Tamamlandı", [
    `${emojis.user} Kullanıcı: ${targetMember} (\`${targetMember.id}\`)`,
    `${emojis.edit} İşlem: **Rol Mute**`,
    `${emojis.user} Mute Rolü: <@&${settings.muteRoleId}>`,
    `${emojis.time} Süre: **${input.durationMs ? formatDuration(input.durationMs) : "Süresiz"}**`,
    ...(expiresAt ? [`${emojis.time} Bitiş: <t:${Math.floor(expiresAt.getTime() / 1000)}:R>`] : []),
    `${emojis.message} Sebep: **${input.reason}**`,
    `${emojis.time} Ceza ID: **${caseResult.caseNumber ? `#${caseResult.caseNumber}` : "Kaydedilemedi"}**`,
    `${emojis.time} Global ID: **${caseResult.globalCaseNumber ? `#${caseResult.globalCaseNumber}` : "Kaydedilemedi"}**`
  ], 0x2ecc71, actorName);
}

export async function executeUnmute(source: MuteSource, client: LexnayClient, input: MuteInput): Promise<void> {
  const guild = source.guild;
  const actor = "author" in source ? source.author : source.user;

  if (!guild) {
    await replyInfo(source, "İşlem Başarısız", ["Bu komut sadece sunucularda kullanılabilir."], 0xed4245);
    return;
  }

  const settings = await getFreshMuteSettings(guild);
  const targetMember = await guild.members.fetch(input.targetId).catch(() => null);

  if (!targetMember) {
    await replyInfo(source, "İşlem Başarısız", ["Mute kaldırma işlemi sadece sunucuda bulunan kullanıcılar için yapılabilir."], 0xed4245);
    return;
  }

  const permissionError = await mutePermissionError(guild, actor.id, targetMember, settings, "unmute");

  if (permissionError) {
    await replyInfo(source, "Yetki Hatası", [permissionError], 0xed4245);
    return;
  }

  const hasRoleMute = Boolean(settings.muteRoleId && targetMember.roles.cache.has(settings.muteRoleId));

  if (!hasRoleMute) {
    await replyInfo(source, "İşlem Gerekmiyor", ["Bu kullanıcıda aktif mute rolü bulunmuyor."], 0xed4245);
    return;
  }

  if ("deferReply" in source) {
    await source.deferReply({ flags: MessageFlags.Ephemeral });
  }

  const auditReason = formatAuditReason(input.reason, actor.id);

  if (hasRoleMute && settings.muteRoleId) {
    try {
      await targetMember.roles.remove(settings.muteRoleId, auditReason);
    } catch (error) {
      await replyDeferredInfo(source, "Unmute İşlemi Başarısız", [
        formatDiscordRoleError(error)
      ], 0xed4245, actor.username);
      return;
    }
  }

  await revokeActiveMuteCases(guild.id, targetMember.id, actor.id);
  const caseResult = await createMuteCase(guild.id, actor.id, targetMember.id, "unmute", input, settings, null);
  await maybeSendOwnerLog(client, guild.id, actor.id, targetMember.id, "unmute", input, caseResult, null, settings);
  await sendModerationDm(guild, { key: `unmute:${caseResult.caseId ?? randomUUID()}`, targetId: targetMember.id, actorId: actor.id, action: "unmute", reason: input.reason, phase: "after", durationMs: input.durationMs ?? null, caseId: caseResult.caseId, caseNumber: caseResult.caseNumber });

  await replyDeferredInfo(source, "Unmute İşlemi Tamamlandı", [
    `${emojis.user} Kullanıcı: ${targetMember} (\`${targetMember.id}\`)`,
    `${emojis.edit} Kaldırılan: **Rol Mute**`,
    `${emojis.message} Sebep: **${input.reason}**`,
    `${emojis.time} Ceza ID: **${caseResult.caseNumber ? `#${caseResult.caseNumber}` : "Kaydedilemedi"}**`,
    `${emojis.time} Global ID: **${caseResult.globalCaseNumber ? `#${caseResult.globalCaseNumber}` : "Kaydedilemedi"}**`
  ], 0x2ecc71, actor.username);
}

export function parseMuteInput(args: string[]): MuteInput | null {
  const targetId = cleanUserId(args[0] ?? "");

  if (!targetId) {
    return null;
  }

  const tokens = args.slice(1);
  let selectedDuration: { durationMs: number; usedTokenCount: number } | null = null;

  for (let index = 1; index <= tokens.length; index += 1) {
    const durationMs = parseMuteDuration(tokens.slice(0, index).join(" "));

    if (durationMs) {
      selectedDuration = {
        durationMs,
        usedTokenCount: index
      };
    }
  }

  return {
    targetId,
    ...(selectedDuration ? { durationMs: selectedDuration.durationMs } : {}),
    reason: normalizeMuteReason(tokens.slice(selectedDuration?.usedTokenCount ?? 0).join(" "))
  };
}

export function cleanUserId(value: string): string | null {
  const cleaned = value.replace(/[<@!>]/g, "").trim();
  return /^\d{17,20}$/.test(cleaned) ? cleaned : null;
}

export function normalizeMuteReason(reason: string | null | undefined): string {
  const cleaned = reason?.trim();
  return cleaned ? cleaned.slice(0, 512) : "Sebep belirtilmedi";
}

export function parseMuteDuration(input: string): number | null {
  const normalized = input.toLocaleLowerCase("tr-TR").replace(/,/g, " ").replace(/\s+/g, " ").trim();

  if (!normalized) {
    return null;
  }

  const unitToMs: Record<string, number> = {
    s: 1_000,
    sn: 1_000,
    saniye: 1_000,
    saniyelik: 1_000,
    m: 60_000,
    dk: 60_000,
    d: 60_000,
    dakika: 60_000,
    dakikalık: 60_000,
    h: 3_600_000,
    sa: 3_600_000,
    st: 3_600_000,
    saat: 3_600_000,
    saatlik: 3_600_000,
    g: 86_400_000,
    gün: 86_400_000,
    gun: 86_400_000,
    günlük: 86_400_000,
    gunluk: 86_400_000
  };
  const matches = [...normalized.matchAll(/(\d+)\s*([a-zçğıöşü]+)/giu)];

  if (matches.length === 0) {
    return null;
  }

  let totalMs = 0;
  let consumed = "";

  for (const match of matches) {
    const amount = Number(match[1]);
    const unit = match[2]?.toLocaleLowerCase("tr-TR");
    const multiplier = unit ? unitToMs[unit] : undefined;

    if (!Number.isSafeInteger(amount) || amount <= 0 || !multiplier) {
      return null;
    }

    totalMs += amount * multiplier;
    consumed += match[0];
  }

  if (consumed.replace(/\s+/g, "") !== normalized.replace(/\s+/g, "")) {
    return null;
  }

  return totalMs >= 1_000 && totalMs <= maxRoleMuteDurationMs ? totalMs : null;
}

export async function sweepExpiredMuteCases(client: LexnayClient): Promise<number> {
  const ownedGuildIds = client.shard ? [...client.guilds.cache.keys()] : null;
  if (ownedGuildIds?.length === 0) return 0;
  const now = new Date();
  const expiredMutes = await db
    .select()
    .from(moderationCases)
    .where(and(
      eq(moderationCases.type, "mute"),
      eq(moderationCases.status, "active"),
      ownedGuildIds ? inArray(moderationCases.guildId, ownedGuildIds) : undefined,
      sql`${moderationCases.durationMs} is not null`,
      sql`${moderationCases.expiresAt} is not null`,
      sql`${moderationCases.expiresAt} <= ${now}`
    ))
    .limit(25);

  let completedCount = 0;

  for (const moderationCase of expiredMutes) {
    const guild = client.guilds.cache.get(moderationCase.guildId) ?? await client.guilds.fetch(moderationCase.guildId).catch(() => null);

    if (!guild) {
      continue;
    }

    const member = await guild.members.fetch(moderationCase.targetId).catch(() => null);
    const metadata = (moderationCase.metadata ?? {}) as Record<string, unknown>;
    const settings = await getFreshMuteSettings(guild);
    const muteRoleId = typeof metadata.muteRoleId === "string" ? metadata.muteRoleId : settings.muteRoleId;
    const actorId = client.user?.id ?? "system";
    const reason = `Mute süresi doldu. Ceza ID: #${moderationCase.caseNumber}`;

    try {
      if (member) {
        if (muteRoleId && member.roles.cache.has(muteRoleId)) {
          await member.roles.remove(muteRoleId, formatAuditReason(reason, actorId));
        }

      }

      await db
        .update(moderationCases)
        .set({ status: "expired", revokedAt: now, revokedBy: actorId })
        .where(eq(moderationCases.id, moderationCase.id));

      await db.insert(moderationCaseLogs).values({
        id: randomUUID(),
        caseId: moderationCase.id,
        guildId: moderationCase.guildId,
        action: "mute-expire",
        actorId,
        data: {
          caseNumber: moderationCase.caseNumber,
          globalCaseNumber: moderationCase.globalCaseNumber,
          targetId: moderationCase.targetId,
          reason
        },
        createdAt: now
      });

      await sendOwnerModerationLog(client, {
        caseId: moderationCase.id,
        caseNumber: moderationCase.caseNumber,
        globalCaseNumber: moderationCase.globalCaseNumber,
        guildId: moderationCase.guildId,
        actorId,
        targetId: moderationCase.targetId,
        action: "unmute",
        reason,
        durationMs: moderationCase.durationMs ?? null,
        status: "expired",
        createdAt: now,
        metadata: {
          originalAction: "mute",
          expiredCaseId: moderationCase.id,
          expiredAt: now.toISOString()
        }
      }).catch((error) => {
        logger.error(`Süreli mute global logu gönderilemedi: ${moderationCase.id}`, error);
      });

      await sendModerationDm(guild, { key: `mute-expire:${moderationCase.id}`, targetId: moderationCase.targetId, actorId, action: "unmute", reason, phase: "after", caseId: moderationCase.id, caseNumber: moderationCase.caseNumber });

      completedCount += 1;
    } catch (error) {
      logger.error(`Süreli mute kaldırma başarısız: ${moderationCase.id}`, error);
    }
  }

  return completedCount;
}

async function getMuteSettings(guildId: string): Promise<MuteSettings> {
  const [settings] = await db.select().from(moderationSettings).where(eq(moderationSettings.guildId, guildId)).limit(1);

  if (settings) {
    return {
      guildId,
      managerRoleIds: settings.managerRoleIds ?? [],
      muteMode: "role",
      muteRoleId: settings.muteRoleId ?? null,
      muteBaseRoleId: settings.muteBaseRoleId ?? null
    };
  }

  const now = new Date();
  await db.insert(moderationSettings).values({
    guildId,
    managerRoleIds: [],
    muteMode: "role",
    muteRoleId: null,
    muteBaseRoleId: null,
    updatedAt: now
  });

  return {
    guildId,
    managerRoleIds: [],
    muteMode: "role",
    muteRoleId: null,
    muteBaseRoleId: null
  };
}

async function getFreshMuteSettings(guild: Guild): Promise<MuteSettings> {
  await guild.roles.fetch().catch(() => null);

  let settings = await getMuteSettings(guild.id);
  const muteRole = settings.muteRoleId ? guild.roles.cache.get(settings.muteRoleId) : null;
  const baseRole = settings.muteBaseRoleId ? guild.roles.cache.get(settings.muteBaseRoleId) : null;
  const shouldFixMode = settings.muteMode !== "role";
  const shouldClearMuteRole = Boolean(settings.muteRoleId && !muteRole);
  const shouldClearBaseRole = Boolean(settings.muteBaseRoleId && !baseRole);

  if (shouldFixMode || shouldClearMuteRole || shouldClearBaseRole) {
    await saveMuteSettings(guild.id, {
      muteMode: "role",
      muteRoleId: shouldClearMuteRole ? null : settings.muteRoleId,
      muteBaseRoleId: shouldClearBaseRole ? null : settings.muteBaseRoleId
    });
    settings = await getMuteSettings(guild.id);
  }

  return settings;
}

async function saveMuteSettings(guildId: string, patch: Partial<Pick<MuteSettings, "muteMode" | "muteRoleId" | "muteBaseRoleId">>): Promise<void> {
  const settings = await getMuteSettings(guildId);

  await db
    .update(moderationSettings)
    .set({
      muteMode: patch.muteMode ?? settings.muteMode,
      muteRoleId: patch.muteRoleId === undefined ? settings.muteRoleId : patch.muteRoleId,
      muteBaseRoleId: patch.muteBaseRoleId === undefined ? settings.muteBaseRoleId : patch.muteBaseRoleId,
      updatedAt: new Date()
    })
    .where(eq(moderationSettings.guildId, guildId));
}

async function buildMuteSettingsPanel(
  source: MuteSource | ButtonInteraction | StringSelectMenuInteraction,
  client: LexnayClient,
  lines: string[],
  selectMode: "role" | "auto" = "role",
  page = 0
): Promise<Record<string, unknown>[]> {
  const guild = source.guild;
  const user = "author" in source ? source.author : source.user;
  const settings = guild ? await getFreshMuteSettings(guild) : null;
  const guildIcon = guild?.iconURL({ size: 256 }) ?? client.user?.displayAvatarURL({ size: 256 }) ?? "";
  const muteRole = settings?.muteRoleId ? guild?.roles.cache.get(settings.muteRoleId) : null;
  const baseRole = settings?.muteBaseRoleId ? guild?.roles.cache.get(settings.muteBaseRoleId) : null;
  const rolePage = guild ? buildRolePage(guild, selectMode, page, settings?.muteRoleId ?? null) : null;

  return [
    container(
      section(
        thumbnail(guildIcon, "Sunucu görseli"),
        textDisplay(`## ${emojis.user} Mute Ayar Paneli`),
        textDisplay([
          `**Sunucu:** ${guild?.name ?? "Bilinmiyor"}`,
          "**Mod:** Rol Mute",
          `**Mute Rolü:** ${muteRole ? `${muteRole}` : "Ayarlı değil"}`,
          `**Referans Rol:** ${baseRole ? `${baseRole}` : "Ayarlı değil"}`,
          `**Rol Sayfası:** ${rolePage ? `${rolePage.page + 1}/${rolePage.totalPages}` : "1/1"}`,
          "",
          ...lines.map((line) => `● ${line}`)
        ].join("\n"))
      ),
      actionRow(
        button("Mute Rolünü Ayarla", `${customIdPrefix}:role-panel:${user.id}`, ButtonStyle.Secondary, emojiler.moderation.edit),
        button("Otomatik Ayarla", `${customIdPrefix}:auto-panel:${user.id}`, ButtonStyle.Success, emojiler.moderation.approve)
      ),
      ...buildRoleSelectRows(
        `${customIdPrefix}:${selectMode === "auto" ? "auto-role" : "set-role"}:${user.id}:${rolePage?.page ?? 0}`,
        selectMode === "auto" ? "Üye rolünü seç" : "Mute rolünü seç",
        rolePage?.roles ?? [],
        settings?.muteRoleId ?? null
      ),
      actionRow(
        button("Önceki", `${customIdPrefix}:${selectMode === "auto" ? "page-auto-prev" : "page-role-prev"}:${user.id}:${Math.max((rolePage?.page ?? 0) - 1, 0)}`, ButtonStyle.Secondary, emojiler.common.list, !rolePage || rolePage.page <= 0),
        button(`${rolePage ? `${rolePage.page + 1}/${rolePage.totalPages}` : "1/1"}`, `${customIdPrefix}:noop:${user.id}:${selectMode}-${rolePage?.page ?? 0}`, ButtonStyle.Secondary, emojiler.common.active, true),
        button("Sonraki", `${customIdPrefix}:${selectMode === "auto" ? "page-auto-next" : "page-role-next"}:${user.id}:${Math.min((rolePage?.page ?? 0) + 1, Math.max((rolePage?.totalPages ?? 1) - 1, 0))}`, ButtonStyle.Secondary, emojiler.common.list, !rolePage || rolePage.page >= rolePage.totalPages - 1)
      ),
      actionRow(
        button("Paneli Yenile", `${customIdPrefix}:refresh-${selectMode}:${user.id}:${rolePage?.page ?? 0}`, ButtonStyle.Secondary, emojiler.common.refresh),
        moderationDmEntryButton(user.id)
      )
    )
  ];
}

function buildMuteProcessingPanel(
  source: MuteSource | ButtonInteraction | StringSelectMenuInteraction,
  message: string
): Record<string, unknown>[] {
  const guild = source.guild;
  const user = "author" in source ? source.author : source.user;
  const guildIcon = guild?.iconURL({ size: 256 }) ?? user.displayAvatarURL({ size: 256 });

  return [
    container(
      section(
        thumbnail(guildIcon, "Sunucu görseli"),
        textDisplay(`## ${emojis.time} İşlem Hazırlanıyor`),
        textDisplay([
          `**Sunucu:** ${guild?.name ?? "Bilinmiyor"}`,
          "",
          `● ${message}`,
          "● İşlem tamamlanana kadar panel kilitlendi."
        ].join("\n"))
      )
    )
  ];
}

function actionRow(...components: Record<string, unknown>[]): Record<string, unknown> {
  return { type: 1, components };
}

function button(label: string, customId: string, style: ButtonStyle, emojiData: { id: string; name: string }, disabled = false): Record<string, unknown> {
  return {
    type: 2,
    label,
    style,
    custom_id: customId,
    emoji: { id: emojiData.id, name: emojiData.name },
    disabled
  };
}

function buildRoleSelectRows(baseCustomId: string, placeholder: string, roles: Role[], selectedRoleId: string | null): Record<string, unknown>[] {
  if (roles.length === 0) {
    return [stringRoleSelect(`${baseCustomId}:empty`, placeholder, [], selectedRoleId, 0, 0)];
  }

  const chunks: Role[][] = [];

  for (let index = 0; index < roles.length; index += roleSelectSize) {
    chunks.push(roles.slice(index, index + roleSelectSize));
  }

  return chunks.map((chunk, index) => stringRoleSelect(
    `${baseCustomId}:${index}`,
    chunks.length === 1 ? placeholder : `${placeholder} (${index + 1}/${chunks.length})`,
    chunk,
    selectedRoleId,
    index * roleSelectSize + 1,
    index * roleSelectSize + chunk.length
  ));
}

function stringRoleSelect(
  customId: string,
  placeholder: string,
  roles: Role[],
  selectedRoleId: string | null,
  firstIndex: number,
  lastIndex: number
): Record<string, unknown> {
  const options = roles.length
    ? roles.map((role) => ({
        label: role.name.slice(0, 100),
        value: role.id,
        description: `Sıra ${role.position} | ID: ${role.id}`.slice(0, 100),
        default: Boolean(selectedRoleId && role.id === selectedRoleId)
      }))
    : [{
        label: "Uygun rol bulunamadı",
        value: "none",
        description: "Rol sırası ve yönetilebilir rol şartlarını kontrol et.",
        default: true
      }];

  return {
    type: 1,
    components: [
      {
        type: 3,
        custom_id: customId,
        placeholder: roles.length && firstIndex > 0 ? `${placeholder} | ${firstIndex}-${lastIndex}` : placeholder,
        min_values: 1,
        max_values: 1,
        disabled: roles.length === 0,
        options
      }
    ]
  };
}

function buildRolePage(
  guild: Guild,
  mode: "role" | "auto",
  requestedPage: number,
  selectedRoleId: string | null
): { roles: Role[]; page: number; totalPages: number } {
  const botMember = guild.members.me;
  const roles = guild.roles.cache
    .filter((role) => {
      if (role.id === guild.roles.everyone.id || role.managed) {
        return false;
      }

      if (!botMember || botMember.roles.highest.comparePositionTo(role) <= 0) {
        return false;
      }

      return mode === "auto" ? role.id !== selectedRoleId : true;
    })
    .sort((left, right) => right.position - left.position)
    .map((role) => role);
  const totalPages = Math.max(Math.ceil(roles.length / rolePageSize), 1);
  const page = Math.min(Math.max(requestedPage, 0), totalPages - 1);
  const start = page * rolePageSize;

  return {
    roles: roles.slice(start, start + rolePageSize),
    page,
    totalPages
  };
}

async function muteSettingsPermissionError(guild: Guild, actorId: string): Promise<string | null> {
  const actor = await guild.members.fetch(actorId).catch(() => null);
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);

  if (!botMember?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return "Botun `Rolleri Yönet` yetkisi yok.";
  }

  if (!actor) {
    return "Yetkili bilgisi alınamadı.";
  }

  if (isOwner(actor.id) || actor.id === guild.ownerId || actor.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return null;
  }

  return "Mute ayarlarını değiştirmek için `Rolleri Yönet` yetkisine sahip olmalısın.";
}

async function mutePermissionError(
  guild: Guild,
  actorId: string,
  targetMember: GuildMember,
  settings: MuteSettings,
  action: "mute" | "unmute"
): Promise<string | null> {
  const actor = await guild.members.fetch(actorId).catch(() => null);
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  if (!botMember) {
    return "Bot üye bilgisi alınamadı.";
  }

  if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return "Botun `Rolleri Yönet` yetkisi yok.";
  }

  if (!actor) {
    return "Yetkili bilgisi alınamadı.";
  }

  if (targetMember.id === guild.ownerId) {
    return "Sunucu sahibine işlem yapılamaz.";
  }

  if (targetMember.id === actor.id) {
    return "Kendine işlem yapamazsın.";
  }

  if (targetMember.id === guild.client.user.id) {
    return "Bota işlem yapılamaz.";
  }

  if (isOwner(targetMember.id)) {
    return "Bot sahibine işlem yapılamaz.";
  }

  const managerRoleIds = await getModerationManagerRoleIds(guild.id);
  const hasManagerRole = managerRoleIds.some((roleId) => actor.roles.cache.has(roleId));
  const hasNativePermission = actor.permissions.has(PermissionFlagsBits.ManageRoles);

  if (!isOwner(actor.id) && actor.id !== guild.ownerId && !hasNativePermission && !hasManagerRole) {
    return action === "mute"
      ? "Mute işlemi için gerekli Discord yetkisine veya ayarlı moderatör rolüne sahip olmalısın."
      : "Unmute işlemi için gerekli Discord yetkisine veya ayarlı moderatör rolüne sahip olmalısın.";
  }

  if (botMember.roles.highest.comparePositionTo(targetMember.roles.highest) <= 0) {
    return "Botun rolü hedef kullanıcının rolünden yüksek olmalı.";
  }

  if (!isOwner(actor.id) && actor.id !== guild.ownerId && actor.roles.highest.comparePositionTo(targetMember.roles.highest) <= 0) {
    return "Hedef kullanıcının rolü senin rolünden yüksek veya eşit.";
  }

  if (settings.muteRoleId) {
    const roleError = await roleHierarchyError(guild, settings.muteRoleId);
    if (roleError) return roleError;
  }

  return null;
}

function muteStateError(targetMember: GuildMember, settings: MuteSettings): string | null {
  if (settings.muteRoleId && targetMember.roles.cache.has(settings.muteRoleId)) {
    return "Bu kullanıcı zaten mute rolüne sahip.";
  }

  return null;
}

async function roleHierarchyError(guild: Guild, roleId: string): Promise<string | null> {
  const role = await guild.roles.fetch(roleId).catch(() => null);
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);

  if (!role) {
    return "Mute rolü bulunamadı.";
  }

  if (role.managed) {
    return "Entegrasyon veya bot rolleri mute rolü olarak kullanılamaz.";
  }

  if (!botMember || botMember.roles.highest.comparePositionTo(role) <= 0) {
    return "Botun rolü mute rolünden yüksek olmalı.";
  }

  return null;
}

async function autoConfigureMuteRole(guild: Guild, baseRoleId: string, actorId: string): Promise<{ lines: string[] }> {
  const baseRole = await guild.roles.fetch(baseRoleId).catch(() => null);
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);

  if (!baseRole || baseRole.managed || baseRole.id === guild.roles.everyone.id) {
    return { lines: ["Geçerli bir üye rolü seçmelisin."] };
  }

  if (!botMember?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return { lines: ["Botun `Rolleri Yönet` yetkisi yok."] };
  }

  if (botMember.roles.highest.comparePositionTo(baseRole) <= 0) {
    return { lines: ["Botun rolü seçilen referans rolünden yüksek olmalı."] };
  }

  const auditReason = formatAuditReason("Mute rolü otomatik kurulumu", actorId);
  const muteRole = await guild.roles.create({
    name: "Muted",
    color: 0x2f3136,
    permissions: [],
    reason: auditReason
  });

  await muteRole.setPosition(baseRole.position + 1, { reason: auditReason }).catch(() => null);

  let updatedCount = 0;
  let failedCount = 0;
  const channels = await guild.channels.fetch().catch(() => guild.channels.cache);

  for (const [, channel] of channels) {
    if (!channel || !("permissionOverwrites" in channel)) {
      continue;
    }

    try {
      await channel.permissionOverwrites.edit(muteRole, {
        SendMessages: false,
        SendMessagesInThreads: false,
        CreatePublicThreads: false,
        CreatePrivateThreads: false,
        AddReactions: false,
        Speak: false
      }, { reason: auditReason });
      updatedCount += 1;
    } catch {
      failedCount += 1;
    }
  }

  await saveMuteSettings(guild.id, {
    muteMode: "role",
    muteRoleId: muteRole.id,
    muteBaseRoleId: baseRole.id
  });

  return {
    lines: [
      `Mute rolü ${muteRole} olarak oluşturuldu.`,
      `Referans rol ${baseRole} olarak kaydedildi.`,
      `${updatedCount} kanal izni ayarlandı.`,
      ...(failedCount > 0 ? [`${failedCount} kanal izni bot yetkisi nedeniyle atlandı.`] : [])
    ]
  };
}

async function createMuteCase(
  guildId: string,
  actorId: string,
  targetId: string,
  type: "mute" | "unmute",
  input: MuteInput,
  settings: MuteSettings,
  expiresAt: Date | null
): Promise<CaseResult> {
  try {
    const now = new Date();
    const status = type === "unmute" ? "revoked" : "active";
    const metadata = {
      muteMode: settings.muteMode,
      muteRoleId: settings.muteRoleId,
      ...(expiresAt ? { expiresAt: expiresAt.toISOString() } : {})
    };

    const created = createModerationCaseAtomic({
      guildId,
      type,
      targetId,
      moderatorId: actorId,
      reason: input.reason,
      durationMs: input.durationMs ?? null,
      status,
      createdAt: now,
      expiresAt,
      revokedAt: type === "unmute" ? now : null,
      revokedBy: type === "unmute" ? actorId : null,
      metadata,
      buildLogs: ({ caseNumber, globalCaseNumber }) => [{
        action: type,
        actorId,
        data: {
          caseNumber,
          globalCaseNumber,
          targetId,
          reason: input.reason,
          muteMode: settings.muteMode
        },
        createdAt: now
      }]
    });

    return {
      caseId: created.caseId,
      caseNumber: created.caseNumber,
      globalCaseNumber: created.globalCaseNumber,
      createdAt: created.createdAt,
      caseSaved: true
    };
  } catch (error) {
    logger.error(`Mute sicil kaydı yazılamadı: ${type}:${targetId}`, error);
    return { caseId: null, caseNumber: null, globalCaseNumber: null, createdAt: null, caseSaved: false };
  }
}

async function revokeActiveMuteCases(guildId: string, targetId: string, actorId: string): Promise<void> {
  await db
    .update(moderationCases)
    .set({
      status: "revoked",
      revokedAt: new Date(),
      revokedBy: actorId
    })
    .where(and(
      eq(moderationCases.guildId, guildId),
      eq(moderationCases.targetId, targetId),
      eq(moderationCases.type, "mute"),
      eq(moderationCases.status, "active")
    ));
}

async function maybeSendOwnerLog(
  client: LexnayClient,
  guildId: string,
  actorId: string,
  targetId: string,
  action: "mute" | "unmute",
  input: MuteInput,
  caseResult: CaseResult,
  expiresAt: Date | null,
  settings: MuteSettings
): Promise<void> {
  if (!caseResult.caseSaved || !caseResult.caseId || !caseResult.caseNumber || !caseResult.globalCaseNumber) {
    return;
  }

  await sendOwnerModerationLog(client, {
    caseId: caseResult.caseId,
    caseNumber: caseResult.caseNumber,
    globalCaseNumber: caseResult.globalCaseNumber,
    guildId,
    actorId,
    targetId,
    action,
    reason: input.reason,
    durationMs: input.durationMs ?? null,
    status: action === "unmute" ? "revoked" : "active",
    createdAt: caseResult.createdAt ?? new Date(),
    metadata: {
      muteMode: settings.muteMode,
      muteRoleId: settings.muteRoleId,
      ...(expiresAt ? { expiresAt: expiresAt.toISOString() } : {})
    }
  }).catch((error) => {
    logger.error(`Owner mute logu gönderilemedi: ${action}:${targetId}`, error);
  });
}

async function replyDeferredInfo(
  source: MuteSource,
  title: string,
  lines: string[],
  color: number,
  footerName?: string
): Promise<void> {
  const embed = buildInfoEmbed(source, title, lines, color, footerName);

  if ("editReply" in source && (source.deferred || source.replied)) {
    await source.editReply({ embeds: [embed], components: [moderationDmEntryRow(source.user.id)] });
    return;
  }

  await replyInfo(source, title, lines, color, footerName);
}

async function replyInfo(
  source: MuteSource | ButtonInteraction | StringSelectMenuInteraction,
  title: string,
  lines: string[],
  color: number,
  footerName?: string
): Promise<void> {
  const embed = buildInfoEmbed(source, title, lines, color, footerName);

  if (!("author" in source)) {
    await source.reply({ embeds: [embed], components: [moderationDmEntryRow(source.user.id)], ephemeral: true });
    return;
  }

  await source.reply({ embeds: [embed], components: [moderationDmEntryRow(source.author.id)] });
}

async function replySource(source: MuteSource, payload: { components: never; flags: number }): Promise<void> {
  if (!("author" in source)) {
    await source.reply({ components: payload.components, flags: payload.flags as never });
    return;
  }

  await source.reply({ components: payload.components, flags: payload.flags as never });
}

function buildInfoEmbed(
  source: MuteSource | ButtonInteraction | StringSelectMenuInteraction,
  title: string,
  lines: string[],
  color: number,
  footerName?: string
): EmbedBuilder {
  const actor = "author" in source ? source.author : source.user;

  return new EmbedBuilder()
    .setColor(color)
    .setTitle(`${color === 0xed4245 ? emojis.reject : emojis.approve} ${title}`)
    .setDescription(lines.map((line) => line.startsWith("●") ? line : `● ${line}`).join("\n"))
    .setFooter({
      text: `${footerName ?? actor.username} • ${formatDateTime(new Date())}`,
      iconURL: actor.displayAvatarURL({ size: 128 })
    });
}

function buildMuteUsageEmbed(source: MuteSource, settings: MuteSettings): EmbedBuilder {
  const actor = "author" in source ? source.author : source.user;
  const muteRoleText = settings.muteRoleId ? `<@&${settings.muteRoleId}>` : "Ayarlı değil";

  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`${emojiMention(emojiler.common.list)} Mute Kullanımı`)
    .setDescription([
      `**Durum**`,
      `● Sistem: **Rol Mute**`,
      `● Mute Rolü: ${muteRoleText}`,
      `● Süre boş bırakılırsa işlem **süresiz** uygulanır.`,
      "",
      `**Komutlar**`,
      `● Süreli mute: \`${prefixUsage("mute")} @kullanıcı 10dk sebep\``,
      `● ID ile mute: \`${prefixUsage("mute")} kullanıcı-id 1 saat sebep\``,
      `● Süresiz mute: \`${prefixUsage("mute")} @kullanıcı sebep\``,
      `● Mute kaldırma: \`${prefixUsage("unmute")} @kullanıcı sebep\``,
      "",
      `**Ayar**`,
      `● Paneli tekrar açmak için \`${prefixUsage("mute-ayar")}\` kullan.`,
      `● Timeout işlemleri ayrı komuttadır: \`${prefixUsage("timeout")} <kullanıcı-id> <süre> [sebep]\`.`
    ].join("\n"))
    .setFooter({
      text: `${actor.username} • ${formatDateTime(new Date())}`,
      iconURL: actor.displayAvatarURL({ size: 128 })
    });
}

async function replyEmbed(source: MuteSource, embed: EmbedBuilder): Promise<void> {
  if ("user" in source) {
    await source.reply({ embeds: [embed], components: [moderationDmEntryRow(source.user.id)], ephemeral: true });
    return;
  }

  await source.reply({ embeds: [embed], components: [moderationDmEntryRow(source.author.id)] });
}

function formatDuration(milliseconds: number): string {
  const totalSeconds = Math.max(Math.floor(milliseconds / 1_000), 1);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;

  return [
    days ? `${days} Gün` : "",
    hours ? `${hours} Saat` : "",
    minutes ? `${minutes} Dakika` : "",
    seconds ? `${seconds} Saniye` : ""
  ].filter(Boolean).join(" ");
}

function formatDateTime(date: Date): string {
  return new Intl.DateTimeFormat("tr-TR", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul"
  }).format(date);
}

function formatAuditReason(reason: string, actorId: string): string {
  const suffix = ` | Yetkili: <@${actorId}>`;
  const maxReasonLength = Math.max(1, 512 - suffix.length);
  return `${reason.slice(0, maxReasonLength)}${suffix}`;
}

function formatDiscordRoleError(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = String((error as { code?: unknown }).code);

    if (code === "50013") {
      return "Botun rol verme/kaldırma yetkisi veya rol sırası yetersiz. Bot rolünü mute rolünün ve hedef kullanıcının üstüne taşı.";
    }

    if (code === "10011") {
      return "Mute rolü Discord üzerinde bulunamadı. `mute-ayar` panelinden rolü tekrar seç.";
    }

    if (code === "10007") {
      return "Hedef kullanıcı sunucuda bulunamadı.";
    }
  }

  return "Discord rol işlemi başarısız oldu. Bot yetkisini, rol sırasını ve mute rolünün silinmediğini kontrol et.";
}
