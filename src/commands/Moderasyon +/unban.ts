import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  cleanUserId,
  normalizeReason,
  parseIdAndReason,
  replyModerationUsage,
  startUnbanConfirmation
} from "../../utils/moderationActions.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("unban")
      .setDescription("Kullanıcının sunucu yasağını kaldırma onay paneli açar.")
      .addUserOption((option) =>
        option
          .setName("kullanıcı")
          .setDescription("Yasağı kaldırılacak kullanıcı.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Kullanıcı seçilemiyorsa yasağı kaldırılacak kullanıcının ID değeri.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("sebep")
          .setDescription("Yasak kaldırma sebebi.")
          .setMaxLength(512)
          .setRequired(false)
      )
      .toJSON(),
    async execute(interaction, client) {
      const targetId = interaction.options.getUser("kullanıcı")?.id
        ?? cleanUserId(interaction.options.getString("id") ?? "");

      if (!targetId) {
        await replyModerationUsage(interaction, "Hatalı Kullanım", [
          "Bir kullanıcı seçmeli veya geçerli bir kullanıcı ID değeri girmelisin.",
          "Kullanım: `/unban kullanıcı:@kişi sebep:<sebep>` veya `/unban id:<kullanıcı-id>`"
        ]);
        return;
      }

      await startUnbanConfirmation(interaction, client, {
        targetId,
        reason: normalizeReason(interaction.options.getString("sebep"))
      });
    }
  },
  prefix: {
    names: ["unban", "yasakkaldır", "yasakkaldir"],
    usage: `${prefixUsage("unban")} <kullanıcı-id> [sebep]`,
    async execute(message, args, client) {
      const input = parseIdAndReason(args);

      if (!input) {
        await replyModerationUsage(message, "Hatalı Kullanım", [
          "Geçerli bir kullanıcı ID değeri girmelisin.",
          `Kullanım: \`${prefixUsage("unban")} <kullanıcı-id> [sebep]\``
        ]);
        return;
      }

      await startUnbanConfirmation(message, client, input);
    }
  }
};

export default command;
