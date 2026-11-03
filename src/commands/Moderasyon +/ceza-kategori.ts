import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  checkCategoryPermission,
  getPunishmentCategories,
  loadDefaultCategories,
  parseLadderString,
  savePunishmentCategories,
  setCategoryRequired,
  showCategoryManagementPanel,
  type PunishmentCategoryConfig
} from "../../utils/punishmentCategories.js";
import { replyModerationUsage } from "../../utils/moderationActions.js";
import { emojiler, emojiMention } from "../../emojiler.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("ceza-kategori")
      .setDescription("Ceza kategorileri ve otomatik katlanan ceza zincirini yönetir.")
      .addSubcommand((sub) =>
        sub
          .setName("panel")
          .setDescription("Ceza kategorileri ve ceza zinciri yönetim panelini açar.")
      )
      .addSubcommand((sub) =>
        sub
          .setName("varsayılan-yükle")
          .setDescription("Hazır 5 adet standart ceza kategorisini ve ceza zincirini sunucuya yükler.")
      )
      .addSubcommand((sub) =>
        sub
          .setName("zorunlu")
          .setDescription("Ceza verirken kategori seçiminin zorunlu olup olmayacağını ayarlar.")
          .addBooleanOption((opt) =>
            opt
              .setName("durum")
              .setDescription("Kategori seçimi zorunlu olsun mu?")
              .setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("ekle")
          .setDescription("Yeni bir ceza kategorisi ve ceza zinciri ekler.")
          .addStringOption((opt) =>
            opt.setName("id").setDescription("Kategori ID değeri (örnek: kufur, reklam, hile).").setRequired(true)
          )
          .addStringOption((opt) =>
            opt.setName("isim").setDescription("Kategori görünen adı (örnek: Küfür ve Hakaret).").setRequired(true)
          )
          .addStringOption((opt) =>
            opt
              .setName("zincir")
              .setDescription("Ceza zinciri adımları (örnek: warn, timeout:10dk, timeout:1st, ban).")
              .setRequired(true)
          )
          .addStringOption((opt) =>
            opt.setName("açıklama").setDescription("Kategori açıklaması.").setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("sil")
          .setDescription("Belirtilen ID'ye sahip ceza kategorisini siler.")
          .addStringOption((opt) =>
            opt.setName("id").setDescription("Silinecek kategori ID'si.").setRequired(true)
          )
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
        await showCategoryManagementPanel(interaction, client);
        return;
      }

      if (sub === "varsayılan-yükle") {
        const cats = await loadDefaultCategories(guild.id);
        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} Başarıyla **${cats.length}** adet hazır ceza kategorisi ve ceza zinciri yüklendi!\nPaneli açmak için: \`/ceza-kategori panel\``,
          ephemeral: true
        });
        return;
      }

      if (sub === "zorunlu") {
        const status = interaction.options.getBoolean("durum", true);
        await setCategoryRequired(guild.id, status);
        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} Ceza kategorisi seçimi zorunluluğu: **${status ? "Açık (Zorunlu)" : "Kapalı (İsteğe Bağlı)"}** olarak ayarlandı.`,
          ephemeral: true
        });
        return;
      }

      if (sub === "ekle") {
        const id = interaction.options.getString("id", true).trim().toLowerCase();
        const name = interaction.options.getString("isim", true).trim();
        const ladderRaw = interaction.options.getString("zincir", true).trim();
        const desc = interaction.options.getString("açıklama")?.trim();

        const ladder = parseLadderString(ladderRaw);
        const categories = await getPunishmentCategories(guild.id);

        const existingIndex = categories.findIndex((c) => c.id === id);
        const newCat: PunishmentCategoryConfig = {
          id,
          name,
          ...(desc ? { description: desc } : {}),
          enabled: true,
          ladder
        };

        if (existingIndex >= 0) {
          categories[existingIndex] = newCat;
        } else {
          categories.push(newCat);
        }

        await savePunishmentCategories(guild.id, categories);
        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} **${name}** (\`${id}\`) kategorisi ve **${ladder.length}** adımlı ceza zinciri başarıyla kaydedildi!`,
          ephemeral: true
        });
        return;
      }

      if (sub === "sil") {
        const id = interaction.options.getString("id", true).trim().toLowerCase();
        const categories = await getPunishmentCategories(guild.id);
        const filtered = categories.filter((c) => c.id !== id);

        if (filtered.length === categories.length) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} \`${id}\` ID'sine sahip bir kategori bulunamadı.`,
            ephemeral: true
          });
          return;
        }

        await savePunishmentCategories(guild.id, filtered);
        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} \`${id}\` ID'li ceza kategorisi silindi.`,
          ephemeral: true
        });
      }
    }
  },
  prefix: {
    names: ["ceza-kategori", "cezakategori", "kategori-ayar", "ceza-zinciri", "cezazinciri"],
    usage: `${prefixUsage("ceza-kategori")} [varsayılan | zorunlu <aç/kapat> | ekle <id> <isim> <zincir> | sil <id>]`,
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

      if (!firstArg || firstArg === "panel" || firstArg === "liste") {
        await showCategoryManagementPanel(message, client);
        return;
      }

      if (firstArg === "varsayılan" || firstArg === "varsayılan-yükle" || firstArg === "varsayilan") {
        const cats = await loadDefaultCategories(guild.id);
        await message.reply(`${emojiMention(emojiler.common.approve)} Başarıyla **${cats.length}** adet hazır ceza kategorisi ve ceza zinciri yüklendi!`);
        return;
      }

      if (firstArg === "zorunlu") {
        const val = args[1]?.toLowerCase();
        const enable = val === "aç" || val === "ac" || val === "1" || val === "true" || val === "evet";
        await setCategoryRequired(guild.id, enable);
        await message.reply(`${emojiMention(emojiler.common.approve)} Kategori seçim zorunluluğu: **${enable ? "Açık (Zorunlu)" : "Kapalı (İsteğe Bağlı)"}** olarak ayarlandı.`);
        return;
      }

      if (firstArg === "sil") {
        const id = args[1]?.trim().toLowerCase();
        if (!id) {
          await replyModerationUsage(message, "Hatalı Kullanım", [
            `Silinecek kategori ID'sini girmelisin.`,
            `Kullanım: \`${prefixUsage("ceza-kategori")} sil <kategori-id>\``
          ]);
          return;
        }

        const categories = await getPunishmentCategories(guild.id);
        const filtered = categories.filter((c) => c.id !== id);

        if (filtered.length === categories.length) {
          await message.reply(`${emojiMention(emojiler.common.reject)} \`${id}\` ID'sine sahip bir kategori bulunamadı.`);
          return;
        }

        await savePunishmentCategories(guild.id, filtered);
        await message.reply(`${emojiMention(emojiler.common.approve)} \`${id}\` ID'li ceza kategorisi başarıyla silindi.`);
        return;
      }

      if (firstArg === "ekle") {
        const id = args[1]?.trim().toLowerCase();
        const name = args[2]?.trim();
        const ladderRaw = args.slice(3).join(" ");

        if (!id || !name || !ladderRaw) {
          await replyModerationUsage(message, "Hatalı Kullanım", [
            "Kategori ID'si, adı ve ceza zinciri adımlarını belirtmelisin.",
            `Kullanım: \`${prefixUsage("ceza-kategori")} ekle <id> <isim> <zincir>\``,
            `Örnek: \`${prefixUsage("ceza-kategori")} ekle hile Hile/Bot warn, timeout:1gün, ban\``
          ]);
          return;
        }

        const ladder = parseLadderString(ladderRaw);
        const categories = await getPunishmentCategories(guild.id);
        const existingIndex = categories.findIndex((c) => c.id === id);

        const newCat: PunishmentCategoryConfig = {
          id,
          name,
          enabled: true,
          ladder
        };

        if (existingIndex >= 0) {
          categories[existingIndex] = newCat;
        } else {
          categories.push(newCat);
        }

        await savePunishmentCategories(guild.id, categories);
        await message.reply(`${emojiMention(emojiler.common.approve)} **${name}** (\`${id}\`) kategorisi ve **${ladder.length}** adımlı ceza zinciri başarıyla kaydedildi!`);
        return;
      }

      await showCategoryManagementPanel(message, client);
    }
  }
};

export default command;
