import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showJailPanel } from "../../utils/jailPanel.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder().setName("jail-ayar").setDescription("Jail rollerini, kanallarını ve otomatik kurulumu yönetir.")
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).setDMPermission(false).toJSON(),
    async execute(interaction) { await showJailPanel(interaction); }
  },
  prefix: {
    names: ["jail-ayar", "jail-setup", "jailayar"],
    usage: prefixUsage("jail-ayar"),
    async execute(message) { await showJailPanel(message); }
  }
};
export default command;
