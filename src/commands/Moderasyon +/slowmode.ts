import { ChannelType, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  executeSlowmode,
  isTextModerationChannel,
  normalizeChannelReason,
  parseChannelMentionOrId,
  parseSlowmodeDuration,
  replyChannelModerationUsage
} from "../../utils/channelModerationActions.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("slowmode")
      .setDescription("Kanal yavaş modunu ayarlar veya kapatır.")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addStringOption((option) =>
        option
          .setName("süre")
          .setDescription("Yavaş mod süresi. Örnek: 10sn, 5dk, 1 saat, 0, kapat.")
          .setRequired(true)
      )
      .addChannelOption((option) =>
        option
          .setName("kanal")
          .setDescription("Yavaş modu ayarlanacak kanal. Boşsa kullanılan kanal alınır.")
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("sebep")
          .setDescription("İşlem sebebi.")
          .setMaxLength(512)
          .setRequired(false)
      )
      .toJSON(),
    async execute(interaction, client) {
      const slowmodeSeconds = parseSlowmodeDuration(interaction.options.getString("süre", true));
      const channel = interaction.options.getChannel("kanal") ?? interaction.channel;

      if (slowmodeSeconds === null || !isTextModerationChannel(channel)) {
        await replyChannelModerationUsage(interaction, "Hatalı Kullanım", [
          "Geçerli bir süre ve yazı kanalı girmelisin.",
          "Süre örnekleri: `10sn`, `5dk`, `1 saat`, `0`, `kapat`.",
          "Discord yavaş mod sınırı en fazla 6 saattir."
        ]);
        return;
      }

      await executeSlowmode(interaction, client, {
        channel,
        slowmodeSeconds,
        reason: normalizeChannelReason(interaction.options.getString("sebep"))
      });
    }
  },
  prefix: {
    names: ["slowmode", "yavaşmod", "yavasmod"],
    usage: `${prefixUsage("slowmode")} <süre|0|kapat> [#kanal/id] [sebep]`,
    async execute(message, args, client) {
      const parsed = parsePrefixSlowmodeInput(message, args);

      if (!parsed) {
        await replyChannelModerationUsage(message, "Hatalı Kullanım", [
          "Geçerli bir süre girmelisin.",
          `Kullanım: \`${prefixUsage("slowmode")} <süre|0|kapat> [#kanal/id] [sebep]\``,
          `Örnek: \`${prefixUsage("slowmode")} 5dk #sohbet spam önlemi\``
        ]);
        return;
      }

      await executeSlowmode(message, client, parsed);
    }
  }
};

function parsePrefixSlowmodeInput(message: Parameters<NonNullable<LexnayCommand["prefix"]>["execute"]>[0], args: string[]) {
  const duration = args[0];

  if (!duration) {
    return null;
  }

  let selectedDuration: { seconds: number; usedTokenCount: number } | null = null;

  for (let index = 1; index <= Math.min(args.length, 4); index += 1) {
    const seconds = parseSlowmodeDuration(args.slice(0, index).join(" "));

    if (seconds !== null) {
      selectedDuration = { seconds, usedTokenCount: index };
    }
  }

  if (!selectedDuration) {
    return null;
  }

  const maybeChannelId = parseChannelMentionOrId(args[selectedDuration.usedTokenCount]);
  const channel = maybeChannelId
    ? message.guild?.channels.cache.get(maybeChannelId) ?? null
    : message.channel;
  const reasonStart = selectedDuration.usedTokenCount + (maybeChannelId ? 1 : 0);

  if (!isTextModerationChannel(channel)) {
    return null;
  }

  return {
    channel,
    slowmodeSeconds: selectedDuration.seconds,
    reason: normalizeChannelReason(args.slice(reasonStart).join(" "))
  };
}

export default command;
