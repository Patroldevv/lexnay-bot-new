import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showAdvancedProtectionPanel } from "../../utils/advancedProtectionPanel.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder().setName("koruma-gelismis").setDescription("Raid koruması, kademeli ceza, bot taraması ve yetkili flood sınırını ayarlar.")
      .setDMPermission(false).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).toJSON(),
    async execute(interaction) { await showAdvancedProtectionPanel(interaction); }
  },
  prefix: {
    names: ["koruma-gelismis", "koruma-gelişmiş", "raid"],
    usage: prefixUsage("koruma-gelişmiş"),
    async execute(message) { await showAdvancedProtectionPanel(message); }
  },
  help: { description: "Raid koruması (otomatik jail), kademeli ceza, bot taraması ve yetkili flood sınırı ayarları.", examples: ["l!raid"] }
};
export default command;
