import type { ButtonInteraction } from "discord.js";
import type { LexnayClient } from "../../client/LexnayClient.js";
import type { LexnayCommand } from "../../types/command.js";
import { componentsV2Flags, container, textDisplay } from "../../utils/componentsV2.js";
import {
  average,
  collectShardStats,
  formatDuration,
  formatPing,
  shardServerSearchButton,
  sum,
  type ShardStats
} from "../../utils/shardPanel.js";
import { mainMenuRows } from "../../utils/navigationMenu.js";
import { emojiler, emojiMention } from "../../emojiler.js";

const customIdPrefix = "lexnay-ping";

const emojis = emojiler.ping;

const command: LexnayCommand = {
  skipOnboarding: true,
  prefix: {
    names: ["ping", "gecikme"],
    async execute(message, _args, client) {
      const responsePing = Math.max(Date.now() - message.createdTimestamp, 0);
      await message.reply({
        components: (await buildPingPanel(client, message.guild?.shardId, responsePing, message.author.id)) as never,
        flags: componentsV2Flags
      });
    }
  }
};

export function isPingPanelComponent(customId: string): boolean {
  return customId.startsWith(`${customIdPrefix}:`);
}

export async function handlePingPanelComponent(
  interaction: ButtonInteraction,
  client: LexnayClient
): Promise<void> {
  const [, action, ownerId] = interaction.customId.split(":");

  if (ownerId && ownerId !== interaction.user.id) {
    await interaction.deferUpdate().catch(() => null);
    return;
  }

  if (action !== "refresh") {
    await interaction.deferUpdate().catch(() => null);
    return;
  }

  await interaction.update({
    components: (await buildPingPanel(
      client,
      interaction.guild?.shardId,
      Math.max(Date.now() - interaction.createdTimestamp, 0),
      interaction.user.id
    )) as never,
    flags: componentsV2Flags
  });
}

async function buildPingPanel(
  client: LexnayClient,
  guildShardId = 0,
  responsePing: number,
  ownerId: string
): Promise<Record<string, unknown>[]> {
  const shards = await collectShardStats(client, responsePing);
  const currentShard = shards.find((shard) => shard.id === guildShardId) ?? shards[0];
  const onlineShards = shards.filter((shard) => shard.ping >= 0).length;
  const offlineShards = Math.max(shards.length - onlineShards, 0);
  const busyShards = shards.filter((shard) => shard.ping >= 250).length;
  const highestPingShard = maxBy(shards.filter((shard) => shard.ping >= 0), (shard) => shard.ping);
  const lowestPingShard = minBy(shards.filter((shard) => shard.ping >= 0), (shard) => shard.ping);
  const averagePing = average(shards.map((shard) => shard.ping).filter((ping) => ping >= 0));
  const gatewayPing = client.ws.ping >= 0 ? client.ws.ping : averagePing;
  const totalGuilds = sum(shards, (shard) => shard.guildCount);
  const totalMembers = sum(shards, (shard) => shard.memberCount);

  return [
    container(
      textDisplay(
        [
          `## ${emoji("brand")} Lexnay Shard bilgileri`,
          "",
          `**${emoji("info")} Shard Durumları:**`,
          `• ${emoji("active")} Çevrimiçi **${onlineShards}** Shard`,
          `• ${emoji("offline")} Çevrimdışı **${offlineShards}** Shard`,
          `• ${emoji("busy")} Yoğun **${busyShards}** Shard`,
          "",
          `**${emoji("info")} Shard İstatistik:**`,
          `• ${emoji("time")} Uptime: **${formatDuration(client.uptime ?? 0)}**`,
          `• ${emoji("ping")} Bot Ping: **${formatPing(responsePing)}**`,
          `• ${emoji("offline")} En yüksek ping: **${formatPing(highestPingShard?.ping)}** ${formatShard(highestPingShard)}`,
          `• ${emoji("active")} En düşük ping: **${formatPing(lowestPingShard?.ping)}** ${formatShard(lowestPingShard)}`,
          `• ${emoji("ping")} Gateway Ping: **${formatPing(gatewayPing)}**`,
          `• ${emoji("info")} Ortalama ping: **${formatPing(averagePing)}**`,
          "",
          `**${emoji("server")} Bu Sunucunun Shardı:**`,
          currentShard
            ? `• ${emojiForPing(currentShard.ping)} Shard: **${currentShard.id}** Ping: **${formatPing(currentShard.ping)}**`
            : `• Shard: **${guildShardId}** Ping: **${formatPing(undefined)}**`,
          `• ${emoji("server")} Sunucu Sayısı: **${formatNumber(currentShard?.guildCount ?? totalGuilds)}**`,
          `• ${emoji("user")} Kullanıcı Sayısı: **${formatNumber(currentShard?.memberCount ?? totalMembers)}**`,
          "",
          `-# Shard Sayısı: ${formatNumber(shards.length)} | Sunucu Sayısı: ${formatNumber(totalGuilds)} | Kullanıcı Sayısı: ${formatNumber(totalMembers)}`
        ].join("\n")
      ),
      ...mainMenuRows("shard", ownerId, [shardServerSearchButton()], refreshCustomId(ownerId))
    )
  ];
}

function refreshCustomId(ownerId: string): string {
  return `${customIdPrefix}:refresh:${ownerId}`;
}

function formatShard(shard: ShardStats | undefined): string {
  return shard ? `${emojiForPing(shard.ping)} (Shard: ${shard.id})` : "";
}

function emojiForPing(ping: number): string {
  if (ping >= 250) {
    return emoji("offline");
  }

  if (ping >= 120) {
    return emoji("busy");
  }

  return emoji("active");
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

function formatNumber(value: number): string {
  return new Intl.NumberFormat("tr-TR").format(value);
}

function emoji(key: keyof typeof emojis): string {
  return emojiMention(emojis[key]);
}

export default command;
