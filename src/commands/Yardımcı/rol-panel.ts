import { PermissionFlagsBits as P, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showRolePanelAdmin } from "../../utils/rolePanelAdmin.js";
const command: LexnayCommand = {
  slash: { data: new SlashCommandBuilder().setName("rol-panel").setDescription("Menü ve buton rol panellerini oluşturur ve yönetir.").setDMPermission(false).setDefaultMemberPermissions(P.ManageGuild | P.ManageRoles).toJSON(), async execute(i) { await showRolePanelAdmin(i); } },
  prefix: { names: ["rol-panel", "menü-rol", "menu-rol", "buton-rol"], usage: prefixUsage("rol-panel"), async execute(m) { await showRolePanelAdmin(m); } }
};
export default command;
