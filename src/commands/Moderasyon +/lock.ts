import { ChannelType, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  executeLock,
  isTextModerationChannel,
  normalizeChannelReason,
  parseChannelMentionOrId,
  replyChannelModerationUsage
} from "../../utils/channelModerationActions.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("lock")
      .setDescription("Kanalın yazma izinlerini kilitler.")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addChannelOption((option) =>
        option
          .setName("kanal")
          .setDescription("Kilitlenecek kanal. Boşsa kullanılan kanal alınır.")
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("sebep")
          .setDescription("Kilit sebebi.")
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

      await executeLock(interaction, client, {
        channel,
        reason: normalizeChannelReason(interaction.options.getString("sebep"))
      });
    }
  },
  prefix: {
    names: ["lock", "kilit"],
    usage: `${prefixUsage("lock")} [#kanal/id] [sebep]`,
    async execute(message, args, client) {
      const parsed = parsePrefixLockInput(message, args);

      await executeLock(message, client, parsed);
    }
  }
};

function parsePrefixLockInput(message: Parameters<NonNullable<LexnayCommand["prefix"]>["execute"]>[0], args: string[]) {
  const channelId = parseChannelMentionOrId(args[0]);
  const channel = channelId ? message.guild?.channels.cache.get(channelId) ?? null : message.channel;
  const reasonStart = channelId ? 1 : 0;

  return {
    channel: isTextModerationChannel(channel) ? channel : null,
    reason: normalizeChannelReason(args.slice(reasonStart).join(" "))
  };
}

export default command;
