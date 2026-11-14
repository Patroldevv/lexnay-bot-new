import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  applyAfkNickname,
  buildAfkSetPayload,
  setAfk
} from "../../utils/afkService.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("afk")
      .setDescription("AFK (Klavyeden Uzakta) moduna geçersiniz.")
      .addStringOption((option) =>
        option
          .setName("sebep")
          .setDescription("AFK olma sebebiniz.")
          .setMaxLength(250)
          .setRequired(false)
      )
      .setDMPermission(false)
      .toJSON(),
    async execute(interaction) {
      const reason = interaction.options.getString("sebep")?.trim() || "Belirtilmedi";
      let originalNick: string | null = null;

      if (interaction.inCachedGuild() && interaction.member) {
        originalNick = await applyAfkNickname(interaction.member);
      }

      const afkData = await setAfk(
        interaction.user.id,
        reason,
        originalNick,
        interaction.guildId
      );

      const payload = buildAfkSetPayload(interaction.user, afkData.reason, afkData.createdAt);
      await interaction.reply({
        components: payload.components as never,
        flags: payload.flags
      });
    }
  },
  prefix: {
    names: ["afk"],
    usage: `${prefixUsage("afk")} [sebep]`,
    async execute(message, args) {
      const reason = args.join(" ").trim() || "Belirtilmedi";
      let originalNick: string | null = null;

      if (message.member) {
        originalNick = await applyAfkNickname(message.member);
      }

      const afkData = await setAfk(
        message.author.id,
        reason,
        originalNick,
        message.guild?.id ?? null
      );

      const payload = buildAfkSetPayload(message.author, afkData.reason, afkData.createdAt);
      await message.reply({
        components: payload.components as never,
        flags: payload.flags
      });
    }
  },
  help: {
    category: "Yardımcı",
    description: "AFK (Klavyeden Uzakta) moduna geçmenizi sağlar. Biri sizi etiketlediğinde AFK olduğunuz bildirilir.",
    examples: ["l!afk", "l!afk Yemek yiyorum", "/afk sebep:Ders çalışıyorum"]
  }
};

export default command;
