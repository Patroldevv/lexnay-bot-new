import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  cleanUserId,
  normalizeReason,
  parseIdAndReason,
  replyModerationUsage,
  startKickConfirmation
} from "../../utils/moderationActions.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("kick")
      .setDescription("Kullanıcıyı sunucudan atma onay paneli açar.")
      .addUserOption((option) =>
        option
          .setName("kullanıcı")
          .setDescription("Sunucudan atılacak kullanıcı.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Kullanıcı seçilemiyorsa atılacak kullanıcının ID değeri.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("sebep")
          .setDescription("Sunucudan atma sebebi.")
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
          "Kullanım: `/kick kullanıcı:@kişi sebep:<sebep>` veya `/kick id:<kullanıcı-id>`"
        ]);
        return;
      }

      await startKickConfirmation(interaction, client, {
        targetId,
        reason: normalizeReason(interaction.options.getString("sebep"))
      });
    }
  },
  prefix: {
    names: ["kick", "at"],
    usage: `${prefixUsage("kick")} <kullanıcı-id> [sebep]`,
    async execute(message, args, client) {
      const input = parseIdAndReason(args);

      if (!input) {
        await replyModerationUsage(message, "Hatalı Kullanım", [
          "Geçerli bir kullanıcı ID değeri girmelisin.",
          `Kullanım: \`${prefixUsage("kick")} <kullanıcı-id> [sebep]\``
        ]);
        return;
      }

      await startKickConfirmation(message, client, input);
    }
  }
};

export default command;
