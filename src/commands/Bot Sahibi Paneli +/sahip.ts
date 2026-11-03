import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { config } from "../../config.js";
import { componentsV2Flags } from "../../utils/componentsV2.js";
import { buildOwnerLogPanel, buildOwnerPanel } from "../../utils/ownerPanel.js";

const command: LexnayCommand = {
  ownerOnly: true,
  slash: {
    data: new SlashCommandBuilder()
      .setName("sahip")
      .setDescription("Bot sahibi panellerini açar.")
      .addSubcommand((subcommand) =>
        subcommand
          .setName("panel")
          .setDescription("Bot sahibi ayar panelini açar.")
      )
      .addSubcommand((subcommand) =>
        subcommand
          .setName("log")
          .setDescription("Bot sahibi global log panelini açar.")
      )
      .toJSON(),
    async execute(interaction, client) {
      const subcommand = interaction.options.getSubcommand();
      const components = subcommand === "log"
        ? await buildOwnerLogPanel(interaction.guild?.name, interaction.user.username)
        : await buildOwnerPanel(client);

      await interaction.reply({
        components: components as never,
        flags: componentsV2Flags,
        ephemeral: true
      });
    }
  },
  prefix: {
    names: ["sahip", "sahip-log", "sahiplog", "log"],
    usage: "sahip [panel|log]",
    async execute(message, args, client) {
      const subcommand = args[0]?.toLocaleLowerCase("tr-TR");
      const openedFromLogAlias = ["sahip-log", "sahiplog", "log"].includes(
        message.content
          .slice(config.prefix.length)
          .trim()
          .split(/\s+/)[0]
          ?.toLocaleLowerCase("tr-TR") ?? ""
      );
      const components = subcommand === "log" || openedFromLogAlias
        ? await buildOwnerLogPanel(message.guild?.name, message.author.username)
        : await buildOwnerPanel(client);

      await message.reply({
        components: components as never,
        flags: componentsV2Flags
      });
    }
  }
};

export default command;
