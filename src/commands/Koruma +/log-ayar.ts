import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showGuildLogPanel } from "../../utils/guildLogPanel.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder().setName("log-ayar").setDescription("Sunucu log kanallarını ve olay türlerini yönetir.")
      .setDMPermission(false).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).toJSON(),
    async execute(interaction) { await showGuildLogPanel(interaction); }
  },
  prefix: {
    names: ["log-ayar", "logayar"], usage: prefixUsage("log-ayar"),
    async execute(message) { await showGuildLogPanel(message); }
  }
};

export default command;
