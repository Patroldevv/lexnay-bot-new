import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showServerHealthPanel } from "../../utils/serverHealth.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("sunucu-saglik")
      .setDescription("Sunucunun son 24 saatlik sağlık panelini açar.")
      .setDMPermission(false)
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .toJSON(),
    async execute(interaction) {
      await showServerHealthPanel(interaction);
    }
  },
  prefix: {
    names: ["sunucu-saglik", "sunucu-sağlık", "saglik", "sağlık", "health"],
    usage: prefixUsage("saglik"),
    async execute(message) {
      await showServerHealthPanel(message);
    }
  }
};

export default command;
