import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  cleanUserId,
  normalizeReason,
  parseIdAndReason,
  replyModerationUsage,
  startWarnConfirmation
} from "../../utils/moderationActions.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("warn")
      .setDescription("Kullanıcıyı uyarma onay paneli açar.")
      .addUserOption((option) =>
        option
          .setName("kullanıcı")
          .setDescription("Uyarılacak kullanıcı.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Kullanıcı seçilemiyorsa uyarılacak kullanıcının ID değeri.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("sebep")
          .setDescription("Uyarı sebebi.")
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
          "Kullanım: `/warn kullanıcı:@kişi sebep:<sebep>` veya `/warn id:<kullanıcı-id>`"
        ]);
        return;
      }

      await startWarnConfirmation(interaction, client, {
        targetId,
        reason: normalizeReason(interaction.options.getString("sebep"))
      });
    }
  },
  prefix: {
    names: ["warn", "uyar", "uyarı", "uyari"],
    usage: `${prefixUsage("warn")} <kullanıcı-id/@kullanıcı> [sebep]`,
    async execute(message, args, client) {
      const input = parseIdAndReason(args);

      if (!input) {
        await replyModerationUsage(message, "Hatalı Kullanım", [
          "Geçerli bir kullanıcı ID değeri girmelisin.",
          `Kullanım: \`${prefixUsage("warn")} <kullanıcı-id> [sebep]\``
        ]);
        return;
      }

      await startWarnConfirmation(message, client, input);
    }
  }
};

export default command;
