import {
  ButtonStyle,
  MessageFlags,
  TextInputStyle,
  type ButtonInteraction,
  type Client,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction
} from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { componentsV2Flags, container, textDisplay } from "./componentsV2.js";
import { mainMenuRows } from "./navigationMenu.js";
import { emojiler, emojiMention, emojiObject } from "../emojiler.js";

const customIdPrefix = "lexnay-shards";

const emojis = emojiler.shard;

export interface ShardStats {
  id: number;
  ping: number;
  guildCount: number;
  memberCount: number;
  uptime: number;
}

interface GuildShardInfo {
  guildName: string;
  shardId: number;
  shardPing: number;
  guildCount: number;
  memberCount: number;
}

export async function buildShardPanel(
  client: LexnayClient,
  guildShardId = getCurrentShardId(client),
  selectedShardId = guildShardId,
  responsePing?: number,
  ownerId = "0"
): Promise<Record<string, unknown>[]> {
  const fallbackPing = normalizePing(responsePing);
  const shards = await collectShardStats(client, fallbackPing ?? undefined);
  const guildShard = shards.find((shard) => shard.id === guildShardId);
  const selectedShard =
    shards.find((shard) => shard.id === selectedShardId) ??
    guildShard ??
    shards[0];
  const gatewayPing = normalizePing(client.ws.ping) ?? average(shards.map((shard) => shard.ping).filter((ping) => ping >= 0));

  const onlineShards = shards.filter((shard) => shard.ping >= 0).length;
  const busyShards = shards.filter((shard) => shard.ping >= 250).length;
  const offlineShards = Math.max(shards.length - onlineShards, 0);
  const highestPingShard = maxBy(shards, (shard) => shard.ping);
  const lowestPingShard = minBy(
    shards.filter((shard) => shard.ping >= 0),
    (shard) => shard.ping
  );
  const averagePing = average(shards.map((shard) => shard.ping).filter((ping) => ping >= 0));
  const totalGuilds = sum(shards, (shard) => shard.guildCount);
  const totalMembers = sum(shards, (shard) => shard.memberCount);
  return [
    container(
      textDisplay(
        [
          "## Lexnay Shard bilgileri",
          "",
          "**Shard Durumları:**",
          `• ${emoji("active")} Çevrimiçi **${onlineShards}** Shard`,
          `• ${emoji("mediumPing")} Çevrimdışı **${offlineShards}** Shard`,
          `• ${emoji("highPing")} Yoğun **${busyShards}** Shard`,
          "",
          `**${emoji("list")} Shard İstatistik:**`,
          `• ${emoji("time")} Uptime: **${formatDuration(client.uptime ?? 0)}**`,
          `• ${emoji("refresh")} Bot Ping: **${formatPing(fallbackPing)}**`,
          `• ${emoji("highPing")} En yüksek ping: **${formatPing(highestPingShard?.ping)}** ${formatShardBadge(highestPingShard)}`,
          `• ${emoji("active")} En düşük ping: **${formatPing(lowestPingShard?.ping)}** ${formatShardBadge(lowestPingShard)}`,
          `• Gateway Ping: **${formatPing(gatewayPing)}**`,
          `• ${emoji("list")} Ortalama ping: **${formatPing(averagePing)}**`,
          "",
          "**Bu Sunucunun Shard:**",
          guildShard
            ? `• ${emojiForPing(guildShard.ping)} Shard: **${guildShard.id}** Ping: **${formatPing(guildShard.ping)}**`
            : `• Shard: **${guildShardId}**`,
          "",
          "**Seçili Shard Bilgisi:**",
          selectedShard
            ? `• ${emojiForPing(selectedShard.ping)} Shard: **${selectedShard.id}** Ping: **${formatPing(selectedShard.ping)}**`
            : "• Seçili shard bilgisi alınamadı.",
          `• ${emoji("search")} Sunucu Sayısı: **${selectedShard?.guildCount ?? totalGuilds}**`,
          `• ${emoji("edit")} Kullanıcı Sayısı: **${selectedShard?.memberCount ?? totalMembers}**`,
          "",
          `-# Shard Sayısı: ${shards.length} | Sunucu Sayısı: ${totalGuilds} | Kullanıcı Sayısı: ${totalMembers} | bugün saat ${formatTime(new Date())}`
        ].join("\n")
      ),
      shardSelect(shards, selectedShard?.id ?? selectedShardId),
      buttonRow(
        button("Tüm Shardları görüntüle", allCustomId(), ButtonStyle.Success, emojis.active)
      ),
      ...mainMenuRows("shard", ownerId, [serverSearchButton()])
    )
  ];
}

export function isShardPanelComponent(customId: string): boolean {
  return customId.startsWith(`${customIdPrefix}:`);
}

export async function handleShardPanelComponent(
  interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction,
  client: LexnayClient
): Promise<void> {
  const parts = interaction.customId.split(":");
  const action = parts[1];

  if (interaction.isModalSubmit() && action === "search-modal") {
    await handleServerSearchModal(interaction, client);
    return;
  }

  if (interaction.isStringSelectMenu() && action === "select") {
    const guildShardId = interaction.guild?.shardId ?? getCurrentShardId(client);
    await interaction.update({
      components: (await buildShardPanel(client, guildShardId, Number(interaction.values[0] ?? guildShardId), interactionLatency(interaction))) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (!interaction.isButton()) {
    return;
  }

  if (action === "close-search") {
    if (parts[2] && parts[2] !== interaction.user.id) {
      await interaction.deferUpdate().catch(() => null);
      return;
    }

    await interaction.deferUpdate().catch(() => null);
    await interaction.deleteReply().catch(async () => {
      await interaction.message.delete().catch(() => null);
    });
    return;
  }

  if (action === "refresh") {
    const guildShardId = interaction.guild?.shardId ?? getCurrentShardId(client);
    await interaction.update({
      components: (await buildShardPanel(client, guildShardId, Number(parts[2] ?? guildShardId), interactionLatency(interaction))) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "all") {
    await interaction.reply({
      components: [container(textDisplay(await formatAllShards(client)))] as never,
      flags: MessageFlags.Ephemeral | componentsV2Flags
    });
    return;
  }

  if (action === "search") {
    await showServerSearchModal(interaction);
  }
}

export function shardServerSearchButton(): Record<string, unknown> {
  return serverSearchButton();
}

export function shardServerSearchRow(): Record<string, unknown> {
  return buttonRow(
    serverSearchButton()
  );
}

export async function showServerSearchModal(interaction: ButtonInteraction): Promise<void> {
  await interaction.showModal({
    title: "Sunucu Kimliği Gir",
    custom_id: `${customIdPrefix}:search-modal`,
    components: [
      {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: "guild_id",
            label: "Sunucu ID gir",
            style: TextInputStyle.Short,
            placeholder: "Aradığın sunucuyu gir",
            min_length: 17,
            max_length: 20,
            required: true
          }
        ]
      }
    ]
  });
}

async function handleServerSearchModal(
  interaction: ModalSubmitInteraction,
  client: LexnayClient
): Promise<void> {
  const guildId = interaction.fields.getTextInputValue("guild_id").trim();

  if (!/^\d{17,20}$/.test(guildId)) {
    await interaction.reply({
      components: searchResultPanel(
        ["## Sunucu Bulunamadı", "", "Geçerli bir sunucu ID girmen gerekiyor."],
        interaction.user.id
      ) as never,
      flags: MessageFlags.Ephemeral | componentsV2Flags
    });
    return;
  }

  const result = await findGuildShardInfo(client, guildId);

  if (!result) {
    await interaction.reply({
      components: searchResultPanel(
        ["## Sunucu Bulunamadı", "", "Bu ID ile botun bulunduğu bir sunucu bulunamadı."],
        interaction.user.id
      ) as never,
      flags: MessageFlags.Ephemeral | componentsV2Flags
    });
    return;
  }

  await interaction.reply({
    components: searchResultPanel(
      [
        `**${emoji("search")} Sunucu: ${result.guildName}**`,
        `${emojiForPing(result.shardPing)} Shard: **${result.shardId}** Ping: **${formatPing(result.shardPing)}** ${emojiForPing(result.shardPing)}`,
        `${emoji("search")} Sunucu Sayısı: **${formatNumber(result.guildCount)}**`,
        `${emoji("edit")} Kullanıcı Sayısı: **${formatNumber(result.memberCount)}**`
      ],
      interaction.user.id
    ) as never,
    flags: MessageFlags.Ephemeral | componentsV2Flags
  });
}

function searchResultPanel(lines: string[], ownerId: string): Record<string, unknown>[] {
  return [
    container(
      textDisplay(lines.join("\n")),
      closeSearchRow(ownerId)
    )
  ];
}

function closeSearchRow(ownerId: string): Record<string, unknown> {
  return buttonRow(
    {
      type: 2,
      label: "Menüyü Kapatmak İçin Tıkla",
      style: ButtonStyle.Danger,
      custom_id: `${customIdPrefix}:close-search:${ownerId}`
    }
  );
}

async function findGuildShardInfo(client: LexnayClient, guildId: string): Promise<GuildShardInfo | undefined> {
  if (!client.shard) {
    const guild = client.guilds.cache.get(guildId);

    if (!guild) {
      return undefined;
    }

    return {
      guildName: guild.name,
      shardId: guild.shardId,
      shardPing: normalizePing(client.ws.ping) ?? -1,
      guildCount: client.guilds.cache.size,
      memberCount: client.guilds.cache.reduce((total, cachedGuild) => total + cachedGuild.memberCount, 0)
    };
  }

  const matches = (await client.shard.broadcastEval(
    (shardClient: Client, context) => {
      const guild = shardClient.guilds.cache.get(context.guildId);

      if (!guild) {
        return null;
      }

      return {
        guildName: guild.name,
        shardId: guild.shardId,
        shardPing: shardClient.ws.ping,
        guildCount: shardClient.guilds.cache.size,
        memberCount: shardClient.guilds.cache.reduce((total, cachedGuild) => total + cachedGuild.memberCount, 0)
      };
    },
    { context: { guildId } }
  )) as Array<GuildShardInfo | null>;

  const match = matches.find((item): item is GuildShardInfo => Boolean(item));

  if (!match) {
    return undefined;
  }

  return {
    ...match,
    shardPing: normalizePing(match.shardPing) ?? -1
  };
}

async function formatAllShards(client: LexnayClient): Promise<string> {
  const shards = await collectShardStats(client);
  const lines = shards.map(
    (shard) =>
      `• ${emojiForPing(shard.ping)} Shard ${shard.id}: ${formatPing(shard.ping)} | Sunucu: ${shard.guildCount} | Kullanıcı: ${shard.memberCount}`
  );

  return ["## Tüm Shardlar", ...lines].join("\n");
}

export async function collectShardStats(client: LexnayClient, fallbackPing?: number): Promise<ShardStats[]> {
  if (!client.shard) {
    return [localShardStats(client, getCurrentShardId(client), fallbackPing)];
  }

  const [pings, guildCounts, memberCounts, uptimes] = await Promise.all([
    client.shard.fetchClientValues("ws.ping") as Promise<number[]>,
    client.shard.fetchClientValues("guilds.cache.size") as Promise<number[]>,
    client.shard.broadcastEval((shardClient: Client) =>
      shardClient.guilds.cache.reduce((total, guild) => total + guild.memberCount, 0)
    ) as Promise<number[]>,
    client.shard.fetchClientValues("uptime") as Promise<Array<number | null>>
  ]);

  return pings.map((ping, index) => ({
    id: index,
    ping: normalizePing(ping) ?? (index === getCurrentShardId(client) ? fallbackPing ?? -1 : -1),
    guildCount: guildCounts[index] ?? 0,
    memberCount: memberCounts[index] ?? 0,
    uptime: uptimes[index] ?? 0
  }));
}

function localShardStats(client: LexnayClient, id: number, fallbackPing?: number): ShardStats {
  return {
    id,
    ping: normalizePing(client.ws.ping) ?? fallbackPing ?? -1,
    guildCount: client.guilds.cache.size,
    memberCount: client.guilds.cache.reduce((total, guild) => total + guild.memberCount, 0),
    uptime: client.uptime ?? 0
  };
}

function getCurrentShardId(client: LexnayClient): number {
  return client.guilds.cache.first()?.shardId ?? client.shard?.ids[0] ?? 0;
}

function shardSelect(shards: ShardStats[], selectedShardId: number): Record<string, unknown> {
  return {
    type: 1,
    components: [
      {
        type: 3,
        custom_id: `${customIdPrefix}:select`,
        placeholder: "Shard seç",
        min_values: 1,
        max_values: 1,
        options: shards.slice(0, 25).map((shard) => ({
          label: `Shard ${shard.id}`,
          value: String(shard.id),
          description: `${formatPing(shard.ping)} | ${shard.guildCount} sunucu`,
          default: shard.id === selectedShardId,
          emoji: emojiObject(emojis.list)
        }))
      }
    ]
  };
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
    emoji: emojiObject(emojiData)
  };
}

function refreshCustomId(shardId: number): string {
  return `${customIdPrefix}:refresh:${shardId}`;
}

function allCustomId(): string {
  return `${customIdPrefix}:all`;
}

function searchCustomId(): string {
  return `${customIdPrefix}:search`;
}

function serverSearchButton(): Record<string, unknown> {
  return button("Sunucu Ara", searchCustomId(), ButtonStyle.Secondary, emojis.search);
}

function emoji(key: keyof typeof emojis): string {
  return emojiMention(emojis[key]);
}

function emojiForPing(ping: number): string {
  if (ping >= 250) {
    return emoji("highPing");
  }

  if (ping >= 120) {
    return emoji("mediumPing");
  }

  return emoji("active");
}

export function formatPing(value: number | undefined): string {
  if (value === undefined || value < 0 || Number.isNaN(value)) {
    return "hesaplanıyor";
  }

  return `${Math.round(value)} ms`;
}

function normalizePing(value: number | undefined): number | undefined {
  if (value === undefined || value < 0 || Number.isNaN(value)) {
    return undefined;
  }

  return value;
}

function interactionLatency(interaction: ButtonInteraction | StringSelectMenuInteraction): number {
  return Math.max(Date.now() - interaction.createdTimestamp, 0);
}

function formatShardBadge(shard: ShardStats | undefined): string {
  return shard ? `${emojiForPing(shard.ping)} (Shard: ${shard.id})` : "";
}

export function formatDuration(milliseconds: number): string {
  const totalSeconds = Math.floor(milliseconds / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts = [
    days > 0 ? `${days} Gün` : "",
    hours > 0 ? `${hours} Saat` : "",
    minutes > 0 ? `${minutes} Dakika` : "",
    `${seconds} Saniye`
  ].filter(Boolean);

  return parts.join(" ");
}

function formatTime(date: Date): string {
  return new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul"
  }).format(date);
}

export function sum(items: ShardStats[], select: (item: ShardStats) => number): number {
  return items.reduce((total, item) => total + select(item), 0);
}

export function average(values: number[]): number {
  if (values.length === 0) {
    return -1;
  }

  return values.reduce((total, value) => total + value, 0) / values.length;
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("tr-TR").format(value);
}

function maxBy(items: ShardStats[], select: (item: ShardStats) => number): ShardStats | undefined {
  return items.reduce<ShardStats | undefined>(
    (best, item) => (!best || select(item) > select(best) ? item : best),
    undefined
  );
}

function minBy(items: ShardStats[], select: (item: ShardStats) => number): ShardStats | undefined {
  return items.reduce<ShardStats | undefined>(
    (best, item) => (!best || select(item) < select(best) ? item : best),
    undefined
  );
}
