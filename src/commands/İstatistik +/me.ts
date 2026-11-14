import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showUserStats } from "../../utils/statsPanel.js";
import { parseUserTarget } from "../../utils/statsTarget.js";

const command: LexnayCommand = {
  prefix: {
    names: ["me", "ben"],
    usage: `${prefixUsage("me")} [@üye | ID]`,
    async execute(message, args) { await showUserStats(message, parseUserTarget(message, args) ?? message.author.id); }
  },
  help: { description: "Kendi (veya etiketlenen üyenin) mesaj ve ses istatistik kartını gösterir.", examples: ["l!me", "l!me @üye"] }
};
export default command;
