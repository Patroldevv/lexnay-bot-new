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
import { isOwner } from "./ownerOnly.js";
import { getModerationManagerRoleIds } from "./moderationActions.js";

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
  bannedAtMs: number;
  moderatorId: string | null;
};

type RawShardBanProbe = {
  guildId: string;
  guildName: string;
  guildIconUrl: string;
  banReason: string | null;
  manualAudit: ManualBanAudit | null;
};

type SingleGuildShardProbe = {
  found: boolean;
  authorized: boolean;
  banned: boolean;
  guildName: string | null;
  record: RawShardBanProbe | null;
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

  if (targetId !== ownerId && !isOwner(interaction.user.id)) {
    await interaction.reply({
      components: infoPanel("Yetki Gerekli", [
        "Başka bir kullanıcının yasaklı olduğu tüm sunucuları yalnızca bot sahipleri listeleyebilir.",
        "Tek bir sunucudaki yasak sebebini sorgulamak için o sunucuda yetkili olman ve sunucu ID belirtmen gerekir."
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
  if (userId !== viewerId && !isOwner(viewerId)) {
    return infoPanel("Yetki Gerekli", [
      "Başka bir kullanıcının yasaklı olduğu tüm sunucuları yalnızca bot sahipleri sorgulayabilir.",
      "Kendi yasak listeni görmek için kullanıcı ID alanını boş bırakabilir veya yetkili olduğun bir sunucunun ID değerini verebilirsin."
    ]);
  }

  const records = await collectBannedGuilds(client, userId);
  const totalPages = Math.max(1, Math.ceil(records.length / pageSize));
  const page = clamp(requestedPage, 0, totalPages - 1);
  const pageRecords = records.slice(page * pageSize, page * pageSize + pageSize);

  const heading = userId === viewerId ? "Yasaklı Olduğun Sunucular" : "Yasaklı Olduğu Sunucular";
  const components: Record<string, unknown>[] = [
    textDisplay(`## ${emojis.banned} ${heading}`),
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
  const trackedBanContext = await fetchTrackedBanContext(userId);
  const needsAuthCheck = userId !== viewerId && !isOwner(viewerId);
  const managerRoleIds = needsAuthCheck ? await getModerationManagerRoleIds(guildId) : [];
  const probe = await probeSingleGuildBan(client, {
    guildId,
    targetId: userId,
    viewerId,
    needsAuthCheck,
    managerRoleIds,
    hasTrackedActiveBan: trackedBanContext.activeBans.has(guildId),
    latestKnownActionMs: trackedBanContext.latestActionDates.get(guildId)?.getTime() ?? null
  });

  if (!probe.found) {
    return infoPanel("Sunucu Bulunamadı", [
      `Lexnay \`${guildId}\` ID'li sunucuda bulunmuyor.`,
      "Sunucu ID doğruysa bot bu sunucuya ekli olmayabilir."
    ]);
  }

  if (!probe.authorized) {
    return infoPanel("Yetki Gerekli", [
      `**${escapeMarkdown(probe.guildName ?? guildId)}** sunucusunda başka bir kullanıcının yasak detayını görmek için yetkin yok.`,
      "Sunucu sahibi, Yönetici, Sunucuyu Yönet, Üyeleri Yasakla iznine veya moderatör rolüne sahip olmalısın."
    ]);
  }

  if (!probe.banned || !probe.record) {
    return infoPanel("Yasak Kaydı Yok", [
      `<@${userId}> kullanıcısı **${escapeMarkdown(probe.guildName ?? guildId)}** sunucusunda yasaklı görünmüyor.`,
      "Botun yasak listesini okuma yetkisi yoksa bu kontrol yapılamayabilir."
    ]);
  }

  const record = mergeBanRecord(probe.record, trackedBanContext, 500);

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

function mergeBanRecord(
  probe: RawShardBanProbe,
  trackedBanContext: TrackedBanContext,
  maxReasonLength: number
): BannedGuildRecord {
  const caseRow = trackedBanContext.activeBans.get(probe.guildId);
  const bannedAtMs = caseRow?.createdAt.getTime() ?? probe.manualAudit?.bannedAtMs ?? null;

  return {
    guildId: probe.guildId,
    guildName: probe.guildName,
    guildIconUrl: probe.guildIconUrl,
    reason: normalizePanelText(
      caseRow?.reason ?? probe.manualAudit?.reason ?? probe.banReason ?? "Sebep belirtilmedi",
      maxReasonLength
    ),
    bannedAt: bannedAtMs !== null ? new Date(bannedAtMs) : null,
    moderatorId: caseRow?.moderatorId ?? probe.manualAudit?.moderatorId ?? null,
    caseNumber: caseRow?.caseNumber ?? null
  };
}

async function probeSingleGuildBan(
  client: LexnayClient,
  input: {
    guildId: string;
    targetId: string;
    viewerId: string;
    needsAuthCheck: boolean;
    managerRoleIds: string[];
    hasTrackedActiveBan: boolean;
    latestKnownActionMs: number | null;
  }
): Promise<SingleGuildShardProbe> {
  if (!client.shard) {
    const guild = client.guilds.cache.get(input.guildId) ?? await client.guilds.fetch(input.guildId).catch(() => null);
    if (!guild) {
      return { found: false, authorized: false, banned: false, guildName: null, record: null };
    }

    if (input.needsAuthCheck) {
      const authorized = await hasGuildBanInspectPermission(guild, input.viewerId, input.managerRoleIds);
      if (!authorized) {
        return { found: true, authorized: false, banned: false, guildName: guild.name, record: null };
      }
    }

    const ban = await fetchGuildBan(guild, input.targetId);
    if (!ban) {
      return { found: true, authorized: true, banned: false, guildName: guild.name, record: null };
    }

    const manualAudit = input.hasTrackedActiveBan
      ? null
      : await fetchManualBanAudit(
        guild,
        input.targetId,
        input.latestKnownActionMs !== null ? new Date(input.latestKnownActionMs) : undefined
      );

    return {
      found: true,
      authorized: true,
      banned: true,
      guildName: guild.name,
      record: {
        guildId: guild.id,
        guildName: guild.name,
        guildIconUrl: guild.iconURL({ size: 256 }) ?? client.user?.displayAvatarURL({ size: 256 }) ?? "https://cdn.discordapp.com/embed/avatars/0.png",
        banReason: ban.reason ?? null,
        manualAudit
      }
    };
  }

  const results = (await client.shard.broadcastEval(
    async (shardClient, context) => {
      const guild = shardClient.guilds.cache.get(context.guildId);
      if (!guild) {
        return null;
      }

      if (context.needsAuthCheck) {
        let authorized = guild.ownerId === context.viewerId;
        if (!authorized) {
          const member = guild.members.cache.get(context.viewerId) ?? await guild.members.fetch(context.viewerId).catch(() => null);
          if (member) {
            authorized =
              member.permissions.has("Administrator") ||
              member.permissions.has("ManageGuild") ||
              member.permissions.has("BanMembers") ||
              context.managerRoleIds.some((roleId: string) => member.roles.cache.has(roleId));
          }
        }

        if (!authorized) {
          return { found: true, authorized: false, banned: false, guildName: guild.name, record: null };
        }
      }

      const ban = await guild.bans.fetch(context.targetId).catch(() => null);
      if (!ban) {
        return { found: true, authorized: true, banned: false, guildName: guild.name, record: null };
      }

      let manualAudit = null;
      if (!context.hasTrackedActiveBan && guild.members.me?.permissions.has("ViewAuditLog")) {
        const auditLogs = await guild.fetchAuditLogs({
          type: context.banAuditEvent,
          limit: 50
        }).catch(() => null);
        const entry = auditLogs?.entries.find((auditEntry) => {
          const targetId = typeof auditEntry.target === "object" && auditEntry.target !== null && "id" in auditEntry.target
            ? String(auditEntry.target.id)
            : null;
          if (targetId !== context.targetId) return false;
          if (context.latestKnownActionMs === null) return true;
          return auditEntry.createdAt.getTime() >= context.latestKnownActionMs - 2_000;
        });

        if (entry) {
          manualAudit = {
            reason: entry.reason ?? null,
            bannedAtMs: entry.createdAt.getTime(),
            moderatorId: entry.executorId ?? null
          };
        }
      }

      return {
        found: true,
        authorized: true,
        banned: true,
        guildName: guild.name,
        record: {
          guildId: guild.id,
          guildName: guild.name,
          guildIconUrl: guild.iconURL({ size: 256 }) ?? shardClient.user?.displayAvatarURL({ size: 256 }) ?? "https://cdn.discordapp.com/embed/avatars/0.png",
          banReason: ban.reason ?? null,
          manualAudit
        }
      };
    },
    {
      context: {
        ...input,
        banAuditEvent: AuditLogEvent.MemberBanAdd
      }
    }
  )) as Array<SingleGuildShardProbe | null>;

  return results.find((item): item is SingleGuildShardProbe => item !== null) ?? {
    found: false,
    authorized: false,
    banned: false,
    guildName: null,
    record: null
  };
}

async function hasGuildBanInspectPermission(
  guild: Guild,
  viewerId: string,
  managerRoleIds: string[]
): Promise<boolean> {
  if (guild.ownerId === viewerId) {
    return true;
  }

  const member = guild.members.cache.get(viewerId) ?? await guild.members.fetch(viewerId).catch(() => null);
  if (!member) {
    return false;
  }

  return (
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    member.permissions.has(PermissionFlagsBits.ManageGuild) ||
    member.permissions.has(PermissionFlagsBits.BanMembers) ||
    managerRoleIds.some((roleId) => member.roles.cache.has(roleId))
  );
}

async function collectBannedGuilds(client: LexnayClient, userId: string): Promise<BannedGuildRecord[]> {
  const trackedBanContext = await fetchTrackedBanContext(userId);
  let probes: RawShardBanProbe[];

  if (!client.shard) {
    const localProbes = await Promise.all(
      client.guilds.cache.map(async (guild) => {
        const ban = await fetchGuildBan(guild, userId);
        if (!ban) {
          return null;
        }

        const hasTracked = trackedBanContext.activeBans.has(guild.id);
        const manualAudit = hasTracked
          ? null
          : await fetchManualBanAudit(guild, userId, trackedBanContext.latestActionDates.get(guild.id));

        return {
          guildId: guild.id,
          guildName: guild.name,
          guildIconUrl: guild.iconURL({ size: 256 }) ?? client.user?.displayAvatarURL({ size: 256 }) ?? "https://cdn.discordapp.com/embed/avatars/0.png",
          banReason: ban.reason ?? null,
          manualAudit
        } satisfies RawShardBanProbe;
      })
    );
    probes = localProbes.filter((probe): probe is RawShardBanProbe => probe !== null);
  } else {
    const trackedGuildIds = [...trackedBanContext.activeBans.keys()];
    const latestActionMsByGuild = Object.fromEntries(
      [...trackedBanContext.latestActionDates.entries()].map(([guildId, date]) => [guildId, date.getTime()])
    );

    const shardBatches = (await client.shard.broadcastEval(
      async (shardClient, context) => {
        const trackedSet = new Set<string>(context.trackedGuildIds);
        const matches = await Promise.all(
          shardClient.guilds.cache.map(async (guild) => {
            const ban = await guild.bans.fetch(context.userId).catch(() => null);
            if (!ban) {
              return null;
            }

            let manualAudit = null;
            if (!trackedSet.has(guild.id) && guild.members.me?.permissions.has("ViewAuditLog")) {
              const latestActionMs = context.latestActionMsByGuild[guild.id];
              const auditLogs = await guild.fetchAuditLogs({
                type: context.banAuditEvent,
                limit: 50
              }).catch(() => null);
              const entry = auditLogs?.entries.find((auditEntry) => {
                const targetId = typeof auditEntry.target === "object" && auditEntry.target !== null && "id" in auditEntry.target
                  ? String(auditEntry.target.id)
                  : null;
                if (targetId !== context.userId) return false;
                if (typeof latestActionMs !== "number") return true;
                return auditEntry.createdAt.getTime() >= latestActionMs - 2_000;
              });

              if (entry) {
                manualAudit = {
                  reason: entry.reason ?? null,
                  bannedAtMs: entry.createdAt.getTime(),
                  moderatorId: entry.executorId ?? null
                };
              }
            }

            return {
              guildId: guild.id,
              guildName: guild.name,
              guildIconUrl: guild.iconURL({ size: 256 }) ?? shardClient.user?.displayAvatarURL({ size: 256 }) ?? "https://cdn.discordapp.com/embed/avatars/0.png",
              banReason: ban.reason ?? null,
              manualAudit
            };
          })
        );

        return matches.filter((item) => item !== null);
      },
      {
        context: {
          userId,
          trackedGuildIds,
          latestActionMsByGuild,
          banAuditEvent: AuditLogEvent.MemberBanAdd
        }
      }
    )) as RawShardBanProbe[][];

    probes = shardBatches.flat();
  }

  return probes
    .map((probe) => mergeBanRecord(probe, trackedBanContext, 180))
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
      reason: entry.reason ?? null,
      bannedAtMs: entry.createdAt.getTime(),
      moderatorId: entry.executorId ?? null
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
