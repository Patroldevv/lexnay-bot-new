import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  cleanUserId,
  normalizeReason,
  parseIdAndReason,
  replyModerationUsage,
  startUntimeoutConfirmation
} from "../../utils/moderationActions.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("untimeout")
      .setDescription("ID ile kullanıcının zaman aşımını kaldırma onay paneli açar.")
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Zaman aşımı kaldırılacak kullanıcının ID değeri.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("sebep")
          .setDescription("Zaman aşımı kaldırma sebebi.")
          .setMaxLength(512)
          .setRequired(false)
      )
      .toJSON(),
    async execute(interaction, client) {
      const targetId = cleanUserId(interaction.options.getString("id", true));

      if (!targetId) {
        await replyModerationUsage(interaction, "Hatalı Kullanım", [
          "Geçerli bir kullanıcı ID değeri girmelisin.",
          "Kullanım: `/untimeout id:<kullanıcı-id> sebep:<sebep>`"
        ]);
        return;
      }

      await startUntimeoutConfirmation(interaction, client, {
        targetId,
        reason: normalizeReason(interaction.options.getString("sebep"))
      });
    }
  },
  prefix: {
    names: ["untimeout", "timeoutkaldır", "timeoutkaldir"],
    usage: `${prefixUsage("untimeout")} <kullanıcı-id> [sebep]`,
    async execute(message, args, client) {
      const input = parseIdAndReason(args);

      if (!input) {
        await replyModerationUsage(message, "Hatalı Kullanım", [
          "Geçerli bir kullanıcı ID değeri girmelisin.",
          `Kullanım: \`${prefixUsage("untimeout")} <kullanıcı-id> [sebep]\``
        ]);
        return;
      }

      await startUntimeoutConfirmation(message, client, input);
    }
  }
};

export default command;
