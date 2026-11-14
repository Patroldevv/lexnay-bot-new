import {PermissionFlagsBits,SlashCommandBuilder} from "discord.js";
import type {LexnayCommand} from "../../types/command.js";
import {showWelcomePanel} from "../../utils/welcomePanel.js";
import {prefixUsage} from "../../utils/commandUsage.js";
const command:LexnayCommand={
 slash:{data:new SlashCommandBuilder().setName("karsilama").setDescription("Karşılama, ayrılma ve DM bildirim panelini açar.").setDMPermission(false).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).toJSON(),async execute(i){await showWelcomePanel(i);}},
 prefix:{names:["karşılama-panel","karşılama","karsilama-panel","karsilama"],usage:prefixUsage("karşılama-panel"),async execute(m){await showWelcomePanel(m);}},
 help:{examples:[prefixUsage("karşılama-panel")]}
};export default command;
