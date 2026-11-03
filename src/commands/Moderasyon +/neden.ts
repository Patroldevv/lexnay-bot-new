import { MessageFlags, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { buildBannedGuildReasonPanel, buildBannedGuildsPanel } from "../../utils/bannedGuildsPanel.js";
import { componentsV2Flags, container, infoPanel, textDisplay } from "../../utils/componentsV2.js";
import { emojiler, emojiMention } from "../../emojiler.js";

const emojis = {
  list: emojiMention(emojiler.common.list),
  banned: emojiMention(emojiler.bannedGuilds.banned),
  user: emojiMention(emojiler.common.user),
  message: emojiMention(emojiler.common.message),
  time: emojiMention(emojiler.common.time)
} as const;

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("neden")
      .setDescription("Neden sistemi komutlarını listeler veya çalıştırır.")
      .addStringOption((option) =>
        option
          .setName("komut")
          .setDescription("Çalıştırılacak neden komutu. Boş bırakırsan komut listesi açılır.")
          .setRequired(false)
          .addChoices(
            { name: "Neden yasaklandım", value: "yasaklandım" },
            { name: "Neden aramızda değil (yakında)", value: "aramızda-değil" },
            { name: "Neden ceza yedim (yakında)", value: "ceza-yedim" }
          )
      )
      .addStringOption((option) =>
        option
          .setName("seçenek")
          .setDescription("Yasak sorgusu modu.")
          .setRequired(false)
          .addChoices(
            { name: "Yasaklandığım sunucular", value: "liste" },
            { name: "Sunucu ID", value: "sunucu" }
          )
      )
      .addStringOption((option) =>
        option
          .setName("sunucu-id")
          .setDescription("Yasak sebebi sorgulanacak sunucu ID değeri.")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("kullanıcı-id")
          .setDescription("Sorgulanacak kullanıcı ID değeri. Boş bırakırsan kendini sorgular.")
          .setRequired(false)
      )
      .toJSON(),
    async execute(interaction, client) {
      const reasonCommand = interaction.options.getString("komut");
      if (!reasonCommand) {
        await interaction.reply({
          components: buildReasonHelpPanel(interaction.user.id) as never,
          flags: MessageFlags.Ephemeral | componentsV2Flags
        });
        return;
      }

      if (reasonCommand !== "yasaklandım") {
        await interaction.reply({
          components: buildComingSoonPanel(reasonCommand) as never,
          flags: MessageFlags.Ephemeral | componentsV2Flags
        });
        return;
      }

      const targetId = cleanSnowflake(interaction.options.getString("kullanıcı-id")) ?? interaction.user.id;
      const mode = interaction.options.getString("seçenek") ?? "liste";

      if (mode === "liste") {
        await interaction.reply({
          components: (await buildBannedGuildsPanel(client, targetId, 0, interaction.user.id)) as never,
          flags: MessageFlags.Ephemeral | componentsV2Flags
        });
        return;
      }

      const guildId = cleanSnowflake(interaction.options.getString("sunucu-id"));
      if (!guildId) {
        await interaction.reply({
          components: infoPanel("Sunucu ID Gerekli", [
            "`Sunucu ID` seçeneğini kullandığında `sunucu-id` alanını doldurmalısın."
          ]) as never,
          flags: MessageFlags.Ephemeral | componentsV2Flags
        });
        return;
      }

      await interaction.reply({
        components: (await buildBannedGuildReasonPanel(client, targetId, guildId, interaction.user.id)) as never,
        flags: MessageFlags.Ephemeral | componentsV2Flags
      });
    }
  },
  prefix: {
    names: ["neden"],
    usage: "neden [yasaklandım] [sunucular|sunucu-id] [kullanıcı-id]",
    async execute(message, args, client) {
      const subcommand = args.shift()?.toLocaleLowerCase("tr-TR");
      if (!subcommand) {
        await message.reply({
          components: buildReasonHelpPanel(message.author.id) as never,
          flags: componentsV2Flags
        });
        return;
      }

      if (["aramızda-değil", "aramizda-degil", "ceza-yedim", "cezayedim"].includes(subcommand)) {
        await message.reply({
          components: buildComingSoonPanel(subcommand) as never,
          flags: componentsV2Flags
        });
        return;
      }

      if (subcommand !== "yasaklandım" && subcommand !== "yasaklandim") {
        await message.reply({
          components: buildReasonHelpPanel(message.author.id) as never,
          flags: componentsV2Flags
        });
        return;
      }

      const first = args.shift();
      const targetId = cleanSnowflake(args.shift()) ?? message.author.id;

      if (!first || ["sunucular", "liste"].includes(first.toLocaleLowerCase("tr-TR"))) {
        await message.reply({
          components: (await buildBannedGuildsPanel(client, targetId, 0, message.author.id)) as never,
          flags: componentsV2Flags
        });
        return;
      }

      const guildId = cleanSnowflake(first);
      if (!guildId) {
        await message.reply({
          components: infoPanel("Sunucu ID Gerekli", [
            "Geçerli bir sunucu ID değeri girmelisin."
          ]) as never,
          flags: componentsV2Flags
        });
        return;
      }

      await message.reply({
        components: (await buildBannedGuildReasonPanel(client, targetId, guildId, message.author.id)) as never,
        flags: componentsV2Flags
      });
    }
  }
};

export default command;

function buildReasonHelpPanel(viewerId: string): Record<string, unknown>[] {
  return [
    container(
      textDisplay(
        [
          `## ${emojis.list} Neden Sistemi`,
          "",
          "Aşağıdaki komutlar kullanıcıların ceza ve ayrılma sebeplerini öğrenmesi için hazırlanır.",
          "",
          `### ${emojis.banned} Neden Yasaklandım`,
          "● `/neden komut:Neden yasaklandım seçenek:Yasaklandığım sunucular`",
          "● `/neden komut:Neden yasaklandım seçenek:Sunucu ID sunucu-id:<sunucu-id>`",
          "",
          `### ${emojis.user} Neden Aramızda Değil (yakında)`,
          "● Üyenin sunucudan ayrılma sebebini gösterecek: atıldı, yasaklandı, kendi ayrıldı veya bilinmiyor.",
          "",
          `### ${emojis.message} Neden Ceza Yedim (yakında)`,
          "● Sunucu ID ile kullanıcının katıldığı tarihten itibaren yediği cezaları ve sebeplerini listeleyecek.",
          "",
          `-# Komutu kullanan: <@${viewerId}>`
        ].join("\n")
      )
    )
  ];
}

function buildComingSoonPanel(reasonCommand: string): Record<string, unknown>[] {
  const title = reasonCommand.includes("ceza") ? "Neden Ceza Yedim" : "Neden Aramızda Değil";
  return infoPanel(`${title} Yakında`, [
    "Bu neden komutu henüz tamamlanmadı.",
    "Komut listeye eklendi; aktif olunca buradan çalışacak."
  ]);
}

function cleanSnowflake(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }

  const match = value.trim().match(/^<?@?!?(\d{17,20})>?$/) ?? value.trim().match(/^(\d{17,20})$/);
  return match?.[1] ?? null;
}
