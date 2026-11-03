import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { componentsV2Flags } from "../../utils/componentsV2.js";
import {
  buildOwnerGuildPanel,
  parseOwnerGuildArgs,
  type OwnerGuildPanelOptions
} from "../../utils/ownerGuildPanel.js";

const command: LexnayCommand = {
  ownerOnly: true,
  slash: {
    data: new SlashCommandBuilder()
      .setName("sunucular")
      .setDescription("Botun bulunduğu sunucuları yönetir.")
      .addStringOption((option) =>
        option
          .setName("arama")
          .setDescription("Sunucu adı veya ID ile arama yapar.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("sıralama")
          .setDescription("Sunucuları listeleme sırasını seçer.")
          .setRequired(false)
          .addChoices(
            { name: "Üye sayısı azalan", value: "members-desc" },
            { name: "Üye sayısı artan", value: "members-asc" },
            { name: "İsim A-Z", value: "name-asc" }
          )
      )
      .toJSON(),
    async execute(interaction, client) {
      const options: OwnerGuildPanelOptions = {
        query: interaction.options.getString("arama") ?? "",
        sort:
          (interaction.options.getString("sıralama") as OwnerGuildPanelOptions["sort"]) ??
          "members-desc"
      };

      await interaction.reply({
        components: buildOwnerGuildPanel(client, options) as never,
        flags: componentsV2Flags,
        ephemeral: true
      });
    }
  },
  prefix: {
    names: ["sunucular"],
    usage: "sunucular [arama] [--az|--isim]",
    async execute(message, args, client) {
      await message.reply({
        components: buildOwnerGuildPanel(client, parseOwnerGuildArgs(args)) as never,
        flags: componentsV2Flags
      });
    }
  }
};

export default command;
