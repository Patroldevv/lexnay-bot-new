import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  cleanUserId,
  normalizeReason,
  parseModerationDuration,
  parseTimeoutInput,
  replyModerationUsage,
  startTimeoutConfirmation
} from "../../utils/moderationActions.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("timeout")
      .setDescription("ID ile kullanıcıya süreli timeout onay paneli açar.")
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Zaman aşımı verilecek kullanıcının ID değeri.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("süre")
          .setDescription("Zaman aşımı süresi. Örnek: 10dk, 1 saat, 2 gün 5 saat.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("sebep")
          .setDescription("Zaman aşımı sebebi.")
          .setMaxLength(512)
          .setRequired(false)
      )
      .toJSON(),
    async execute(interaction, client) {
      const targetId = cleanUserId(interaction.options.getString("id", true));
      const durationMs = parseModerationDuration(interaction.options.getString("süre", true));

      if (!targetId || !durationMs) {
        await replyModerationUsage(interaction, "Hatalı Kullanım", [
          "Geçerli bir kullanıcı ID değeri ve süre girmelisin.",
          "Süre örnekleri: `10dk`, `1 saat`, `2 gün 5 saat`.",
          "Discord zaman aşımı sınırı en fazla 28 gündür."
        ]);
        return;
      }

      await startTimeoutConfirmation(interaction, client, {
        targetId,
        durationMs,
        reason: normalizeReason(interaction.options.getString("sebep"))
      });
    }
  },
  prefix: {
    names: ["timeout", "zamanaşımı", "zamanasimi"],
    usage: `${prefixUsage("timeout")} <kullanıcı-id> <süre> [sebep]`,
    async execute(message, args, client) {
      const input = parseTimeoutInput(args);

      if (!input) {
        await replyModerationUsage(message, "Hatalı Kullanım", [
          "Geçerli bir kullanıcı ID değeri ve süre girmelisin.",
          `Kullanım: \`${prefixUsage("timeout")} <kullanıcı-id> <süre> [sebep]\``,
          "Süre örnekleri: `10dk`, `1 saat`, `2 gün 5 saat`.",
          "Discord zaman aşımı sınırı en fazla 28 gündür."
        ]);
        return;
      }

      await startTimeoutConfirmation(message, client, input);
    }
  }
};

export default command;
