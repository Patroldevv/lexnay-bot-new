import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showUserStats } from "../../utils/statsPanel.js";
import { parseUserTarget } from "../../utils/statsTarget.js";

const command: LexnayCommand = {
  prefix: {
    names: ["u", "user", "kullanıcı", "kullanici"],
    usage: `${prefixUsage("u")} <@üye | ID>`,
    async execute(message, args) {
      const target = parseUserTarget(message, args);
      if (!target) { await message.reply({ content: `Kullanım: \`${prefixUsage("u")} @üye\` — başka bir üyenin istatistik kartı. Kendi kartınız için \`${prefixUsage("me")}\` yazın.`, allowedMentions: { parse: [], repliedUser: false } }); return; }
      await showUserStats(message, target);
    }
  },
  help: { description: "Etiketlenen üyenin mesaj ve ses istatistik kartını gösterir.", examples: ["l!u @üye"] }
};
export default command;
