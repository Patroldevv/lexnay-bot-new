import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { componentsV2Flags } from "../../utils/componentsV2.js";
import { buildShardPanel } from "../../utils/shardPanel.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("shard")
      .setDescription("Shard durumunu ve gecikme bilgilerini gösterir.")
      .toJSON(),
    async execute(interaction, client) {
      await interaction.reply({
        components: (await buildShardPanel(client, interaction.guild?.shardId, undefined, undefined, interaction.user.id)) as never,
        flags: componentsV2Flags
      });
    }
  },
  prefix: {
    names: ["shard"],
    async execute(message, _args, client) {
      await message.reply({
        components: (await buildShardPanel(client, message.guild?.shardId, undefined, Math.max(Date.now() - message.createdTimestamp, 0), message.author.id)) as never,
        flags: componentsV2Flags
      });
    }
  }
};

export default command;
