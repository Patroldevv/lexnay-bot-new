import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type RoleSelectMenuInteraction
} from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { componentsV2Flags, container, section, textDisplay, thumbnail } from "../../utils/componentsV2.js";
import { getModerationManagerRoleIds, saveModerationManagerRoleIds } from "../../utils/moderationActions.js";
import { emojiler, emojiMention } from "../../emojiler.js";
import type { LexnayClient } from "../../client/LexnayClient.js";

const customIdPrefix = "lexnay-mod-settings";

export function isModerationSettingsComponent(customId: string): boolean {
  return customId.startsWith(`${customIdPrefix}:`);
}

export async function handleModerationSettingsComponent(
  interaction: RoleSelectMenuInteraction,
  client: LexnayClient
): Promise<void> {
  const [, action, ownerId] = interaction.customId.split(":");

  if (action !== "roles" || !ownerId || !interaction.guild) {
    await interaction.deferUpdate().catch(() => null);
    return;
  }

  if (interaction.user.id !== ownerId || interaction.user.id !== interaction.guild.ownerId) {
    await interaction.reply({
      components: buildInfoPanel("Yetki Yok", [
        "Bu paneli sadece sunucu sahibi kullanabilir."
      ]) as never,
      flags: MessageFlags.Ephemeral | componentsV2Flags
    });
    return;
  }

  const selectedRoleIds = interaction.values;
  await saveModerationManagerRoleIds(interaction.guild.id, selectedRoleIds);

  await interaction.update({
    components: (await buildModeratorRolesPanel(interaction, client, selectedRoleIds)) as never,
    flags: componentsV2Flags
  });
}

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("yetkili-ayarla")
      .setDescription("Moderasyon komutlarını kullanabilecek rolleri ayarlar.")
      .toJSON(),
    async execute(interaction, client) {
      if (!interaction.guild) {
        await interaction.reply({
          components: buildInfoPanel("Sunucu Gerekli", [
            "Bu komut sadece sunucularda kullanılabilir."
          ]) as never,
          flags: MessageFlags.Ephemeral | componentsV2Flags
        });
        return;
      }

      if (interaction.user.id !== interaction.guild.ownerId) {
        await interaction.reply({
          components: buildInfoPanel("Yetki Yok", [
            "Moderasyon yetkili rollerini sadece sunucu sahibi ayarlayabilir."
          ]) as never,
          flags: MessageFlags.Ephemeral | componentsV2Flags
        });
        return;
      }

      const roleIds = await getModerationManagerRoleIds(interaction.guild.id);

      await interaction.reply({
        components: (await buildModeratorRolesPanel(interaction, client, roleIds)) as never,
        flags: MessageFlags.Ephemeral | componentsV2Flags
      });
    }
  }
};

async function buildModeratorRolesPanel(
  interaction: ChatInputCommandInteraction | RoleSelectMenuInteraction,
  client: LexnayClient,
  roleIds: string[]
): Promise<Record<string, unknown>[]> {
  const guild = interaction.guild;
  const guildIcon = guild?.iconURL({ size: 256 }) ?? client.user?.displayAvatarURL({ size: 256 }) ?? "";
  const roleLines = roleIds.length
    ? roleIds.map((roleId, index) => `${index + 1}. <@&${roleId}>`).join("\n")
    : "Henüz moderasyon yetkilisi rolü seçilmedi.";

  return [
    container(
      section(
        thumbnail(guildIcon, "Sunucu görseli"),
        textDisplay(`## ${emojiMention(emojiler.moderation.user)} Moderasyon Yetkilileri`),
        textDisplay([
          `**Sunucu:** ${guild?.name ?? "Bilinmiyor"}`,
          "",
          "Aşağıdaki roller ban, unban, kick, timeout ve diğer moderasyon komutlarını kullanabilir.",
          "Sunucu sahibi ve gerekli Discord izinlerine sahip kullanıcılar ayrıca yetkili sayılır.",
          "",
          "**Seçili Roller**",
          roleLines
        ].join("\n"))
      ),
      roleSelect(`${customIdPrefix}:roles:${interaction.user.id}`, roleIds)
    )
  ];
}

function roleSelect(customId: string, selectedRoleIds: string[]): Record<string, unknown> {
  const selectedIds = selectedRoleIds.slice(0, 25);

  return {
    type: 1,
    components: [
      {
        type: 6,
        custom_id: customId,
        placeholder: "Moderatör rolü seç",
        min_values: 0,
        max_values: 25,
        default_values: selectedIds.length
          ? selectedIds.map((roleId) => ({ id: roleId, type: "role" }))
          : undefined
      }
    ]
  };
}

function buildInfoPanel(title: string, lines: string[]): Record<string, unknown>[] {
  return [
    container(
      textDisplay(`## ${emojiMention(emojiler.common.warning)} ${title}`),
      textDisplay(lines.map((line) => `- ${line}`).join("\n"))
    )
  ];
}

export default command;
