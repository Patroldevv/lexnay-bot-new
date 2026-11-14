import { clip } from "../../utils/text.js";
import {
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Message
} from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { emojiler, emojiMention } from "../../emojiler.js";
import {
  canManageAutoResponders,
  createAutoResponder,
  deleteAutoResponder,
  getAutoResponders,
  saveAutoResponderSettings,
  toggleAutoResponderSystem
} from "../../utils/autoResponderService.js";
import {
  buildAutoResponderMasterPanelPayload,
  showAutoResponderPanel
} from "../../utils/autoResponderPanel.js";
import type { AutoResponderMatchType } from "../../database/schema/autoResponders.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("oto-cevap")
      .setDescription("Gelişmiş Oto-Cevap & Özel Tetikleyici Sistemini yönetir.")
      .setDMPermission(false)
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand((sub) =>
        sub
          .setName("panel")
          .setDescription("Components V2 oto-cevap yönetim panelini açar.")
      )
      .addSubcommand((sub) =>
        sub
          .setName("ekle")
          .setDescription("Yeni bir otomatik yanıtlayıcı ekler.")
          .addStringOption((opt) =>
            opt
              .setName("tetikleyici")
              .setDescription("Cevap verilecek kelime veya cümle.")
              .setRequired(true)
          )
          .addStringOption((opt) =>
            opt
              .setName("yanıt")
              .setDescription("Botun vereceği yanıt (değişken destekli: {user}, {guild.name} vb.).")
              .setRequired(true)
          )
          .addStringOption((opt) =>
            opt
              .setName("eşleşme")
              .setDescription("Eşleşme türü.")
              .addChoices(
                { name: "Tam Eşleşme (Birebir)", value: "exact" },
                { name: "İçerir (Cümle içinde geçerse)", value: "contains" },
                { name: "İle Başlar", value: "startsWith" },
                { name: "İle Biter", value: "endsWith" }
              )
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("sil")
          .setDescription("Belirtilen oto-cevabı kaldırır.")
          .addStringOption((opt) =>
            opt
              .setName("hedef")
              .setDescription("Silinecek oto-cevabın ID'si veya tetikleyici metni.")
              .setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("liste")
          .setDescription("Sunucudaki tüm oto-cevapları sayfalı olarak listeler.")
      )
      .addSubcommand((sub) =>
        sub
          .setName("durum")
          .setDescription("Oto-cevap sistemini açar veya kapatır.")
          .addStringOption((opt) =>
            opt
              .setName("işlem")
              .setDescription("Açmak veya kapatmak için seçin.")
              .setRequired(true)
              .addChoices(
                { name: "Aç (Aktifleştir)", value: "open" },
                { name: "Kapat (Devre Dışı)", value: "close" }
              )
          )
      )
      .toJSON(),

    async execute(interaction: ChatInputCommandInteraction) {
      const guild = interaction.guild;
      if (!guild || !interaction.member) return;

      const member = await guild.members.fetch(interaction.user.id).catch(() => null);
      if (!member || !canManageAutoResponders(member)) {
        await interaction.reply({
          content: `${emojiMention(emojiler.common.reject)} Bu komutu kullanmak için **Yönetici** veya **Sunucuyu Yönet** yetkisine sahip olmalısınız.`,
          ephemeral: true
        });
        return;
      }

      const sub = interaction.options.getSubcommand(false) ?? "panel";

      if (sub === "panel") {
        await showAutoResponderPanel(interaction);
        return;
      }

      if (sub === "ekle") {
        const trigger = interaction.options.getString("tetikleyici", true).trim();
        const response = interaction.options.getString("yanıt", true).trim();
        const matchType = (interaction.options.getString("eşleşme") ?? "exact") as AutoResponderMatchType;

        const created = await createAutoResponder(guild.id, {
          trigger,
          response,
          matchType,
          createdByUserId: interaction.user.id
        });

        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} **Oto-Cevap Başarıyla Eklendi!**\n• Tetikleyici: \`${created.trigger}\`\n• Eşleşme Türü: \`${created.matchType}\`\n• Yanıt: *${clip(created.response, 100)}*`,
          ephemeral: true
        });
        return;
      }

      if (sub === "sil") {
        const target = interaction.options.getString("hedef", true).trim();
        const responders = await getAutoResponders(guild.id);
        const item = responders.find(
          (r) =>
            r.id === target ||
            r.trigger.toLocaleLowerCase("tr-TR") === target.toLocaleLowerCase("tr-TR")
        );

        if (!item) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} \`${target}\` ID veya tetikleyicisine sahip bir oto-cevap bulunamadı.`,
            ephemeral: true
          });
          return;
        }

        await deleteAutoResponder(guild.id, item.id);
        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} \`${item.trigger}\` (\`${item.id}\`) oto-cevabı başarıyla silindi.`,
          ephemeral: true
        });
        return;
      }

      if (sub === "liste") {
        const payload = await buildAutoResponderMasterPanelPayload(guild, { view: "list", page: 1 });
        await interaction.reply(payload);
        return;
      }

      if (sub === "durum") {
        const isOpening = interaction.options.getString("işlem", true) === "open";
        await saveAutoResponderSettings(guild.id, { enabled: isOpening });
        await interaction.reply({
          content: isOpening
            ? `${emojiMention(emojiler.common.approve)} Oto-cevap sistemi sunucunuzda **aktifleştirildi**.`
            : `${emojiMention(emojiler.common.reject)} Oto-cevap sistemi sunucunuzda **devre dışı bırakıldı**.`,
          ephemeral: true
        });
        return;
      }
    }
  },

  prefix: {
    names: ["oto-cevap", "otocevap", "otoyanıt", "oto-yanıt"],
    usage: prefixUsage("oto-cevap"),
    async execute(message: Message, args: string[]) {
      const guild = message.guild;
      if (!guild || !message.member) return;

      const member = await guild.members.fetch(message.author.id).catch(() => null);
      if (!member || !canManageAutoResponders(member)) {
        await message.reply({
          content: `${emojiMention(emojiler.common.reject)} Bu komutu kullanmak için **Yönetici** veya **Sunucuyu Yönet** yetkisine sahip olmalısınız.`
        });
        return;
      }

      const sub = args[0]?.toLocaleLowerCase("tr-TR");

      // Parametresiz çağrıldığında doğrudan master paneli aç
      if (!sub || sub === "panel") {
        await showAutoResponderPanel(message);
        return;
      }

      if (sub === "ekle") {
        const rest = args.slice(1).join(" ");
        if (!rest.includes("|")) {
          await message.reply({
            content: `${emojiMention(emojiler.common.reject)} Hatalı kullanım! Lütfen tetikleyici ve yanıtı **|** işareti ile ayırın.\nÖrnek: \`!oto-cevap ekle sa | Aleyküm selam hoş geldin!\``
          });
          return;
        }

        const [rawTrigger, ...rawResponse] = rest.split("|");
        const trigger = rawTrigger?.trim();
        const response = rawResponse.join("|").trim();

        if (!trigger || !response) {
          await message.reply({
            content: `${emojiMention(emojiler.common.reject)} Tetikleyici veya yanıt boş bırakılamaz.`
          });
          return;
        }

        const created = await createAutoResponder(guild.id, {
          trigger,
          response,
          matchType: "exact",
          createdByUserId: message.author.id
        });

        await message.reply({
          content: `${emojiMention(emojiler.common.approve)} **Oto-Cevap Başarıyla Eklendi!**\n• Tetikleyici: \`${created.trigger}\`\n• Yanıt: *${clip(created.response, 100)}*`
        });
        return;
      }

      if (sub === "sil") {
        const target = args.slice(1).join(" ").trim();
        if (!target) {
          await message.reply({
            content: `${emojiMention(emojiler.common.reject)} Lütfen silmek istediğiniz oto-cevabın ID'sini veya tetikleyici metnini girin.\nÖrnek: \`!oto-cevap sil sa\``
          });
          return;
        }

        const responders = await getAutoResponders(guild.id);
        const item = responders.find(
          (r) =>
            r.id === target ||
            r.trigger.toLocaleLowerCase("tr-TR") === target.toLocaleLowerCase("tr-TR")
        );

        if (!item) {
          await message.reply({
            content: `${emojiMention(emojiler.common.reject)} \`${target}\` bulunamadı.`
          });
          return;
        }

        await deleteAutoResponder(guild.id, item.id);
        await message.reply({
          content: `${emojiMention(emojiler.common.approve)} \`${item.trigger}\` oto-cevabı başarıyla silindi.`
        });
        return;
      }

      if (sub === "liste") {
        const payload = await buildAutoResponderMasterPanelPayload(guild, { view: "list", page: 1 });
        await message.reply(payload);
        return;
      }

      if (sub === "aç" || sub === "aktif") {
        await saveAutoResponderSettings(guild.id, { enabled: true });
        await message.reply({
          content: `${emojiMention(emojiler.common.approve)} Oto-cevap sistemi başarıyla **aktifleştirildi**.`
        });
        return;
      }

      if (sub === "kapat" || sub === "deaktif") {
        await saveAutoResponderSettings(guild.id, { enabled: false });
        await message.reply({
          content: `${emojiMention(emojiler.common.reject)} Oto-cevap sistemi **kapatıldı**.`
        });
        return;
      }

      // Bilinmeyen alt komutsa paneli aç
      await showAutoResponderPanel(message);
    }
  }
};

export default command;
