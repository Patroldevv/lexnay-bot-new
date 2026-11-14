import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  checkCategoryPermission,
  clearPunishmentCategories,
  getPunishmentCategories,
  loadPresetCategories,
  parseLadderString,
  savePunishmentCategories,
  setCategoryRequired,
  showCategoryDetailPanel,
  showCategoryManagementPanel,
  type PunishmentCategoryConfig,
  type PunishmentPresetType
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
          .setDescription("Hazır ceza kategorilerini ve ceza zincirini sunucuya yükler.")
          .addStringOption((opt) =>
            opt
              .setName("şablon")
              .setDescription("Yüklenecek şablon tipi.")
              .addChoices(
                { name: "Standart Şablon (11 Kategori)", value: "standart" },
                { name: "Katı Şablon (Sıkı Ceza)", value: "kati" },
                { name: "Hafif Şablon (Ilımlı/Topluluk)", value: "hafif" }
              )
              .setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("detay")
          .setDescription("Belirtilen ceza kategorisinin kademe ve kurallarını görüntüler.")
          .addStringOption((opt) =>
            opt
              .setName("id")
              .setDescription("Görüntülenecek kategori ID'si.")
              .setRequired(true)
              .setAutocomplete(true)
          )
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
          .setName("düzenle")
          .setDescription("Mevcut bir ceza kategorisini ve ceza zincirini günceller.")
          .addStringOption((opt) =>
            opt.setName("id").setDescription("Düzenlenecek kategori ID'si.").setRequired(true).setAutocomplete(true)
          )
          .addStringOption((opt) =>
            opt.setName("isim").setDescription("Yeni kategori görünen adı.").setRequired(false)
          )
          .addStringOption((opt) =>
            opt.setName("zincir").setDescription("Yeni ceza zinciri adımları.").setRequired(false)
          )
          .addStringOption((opt) =>
            opt.setName("açıklama").setDescription("Yeni kategori açıklaması.").setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("sil")
          .setDescription("Belirtilen ID'ye sahip ceza kategorisini siler.")
          .addStringOption((opt) =>
            opt.setName("id").setDescription("Silinecek kategori ID'si.").setRequired(true).setAutocomplete(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("sıfırla")
          .setDescription("Sunucudaki tüm ceza kategorilerini siler ve sıfırlar.")
      )
      .toJSON(),
    async autocomplete(interaction) {
      const focused = interaction.options.getFocused(true);
      if (focused.name === "id") {
        const guild = interaction.guild;
        if (!guild) return interaction.respond([]);
        const categories = await getPunishmentCategories(guild.id);
        const query = focused.value.toLowerCase();
        const filtered = categories.filter(
          (c) => c.id.toLowerCase().includes(query) || c.name.toLowerCase().includes(query)
        ).slice(0, 25);
        await interaction.respond(
          filtered.map((c) => ({
            name: `${c.name} (${c.id})`,
            value: c.id
          }))
        );
      }
    },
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

      if (sub === "detay") {
        const id = interaction.options.getString("id", true).trim().toLowerCase();
        await showCategoryDetailPanel(interaction, client, id);
        return;
      }

      if (sub === "varsayılan-yükle") {
        const rawPreset = interaction.options.getString("şablon") ?? "standart";
        const preset: PunishmentPresetType = (rawPreset === "kati" || rawPreset === "hafif") ? rawPreset : "standart";
        const cats = await loadPresetCategories(guild.id, preset);
        const presetName = preset === "kati" ? "Katı Şablon" : preset === "hafif" ? "Hafif Şablon" : "Standart Şablon";
        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} Başarıyla **${presetName}** kapsamında **${cats.length}** adet ceza kategorisi yüklendi!\nPaneli açmak için: \`/ceza-kategori panel\``,
          ephemeral: true
        });
        return;
      }

      if (sub === "sıfırla") {
        await clearPunishmentCategories(guild.id);
        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} Sunucudaki tüm ceza kategorileri temizlendi ve sıfırlandı.`,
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

      if (sub === "düzenle") {
        const id = interaction.options.getString("id", true).trim().toLowerCase();
        const categories = await getPunishmentCategories(guild.id);
        const cat = categories.find((c) => c.id === id);

        if (!cat) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} \`${id}\` ID'sine sahip bir kategori bulunamadı.`,
            ephemeral: true
          });
          return;
        }

        const newName = interaction.options.getString("isim")?.trim();
        const newLadderRaw = interaction.options.getString("zincir")?.trim();
        const newDesc = interaction.options.getString("açıklama")?.trim();

        if (newName) cat.name = newName;
        if (newLadderRaw) cat.ladder = parseLadderString(newLadderRaw);
        if (newDesc !== undefined) cat.description = newDesc || undefined;

        await savePunishmentCategories(guild.id, categories);
        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} **${cat.name}** (\`${id}\`) kategorisi başarıyla güncellendi!`,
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
    usage: `${prefixUsage("ceza-kategori")} [panel | varsayılan [standart|katı|hafif] | zorunlu <aç/kapat> | detay <id> | ekle <id> <isim> <zincir> | düzenle <id> <isim> <zincir> | sil <id> | sıfırla]`,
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

      if (firstArg === "detay") {
        const id = args[1]?.trim().toLowerCase();
        if (!id) {
          await replyModerationUsage(message, "Hatalı Kullanım", [
            "Görüntülenecek kategori ID'sini girmelisin.",
            `Kullanım: \`${prefixUsage("ceza-kategori")} detay <kategori-id>\``
          ]);
          return;
        }
        await showCategoryDetailPanel(message, client, id);
        return;
      }

      if (firstArg === "varsayılan" || firstArg === "varsayılan-yükle" || firstArg === "varsayilan") {
        const typeArg = args[1]?.toLowerCase();
        const preset: PunishmentPresetType = (typeArg === "katı" || typeArg === "kati")
          ? "kati"
          : (typeArg === "hafif" ? "hafif" : "standart");
        const cats = await loadPresetCategories(guild.id, preset);
        const presetName = preset === "kati" ? "Katı Şablon" : preset === "hafif" ? "Hafif Şablon" : "Standart Şablon";
        await message.reply(`${emojiMention(emojiler.common.approve)} Başarıyla **${presetName}** kapsamında **${cats.length}** adet hazır ceza kategorisi yüklendi!`);
        return;
      }

      if (firstArg === "sıfırla" || firstArg === "sifirla" || firstArg === "temizle") {
        await clearPunishmentCategories(guild.id);
        await message.reply(`${emojiMention(emojiler.common.approve)} Sunucudaki tüm ceza kategorileri temizlendi ve sıfırlandı.`);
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

      if (firstArg === "düzenle" || firstArg === "duzenle") {
        const id = args[1]?.trim().toLowerCase();
        const name = args[2]?.trim();
        const ladderRaw = args.slice(3).join(" ");

        if (!id) {
          await replyModerationUsage(message, "Hatalı Kullanım", [
            "Düzenlenecek kategori ID'sini belirtmelisin.",
            `Kullanım: \`${prefixUsage("ceza-kategori")} düzenle <id> [yeni-isim] [yeni-zincir]\``
          ]);
          return;
        }

        const categories = await getPunishmentCategories(guild.id);
        const cat = categories.find((c) => c.id === id);

        if (!cat) {
          await message.reply(`${emojiMention(emojiler.common.reject)} \`${id}\` ID'sine sahip bir kategori bulunamadı.`);
          return;
        }

        if (name) cat.name = name;
        if (ladderRaw) cat.ladder = parseLadderString(ladderRaw);

        await savePunishmentCategories(guild.id, categories);
        await message.reply(`${emojiMention(emojiler.common.approve)} **${cat.name}** (\`${id}\`) kategorisi başarıyla güncellendi!`);
        return;
      }

      await showCategoryManagementPanel(message, client);
    }
  }
};

export default command;
