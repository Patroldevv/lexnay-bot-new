import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  type BaseGuildTextChannel,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type Message
} from "discord.js";
import { db } from "../database/index.js";
import { moderationCaseLogs, moderationCases } from "../database/schema/index.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { emojiler, emojiMention } from "../emojiler.js";
import { isOwner } from "./ownerOnly.js";
import { getModerationManagerRoleIds } from "./moderationActions.js";
import { sendOwnerModerationLog } from "./ownerPanel.js";

const maxSlowmodeSeconds = 21_600;
const emojis = {
  approve: emojiMention(emojiler.moderation.approve),
  reject: emojiMention(emojiler.moderation.reject),
  time: emojiMention(emojiler.moderation.time),
  message: emojiMention(emojiler.moderation.message),
  user: emojiMention(emojiler.moderation.user),
  edit: emojiMention(emojiler.moderation.edit),
  channel: emojiMention(emojiler.moderation.channel)
} as const;

type ChannelAction = "slowmode" | "lock" | "unlock";
type ChannelSource = ChatInputCommandInteraction | Message;

type ChannelModerationInput = {
  channel: BaseGuildTextChannel | null;
  reason: string;
  slowmodeSeconds?: number;
};

type ChannelCaseResult = {
  caseId: string | null;
  caseNumber: number | null;
  globalCaseNumber: number | null;
  createdAt: Date | null;
  caseSaved: boolean;
};

export async function executeSlowmode(
  source: ChannelSource,
  client: LexnayClient,
  input: ChannelModerationInput
): Promise<void> {
  await executeChannelModeration(source, client, "slowmode", input);
}

export async function executeLock(
  source: ChannelSource,
  client: LexnayClient,
  input: ChannelModerationInput
): Promise<void> {
  await executeChannelModeration(source, client, "lock", input);
}

export async function executeUnlock(
  source: ChannelSource,
  client: LexnayClient,
  input: ChannelModerationInput
): Promise<void> {
  await executeChannelModeration(source, client, "unlock", input);
}

export function parseSlowmodeDuration(input: string): number | null {
  const normalized = input.toLocaleLowerCase("tr-TR").replace(/,/g, " ").replace(/\s+/g, " ").trim();

  if (["0", "kapat", "kapalı", "kapali", "off", "disable", "sıfır", "sifir"].includes(normalized)) {
    return 0;
  }

  const unitToSeconds: Record<string, number> = {
    s: 1,
    sn: 1,
    saniye: 1,
    saniyelik: 1,
    m: 60,
    dk: 60,
    d: 60,
    dakika: 60,
    dakikalık: 60,
    h: 3_600,
    sa: 3_600,
    st: 3_600,
    saat: 3_600,
    saatlik: 3_600
  };
  const tokenPattern = /(\d+)\s*([a-zçğıöşü]+)/giu;
  const matches = [...normalized.matchAll(tokenPattern)];

  if (matches.length === 0) {
    const numeric = Number(normalized);
    return Number.isInteger(numeric) && numeric >= 0 && numeric <= maxSlowmodeSeconds ? numeric : null;
  }

  let totalSeconds = 0;
  let consumed = "";

  for (const match of matches) {
    const amount = Number(match[1]);
    const unit = match[2]?.toLocaleLowerCase("tr-TR");
    const multiplier = unit ? unitToSeconds[unit] : undefined;

    if (!Number.isSafeInteger(amount) || amount < 0 || !multiplier) {
      return null;
    }

    totalSeconds += amount * multiplier;
    consumed += match[0];
  }

  if (consumed.replace(/\s+/g, "") !== normalized.replace(/\s+/g, "")) {
    return null;
  }

  return totalSeconds >= 0 && totalSeconds <= maxSlowmodeSeconds ? totalSeconds : null;
}

export function normalizeChannelReason(reason: string | null | undefined): string {
  const cleaned = reason?.trim();
  return cleaned ? cleaned.slice(0, 512) : "Sebep belirtilmedi";
}

export function parseChannelMentionOrId(value: string | undefined): string | null {
  if (!value) {
    return null;
  }

  const match = value.trim().match(/^<#(\d{17,20})>$/) ?? value.trim().match(/^(\d{17,20})$/);
  return match?.[1] ?? null;
}

export function isTextModerationChannel(channel: unknown): channel is BaseGuildTextChannel {
  return Boolean(
    channel &&
      typeof channel === "object" &&
      "type" in channel &&
      (channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement)
  );
}

export async function replyChannelModerationUsage(
  source: ChannelSource,
  title: string,
  lines: string[]
): Promise<void> {
  await replyInfo(source, title, lines, 0xed4245);
}

async function executeChannelModeration(
  source: ChannelSource,
  client: LexnayClient,
  action: ChannelAction,
  input: ChannelModerationInput
): Promise<void> {
  const guild = source.guild;
  const actor = "author" in source ? source.author : source.user;
  const actorName = "author" in source ? source.author.username : source.user.username;
  const actorMember = guild ? await guild.members.fetch(actor.id).catch(() => null) : null;
  const channel = input.channel ?? (isTextModerationChannel(source.channel) ? source.channel : null);

  if (!guild || !channel) {
    await replyInfo(source, "İşlem Başarısız", ["Bu komut sadece yazı kanallarında kullanılabilir."], 0xed4245);
    return;
  }

  const permissionError = await channelPermissionError(guild, channel, actorMember, action);

  if (permissionError) {
    await replyInfo(source, "Yetki Hatası", [permissionError], 0xed4245);
    return;
  }

  const stateError = channelStateError(channel, action, input);

  if (stateError) {
    await replyInfo(source, "İşlem Gerekmiyor", [stateError], 0xed4245);
    return;
  }

  if ("deferReply" in source) {
    await source.deferReply({ flags: MessageFlags.Ephemeral });
  }

  const auditReason = formatAuditReason(input.reason, actor.id);

  if (action === "slowmode") {
    if (!("setRateLimitPerUser" in channel) || typeof channel.setRateLimitPerUser !== "function") {
      await replyDeferredInfo(source, "İşlem Başarısız", ["Bu kanal türünde yavaş mod ayarlanamaz."], 0xed4245);
      return;
    }

    await channel.setRateLimitPerUser(input.slowmodeSeconds ?? 0, auditReason);
  } else {
    await channel.permissionOverwrites.edit(guild.roles.everyone, {
      SendMessages: action === "lock" ? false : null,
      SendMessagesInThreads: action === "lock" ? false : null,
      CreatePublicThreads: action === "lock" ? false : null,
      CreatePrivateThreads: action === "lock" ? false : null
    }, { reason: auditReason });
  }

  const caseResult = await createChannelCase(guild.id, channel.id, actor.id, action, input);

  if (caseResult.caseSaved && caseResult.caseId && caseResult.caseNumber && caseResult.globalCaseNumber) {
    await sendOwnerModerationLog(client, {
      caseId: caseResult.caseId,
      caseNumber: caseResult.caseNumber,
      globalCaseNumber: caseResult.globalCaseNumber,
      guildId: guild.id,
      actorId: actor.id,
      targetId: channel.id,
      action,
      reason: buildCaseReason(action, input),
      durationMs: action === "slowmode" ? (input.slowmodeSeconds ?? 0) * 1_000 : null,
      status: "completed",
      createdAt: caseResult.createdAt ?? new Date(),
      metadata: {
        channelId: channel.id,
        slowmodeSeconds: input.slowmodeSeconds ?? null
      }
    }).catch(() => null);
  }

  await replyDeferredInfo(
    source,
    `${actionLabel(action)} Tamamlandı`,
    buildSuccessLines(action, channel.id, input, caseResult),
    0x2ecc71,
    actorName
  );
}

async function channelPermissionError(
  guild: Guild,
  channel: BaseGuildTextChannel,
  actorMember: GuildMember | null,
  action: ChannelAction
): Promise<string | null> {
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);

  if (!botMember?.permissionsIn(channel.id).has(PermissionFlagsBits.ManageChannels)) {
    return "Botun bu kanalda `Kanalları Yönet` yetkisi yok.";
  }

  if (!actorMember) {
    return "Yetkili bilgisi alınamadı.";
  }

  if (isOwner(actorMember.id) || actorMember.id === guild.ownerId) {
    return null;
  }

  const managerRoleIds = await getModerationManagerRoleIds(guild.id);
  const hasManagerRole = managerRoleIds.some((roleId) => actorMember.roles.cache.has(roleId));
  const hasNativePermission = actorMember.permissionsIn(channel.id).has(PermissionFlagsBits.ManageChannels);

  if (!hasNativePermission && !hasManagerRole) {
    return action === "slowmode"
      ? "Bu işlem için `Kanalları Yönet` yetkisine veya ayarlı moderatör rolüne sahip olmalısın."
      : "Kanal kilidi için `Kanalları Yönet` yetkisine veya ayarlı moderatör rolüne sahip olmalısın.";
  }

  return null;
}

async function createChannelCase(
  guildId: string,
  channelId: string,
  actorId: string,
  action: ChannelAction,
  input: ChannelModerationInput
): Promise<ChannelCaseResult> {
  try {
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
    const reason = buildCaseReason(action, input);

    await db.insert(moderationCases).values({
      id: caseId,
      guildId,
      caseNumber,
      globalCaseNumber,
      type: action,
      targetId: channelId,
      moderatorId: actorId,
      reason,
      durationMs: action === "slowmode" ? (input.slowmodeSeconds ?? 0) * 1_000 : null,
      status: "completed",
      createdAt: now,
      expiresAt: null,
      revokedAt: null,
      revokedBy: null,
      metadata: {
        channelId,
        slowmodeSeconds: input.slowmodeSeconds ?? null
      }
    });

    await db.insert(moderationCaseLogs).values({
      id: randomUUID(),
      caseId,
      guildId,
      action,
      actorId,
      data: {
        caseNumber,
        globalCaseNumber,
        channelId,
        slowmodeSeconds: input.slowmodeSeconds ?? null,
        reason: input.reason
      },
      createdAt: now
    });

    return { caseId, caseNumber, globalCaseNumber, createdAt: now, caseSaved: true };
  } catch {
    return { caseId: null, caseNumber: null, globalCaseNumber: null, createdAt: null, caseSaved: false };
  }
}

function buildSuccessLines(
  action: ChannelAction,
  channelId: string,
  input: ChannelModerationInput,
  caseResult: ChannelCaseResult
): string[] {
  return [
    `${emojis.channel} Kanal: <#${channelId}>`,
    `${emojis.edit} İşlem: **${actionLabel(action)}**`,
    ...(action === "slowmode" ? [`${emojis.time} Yavaş Mod: **${formatSlowmode(input.slowmodeSeconds ?? 0)}**`] : []),
    `${emojis.message} Sebep: **${input.reason}**`,
    `${emojis.time} Ceza ID: **${caseResult.caseNumber ? `#${caseResult.caseNumber}` : "Kaydedilemedi"}**`,
    `${emojis.time} Global ID: **${caseResult.globalCaseNumber ? `#${caseResult.globalCaseNumber}` : "Kaydedilemedi"}**`,
    ...(caseResult.caseSaved ? [] : ["● Discord işlemi tamamlandı fakat sicil kaydı yazılamadı. Konsolu kontrol et."])
  ];
}

function channelStateError(channel: BaseGuildTextChannel, action: ChannelAction, input: ChannelModerationInput): string | null {
  if (action === "slowmode") {
    const currentSeconds = channel.rateLimitPerUser ?? 0;
    const nextSeconds = input.slowmodeSeconds ?? 0;

    if (currentSeconds === nextSeconds) {
      return nextSeconds > 0
        ? `Bu kanalda yavaş mod zaten **${formatSlowmode(nextSeconds)}** olarak ayarlı.`
        : "Bu kanalda yavaş mod zaten kapalı.";
    }

    return null;
  }

  const locked = isChannelExplicitlyLocked(channel);

  if (action === "lock" && locked) {
    return "Bu kanal zaten kilitli. Tekrar kilitleme işlemi yapılmadı.";
  }

  if (action === "unlock" && !locked) {
    return "Bu kanal zaten kilitli değil. Tekrar kilit açma işlemi yapılmadı.";
  }

  return null;
}

function isChannelExplicitlyLocked(channel: BaseGuildTextChannel): boolean {
  const everyoneOverwrite = channel.permissionOverwrites.cache.get(channel.guild.roles.everyone.id);

  return Boolean(
    everyoneOverwrite?.deny.has(PermissionFlagsBits.SendMessages) ||
      everyoneOverwrite?.deny.has(PermissionFlagsBits.SendMessagesInThreads) ||
      everyoneOverwrite?.deny.has(PermissionFlagsBits.CreatePublicThreads) ||
      everyoneOverwrite?.deny.has(PermissionFlagsBits.CreatePrivateThreads)
  );
}

async function replyDeferredInfo(
  source: ChannelSource,
  title: string,
  lines: string[],
  color: number,
  footerName?: string
): Promise<void> {
  const embed = buildInfoEmbed(source, title, lines, color, footerName);

  if ("editReply" in source && (source.deferred || source.replied)) {
    await source.editReply({ embeds: [embed] });
    return;
  }

  await replyInfo(source, title, lines, color, footerName);
}

async function replyInfo(
  source: ChannelSource,
  title: string,
  lines: string[],
  color: number,
  footerName?: string
): Promise<void> {
  const embed = buildInfoEmbed(source, title, lines, color, footerName);

  if ("reply" in source && "user" in source) {
    await source.reply({ embeds: [embed], ephemeral: true });
    return;
  }

  await source.reply({ embeds: [embed] });
}

function buildInfoEmbed(source: ChannelSource, title: string, lines: string[], color: number, footerName?: string): EmbedBuilder {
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

function buildCaseReason(action: ChannelAction, input: ChannelModerationInput): string {
  return [
    action === "slowmode" ? `Yavaş mod: ${formatSlowmode(input.slowmodeSeconds ?? 0)}` : actionLabel(action),
    `Sebep: ${input.reason}`
  ].join(" | ").slice(0, 512);
}

function actionLabel(action: ChannelAction): string {
  if (action === "slowmode") return "Yavaş Mod";
  if (action === "lock") return "Kanal Kilidi";
  return "Kanal Kilidi Kaldırma";
}

function formatSlowmode(seconds: number): string {
  if (seconds <= 0) {
    return "Kapalı";
  }

  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  const restSeconds = seconds % 60;

  return [
    hours ? `${hours} Saat` : "",
    minutes ? `${minutes} Dakika` : "",
    restSeconds ? `${restSeconds} Saniye` : ""
  ].filter(Boolean).join(" ");
}

function formatAuditReason(reason: string, actorId: string): string {
  const suffix = ` | Yetkili: <@${actorId}>`;
  const maxReasonLength = Math.max(1, 512 - suffix.length);
  return `${reason.slice(0, maxReasonLength)}${suffix}`;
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
