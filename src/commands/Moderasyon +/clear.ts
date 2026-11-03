import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import {
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type GuildTextBasedChannel,
  type Message
} from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { db } from "../../database/index.js";
import { moderationCaseLogs, moderationCases } from "../../database/schema/index.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { cleanUserId } from "../../utils/moderationActions.js";
import { sendOwnerModerationLog } from "../../utils/ownerPanel.js";
import { emojiler, emojiMention } from "../../emojiler.js";
import type { LexnayClient } from "../../client/LexnayClient.js";

const maxBulkDeleteLimit = 100;
const bulkDeleteAgeLimitMs = 14 * 24 * 60 * 60 * 1_000;

const emojis = {
  approve: emojiMention(emojiler.moderation.approve),
  reject: emojiMention(emojiler.moderation.reject),
  time: emojiMention(emojiler.moderation.time),
  message: emojiMention(emojiler.moderation.message),
  user: emojiMention(emojiler.moderation.user)
} as const;

type ClearSource = ChatInputCommandInteraction | Message;

type ClearInput = {
  amount: number;
  targetId: string | null;
  onlyBots: boolean;
  onlyLinks: boolean;
  content: string | null;
};

type ClearResult = {
  deletedCount: number;
  matchedCount: number;
  oldCount: number;
  caseNumber: number | null;
  globalCaseNumber: number | null;
  caseSaved: boolean;
};

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("clear")
      .setDescription("Mesaj siler; kullanıcı, bot, link ve içerik filtresi destekler.")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addIntegerOption((option) =>
        option
          .setName("adet")
          .setDescription("Silinecek mesaj adedi. En fazla 100.")
          .setMinValue(1)
          .setMaxValue(maxBulkDeleteLimit)
          .setRequired(true)
      )
      .addUserOption((option) =>
        option
          .setName("kullanıcı")
          .setDescription("Sadece bu kullanıcının mesajlarını sil.")
          .setRequired(false)
      )
      .addBooleanOption((option) =>
        option
          .setName("bot")
          .setDescription("Sadece bot mesajlarını sil.")
          .setRequired(false)
      )
      .addBooleanOption((option) =>
        option
          .setName("link")
          .setDescription("Sadece link içeren mesajları sil.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("içerik")
          .setDescription("Sadece bu metni içeren mesajları sil.")
          .setMaxLength(100)
          .setRequired(false)
      )
      .toJSON(),
    async execute(interaction, client) {
      const input: ClearInput = {
        amount: interaction.options.getInteger("adet", true),
        targetId: interaction.options.getUser("kullanıcı")?.id ?? null,
        onlyBots: interaction.options.getBoolean("bot") ?? false,
        onlyLinks: interaction.options.getBoolean("link") ?? false,
        content: normalizeContentFilter(interaction.options.getString("içerik"))
      };

      await executeClear(interaction, client, input);
    }
  },
  prefix: {
    names: ["clear", "temizle", "sil"],
    usage: `${prefixUsage("clear")} <adet> [@kullanıcı/id] [bot] [link] [içerik:<metin>]`,
    async execute(message, args, client) {
      const input = parsePrefixClearInput(args);

      if (!input) {
        await replyClearInfo(message, "Hatalı Kullanım", [
          "Geçerli bir adet girmelisin. Adet 1-100 arasında olmalı.",
          `Kullanım: \`${prefixUsage("clear")} <adet> [@kullanıcı/id] [bot] [link] [içerik:<metin>]\``,
          `Örnek: \`${prefixUsage("clear")} 25 @Kullanıcı link\``
        ], 0xed4245);
        return;
      }

      await executeClear(message, client, input);
    }
  }
};

async function executeClear(source: ClearSource, client: LexnayClient, input: ClearInput): Promise<void> {
  const guild = source.guild;
  const channel = source.channel;
  const actor = "author" in source ? source.author : source.user;
  const actorName = sourceMemberName(source);
  const actorMember = guild ? await guild.members.fetch(actor.id).catch(() => null) : null;
  const botMember = guild ? guild.members.me ?? await guild.members.fetchMe().catch(() => null) : null;

  if (!guild || !channel || !("bulkDelete" in channel)) {
    await replyClearInfo(source, "İşlem Başarısız", ["Bu komut sadece mesaj silinebilen sunucu kanallarında kullanılabilir."], 0xed4245);
    return;
  }

  if (!botMember?.permissionsIn(channel).has(PermissionFlagsBits.ManageMessages)) {
    await replyClearInfo(source, "Yetki Hatası", ["Botun bu kanalda `Mesajları Yönet` yetkisi yok."], 0xed4245);
    return;
  }

  if (!actorMember?.permissionsIn(channel).has(PermissionFlagsBits.ManageMessages)) {
    await replyClearInfo(source, "Yetki Hatası", ["Bu işlem için bu kanalda `Mesajları Yönet` yetkisine sahip olmalısın."], 0xed4245);
    return;
  }

  if ("deferReply" in source) {
    await source.deferReply({ flags: MessageFlags.Ephemeral });
  }

  const result = await clearMessages(client, guild.id, channel, actor.id, input);
  const embed = buildClearResultEmbed(input, result, channel.id, actorName, actor.displayAvatarURL({ size: 128 }));

  if ("editReply" in source) {
    await source.editReply({ embeds: [embed] });
    return;
  }

  await channel.send({ embeds: [embed] });
}

async function clearMessages(
  client: LexnayClient,
  guildId: string,
  channel: GuildTextBasedChannel,
  actorId: string,
  input: ClearInput
): Promise<ClearResult> {
  const fetched = await channel.messages.fetch({ limit: maxBulkDeleteLimit });
  const matched = fetched
    .filter((message) => matchesClearFilter(message, input))
    .first(input.amount);
  const cutoff = Date.now() - bulkDeleteAgeLimitMs;
  const deletable = matched.filter((message) => message.createdTimestamp > cutoff && message.deletable);
  const oldCount = matched.length - deletable.length;
  const deleted = deletable.length > 0 ? await channel.bulkDelete(deletable, true) : null;
  const deletedCount = deleted?.size ?? 0;
  const caseResult = await createClearCase(guildId, channel.id, actorId, input, {
    deletedCount,
    matchedCount: matched.length,
    oldCount
  });

  if (caseResult.caseSaved && caseResult.caseId && caseResult.caseNumber && caseResult.globalCaseNumber) {
    await sendOwnerModerationLog(client, {
      caseId: caseResult.caseId,
      caseNumber: caseResult.caseNumber,
      globalCaseNumber: caseResult.globalCaseNumber,
      guildId,
      actorId,
      targetId: channel.id,
      action: "clear",
      reason: buildClearReason(input, {
        deletedCount,
        matchedCount: matched.length,
        oldCount
      }),
      durationMs: null,
      status: "completed",
      createdAt: caseResult.createdAt ?? new Date(),
      metadata: {
        channelId: channel.id,
        amount: input.amount,
        targetId: input.targetId,
        onlyBots: input.onlyBots,
        onlyLinks: input.onlyLinks,
        content: input.content,
        deletedCount,
        matchedCount: matched.length,
        oldCount
      }
    }).catch(() => null);
  }

  return {
    deletedCount,
    matchedCount: matched.length,
    oldCount,
    caseNumber: caseResult.caseNumber,
    globalCaseNumber: caseResult.globalCaseNumber,
    caseSaved: caseResult.caseSaved
  };
}

function matchesClearFilter(message: Message, input: ClearInput): boolean {
  if (message.system) {
    return false;
  }

  if (input.targetId && message.author.id !== input.targetId) {
    return false;
  }

  if (input.onlyBots && !message.author.bot) {
    return false;
  }

  if (input.onlyLinks && !hasLink(message.content)) {
    return false;
  }

  if (input.content && !message.content.toLocaleLowerCase("tr-TR").includes(input.content)) {
    return false;
  }

  return true;
}

async function createClearCase(
  guildId: string,
  channelId: string,
  actorId: string,
  input: ClearInput,
  stats: { deletedCount: number; matchedCount: number; oldCount: number }
): Promise<{
  caseId: string | null;
  caseNumber: number | null;
  globalCaseNumber: number | null;
  createdAt: Date | null;
  caseSaved: boolean;
}> {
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
    const reason = buildClearReason(input, stats);

    await db.insert(moderationCases).values({
      id: caseId,
      guildId,
      caseNumber,
      globalCaseNumber,
      type: "clear",
      targetId: channelId,
      moderatorId: actorId,
      reason,
      durationMs: null,
      status: "completed",
      createdAt: now,
      expiresAt: null,
      revokedAt: null,
      revokedBy: null,
      metadata: {
        channelId,
        amount: input.amount,
        targetId: input.targetId,
        onlyBots: input.onlyBots,
        onlyLinks: input.onlyLinks,
        content: input.content,
        ...stats
      }
    });

    await db.insert(moderationCaseLogs).values({
      id: randomUUID(),
      caseId,
      guildId,
      action: "clear",
      actorId,
      data: {
        caseNumber,
        globalCaseNumber,
        channelId,
        ...input,
        ...stats
      },
      createdAt: now
    });

    return { caseId, caseNumber, globalCaseNumber, createdAt: now, caseSaved: true };
  } catch {
    return { caseId: null, caseNumber: null, globalCaseNumber: null, createdAt: null, caseSaved: false };
  }
}

function buildClearResultEmbed(input: ClearInput, result: ClearResult, channelId: string, footerName: string, footerIconUrl: string): EmbedBuilder {
  const filters = describeFilters(input);
  const lines = [
    `${emojis.approve} Silinen Mesaj: **${result.deletedCount}**`,
    `${emojis.message} Eşleşen Mesaj: **${result.matchedCount}**`,
    `${emojis.time} Kanal: <#${channelId}>`,
    `${emojis.message} Filtreler: **${filters}**`,
    `${emojis.time} Ceza ID: **${result.caseNumber ? `#${result.caseNumber}` : "Kaydedilemedi"}**`,
    `${emojis.time} Global ID: **${result.globalCaseNumber ? `#${result.globalCaseNumber}` : "Kaydedilemedi"}**`
  ];

  if (result.oldCount > 0) {
    lines.push(`${emojis.reject} **${result.oldCount}** mesaj 14 günden eski olduğu veya silinemediği için atlandı.`);
  }

  if (!result.caseSaved) {
    lines.push("● Discord silme işlemi tamamlandı fakat sicil kaydı yazılamadı. Konsolu kontrol et.");
  }

  return new EmbedBuilder()
    .setColor(0x2ecc71)
    .setTitle(`${emojis.message} Mesaj Temizleme Tamamlandı`)
    .setDescription(lines.join("\n"))
    .setFooter({
      text: `${footerName} • ${formatDateTime(new Date())}`,
      iconURL: footerIconUrl
    });
}

async function replyClearInfo(source: ClearSource, title: string, lines: string[], color: number): Promise<void> {
  const actor = "author" in source ? source.author : source.user;
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`${color === 0xed4245 ? emojis.reject : emojis.message} ${title}`)
    .setDescription(lines.map((line) => `● ${line}`).join("\n"))
    .setFooter({
      text: `${sourceMemberName(source)} • ${formatDateTime(new Date())}`,
      iconURL: actor.displayAvatarURL({ size: 128 })
    });

  if ("reply" in source && "user" in source) {
    await source.reply({ embeds: [embed], ephemeral: true });
    return;
  }

  await source.reply({ embeds: [embed] });
}

function parsePrefixClearInput(args: string[]): ClearInput | null {
  const amount = Number(args[0]);

  if (!Number.isInteger(amount) || amount < 1 || amount > maxBulkDeleteLimit) {
    return null;
  }

  const filters = args.slice(1);
  let targetId: string | null = null;
  let onlyBots = false;
  let onlyLinks = false;
  let content: string | null = null;

  for (let index = 0; index < filters.length; index += 1) {
    const token = filters[index] ?? "";
    const normalized = token.toLocaleLowerCase("tr-TR");
    const userId = cleanUserId(token);

    if (!targetId && userId) {
      targetId = userId;
      continue;
    }

    if (normalized === "bot" || normalized === "bots") {
      onlyBots = true;
      continue;
    }

    if (normalized === "link" || normalized === "url") {
      onlyLinks = true;
      continue;
    }

    if (normalized.startsWith("içerik:") || normalized.startsWith("icerik:")) {
      content = normalizeContentFilter(token.slice(token.indexOf(":") + 1));
      continue;
    }

    if (normalized === "içerik" || normalized === "icerik") {
      content = normalizeContentFilter(filters.slice(index + 1).join(" "));
      break;
    }
  }

  return {
    amount,
    targetId,
    onlyBots,
    onlyLinks,
    content
  };
}

function buildClearReason(input: ClearInput, stats: { deletedCount: number; matchedCount: number; oldCount: number }): string {
  return [
    `${stats.deletedCount}/${input.amount} mesaj silindi`,
    `filtre: ${describeFilters(input)}`,
    stats.oldCount ? `${stats.oldCount} mesaj 14 gün sınırına takıldı` : ""
  ].filter(Boolean).join(" | ").slice(0, 512);
}

function describeFilters(input: ClearInput): string {
  const filters = [
    input.targetId ? `Kullanıcı: <@${input.targetId}>` : "",
    input.onlyBots ? "Bot mesajları" : "",
    input.onlyLinks ? "Link içeren mesajlar" : "",
    input.content ? `İçerik: ${input.content}` : ""
  ].filter(Boolean);

  return filters.length > 0 ? filters.join(", ") : "Yok";
}

function normalizeContentFilter(value: string | null): string | null {
  const normalized = value?.toLocaleLowerCase("tr-TR").trim();
  return normalized ? normalized.slice(0, 100) : null;
}

function hasLink(content: string): boolean {
  return /(https?:\/\/|discord\.gg\/|discord\.com\/invite\/|www\.)\S+/iu.test(content);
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

function sourceMemberName(source: ClearSource): string {
  return "author" in source ? source.author.username : source.user.username;
}

export default command;
