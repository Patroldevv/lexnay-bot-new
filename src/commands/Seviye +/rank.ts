import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { showLevelRank } from "../../utils/levelPanel.js";
import { prefixUsage } from "../../utils/commandUsage.js";
const command: LexnayCommand = {
  slash: { data: new SlashCommandBuilder().setName("rank").setDescription("Seviye ve XP profilini gösterir.").setDMPermission(false).addUserOption(o => o.setName("üye").setDescription("Profili görüntülenecek üye")).toJSON(), async execute(i) { await showLevelRank(i, i.options.getUser("üye")?.id); } },
  prefix: { names: ["rank", "seviyem"], usage: `${prefixUsage("rank")} [@üye | ID]`, async execute(m, args) { await showLevelRank(m, m.mentions.users.first()?.id ?? args[0]?.replace(/[<@!>]/g, "")); } }
};
export default command;
