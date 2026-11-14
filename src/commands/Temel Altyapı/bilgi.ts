import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showOnboarding } from "../../utils/onboardingPanel.js";

const command: LexnayCommand = {
  skipOnboarding: true,
  slash: {
    data: new SlashCommandBuilder().setName("bilgi").setDescription("Lexnay hakkında bilgi, veri kullanımı ve kurulum rehberi; onay durumunu gösterir.").setDMPermission(false).toJSON(),
    async execute(interaction) { await showOnboarding(interaction); }
  },
  prefix: {
    names: ["bilgi", "hakkında", "hakkinda", "gizlilik", "about"],
    usage: prefixUsage("bilgi"),
    async execute(message) { await showOnboarding(message); }
  },
  help: { description: "Lexnay özellikleri, veri ve gizlilik bilgisi, gerekli yetkiler. İlk kullanım onayı buradan verilir.", examples: ["l!bilgi"] }
};
export default command;
