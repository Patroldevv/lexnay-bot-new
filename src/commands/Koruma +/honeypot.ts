import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { checkCategoryPermission } from "../../utils/punishmentCategories.js";
import { replyModerationUsage } from "../../utils/moderationActions.js";
import { emojiler, emojiMention } from "../../emojiler.js";
import {
  getHoneypotSettings,
  honeypotActionDisplayName,
  refreshHoneypotWarningMessage,
  saveHoneypotSettings,
  setupHoneypotChannel,
  type HoneypotAction
} from "../../utils/honeypotService.js";
import { showHoneypotPanel } from "../../utils/honeypotPanel.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("honeypot")
      .setDescription("HoneyPot AI tuzak kanal güvenlik sistemini yönetir.")
      .setDMPermission(false)
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand((sub) =>
        sub
          .setName("panel")
          .setDescription("HoneyPot AI yönetim ve durum panelini açar.")
      )
      .addSubcommand((sub) =>
        sub
          .setName("kur")
          .setDescription("Otomatik olarak HoneyPot tuzak kanalını kurar ve AI kartını yerleştirir.")
          .addStringOption((opt) =>
            opt.setName("isim").setDescription("Kanal adı (varsayılan: honeypot).").setRequired(false)
          )
          .addStringOption((opt) =>
            opt
              .setName("ceza")
              .setDescription("Uygulanacak ceza türü.")
              .addChoices(
                { name: "Kalıcı Yasaklama (Ban)", value: "ban" },
                { name: "Sunucudan Atma (Kick)", value: "kick" },
                { name: "Karantina (Jail)", value: "jail" },
                { name: "Zamanaşımı (Timeout)", value: "timeout" }
              )
              .setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("ceza")
          .setDescription("Tuzak kanala mesaj atanlara uygulanacak yaptırımı ayarlar.")
          .addStringOption((opt) =>
            opt
              .setName("tür")
              .setDescription("Uygulanacak ceza türü.")
              .addChoices(
                { name: "Kalıcı Yasaklama (Ban)", value: "ban" },
                { name: "Sunucudan Atma (Kick)", value: "kick" },
                { name: "Karantina (Jail)", value: "jail" },
                { name: "Zamanaşımı (Timeout)", value: "timeout" }
              )
              .setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("durum")
          .setDescription("HoneyPot güvenlik sistemini aktif veya pasif yapar.")
          .addBooleanOption((opt) =>
            opt.setName("aktif").setDescription("Sistem aktif olsun mu?").setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("kart-yenile")
          .setDescription("Tuzak kanalındaki AI uyarı kartını ve sayaçlarını tazeler.")
      )
      .addSubcommand((sub) =>
        sub
          .setName("sıfırla")
          .setDescription("HoneyPot yakalanma istatistiklerini sıfırlar.")
      )
      .toJSON(),
    async execute(interaction, client) {
      const guild = interaction.guild;
      if (!guild) {
        await interaction.reply({ content: "Bu komut yalnızca sunucularda kullanılabilir.", ephemeral: true });
        return;
      }

      const hasPerm = await checkCategoryPermission(guild, interaction.user.id);
      if (!hasPerm) {
        await interaction.reply({
          content: `${emojiMention(emojiler.common.reject)} Bu komutu kullanmak için \`Yönetici\` veya ayarlı moderatör rolüne sahip olmalısın.`,
          ephemeral: true
        });
        return;
      }

      const sub = interaction.options.getSubcommand(false) ?? "panel";

      if (sub === "panel") {
        await showHoneypotPanel(interaction, client);
        return;
      }

      if (sub === "kur") {
        const channelName = interaction.options.getString("isim")?.trim();
        const action = interaction.options.getString("ceza") as HoneypotAction | null;

        try {
          const { channel } = await setupHoneypotChannel(guild, client, {
            ...(channelName ? { channelName } : {}),
            ...(action ? { action } : {})
          });

          await interaction.reply({
            content: `${emojiMention(emojiler.common.approve)} **HoneyPot AI Tuzak Kanalı** başarıyla kuruldu: <#${channel.id}>\nPaneli açmak için: \`/honeypot panel\``,
            ephemeral: true
          });
        } catch (error: unknown) {
          const msg = error instanceof Error ? error.message : "Kurulum sırasında hata oluştu.";
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} **Kurulum Başarısız:** ${msg}`,
            ephemeral: true
          });
        }
        return;
      }

      if (sub === "ceza") {
        const newAction = interaction.options.getString("tür", true) as HoneypotAction;
        const updated = await saveHoneypotSettings(guild.id, { action: newAction });
        refreshHoneypotWarningMessage(client, guild, updated).catch(() => null);

        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} HoneyPot cezası **${honeypotActionDisplayName(newAction)}** olarak güncellendi.`,
          ephemeral: true
        });
        return;
      }

      if (sub === "durum") {
        const enable = interaction.options.getBoolean("aktif", true);
        const updated = await saveHoneypotSettings(guild.id, { enabled: enable });
        refreshHoneypotWarningMessage(client, guild, updated).catch(() => null);

        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} HoneyPot sistemi: **${enable ? "Açık (Aktif)" : "Kapalı (Devre Dışı)"}** olarak ayarlandı.`,
          ephemeral: true
        });
        return;
      }

      if (sub === "kart-yenile") {
        const settings = await getHoneypotSettings(guild.id);
        await refreshHoneypotWarningMessage(client, guild, settings);

        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} Tuzak kanalındaki AI uyarı kartı ve istatistik butonları güncellendi.`,
          ephemeral: true
        });
        return;
      }

      if (sub === "sıfırla") {
        const updated = await saveHoneypotSettings(guild.id, {
          triggerCount: 0,
          banCount: 0,
          kickCount: 0,
          jailCount: 0,
          timeoutCount: 0,
          lastTriggeredAt: null,
          lastTriggeredUserId: null
        });
        refreshHoneypotWarningMessage(client, guild, updated).catch(() => null);

        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} HoneyPot yakalanma sayaçları ve istatistikleri sıfırlandı.`,
          ephemeral: true
        });
      }
    }
  },
  prefix: {
    names: ["honeypot", "tuzak-kanal", "tuzakkanal", "bal-kupu", "balkupu"],
    usage: `${prefixUsage("honeypot")} [panel | kur [isim] | ceza <ban/kick/jail/timeout> | aç/kapat | yenile | sıfırla]`,
    async execute(message, args, client) {
      const guild = message.guild;
      if (!guild) {
        await message.reply("Bu komut yalnızca sunucularda kullanılabilir.");
        return;
      }

      const hasPerm = await checkCategoryPermission(guild, message.author.id);
      if (!hasPerm) {
        await replyModerationUsage(message, "Yetki Hatası", [
          "Bu komutu kullanmak için `Yönetici` veya ayarlı moderatör rolüne sahip olmalısın."
        ]);
        return;
      }

      const firstArg = args[0]?.toLowerCase();

      if (!firstArg || firstArg === "panel" || firstArg === "durum-panel") {
        await showHoneypotPanel(message, client);
        return;
      }

      if (firstArg === "kur" || firstArg === "otokur" || firstArg === "setup") {
        const channelName = args[1]?.trim();
        try {
          const { channel } = await setupHoneypotChannel(guild, client, {
            ...(channelName ? { channelName } : {})
          });
          await message.reply(`${emojiMention(emojiler.common.approve)} **HoneyPot AI Tuzak Kanalı** başarıyla kuruldu: <#${channel.id}>`);
        } catch (error: unknown) {
          const msg = error instanceof Error ? error.message : "Kurulum yapılamadı.";
          await message.reply(`${emojiMention(emojiler.common.reject)} **Kurulum Başarısız:** ${msg}`);
        }
        return;
      }

      if (firstArg === "ceza") {
        const val = args[1]?.toLowerCase();
        let targetAction: HoneypotAction = "ban";
        if (val === "kick" || val === "at") targetAction = "kick";
        else if (val === "jail" || val === "karantina") targetAction = "jail";
        else if (val === "timeout" || val === "sustur" || val === "zamanasimi") targetAction = "timeout";
        else targetAction = "ban";

        const updated = await saveHoneypotSettings(guild.id, { action: targetAction });
        refreshHoneypotWarningMessage(client, guild, updated).catch(() => null);

        await message.reply(`${emojiMention(emojiler.common.approve)} HoneyPot cezası **${honeypotActionDisplayName(targetAction)}** olarak güncellendi.`);
        return;
      }

      if (firstArg === "aç" || firstArg === "ac" || firstArg === "aktif") {
        const updated = await saveHoneypotSettings(guild.id, { enabled: true });
        refreshHoneypotWarningMessage(client, guild, updated).catch(() => null);
        await message.reply(`${emojiMention(emojiler.common.approve)} HoneyPot sistemi **Açık (Aktif)** olarak ayarlandı.`);
        return;
      }

      if (firstArg === "kapat" || firstArg === "pasif" || firstArg === "devredisi") {
        const updated = await saveHoneypotSettings(guild.id, { enabled: false });
        refreshHoneypotWarningMessage(client, guild, updated).catch(() => null);
        await message.reply(`${emojiMention(emojiler.common.approve)} HoneyPot sistemi **Kapalı (Devre Dışı)** olarak ayarlandı.`);
        return;
      }

      if (firstArg === "yenile" || firstArg === "tazele") {
        const settings = await getHoneypotSettings(guild.id);
        await refreshHoneypotWarningMessage(client, guild, settings);
        await message.reply(`${emojiMention(emojiler.common.approve)} Tuzak kanalındaki AI uyarı kartı ve sayaçlar yenilendi.`);
        return;
      }

      if (firstArg === "sıfırla" || firstArg === "sifirla" || firstArg === "temizle") {
        const updated = await saveHoneypotSettings(guild.id, {
          triggerCount: 0,
          banCount: 0,
          kickCount: 0,
          jailCount: 0,
          timeoutCount: 0,
          lastTriggeredAt: null,
          lastTriggeredUserId: null
        });
        refreshHoneypotWarningMessage(client, guild, updated).catch(() => null);
        await message.reply(`${emojiMention(emojiler.common.approve)} HoneyPot istatistikleri ve sayaçları sıfırlandı.`);
        return;
      }

      await showHoneypotPanel(message, client);
    }
  }
};

export default command;
