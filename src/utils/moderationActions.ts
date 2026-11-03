import { randomUUID } from "node:crypto";
import { and, eq, notInArray, sql } from "drizzle-orm";
import {
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildBan,
  type GuildMember,
  type Message,
  type User
} from "discord.js";
import { db } from "../database/index.js";
import { moderationCaseLogs, moderationCases, moderationSettings } from "../database/schema/index.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { isOwner } from "./ownerOnly.js";
import { logger } from "./logger.js";
import { emojiler, emojiMention } from "../emojiler.js";
import { sendOwnerModerationLog } from "./ownerPanel.js";

const customIdPrefix = "lexnay-mod";
const pendingActions = new Map<string, PendingModerationAction>();
const pendingLifetimeMs = 10 * 60 * 1000;
const maxTimeoutDurationMs = 28 * 24 * 60 * 60 * 1000;
const maxTempbanDurationMs = 365 * 24 * 60 * 60 * 1000;
const maxNicknameLength = 32;

const emojis = emojiler.moderation;

type ModerationActionType = "ban" | "tempban" | "unban" | "timeout" | "untimeout" | "kick" | "nick" | "warn" | "unwarn";

type PendingModerationAction = {
  id: string;
  type: ModerationActionType;
  guildId: string;
  moderatorId: string;
  targetId: string;
  reason: string;
  createdAt: number;
  targetTag: string;
  moderatorName: string;
  moderatorAvatarUrl?: string;
  targetAvatarUrl?: string;
  banReason?: string;
  durationMs?: number;
  expiresAt?: Date;
  deleteMessageSeconds?: number;
  nickname?: string;
  previousNickname?: string | null;
  warnCount?: number;
  caseNumber?: number;
  targetCaseId?: string;
  originalReason?: string;
};

type ModerationCommandSource = ChatInputCommandInteraction | Message;

type ParsedModerationInput = {
  targetId: string;
  reason: string;
  durationMs?: number;
  deleteMessageSeconds?: number;
  nickname?: string;
};

export function isModerationComponent(customId: string): boolean {
  return customId.startsWith(`${customIdPrefix}:`);
}

export async function startBanConfirmation(
  source: ModerationCommandSource,
  client: LexnayClient,
  input: ParsedModerationInput
): Promise<void> {
  await startModerationConfirmation("ban", source, client, input);
}

export async function startTempbanConfirmation(
  source: ModerationCommandSource,
  client: LexnayClient,
  input: ParsedModerationInput
): Promise<void> {
  await startModerationConfirmation("tempban", source, client, input);
}

export async function startUnbanConfirmation(
  source: ModerationCommandSource,
  client: LexnayClient,
  input: ParsedModerationInput
): Promise<void> {
  await startModerationConfirmation("unban", source, client, input);
}

export async function startTimeoutConfirmation(
  source: ModerationCommandSource,
  client: LexnayClient,
  input: ParsedModerationInput
): Promise<void> {
  await startModerationConfirmation("timeout", source, client, input);
}

export async function startUntimeoutConfirmation(
  source: ModerationCommandSource,
  client: LexnayClient,
  input: ParsedModerationInput
): Promise<void> {
  await startModerationConfirmation("untimeout", source, client, input);
}

export async function startKickConfirmation(
  source: ModerationCommandSource,
  client: LexnayClient,
  input: ParsedModerationInput
): Promise<void> {
  await startModerationConfirmation("kick", source, client, input);
}

export async function startNickConfirmation(
  source: ModerationCommandSource,
  client: LexnayClient,
  input: ParsedModerationInput
): Promise<void> {
  await startModerationConfirmation("nick", source, client, input);
}

export async function startWarnConfirmation(
  source: ModerationCommandSource,
  client: LexnayClient,
  input: ParsedModerationInput
): Promise<void> {
  await startModerationConfirmation("warn", source, client, input);
}

export type UnwarnInput = {
  caseNumber?: number | undefined;
  targetId?: string | undefined;
  reason: string;
};

export async function startUnwarnConfirmation(
  source: ModerationCommandSource,
  client: LexnayClient,
  input: UnwarnInput
): Promise<void> {
  const guild = source.guild;
  const guildId = source.guildId;
  const moderatorId = "author" in source ? source.author.id : source.user.id;
  const moderatorAvatarUrl = sourceUserAvatarUrl(source);
  const moderatorName = sourceUserName(source);

  if (!guild || !guildId) {
    await replySource(source, {
      embeds: [buildInfoEmbed("İşlem Başarısız", ["Bu komut sadece sunucularda kullanılabilir."], 0xed4245, moderatorAvatarUrl, moderatorName)],
      ephemeral: true
    });
    return;
  }

  let targetCase: typeof moderationCases.$inferSelect | null = null;
  let targetId = input.targetId;

  if (input.caseNumber !== undefined) {
    const [existingCase] = await db
      .select()
      .from(moderationCases)
      .where(and(
        eq(moderationCases.guildId, guild.id),
        eq(moderationCases.caseNumber, input.caseNumber)
      ))
      .limit(1);

    if (!existingCase) {
      await replyModerationUsage(source, "Ceza Bulunamadı", [
        `Bu sunucuda **#${input.caseNumber}** numaralı bir ceza kaydı bulunamadı.`,
        "Geçerli bir Ceza ID girdiğinden emin ol."
      ]);
      return;
    }

    if (existingCase.type !== "warn") {
      await replyModerationUsage(source, "Hatalı Ceza Türü", [
        `**#${input.caseNumber}** numaralı ceza bir uyarı değil.`,
        `Ceza türü: **${actionLabel(existingCase.type as ModerationActionType)}**`
      ]);
      return;
    }

    if (existingCase.status !== "active") {
      const statusText = existingCase.status === "revoked" ? "Zaten kaldırılmış" : existingCase.status;
      await replyModerationUsage(source, "Uyarı Aktif Değil", [
        `**#${input.caseNumber}** numaralı uyarı şu anda aktif değil.`,
        `Durum: **${statusText}**`
      ]);
      return;
    }

    if (targetId && targetId !== existingCase.targetId) {
      await replyModerationUsage(source, "Kullanıcı Uyuşmazlığı", [
        `**#${input.caseNumber}** numaralı uyarı belirtilen kullanıcıya ait değil.`,
        `Uyarının ait olduğu kişi: <@${existingCase.targetId}>`
      ]);
      return;
    }

    targetCase = existingCase;
    targetId = existingCase.targetId;
  } else if (targetId) {
    const activeWarns = await db
      .select()
      .from(moderationCases)
      .where(and(
        eq(moderationCases.guildId, guild.id),
        eq(moderationCases.targetId, targetId),
        eq(moderationCases.type, "warn"),
        eq(moderationCases.status, "active")
      ))
      .orderBy(sql`${moderationCases.caseNumber} desc`);

    if (activeWarns.length === 0) {
      await replyModerationUsage(source, "Aktif Uyarı Bulunamadı", [
        `<@${targetId}> kullanıcısının bu sunucuda aktif bir uyarısı bulunmuyor.`
      ]);
      return;
    }

    targetCase = activeWarns[0] ?? null;
  } else {
    await replyModerationUsage(source, "Hatalı Kullanım", [
      "Bir Ceza ID numarası veya uyarısı kaldırılacak bir kullanıcı belirtmelisin.",
      "Kullanım: `/unwarn ceza_id:<id> [sebep]` veya `/unwarn kullanıcı:@kişi [sebep]`"
    ]);
    return;
  }

  if (!targetCase || !targetId) {
    return;
  }

  const permissionError = await moderationPermissionError(guild, moderatorId, targetId, "unwarn");

  if (permissionError) {
    await replySource(source, {
      embeds: [buildInfoEmbed("Yetki Hatası", [permissionError], 0xed4245, moderatorAvatarUrl, moderatorName)],
      ephemeral: true
    });
    return;
  }

  const [activeWarnsCount] = await db
    .select({ count: sql<number>`count(*)` })
    .from(moderationCases)
    .where(and(
      eq(moderationCases.guildId, guild.id),
      eq(moderationCases.targetId, targetId),
      eq(moderationCases.type, "warn"),
      eq(moderationCases.status, "active")
    ));
  const warnCount = Number(activeWarnsCount?.count ?? 0);

  const targetUser = await client.users.fetch(targetId).catch(() => null);
  const targetMember = await guild.members.fetch(targetId).catch(() => null);

  const avatarUrl = targetUser?.displayAvatarURL({ size: 256 });
  const pending: PendingModerationAction = {
    id: randomUUID().replaceAll("-", "").slice(0, 16),
    type: "unwarn",
    guildId: guild.id,
    moderatorId,
    moderatorName,
    targetId,
    reason: input.reason,
    createdAt: Date.now(),
    targetTag: targetUser?.tag ?? targetUser?.username ?? targetId,
    moderatorAvatarUrl,
    ...(avatarUrl ? { targetAvatarUrl: avatarUrl } : {}),
    warnCount,
    caseNumber: targetCase.caseNumber,
    targetCaseId: targetCase.id,
    originalReason: targetCase.reason
  };

  pendingActions.set(pending.id, pending);
  setTimeout(() => pendingActions.delete(pending.id), pendingLifetimeMs).unref();

  await replySource(source, {
    embeds: [buildConfirmationEmbed(pending, targetUser, targetMember)],
    components: [buttonRow(
      button("Evet", `${customIdPrefix}:confirm:${pending.id}:yes`, ButtonStyle.Success, emojis.approve),
      button("Hayır", `${customIdPrefix}:confirm:${pending.id}:no`, ButtonStyle.Danger, emojis.reject)
    )],
    ephemeral: false
  });
}

export async function getModerationManagerRoleIds(guildId: string): Promise<string[]> {
  const [settings] = await db
    .select()
    .from(moderationSettings)
    .where(eq(moderationSettings.guildId, guildId))
    .limit(1);

  return settings?.managerRoleIds ?? [];
}

export async function saveModerationManagerRoleIds(guildId: string, roleIds: string[]): Promise<void> {
  const uniqueRoleIds = [...new Set(roleIds)].slice(0, 25);
  const now = new Date();
  const [existing] = await db
    .select({ guildId: moderationSettings.guildId })
    .from(moderationSettings)
    .where(eq(moderationSettings.guildId, guildId))
    .limit(1);

  if (existing) {
    await db
      .update(moderationSettings)
      .set({ managerRoleIds: uniqueRoleIds, updatedAt: now })
      .where(eq(moderationSettings.guildId, guildId));
    return;
  }

  await db.insert(moderationSettings).values({
    guildId,
    managerRoleIds: uniqueRoleIds,
    updatedAt: now
  });
}

export async function handleModerationComponent(interaction: ButtonInteraction, client: LexnayClient): Promise<void> {
  const [, action, actionId, decision] = interaction.customId.split(":");

  if (action !== "confirm" || !actionId || (decision !== "yes" && decision !== "no")) {
    await interaction.deferUpdate().catch(() => null);
    return;
  }

  const pending = pendingActions.get(actionId);

  if (!pending || Date.now() - pending.createdAt > pendingLifetimeMs) {
    pendingActions.delete(actionId);
    await interaction.reply({
      embeds: [buildInfoEmbed("İşlem Süresi Doldu", ["Bu onay süresi dolmuş. Komutu tekrar kullanmalısın."], 0xed4245, interaction.user.displayAvatarURL({ size: 128 }), interaction.user.username)],
      ephemeral: true
    });
    return;
  }

  if (interaction.user.id !== pending.moderatorId && !isOwner(interaction.user.id)) {
    await interaction.reply({
      embeds: [buildInfoEmbed("Yetki Hatası", ["Bu onay paneli sana ait değil."], 0xed4245, interaction.user.displayAvatarURL({ size: 128 }), interaction.user.username)],
      ephemeral: true
    });
    return;
  }

  if (decision === "no") {
    pendingActions.delete(actionId);
    await interaction.update({
      embeds: [buildCancelledEmbed(pending)],
      components: []
    });
    return;
  }

  if (!interaction.guild || interaction.guild.id !== pending.guildId) {
    await interaction.reply({
      embeds: [buildInfoEmbed("İşlem Başarısız", ["Bu işlem sadece ilgili sunucuda tamamlanabilir."], 0xed4245, interaction.user.displayAvatarURL({ size: 128 }), interaction.user.username)],
      ephemeral: true
    });
    return;
  }

  const permissionError = await moderationPermissionError(interaction.guild, interaction.user.id, pending.targetId, pending.type);

  if (permissionError) {
    await interaction.reply({
      embeds: [buildInfoEmbed("Yetki Hatası", [permissionError], 0xed4245, interaction.user.displayAvatarURL({ size: 128 }), interaction.user.username)],
      ephemeral: true
    });
    return;
  }

  const banStateError = await moderationBanStateError(interaction.guild, pending.targetId, pending.type);

  if (banStateError) {
    await interaction.reply({
      embeds: [buildInfoEmbed("İşlem Başarısız", [banStateError], 0xed4245, interaction.user.displayAvatarURL({ size: 128 }), interaction.user.username)],
      ephemeral: true
    });
    return;
  }

  const timeoutStateError = await moderationTimeoutStateError(interaction.guild, pending.targetId, pending.type);

  if (timeoutStateError) {
    await interaction.reply({
      embeds: [buildInfoEmbed("İşlem Başarısız", [timeoutStateError], 0xed4245, interaction.user.displayAvatarURL({ size: 128 }), interaction.user.username)],
      ephemeral: true
    });
    return;
  }

  if (pending.type === "unwarn" && pending.targetCaseId) {
    const [currentCase] = await db
      .select({ status: moderationCases.status })
      .from(moderationCases)
      .where(eq(moderationCases.id, pending.targetCaseId))
      .limit(1);

    if (!currentCase || currentCase.status !== "active") {
      await interaction.reply({
        embeds: [buildInfoEmbed("İşlem Başarısız", ["Bu uyarı zaten kaldırılmış veya artık aktif değil."], 0xed4245, interaction.user.displayAvatarURL({ size: 128 }), interaction.user.username)],
        ephemeral: true
      });
      return;
    }
  }

  await interaction.deferUpdate();

  try {
    const result = await executeModerationAction(interaction.guild, client, interaction.user.id, pending);
    pendingActions.delete(actionId);
    await interaction.editReply({
      embeds: [buildCompletedEmbed(pending, result)],
      components: []
    });
  } catch (error) {
    await interaction.followUp({
      embeds: [buildInfoEmbed("İşlem Başarısız", [`İşlem tamamlanamadı: ${formatDiscordError(error)}`], 0xed4245, interaction.user.displayAvatarURL({ size: 128 }), interaction.user.username)],
      ephemeral: true
    });
  }
}

export function parseIdAndReason(args: string[]): ParsedModerationInput | null {
  const targetId = cleanUserId(args[0] ?? "");

  if (!targetId) {
    return null;
  }

  return {
    targetId,
    reason: normalizeReason(args.slice(1).join(" "))
  };
}

export function parseUnwarnInput(args: string[]): UnwarnInput | null {
  const firstArg = args[0]?.trim();
  if (!firstArg) {
    return null;
  }

  const targetId = cleanUserId(firstArg);
  const caseNumberMatch = firstArg.match(/^#?(\d{1,8})$/);

  if (caseNumberMatch && Number(caseNumberMatch[1]) < 100_000_000 && !targetId) {
    return {
      caseNumber: Number(caseNumberMatch[1]),
      reason: normalizeReason(args.slice(1).join(" "))
    };
  }

  if (targetId) {
    const secondArg = args[1]?.trim();
    const secondCaseMatch = secondArg?.match(/^#?(\d{1,8})$/);
    if (secondCaseMatch && Number(secondCaseMatch[1]) < 100_000_000) {
      return {
        targetId,
        caseNumber: Number(secondCaseMatch[1]),
        reason: normalizeReason(args.slice(2).join(" "))
      };
    }

    return {
      targetId,
      reason: normalizeReason(args.slice(1).join(" "))
    };
  }

  return null;
}

export function parseTimeoutInput(args: string[]): ParsedModerationInput | null {
  const targetId = cleanUserId(args[0] ?? "");

  if (!targetId) {
    return null;
  }

  const tokens = args.slice(1);
  let selectedDuration: { durationMs: number; usedTokenCount: number } | null = null;

  for (let index = 1; index <= tokens.length; index += 1) {
    const durationMs = parseModerationDuration(tokens.slice(0, index).join(" "));

    if (durationMs) {
      selectedDuration = {
        durationMs,
        usedTokenCount: index
      };
    }
  }

  if (!selectedDuration) {
    return null;
  }

  return {
    targetId,
    durationMs: selectedDuration.durationMs,
    reason: normalizeReason(tokens.slice(selectedDuration.usedTokenCount).join(" "))
  };
}

export function parseTempbanInput(args: string[]): ParsedModerationInput | null {
  const targetId = cleanUserId(args[0] ?? "");

  if (!targetId) {
    return null;
  }

  const tokens = args.slice(1);
  let selectedDuration: { durationMs: number; usedTokenCount: number } | null = null;

  for (let index = 1; index <= tokens.length; index += 1) {
    const durationMs = parseModerationDuration(tokens.slice(0, index).join(" "), maxTempbanDurationMs);

    if (durationMs) {
      selectedDuration = {
        durationMs,
        usedTokenCount: index
      };
    }
  }

  if (!selectedDuration) {
    return null;
  }

  return {
    targetId,
    durationMs: selectedDuration.durationMs,
    reason: normalizeReason(tokens.slice(selectedDuration.usedTokenCount).join(" "))
  };
}

export function parseNickInput(args: string[]): ParsedModerationInput | null {
  const targetId = cleanUserId(args[0] ?? "");

  if (!targetId || args.length < 2) {
    return null;
  }

  const nickname = normalizeNickname(args.slice(1).join(" "));

  if (!nickname) {
    return null;
  }

  return {
    targetId,
    nickname,
    reason: normalizeReason(null)
  };
}

export function parseModerationDuration(input: string, maxDurationMs = maxTimeoutDurationMs): number | null {
  const normalizedInput = input
    .toLocaleLowerCase("tr-TR")
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalizedInput) {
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
  const tokenPattern = /(\d+)\s*([a-zçğıöşü]+)/giu;
  const matches = [...normalizedInput.matchAll(tokenPattern)];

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

  if (consumed.replace(/\s+/g, "") !== normalizedInput.replace(/\s+/g, "")) {
    return null;
  }

  if (totalMs < 1_000 || totalMs > maxDurationMs) {
    return null;
  }

  return totalMs;
}

export function cleanUserId(value: string): string | null {
  const cleaned = value.replace(/[<@!>]/g, "").trim();
  return /^\d{17,20}$/.test(cleaned) ? cleaned : null;
}

export function normalizeReason(reason: string | null | undefined): string {
  const cleaned = reason?.trim();
  return cleaned ? cleaned.slice(0, 512) : "Sebep belirtilmedi";
}

export function normalizeNickname(nickname: string | null | undefined): string | null {
  const cleaned = nickname?.replace(/\s+/g, " ").trim();

  if (!cleaned || cleaned.length > maxNicknameLength) {
    return null;
  }

  return cleaned;
}

export async function replyModerationUsage(
  source: ModerationCommandSource,
  title: string,
  lines: string[]
): Promise<void> {
  await replySource(source, {
    embeds: [buildInfoEmbed(title, lines, 0x5865f2, sourceUserAvatarUrl(source), sourceUserName(source))],
    ephemeral: true
  });
}

async function startModerationConfirmation(
  type: ModerationActionType,
  source: ModerationCommandSource,
  client: LexnayClient,
  input: ParsedModerationInput
): Promise<void> {
  const guild = source.guild;
  const guildId = source.guildId;
  const moderatorId = "author" in source ? source.author.id : source.user.id;
  const moderatorAvatarUrl = sourceUserAvatarUrl(source);
  const moderatorName = sourceUserName(source);

  if (!guild || !guildId) {
    await replySource(source, {
      embeds: [buildInfoEmbed("İşlem Başarısız", ["Bu komut sadece sunucularda kullanılabilir."], 0xed4245, moderatorAvatarUrl, moderatorName)],
      ephemeral: true
    });
    return;
  }

  const permissionError = await moderationPermissionError(guild, moderatorId, input.targetId, type);

  if (permissionError) {
    await replySource(source, {
      embeds: [buildInfoEmbed("Yetki Hatası", [permissionError], 0xed4245, moderatorAvatarUrl, moderatorName)],
      ephemeral: true
    });
    return;
  }

  const banStateError = await moderationBanStateError(guild, input.targetId, type);

  if (banStateError) {
    await replySource(source, {
      embeds: [buildInfoEmbed("İşlem Başarısız", [banStateError], 0xed4245, moderatorAvatarUrl, moderatorName)],
      ephemeral: true
    });
    return;
  }

  const timeoutStateError = await moderationTimeoutStateError(guild, input.targetId, type);

  if (timeoutStateError) {
    await replySource(source, {
      embeds: [buildInfoEmbed("İşlem Başarısız", [timeoutStateError], 0xed4245, moderatorAvatarUrl, moderatorName)],
      ephemeral: true
    });
    return;
  }

  const nickStateError = await moderationNickStateError(guild, input.targetId, type, input.nickname);

  if (nickStateError) {
    await replySource(source, {
      embeds: [buildInfoEmbed("İşlem Başarısız", [nickStateError], 0xed4245, moderatorAvatarUrl, moderatorName)],
      ephemeral: true
    });
    return;
  }

  let warnCount: number | undefined;
  if (type === "warn") {
    const [activeWarns] = await db
      .select({ count: sql<number>`count(*)` })
      .from(moderationCases)
      .where(and(
        eq(moderationCases.guildId, guild.id),
        eq(moderationCases.targetId, input.targetId),
        eq(moderationCases.type, "warn"),
        eq(moderationCases.status, "active")
      ));
    warnCount = Number(activeWarns?.count ?? 0);
  }

  const existingBan = await fetchGuildBan(guild, input.targetId);
  const targetUser = existingBan?.user ?? await client.users.fetch(input.targetId).catch(() => null);
  const targetMember = await guild.members.fetch(input.targetId).catch(() => null);
  const pending = createPendingAction(type, guild.id, moderatorId, moderatorName, moderatorAvatarUrl, input, targetUser, existingBan, targetMember, warnCount);
  pendingActions.set(pending.id, pending);
  setTimeout(() => pendingActions.delete(pending.id), pendingLifetimeMs).unref();

  await replySource(source, {
    embeds: [buildConfirmationEmbed(pending, targetUser, targetMember)],
    components: [buttonRow(
      button("Evet", `${customIdPrefix}:confirm:${pending.id}:yes`, ButtonStyle.Success, emojis.approve),
      button("Hayır", `${customIdPrefix}:confirm:${pending.id}:no`, ButtonStyle.Danger, emojis.reject)
    )],
    ephemeral: false
  });
}

function createPendingAction(
  type: ModerationActionType,
  guildId: string,
  moderatorId: string,
  moderatorName: string,
  moderatorAvatarUrl: string,
  input: ParsedModerationInput,
  targetUser: User | null,
  existingBan: GuildBan | null,
  targetMember: GuildMember | null,
  warnCount?: number
): PendingModerationAction {
  const avatarUrl = targetUser?.displayAvatarURL({ size: 256 });
  return {
    id: randomUUID().replaceAll("-", "").slice(0, 16),
    type,
    guildId,
    moderatorId,
    moderatorName,
    targetId: input.targetId,
    reason: input.reason,
    createdAt: Date.now(),
    targetTag: targetUser?.tag ?? targetUser?.username ?? input.targetId,
    moderatorAvatarUrl,
    ...(warnCount !== undefined ? { warnCount } : {}),
    ...(existingBan?.reason ? { banReason: existingBan.reason } : {}),
    ...(input.durationMs ? { durationMs: input.durationMs } : {}),
    ...(input.deleteMessageSeconds !== undefined ? { deleteMessageSeconds: input.deleteMessageSeconds } : {}),
    ...(input.nickname ? { nickname: input.nickname, previousNickname: targetMember?.nickname ?? null } : {}),
    ...(avatarUrl ? { targetAvatarUrl: avatarUrl } : {})
  };
}

export async function moderationPermissionError(
  guild: Guild,
  moderatorId: string,
  targetId: string,
  type: ModerationActionType
): Promise<string | null> {
  const moderator = await guild.members.fetch(moderatorId).catch(() => null);

  if (!moderator) {
    return "Yetkili bilgisi alınamadı.";
  }

  const requiredPermission = requiredModerationPermission(type);
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);

  if (!botMember?.permissions.has(requiredPermission)) {
    return botMissingPermissionMessage(type);
  }

  if (type === "nick" && targetId === guild.client.user.id) {
    return "Botun takma adı bu komutla değiştirilemez.";
  }

  if (targetId === guild.ownerId) {
    return "Sunucu sahibine işlem yapılamaz.";
  }

  if (isOwner(targetId)) {
    return "Bot sahibine işlem yapılamaz.";
  }

  if (targetId === moderator.id && type !== "nick") {
    return "Kendine işlem yapamazsın.";
  }

  if (targetId === guild.client.user.id) {
    return "Bota işlem yapılamaz.";
  }

  if (isOwner(moderator.id)) {
    return null;
  }

  const managerRoleIds = await getModerationManagerRoleIds(guild.id);
  const hasManagerRole = managerRoleIds.some((roleId) => moderator.roles.cache.has(roleId));
  const hasNativePermission = moderator.permissions.has(requiredPermission);
  const isSelfNick = type === "nick" && targetId === moderator.id;
  const canChangeOwnNickname = moderator.permissions.has(PermissionFlagsBits.ChangeNickname);

  if (isSelfNick && !hasNativePermission && !canChangeOwnNickname && !hasManagerRole) {
    return "Kendi takma adını değiştirmek için `Takma Ad Değiştir` yetkisine sahip olmalısın.";
  }

  if (!isSelfNick && !hasNativePermission && !hasManagerRole) {
    return moderatorMissingPermissionMessage(type);
  }

  if (type === "unban") {
    return null;
  }

  const targetMember = await guild.members.fetch(targetId).catch(() => null);

  if (!targetMember) {
    return null;
  }

  if ((type === "timeout" || type === "untimeout") && targetMember.permissions.has(PermissionFlagsBits.Administrator)) {
    return "Yönetici yetkisine sahip kullanıcıya timeout atılamaz.";
  }

  if (botMember.roles.highest.comparePositionTo(targetMember.roles.highest) <= 0) {
    return "Botun rolü hedef kullanıcının rolünden yüksek olmalı.";
  }

  if (isSelfNick) {
    return null;
  }

  if (moderator.id !== guild.ownerId && moderator.roles.highest.comparePositionTo(targetMember.roles.highest) <= 0) {
    return "Hedef kullanıcının rolü senin rolünden yüksek veya eşit.";
  }

  return null;
}

async function moderationBanStateError(
  guild: Guild,
  targetId: string,
  type: ModerationActionType
): Promise<string | null> {
  if (type !== "ban" && type !== "tempban" && type !== "unban") {
    return null;
  }

  const existingBan = await fetchGuildBan(guild, targetId);

  if ((type === "ban" || type === "tempban") && existingBan) {
    return "Bu kullanıcı zaten sunucuda yasaklı.";
  }

  if (type === "unban" && !existingBan) {
    return "Bu kullanıcı sunucuda yasaklı değil; yasağı kaldırılamaz.";
  }

  return null;
}

async function fetchGuildBan(guild: Guild, targetId: string): Promise<GuildBan | null> {
  return guild.bans.fetch(targetId).catch(() => null);
}

async function moderationTimeoutStateError(
  guild: Guild,
  targetId: string,
  type: ModerationActionType
): Promise<string | null> {
  if (type !== "timeout" && type !== "untimeout" && type !== "kick" && type !== "warn") {
    return null;
  }

  const targetMember = await guild.members.fetch(targetId).catch(() => null);

  if (!targetMember) {
    return type === "kick"
      ? "Sunucudan atma işlemi sadece sunucuda bulunan kullanıcılar için yapılabilir."
      : type === "warn"
        ? "Uyarı işlemi sadece sunucuda bulunan kullanıcılar için yapılabilir."
        : "Zaman aşımı işlemi sadece sunucuda bulunan kullanıcılar için yapılabilir.";
  }

  const timeoutUntil = targetMember.communicationDisabledUntilTimestamp;

  if (type === "timeout" && timeoutUntil && timeoutUntil > Date.now()) {
    return `Bu kullanıcı zaten timeoutlu. Bitiş: <t:${Math.floor(timeoutUntil / 1000)}:R>`;
  }

  if (type === "untimeout" && (!timeoutUntil || timeoutUntil <= Date.now())) {
    return "Bu kullanıcıda aktif timeout yok; timeout kaldırılamaz.";
  }

  return null;
}

async function moderationNickStateError(
  guild: Guild,
  targetId: string,
  type: ModerationActionType,
  nickname?: string
): Promise<string | null> {
  if (type !== "nick") {
    return null;
  }

  if (!nickname) {
    return "Geçerli bir takma ad girmelisin. Takma ad en fazla 32 karakter olabilir.";
  }

  const targetMember = await guild.members.fetch(targetId).catch(() => null);

  if (!targetMember) {
    return "Takma ad değiştirme işlemi sadece sunucuda bulunan kullanıcılar için yapılabilir.";
  }

  if ((targetMember.nickname ?? targetMember.user.username) === nickname) {
    return "Bu kullanıcının görünen adı zaten bu değerle aynı.";
  }

  return null;
}

async function executeModerationAction(
  guild: Guild,
  client: LexnayClient,
  actorId: string,
  pending: PendingModerationAction
): Promise<{ caseNumber: number | null; globalCaseNumber: number | null; caseSaved: boolean }> {
  const auditReason = formatAuditReason(pending.reason, actorId);

  if (pending.type === "ban" || pending.type === "tempban") {
    if (pending.durationMs) {
      pending.expiresAt = new Date(Date.now() + pending.durationMs);
    }

    await guild.bans.create(pending.targetId, {
      reason: auditReason,
      deleteMessageSeconds: pending.deleteMessageSeconds ?? 0
    });
  } else if (pending.type === "unban") {
    await guild.bans.remove(pending.targetId, auditReason);
  } else if (pending.type === "timeout") {
    pending.expiresAt = new Date(Date.now() + (pending.durationMs ?? 0));
    const targetMember = await guild.members.fetch(pending.targetId);
    await targetMember.timeout(pending.durationMs ?? 0, auditReason);
  } else if (pending.type === "untimeout") {
    const targetMember = await guild.members.fetch(pending.targetId);
    await targetMember.timeout(null, auditReason);
  } else if (pending.type === "nick") {
    const targetMember = await guild.members.fetch(pending.targetId);
    await targetMember.setNickname(pending.nickname ?? null, auditReason);
  } else if (pending.type === "warn") {
    const targetMember = await guild.members.fetch(pending.targetId).catch(() => null);
    if (!targetMember) {
      throw new Error("Uyarılacak kullanıcı sunucuda bulunamadı.");
    }

    try {
      const guildIcon = guild.iconURL();
      await targetMember.send({
        embeds: [
          new EmbedBuilder()
            .setColor(0xf1c40f)
            .setTitle(`${emoji(emojis.time)} ${guild.name} Sunucusunda Uyarıldın`)
            .setDescription([
              `**${guild.name}** sunucusunda bir yetkili tarafından uyarıldın.`,
              "",
              `● **Sebep:** ${pending.reason}`,
              `● **Yetkili:** <@${actorId}>`,
              `● **Tarih:** <t:${Math.floor(Date.now() / 1000)}:F>`
            ].join("\n"))
            .setFooter({
              text: `${guild.name} • Moderasyon Sistemi`,
              ...(guildIcon ? { iconURL: guildIcon } : {})
            })
        ]
      }).catch(() => null);
    } catch {
      // DM kapalıysa görmezden gel
    }
  } else if (pending.type === "unwarn") {
    if (pending.targetCaseId) {
      await db
        .update(moderationCases)
        .set({
          status: "revoked",
          revokedAt: new Date(),
          revokedBy: actorId
        })
        .where(eq(moderationCases.id, pending.targetCaseId));
    }

    const targetMember = await guild.members.fetch(pending.targetId).catch(() => null);
    if (targetMember) {
      try {
        const guildIcon = guild.iconURL();
        await targetMember.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0x2ecc71)
              .setTitle(`${emoji(emojis.approve)} ${guild.name} Sunucusundaki Uyarın Kaldırıldı`)
              .setDescription([
                `**${guild.name}** sunucusundaki uyarın (#${pending.caseNumber ?? "Bilinmiyor"}) bir yetkili tarafından kaldırıldı.`,
                "",
                `● **Kaldırma Sebebi:** ${pending.reason}`,
                `● **Yetkili:** <@${actorId}>`,
                `● **Tarih:** <t:${Math.floor(Date.now() / 1000)}:F>`
              ].join("\n"))
              .setFooter({
                text: `${guild.name} • Moderasyon Sistemi`,
                ...(guildIcon ? { iconURL: guildIcon } : {})
              })
          ]
        }).catch(() => null);
      } catch {
        // DM kapalıysa görmezden gel
      }
    }
  } else {
    const targetMember = await guild.members.fetch(pending.targetId);
    await targetMember.kick(auditReason);
  }

  try {
    const moderationCase = await createModerationCase(guild.id, actorId, pending);

    await sendOwnerModerationLog(client, {
      caseId: moderationCase.caseId,
      caseNumber: moderationCase.caseNumber,
      globalCaseNumber: moderationCase.globalCaseNumber,
      guildId: guild.id,
      actorId,
      targetId: pending.targetId,
      action: pending.type,
      reason: pending.reason,
      durationMs: pending.durationMs ?? null,
      status: moderationCase.status,
      createdAt: moderationCase.createdAt,
      metadata: moderationCase.metadata
    }).catch((error) => {
      logger.error(`Owner moderasyon logu gönderilemedi: ${pending.type}:${pending.targetId}`, error);
    });

    return { ...moderationCase, caseSaved: true };
  } catch (error) {
    logger.error(`Moderasyon sicil kaydı yazılamadı: ${pending.type}:${pending.targetId}`, error);
    return {
      caseNumber: null,
      globalCaseNumber: null,
      caseSaved: false
    };
  }
}

async function createModerationCase(
  guildId: string,
  actorId: string,
  pending: PendingModerationAction
): Promise<{
  caseId: string;
  caseNumber: number;
  globalCaseNumber: number;
  status: string;
  createdAt: Date;
  metadata: Record<string, unknown>;
}> {
  const [lastCase] = await db
    .select({ value: sql<number>`coalesce(max(${moderationCases.caseNumber}), 0)` })
    .from(moderationCases)
    .where(eq(moderationCases.guildId, guildId));
  const [lastGlobalCase] = await db
    .select({ value: sql<number>`coalesce(max(${moderationCases.globalCaseNumber}), 0)` })
    .from(moderationCases);
  const caseNumber = Number(lastCase?.value ?? 0) + 1;
  const globalCaseNumber = Number(lastGlobalCase?.value ?? 0) + 1;
  const caseId = randomUUID();
  const now = new Date();
  const status = pending.type === "unban" || pending.type === "untimeout" || pending.type === "unwarn"
    ? "revoked"
    : pending.type === "kick" || pending.type === "nick"
      ? "completed"
      : "active";
  const metadata = {
    targetTag: pending.targetTag,
    ...(pending.warnCount !== undefined ? { warnCount: Math.max(0, pending.warnCount + (pending.type === "unwarn" ? -1 : 1)) } : {}),
    ...(pending.deleteMessageSeconds !== undefined ? { deleteMessageSeconds: pending.deleteMessageSeconds } : {}),
    ...(pending.expiresAt ? { expiresAt: pending.expiresAt.toISOString() } : {}),
    ...(pending.type === "nick" ? {
      previousNickname: pending.previousNickname,
      newNickname: pending.nickname
    } : {}),
    ...(pending.type === "unwarn" ? {
      revokedCaseNumber: pending.caseNumber,
      revokedCaseId: pending.targetCaseId,
      originalReason: pending.originalReason
    } : {})
  };

  await db.insert(moderationCases).values({
    id: caseId,
    guildId,
    caseNumber,
    globalCaseNumber,
    type: pending.type,
    targetId: pending.targetId,
    moderatorId: actorId,
    reason: pending.reason,
    durationMs: pending.durationMs ?? null,
    status,
    createdAt: now,
    expiresAt: pending.expiresAt ?? null,
    revokedAt: pending.type === "unban" || pending.type === "untimeout" || pending.type === "unwarn" ? now : null,
    revokedBy: pending.type === "unban" || pending.type === "untimeout" || pending.type === "unwarn" ? actorId : null,
    metadata
  });

  await db.insert(moderationCaseLogs).values({
    id: randomUUID(),
    caseId,
    guildId,
    action: pending.type,
    actorId,
    data: {
      globalCaseNumber,
      caseNumber,
      targetId: pending.targetId,
      reason: pending.reason,
      ...(pending.type === "unwarn" ? {
        revokedCaseNumber: pending.caseNumber,
        revokedCaseId: pending.targetCaseId
      } : {})
    },
    createdAt: now
  });

  if (pending.type === "unwarn" && pending.targetCaseId) {
    await db.insert(moderationCaseLogs).values({
      id: randomUUID(),
      caseId: pending.targetCaseId,
      guildId,
      action: "unwarn",
      actorId,
      data: {
        unwarnCaseNumber: caseNumber,
        globalCaseNumber,
        reason: pending.reason
      },
      createdAt: now
    });
  }

  return {
    caseId,
    caseNumber,
    globalCaseNumber,
    status,
    createdAt: now,
    metadata
  };
}

export async function sweepExpiredModerationCases(client: LexnayClient): Promise<number> {
  const batchSize = 100;
  const skippedCaseIds: string[] = [];
  let completedCount = 0;

  while (true) {
    const now = new Date();
    const expiredBans = await db
      .select()
      .from(moderationCases)
      .where(and(
        sql`${moderationCases.type} in ('ban', 'tempban')`,
        eq(moderationCases.status, "active"),
        sql`${moderationCases.durationMs} is not null`,
        sql`${moderationCases.expiresAt} is not null`,
        sql`${moderationCases.expiresAt} <= ${now}`,
        skippedCaseIds.length > 0 ? notInArray(moderationCases.id, skippedCaseIds) : sql`1 = 1`
      ))
      .limit(batchSize);

    if (expiredBans.length === 0) {
      break;
    }

    for (const moderationCase of expiredBans) {
      const guild = client.guilds.cache.get(moderationCase.guildId) ?? await client.guilds.fetch(moderationCase.guildId).catch(() => null);

      if (!guild) {
        skippedCaseIds.push(moderationCase.id);
        logger.warn(`Süresi dolan tempban kontrolünde sunucu bulunamadı: ${moderationCase.id}:${moderationCase.guildId}`);
        continue;
      }

      const actorId = client.user?.id ?? "system";
      const reason = `Süreli yasaklama süresi doldu. Ceza ID: #${moderationCase.caseNumber}`;

      try {
        await guild.bans.remove(moderationCase.targetId, formatAuditReason(reason, actorId)).catch((error) => {
          const code = typeof error === "object" && error !== null && "code" in error
            ? String((error as { code?: unknown }).code)
            : "";

          if (code !== "10026") {
            throw error;
          }
        });

        await db
          .update(moderationCases)
          .set({
            status: "expired",
            revokedAt: now,
            revokedBy: actorId
          })
          .where(eq(moderationCases.id, moderationCase.id));

        await db.insert(moderationCaseLogs).values({
          id: randomUUID(),
          caseId: moderationCase.id,
          guildId: moderationCase.guildId,
          action: "tempban-expire",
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
          action: "unban",
          reason,
          durationMs: moderationCase.durationMs ?? null,
          status: "expired",
          createdAt: now,
          metadata: {
            originalAction: moderationCase.type,
            expiredCaseId: moderationCase.id,
            expiredAt: now.toISOString()
          }
        }).catch((error) => {
          logger.error(`Süreli ban global logu gönderilemedi: ${moderationCase.id}`, error);
        });

        completedCount += 1;
      } catch (error) {
        skippedCaseIds.push(moderationCase.id);
        logger.error(`Süreli ban kaldırma başarısız: ${moderationCase.id}`, error);
      }
    }

    if (expiredBans.length < batchSize) {
      break;
    }
  }

  return completedCount;
}

function buildConfirmationEmbed(
  pending: PendingModerationAction,
  targetUser: User | null,
  targetMember: GuildMember | null
): EmbedBuilder {
  const isBan = pending.type === "ban";
  const isTempban = pending.type === "tempban";
  const isTimeout = pending.type === "timeout";
  const isUntimeout = pending.type === "untimeout";
  const isKick = pending.type === "kick";
  const isNick = pending.type === "nick";
  const isWarn = pending.type === "warn";
  const isUnwarn = pending.type === "unwarn";
  const title = isBan
    ? "Sunucudan yasaklamak istiyor musun?"
    : isTempban
      ? "Kullanıcıyı süreli yasaklamak istiyor musun?"
      : isTimeout
      ? "Kullanıcıya timeout atmak istiyor musun?"
      : isUntimeout
        ? "Kullanıcının timeoutunu kaldırmak istiyor musun?"
        : isKick
          ? "Kullanıcıyı sunucudan atmak istiyor musun?"
          : isNick
            ? "Kullanıcının takma adını değiştirmek istiyor musun?"
            : isWarn
              ? "Kullanıcıyı uyarmak istiyor musun?"
              : isUnwarn
                ? "Kullanıcının uyarısını kaldırmak istiyor musun?"
                : "Yasağı kaldırmak istiyor musun?";
  const targetLine = targetUser ? `${targetUser}` : `\`${pending.targetId}\``;
  const joinedAt = targetMember?.joinedTimestamp ? `<t:${Math.floor(targetMember.joinedTimestamp / 1000)}:D>` : "Sunucuda değil / bilinmiyor";
  const createdAt = snowflakeTimestamp(pending.targetId);
  const banReason = pending.banReason?.trim() || "Eski ban sebebi bulunmuyor.";
  const detailFields = isBan || isTempban || isTimeout || isUntimeout || isKick || isNick || isWarn || isUnwarn
    ? [
        {
          name: `${emoji(emojis.time)} Sunucu Katılım Tarihi:`,
          value: joinedAt,
          inline: true
        },
        {
          name: `${emoji(emojis.time)} Discord'a Katılım Tarihi:`,
          value: createdAt ? `<t:${Math.floor(createdAt / 1000)}:D>` : "Bilinmiyor",
          inline: true
        },
        ...(isWarn && pending.warnCount !== undefined
          ? [
              {
                name: `${emoji(emojis.message)} Mevcut Aktif Uyarı:`,
                value: `**${pending.warnCount} uyarı**`,
                inline: true
              }
            ]
          : []),
        ...(isUnwarn && pending.warnCount !== undefined
          ? [
              {
                name: `${emoji(emojis.message)} Aktif Uyarı Durumu:`,
                value: `**${pending.warnCount} uyarı** → **${Math.max(0, pending.warnCount - 1)} uyarı**`,
                inline: true
              }
            ]
          : []),
        ...(isUnwarn && pending.caseNumber !== undefined
          ? [
              {
                name: `${emoji(emojis.time)} Kaldırılacak Ceza ID:`,
                value: `**#${pending.caseNumber}**`,
                inline: true
              },
              {
                name: `${emoji(emojis.message)} Orijinal Uyarı Sebebi:`,
                value: `\`\`\`${(pending.originalReason ?? "Belirtilmedi").slice(0, 900)}\`\`\``
              }
            ]
          : []),
        ...(isTimeout
          ? [
              {
                name: `${emoji(emojis.time)} Zaman Aşımı Süresi:`,
                value: pending.durationMs ? `**${formatDuration(pending.durationMs)}**` : "Bilinmiyor",
                inline: true
              },
              {
                name: `${emoji(emojis.time)} Bitiş:`,
                value: pending.durationMs ? `Onaydan sonra **${formatDuration(pending.durationMs)}**` : "Bilinmiyor",
                inline: true
              }
            ]
          : [])
        ,
        ...(isNick
          ? [
              {
                name: `${emoji(emojis.edit)} Eski Takma Ad:`,
                value: pending.previousNickname ? `**${pending.previousNickname}**` : "Yok",
                inline: true
              },
              {
                name: `${emoji(emojis.edit)} Yeni Takma Ad:`,
                value: `**${pending.nickname ?? "Bilinmiyor"}**`,
                inline: true
              }
            ]
          : [])
      ]
    : [
        {
          name: `${emoji(emojis.approve)} Yasak Durumu:`,
          value: "Sunucuda yasaklı",
          inline: true
        },
        {
          name: `${emoji(emojis.time)} Discord'a Katılım Tarihi:`,
          value: createdAt ? `<t:${Math.floor(createdAt / 1000)}:D>` : "Bilinmiyor",
          inline: true
        },
        {
          name: `${emoji(emojis.message)} Mevcut Yasak Sebebi:`,
          value: `\`\`\`${banReason.slice(0, 900)}\`\`\``
        }
      ];

  return new EmbedBuilder()
    .setColor(isBan || isTempban ? 0xed4245 : isWarn ? 0xf1c40f : 0x2ecc71)
    .setTitle(`${emoji(isBan || isTempban || isTimeout || isUntimeout || isKick || isNick || isWarn || isUnwarn ? emojis.message : emojis.approve)} ${title}`)
    .setThumbnail(pending.targetAvatarUrl ?? null)
    .addFields(
      {
        name: `${emoji(emojis.user)} ${isBan ? "Yasaklanacak Kişi" : isTempban ? "Süreli Yasaklanacak Kişi" : isTimeout ? "Zaman Aşımı Verilecek Kişi" : isUntimeout ? "Zaman Aşımı Kaldırılacak Kişi" : isKick ? "Sunucudan Atılacak Kişi" : isNick ? "Takma Adı Değişecek Kişi" : isWarn ? "Uyarılacak Kişi" : isUnwarn ? "Uyarısı Kaldırılacak Kişi" : "Yasağı Kaldırılacak Kişi"}:`,
        value: targetLine,
        inline: true
      },
      ...detailFields,
      ...(isBan || isTempban
        ? [
            {
              name: `${emoji(emojis.time)} Yasak Süresi:`,
              value: pending.durationMs ? `**${formatDuration(pending.durationMs)}**` : "Süresiz",
              inline: true
            },
            {
              name: `${emoji(emojis.message)} Mesaj Silme:`,
              value: formatDeletedMessageWindow(pending.deleteMessageSeconds ?? 0),
              inline: true
            }
          ]
        : []),
      ...(!isNick
        ? [
            {
              name: `${emoji(emojis.reject)} ${isBan ? "Yasaklanma Sebebi" : isTempban ? "Süreli Yasaklama Sebebi" : isTimeout ? "Zaman Aşımı Sebebi" : isUntimeout ? "Zaman Aşımı Kaldırma Sebebi" : isKick ? "Sunucudan Atma Sebebi" : isWarn ? "Uyarı Sebebi" : isUnwarn ? "Uyarı Kaldırma Sebebi" : "Yasak Kaldırma Sebebi"}:`,
              value: `\`\`\`${pending.reason}\`\`\``
            }
          ]
        : [])
    )
    .setFooter({
      text: `${pending.moderatorName} • ${formatDateTime(new Date())}`,
      ...(pending.moderatorAvatarUrl ? { iconURL: pending.moderatorAvatarUrl } : {})
    });
}

function buildCancelledEmbed(pending: PendingModerationAction): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0xed4245)
    .setTitle(`${emoji(emojis.reject)} İşlem iptal edildi`)
    .setDescription(`\`${pending.targetId}\` için ${actionLabel(pending.type).toLocaleLowerCase("tr-TR")} işlemi iptal edildi.`)
    .setFooter({
      text: `${pending.moderatorName} • ${formatDateTime(new Date())}`,
      ...(pending.moderatorAvatarUrl ? { iconURL: pending.moderatorAvatarUrl } : {})
    });
}

function buildCompletedEmbed(
  pending: PendingModerationAction,
  result: { caseNumber: number | null; globalCaseNumber: number | null; caseSaved: boolean }
): EmbedBuilder {
  const isBan = pending.type === "ban" || pending.type === "tempban";
  return new EmbedBuilder()
    .setColor(isBan ? 0xed4245 : pending.type === "warn" ? 0xf1c40f : 0x2ecc71)
    .setTitle(`${emoji(emojis.approve)} İşlem tamamlandı`)
    .setDescription(
      [
        `${emoji(emojis.user)} Hedef: <@${pending.targetId}> (\`${pending.targetId}\`)`,
        `${emoji(emojis.message)} İşlem: **${actionLabel(pending.type)}**`,
        ...(pending.type === "warn" && pending.warnCount !== undefined ? [`${emoji(emojis.message)} Toplam Aktif Uyarı: **${pending.warnCount + 1}**`] : []),
        ...(pending.type === "unwarn" && pending.caseNumber !== undefined ? [`${emoji(emojis.time)} Kaldırılan Ceza ID: **#${pending.caseNumber}**`] : []),
        ...(pending.type === "unwarn" && pending.warnCount !== undefined ? [`${emoji(emojis.message)} Kalan Aktif Uyarı: **${Math.max(0, pending.warnCount - 1)}**`] : []),
        ...(pending.type === "nick" ? [`${emoji(emojis.edit)} Yeni Takma Ad: **${pending.nickname ?? "Bilinmiyor"}**`] : []),
        ...(pending.durationMs ? [`${emoji(emojis.time)} Süre: **${formatDuration(pending.durationMs)}**`] : []),
        ...(pending.expiresAt ? [`${emoji(emojis.time)} Bitiş: <t:${Math.floor(pending.expiresAt.getTime() / 1000)}:R>`] : []),
        ...(pending.type === "nick" ? [] : [`${emoji(emojis.message)} Sebep: **${pending.reason}**`]),
        `${emoji(emojis.time)} Ceza ID: **${result.caseNumber ? `#${result.caseNumber}` : "Kaydedilemedi"}**`,
        `${emoji(emojis.time)} Global ID: **${result.globalCaseNumber ? `#${result.globalCaseNumber}` : "Kaydedilemedi"}**`,
        ...(result.caseSaved ? [] : ["● Discord işlemi tamamlandı fakat sicil kaydı yazılamadı. Konsolu kontrol et."])
      ].join("\n")
    )
    .setFooter({
      text: `${pending.moderatorName} • ${formatDateTime(new Date())}`,
      ...(pending.moderatorAvatarUrl ? { iconURL: pending.moderatorAvatarUrl } : {})
    });
}

function buildInfoEmbed(title: string, lines: string[], color: number, footerIconUrl?: string, footerName = "Lexnay"): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(color)
    .setTitle(`${emoji(color === 0xed4245 ? emojis.reject : emojis.message)} ${title}`)
    .setDescription(lines.map((line) => `● ${line}`).join("\n"))
    .setFooter({
      text: `${footerName} • ${formatDateTime(new Date())}`,
      ...(footerIconUrl ? { iconURL: footerIconUrl } : {})
    });
}

function buttonRow(...buttons: Record<string, unknown>[]): Record<string, unknown> {
  return {
    type: 1,
    components: buttons
  };
}

function button(
  label: string,
  customId: string,
  style: ButtonStyle,
  emojiData: { id: string; name: string }
): Record<string, unknown> {
  return {
    type: 2,
    label,
    style,
    custom_id: customId,
    emoji: {
      id: emojiData.id,
      name: emojiData.name
    }
  };
}

async function replySource(
  source: ModerationCommandSource,
  payload: {
    content?: string;
    embeds?: EmbedBuilder[];
    components?: Record<string, unknown>[];
    ephemeral?: boolean;
  }
): Promise<void> {
  if ("reply" in source && "user" in source) {
    const response = {
      ...(payload.content ? { content: payload.content } : {}),
      ...(payload.embeds ? { embeds: payload.embeds } : {}),
      ...(payload.components ? { components: payload.components as never } : {}),
      ...(typeof payload.ephemeral === "boolean" ? { ephemeral: payload.ephemeral } : {})
    };

    await source.reply(response);
    return;
  }

  await source.reply({
    ...(payload.content ? { content: payload.content } : {}),
    ...(payload.embeds ? { embeds: payload.embeds } : {}),
    ...(payload.components ? { components: payload.components as never } : {})
  });
}

function emoji(value: { id: string; name: string }): string {
  return emojiMention(value);
}

function sourceUserAvatarUrl(source: ModerationCommandSource): string {
  return ("author" in source ? source.author : source.user).displayAvatarURL({ size: 128 });
}

function sourceUserName(source: ModerationCommandSource): string {
  return "author" in source ? source.author.username : source.user.username;
}

function actionLabel(type: ModerationActionType): string {
  if (type === "ban") return "Yasaklama";
  if (type === "tempban") return "Geçici Yasaklama";
  if (type === "unban") return "Yasak Kaldırma";
  if (type === "untimeout") return "Zaman Aşımı Kaldırma";
  if (type === "kick") return "Sunucudan Atma";
  if (type === "nick") return "Takma Ad Değiştirme";
  if (type === "warn") return "Uyarı";
  if (type === "unwarn") return "Uyarı Kaldırma";
  return "Zaman Aşımı";
}

function requiredModerationPermission(type: ModerationActionType): bigint {
  if (type === "timeout" || type === "untimeout" || type === "warn" || type === "unwarn") return PermissionFlagsBits.ModerateMembers;
  if (type === "kick") return PermissionFlagsBits.KickMembers;
  if (type === "nick") return PermissionFlagsBits.ManageNicknames;
  return PermissionFlagsBits.BanMembers;
}

function botMissingPermissionMessage(type: ModerationActionType): string {
  if (type === "timeout" || type === "untimeout" || type === "warn" || type === "unwarn") return "Botun `Üyelere Zaman Aşımı Ver` yetkisi yok.";
  if (type === "kick") return "Botun `Üyeleri At` yetkisi yok.";
  if (type === "nick") return "Botun `Takma Adları Yönet` yetkisi yok.";
  return "Botun `Üyeleri Yasakla` yetkisi yok.";
}

function moderatorMissingPermissionMessage(type: ModerationActionType): string {
  if (type === "timeout" || type === "untimeout" || type === "warn" || type === "unwarn") return "Bu işlem için `Üyelere Zaman Aşımı Ver` yetkisine veya ayarlı moderatör rolüne sahip olmalısın.";
  if (type === "kick") return "Bu işlem için `Üyeleri At` yetkisine veya ayarlı moderatör rolüne sahip olmalısın.";
  if (type === "nick") return "Bu işlem için `Takma Adları Yönet` yetkisine veya ayarlı moderatör rolüne sahip olmalısın.";
  return "Bu işlem için `Üyeleri Yasakla` yetkisine veya ayarlı moderatör rolüne sahip olmalısın.";
}

function formatDeletedMessageWindow(seconds: number): string {
  if (seconds <= 0) return "Mesaj silinmez";
  if (seconds >= 604_800) return "Son 7 gün";
  const days = Math.floor(seconds / 86_400);
  if (days > 0) return `Son ${days} gün`;
  const hours = Math.floor(seconds / 3_600);
  if (hours > 0) return `Son ${hours} saat`;
  return `Son ${Math.max(Math.floor(seconds / 60), 1)} dakika`;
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

function snowflakeTimestamp(id: string): number | null {
  try {
    return Number((BigInt(id) >> 22n) + 1_420_070_400_000n);
  } catch {
    return null;
  }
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

export function formatAuditReason(reason: string, actorId: string): string {
  const suffix = ` | Yetkili: <@${actorId}>`;
  const maxReasonLength = Math.max(1, 512 - suffix.length);
  return `${reason.slice(0, maxReasonLength)}${suffix}`;
}

function formatDiscordError(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = String((error as { code?: unknown }).code);

    if (code === "50013") return "Botun bu işlem için yetkisi veya rol yüksekliği yetersiz.";
    if (code === "10013") return "Kullanıcı bulunamadı.";
    if (code === "10026") return "Bu kullanıcı sunucuda yasaklı değil.";
  }

  return "Discord API işlemi başarısız oldu.";
}
