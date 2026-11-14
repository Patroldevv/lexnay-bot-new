import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { buildMainMenuMessage } from "../../utils/mainMenuPanel.js";

const command: LexnayCommand = {
  skipOnboarding: true,
  slash: {
    data: new SlashCommandBuilder()
      .setName("bot")
      .setDescription("Bot bilgilerini gösterir.")
      .toJSON(),
    async execute(interaction, client) {
      const payload = await buildMainMenuMessage(client, "bot", interaction.user.id, interaction.guild?.shardId);
      await interaction.reply({
        embeds: payload.embeds ?? [],
        components: payload.components as never
      });
    }
  },
  prefix: {
    names: ["bot"],
    usage: `${prefixUsage("bot")}`,
    async execute(message, _args, client) {
      const payload = await buildMainMenuMessage(client, "bot", message.author.id, message.guild?.shardId);
      await message.reply({
        embeds: payload.embeds ?? [],
        components: payload.components as never
      });
    }
  }
};

export default command;
