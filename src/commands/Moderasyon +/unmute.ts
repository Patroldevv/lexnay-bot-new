import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  cleanUserId,
  executeUnmute,
  normalizeMuteReason
} from "../../utils/muteActions.js";
import { parseIdAndReason, replyModerationUsage } from "../../utils/moderationActions.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("unmute")
      .setDescription("Kullanıcının rol tabanlı mute durumunu kaldırır.")
      .addUserOption((option) =>
        option
          .setName("kullanıcı")
          .setDescription("Mute kaldırılacak kullanıcı.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Kullanıcı seçilemiyorsa mute kaldırılacak kullanıcının ID değeri.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("sebep")
          .setDescription("Unmute sebebi.")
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
          "Kullanım: `/unmute kullanıcı:@kişi sebep:<sebep>` veya `/unmute id:<kullanıcı-id>`"
        ]);
        return;
      }

      await executeUnmute(interaction, client, {
        targetId,
        reason: normalizeMuteReason(interaction.options.getString("sebep"))
      });
    }
  },
  prefix: {
    names: ["unmute", "susturmakaldır", "susturmakaldir"],
    usage: `${prefixUsage("unmute")} <kullanıcı-id/@kullanıcı> [sebep]`,
    async execute(message, args, client) {
      const input = parseIdAndReason(args);

      if (!input) {
        await replyModerationUsage(message, "Hatalı Kullanım", [
          "Geçerli bir kullanıcı ID değeri veya etiket girmelisin.",
          `Kullanım: \`${prefixUsage("unmute")} <kullanıcı-id/@kullanıcı> [sebep]\``
        ]);
        return;
      }

      await executeUnmute(message, client, {
        targetId: input.targetId,
        reason: input.reason
      });
    }
  }
};

export default command;
