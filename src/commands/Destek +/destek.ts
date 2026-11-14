import {
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type TextChannel
} from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { emojiler, emojiMention } from "../../emojiler.js";
import {
  addMemberToTicket,
  addTicketBlacklist,
  claimTicket,
  closeTicket,
  deleteTicketCategory,
  deleteTicketChannel,
  ensureDefaultTicketCategories,
  getBlacklistedUsers,
  getStaffFeedbackStats,
  getTicketByChannel,
  getTicketCategories,
  getTicketCategory,
  getTicketSettings,
  getTicketStats,
  isUserBlacklisted,
  lockTicket,
  recordTicketFeedback,
  removeMemberFromTicket,
  removeTicketBlacklist,
  reopenTicket,
  saveTicketCategory,
  saveTicketSettings,
  setTicketPriority,
  unclaimTicket,
  unlockTicket
} from "../../utils/ticketService.js";
import {
  buildTicketOpenPanel,
  buildTicketSettingsOverview,
  showTicketMasterPanel
} from "../../utils/ticketPanel.js";
import { buildTranscriptAttachments, fetchTicketMessages } from "../../utils/ticketTranscript.js";
import type { TicketPriority } from "../../database/schema/tickets.js";

const command: LexnayCommand = {
  slash: {
    data: new SlashCommandBuilder()
      .setName("destek")
      .setDescription("Gelişmiş Destek & Bilet Sistemini yönetir.")
      .setDMPermission(false)
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand((sub) =>
        sub
          .setName("panel")
          .setDescription("Belirtilen kanala Components V2 bilet açılış panelini gönderir.")
          .addChannelOption((opt) =>
            opt
              .setName("kanal")
              .setDescription("Panelin gönderileceği metin kanalı (varsayılan: bu kanal).")
              .addChannelTypes(ChannelType.GuildText)
              .setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub.setName("ayarlar").setDescription("Bilet sistemi yapılandırma panelini açar.")
      )
      .addSubcommand((sub) =>
        sub
          .setName("kapat")
          .setDescription("İçinde bulunduğunuz bilet kanalını kapatır.")
          .addStringOption((opt) =>
            opt.setName("sebep").setDescription("Kapatma gerekçesi.").setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("kategori-ekle")
          .setDescription("Yeni bir destek departmanı / kategorisi ekler.")
          .addStringOption((opt) =>
            opt.setName("id").setDescription("Kategori ID (örn: teknik, siparis).").setRequired(true)
          )
          .addStringOption((opt) =>
            opt.setName("isim").setDescription("Kategori adı (örn: Teknik Destek).").setRequired(true)
          )
          .addStringOption((opt) =>
            opt.setName("açıklama").setDescription("Kısa açıklama.").setRequired(true)
          )
          .addRoleOption((opt) =>
            opt.setName("rol").setDescription("Bu kategoriye özel yetkili rolü.").setRequired(false)
          )
          .addChannelOption((opt) =>
            opt
              .setName("kategori_kanalı")
              .setDescription("Biletlerin açılacağı Discord üst kategorisi.")
              .addChannelTypes(ChannelType.GuildCategory)
              .setRequired(false)
          )
          .addStringOption((opt) =>
            opt
              .setName("kategori_id")
              .setDescription("Biletlerin açılacağı Discord üst kategori ID'si (kanal seçimi yerine ID ile).")
              .setRequired(false)
          )
          .addStringOption((opt) =>
            opt
              .setName("soru")
              .setDescription("Kullanıcı bilet açarken sorulacak form sorusu/özet.")
              .setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("kategori-bağla")
          .setDescription("Bir departmanın açılacağı Discord üst kategorisini ID ile bağlar.")
          .addStringOption((opt) =>
            opt.setName("departman").setDescription("Departman ID'si veya adı (örn: genel, vip).").setRequired(true)
          )
          .addStringOption((opt) =>
            opt
              .setName("kategori_id")
              .setDescription("Discord Kategori Kanal ID'si (Kaldırmak için '0' veya 'kaldır').")
              .setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("kategori-sil")
          .setDescription("Mevcut bir destek kategorisini kaldırır.")
          .addStringOption((opt) =>
            opt.setName("id").setDescription("Silinecek kategori ID'si.").setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub.setName("kategori-liste").setDescription("Sunucudaki tüm destek kategorilerini listeler.")
      )
      .addSubcommand((sub) =>
        sub.setName("üstlen").setDescription("Açık bilet talebini üzerinize alır.")
      )
      .addSubcommand((sub) =>
        sub.setName("bırak").setDescription("Üzerinize aldığınız biletin üstlenmesini bırakır.")
      )
      .addSubcommand((sub) =>
        sub.setName("kilitle").setDescription("Bilette kullanıcının yazmasını dondurur.")
      )
      .addSubcommand((sub) =>
        sub.setName("aç").setDescription("Bilet kilidini veya kapatılmış bileti yeniden açar.")
      )
      .addSubcommand((sub) =>
        sub.setName("sil").setDescription("Kapatılmış bir bilet kanalını kalıcı olarak siler.")
      )
      .addSubcommand((sub) =>
        sub
          .setName("ekle")
          .setDescription("Bilet kanalına bir kullanıcı ekler.")
          .addUserOption((opt) =>
            opt.setName("kullanıcı").setDescription("Eklenecek üye.").setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("çıkar")
          .setDescription("Bilet kanalından bir kullanıcıyı çıkarır.")
          .addUserOption((opt) =>
            opt.setName("kullanıcı").setDescription("Çıkarılacak üye.").setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("öncelik")
          .setDescription("Bilet öncelik durumunu günceller.")
          .addStringOption((opt) =>
            opt
              .setName("seviye")
              .setDescription("Öncelik seviyesi.")
              .addChoices(
                { name: "🟢 Düşük", value: "low" },
                { name: "🟡 Normal", value: "normal" },
                { name: "🔴 Yüksek", value: "high" },
                { name: "🚨 Acil", value: "urgent" }
              )
              .setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub.setName("transcript").setDescription("Mevcut biletin anlık dökümünü oluşturur.")
      )
      .addSubcommand((sub) =>
        sub
          .setName("karaliste-ekle")
          .setDescription("Bir kullanıcının bilet açmasını engeller.")
          .addUserOption((opt) =>
            opt.setName("kullanıcı").setDescription("Engellenecek üye.").setRequired(true)
          )
          .addStringOption((opt) =>
            opt.setName("sebep").setDescription("Engelleme gerekçesi.").setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("karaliste-çıkar")
          .setDescription("Kullanıcının bilet açma engelini kaldırır.")
          .addUserOption((opt) =>
            opt.setName("kullanıcı").setDescription("Engeli kaldırılacak üye.").setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("istatistik")
          .setDescription("Bilet sistemi istatistiklerini ve yetkili puanlarını raporlar.")
          .addUserOption((opt) =>
            opt
              .setName("yetkili")
              .setDescription("Belirli bir yetkilinin puan karnesini ve değerlendirmelerini görüntüler.")
              .setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("anket")
          .setDescription("Bilet kapatıldığında gönderilen memnuniyet anketini açar veya kapatır.")
          .addStringOption((opt) =>
            opt
              .setName("durum")
              .setDescription("Anket durumu")
              .addChoices(
                { name: "Açık", value: "ac" },
                { name: "Kapalı", value: "kapat" }
              )
              .setRequired(false)
          )
      )
      .toJSON(),
    async execute(interaction, client) {
      const guild = interaction.guild;
      if (!guild) return;

      const sub = interaction.options.getSubcommand();

      if (sub === "panel") {
        const channelOption = interaction.options.getChannel("kanal") as TextChannel | null;
        if (!channelOption) {
          await showTicketMasterPanel(interaction, client, "main");
          return;
        }

        const settings = await getTicketSettings(guild.id);
        const categories = await ensureDefaultTicketCategories(guild.id);
        const panelPayload = buildTicketOpenPanel(settings, categories, client);

        const msg = await channelOption.send(panelPayload as any);
        await saveTicketSettings(guild.id, {
          panelChannelId: channelOption.id,
          panelMessageId: msg.id
        });

        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} Destek paneli <#${channelOption.id}> kanalına başarıyla gönderildi.`,
          ephemeral: true
        });
        return;
      }

      if (sub === "ayarlar") {
        await showTicketMasterPanel(interaction, client, "main");
        return;
      }

      if (sub === "kapat") {
        const ticket = await getTicketByChannel(interaction.channelId);
        if (!ticket) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} Bu komut yalnızca açık bir bilet kanalında kullanılabilir.`,
            ephemeral: true
          });
          return;
        }

        const reason = interaction.options.getString("sebep") ?? undefined;
        await interaction.reply({
          content: `${emojiMention(emojiler.common.warning)} Bilet kapatma işlemi başlatıldı...`,
          ephemeral: true
        });
        await closeTicket(ticket.id, interaction.user, interaction.channel as TextChannel, client, reason);
        return;
      }

      if (sub === "kategori-ekle") {
        const id = interaction.options.getString("id", true).toLowerCase().replace(/[^a-z0-9_-]/g, "");
        const name = interaction.options.getString("isim", true);
        const description = interaction.options.getString("açıklama", true);
        const role = interaction.options.getRole("rol");
        const categoryChannel = interaction.options.getChannel("kategori_kanalı");
        const categoryIdInput = interaction.options.getString("kategori_id")?.trim();
        const question = interaction.options.getString("soru") ?? null;

        let parentCategoryId: string | null = null;
        if (categoryChannel) {
          parentCategoryId = categoryChannel.id;
        } else if (categoryIdInput) {
          const fetched =
            guild.channels.cache.get(categoryIdInput) ??
            (await guild.channels.fetch(categoryIdInput).catch(() => null));
          if (!fetched || fetched.type !== ChannelType.GuildCategory) {
            await interaction.reply({
              content: `${emojiMention(emojiler.common.reject)} Belirtilen ID (\`${categoryIdInput}\`) geçerli bir Discord Kategori kanalı değil.`,
              ephemeral: true
            });
            return;
          }
          parentCategoryId = fetched.id;
        }

        await saveTicketCategory(guild.id, {
          id: `${guild.id}-${id}`,
          guildId: guild.id,
          name,
          description,
          emojiJson: null,
          staffRoleIds: role ? [role.id] : [],
          parentCategoryId,
          modalPrompt: question,
          namingFormat: `${id}-{number}`,
          orderIndex: 0
        });

        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} **${name}** departmanı başarıyla eklendi.${
            parentCategoryId ? ` (Kategori: <#${parentCategoryId}> - \`${parentCategoryId}\`)` : ""
          }`,
          ephemeral: true
        });
        return;
      }

      if (sub === "kategori-bağla") {
        const deptInput = interaction.options.getString("departman", true).trim().toLowerCase();
        const catIdInput = interaction.options.getString("kategori_id", true).trim();

        const categories = await getTicketCategories(guild.id);
        const category =
          categories.find((c) => c.id.toLowerCase() === deptInput || c.id === `${guild.id}-${deptInput}`) ??
          categories.find((c) => c.name.toLowerCase() === deptInput);

        if (!category) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} \`${deptInput}\` adında veya ID'sine sahip departman bulunamadı.`,
            ephemeral: true
          });
          return;
        }

        if (
          catIdInput === "0" ||
          catIdInput.toLowerCase() === "kaldır" ||
          catIdInput.toLowerCase() === "yok" ||
          catIdInput.toLowerCase() === "reset"
        ) {
          await saveTicketCategory(guild.id, {
            ...category,
            parentCategoryId: null
          });
          await interaction.reply({
            content: `${emojiMention(emojiler.common.approve)} **${category.name}** departmanının özel Discord kategorisi kaldırıldı. Artık varsayılan kategoride açılacak.`,
            ephemeral: true
          });
          return;
        }

        const fetched =
          guild.channels.cache.get(catIdInput) ??
          (await guild.channels.fetch(catIdInput).catch(() => null));
        if (!fetched || fetched.type !== ChannelType.GuildCategory) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} Belirtilen ID (\`${catIdInput}\`) sunucuda geçerli bir Discord Kategori kanalı değil.`,
            ephemeral: true
          });
          return;
        }

        await saveTicketCategory(guild.id, {
          ...category,
          parentCategoryId: fetched.id
        });

        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} **${category.name}** departmanı başarıyla **${fetched.name}** (\`${fetched.id}\`) kategorisine bağlandı! Artık bu departmanda açılan biletler bu kategori altında oluşturulacak.`,
          ephemeral: true
        });
        return;
      }

      if (sub === "kategori-sil") {
        const id = interaction.options.getString("id", true);
        const fullId = id.startsWith(guild.id) ? id : `${guild.id}-${id}`;
        const deleted = await deleteTicketCategory(guild.id, fullId);

        await interaction.reply({
          content: deleted
            ? `${emojiMention(emojiler.common.approve)} Departman başarıyla silindi.`
            : `${emojiMention(emojiler.common.reject)} Departman bulunamadı.`,
          ephemeral: true
        });
        return;
      }

      if (sub === "kategori-liste") {
        const categories = await getTicketCategories(guild.id);
        if (categories.length === 0) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.warning)} Henüz tanımlanmış bir destek kategorisi bulunmuyor.`,
            ephemeral: true
          });
          return;
        }

        const lines = categories.map(
          (c, idx) =>
            `${idx + 1}. **${c.name}** (\`${c.id}\`)\n   • Açıklama: ${c.description}\n   • Üst Kategori: ${
              c.parentCategoryId ? `<#${c.parentCategoryId}>` : "Varsayılan"
            }\n   • Özel Rol: ${c.staffRoleIds.length > 0 ? c.staffRoleIds.map((r) => `<@&${r}>`).join(", ") : "Yok"}`
        );

        const embed = new EmbedBuilder()
          .setTitle(`${emojiMention(emojiler.common.list)} Destek Departmanları`)
          .setDescription(lines.join("\n\n"))
          .setColor(0x00a8fc);

        await interaction.reply({ embeds: [embed], ephemeral: true });
        return;
      }

      if (sub === "üstlen") {
        const ticket = await getTicketByChannel(interaction.channelId);
        if (!ticket) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`,
            ephemeral: true
          });
          return;
        }
        const res = await claimTicket(ticket.id, interaction.user, interaction.channel as TextChannel);
        await interaction.reply({ content: res.message, ephemeral: true });
        return;
      }

      if (sub === "bırak") {
        const ticket = await getTicketByChannel(interaction.channelId);
        if (!ticket) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`,
            ephemeral: true
          });
          return;
        }
        const res = await unclaimTicket(ticket.id, interaction.user, interaction.channel as TextChannel);
        await interaction.reply({ content: res.message, ephemeral: true });
        return;
      }

      if (sub === "kilitle") {
        const ticket = await getTicketByChannel(interaction.channelId);
        if (!ticket) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`,
            ephemeral: true
          });
          return;
        }
        const res = await lockTicket(ticket.id, interaction.user, interaction.channel as TextChannel);
        await interaction.reply({ content: res.message, ephemeral: true });
        return;
      }

      if (sub === "aç") {
        const ticket = await getTicketByChannel(interaction.channelId);
        if (!ticket) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`,
            ephemeral: true
          });
          return;
        }
        if (ticket.status === "closed") {
          const res = await reopenTicket(ticket.id, interaction.user, interaction.channel as TextChannel);
          await interaction.reply({ content: res.message, ephemeral: true });
          return;
        }
        const res = await unlockTicket(ticket.id, interaction.user, interaction.channel as TextChannel);
        await interaction.reply({ content: res.message, ephemeral: true });
        return;
      }

      if (sub === "sil") {
        const ticket = await getTicketByChannel(interaction.channelId);
        if (!ticket) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`,
            ephemeral: true
          });
          return;
        }
        if (ticket.status !== "closed") {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.warning)} Bu bilet henüz kapatılmamış. Kanalı kalıcı olarak silmek için önce \`/destek kapat\` ile bileti kapatmalısınız.`,
            ephemeral: true
          });
          return;
        }
        await interaction.reply({
          content: `${emojiMention(emojiler.common.warning)} Bilet kanalı silme işlemi başlatıldı...`,
          ephemeral: true
        });
        await deleteTicketChannel(ticket.id, interaction.user, interaction.channel as TextChannel, client);
        return;
      }

      if (sub === "ekle") {
        const ticket = await getTicketByChannel(interaction.channelId);
        if (!ticket) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`,
            ephemeral: true
          });
          return;
        }
        const user = interaction.options.getUser("kullanıcı", true);
        const member = await guild.members.fetch(user.id).catch(() => null);
        if (!member) {
          await interaction.reply({ content: "Kullanıcı sunucuda bulunamadı.", ephemeral: true });
          return;
        }
        const res = await addMemberToTicket(ticket.id, member, interaction.channel as TextChannel);
        await interaction.reply({ content: res.message, ephemeral: true });
        return;
      }

      if (sub === "çıkar") {
        const ticket = await getTicketByChannel(interaction.channelId);
        if (!ticket) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`,
            ephemeral: true
          });
          return;
        }
        const user = interaction.options.getUser("kullanıcı", true);
        const member = await guild.members.fetch(user.id).catch(() => null);
        if (!member) {
          await interaction.reply({ content: "Kullanıcı sunucuda bulunamadı.", ephemeral: true });
          return;
        }
        const res = await removeMemberFromTicket(ticket.id, member, interaction.channel as TextChannel);
        await interaction.reply({ content: res.message, ephemeral: true });
        return;
      }

      if (sub === "öncelik") {
        const ticket = await getTicketByChannel(interaction.channelId);
        if (!ticket) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`,
            ephemeral: true
          });
          return;
        }
        const priority = interaction.options.getString("seviye", true) as TicketPriority;
        const res = await setTicketPriority(ticket.id, priority, interaction.user, interaction.channel as TextChannel);
        await interaction.reply({ content: res.message, ephemeral: true });
        return;
      }

      if (sub === "transcript") {
        const ticket = await getTicketByChannel(interaction.channelId);
        if (!ticket) {
          await interaction.reply({
            content: `${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`,
            ephemeral: true
          });
          return;
        }
        await interaction.deferReply({ ephemeral: true });
        const channel = interaction.channel as TextChannel;
        const category = await getTicketCategory(guild.id, ticket.categoryId);
        const messages = await fetchTicketMessages(channel, 1000);
        const { htmlFile, txtFile } = buildTranscriptAttachments({
          guild,
          channel,
          ticket,
          category,
          messages,
          closedBy: null,
          closedReason: "Manuel Komut Çıktısı"
        });
        await interaction.editReply({
          content: `${emojiMention(emojiler.common.list)} Konuşma geçmişi oluşturuldu:`,
          files: [htmlFile, txtFile]
        });
        return;
      }

      if (sub === "karaliste-ekle") {
        const targetUser = interaction.options.getUser("kullanıcı", true);
        const reason = interaction.options.getString("sebep") ?? undefined;
        await addTicketBlacklist(guild.id, targetUser.id, interaction.user.id, reason);
        await interaction.reply({
          content: `${emojiMention(emojiler.common.approve)} <@${targetUser.id}> destek karalistesine eklendi. Artık bilet açamaz.`,
          ephemeral: true
        });
        return;
      }

      if (sub === "karaliste-çıkar") {
        const targetUser = interaction.options.getUser("kullanıcı", true);
        const removed = await removeTicketBlacklist(guild.id, targetUser.id);
        await interaction.reply({
          content: removed
            ? `${emojiMention(emojiler.common.approve)} <@${targetUser.id}> karalisteden çıkarıldı.`
            : `${emojiMention(emojiler.common.reject)} Bu kullanıcı karalistede değil.`,
          ephemeral: true
        });
        return;
      }

      if (sub === "istatistik") {
        const targetStaffUser = interaction.options.getUser("yetkili");

        if (targetStaffUser) {
          const staffStats = await getStaffFeedbackStats(guild.id, targetStaffUser.id);
          const starsDisplay =
            `5 ⭐ : **${staffStats.starBreakdown[5]}**\n` +
            `4 ⭐ : **${staffStats.starBreakdown[4]}**\n` +
            `3 ⭐ : **${staffStats.starBreakdown[3]}**\n` +
            `2 ⭐ : **${staffStats.starBreakdown[2]}**\n` +
            `1 ⭐ : **${staffStats.starBreakdown[1]}**`;

          const recentLines =
            staffStats.feedbacks.length > 0
              ? staffStats.feedbacks
                  .slice(0, 5)
                  .map(
                    (f) =>
                      `• <@${f.userId}>: ${"⭐".repeat(f.rating)} (${f.rating}/5) — <t:${Math.floor(
                        new Date(f.createdAt).getTime() / 1000
                      )}:R>`
                  )
                  .join("\n")
              : "_Henüz değerlendirme kaydedilmemiş._";

          const embed = new EmbedBuilder()
            .setTitle(`${emojiMention(emojiler.protection.system)} Yetkili Memnuniyet Karnesi: ${targetStaffUser.username}`)
            .setColor(0x00a8fc)
            .addFields(
              { name: "Yetkili", value: `<@${targetStaffUser.id}> (\`${targetStaffUser.id}\`)`, inline: true },
              { name: "Ortalama Memnuniyet", value: `⭐ **${staffStats.avgRating} / 5.0**`, inline: true },
              { name: "Toplam Değerlendirme", value: `${staffStats.feedbacksCount} oy`, inline: true },
              { name: "İlgilenilen Bilet", value: `${staffStats.totalTickets} adet`, inline: true },
              { name: "Yıldız Dağılımı", value: starsDisplay, inline: false },
              { name: "Son Alınan Değerlendirmeler", value: recentLines, inline: false }
            )
            .setTimestamp();

          await interaction.reply({ embeds: [embed], ephemeral: true });
          return;
        }

        const stats = await getTicketStats(guild.id);
        const leaderboardLines =
          stats.staffLeaderboard.length > 0
            ? stats.staffLeaderboard
                .slice(0, 5)
                .map((s, idx) => {
                  const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : "•";
                  return `${medal} <@${s.staffId}> — **⭐ ${s.avgRating} / 5.0** (${s.count} değerlendirme)`;
                })
                .join("\n")
            : "_Henüz yetkili bazında değerlendirme bulunmuyor._";

        const recentLines =
          stats.recentFeedbacks.length > 0
            ? stats.recentFeedbacks
                .map((f) => {
                  const staffStr = f.staffId ? `<@${f.staffId}>` : "Genel Destek";
                  return `• <@${f.userId}> ➔ ${staffStr}: ${"⭐".repeat(f.rating)} (${f.rating}/5)`;
                })
                .join("\n")
            : "_Henüz geri bildirim bulunmuyor._";

        const embed = new EmbedBuilder()
          .setTitle(`${emojiMention(emojiler.protection.system)} Destek & Bilet İstatistikleri`)
          .setColor(0x00a8fc)
          .addFields(
            { name: "Toplam Bilet", value: `${stats.totalCount} adet`, inline: true },
            { name: "Açık Biletler", value: `${stats.openCount} adet`, inline: true },
            { name: "Kapatılan Biletler", value: `${stats.closedCount} adet`, inline: true },
            { name: "Ortalama Memnuniyet", value: `⭐ **${stats.avgRating} / 5.0**`, inline: true },
            { name: "Toplam Değerlendirme", value: `${stats.feedbacksCount} oy`, inline: true },
            { name: "🏆 Yetkili Memnuniyet Sıralaması", value: leaderboardLines, inline: false },
            { name: "🕒 Son Alınan Değerlendirmeler", value: recentLines, inline: false }
          )
          .setFooter({ text: "Belirli bir yetkilinin karnesi için: /destek istatistik yetkili:@üye" })
          .setTimestamp();

        await interaction.reply({ embeds: [embed], ephemeral: true });
        return;
      }

      if (sub === "anket") {
        const statusOption = interaction.options.getString("durum");
        const settings = await getTicketSettings(guild.id);
        let nextState: boolean;

        if (statusOption === "ac") {
          nextState = true;
        } else if (statusOption === "kapat") {
          nextState = false;
        } else {
          nextState = !settings.dmFeedbackSurvey;
        }

        await saveTicketSettings(guild.id, { dmFeedbackSurvey: nextState });

        await interaction.reply({
          content: nextState
            ? `${emojiMention(emojiler.common.approve)} Bilet memnuniyet anketi sistemi başarıyla **açıldı** (Bilet kapatıldığında kullanıcılara 1-5 ⭐ puanlama gönderilecek).`
            : `${emojiMention(emojiler.common.approve)} Bilet memnuniyet anketi sistemi başarıyla **kapatıldı** (Bilet kapatıldığında kullanıcılara anket gönderilmeyecek).`,
          ephemeral: true
        });
        return;
      }
    }
  },
  prefix: {
    names: ["destek", "ticket", "bilet", "talep"],
    usage: `${prefixUsage("destek")} [panel [kanal] | ayarlar | anket [aç|kapat] | kapat [sebep] | sil | kategori-ekle | kategori-bağla | kategori-sil | kategori-liste | üstlen | bırak | kilitle | aç | ekle <@üye> | çıkar <@üye> | öncelik <seviye> | transcript | karaliste-ekle <@üye> | karaliste-çıkar <@üye> | istatistik]`,
    async execute(message, args, client) {
      const guild = message.guild;
      if (!guild) return;

      if (!message.member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
        await message.reply({
          content: `${emojiMention(emojiler.common.reject)} Bu komutu kullanmak için **Sunucuyu Yönet** yetkisine sahip olmalısınız.`
        });
        return;
      }

      const firstArg = args[0]?.toLowerCase();

      // Parametresiz kullanım, "panel" (kanal belirtilmemişse), "ayarlar" veya "menü" doğrudan Merkezi Paneli açar
      if (
        !firstArg ||
        (firstArg === "panel" && !args[1] && !message.mentions.channels.first()) ||
        firstArg === "ayarlar" ||
        firstArg === "menü" ||
        firstArg === "menu"
      ) {
        await showTicketMasterPanel(message, client, "main");
        return;
      }

      const sub = firstArg;

      if (sub === "panel") {
        const targetChannel =
          message.mentions.channels.first() ??
          (guild.channels.cache.get(args[1] ?? "") as TextChannel | undefined);

        if (!targetChannel || !targetChannel.isTextBased()) {
          await message.reply(`${emojiMention(emojiler.common.reject)} Geçerli bir metin kanalı bulunamadı.`);
          return;
        }

        const settings = await getTicketSettings(guild.id);
        const categories = await ensureDefaultTicketCategories(guild.id);
        const panelPayload = buildTicketOpenPanel(settings, categories, client);

        const msg = await (targetChannel as TextChannel).send(panelPayload as any);
        await saveTicketSettings(guild.id, {
          panelChannelId: targetChannel.id,
          panelMessageId: msg.id
        });

        await message.reply(
          `${emojiMention(emojiler.common.approve)} Destek paneli <#${targetChannel.id}> kanalına gönderildi.`
        );
        return;
      }

      if (sub === "kategori-liste") {
        const categories = await getTicketCategories(guild.id);
        if (categories.length === 0) {
          await message.reply(`${emojiMention(emojiler.common.warning)} Henüz tanımlanmış bir departman bulunmuyor.`);
          return;
        }

        const lines = categories.map(
          (c, idx) =>
            `${idx + 1}. **${c.name}** (\`${c.id}\`)\n   • Açıklama: ${c.description}\n   • Kategori Kanalı: ${
              c.parentCategoryId ? `<#${c.parentCategoryId}> (\`${c.parentCategoryId}\`)` : "Varsayılan"
            }\n   • Özel Yetkili: ${c.staffRoleIds.length > 0 ? c.staffRoleIds.map((r) => `<@&${r}>`).join(", ") : "Yok"}`
        );

        const embed = new EmbedBuilder()
          .setTitle(`${emojiMention(emojiler.common.list)} Destek Departmanları`)
          .setDescription(lines.join("\n\n"))
          .setColor(0x00a8fc);

        await message.reply({ embeds: [embed] });
        return;
      }

      if (sub === "kategori-bağla") {
        const deptInput = args[1]?.toLowerCase();
        const catIdInput = args[2]?.trim();

        if (!deptInput || !catIdInput) {
          await message.reply(
            `Kullanım: \`${prefixUsage("destek")} kategori-bağla <departman_id> <kategori_id>\`\n(Kategoriyi kaldırmak için kategori_id yerine \`0\` veya \`kaldır\` yazabilirsiniz)`
          );
          return;
        }

        const categories = await getTicketCategories(guild.id);
        const category =
          categories.find((c) => c.id.toLowerCase() === deptInput || c.id === `${guild.id}-${deptInput}`) ??
          categories.find((c) => c.name.toLowerCase() === deptInput);

        if (!category) {
          await message.reply(
            `${emojiMention(emojiler.common.reject)} \`${deptInput}\` adında veya ID'sine sahip departman bulunamadı.`
          );
          return;
        }

        if (
          catIdInput === "0" ||
          catIdInput.toLowerCase() === "kaldır" ||
          catIdInput.toLowerCase() === "yok" ||
          catIdInput.toLowerCase() === "reset"
        ) {
          await saveTicketCategory(guild.id, {
            ...category,
            parentCategoryId: null
          });
          await message.reply(
            `${emojiMention(emojiler.common.approve)} **${category.name}** departmanının özel Discord kategorisi kaldırıldı. Artık varsayılan kategoride açılacak.`
          );
          return;
        }

        // Clean any mention tags if passed as <#id>
        const cleanCatId = catIdInput.replace(/[^0-9]/g, "");
        const fetched =
          guild.channels.cache.get(cleanCatId) ??
          (await guild.channels.fetch(cleanCatId).catch(() => null));

        if (!fetched || fetched.type !== ChannelType.GuildCategory) {
          await message.reply(
            `${emojiMention(emojiler.common.reject)} Belirtilen ID (\`${catIdInput}\`) sunucuda geçerli bir Discord Kategori kanalı değil.`
          );
          return;
        }

        await saveTicketCategory(guild.id, {
          ...category,
          parentCategoryId: fetched.id
        });

        await message.reply(
          `${emojiMention(emojiler.common.approve)} **${category.name}** departmanı başarıyla **${fetched.name}** (\`${fetched.id}\`) kategorisine bağlandı! Artık bu departmanda açılan biletler bu kategori altında oluşturulacak.`
        );
        return;
      }

      if (sub === "kategori-ekle") {
        // Format: l!destek kategori-ekle <id> <isim> <açıklama...> [kategori_id]
        if (!args[1] || !args[2] || !args[3]) {
          await message.reply(
            `Kullanım: \`${prefixUsage("destek")} kategori-ekle <id> <isim> <açıklama> [kategori_id]\``
          );
          return;
        }

        const rawId = args[1].toLowerCase().replace(/[^a-z0-9_-]/g, "");
        const rawName = args[2];
        const remaining = args.slice(3);

        let parentCategoryId: string | null = null;
        const lastArg = remaining[remaining.length - 1];
        if (lastArg && (/^\d{17,20}$/.test(lastArg) || /^<#\d{17,20}>$/.test(lastArg))) {
          const cleanId = lastArg.replace(/[^0-9]/g, "");
          const fetched =
            guild.channels.cache.get(cleanId) ??
            (await guild.channels.fetch(cleanId).catch(() => null));
          if (fetched && fetched.type === ChannelType.GuildCategory) {
            parentCategoryId = fetched.id;
            remaining.pop();
          }
        }

        const description = remaining.join(" ") || "Genel Destek Departmanı";

        await saveTicketCategory(guild.id, {
          id: `${guild.id}-${rawId}`,
          guildId: guild.id,
          name: rawName,
          description,
          emojiJson: null,
          staffRoleIds: [],
          parentCategoryId,
          modalPrompt: null,
          namingFormat: `${rawId}-{number}`,
          orderIndex: 0
        });

        await message.reply(
          `${emojiMention(emojiler.common.approve)} **${rawName}** departmanı başarıyla eklendi.${
            parentCategoryId ? ` (Kategori: <#${parentCategoryId}> - \`${parentCategoryId}\`)` : ""
          }`
        );
        return;
      }

      if (sub === "kategori-sil") {
        const id = args[1];
        if (!id) {
          await message.reply(`Kullanım: \`${prefixUsage("destek")} kategori-sil <departman_id>\``);
          return;
        }
        const fullId = id.startsWith(guild.id) ? id : `${guild.id}-${id}`;
        const deleted = await deleteTicketCategory(guild.id, fullId);

        await message.reply(
          deleted
            ? `${emojiMention(emojiler.common.approve)} Departman başarıyla silindi.`
            : `${emojiMention(emojiler.common.reject)} Departman bulunamadı.`
        );
        return;
      }

      if (sub === "kapat") {
        const ticket = await getTicketByChannel(message.channelId);
        if (!ticket) {
          await message.reply(`${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`);
          return;
        }
        const reason = args.slice(1).join(" ") || undefined;
        await message.reply(`${emojiMention(emojiler.common.warning)} Bilet kapatılıyor...`);
        await closeTicket(ticket.id, message.author, message.channel as TextChannel, client, reason);
        return;
      }

      if (sub === "öncelik") {
        const ticket = await getTicketByChannel(message.channelId);
        if (!ticket) {
          await message.reply(`${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`);
          return;
        }
        const input = args[1]?.toLowerCase();
        let priority: TicketPriority | null = null;
        if (input === "düşük" || input === "low") priority = "low";
        else if (input === "normal") priority = "normal";
        else if (input === "yüksek" || input === "high") priority = "high";
        else if (input === "acil" || input === "urgent") priority = "urgent";

        if (!priority) {
          await message.reply("Geçerli bir seviye belirtin: `düşük`, `normal`, `yüksek`, `acil`");
          return;
        }
        const res = await setTicketPriority(ticket.id, priority, message.author, message.channel as TextChannel);
        await message.reply(res.message);
        return;
      }

      if (sub === "üstlen") {
        const ticket = await getTicketByChannel(message.channelId);
        if (!ticket) {
          await message.reply(`${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`);
          return;
        }
        const res = await claimTicket(ticket.id, message.author, message.channel as TextChannel);
        await message.reply(res.message);
        return;
      }

      if (sub === "bırak") {
        const ticket = await getTicketByChannel(message.channelId);
        if (!ticket) {
          await message.reply(`${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`);
          return;
        }
        const res = await unclaimTicket(ticket.id, message.author, message.channel as TextChannel);
        await message.reply(res.message);
        return;
      }

      if (sub === "kilitle") {
        const ticket = await getTicketByChannel(message.channelId);
        if (!ticket) {
          await message.reply(`${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`);
          return;
        }
        const res = await lockTicket(ticket.id, message.author, message.channel as TextChannel);
        await message.reply(res.message);
        return;
      }

      if (sub === "aç" || sub === "yeniden-aç" || sub === "reopen") {
        const ticket = await getTicketByChannel(message.channelId);
        if (!ticket) {
          await message.reply(`${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`);
          return;
        }
        if (ticket.status === "closed") {
          const res = await reopenTicket(ticket.id, message.author, message.channel as TextChannel);
          await message.reply(res.message);
          return;
        }
        const res = await unlockTicket(ticket.id, message.author, message.channel as TextChannel);
        await message.reply(res.message);
        return;
      }

      if (sub === "sil") {
        const ticket = await getTicketByChannel(message.channelId);
        if (!ticket) {
          await message.reply(`${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`);
          return;
        }
        if (ticket.status !== "closed") {
          await message.reply(
            `${emojiMention(emojiler.common.warning)} Bu bilet henüz kapatılmamış. Kanalı kalıcı olarak silmek için önce \`l!destek kapat\` ile bileti kapatmalısınız.`
          );
          return;
        }
        await message.reply(`${emojiMention(emojiler.common.warning)} Bilet kanalı siliniyor...`);
        await deleteTicketChannel(ticket.id, message.author, message.channel as TextChannel, client);
        return;
      }

      if (sub === "ekle") {
        const ticket = await getTicketByChannel(message.channelId);
        if (!ticket) {
          await message.reply(`${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`);
          return;
        }
        const targetMember = message.mentions.members?.first() ?? (await guild.members.fetch(args[1] ?? "").catch(() => null));
        if (!targetMember) {
          await message.reply("Kullanıcı bulunamadı. Kullanım: `l!destek ekle @kullanıcı`");
          return;
        }
        const res = await addMemberToTicket(ticket.id, targetMember, message.channel as TextChannel);
        await message.reply(res.message);
        return;
      }

      if (sub === "çıkar") {
        const ticket = await getTicketByChannel(message.channelId);
        if (!ticket) {
          await message.reply(`${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`);
          return;
        }
        const targetMember = message.mentions.members?.first() ?? (await guild.members.fetch(args[1] ?? "").catch(() => null));
        if (!targetMember) {
          await message.reply("Kullanıcı bulunamadı. Kullanım: `l!destek çıkar @kullanıcı`");
          return;
        }
        const res = await removeMemberFromTicket(ticket.id, targetMember, message.channel as TextChannel);
        await message.reply(res.message);
        return;
      }

      if (sub === "transcript") {
        const ticket = await getTicketByChannel(message.channelId);
        if (!ticket) {
          await message.reply(`${emojiMention(emojiler.common.reject)} Bu komut yalnızca bilet kanalında kullanılabilir.`);
          return;
        }
        const channel = message.channel as TextChannel;
        const category = await getTicketCategory(guild.id, ticket.categoryId);
        const messages = await fetchTicketMessages(channel, 1000);
        const { htmlFile, txtFile } = buildTranscriptAttachments({
          guild,
          channel,
          ticket,
          category,
          messages,
          closedBy: null,
          closedReason: "Manuel Prefix Çıktısı"
        });
        await message.reply({
          content: `${emojiMention(emojiler.common.list)} Konuşma dökümü oluşturuldu:`,
          files: [htmlFile, txtFile]
        });
        return;
      }

      if (sub === "karaliste-ekle") {
        const targetUser = message.mentions.users.first() ?? (await client.users.fetch(args[1] ?? "").catch(() => null));
        if (!targetUser) {
          await message.reply("Kullanım: `l!destek karaliste-ekle @kullanıcı [sebep]`");
          return;
        }
        const reason = args.slice(2).join(" ") || undefined;
        await addTicketBlacklist(guild.id, targetUser.id, message.author.id, reason);
        await message.reply(`${emojiMention(emojiler.common.approve)} <@${targetUser.id}> destek karalistesine eklendi.`);
        return;
      }

      if (sub === "karaliste-çıkar") {
        const targetUser = message.mentions.users.first() ?? (await client.users.fetch(args[1] ?? "").catch(() => null));
        if (!targetUser) {
          await message.reply("Kullanım: `l!destek karaliste-çıkar @kullanıcı`");
          return;
        }
        const removed = await removeTicketBlacklist(guild.id, targetUser.id);
        await message.reply(
          removed
            ? `${emojiMention(emojiler.common.approve)} <@${targetUser.id}> karalisteden çıkarıldı.`
            : `${emojiMention(emojiler.common.reject)} Kullanıcı karalistede değil.`
        );
        return;
      }

      if (sub === "istatistik" || sub === "puanlar" || sub === "stats") {
        const targetStaffUser =
          message.mentions.users.first() ??
          (args[1] ? await client.users.fetch(args[1]).catch(() => null) : null);

        if (targetStaffUser) {
          const staffStats = await getStaffFeedbackStats(guild.id, targetStaffUser.id);
          const starsDisplay =
            `5 ⭐ : **${staffStats.starBreakdown[5]}**\n` +
            `4 ⭐ : **${staffStats.starBreakdown[4]}**\n` +
            `3 ⭐ : **${staffStats.starBreakdown[3]}**\n` +
            `2 ⭐ : **${staffStats.starBreakdown[2]}**\n` +
            `1 ⭐ : **${staffStats.starBreakdown[1]}**`;

          const recentLines =
            staffStats.feedbacks.length > 0
              ? staffStats.feedbacks
                  .slice(0, 5)
                  .map(
                    (f) =>
                      `• <@${f.userId}>: ${"⭐".repeat(f.rating)} (${f.rating}/5) — <t:${Math.floor(
                        new Date(f.createdAt).getTime() / 1000
                      )}:R>`
                  )
                  .join("\n")
              : "_Henüz değerlendirme kaydedilmemiş._";

          const embed = new EmbedBuilder()
            .setTitle(`${emojiMention(emojiler.protection.system)} Yetkili Memnuniyet Karnesi: ${targetStaffUser.username}`)
            .setColor(0x00a8fc)
            .addFields(
              { name: "Yetkili", value: `<@${targetStaffUser.id}> (\`${targetStaffUser.id}\`)`, inline: true },
              { name: "Ortalama Puan", value: `⭐ **${staffStats.avgRating} / 5.0**`, inline: true },
              { name: "Değerlendirme Sayısı", value: `${staffStats.feedbacksCount} oy`, inline: true },
              { name: "İlgilenilen Bilet", value: `${staffStats.totalTickets} adet`, inline: true },
              { name: "Yıldız Dağılımı", value: starsDisplay, inline: false },
              { name: "Son Alınan Değerlendirmeler", value: recentLines, inline: false }
            )
            .setTimestamp();

          await message.reply({ embeds: [embed] });
          return;
        }

        const stats = await getTicketStats(guild.id);
        const leaderboardLines =
          stats.staffLeaderboard.length > 0
            ? stats.staffLeaderboard
                .slice(0, 5)
                .map((s, idx) => {
                  const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : "•";
                  return `${medal} <@${s.staffId}> — **⭐ ${s.avgRating} / 5.0** (${s.count} değerlendirme)`;
                })
                .join("\n")
            : "_Henüz yetkili bazında değerlendirme bulunmuyor._";

        const recentLines =
          stats.recentFeedbacks.length > 0
            ? stats.recentFeedbacks
                .map((f) => {
                  const staffStr = f.staffId ? `<@${f.staffId}>` : "Genel Destek";
                  return `• <@${f.userId}> ➔ ${staffStr}: ${"⭐".repeat(f.rating)} (${f.rating}/5)`;
                })
                .join("\n")
            : "_Henüz geri bildirim bulunmuyor._";

        const embed = new EmbedBuilder()
          .setTitle(`${emojiMention(emojiler.protection.system)} Destek & Bilet İstatistikleri`)
          .setColor(0x00a8fc)
          .addFields(
            { name: "Toplam Bilet", value: `${stats.totalCount} adet`, inline: true },
            { name: "Açık Biletler", value: `${stats.openCount} adet`, inline: true },
            { name: "Kapatılan Biletler", value: `${stats.closedCount} adet`, inline: true },
            { name: "Ortalama Memnuniyet", value: `⭐ **${stats.avgRating} / 5.0**`, inline: true },
            { name: "Toplam Değerlendirme", value: `${stats.feedbacksCount} oy`, inline: true },
            { name: "🏆 Yetkili Memnuniyet Sıralaması", value: leaderboardLines, inline: false },
            { name: "🕒 Son Alınan Değerlendirmeler", value: recentLines, inline: false }
          )
          .setFooter({ text: `Yetkili karnesi için: ${prefixUsage("destek")} istatistik @yetkili` })
          .setTimestamp();

        await message.reply({ embeds: [embed] });
        return;
      }

      if (sub === "anket" || sub === "memnuniyet") {
        const arg = args[1]?.toLowerCase();
        const settings = await getTicketSettings(guild.id);
        let nextState: boolean;

        if (arg === "aç" || arg === "ac" || arg === "on" || arg === "true") {
          nextState = true;
        } else if (arg === "kapat" || arg === "off" || arg === "false") {
          nextState = false;
        } else {
          nextState = !settings.dmFeedbackSurvey;
        }

        await saveTicketSettings(guild.id, { dmFeedbackSurvey: nextState });

        await message.reply(
          nextState
            ? `${emojiMention(emojiler.common.approve)} Bilet memnuniyet anketi sistemi başarıyla **açıldı** (Bilet kapatıldığında kullanıcılara 1-5 ⭐ puanlama gönderilecek).`
            : `${emojiMention(emojiler.common.approve)} Bilet memnuniyet anketi sistemi başarıyla **kapatıldı** (Bilet kapatıldığında kullanıcılara anket gönderilmeyecek).`
        );
        return;
      }

      await message.reply({
        content: `Geçersiz alt komut. Doğru kullanım: \`${prefixUsage("destek")} [panel | ayarlar | kapat | üstlen | kilitle | ekle | karaliste-ekle | istatistik]\``
      });
    }
  }
};

export default command;
