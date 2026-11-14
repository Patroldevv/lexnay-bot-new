import { MessageFlags, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { componentsV2Flags, infoPanel } from "../../utils/componentsV2.js";
import {
  buildGuildLeaveListPanel,
  buildUserLeavePanel
} from "../../utils/memberLeavePanel.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("neden-aramızda-değil")
      .setDescription("Üyenin sunucudan ayrılma sebebini veya sunucudaki son ayrılma kayıtlarını gösterir.")
      .addUserOption((option) =>
        option
          .setName("kullanıcı")
          .setDescription("Sebebi sorgulanacak kullanıcı. Boş bırakırsan sunucu ayrılma kayıtları açılır.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Kullanıcı seçilemiyorsa sorgulanacak kullanıcı ID değeri.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("sunucu-id")
          .setDescription("Sorgulanacak sunucu ID değeri. Boş bırakırsan bulunduğun sunucu kullanılır.")
          .setRequired(false)
      )
      .toJSON(),
    async execute(interaction, client) {
      const pickedUser = interaction.options.getUser("kullanıcı");
      const rawTargetId = interaction.options.getString("id");
      const rawGuildId = interaction.options.getString("sunucu-id");

      const parsedTargetId = rawTargetId ? cleanSnowflake(rawTargetId) : null;
      if (rawTargetId && !parsedTargetId) {
        await interaction.reply({
          components: infoPanel("Geçersiz Kullanıcı ID", [
            "Geçerli bir Discord kullanıcı ID değeri veya etiketi girmelisin.",
            "Kullanım: `/neden-aramızda-değil id:<kullanıcı-id>`"
          ]) as never,
          flags: MessageFlags.Ephemeral | componentsV2Flags
        });
        return;
      }

      const parsedGuildId = rawGuildId ? cleanSnowflake(rawGuildId) : null;
      if (rawGuildId && !parsedGuildId) {
        await interaction.reply({
          components: infoPanel("Geçersiz Sunucu ID", [
            "Geçerli bir Discord sunucu ID değeri girmelisin.",
            "Kullanım: `/neden-aramızda-değil sunucu-id:<sunucu-id>`"
          ]) as never,
          flags: MessageFlags.Ephemeral | componentsV2Flags
        });
        return;
      }

      const guildId = parsedGuildId ?? interaction.guildId;
      if (!guildId) {
        await interaction.reply({
          components: infoPanel("Sunucu Gerekli", [
            "Bu komutu sunucu içinde kullanmalı veya `sunucu-id` parametresini doldurmalısın."
          ]) as never,
          flags: MessageFlags.Ephemeral | componentsV2Flags
        });
        return;
      }

      const targetId = pickedUser?.id ?? parsedTargetId;
      const components = targetId
        ? await buildUserLeavePanel(client, {
          guildId,
          targetId,
          viewerId: interaction.user.id
        })
        : await buildGuildLeaveListPanel(client, {
          guildId,
          viewerId: interaction.user.id
        });

      await interaction.reply({
        components: components as never,
        flags: MessageFlags.Ephemeral | componentsV2Flags
      });
    }
  },
  prefix: {
    names: [
      "nedenaramızdadeğil",
      "nedenaramizdadegil",
      "neden-aramızda-değil",
      "neden-aramizda-degil"
    ],
    usage: `${prefixUsage("nedenaramızdadeğil")} [kullanıcı | sunucu-id]`,
    async execute(message, args, client) {
      const targetUser = message.mentions.users.first();
      const cleanedArgs = args
        .map((arg) => cleanSnowflake(arg))
        .filter((id): id is string => id !== null);

      const hasInvalidArg = args.some((arg) => !cleanSnowflake(arg));
      if (!targetUser && args.length > 0 && hasInvalidArg && cleanedArgs.length === 0) {
        await message.reply({
          components: infoPanel("Hatalı Kullanım", [
            "Geçerli bir kullanıcı etiketi/ID veya sunucu ID girmelisin.",
            `Kullanım: \`${prefixUsage("nedenaramızdadeğil")} [kullanıcı]\``
          ]) as never,
          flags: componentsV2Flags
        });
        return;
      }

      const targetId = targetUser?.id ?? cleanedArgs[0] ?? null;
      const guildId = (!targetUser && cleanedArgs[1] ? cleanedArgs[1] : null) ?? message.guildId;

      if (!guildId) {
        await message.reply({
          components: infoPanel("Sunucu Gerekli", [
            "Bu komutu sunucu içinde kullanmalı veya kullanıcı ID'sinin ardından sunucu ID girmelisin."
          ]) as never,
          flags: componentsV2Flags
        });
        return;
      }

      const components = targetId
        ? await buildUserLeavePanel(client, {
          guildId,
          targetId,
          viewerId: message.author.id
        })
        : await buildGuildLeaveListPanel(client, {
          guildId,
          viewerId: message.author.id
        });

      await message.reply({
        components: components as never,
        flags: componentsV2Flags
      });
    }
  }
};

export default command;

function cleanSnowflake(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  const match = trimmed.match(/^<?@?!?(\d{17,20})>?$/) ?? trimmed.match(/^(\d{17,20})$/);
  return match?.[1] ?? null;
}
