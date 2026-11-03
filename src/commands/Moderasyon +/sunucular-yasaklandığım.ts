import { MessageFlags, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { buildBannedGuildsPanel } from "../../utils/bannedGuildsPanel.js";
import { componentsV2Flags, infoPanel } from "../../utils/componentsV2.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("sunucular-yasaklandığım")
      .setDescription("Botun görebildiği sunucularda bir kullanıcının yasaklı olduğu sunucuları listeler.")
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Sorgulanacak kullanıcı ID değeri. Boş bırakırsan kendini sorgular.")
          .setRequired(false)
      )
      .toJSON(),
    async execute(interaction, client) {
      const rawTargetId = interaction.options.getString("id");
      const targetId = rawTargetId ? cleanUserId(rawTargetId) : interaction.user.id;

      if (!targetId) {
        await interaction.reply({
          components: infoPanel("Hatalı Kullanım", [
            "Geçerli bir kullanıcı ID değeri girmelisin.",
            "Kullanım: `/sunucular-yasaklandığım id:<kullanıcı-id>`"
          ]) as never,
          flags: MessageFlags.Ephemeral | componentsV2Flags
        });
        return;
      }

      const components = await buildBannedGuildsPanel(client, targetId, 0, interaction.user.id);

      await interaction.reply({
        components: components as never,
        flags: MessageFlags.Ephemeral | componentsV2Flags
      });
    }
  }
};

export default command;

function cleanUserId(value: string | null): string | null {
  if (!value) {
    return null;
  }

  const match = value.trim().match(/^<?@?!?(\d{17,20})>?$/) ?? value.trim().match(/^(\d{17,20})$/);
  return match?.[1] ?? null;
}
