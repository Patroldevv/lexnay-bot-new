import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showTopStats } from "../../utils/statsPanel.js";

const command: LexnayCommand = {
  prefix: {
    names: ["t", "top"],
    usage: prefixUsage("top"),
    async execute(message) { await showTopStats(message); }
  },
  help: { description: "Sunucunun en aktif üyelerini ve kanallarını (mesaj ve ses) kartla gösterir.", examples: ["l!top", "l!t"] }
};
export default command;
