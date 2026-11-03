import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { componentsV2Flags, container, textDisplay } from "../../utils/componentsV2.js";
import {
  buildGiveawayHomePanel,
  canUseGiveawayPanel,
  canUseGiveawayPanelData,
  giveawayPanelPermissionMessage
} from "../../utils/giveawayPanel.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("çekiliş")
      .setDescription("Çekiliş yönetim panelini açar.")
      .toJSON(),
    async execute(interaction) {
      if (!interaction.guildId) {
        await interaction.reply({
          content: "Bu komut sadece sunucularda kullanılabilir.",
          ephemeral: true
        });
        return;
      }

      const roles = interaction.member?.roles;
      const roleIds = Array.isArray(roles)
        ? roles
        : roles && typeof roles === "object" && "cache" in roles
          ? [...roles.cache.keys()]
          : [];
      const canUsePanel = await canUseGiveawayPanelData(
        interaction.guildId,
        Boolean(interaction.memberPermissions?.has("Administrator")),
        Boolean(interaction.memberPermissions?.has("ManageGuild")),
        roleIds
      );

      if (!canUsePanel) {
        const permissionMessage = await giveawayPanelPermissionMessage(interaction.guildId);
        await interaction.reply({
          components: [
            container(
              textDisplay(
                [
                  "## İşlem Başarısız",
                  permissionMessage
                ].join("\n")
              )
            )
          ] as never,
          flags: componentsV2Flags,
          ephemeral: true
        });
        return;
      }

      await interaction.reply({
        components: (await buildGiveawayHomePanel(interaction.guildId, interaction.user.id)) as never,
        flags: componentsV2Flags
      });
    }
  },
  prefix: {
    names: ["çekiliş", "cekilis"],
    usage: "çekiliş",
    async execute(message) {
      if (!message.guildId) {
        return;
      }

      if (!(await canUseGiveawayPanel(message.member))) {
        const permissionMessage = await giveawayPanelPermissionMessage(message.guildId);
        await message.reply({
          components: [
            container(
              textDisplay(
                [
                  "## İşlem Başarısız",
                  permissionMessage
                ].join("\n")
              )
            )
          ] as never,
          flags: componentsV2Flags
        });
        return;
      }

      await message.reply({
        components: (await buildGiveawayHomePanel(message.guildId, message.author.id)) as never,
        flags: componentsV2Flags
      });
    }
  }
};

export default command;
