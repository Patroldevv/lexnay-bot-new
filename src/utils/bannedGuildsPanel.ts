import { desc, eq } from "drizzle-orm";
import {
  AuditLogEvent,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type Guild
} from "discord.js";
import { db } from "../database/index.js";
import { moderationCases } from "../database/schema/index.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { componentsV2Flags, container, infoPanel, section, textDisplay, thumbnail } from "./componentsV2.js";
import { emojiler, emojiMention } from "../emojiler.js";

const customIdPrefix = "lexnay-banned-guilds";
const pageSize = 2;

const emojis = {
  banned: emojiMention(emojiler.bannedGuilds.banned),
  user: emojiMention(emojiler.bannedGuilds.user),
  time: emojiMention(emojiler.bannedGuilds.time),
  message: emojiMention(emojiler.bannedGuilds.message),
  list: emojiMention(emojiler.bannedGuilds.list)
} as const;

type ModerationCaseRow = typeof moderationCases.$inferSelect;

type BannedGuildRecord = {
  guildId: string;
  guildName: string;
  guildIconUrl: string;
  reason: string;
  bannedAt: Date | null;
  moderatorId: string | null;
  caseNumber: number | null;
};

type TrackedBanContext = {
  activeBans: Map<string, ModerationCaseRow>;
  latestActionDates: Map<string, Date>;
};

type ManualBanAudit = {
  reason: string | null;
  bannedAt: Date;
  moderatorId: string | null;
};

export function isBannedGuildsComponent(customId: string): boolean {
  return customId.startsWith(`${customIdPrefix}:`);
}

export async function handleBannedGuildsComponent(
  interaction: ButtonInteraction,
  client: LexnayClient
): Promise<void> {
  const [, action, ownerId, targetId, pageRaw] = interaction.customId.split(":");

  if (!action || !ownerId || !targetId) {
    await interaction.deferUpdate().catch(() => null);
    return;
  }

  if (interaction.user.id !== ownerId) {
    await interaction.reply({
      components: infoPanel("Panel Sana Ait Değil", [
        "Bu paneli sadece komutu kullanan kişi yönetebilir.",
        "Kendi yasaklı sunucu panelini açmak için `/neden yasaklandım` komutunu kullan."
      ]) as never,
      flags: MessageFlags.Ephemeral | componentsV2Flags
    });
    return;
  }

  if (action === "delete") {
    await interaction.deleteReply().catch(async () => {
      await interaction.update({
        components: infoPanel("Panel Kapatıldı", ["Yasaklı sunucu paneli kapatıldı."]) as never,
        flags: componentsV2Flags
      });
    });
    return;
  }

  const page = Math.max(0, Number.parseInt(pageRaw ?? "0", 10) || 0);

  if (action === "page" || action === "refresh") {
    const components = await buildBannedGuildsPanel(client, targetId, page, ownerId);
    await interaction.update({
      components: components as never,
      flags: componentsV2Flags
    });
    return;
  }

  await interaction.deferUpdate().catch(() => null);
}

export async function buildBannedGuildsPanel(
  client: LexnayClient,
  userId: string,
  requestedPage = 0,
  viewerId = userId
): Promise<Record<string, unknown>[]> {
  const records = await collectBannedGuilds(client, userId);
  const totalPages = Math.max(1, Math.ceil(records.length / pageSize));
  const page = clamp(requestedPage, 0, totalPages - 1);
  const pageRecords = records.slice(page * pageSize, page * pageSize + pageSize);

  const components: Record<string, unknown>[] = [
    textDisplay(`## ${emojis.banned} Yasaklı Olduğun Sunucular`),
    textDisplay([
      `● ${emojis.user} Sorgulanan Kullanıcı: <@${userId}>`,
      `● ${emojis.user} Panel Sahibi: <@${viewerId}>`,
      `● ${emojis.list} Toplam Yasaklı Sunucu: **${records.length}**`,
      `● Sayfa: **${page + 1}/${totalPages}**`
    ].join("\n"))
  ];

  if (pageRecords.length === 0) {
    components.push(
      separator(),
      textDisplay([
        "### Kayıt Bulunamadı",
        "● Botun görebildiği sunucularda aktif ban kaydın bulunmuyor.",
        "● Yasak listesini okuma yetkisi olmayan sunucular bu panele dahil edilemez."
      ].join("\n"))
    );
  } else {
    for (const record of pageRecords) {
      components.push(separator(), buildGuildSection(record));
    }
  }

  components.push(
    separator(),
    buttonRow(
      button("Önceki", pageCustomId(viewerId, userId, page - 1), ButtonStyle.Secondary, emojis.list, page <= 0),
      button(`${page + 1}/${totalPages}`, noopCustomId(viewerId, userId), ButtonStyle.Secondary, emojis.time, true),
      button("Sonraki", pageCustomId(viewerId, userId, page + 1), ButtonStyle.Secondary, emojis.list, page >= totalPages - 1)
    ),
    buttonRow(
      button("Paneli Yenile", refreshCustomId(viewerId, userId, page), ButtonStyle.Secondary, emojis.message),
      button("Sil", deleteCustomId(viewerId, userId), ButtonStyle.Danger, emojis.banned)
    ),
    textDisplay(`- Komutu kullanan: <@${viewerId}>`)
  );

  return [container(...components)];
}

export async function buildBannedGuildReasonPanel(
  client: LexnayClient,
  userId: string,
  guildId: string,
  viewerId = userId
): Promise<Record<string, unknown>[]> {
  const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) {
    return infoPanel("Sunucu Bulunamadı", [
      `Lexnay \`${guildId}\` ID'li sunucuda bulunmuyor.`,
      "Sunucu ID doğruysa bot bu sunucuya ekli olmayabilir."
    ]);
  }

  const ban = await fetchGuildBan(guild, userId);
  if (!ban) {
    return infoPanel("Yasak Kaydı Yok", [
      `<@${userId}> kullanıcısı **${guild.name}** sunucusunda yasaklı görünmüyor.`,
      "Botun yasak listesini okuma yetkisi yoksa bu kontrol yapılamayabilir."
    ]);
  }

  const trackedBanContext = await fetchTrackedBanContext(userId);
  const caseRow = trackedBanContext.activeBans.get(guild.id);
  const manualAudit = caseRow ? null : await fetchManualBanAudit(guild, userId, trackedBanContext.latestActionDates.get(guild.id));
  const record: BannedGuildRecord = {
    guildId: guild.id,
    guildName: guild.name,
    guildIconUrl: guild.iconURL({ size: 256 }) ?? client.user?.displayAvatarURL({ size: 256 }) ?? "https://cdn.discordapp.com/embed/avatars/0.png",
    reason: normalizePanelText(caseRow?.reason ?? manualAudit?.reason ?? ban.reason ?? "Sebep belirtilmedi", 500),
    bannedAt: caseRow?.createdAt ?? manualAudit?.bannedAt ?? null,
    moderatorId: caseRow?.moderatorId ?? manualAudit?.moderatorId ?? null,
    caseNumber: caseRow?.caseNumber ?? null
  };

  return [
    container(
      textDisplay(`## ${emojis.banned} Neden Yasaklandım?`),
      textDisplay([
        `● ${emojis.user} Sorgulanan Kullanıcı: <@${userId}>`,
        `● ${emojis.user} Panel Sahibi: <@${viewerId}>`
      ].join("\n")),
      separator(),
      buildGuildSection(record),
      separator(),
      textDisplay(`- Komutu kullanan: <@${viewerId}>`)
    )
  ];
}

async function collectBannedGuilds(client: LexnayClient, userId: string): Promise<BannedGuildRecord[]> {
  const trackedBanContext = await fetchTrackedBanContext(userId);
  const records = await Promise.all(
    client.guilds.cache.map(async (guild) => {
      const ban = await fetchGuildBan(guild, userId);

      if (!ban) {
        return null;
      }

      const caseRow = trackedBanContext.activeBans.get(guild.id);
      const manualAudit = caseRow ? null : await fetchManualBanAudit(guild, userId, trackedBanContext.latestActionDates.get(guild.id));

      return {
        guildId: guild.id,
        guildName: guild.name,
        guildIconUrl: guild.iconURL({ size: 256 }) ?? client.user?.displayAvatarURL({ size: 256 }) ?? "https://cdn.discordapp.com/embed/avatars/0.png",
        reason: normalizePanelText(caseRow?.reason ?? manualAudit?.reason ?? ban.reason ?? "Sebep belirtilmedi", 180),
        bannedAt: caseRow?.createdAt ?? manualAudit?.bannedAt ?? null,
        moderatorId: caseRow?.moderatorId ?? manualAudit?.moderatorId ?? null,
        caseNumber: caseRow?.caseNumber ?? null
      } satisfies BannedGuildRecord;
    })
  );

  return records
    .filter((record): record is BannedGuildRecord => record !== null)
    .sort((left, right) => {
      const rightTime = right.bannedAt?.getTime() ?? 0;
      const leftTime = left.bannedAt?.getTime() ?? 0;

      if (rightTime !== leftTime) {
        return rightTime - leftTime;
      }

      return left.guildName.localeCompare(right.guildName, "tr");
    });
}

async function fetchTrackedBanContext(userId: string): Promise<TrackedBanContext> {
  const rows = await db
    .select()
    .from(moderationCases)
    .where(eq(moderationCases.targetId, userId))
    .orderBy(desc(moderationCases.createdAt));

  const latestActions = new Map<string, ModerationCaseRow>();
  const activeBans = new Map<string, ModerationCaseRow>();
  const latestActionDates = new Map<string, Date>();

  for (const row of rows) {
    if (row.type !== "ban" && row.type !== "unban") {
      continue;
    }

    if (latestActions.has(row.guildId)) {
      continue;
    }

    latestActions.set(row.guildId, row);
    latestActionDates.set(row.guildId, row.createdAt);

    if (row.type === "ban" && row.status === "active") {
      activeBans.set(row.guildId, row);
    }
  }

  return {
    activeBans,
    latestActionDates
  };
}

async function fetchGuildBan(guild: Guild, userId: string) {
  try {
    return await guild.bans.fetch(userId);
  } catch {
    return null;
  }
}

async function fetchManualBanAudit(guild: Guild, userId: string, latestKnownActionDate?: Date): Promise<ManualBanAudit | null> {
  if (!guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) {
    return null;
  }

  try {
    const auditLogs = await guild.fetchAuditLogs({
      type: AuditLogEvent.MemberBanAdd,
      limit: 50
    });

    const entry = auditLogs.entries.find((auditEntry) => {
      const targetId = typeof auditEntry.target === "object" && auditEntry.target !== null && "id" in auditEntry.target
        ? String(auditEntry.target.id)
        : null;

      if (targetId !== userId) {
        return false;
      }

      if (!latestKnownActionDate) {
        return true;
      }

      return auditEntry.createdAt.getTime() >= latestKnownActionDate.getTime() - 2_000;
    });

    if (!entry) {
      return null;
    }

    return {
      reason: entry.reason,
      bannedAt: entry.createdAt,
      moderatorId: entry.executorId
    };
  } catch {
    return null;
  }
}

function buildGuildSection(record: BannedGuildRecord): Record<string, unknown> {
  const bannedAt = record.bannedAt ? `<t:${Math.floor(record.bannedAt.getTime() / 1000)}:F>` : "Bilinmiyor";
  const moderator = record.moderatorId ? `<@${record.moderatorId}>` : "Bilinmiyor";
  const caseNumber = record.caseNumber ? `\n● Ceza Kaydı: **#${record.caseNumber}**` : "";

  return section(
    thumbnail(record.guildIconUrl, `${record.guildName} sunucu görseli`),
    textDisplay([
      `### ${escapeMarkdown(record.guildName)}`,
      `● Sunucu ID: \`${record.guildId}\``,
      `● Yasaklanma Sebebi: **${escapeMarkdown(record.reason)}**`,
      `● Yasaklanma Tarihi: ${bannedAt}`,
      `● Yasaklayan Yetkili: ${moderator}${caseNumber}`
    ].join("\n"))
  );
}

function button(
  label: string,
  customId: string,
  style: ButtonStyle,
  emoji?: string,
  disabled = false
): Record<string, unknown> {
  return {
    type: 2,
    style,
    label,
    custom_id: customId,
    emoji: emoji ? parseEmoji(emoji) : undefined,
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

function pageCustomId(ownerId: string, targetId: string, page: number): string {
  return `${customIdPrefix}:page:${ownerId}:${targetId}:${Math.max(0, page)}`;
}

function refreshCustomId(ownerId: string, targetId: string, page: number): string {
  return `${customIdPrefix}:refresh:${ownerId}:${targetId}:${Math.max(0, page)}`;
}

function deleteCustomId(ownerId: string, targetId: string): string {
  return `${customIdPrefix}:delete:${ownerId}:${targetId}:0`;
}

function noopCustomId(ownerId: string, targetId: string): string {
  return `${customIdPrefix}:noop:${ownerId}:${targetId}:0`;
}

function parseEmoji(raw: string): { id: string; name: string } | undefined {
  const match = /^<a?:([^:]+):(\d+)>$/.exec(raw);

  if (!match) {
    return undefined;
  }

  return {
    name: match[1] ?? "emoji",
    id: match[2] ?? ""
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizePanelText(value: string, maxLength: number): string {
  const normalized = value.replace(/\s+/g, " ").trim() || "Sebep belirtilmedi";

  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength - 3)}...`;
}

function escapeMarkdown(value: string): string {
  return value.replace(/([\\`*_~|>])/g, "\\$1");
}
