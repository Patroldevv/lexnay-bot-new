import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  cleanUserId,
  executeMute,
  normalizeMuteReason,
  parseMuteDuration,
  parseMuteInput,
  showMuteEntryPanel
} from "../../utils/muteActions.js";
import { replyModerationUsage } from "../../utils/moderationActions.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("mute")
      .setDescription("Kullanıcıya rol tabanlı mute uygular.")
      .addUserOption((option) =>
        option
          .setName("kullanıcı")
          .setDescription("Mute uygulanacak kullanıcı.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Kullanıcı seçilemiyorsa mute uygulanacak kullanıcının ID değeri.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("süre")
          .setDescription("Süre. Boşsa rol modunda süresiz olur. Örnek: 10dk, 1 saat, 2 gün 5 saat.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("sebep")
          .setDescription("Mute sebebi.")
          .setMaxLength(512)
          .setRequired(false)
      )
      .toJSON(),
    async execute(interaction, client) {
      const targetId = interaction.options.getUser("kullanıcı")?.id
        ?? cleanUserId(interaction.options.getString("id") ?? "");
      const durationText = interaction.options.getString("süre");
      const durationMs = durationText ? parseMuteDuration(durationText) : null;

      if (!targetId) {
        await showMuteEntryPanel(interaction, client);
        return;
      }

      if (durationText && !durationMs) {
        await replyModerationUsage(interaction, "Hatalı Süre", [
          "Geçerli bir süre girmelisin.",
          "Örnekler: `10dk`, `1 saat`, `2 gün 5 saat`, `5sn`."
        ]);
        return;
      }

      await executeMute(interaction, client, {
        targetId,
        ...(durationMs ? { durationMs } : {}),
        reason: normalizeMuteReason(interaction.options.getString("sebep"))
      });
    }
  },
  prefix: {
    names: ["mute", "sustur"],
    usage: `${prefixUsage("mute")} [kullanıcı-id/@kullanıcı] [süre] [sebep]`,
    async execute(message, args, client) {
      if (args.length === 0) {
        await showMuteEntryPanel(message, client);
        return;
      }

      const input = parseMuteInput(args);

      if (!input) {
        await replyModerationUsage(message, "Hatalı Kullanım", [
          "Geçerli bir kullanıcı ID değeri veya etiket girmelisin.",
          `Kullanım: \`${prefixUsage("mute")} <kullanıcı-id/@kullanıcı> [süre] [sebep]\``,
          "Süre boş bırakılırsa rol modunda süresiz mute uygulanır."
        ]);
        return;
      }

      await executeMute(message, client, input);
    }
  }
};

export default command;
