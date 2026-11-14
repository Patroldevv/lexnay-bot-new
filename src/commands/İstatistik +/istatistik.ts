import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { showTopStats, showUserStats } from "../../utils/statsPanel.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder().setName("istatistik").setDescription("Sunucu mesaj ve ses istatistiklerini gösterir.").setDMPermission(false)
      .addSubcommand(s => s.setName("kullanici").setDescription("Bir üyenin istatistik kartını gösterir.").addUserOption(o => o.setName("üye").setDescription("Kartı gösterilecek üye (boşsa kendiniz)")))
      .addSubcommand(s => s.setName("top").setDescription("En aktif üyeler ve kanallar sıralamasını gösterir.")).toJSON(),
    async execute(interaction) {
      if (interaction.options.getSubcommand() === "top") await showTopStats(interaction);
      else await showUserStats(interaction, interaction.options.getUser("üye")?.id ?? interaction.user.id);
    }
  }
};
export default command;
