import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  cleanUserId,
  normalizeReason,
  parseUnwarnInput,
  replyModerationUsage,
  startUnwarnConfirmation
} from "../../utils/moderationActions.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("unwarn")
      .setDescription("Kullanıcının uyarısını kaldırma onay paneli açar.")
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addIntegerOption((option) =>
        option
          .setName("ceza_id")
          .setDescription("Kaldırılacak uyarının Ceza ID numarası (Örnek: 5).")
          .setRequired(false)
          .setMinValue(1)
      )
      .addUserOption((option) =>
        option
          .setName("kullanıcı")
          .setDescription("Uyarısı kaldırılacak kullanıcı (Ceza ID girilmediyse son aktif uyarısı hedeflenir).")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Kullanıcı seçilemiyorsa uyarısı kaldırılacak kullanıcının ID değeri.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("sebep")
          .setDescription("Uyarı kaldırma sebebi.")
          .setMaxLength(512)
          .setRequired(false)
      )
      .toJSON(),
    async execute(interaction, client) {
      const caseNumber = interaction.options.getInteger("ceza_id") ?? undefined;
      const targetId = interaction.options.getUser("kullanıcı")?.id
        ?? cleanUserId(interaction.options.getString("id") ?? "")
        ?? undefined;
      const reason = normalizeReason(interaction.options.getString("sebep"));

      if (caseNumber === undefined && !targetId) {
        await replyModerationUsage(interaction, "Hatalı Kullanım", [
          "Bir Ceza ID numarası girmeli veya uyarısı kaldırılacak bir kullanıcı seçmelisin.",
          "Kullanım: `/unwarn ceza_id:<id> [sebep]` veya `/unwarn kullanıcı:@kişi [sebep]`"
        ]);
        return;
      }

      await startUnwarnConfirmation(interaction, client, {
        ...(caseNumber !== undefined ? { caseNumber } : {}),
        ...(targetId ? { targetId } : {}),
        reason
      });
    }
  },
  prefix: {
    names: ["unwarn", "uyarıkaldır", "uyarikaldir", "uyarısil", "uyarisil"],
    usage: `${prefixUsage("unwarn")} <ceza-id | @kullanıcı> [sebep]`,
    async execute(message, args, client) {
      const input = parseUnwarnInput(args);

      if (!input) {
        await replyModerationUsage(message, "Hatalı Kullanım", [
          "Geçerli bir Ceza ID (ör: `5` veya `#5`) veya kullanıcı mention/ID girmelisin.",
          `Kullanım: \`${prefixUsage("unwarn")} <ceza-id | @kullanıcı> [sebep]\``
        ]);
        return;
      }

      await startUnwarnConfirmation(message, client, input);
    }
  }
};

export default command;
