import { ChannelType, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  executeUnlock,
  isTextModerationChannel,
  normalizeChannelReason,
  parseChannelMentionOrId,
  replyChannelModerationUsage
} from "../../utils/channelModerationActions.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("unlock")
      .setDescription("Kanalın yazma kilidini kaldırır.")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addChannelOption((option) =>
        option
          .setName("kanal")
          .setDescription("Kilidi kaldırılacak kanal. Boşsa kullanılan kanal alınır.")
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("sebep")
          .setDescription("Kilit kaldırma sebebi.")
          .setMaxLength(512)
          .setRequired(false)
      )
      .toJSON(),
    async execute(interaction, client) {
      const channel = interaction.options.getChannel("kanal") ?? interaction.channel;

      if (!isTextModerationChannel(channel)) {
        await replyChannelModerationUsage(interaction, "Hatalı Kullanım", ["Geçerli bir yazı kanalı seçmelisin."]);
        return;
      }

      await executeUnlock(interaction, client, {
        channel,
        reason: normalizeChannelReason(interaction.options.getString("sebep"))
      });
    }
  },
  prefix: {
    names: ["unlock", "kilitaç", "kilitac"],
    usage: `${prefixUsage("unlock")} [#kanal/id] [sebep]`,
    async execute(message, args, client) {
      const parsed = parsePrefixUnlockInput(message, args);

      await executeUnlock(message, client, parsed);
    }
  }
};

function parsePrefixUnlockInput(message: Parameters<NonNullable<LexnayCommand["prefix"]>["execute"]>[0], args: string[]) {
  const channelId = parseChannelMentionOrId(args[0]);
  const channel = channelId ? message.guild?.channels.cache.get(channelId) ?? null : message.channel;
  const reasonStart = channelId ? 1 : 0;

  return {
    channel: isTextModerationChannel(channel) ? channel : null,
    reason: normalizeChannelReason(args.slice(reasonStart).join(" "))
  };
}

export default command;
