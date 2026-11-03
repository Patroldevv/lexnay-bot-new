import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  cleanUserId,
  normalizeReason,
  parseModerationDuration,
  parseTempbanInput,
  replyModerationUsage,
  startTempbanConfirmation
} from "../../utils/moderationActions.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("tempban")
      .setDescription("Kullanıcıyı süreli yasaklama onay paneli açar.")
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
      .addStringOption((option) =>
        option
          .setName("süre")
          .setDescription("Yasaklama süresi. Örnek: 10dk, 1 saat, 7 gün.")
          .setRequired(true)
      )
      .addUserOption((option) =>
        option
          .setName("kullanıcı")
          .setDescription("Süreli yasaklanacak kullanıcı.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Kullanıcı seçilemiyorsa yasaklanacak kullanıcının ID değeri.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("sebep")
          .setDescription("Süreli yasaklama sebebi.")
          .setMaxLength(512)
          .setRequired(false)
      )
      .addIntegerOption((option) =>
        option
          .setName("mesajları-sil")
          .setDescription("Kullanıcının eski mesajlarından ne kadarı silinsin?")
          .addChoices(
            { name: "Mesaj silme", value: 0 },
            { name: "Son 1 saat", value: 3_600 },
            { name: "Son 6 saat", value: 21_600 },
            { name: "Son 12 saat", value: 43_200 },
            { name: "Son 1 gün", value: 86_400 },
            { name: "Son 3 gün", value: 259_200 },
            { name: "Son 7 gün", value: 604_800 }
          )
          .setRequired(false)
      )
      .toJSON(),
    async execute(interaction, client) {
      const targetId = interaction.options.getUser("kullanıcı")?.id
        ?? cleanUserId(interaction.options.getString("id") ?? "");
      const durationInput = interaction.options.getString("süre", true);
      const durationMs = parseModerationDuration(durationInput, 365 * 24 * 60 * 60 * 1000);

      if (!targetId || !durationMs) {
        await replyModerationUsage(interaction, "Hatalı Kullanım", [
          "Bir kullanıcı seçmeli veya geçerli bir kullanıcı ID değeri girmelisin.",
          "Geçerli bir süre yazmalısın. Örnek: `10dk`, `1 saat`, `7 gün`.",
          "Kullanım: `/tempban süre:7 gün kullanıcı:@kişi sebep:<sebep>` veya `/tempban süre:7 gün id:<kullanıcı-id>`"
        ]);
        return;
      }

      await startTempbanConfirmation(interaction, client, {
        targetId,
        durationMs,
        deleteMessageSeconds: interaction.options.getInteger("mesajları-sil") ?? 0,
        reason: normalizeReason(interaction.options.getString("sebep"))
      });
    }
  },
  prefix: {
    names: ["tempban", "geçiciban", "geciciban", "süreliban", "sureliban"],
    usage: `${prefixUsage("tempban")} <@kullanıcı/id> <süre> [sebep]`,
    async execute(message, args, client) {
      const input = parseTempbanInput(args);

      if (!input) {
        await replyModerationUsage(message, "Hatalı Kullanım", [
          "Geçerli bir kullanıcı etiketi veya ID değeri ve süre girmelisin.",
          `Kullanım: \`${prefixUsage("tempban")} <@kullanıcı/id> <süre> [sebep]\``,
          "Süre örnekleri: `10dk`, `1 saat`, `7 gün`."
        ]);
        return;
      }

      await startTempbanConfirmation(message, client, input);
    }
  }
};

export default command;
