import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showMuteSettingsPanel } from "../../utils/muteActions.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("mute-ayar")
      .setDescription("Mute rolünü ve rol tabanlı mute ayarlarını düzenler.")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
      .toJSON(),
    async execute(interaction, client) {
      await showMuteSettingsPanel(interaction, client);
    }
  },
  prefix: {
    names: ["mute-ayar", "muteayar", "susturma-ayar", "susturmaayar"],
    usage: `${prefixUsage("mute-ayar")}`,
    async execute(message, _args, client) {
      await showMuteSettingsPanel(message, client);
    }
  }
};

export default command;
