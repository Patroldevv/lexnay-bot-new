import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { showLevelTop } from "../../utils/levelPanel.js";
import { prefixUsage } from "../../utils/commandUsage.js";
const command: LexnayCommand = {
  slash: { data: new SlashCommandBuilder().setName("top").setDescription("Sunucunun seviye sıralamasını gösterir.").setDMPermission(false).addIntegerOption(o => o.setName("sayfa").setDescription("Sayfa numarası").setMinValue(1).setMaxValue(10000)).toJSON(), async execute(i) { await showLevelTop(i, (i.options.getInteger("sayfa") ?? 1) - 1); } },
  prefix: { names: ["sıralama", "siralama", "seviye-top"], usage: `${prefixUsage("sıralama")} [sayfa]`, async execute(m, args) { const n = Number(args[0] ?? 1); await showLevelTop(m, Number.isFinite(n) ? Math.max(0, Math.min(9999, n - 1)) : 0); } }
};
export default command;
