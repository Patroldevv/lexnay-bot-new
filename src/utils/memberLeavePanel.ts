import { clip } from "./text.js";
import {
  ButtonStyle,
  MessageFlags,
  type ButtonInteraction,
  type StringSelectMenuInteraction
} from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { emojiler, emojiMention, emojiObject, type LexnayEmoji } from "../emojiler.js";
import {
  componentsV2Flags,
  container,
  infoPanel,
  section,
  textDisplay,
  thumbnail
} from "./componentsV2.js";
import {
  queryGuildLeaveList,
  queryUserLeaveHistory,
  type LeaveFilter,
  type MemberLeaveReasonType,
  type MemberLeaveViewRecord
} from "./memberLeaveService.js";

const customIdPrefix = "lexnay-nl";
const userPageSize = 3;
const listPageSize = 4;

const emojis = {
  approve: emojiMention(emojiler.common.approve),
  banned: emojiMention(emojiler.common.reject),
  warning: emojiMention(emojiler.protection.warning),
  left: emojiMention(emojiler.common.medium),
  unknown: emojiMention(emojiler.common.message),
  list: emojiMention(emojiler.common.list),
  refresh: emojiMention(emojiler.common.refresh),
  time: emojiMention(emojiler.common.time),
  user: emojiMention(emojiler.common.user)
} as const;

const filterCodeMap: Record<LeaveFilter, string> = {
  all: "a",
  kicked: "k",
  banned: "b",
  left: "f",
  unknown: "u"
};

const codeToFilterMap: Record<string, LeaveFilter> = {
  a: "all",
  k: "kicked",
  b: "banned",
  f: "left",
  u: "unknown"
};

export function isMemberLeaveComponent(customId: string): boolean {
  return customId.startsWith(`${customIdPrefix}:`);
}

export function reasonTypeLabel(reasonType: MemberLeaveReasonType): string {
  switch (reasonType) {
    case "banned":
      return "Yasaklandı";
    case "kicked":
      return "Atıldı";
    case "left":
      return "Kendi ayrıldı";
    case "unknown":
    default:
      return "Bilinmiyor";
  }
}

function reasonTypeBadge(reasonType: MemberLeaveReasonType): string {
  switch (reasonType) {
    case "banned":
      return `${emojis.banned} **Yasaklandı**`;
    case "kicked":
      return `${emojis.warning} **Atıldı**`;
    case "left":
      return `${emojis.left} **Kendi ayrıldı**`;
    case "unknown":
    default:
      return `${emojis.unknown} **Bilinmiyor**`;
  }
}

function filterLabel(filter: LeaveFilter): string {
  return filter === "all" ? "Tümü" : reasonTypeLabel(filter);
}

function encodeCustomId(
  action: "p" | "r" | "f" | "d" | "n",
  ownerId: string,
  guildId: string,
  targetId: string | null,
  filter: LeaveFilter,
  page: number
): string {
  const safeTarget = targetId ?? "0";
  const filterCode = filterCodeMap[filter] ?? "a";
  return `${customIdPrefix}:${action}:${ownerId}:${guildId}:${safeTarget}:${filterCode}:${Math.max(0, page)}`;
}

export async function handleMemberLeaveComponent(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  client: LexnayClient
): Promise<void> {
  const parts = interaction.customId.split(":");
  const [, action, ownerId, guildId, rawTargetId, filterCode, pageRaw] = parts;

  if (!action || !ownerId || !guildId || !rawTargetId) {
    await interaction.deferUpdate().catch(() => null);
    return;
  }

  if (interaction.user.id !== ownerId) {
    await interaction.reply({
      components: infoPanel("Panel Sana Ait Değil", [
        "Bu paneli sadece komutu kullanan kişi yönetebilir.",
        "Kendi sorgunu başlatmak için `/neden-aramızda-değil` veya `/neden` komutunu kullan."
      ]) as never,
      flags: MessageFlags.Ephemeral | componentsV2Flags
    });
    return;
  }

  if (action === "d") {
    await interaction.deleteReply().catch(async () => {
      const deleted = await interaction.message.delete().then(() => true).catch(() => false);
      if (!deleted) {
        await interaction.update({
          components: infoPanel("Panel Kapatıldı", ["Neden aramızda değil paneli kapatıldı."]) as never,
          flags: componentsV2Flags
        }).catch(() => null);
      }
    });
    return;
  }

  const targetId = rawTargetId === "0" ? null : rawTargetId;
  const page = Math.max(0, Number.parseInt(pageRaw ?? "0", 10) || 0);
  let filter: LeaveFilter = codeToFilterMap[filterCode ?? "a"] ?? "all";

  if (action === "f" && interaction.isStringSelectMenu()) {
    const selected = interaction.values[0];
    if (selected === "all" || selected === "kicked" || selected === "banned" || selected === "left" || selected === "unknown") {
      filter = selected;
    }
  }

  const components = targetId
    ? await buildUserLeavePanel(client, {
      guildId,
      targetId,
      viewerId: interaction.user.id,
      page: action === "p" || action === "r" ? page : 0
    })
    : await buildGuildLeaveListPanel(client, {
      guildId,
      viewerId: interaction.user.id,
      filter,
      page: action === "f" ? 0 : page
    });

  await interaction.update({
    components: components as never,
    flags: componentsV2Flags
  });
}

export async function buildUserLeavePanel(
  client: LexnayClient,
  input: { guildId: string; targetId: string; viewerId: string; page?: number }
): Promise<Record<string, unknown>[]> {
  const requestedPage = Math.max(0, input.page ?? 0);
  const result = await queryUserLeaveHistory(client, {
    guildId: input.guildId,
    targetId: input.targetId,
    viewerId: input.viewerId,
    page: requestedPage,
    pageSize: userPageSize
  });

  if (!result.foundGuild) {
    return infoPanel("Sunucu Bulunamadı", [
      `Lexnay \`${input.guildId}\` ID'li sunucuda bulunmuyor.`,
      "Sunucu ID doğruysa bot bu sunucuya ekli olmayabilir."
    ]);
  }

  if (!result.authorized) {
    return infoPanel("Yetki Gerekli", [
      `**${escapeMarkdown(result.guildName ?? input.guildId)}** sunucusunda başka bir kullanıcının ayrılma bilgisini görmek için yetkin yok.`,
      "Yalnızca kendi bilginizi sorgulayabilir veya sunucu moderatör/yönetici yetkisiyle diğer üyeleri inceleyebilirsin."
    ]);
  }

  const guildName = escapeMarkdown(result.guildName ?? input.guildId);
  const totalPages = Math.max(1, Math.ceil(result.totalRecords / userPageSize));
  const page = Math.min(requestedPage, totalPages - 1);
  const latestRecord = result.records[0] ?? result.fallbackRecord;
  const currentStatusText = result.isCurrentlyInGuild
    ? `${emojis.approve} **Şu an sunucuda bulunuyor**`
    : latestRecord
      ? reasonTypeBadge(latestRecord.reasonType)
      : `${emojis.unknown} **Bilinmiyor**`;

  const headerLines = [
    `● Sunucu: **${guildName}** (\`${result.guildId}\`)`,
    `● Sorgulanan Kullanıcı: <@${result.targetId}>${result.targetTag ? ` (${escapeMarkdown(result.targetTag)})` : ""}`,
    `● Güncel Durum: ${currentStatusText}`,
    `● Kayıtlı Ayrılma Sayısı: **${result.totalRecords}**`
  ];

  const components: Record<string, unknown>[] = [
    textDisplay(`## ${emojis.user} Neden Aramızda Değil?`),
    section(
      thumbnail(result.targetAvatarUrl, `${result.targetTag ?? result.targetId} profil görseli`),
      textDisplay(headerLines.join("\n"))
    )
  ];

  if (result.isCurrentlyInGuild) {
    const joinedLine = result.currentMemberJoinedAt
      ? `● Güncel Katılım: <t:${Math.floor(result.currentMemberJoinedAt.getTime() / 1000)}:F>`
      : "● Güncel Katılım: Bilinmiyor";

    components.push(
      separator(),
      textDisplay([
        `### ${emojis.approve} Kullanıcı Hâlâ Sunucuda`,
        `● <@${result.targetId}> şu anda **${guildName}** sunucusunda yer alıyor.`,
        joinedLine,
        ...(result.totalRecords === 0
          ? ["● Geçmişe dönük herhangi bir ayrılma kaydı bulunmuyor."]
          : [`● Aşağıda bu sunucudan daha önce ayrıldığı **${result.totalRecords}** kayıt listeleniyor (Sayfa **${page + 1}/${totalPages}**).`])
      ].join("\n"))
    );
  }

  if (result.records.length > 0) {
    for (const record of result.records) {
      components.push(separator(), textDisplay(formatDetailedLeaveRecord(record)));
    }
  } else if (result.fallbackRecord) {
    components.push(
      separator(),
      textDisplay([
        formatDetailedLeaveRecord(result.fallbackRecord),
        "● Kaynak: Geçmiş denetim / moderasyon kaydından doğrulandı."
      ].join("\n"))
    );
  } else if (!result.isCurrentlyInGuild) {
    const reasonHint = !result.hasAuditPermission
      ? "Botun `Denetim Kaydını Görüntüle` yetkisi bulunmadığı için ayrılma sebebi doğrulanamıyor."
      : "Kullanıcı bu sistem aktif edilmeden önce, bot çevrimdışıyken veya denetim kaydı penceresi dışında ayrılmış olabilir.";

    components.push(
      separator(),
      textDisplay([
        `### ${emojis.unknown} Ayrılma Sebebi Bilinmiyor`,
        `● <@${result.targetId}> şu anda sunucuda bulunmuyor.`,
        `● Durum: ${emojis.unknown} **Bilinmiyor**`,
        `● Açıklama: ${reasonHint}`
      ].join("\n"))
    );
  }

  components.push(separator());

  if (totalPages > 1) {
    components.push(
      buttonRow(
        button(
          "Önceki",
          encodeCustomId("p", input.viewerId, input.guildId, input.targetId, "all", page - 1),
          ButtonStyle.Secondary,
          emojiler.common.list,
          page <= 0
        ),
        button(
          `${page + 1}/${totalPages}`,
          encodeCustomId("n", input.viewerId, input.guildId, input.targetId, "all", page),
          ButtonStyle.Secondary,
          emojiler.common.time,
          true
        ),
        button(
          "Sonraki",
          encodeCustomId("p", input.viewerId, input.guildId, input.targetId, "all", page + 1),
          ButtonStyle.Secondary,
          emojiler.common.list,
          page >= totalPages - 1
        )
      )
    );
  }

  components.push(
    buttonRow(
      button(
        "Paneli Yenile",
        encodeCustomId("r", input.viewerId, input.guildId, input.targetId, "all", page),
        ButtonStyle.Secondary,
        emojiler.common.refresh
      ),
      button(
        "Sil",
        encodeCustomId("d", input.viewerId, input.guildId, input.targetId, "all", page),
        ButtonStyle.Danger,
        emojiler.common.reject
      )
    ),
    textDisplay(`-# Komutu kullanan: <@${input.viewerId}>`)
  );

  return [container(...components)];
}

export async function buildGuildLeaveListPanel(
  client: LexnayClient,
  input: { guildId: string; viewerId: string; filter?: LeaveFilter; page?: number }
): Promise<Record<string, unknown>[]> {
  const filter: LeaveFilter = input.filter ?? "all";
  const requestedPage = Math.max(0, input.page ?? 0);
  const result = await queryGuildLeaveList(client, {
    guildId: input.guildId,
    viewerId: input.viewerId,
    filter,
    page: requestedPage,
    pageSize: listPageSize
  });

  if (!result.foundGuild) {
    return infoPanel("Sunucu Bulunamadı", [
      `Lexnay \`${input.guildId}\` ID'li sunucuda bulunmuyor.`,
      "Sunucu ID doğruysa bot bu sunucuya ekli olmayabilir."
    ]);
  }

  if (!result.authorized) {
    return infoPanel("Yetki Gerekli", [
      `**${escapeMarkdown(result.guildName ?? input.guildId)}** sunucusunun genel ayrılma kayıtlarını görmek için moderasyon veya yönetim yetkisine sahip olmalısın.`,
      "Kendi geçmiş ayrılma bilgini görmek için `kullanıcı` / `kullanıcı-id` alanına kendini yazabilirsin."
    ]);
  }

  const guildName = escapeMarkdown(result.guildName ?? input.guildId);
  const totalPages = Math.max(1, Math.ceil(result.total / listPageSize));
  const page = Math.min(requestedPage, totalPages - 1);

  const summaryLines = [
    `● Sunucu: **${guildName}** (\`${result.guildId}\`)`,
    `● Toplam Kayıt: **${result.counts.all}** • Atıldı: **${result.counts.kicked}** • Yasaklandı: **${result.counts.banned}** • Kendi Ayrıldı: **${result.counts.left}** • Bilinmiyor: **${result.counts.unknown}**`,
    `● Filtre: **${filterLabel(filter)}** • Sayfa: **${page + 1}/${totalPages}**`
  ];

  if (!result.hasAuditPermission) {
    summaryLines.push(`● ${emojis.warning} Uyarı: Botun \`Denetim Kaydını Görüntüle\` yetkisi yoksa yeni çıkışlar **Bilinmiyor** olarak kaydedilir.`);
  }

  const components: Record<string, unknown>[] = [
    textDisplay(`## ${emojis.list} Neden Aramızda Değil? — Sunucu Kayıtları`),
    section(
      thumbnail(result.guildIconUrl, `${result.guildName ?? result.guildId} sunucu görseli`),
      textDisplay(summaryLines.join("\n"))
    ),
    separator(),
    buildFilterSelectRow(input.viewerId, input.guildId, filter, result.counts)
  ];

  if (result.records.length === 0) {
    components.push(
      separator(),
      textDisplay([
        "### Kayıt Bulunamadı",
        filter === "all"
          ? "● Bu sunucu için henüz kaydedilmiş üye ayrılma verisi yok."
          : `● **${filterLabel(filter)}** filtresine uyan ayrılma kaydı bulunmuyor.`,
        "● Yeni bir kullanıcı sunucudan ayrıldığında sebebi otomatik kaydedilir."
      ].join("\n"))
    );
  } else {
    for (const record of result.records) {
      components.push(separator(), textDisplay(formatCompactLeaveRecord(record)));
    }
  }

  components.push(
    separator(),
    buttonRow(
      button(
        "Önceki",
        encodeCustomId("p", input.viewerId, input.guildId, null, filter, page - 1),
        ButtonStyle.Secondary,
        emojiler.common.list,
        page <= 0
      ),
      button(
        `${page + 1}/${totalPages}`,
        encodeCustomId("n", input.viewerId, input.guildId, null, filter, page),
        ButtonStyle.Secondary,
        emojiler.common.time,
        true
      ),
      button(
        "Sonraki",
        encodeCustomId("p", input.viewerId, input.guildId, null, filter, page + 1),
        ButtonStyle.Secondary,
        emojiler.common.list,
        page >= totalPages - 1
      )
    ),
    buttonRow(
      button(
        "Paneli Yenile",
        encodeCustomId("r", input.viewerId, input.guildId, null, filter, page),
        ButtonStyle.Secondary,
        emojiler.common.refresh
      ),
      button(
        "Sil",
        encodeCustomId("d", input.viewerId, input.guildId, null, filter, page),
        ButtonStyle.Danger,
        emojiler.common.reject
      )
    ),
    textDisplay(`-# Komutu kullanan: <@${input.viewerId}>`)
  );

  return [container(...components)];
}

function buildFilterSelectRow(
  viewerId: string,
  guildId: string,
  activeFilter: LeaveFilter,
  counts: { all: number; kicked: number; banned: number; left: number; unknown: number }
): Record<string, unknown> {
  const options = [
    {
      label: `Tümü (${counts.all})`,
      value: "all",
      description: "Tüm ayrılma kayıtlarını gösterir.",
      default: activeFilter === "all",
      emoji: emojiObject(emojiler.common.list)
    },
    {
      label: `Yasaklananlar (${counts.banned})`,
      value: "banned",
      description: "Sunucudan yasaklanarak ayrılanlar.",
      default: activeFilter === "banned",
      emoji: emojiObject(emojiler.common.reject)
    },
    {
      label: `Atılanlar (${counts.kicked})`,
      value: "kicked",
      description: "Yetkili tarafından sunucudan atılanlar.",
      default: activeFilter === "kicked",
      emoji: emojiObject(emojiler.protection.warning)
    },
    {
      label: `Kendi Ayrılanlar (${counts.left})`,
      value: "left",
      description: "Sunucudan kendi isteğiyle ayrılanlar.",
      default: activeFilter === "left",
      emoji: emojiObject(emojiler.common.medium)
    },
    {
      label: `Bilinmiyor (${counts.unknown})`,
      value: "unknown",
      description: "Sebebi yetki veya kayıt eksikliği nedeniyle bilinmeyenler.",
      default: activeFilter === "unknown",
      emoji: emojiObject(emojiler.common.message)
    }
  ];

  return {
    type: 1,
    components: [
      {
        type: 3,
        custom_id: encodeCustomId("f", viewerId, guildId, null, activeFilter, 0),
        placeholder: "Ayrılma sebebine göre filtrele",
        min_values: 1,
        max_values: 1,
        options
      }
    ]
  };
}

function defaultExplanationForRecord(record: MemberLeaveViewRecord): string {
  if (record.reason) {
    return record.reason;
  }

  switch (record.reasonType) {
    case "left":
      return "Kullanıcı sunucudan kendi isteğiyle ayrıldı.";
    case "kicked":
      return "Yetkili tarafından atıldı (sebep belirtilmedi).";
    case "banned":
      return "Sunucudan yasaklandı (sebep belirtilmedi).";
    case "unknown":
    default:
      return record.hasAuditPermission
        ? "Ayrılma sebebi doğrulanamadı."
        : "Denetim kaydını görüntüleme izni olmadığı için sebep belirlenemedi.";
  }
}

function formatDetailedLeaveRecord(record: MemberLeaveViewRecord): string {
  const leftTs = Math.floor(record.leftAt.getTime() / 1000);
  const lines = [
    `### ${reasonTypeBadge(record.reasonType)}`,
    `● Ayrılma Tarihi: <t:${leftTs}:F> (<t:${leftTs}:R>)`
  ];

  if (record.joinedAt) {
    const joinTs = Math.floor(record.joinedAt.getTime() / 1000);
    lines.push(`● Katılım Tarihi: <t:${joinTs}:F>`);
  }

  if (record.reasonType === "kicked" || record.reasonType === "banned" || record.moderatorId) {
    lines.push(`● Yetkili: ${record.moderatorId ? `<@${record.moderatorId}>` : "Bilinmiyor"}`);
  }

  lines.push(`● Sebep: **${escapeMarkdown(normalizePanelText(defaultExplanationForRecord(record), 320))}**`);

  if (record.caseNumber) {
    lines.push(`● Ceza Kaydı: **#${record.caseNumber}**`);
  }

  return lines.join("\n");
}

function formatCompactLeaveRecord(record: MemberLeaveViewRecord): string {
  const leftTs = Math.floor(record.leftAt.getTime() / 1000);
  const tagText = record.userTag ? ` (${escapeMarkdown(record.userTag)})` : "";
  const extraParts: string[] = [`<t:${leftTs}:R>`];

  if (record.moderatorId) {
    extraParts.push(`Yetkili: <@${record.moderatorId}>`);
  }

  if (record.caseNumber) {
    extraParts.push(`Ceza #${record.caseNumber}`);
  }

  const reasonText = normalizePanelText(defaultExplanationForRecord(record), 140);

  return [
    `${reasonTypeBadge(record.reasonType)} • <@${record.userId}>${tagText}`,
    `● ${extraParts.join(" • ")}`,
    `● Sebep: **${escapeMarkdown(reasonText)}**`
  ].join("\n");
}

function button(
  label: string,
  customId: string,
  style: ButtonStyle,
  emoji: LexnayEmoji,
  disabled = false
): Record<string, unknown> {
  return {
    type: 2,
    style,
    label,
    custom_id: customId,
    emoji: emojiObject(emoji),
    disabled
  };
}

function buttonRow(...components: Record<string, unknown>[]): Record<string, unknown> {
  return {
    type: 1,
    components
  };
}

function separator(): Record<string, unknown> {
  return {
    type: 14,
    divider: true,
    spacing: 1
  };
}

function normalizePanelText(value: string, maxLength: number): string {
  const normalized = value.replace(/\s+/g, " ").trim() || "Sebep belirtilmedi";

  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${clip(normalized, maxLength - 3)}...`;
}

function escapeMarkdown(value: string): string {
  return value.replace(/([\\`*_~|>])/g, "\\$1");
}
