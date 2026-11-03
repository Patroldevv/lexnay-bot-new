import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { componentsV2Flags } from "../../utils/componentsV2.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { buildMainMenuPanel } from "../../utils/mainMenuPanel.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("yardım")
      .setDescription("Lexnay komutlarını listeler.")
      .toJSON(),
    async execute(interaction, client) {
      await interaction.reply({
        components: (await buildMainMenuPanel(client, "help", interaction.user.id, interaction.guild?.shardId)) as never,
        flags: componentsV2Flags
      });
    }
  },
  prefix: {
    names: ["yardım", "help"],
    usage: `${prefixUsage("yardım")}`,
    async execute(message, _args, client) {
      await message.reply({
        components: (await buildMainMenuPanel(client, "help", message.author.id, message.guild?.shardId)) as never,
        flags: componentsV2Flags
      });
    }
  }
};

export default command;
