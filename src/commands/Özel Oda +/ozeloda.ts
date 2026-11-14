import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showTempVoiceAdminPanel } from "../../utils/tempVoiceAdminPanel.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder().setName("ozeloda").setDescription("Özel oda (oluştur-gir) sistemini kurar ve ayarlar.").setDMPermission(false).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).toJSON(),
    async execute(interaction) { await showTempVoiceAdminPanel(interaction); }
  },
  prefix: {
    names: ["ozeloda", "özeloda", "tempvoice", "oda-ayar"],
    usage: prefixUsage("ozeloda"),
    async execute(message) { await showTempVoiceAdminPanel(message); }
  },
  help: { description: "Özel oda sistemi kurulum ve ayar paneli: oluşturma kanalı, kategori, roller, limitler.", examples: ["l!ozeloda"] }
};
export default command;
