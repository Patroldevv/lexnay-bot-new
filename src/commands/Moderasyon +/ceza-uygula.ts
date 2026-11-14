import { clip } from "../../utils/text.js";
import { randomUUID } from "node:crypto";
import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import {
  buildCategoryExecuteConfirmationPayload,
  buildCategorySelectPayload,
  calculateEscalation,
  checkCategoryPermission,
  getCategoryInfractionCount,
  getPunishmentCategories,
  registerCategorySession,
  type CategorySession
} from "../../utils/punishmentCategories.js";
import {
  cleanUserId,
  moderationPermissionError,
  normalizeReason,
  replyModerationUsage
} from "../../utils/moderationActions.js";
import { emojiler, emojiMention } from "../../emojiler.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("ceza-uygula")
      .setDescription("Seçmeli ceza kategorisi ve otomatik katlanan ceza zinciriyle kullanıcıya ceza uygular.")
      .addUserOption((opt) =>
        opt
          .setName("kullanıcı")
          .setDescription("Ceza uygulanacak kullanıcı.")
          .setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName("id")
          .setDescription("Kullanıcı seçilemiyorsa kullanıcı ID'si.")
          .setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName("kategori")
          .setDescription("İhlal edilen ceza kategorisi ID'si (boş bırakılırsa seçim menüsü açılır).")
          .setAutocomplete(true)
          .setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName("sebep")
          .setDescription("Ek ceza sebebi veya yetkili notu.")
          .setMaxLength(512)
          .setRequired(false)
      )
      .toJSON(),
    async autocomplete(interaction) {
      const focused = interaction.options.getFocused(true);
      if (focused.name === "kategori") {
        const guild = interaction.guild;
        if (!guild) return interaction.respond([]);
        const categories = await getPunishmentCategories(guild.id);
        const query = focused.value.toLowerCase();
        const activeCategories = categories.filter((c) => c.enabled);
        const filtered = activeCategories.filter(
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

      const targetId = interaction.options.getUser("kullanıcı")?.id
        ?? cleanUserId(interaction.options.getString("id") ?? "");

      if (!targetId) {
        await replyModerationUsage(interaction, "Hatalı Kullanım", [
          "Bir kullanıcı seçmeli veya geçerli bir kullanıcı ID değeri girmelisin.",
          "Kullanım: `/ceza-uygula kullanıcı:@kişi [kategori:id] [sebep:<not>]`"
        ]);
        return;
      }

      const permissionError = await moderationPermissionError(guild, interaction.user.id, targetId, "warn");
      if (permissionError) {
        await interaction.reply({
          content: `${emojiMention(emojiler.common.reject)} **Yetki Hatası:** ${permissionError}`,
          ephemeral: true
        });
        return;
      }

      const targetUser = await client.users.fetch(targetId).catch(() => null);
      const targetMember = await guild.members.fetch(targetId).catch(() => null);

      if (!targetUser) {
        await interaction.reply({ content: "Hedef kullanıcı bulunamadı.", ephemeral: true });
        return;
      }

      const rawCategory = interaction.options.getString("kategori")?.trim().toLowerCase();
      const customReason = normalizeReason(interaction.options.getString("sebep"));
      const categories = await getPunishmentCategories(guild.id);

      if (categories.length === 0) {
        await interaction.reply({
          content: `${emojiMention(emojiler.common.warning)} Bu sunucuda henüz ceza kategorisi tanımlanmamış.\n\`/ceza-kategori varsayılan-yükle\` komutunu çalıştırarak hazır kategorileri hemen yükleyebilirsin.`,
          ephemeral: true
        });
        return;
      }

      const sessionId = clip(randomUUID(), 12);

      if (rawCategory) {
        const category = categories.find((c) => c.id === rawCategory && c.enabled);
        if (!category) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} \`${rawCategory}\` ID'li aktif bir ceza kategorisi bulunamadı. Mevcut kategorileri görmek için: \`/ceza-kategori panel\``,
            ephemeral: true
          });
          return;
        }

        const prevCount = await getCategoryInfractionCount(guild.id, targetId, category.id);
        const escalation = calculateEscalation(category, prevCount);

        const session: CategorySession = {
          id: sessionId,
          guildId: guild.id,
          actorId: interaction.user.id,
          targetId,
          selectedCategoryId: category.id,
          customReason,
          expires: Date.now() + 10 * 60 * 1000,
          busy: false,
          type: "execute"
        };
        registerCategorySession(session);

        const payload = await buildCategoryExecuteConfirmationPayload(
          guild,
          interaction.user,
          targetUser,
          category,
          escalation.nextInfractionCount,
          escalation.step,
          sessionId,
          customReason
        );

        await interaction.reply(payload as never);
        return;
      }

      const session: CategorySession = {
        id: sessionId,
        guildId: guild.id,
        actorId: interaction.user.id,
        targetId,
        customReason,
        expires: Date.now() + 10 * 60 * 1000,
        busy: false,
        type: "execute"
      };
      registerCategorySession(session);

      const payload = await buildCategorySelectPayload(
        guild,
        interaction.user,
        targetUser,
        targetMember,
        categories,
        sessionId,
        customReason
      );

      await interaction.reply(payload as never);
    }
  },
  prefix: {
    names: ["ceza-uygula", "cezauygula", "cezalandır", "cezalandir", "inflict", "punish", "ceza-kes"],
    usage: `${prefixUsage("ceza-uygula")} <@kullanıcı/id> [kategori-id] [sebep]`,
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

      const targetId = cleanUserId(args[0] ?? "");
      if (!targetId) {
        await replyModerationUsage(message, "Hatalı Kullanım", [
          "Geçerli bir kullanıcı belirtmelisin.",
          `Kullanım: \`${prefixUsage("ceza-uygula")} <@kullanıcı/id> [kategori-id] [sebep]\``
        ]);
        return;
      }

      const permissionError = await moderationPermissionError(guild, message.author.id, targetId, "warn");
      if (permissionError) {
        await replyModerationUsage(message, "Yetki Hatası", [permissionError]);
        return;
      }

      const targetUser = await client.users.fetch(targetId).catch(() => null);
      const targetMember = await guild.members.fetch(targetId).catch(() => null);

      if (!targetUser) {
        await message.reply("Hedef kullanıcı bulunamadı.");
        return;
      }

      const categories = await getPunishmentCategories(guild.id);
      if (categories.length === 0) {
        await message.reply(
          `${emojiMention(emojiler.common.warning)} Bu sunucuda henüz ceza kategorisi tanımlanmamış.\n\`${prefixUsage("ceza-kategori")} varsayılan\` komutuyla hazır kategorileri yükleyebilirsin.`
        );
        return;
      }

      const candidateCategory = args[1]?.toLowerCase();
      const matchedCategory = categories.find((c) => c.id === candidateCategory && c.enabled);
      const customReason = matchedCategory
        ? normalizeReason(args.slice(2).join(" "))
        : normalizeReason(args.slice(1).join(" "));

      const sessionId = clip(randomUUID(), 12);

      if (matchedCategory) {
        const prevCount = await getCategoryInfractionCount(guild.id, targetId, matchedCategory.id);
        const escalation = calculateEscalation(matchedCategory, prevCount);

        const session: CategorySession = {
          id: sessionId,
          guildId: guild.id,
          actorId: message.author.id,
          targetId,
          selectedCategoryId: matchedCategory.id,
          customReason,
          expires: Date.now() + 10 * 60 * 1000,
          busy: false,
          type: "execute"
        };
        registerCategorySession(session);

        const payload = await buildCategoryExecuteConfirmationPayload(
          guild,
          message.author,
          targetUser,
          matchedCategory,
          escalation.nextInfractionCount,
          escalation.step,
          sessionId,
          customReason
        );

        await message.reply(payload as never);
        return;
      }

      const session: CategorySession = {
        id: sessionId,
        guildId: guild.id,
        actorId: message.author.id,
        targetId,
        customReason,
        expires: Date.now() + 10 * 60 * 1000,
        busy: false,
        type: "execute"
      };
      registerCategorySession(session);

      const payload = await buildCategorySelectPayload(
        guild,
        message.author,
        targetUser,
        targetMember,
        categories,
        sessionId,
        customReason
      );

      await message.reply(payload as never);
    }
  }
};

export default command;
