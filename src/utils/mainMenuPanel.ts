import { inviteUrl as buildInviteUrl } from "./invite.js";
import { showHelpPanel } from "./helpPanel.js";
import os from "node:os";
import { getHeapStatistics } from "node:v8";
import {
  ButtonStyle,
  EmbedBuilder,
  version as discordJsVersion,
  type ButtonInteraction,
  type StringSelectMenuInteraction
} from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { componentsV2Flags, container, textDisplay } from "./componentsV2.js";
import { prefixUsage, slashUsage } from "./commandUsage.js";
import { config } from "../config.js";
import {
  isMainMenuComponent,
  isMainMenuPage,
  mainMenuRows,
  readMainMenuAction,
  type MainMenuPage
} from "./navigationMenu.js";
import { emojiler, emojiMention } from "../emojiler.js";

export { isMainMenuComponent };
import { buildShardPanel } from "./shardPanel.js";

const cpuEmoji = emojiler.bot.cpu;
const botEmoji = emojiler.bot.icon;
const listEmoji = emojiler.common.list;
const activeEmoji = emojiler.common.active;
const offlineEmoji = emojiler.bot.offline;
const idleEmoji = emojiler.bot.idle;
const dndEmoji = emojiler.bot.dnd;
const userEmoji = emojiler.common.user;
const uptimeEmoji = emojiler.common.time;

type PresenceCounts = {
  online: number;
  idle: number;
  dnd: number;
  offline: number;
};

export interface MainMenuMessagePayload {
  embeds?: EmbedBuilder[];
  components: Record<string, unknown>[];
  flags?: number;
}

export async function buildMainMenuPanel(
  client: LexnayClient,
  page: MainMenuPage,
  ownerId: string,
  guildShardId = client.guilds.cache.first()?.shardId ?? 0
): Promise<Record<string, unknown>[]> {
  return (await buildMainMenuMessage(client, page, ownerId, guildShardId)).components;
}

export async function buildMainMenuMessage(
  client: LexnayClient,
  page: MainMenuPage,
  ownerId: string,
  guildShardId = client.guilds.cache.first()?.shardId ?? 0
): Promise<MainMenuMessagePayload> {
  if (page === "shard") {
    return {
      embeds: [],
      components: await buildShardPanel(client, guildShardId, undefined, undefined, ownerId),
      flags: componentsV2Flags
    };
  }

  if (page === "bot") {
    return buildBotStatsMessage(client, ownerId);
  }

  const lines = panelLines(page, client);

  return {
    embeds: [],
    components: [
      container(
        textDisplay(lines.join("\n")),
        ...mainMenuRows(page, ownerId)
      )
    ],
    flags: componentsV2Flags
  };
}

async function buildBotStatsMessage(client: LexnayClient, ownerId: string): Promise<MainMenuMessagePayload> {
  const stats = await collectBotStats(client);
  const avatarUrl = client.user?.displayAvatarURL({ size: 256 }) ?? undefined;
  const inviteUrl = buildInviteUrl();
  const statusEmoji = statusEmojiFor(stats.status);
  const ownerText = await formatOwners(client);
  const requesterAvatarUrl = await userAvatarUrl(client, ownerId);
  const requesterName = await userName(client, ownerId);

  const embed = new EmbedBuilder()
    .setColor(statusColor(stats.status))
    .setAuthor({
      name: client.user?.tag ?? config.botName,
      ...(avatarUrl ? { iconURL: avatarUrl } : {})
    })
    .setTitle(`${emoji(botEmoji)} ${config.botName} bot bilgileri`)
    .setThumbnail(avatarUrl ?? null)
    .setDescription(
      [
        `${statusEmoji} **${config.botName} aktif ve istatistikleri anlık izleniyor.**`,
        "",
        `${emoji(listEmoji)} **Piyasaya Sunuş:** **Henüz piyasaya sunulmadı**`,
        `${emoji(botEmoji)} **Sunucu:** **${formatNumber(stats.guildCount)}**  ${emoji(userEmoji)} **Kullanıcı:** **${formatNumber(stats.memberCount)}**  ${emoji(listEmoji)} **Shard:** **${stats.shardCount}**`,
        "",
        `${emoji(uptimeEmoji)} **Uptime:** **${formatUptime(process.uptime())}**`,
        `${emoji(cpuEmoji)} **CPU:** **%${formatPercent(stats.cpuPercent)}**  ${emoji(activeEmoji)} **Gecikme:** **${formatPing(client.ws.ping)}**`,
        "",
        `${emoji(listEmoji)} **Dil:** **TypeScript**`,
        `${emoji(botEmoji)} **Kütüphane:** **Discord.js v${discordJsVersion}**`,
        `${emoji(userEmoji)} **Bot Sahibi:** ${ownerText}`,
        "",
        `${emoji(listEmoji)} **RAM Kullanımı:** **%${Math.round(stats.memoryPercent)}**`,
        `**${formatMegabytes(stats.heapUsed)} Mb** / **${formatMegabytes(stats.heapLimit)} Mb**`,
        `\`${progressBar(stats.memoryPercent)}\``,
        "",
        `${emoji(userEmoji)} **Hizmet Edilen Kullanıcılar [${formatNumber(stats.memberCount)}]**`,
        formatPresenceDistribution(stats)
      ].join("\n")
    )
    .setFooter({
      text: `Sorgulayan: ${requesterName} | Shard: ${stats.shardCount} | Son Güncelleme: ${formatDateTime(new Date())}`,
      ...(requesterAvatarUrl ? { iconURL: requesterAvatarUrl } : {})
    });

  return {
    embeds: [embed],
    components: [
      ...mainMenuRows("bot", ownerId, [
        linkButton("Botu Davet Et", inviteUrl, botEmoji),
        optionalLinkButton("Destek Sunucusu", config.links.supportServerUrl, listEmoji, "support"),
        optionalLinkButton("Oy Ver", config.links.voteUrl, activeEmoji, "vote")
      ])
    ]
  };
}

async function collectBotStats(client: LexnayClient): Promise<{
  guildCount: number;
  memberCount: number;
  shardCount: number;
  heapUsed: number;
  heapLimit: number;
  memoryPercent: number;
  cpuPercent: number;
  status: string;
  presenceCounts: PresenceCounts;
}> {
  const memory = process.memoryUsage();
  const localGuildCount = client.guilds.cache.size;
  const localMemberCount = client.guilds.cache.reduce((total, guild) => total + guild.memberCount, 0);
  const localPresenceCounts = countPresenceStatuses(client, localMemberCount);
  let guildCount = localGuildCount;
  let memberCount = localMemberCount;
  let shardCount = client.shard?.count ?? 1;
  let presenceCounts = localPresenceCounts;

  if (client.shard) {
    const [guildCounts, memberCounts, shardPresenceCounts] = await Promise.all([
      client.shard.fetchClientValues("guilds.cache.size") as Promise<number[]>,
      client.shard.broadcastEval((shardClient) =>
        shardClient.guilds.cache.reduce((total, guild) => total + guild.memberCount, 0)
      ) as Promise<number[]>,
      client.shard.broadcastEval((shardClient) => {
        const counts = { online: 0, idle: 0, dnd: 0, offline: 0 };
        const seenUsers = new Set<string>();

        for (const guild of shardClient.guilds.cache.values()) {
          for (const presence of guild.presences.cache.values()) {
            if (seenUsers.has(presence.userId)) continue;
            seenUsers.add(presence.userId);

            if (presence.status === "idle") {
              counts.idle += 1;
            } else if (presence.status === "dnd") {
              counts.dnd += 1;
            } else if (presence.status === "offline" || presence.status === "invisible") {
              counts.offline += 1;
            } else {
              counts.online += 1;
            }
          }
        }

        return counts;
      }) as Promise<PresenceCounts[]>
    ]).catch(() => [[localGuildCount], [localMemberCount], [localPresenceCounts]] as [number[], number[], PresenceCounts[]]);

    guildCount = guildCounts.reduce((total, count) => total + count, 0);
    memberCount = memberCounts.reduce((total, count) => total + count, 0);
    shardCount = guildCounts.length || shardCount;
    presenceCounts = normalizePresenceCounts(
      shardPresenceCounts.reduce(
        (total, counts) => ({
          online: total.online + counts.online,
          idle: total.idle + counts.idle,
          dnd: total.dnd + counts.dnd,
          offline: total.offline + counts.offline
        }),
        { online: 0, idle: 0, dnd: 0, offline: 0 }
      ),
      memberCount
    );
  }

  const heapLimit = Math.max(getHeapStatistics().heap_size_limit, 1);

  return {
    guildCount,
    memberCount,
    shardCount,
    heapUsed: memory.heapUsed,
    heapLimit,
    memoryPercent: Math.min((memory.heapUsed / heapLimit) * 100, 100),
    cpuPercent: calculateCpuPercent(),
    status: config.presence.status,
    presenceCounts
  };
}

function countPresenceStatuses(client: LexnayClient, memberCount: number): PresenceCounts {
  const counts: PresenceCounts = { online: 0, idle: 0, dnd: 0, offline: 0 };
  const seenUsers = new Set<string>();

  for (const guild of client.guilds.cache.values()) {
    for (const presence of guild.presences.cache.values()) {
      if (seenUsers.has(presence.userId)) continue;
      seenUsers.add(presence.userId);

      if (presence.status === "idle") {
        counts.idle += 1;
      } else if (presence.status === "dnd") {
        counts.dnd += 1;
      } else if (presence.status === "offline" || presence.status === "invisible") {
        counts.offline += 1;
      } else {
        counts.online += 1;
      }
    }
  }

  return normalizePresenceCounts(counts, memberCount);
}

function normalizePresenceCounts(counts: PresenceCounts, memberCount: number): PresenceCounts {
  const known = counts.online + counts.idle + counts.dnd + counts.offline;
  return {
    ...counts,
    offline: Math.max(counts.offline + memberCount - known, 0)
  };
}

function calculateCpuPercent(): number {
  const usage = process.cpuUsage();
  const usedSeconds = (usage.user + usage.system) / 1_000_000;
  const uptime = Math.max(process.uptime(), 1);
  const coreCount = Math.max(os.cpus().length, 1);
  return Math.min((usedSeconds / uptime / coreCount) * 100, 100);
}

function progressBar(percent: number): string {
  const total = 10;
  const filled = Math.max(0, Math.min(total, Math.round((percent / 100) * total)));
  return `${"▰".repeat(filled)}${"▱".repeat(total - filled)}`;
}

async function formatOwners(client: LexnayClient): Promise<string> {
  const owners = await Promise.all(
    config.ownerIds.map(async (ownerId) => {
      const user = await client.users.fetch(ownerId).catch(() => null);
      return user ? `${user}` : `<@${ownerId}>`;
    })
  );

  return owners.join("  •  ") || "Ayarlı değil";
}

async function userAvatarUrl(client: LexnayClient, userId: string): Promise<string | null> {
  const user = await client.users.fetch(userId).catch(() => null);
  return user?.displayAvatarURL({ size: 128 }) ?? null;
}

async function userName(client: LexnayClient, userId: string): Promise<string> {
  const user = await client.users.fetch(userId).catch(() => null);
  return user?.username ?? userId;
}

function formatPresenceDistribution(stats: { presenceCounts: PresenceCounts }): string {
  return [
    `${emoji(activeEmoji)} Aktif: **${formatNumber(stats.presenceCounts.online)}**`,
    `${emoji(idleEmoji)} Boşta: **${formatNumber(stats.presenceCounts.idle)}**`,
    `${emoji(dndEmoji)} Rahatsız Etmeyin: **${formatNumber(stats.presenceCounts.dnd)}**`,
    `${emoji(offlineEmoji)} Çevrimdışı: **${formatNumber(stats.presenceCounts.offline)}**`
  ].join("\n");
}

function statusEmojiFor(status: string): string {
  if (status === "idle") return emoji(idleEmoji);
  if (status === "dnd") return emoji(dndEmoji);
  if (status === "invisible" || status === "offline") return emoji(offlineEmoji);
  return emoji(activeEmoji);
}

function statusColor(status: string): number {
  if (status === "idle") return 0xf0b232;
  if (status === "dnd") return 0xed4245;
  if (status === "invisible" || status === "offline") return 0x747f8d;
  return 0x2ecc71;
}

function formatUptime(totalSeconds: number): string {
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = Math.floor(totalSeconds % 60);

  return [
    days ? `${days} Gün` : "",
    hours ? `${hours} Saat` : "",
    minutes ? `${minutes} Dakika` : "",
    `${seconds} Saniye`
  ].filter(Boolean).join(" ");
}

function formatMegabytes(bytes: number): string {
  return (bytes / 1024 / 1024).toFixed(2);
}

function formatPercent(value: number): string {
  return value.toFixed(1).replace(/\.0$/, "");
}

function formatPing(value: number): string {
  return value >= 0 ? `${Math.round(value)}ms` : "Bilinmiyor";
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("tr-TR").format(value);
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

function linkButton(label: string, url: string, emojiData: { id: string; name: string }): Record<string, unknown> {
  return {
    type: 2,
    label,
    style: ButtonStyle.Link,
    url,
    emoji: {
      id: emojiData.id,
      name: emojiData.name
    }
  };
}

function optionalLinkButton(
  label: string,
  url: string,
  emojiData: { id: string; name: string },
  id: string
): Record<string, unknown> {
  if (url) {
    return linkButton(label, url, emojiData);
  }

  return {
    type: 2,
    label,
    style: ButtonStyle.Secondary,
    custom_id: `lexnay-menu:disabled:${id}`,
    emoji: {
      id: emojiData.id,
      name: emojiData.name
    },
    disabled: true
  };
}

function emoji(value: { id: string; name: string }): string {
  return emojiMention(value);
}

export async function handleMainMenuComponent(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  client: LexnayClient
): Promise<void> {
  const action = readMainMenuAction(interaction.customId);

  if (action.ownerId && action.ownerId !== "0" && action.ownerId !== interaction.user.id) {
    await interaction.deferUpdate().catch(() => null);
    return;
  }

  if (interaction.isStringSelectMenu() && action.action === "select") {
    const page = interaction.values[0];

    if (page === "close") {
      await interaction.deferUpdate().catch(() => null);
      await interaction.deleteReply().catch(async () => {
        await interaction.message.delete().catch(() => null);
      });
      return;
    }

    if (!isMainMenuPage(page)) {
      await interaction.deferUpdate();
      return;
    }

    if (page === "help") { await showHelpPanel(interaction, client); return; }
    const payload = await buildMainMenuMessage(client, page, interaction.user.id, interaction.guild?.shardId);
    await interaction.update({
      embeds: payload.embeds ?? [],
      components: payload.components as never,
      flags: payload.flags as never
    });
    return;
  }

  if (!interaction.isButton()) {
    return;
  }

  if (action.action === "refresh" && action.page) {
    if (action.page === "help") { await showHelpPanel(interaction, client); return; }
    const payload = await buildMainMenuMessage(client, action.page, interaction.user.id, interaction.guild?.shardId);
    await interaction.update({
      embeds: payload.embeds ?? [],
      components: payload.components as never,
      flags: payload.flags as never
    });
  }
}

function panelLines(page: MainMenuPage, client: LexnayClient): string[] {
  if (page === "bot") {
    return [
      "## Bot",
      "",
      `Bot: **${client.user?.tag ?? "Lexnay"}**`,
      `Sunucu Sayısı: **${client.guilds.cache.size}**`,
      `Kullanıcı Sayısı: **${client.guilds.cache.reduce((total, guild) => total + guild.memberCount, 0)}**`,
      `Prefix: **${prefixUsage("").trim()}**`
    ];
  }

  if (page === "promotions") {
    return [
      "## Tanıtımlar",
      "",
      "Tanıtım sistemi paneli hazırlanıyor.",
      "Komut akışı eklendikçe buradan yönetilecek."
    ];
  }

  return [
    "## Yardım Menüsü",
    "",
    "Sistem 1: Temel altyapı aktif.",
    `Slash kullanımı: \`${slashUsage("yardım")}\``,
    `Prefix kullanımı: \`${prefixUsage("yardım")}\``,
    `Ping: \`${prefixUsage("ping")}\``,
    `Shard: \`/shard\` veya \`${prefixUsage("shard")}\``,
    `Tanıtımlar: \`/tanıtımlar\` veya \`${prefixUsage("tanıtımlar")}\``,
    `Bot: \`/bot\` veya \`${prefixUsage("bot")}\``,
    "Arayüz standardı: Discord Components V2."
  ];
}
