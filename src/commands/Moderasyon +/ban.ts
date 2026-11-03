import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  cleanUserId,
  normalizeReason,
  parseModerationDuration,
  parseIdAndReason,
  replyModerationUsage,
  startBanConfirmation
} from "../../utils/moderationActions.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("ban")
      .setDescription("Kullanıcıyı sunucudan yasaklama onay paneli açar.")
      .addUserOption((option) =>
        option
          .setName("kullanıcı")
          .setDescription("Yasaklanacak kullanıcı.")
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
          .setName("süre")
          .setDescription("Süreli yasaklama süresi. Örnek: 10dk, 1 saat, 2 gün.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("sebep")
          .setDescription("Yasaklama sebebi.")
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
      const durationInput = interaction.options.getString("süre");
      const durationMs = durationInput ? parseModerationDuration(durationInput) : undefined;

      if (!targetId || (durationInput && !durationMs)) {
        await replyModerationUsage(interaction, "Hatalı Kullanım", [
          "Bir kullanıcı seçmeli veya geçerli bir kullanıcı ID değeri girmelisin.",
          "Süre yazarsan örnek formatlar: `10dk`, `1 saat`, `2 gün`.",
          "Kullanım: `/ban kullanıcı:@kişi süre:1 gün sebep:<sebep>` veya `/ban id:<kullanıcı-id>`"
        ]);
        return;
      }

      await startBanConfirmation(interaction, client, {
        targetId,
        ...(durationMs ? { durationMs } : {}),
        deleteMessageSeconds: interaction.options.getInteger("mesajları-sil") ?? 0,
        reason: normalizeReason(interaction.options.getString("sebep"))
      });
    }
  },
  prefix: {
    names: ["ban", "yasakla"],
    usage: `${prefixUsage("ban")} <kullanıcı-id/@kullanıcı> [sebep]`,
    async execute(message, args, client) {
      const input = parseIdAndReason(args);

      if (!input) {
        await replyModerationUsage(message, "Hatalı Kullanım", [
          "Geçerli bir kullanıcı ID değeri girmelisin.",
          `Kullanım: \`${prefixUsage("ban")} <kullanıcı-id> [sebep]\``
        ]);
        return;
      }

      await startBanConfirmation(message, client, input);
    }
  }
};

export default command;
