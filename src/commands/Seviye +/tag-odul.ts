import { PermissionFlagsBits as P, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showTagRewardPanel } from "../../utils/tagRewardPanel.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder().setName("tag-odul").setDescription("Sunucu tagı rol ve mesaj ödülünü ayarlar.").setDMPermission(false).setDefaultMemberPermissions(P.ManageGuild).toJSON(),
    async execute(interaction) { await showTagRewardPanel(interaction); }
  },
  prefix: {
    names: ["tag-ödül", "tag-odul"],
    usage: prefixUsage("tag-ödül"),
    async execute(message) { await showTagRewardPanel(message); }
  }
};

export default command;
