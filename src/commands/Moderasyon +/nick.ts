import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  cleanUserId,
  normalizeNickname,
  normalizeReason,
  parseNickInput,
  replyModerationUsage,
  startNickConfirmation
} from "../../utils/moderationActions.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("nick")
      .setDescription("Kullanıcının takma adını değiştirme onay paneli açar.")
      .addStringOption((option) =>
        option
          .setName("takma-ad")
          .setDescription("Yeni takma ad. En fazla 32 karakter.")
          .setMaxLength(32)
          .setRequired(true)
      )
      .addUserOption((option) =>
        option
          .setName("kullanıcı")
          .setDescription("Takma adı değiştirilecek kullanıcı.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Kullanıcı seçilemiyorsa kullanıcının ID değeri.")
          .setRequired(false)
      )
      .toJSON(),
    async execute(interaction, client) {
      const targetId = interaction.options.getUser("kullanıcı")?.id
        ?? cleanUserId(interaction.options.getString("id") ?? "");
      const nickname = normalizeNickname(interaction.options.getString("takma-ad", true));

      if (!targetId || !nickname) {
        await replyModerationUsage(interaction, "Hatalı Kullanım", [
          "Bir kullanıcı seçmeli veya geçerli bir kullanıcı ID değeri girmelisin.",
          "Takma ad boş olamaz ve en fazla 32 karakter olabilir.",
          "Kullanım: `/nick takma-ad:<takma-ad> kullanıcı:@kişi` veya `/nick takma-ad:<takma-ad> id:<kullanıcı-id>`"
        ]);
        return;
      }

      await startNickConfirmation(interaction, client, {
        targetId,
        nickname,
        reason: normalizeReason(null)
      });
    }
  },
  prefix: {
    names: ["nick", "isim", "takmaad", "takma-ad"],
    usage: `${prefixUsage("nick")} <@kullanıcı/id> <takma ad>`,
    async execute(message, args, client) {
      const input = parseNickInput(args);

      if (!input) {
        await replyModerationUsage(message, "Hatalı Kullanım", [
          "Geçerli bir kullanıcı etiketi veya ID değeri ve takma ad girmelisin.",
          "Takma ad en fazla 32 karakter olabilir.",
          `Kullanım: \`${prefixUsage("nick")} <@kullanıcı/id> <takma ad>\``
        ]);
        return;
      }

      await startNickConfirmation(message, client, input);
    }
  }
};

export default command;
