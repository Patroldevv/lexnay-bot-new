import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showModerationDmPanel } from "../../utils/moderationDmPanel.js";
const command: LexnayCommand = {
  slash: { data: new SlashCommandBuilder().setName("ceza-dm").setDescription("Ceza DM bildirimlerini ve mesaj şablonunu ayarlar.").setDMPermission(false).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).toJSON(), async execute(i) { await showModerationDmPanel(i); } },
  prefix: { names: ["ceza-dm", "cezadm", "ceza-dm-ayar"], usage: prefixUsage("ceza-dm"), async execute(m) { await showModerationDmPanel(m); } }
};
export default command;
