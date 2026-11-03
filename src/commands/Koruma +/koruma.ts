import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showProtectionPanel } from "../../utils/protectionPanel.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("koruma")
      .setDescription("Koruma sistemleri genel durum panelini açar.")
      .setDMPermission(false)
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .toJSON(),
    async execute(interaction, client) {
      await showProtectionPanel(interaction, client);
    }
  },
  prefix: {
    names: ["koruma", "protection"],
    usage: prefixUsage("koruma"),
    async execute(message, args, client) {
      await showProtectionPanel(message, client, ["yardım", "yardim", "help"].includes(args[0]?.toLocaleLowerCase("tr-TR") ?? ""));
    }
  }
};

export default command;
