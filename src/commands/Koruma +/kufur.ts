import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showProfanityPanel } from "../../utils/profanityPanel.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder().setName("kufur").setDescription("Küfür filtresini ve yasaklı kelime listesini ayarlar.").setDMPermission(false).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).toJSON(),
    async execute(interaction) { await showProfanityPanel(interaction); }
  },
  prefix: {
    names: ["kufur", "küfür", "kufur-filtre"],
    usage: prefixUsage("kufur"),
    async execute(message) { await showProfanityPanel(message); }
  },
  help: { description: "Küfür filtresi: hazır ve özel kelime listesi, muaf rol/kanal, işlemler ve oda adı filtresi.", examples: ["l!kufur"] }
};
export default command;
