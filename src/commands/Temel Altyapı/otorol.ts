import { PermissionFlagsBits as P, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showAutoRolePanel } from "../../utils/autoRolePanel.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder().setName("otorol").setDescription("Yeni üyelere otomatik verilecek rolleri ayarlar.").setDMPermission(false).setDefaultMemberPermissions(P.ManageGuild).toJSON(),
    async execute(interaction) { await showAutoRolePanel(interaction); }
  },
  prefix: {
    names: ["otorol", "oto-rol", "autorole"],
    usage: prefixUsage("otorol"),
    async execute(message) { await showAutoRolePanel(message); }
  }
};

export default command;
