import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  parseCaseLookupInput,
  showModerationCaseDetail
} from "../../utils/moderationCaseDetailPanel.js";
import { replyModerationUsage } from "../../utils/moderationActions.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("ceza-bilgi")
      .setDescription("Belirtilen Ceza ID veya Global ID'ye ait ceza kaydının detaylarını görüntüler.")
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Sorgulanacak Ceza ID (örnek: #5) veya Global ID (örnek: g:100).")
          .setRequired(true)
      )
      .addBooleanOption((option) =>
        option
          .setName("global")
          .setDescription("Ceza ID'sini sunucu yerine tüm bot genelinde Global ID olarak sorgular.")
          .setRequired(false)
      )
      .toJSON(),
    async execute(interaction, client) {
      const rawId = interaction.options.getString("id", true);
      const isGlobal = interaction.options.getBoolean("global") ?? false;
      const lookup = parseCaseLookupInput([rawId], isGlobal);

      if (!lookup) {
        await replyModerationUsage(interaction, "Hatalı Kullanım", [
          "Geçerli bir sayısal Ceza ID veya Global ID girmelisin.",
          "Kullanım: `/ceza-bilgi id:5` veya `/ceza-bilgi id:105 global:true`"
        ]);
        return;
      }

      await showModerationCaseDetail(interaction, client, lookup);
    }
  },
  prefix: {
    names: ["ceza-bilgi", "ceza", "cezabilgi", "ceza-detay", "cezabilgisi"],
    usage: `${prefixUsage("ceza")} <#ceza-id | ceza-id> [global]`,
    async execute(message, args, client) {
      const lookup = parseCaseLookupInput(args);

      if (!lookup) {
        await replyModerationUsage(message, "Hatalı Kullanım", [
          "Geçerli bir Ceza ID belirtmelisin.",
          `Kullanım: \`${prefixUsage("ceza")} <ceza-id>\` veya \`${prefixUsage("ceza")} global <global-id>\``,
          `Örnek: \`${prefixUsage("ceza")} 5\` veya \`${prefixUsage("ceza")} g:105\``
        ]);
        return;
      }

      await showModerationCaseDetail(message, client, lookup);
    }
  }
};

export default command;
