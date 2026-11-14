import { clip } from "./text.js";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChannelSelectMenuInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type Interaction,
  type Message,
  type ModalSubmitInteraction,
  type RoleSelectMenuInteraction,
  type StringSelectMenuComponentData,
  type StringSelectMenuInteraction,
  type TextChannel,
  type User
} from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { emojiler, emojiMention, emojiObject } from "../emojiler.js";
import { componentsV2Flags, section, textDisplay, thumbnail } from "./componentsV2.js";
import type { Ticket, TicketCategory, TicketSettings } from "../database/schema/tickets.js";
import {
  addMemberToTicket,
  addTicketBlacklist,
  claimTicket,
  closeTicket,
  createTicketChannel,
  deleteTicketCategory,
  deleteTicketChannel,
  ensureDefaultTicketCategories,
  getBlacklistedUsers,
  getTicketById,
  getTicketCategories,
  getTicketCategory,
  getTicketSettings,
  getTicketStats,
  lockTicket,
  recordTicketFeedback,
  removeMemberFromTicket,
  removeTicketBlacklist,
  reopenTicket,
  saveTicketCategory,
  saveTicketSettings,
  unclaimTicket,
  unlockTicket
} from "./ticketService.js";
import { buildTranscriptAttachments, fetchTicketMessages } from "./ticketTranscript.js";

function clean(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").trim();
}

export function buildTicketOpenPanel(
  settings: TicketSettings,
  categories: TicketCategory[],
  client: LexnayClient
): { components: unknown[]; flags: number } {
  const avatarUrl = client.user?.displayAvatarURL({ extension: "png", size: 256 }) ?? "";
  const botName = clean(client.user?.username ?? "Lexnay");

  const lines: string[] = [
    `# ${emojiMention(emojiler.protection.system)} Destek & Talep Merkezi`,
    "",
    "Yardıma veya bilgiye mi ihtiyacınız var?",
    "Aşağıdaki menüden ilgili departmanı seçerek anında özel bir destek talebi oluşturabilirsiniz. Yetkili ekibimiz en kısa sürede talebinizi yanıtlayacaktır.",
    "",
    `• ${emojiMention(emojiler.common.time)} **Çalışma Saatleri:** 7/24 Aktif`,
    `• ${emojiMention(emojiler.protection.shield)} **Güvenlik:** Talepleriniz şifrelenir ve kayıt altına alınır.`
  ];

  const mainCard = {
    type: 17,
    accent_color: 0x00a8fc,
    components: [
      section(
        thumbnail(avatarUrl, botName),
        textDisplay(`-# **${botName} Destek Servisleri**\n${lines.join("\n")}`)
      )
    ]
  };

  const selectOptions = categories.map((cat) => {
    let emoji = emojiObject(emojiler.common.message);
    if (cat.id.includes("sikayet")) emoji = emojiObject(emojiler.common.warning);
    else if (cat.id.includes("yetkili")) emoji = emojiObject(emojiler.common.user);
    else if (cat.id.includes("vip") || cat.id.includes("satin")) emoji = emojiObject(emojiler.protection.shield);

    return {
      label: clip(cat.name, 100),
      value: cat.id,
      description: (cat.description || "Destek talebi oluşturun").slice(0, 100),
      emoji
    };
  });

  const selectMenuRow = {
    type: 1,
    components: [
      {
        type: 3,
        custom_id: "lexnay-tk:select-category",
        placeholder: "Bir Destek Departmanı Seçin...",
        disabled: !settings.enabled || categories.length === 0,
        options:
          selectOptions.length > 0
            ? selectOptions
            : [
                {
                  label: "Tanımlı Kategori Yok",
                  value: "none",
                  description: "Lütfen yöneticilere bildiriniz."
                }
              ]
      }
    ]
  };

  return {
    components: [mainCard, selectMenuRow],
    flags: componentsV2Flags
  };
}

export function buildTicketWelcomeCard(
  ticket: Ticket,
  category: TicketCategory | null,
  creator: User,
  client: LexnayClient,
  claimedBy?: User | null,
  modalAnswers?: Record<string, string>
): { components: unknown[]; flags: number } {
  const avatarUrl = creator.displayAvatarURL({ extension: "png", size: 256 });
  const categoryName = category?.name ?? ticket.categoryId;
  const ticketNumStr = `#${ticket.ticketNumber.toString().padStart(4, "0")}`;

  const statusStr =
    ticket.status === "locked"
      ? `${emojiMention(emojiler.common.warning)} Kilitli (İncelemede)`
      : claimedBy
      ? `${emojiMention(emojiler.common.active)} Üstlenen: <@${claimedBy.id}>`
      : `${emojiMention(emojiler.common.time)} Beklemede (Boşta)`;

  const priorityBadge =
    ticket.priority === "urgent"
      ? `🚨 ACİL`
      : ticket.priority === "high"
      ? `🔴 Yüksek`
      : ticket.priority === "low"
      ? `🟢 Düşük`
      : `🟡 Normal`;

  const infoLines: string[] = [
    `## ${emojiMention(emojiler.common.message)} Destek Talebi: ${ticketNumStr}`,
    "",
    `• ${emojiMention(emojiler.common.user)} **Talep Sahibi:** <@${ticket.userId}>`,
    `• ${emojiMention(emojiler.common.list)} **Departman:** ${categoryName}`,
    `• ${emojiMention(emojiler.common.timeZone)} **Öncelik:** ${priorityBadge}`,
    `• ${emojiMention(emojiler.protection.system)} **Durum:** ${statusStr}`,
    "",
    "Yetkili ekibimiz en kısa sürede size yanıt verecektir. Lütfen sorununuzu detaylı bir şekilde açıklayınız."
  ];

  if (modalAnswers && Object.keys(modalAnswers).length > 0) {
    infoLines.push("", "### Başvuru Detayları:");
    for (const [key, val] of Object.entries(modalAnswers)) {
      infoLines.push(`> **${clean(key)}:** ${clean(val)}`);
    }
  }

  const welcomeCard = {
    type: 17,
    accent_color: ticket.priority === "urgent" ? 0xed4245 : 0x00a8fc,
    components: [
      section(
        thumbnail(avatarUrl, creator.username),
        textDisplay(infoLines.join("\n"))
      )
    ]
  };

  const actionButtonsRow = {
    type: 1,
    components: [
      {
        type: 2,
        custom_id: claimedBy
          ? `lexnay-tk:unclaim:${ticket.id}`
          : `lexnay-tk:claim:${ticket.id}`,
        label: claimedBy ? "Üstlenmeyi Bırak" : "Bileti Üstlen",
        style: claimedBy ? ButtonStyle.Secondary : ButtonStyle.Success,
        emoji: emojiObject(emojiler.common.user)
      },
      {
        type: 2,
        custom_id: `lexnay-tk:lock:${ticket.id}`,
        label: ticket.status === "locked" ? "Kilidi Aç" : "Kilitle",
        style: ButtonStyle.Secondary,
        emoji: emojiObject(emojiler.common.warning)
      },
      {
        type: 2,
        custom_id: `lexnay-tk:member-modal:${ticket.id}`,
        label: "Üye Yönet",
        style: ButtonStyle.Secondary,
        emoji: emojiObject(emojiler.common.moderationUser)
      },
      {
        type: 2,
        custom_id: `lexnay-tk:transcript:${ticket.id}`,
        label: "Transcript",
        style: ButtonStyle.Secondary,
        emoji: emojiObject(emojiler.common.list)
      },
      {
        type: 2,
        custom_id: `lexnay-tk:close-request:${ticket.id}`,
        label: "Bileti Kapat",
        style: ButtonStyle.Danger,
        emoji: emojiObject(emojiler.common.reject)
      }
    ]
  };

  return {
    components: [welcomeCard, actionButtonsRow],
    flags: componentsV2Flags
  };
}

export function buildCloseConfirmationCard(ticket: Ticket): {
  components: unknown[];
  flags: number;
} {
  const lines: string[] = [
    `### ${emojiMention(emojiler.common.warning)} Bilet Kapatma Onayı`,
    "",
    "Bu destek talebini kapatmak istediğinize emin misiniz?",
    "Bilet kapatıldığında talep sahibinin **kanala erişimi kaldırılacak**, konuşma dökümü log kanalına ve kullanıcıya iletilecek; ardından yetkililer için yönetim paneli açılacaktır."
  ];

  const card = {
    type: 17,
    accent_color: 0xed4245,
    components: [textDisplay(lines.join("\n"))]
  };

  const buttonsRow = {
    type: 1,
    components: [
      {
        type: 2,
        custom_id: `lexnay-tk:close-confirm:${ticket.id}`,
        label: "Evet, Kapat",
        style: ButtonStyle.Danger,
        emoji: emojiObject(emojiler.common.approve)
      },
      {
        type: 2,
        custom_id: `lexnay-tk:close-reason-modal:${ticket.id}`,
        label: "Sebep Belirterek Kapat",
        style: ButtonStyle.Primary,
        emoji: emojiObject(emojiler.common.edit)
      },
      {
        type: 2,
        custom_id: `lexnay-tk:close-cancel:${ticket.id}`,
        label: "İptal",
        style: ButtonStyle.Secondary,
        emoji: emojiObject(emojiler.common.reject)
      }
    ]
  };

  return {
    components: [card, buttonsRow],
    flags: componentsV2Flags
  };
}

export function buildFeedbackSurveyDMPayload(
  ticket: Ticket,
  guildName: string,
  closedByUser: User,
  reason: string | undefined,
  includeFeedbackButtons: boolean,
  files: unknown[]
): {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
  files: unknown[];
} {
  const ticketNumStr = `#${ticket.ticketNumber.toString().padStart(4, "0")}`;

  const embed = new EmbedBuilder()
    .setTitle(`${emojiMention(emojiler.protection.system)} Destek Talebiniz Kapatıldı (${ticketNumStr})`)
    .setDescription(
      `**${guildName}** sunucusundaki destek talebiniz sonlandırıldı.\nKonuşma geçmişiniz (**HTML** ve **TXT** transcript) ekte sunulmuştur.`
    )
    .setColor(0x00a8fc)
    .addFields(
      { name: "Kapatan Yetkili", value: `<@${closedByUser.id}>`, inline: true },
      { name: "Kapanış Sebebi", value: reason || "Belirtilmedi", inline: true }
    )
    .setTimestamp();

  const components: ActionRowBuilder<ButtonBuilder>[] = [];

  if (includeFeedbackButtons) {
    embed.setFooter({
      text: "Lexnay Destek • Yetkili ekibimize 1-5 arası yıldız vererek deneyiminizi puanlayın:"
    });

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      [1, 2, 3, 4, 5].map((stars) =>
        new ButtonBuilder()
          .setCustomId(`lexnay-tk:rate:${ticket.id}:${stars}`)
          .setLabel(`${stars} ⭐`)
          .setStyle(
            stars >= 4
              ? ButtonStyle.Success
              : stars === 3
              ? ButtonStyle.Primary
              : ButtonStyle.Secondary
          )
      )
    );
    components.push(row);
  } else {
    embed.setFooter({ text: "Lexnay Destek Sistemi" });
  }

  return {
    embeds: [embed],
    components,
    files
  };
}

export function buildTicketClosedControlCard(
  ticket: Ticket,
  closedByUser: User,
  reason: string | undefined,
  messageCount: number
): { components: unknown[]; flags: number } {
  const ticketNumStr = `#${ticket.ticketNumber.toString().padStart(4, "0")}`;
  const lines: string[] = [
    `### ${emojiMention(emojiler.common.warning)} Destek Talebi Kapatıldı (${ticketNumStr})`,
    "",
    `Bu bilet **<@${closedByUser.id}>** tarafından kapatıldı.`,
    `Talep sahibinin (<@${ticket.userId}>) ve davet edilen diğer üyelerin **kanalı görme/yazma erişimi kaldırıldı**.`,
    "",
    `**Kapanış Sebebi:** ${reason || "Belirtilmedi"}`,
    `**Toplam Mesaj:** ${messageCount} mesaj arşivlendi.`,
    `**Arşiv & Transcript:** Log kanalına ve kullanıcı DM'sine iletildi.`,
    "",
    "Kanalı inceledikten sonra kalıcı olarak silebilir veya gerekirse yeniden açabilirsiniz:"
  ];

  const card = {
    type: 17,
    accent_color: 0xed4245,
    components: [textDisplay(lines.join("\n"))]
  };

  const actionRow = {
    type: 1,
    components: [
      {
        type: 2,
        custom_id: `lexnay-tk:reopen:${ticket.id}`,
        label: "Bileti Yeniden Aç",
        style: ButtonStyle.Success,
        emoji: emojiObject(emojiler.common.approve)
      },
      {
        type: 2,
        custom_id: `lexnay-tk:transcript:${ticket.id}`,
        label: "Transcript İndir",
        style: ButtonStyle.Secondary,
        emoji: emojiObject(emojiler.common.list)
      },
      {
        type: 2,
        custom_id: `lexnay-tk:delete-confirm:${ticket.id}`,
        label: "Logla & Sil",
        style: ButtonStyle.Danger,
        emoji: emojiObject(emojiler.common.reject)
      }
    ]
  };

  return {
    components: [card, actionRow],
    flags: componentsV2Flags
  };
}

export function buildFeedbackSurveyCard(ticket: Ticket): {
  components: unknown[];
  flags: number;
} {
  const lines: string[] = [
    `### ${emojiMention(emojiler.protection.system)} Destek Deneyiminizi Değerlendirin!`,
    "",
    `**#${ticket.ticketNumber.toString().padStart(4, "0")}** numaralı destek talebiniz sonlandırılmıştır.`,
    "Size daha iyi hizmet sunabilmemiz için lütfen yetkili ekibimizi puanlayın:"
  ];

  const card = {
    type: 17,
    accent_color: 0x5865f2,
    components: [textDisplay(lines.join("\n"))]
  };

  const starsRow = {
    type: 1,
    components: [1, 2, 3, 4, 5].map((stars) => ({
      type: 2,
      custom_id: `lexnay-tk:rate:${ticket.id}:${stars}`,
      label: `${stars} Yıldız`,
      style: stars >= 4 ? ButtonStyle.Success : stars === 3 ? ButtonStyle.Primary : ButtonStyle.Secondary
    }))
  };

  return {
    components: [card, starsRow],
    flags: componentsV2Flags
  };
}

export function buildTicketSettingsOverview(
  settings: TicketSettings,
  categoryCount: number
): { components: unknown[]; flags: number } {
  const lines: string[] = [
    `# ${emojiMention(emojiler.protection.system)} Destek & Bilet Yapılandırma Paneli`,
    "",
    `• ${emojiMention(emojiler.common.active)} **Sistem Durumu:** ${
      settings.enabled ? "Aktif" : "Devre Dışı"
    }`,
    `• ${emojiMention(emojiler.common.list)} **Tanımlı Departmanlar:** ${categoryCount} adet`,
    `• ${emojiMention(emojiler.common.channel)} **Log Kanalı:** ${
      settings.logChannelId ? `<#${settings.logChannelId}>` : "*Ayarlanmadı*"
    }`,
    `• ${emojiMention(emojiler.common.channel)} **Varsayılan Kategori:** ${
      settings.defaultParentCategoryId ? `<#${settings.defaultParentCategoryId}>` : "*Varsayılan*"
    }`,
    `• ${emojiMention(emojiler.common.moderationUser)} **Yetkili Rolleri:** ${
      settings.defaultStaffRoleIds.length > 0
        ? settings.defaultStaffRoleIds.map((id) => `<@&${id}>`).join(", ")
        : "*Belirtilmedi*"
    }`,
    `• ${emojiMention(emojiler.common.user)} **Kullanıcı Bilet Limiti:** ${settings.maxTicketsPerUser}`,
    `• ${emojiMention(emojiler.common.message)} **DM Transcript:** ${
      settings.dmTranscript ? "Açık" : "Kapalı"
    }`,
    `• ${emojiMention(emojiler.common.approve)} **DM Memnuniyet Anketi:** ${
      settings.dmFeedbackSurvey ? "Açık" : "Kapalı"
    }`,
    `• ${emojiMention(emojiler.common.time)} **Toplam Açılan Bilet:** ${settings.ticketCounter}`
  ];

  const card = {
    type: 17,
    accent_color: 0x00a8fc,
    components: [textDisplay(lines.join("\n"))]
  };

  const buttonsRow = {
    type: 1,
    components: [
      {
        type: 2,
        custom_id: "lexnay-tk:settings-toggle",
        label: settings.enabled ? "Sistemi Durdur" : "Sistemi Başlat",
        style: settings.enabled ? ButtonStyle.Danger : ButtonStyle.Success,
        emoji: emojiObject(emojiler.common.active)
      },
      {
        type: 2,
        custom_id: "lexnay-tk:settings-dm-toggle",
        label: `DM Transcript: ${settings.dmTranscript ? "Açık" : "Kapalı"}`,
        style: settings.dmTranscript ? ButtonStyle.Success : ButtonStyle.Secondary,
        emoji: emojiObject(emojiler.common.message)
      },
      {
        type: 2,
        custom_id: "lexnay-tk:settings-survey-toggle",
        label: `Memnuniyet Anketi: ${settings.dmFeedbackSurvey ? "Açık" : "Kapalı"}`,
        style: settings.dmFeedbackSurvey ? ButtonStyle.Success : ButtonStyle.Secondary,
        emoji: emojiObject(emojiler.common.approve)
      },
      {
        type: 2,
        custom_id: "lexnay-tk:settings-refresh",
        label: "Yenile",
        style: ButtonStyle.Secondary,
        emoji: emojiObject(emojiler.common.refresh)
      }
    ]
  };

  return {
    components: [card, buttonsRow],
    flags: componentsV2Flags
  };
}

export type TicketPanelTab = "main" | "categories" | "blacklist" | "deploy" | "stats";

export async function buildTicketMasterPanelPayload(
  guild: Guild,
  client: LexnayClient,
  tab: TicketPanelTab = "main"
): Promise<{ components: unknown[]; flags: number }> {
  const settings = await getTicketSettings(guild.id);
  const categories = await ensureDefaultTicketCategories(guild.id);
  const stats = await getTicketStats(guild.id);
  const avatarUrl = client.user?.displayAvatarURL({ extension: "png", size: 256 }) ?? "";
  const botName = clean(client.user?.username ?? "Lexnay");

  if (tab === "categories") {
    const catLines = categories.map((c, i) => {
      const parentStr = c.parentCategoryId
        ? `\`${c.parentCategoryId}\` (<#${c.parentCategoryId}>)`
        : "*Varsayılan Kategori*";
      const roleStr =
        c.staffRoleIds.length > 0
          ? c.staffRoleIds.map((r) => `<@&${r}>`).join(", ")
          : "Varsayılan Yetkili Ekip";
      const modalStr = c.modalPrompt ? `Form: "${c.modalPrompt}"` : "Form: Yok";
      return `${i + 1}. **${c.name}** (\`${c.id}\`)\n   • Açıklama: ${c.description}\n   • Discord Kategori ID: ${parentStr}\n   • Yetkili Rol: ${roleStr}\n   • ${modalStr}`;
    });

    const card = {
      type: 17,
      accent_color: 0x00a8fc,
      components: [
        section(
          thumbnail(avatarUrl, botName),
          textDisplay(
            `# ${emojiMention(emojiler.common.list)} Destek Departmanları & Kategoriler\n\n${catLines.join("\n\n")}`
          )
        )
      ]
    };

    const actionRow = {
      type: 1,
      components: [
        {
          type: 2,
          custom_id: "lexnay-tk:cat-add-modal",
          label: "Yeni Departman Ekle",
          style: ButtonStyle.Success,
          emoji: emojiObject(emojiler.common.approve)
        },
        {
          type: 2,
          custom_id: "lexnay-tk:cat-parent-modal",
          label: "Kategori ID Bağla",
          style: ButtonStyle.Primary,
          emoji: emojiObject(emojiler.common.channel)
        },
        {
          type: 2,
          custom_id: "lexnay-tk:nav:main",
          label: "Ana Panele Dön",
          style: ButtonStyle.Secondary,
          emoji: emojiObject(emojiler.common.refresh)
        }
      ]
    };

    const deleteOptions = categories.map((c) => ({
      label: clip(c.name, 100),
      value: c.id,
      description: `Departmanı kalıcı olarak siler (${c.id})`.slice(0, 100),
      emoji: emojiObject(emojiler.common.reject)
    }));

    const deleteRow = {
      type: 1,
      components: [
        {
          type: 3,
          custom_id: "lexnay-tk:cat-delete-select",
          placeholder: "Silmek İstediğiniz Departmanı Seçin...",
          options:
            deleteOptions.length > 0
              ? deleteOptions
              : [{ label: "Departman Yok", value: "none" }]
        }
      ]
    };

    return {
      components: [card, actionRow, deleteRow],
      flags: componentsV2Flags
    };
  }

  if (tab === "blacklist") {
    const blacklisted = await getBlacklistedUsers(guild.id);
    const blLines =
      blacklisted.length > 0
        ? blacklisted.map(
            (b, i) =>
              `${i + 1}. <@${b.userId}> (\`${b.userId}\`)\n   • Gerekçe: ${b.reason || "Belirtilmedi"} | Ekleyen: <@${b.addedByUserId}>`
          )
        : ["*Karalistede engellenmiş kullanıcı bulunmuyor.*"];

    const card = {
      type: 17,
      accent_color: 0xed4245,
      components: [
        section(
          thumbnail(avatarUrl, botName),
          textDisplay(
            `# ${emojiMention(emojiler.common.warning)} Destek Karaliste (Blacklist) Yönetimi\n\nSistemi suistimal eden ve bilet açması engellenen üyeler:\n\n${blLines.join("\n")}`
          )
        )
      ]
    };

    const actionRow = {
      type: 1,
      components: [
        {
          type: 2,
          custom_id: "lexnay-tk:bl-add-modal",
          label: "Kullanıcı Engelle",
          style: ButtonStyle.Danger,
          emoji: emojiObject(emojiler.common.warning)
        },
        {
          type: 2,
          custom_id: "lexnay-tk:nav:main",
          label: "Ana Panele Dön",
          style: ButtonStyle.Secondary,
          emoji: emojiObject(emojiler.common.refresh)
        }
      ]
    };

    const removeOptions = blacklisted.slice(0, 25).map((b) => ({
      label: b.userId,
      value: b.userId,
      description: `Engeli kaldır: ${b.reason || "Belirtilmedi"}`.slice(0, 100),
      emoji: emojiObject(emojiler.common.approve)
    }));

    const rows: unknown[] = [card, actionRow];
    if (removeOptions.length > 0) {
      rows.push({
        type: 1,
        components: [
          {
            type: 3,
            custom_id: "lexnay-tk:bl-remove-select",
            placeholder: "Engelini Kaldırmak İstediğiniz Üyeyi Seçin...",
            options: removeOptions
          }
        ]
      });
    }

    return {
      components: rows,
      flags: componentsV2Flags
    };
  }

  if (tab === "deploy") {
    const card = {
      type: 17,
      accent_color: 0x00a8fc,
      components: [
        section(
          thumbnail(avatarUrl, botName),
          textDisplay(
            `# ${emojiMention(emojiler.common.channel)} Bilet Açılış Paneli Kurulumu\n\nKullanıcıların bilet açacağı Components V2 destek kartını hangi metin kanalına göndermek istiyorsunuz?\n\nAşağıdaki menüden kanalı seçtiğinizde açılış paneli anında seçilen kanala kurulacaktır.`
          )
        )
      ]
    };

    const channelSelectRow = {
      type: 1,
      components: [
        {
          type: 8,
          custom_id: "lexnay-tk:deploy-channel-select",
          placeholder: "Paneli Kurmak İstediğiniz Metin Kanalını Seçin...",
          channel_types: [ChannelType.GuildText]
        }
      ]
    };

    const navRow = {
      type: 1,
      components: [
        {
          type: 2,
          custom_id: "lexnay-tk:nav:main",
          label: "Ana Panele Dön",
          style: ButtonStyle.Secondary,
          emoji: emojiObject(emojiler.common.refresh)
        }
      ]
    };

    return {
      components: [card, channelSelectRow, navRow],
      flags: componentsV2Flags
    };
  }

  if (tab === "stats") {
    const leaderboardLines =
      stats.staffLeaderboard.length > 0
        ? stats.staffLeaderboard
            .slice(0, 5)
            .map((s, idx) => {
              const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : "•";
              return `${medal} <@${s.staffId}> — **⭐ ${s.avgRating} / 5.0** (${s.count} değerlendirme)`;
            })
            .join("\n")
        : "_Henüz yetkili bazında değerlendirme kaydedilmedi._";

    const recentLines =
      stats.recentFeedbacks.length > 0
        ? stats.recentFeedbacks
            .map((f) => {
              const staffStr = f.staffId ? `<@${f.staffId}>` : "Genel Destek";
              return `• <@${f.userId}> ➔ ${staffStr}: ${"⭐".repeat(f.rating)} (${f.rating}/5)`;
            })
            .join("\n")
        : "_Henüz geri bildirim bulunmuyor._";

    const card = {
      type: 17,
      accent_color: 0x5865f2,
      components: [
        section(
          thumbnail(avatarUrl, botName),
          textDisplay(
            `# ${emojiMention(emojiler.protection.system)} Destek & Memnuniyet Analitik Raporu\n\n` +
              `### 📊 Genel Bilet İstatistikleri\n` +
              `• **Toplam Açılan Bilet:** ${stats.totalCount} adet\n` +
              `• **Şu Anda Açık Bilet:** ${stats.openCount} adet\n` +
              `• **Başarıyla Kapatılan:** ${stats.closedCount} adet\n` +
              `• **Ortalama Memnuniyet:** ⭐ **${stats.avgRating} / 5.0**\n` +
              `• **Toplam Değerlendirme:** ${stats.feedbacksCount} oy\n\n` +
              `### 👥 Yetkili Memnuniyet Sıralaması (Liderlik)\n` +
              `${leaderboardLines}\n\n` +
              `### 🕒 Son Alınan Değerlendirmeler\n` +
              `${recentLines}`
          )
        )
      ]
    };

    const navRow = {
      type: 1,
      components: [
        {
          type: 2,
          custom_id: "lexnay-tk:nav:main",
          label: "Ana Panele Dön",
          style: ButtonStyle.Secondary,
          emoji: emojiObject(emojiler.common.refresh)
        },
        {
          type: 2,
          custom_id: "lexnay-tk:nav:stats",
          label: "Yenile",
          style: ButtonStyle.Secondary,
          emoji: emojiObject(emojiler.common.refresh)
        }
      ]
    };

    return {
      components: [card, navRow],
      flags: componentsV2Flags
    };
  }

  // Default: tab === "main"
  const lines: string[] = [
    `# ${emojiMention(emojiler.protection.system)} Destek & Bilet Kontrol Merkezi`,
    "",
    `• ${emojiMention(emojiler.common.active)} **Sistem Durumu:** ${
      settings.enabled ? "🟢 Aktif" : "🔴 Devre Dışı"
    }`,
    `• ${emojiMention(emojiler.common.channel)} **Açılış Paneli:** ${
      settings.panelChannelId ? `<#${settings.panelChannelId}>` : "*Kurulmadı*"
    }`,
    `• ${emojiMention(emojiler.common.channel)} **Log Kanalı:** ${
      settings.logChannelId ? `<#${settings.logChannelId}>` : "*Ayarlanmadı*"
    }`,
    `• ${emojiMention(emojiler.common.channel)} **Varsayılan Kategori:** ${
      settings.defaultParentCategoryId ? `<#${settings.defaultParentCategoryId}>` : "*Varsayılan*"
    }`,
    `• ${emojiMention(emojiler.common.moderationUser)} **Yetkili Rolleri:** ${
      settings.defaultStaffRoleIds.length > 0
        ? settings.defaultStaffRoleIds.map((id) => `<@&${id}>`).join(", ")
        : "*Belirtilmedi*"
    }`,
    `• ${emojiMention(emojiler.common.user)} **Bilet Limiti:** ${settings.maxTicketsPerUser} adet`,
    `• ${emojiMention(emojiler.common.message)} **DM Transcript:** ${
      settings.dmTranscript ? "Açık" : "Kapalı"
    }`,
    `• ${emojiMention(emojiler.common.approve)} **DM Memnuniyet Anketi:** ${
      settings.dmFeedbackSurvey ? "Açık" : "Kapalı"
    }`,
    `• ${emojiMention(emojiler.common.time)} **İstatistik Özeti:** Toplam ${stats.totalCount} | Açık ${stats.openCount} | ⭐ ${stats.avgRating}`
  ];

  const mainCard = {
    type: 17,
    accent_color: 0x00a8fc,
    components: [
      section(
        thumbnail(avatarUrl, botName),
        textDisplay(lines.join("\n"))
      )
    ]
  };

  const navRow1 = {
    type: 1,
    components: [
      {
        type: 2,
        custom_id: "lexnay-tk:tab-toggle-enable",
        label: settings.enabled ? "Sistemi Durdur" : "Sistemi Başlat",
        style: settings.enabled ? ButtonStyle.Danger : ButtonStyle.Success,
        emoji: emojiObject(emojiler.common.active)
      },
      {
        type: 2,
        custom_id: "lexnay-tk:nav:deploy",
        label: "Açılış Paneli Kur",
        style: ButtonStyle.Primary,
        emoji: emojiObject(emojiler.common.channel)
      },
      {
        type: 2,
        custom_id: "lexnay-tk:nav:categories",
        label: "Departmanlar",
        style: ButtonStyle.Secondary,
        emoji: emojiObject(emojiler.common.list)
      },
      {
        type: 2,
        custom_id: "lexnay-tk:nav:blacklist",
        label: "Karaliste",
        style: ButtonStyle.Secondary,
        emoji: emojiObject(emojiler.common.warning)
      }
    ]
  };

  const navRow2 = {
    type: 1,
    components: [
      {
        type: 2,
        custom_id: "lexnay-tk:open-settings-modal",
        label: "Limit & Format",
        style: ButtonStyle.Secondary,
        emoji: emojiObject(emojiler.common.edit)
      },
      {
        type: 2,
        custom_id: "lexnay-tk:toggle-dm-all",
        label: `DM: ${settings.dmTranscript ? "Açık" : "Kapalı"}`,
        style: settings.dmTranscript ? ButtonStyle.Success : ButtonStyle.Secondary,
        emoji: emojiObject(emojiler.common.message)
      },
      {
        type: 2,
        custom_id: "lexnay-tk:toggle-survey",
        label: `Anket: ${settings.dmFeedbackSurvey ? "Açık" : "Kapalı"}`,
        style: settings.dmFeedbackSurvey ? ButtonStyle.Success : ButtonStyle.Secondary,
        emoji: emojiObject(emojiler.common.approve)
      },
      {
        type: 2,
        custom_id: "lexnay-tk:nav:stats",
        label: "İstatistikler",
        style: ButtonStyle.Secondary,
        emoji: emojiObject(emojiler.protection.system)
      },
      {
        type: 2,
        custom_id: "lexnay-tk:nav:main",
        label: "Yenile",
        style: ButtonStyle.Secondary,
        emoji: emojiObject(emojiler.common.refresh)
      }
    ]
  };

  const staffRoleRow = {
    type: 1,
    components: [
      {
        type: 6,
        custom_id: "lexnay-tk:select-staff-roles",
        placeholder: "Destek Yetkili Rollerini Seçin/Güncelleyin...",
        min_values: 0,
        max_values: 10
      }
    ]
  };

  const logChannelRow = {
    type: 1,
    components: [
      {
        type: 8,
        custom_id: "lexnay-tk:select-log-channel",
        placeholder: "Transcript Log Kanalını Seçin/Güncelleyin...",
        channel_types: [ChannelType.GuildText]
      }
    ]
  };

  return {
    components: [mainCard, navRow1, navRow2, staffRoleRow, logChannelRow],
    flags: componentsV2Flags
  };
}

export async function showTicketMasterPanel(
  source: ChatInputCommandInteraction | Message,
  client: LexnayClient,
  tab: TicketPanelTab = "main"
): Promise<void> {
  const guild = source.guild;
  const member = source.member as GuildMember | null;

  if (!guild) {
    if ("reply" in source && "user" in source) {
      await source.reply({
        content: "Bu komut yalnızca sunucularda kullanılabilir.",
        ephemeral: true
      });
    } else {
      await source.reply("Bu komut yalnızca sunucularda kullanılabilir.");
    }
    return;
  }

  const settings = await getTicketSettings(guild.id);
  if (!isStaffMember(member, settings, null)) {
    const err = `${emojiMention(emojiler.common.reject)} Bu paneli yönetmek için **Sunucuyu Yönet** yetkisine veya ayarlı yetkili rolüne sahip olmalısınız.`;
    if ("reply" in source && "user" in source) {
      await source.reply({ content: err, ephemeral: true });
    } else {
      await source.reply(err);
    }
    return;
  }

  const payload = await buildTicketMasterPanelPayload(guild, client, tab);
  if ("reply" in source && "user" in source) {
    await source.reply(payload as any);
  } else {
    await source.reply(payload as any);
  }
}

export function isTicketComponent(customId: string): boolean {
  return customId.startsWith("lexnay-tk:");
}

function isStaffMember(
  member: GuildMember | null,
  settings: TicketSettings,
  category?: TicketCategory | null
): boolean {
  if (!member) return false;
  if (member.id === member.guild.ownerId) return true;
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  if (member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;
  if (settings.defaultStaffRoleIds.some((id) => member.roles.cache.has(id))) return true;
  if (category?.staffRoleIds.some((id) => member.roles.cache.has(id))) return true;
  return false;
}

export async function handleTicketComponent(
  interaction: Interaction,
  client: LexnayClient
): Promise<void> {
  if (
    !interaction.isButton() &&
    !interaction.isStringSelectMenu() &&
    !interaction.isRoleSelectMenu() &&
    !interaction.isChannelSelectMenu() &&
    !interaction.isModalSubmit()
  ) {
    return;
  }

  const customId = interaction.customId;
  const guild = interaction.guild;
  const user = interaction.user;
  let member: GuildMember | null = null;
  const action = customId.split(":")[1] ?? "";
  const publicAction = action === "select-category" || action === "modal-submit" || action === "rate";
  if (!publicAction) {
    if (!guild) {
      await interaction.reply({ content: "Bu işlem yalnızca sunucuda kullanılabilir.", ephemeral: true });
      return;
    }
    // Never trust the member snapshot from an old panel or modal.
    member = await guild.members.fetch({ user: user.id, force: true }).catch(() => null);
    const settings = await getTicketSettings(guild.id);
    const ticketActions = new Set([
      "claim", "unclaim", "lock", "close-request", "close-confirm", "close-reason-modal",
      "close-reason-submit", "close-cancel", "reopen", "delete-confirm", "transcript",
      "member-modal", "member-submit"
    ]);
    let permitted = false;
    if (ticketActions.has(action)) {
      const ticket = await getTicketById(customId.split(":")[2] ?? "");
      if (!ticket || ticket.guildId !== guild.id || ticket.channelId !== interaction.channelId) {
        await interaction.reply({ content: "Bilet bu sunucuya veya kanala ait değil.", ephemeral: true });
        return;
      }
      const category = await getTicketCategory(guild.id, ticket.categoryId);
      const creatorActions = new Set(["close-request", "close-confirm", "close-reason-modal", "close-reason-submit", "close-cancel", "transcript"]);
      permitted = isStaffMember(member, settings, category) || (!!member && ticket.userId === user.id && creatorActions.has(action));
    } else {
      permitted = isStaffMember(member, settings, null);
    }
    if (!permitted) {
      await interaction.reply({ content: "Bu işlem için güncel destek yetkisine sahip olmalısınız.", ephemeral: true });
      return;
    }
  }

  // 1. Main Panel - Select Category
  if (interaction.isStringSelectMenu() && customId === "lexnay-tk:select-category") {
    if (!guild) return;
    const categoryId = interaction.values[0];
    if (!categoryId || categoryId === "none") {
      await interaction.reply({
        content: `${emojiMention(emojiler.common.reject)} Tanımlı bir destek departmanı bulunamadı.`,
        ephemeral: true
      });
      return;
    }

    const category = await getTicketCategory(guild.id, categoryId);

    // If category has a custom modal prompt configured
    if (category?.modalPrompt) {
      const modal = new ModalBuilder()
        .setCustomId(`lexnay-tk:modal-submit:${categoryId}`)
        .setTitle(`${category.name} - Başvuru Formu`.slice(0, 45));

      const input = new TextInputBuilder()
        .setCustomId("modal_input")
        .setLabel(clip(category.modalPrompt, 45))
        .setStyle(TextInputStyle.Paragraph)
        .setPlaceholder("Lütfen sorununuzu veya talebinizi detaylıca açıklayınız...")
        .setRequired(true)
        .setMaxLength(1000);

      const row = new ActionRowBuilder<TextInputBuilder>().addComponents(input);
      modal.addComponents(row);

      await interaction.showModal(modal);
      return;
    }

    // Direct channel creation
    await interaction.deferReply({ ephemeral: true });
    try {
      const result = await createTicketChannel(guild, client, user, categoryId);
      await interaction.editReply({
        content: `${emojiMention(emojiler.common.approve)} Destek talebiniz başarıyla oluşturuldu: <#${result.channel.id}>`
      });
    } catch (err: any) {
      await interaction.editReply({
        content: `${emojiMention(emojiler.common.reject)} Bilet oluşturulamadı: ${err.message || err}`
      });
    }
    return;
  }

  // 2. Modal Submit for Ticket Creation
  if (interaction.isModalSubmit() && customId.startsWith("lexnay-tk:modal-submit:")) {
    if (!guild) return;
    const categoryId = customId.split(":")[2]!;
    const answer = interaction.fields.getTextInputValue("modal_input");

    await interaction.deferReply({ ephemeral: true });
    try {
      const result = await createTicketChannel(guild, client, user, categoryId, {
        "Açıklama": answer
      });
      await interaction.editReply({
        content: `${emojiMention(emojiler.common.approve)} Destek talebiniz başarıyla oluşturuldu: <#${result.channel.id}>`
      });
    } catch (err: any) {
      await interaction.editReply({
        content: `${emojiMention(emojiler.common.reject)} Bilet oluşturulamadı: ${err.message || err}`
      });
    }
    return;
  }

  // 3. Claim Ticket
  if (interaction.isButton() && customId.startsWith("lexnay-tk:claim:")) {
    if (!guild || !interaction.channel || !interaction.channel.isTextBased()) return;
    const ticketId = customId.split(":")[2]!;
    const settings = await getTicketSettings(guild.id);
    const ticket = await getTicketById(ticketId);
    const category = ticket ? await getTicketCategory(guild.id, ticket.categoryId) : null;

    if (!isStaffMember(member, settings, category)) {
      await interaction.reply({
        content: `${emojiMention(emojiler.common.reject)} Bu işlemi yalnızca destek yetkilileri gerçekleştirebilir.`,
        ephemeral: true
      });
      return;
    }

    const channel = interaction.channel as TextChannel;
    const result = await claimTicket(ticketId, user, channel);
    await interaction.reply({
      content: result.message,
      ephemeral: true
    });
    return;
  }

  // 4. Unclaim Ticket
  if (interaction.isButton() && customId.startsWith("lexnay-tk:unclaim:")) {
    if (!guild || !interaction.channel || !interaction.channel.isTextBased()) return;
    const ticketId = customId.split(":")[2]!;
    const settings = await getTicketSettings(guild.id);
    const ticket = await getTicketById(ticketId);
    const category = ticket ? await getTicketCategory(guild.id, ticket.categoryId) : null;

    if (!isStaffMember(member, settings, category)) {
      await interaction.reply({
        content: `${emojiMention(emojiler.common.reject)} Bu işlemi yalnızca destek yetkilileri gerçekleştirebilir.`,
        ephemeral: true
      });
      return;
    }

    const channel = interaction.channel as TextChannel;
    const result = await unclaimTicket(ticketId, user, channel);
    await interaction.reply({
      content: result.message,
      ephemeral: true
    });
    return;
  }

  // 5. Lock / Unlock Ticket
  if (interaction.isButton() && customId.startsWith("lexnay-tk:lock:")) {
    if (!guild || !interaction.channel || !interaction.channel.isTextBased()) return;
    const ticketId = customId.split(":")[2]!;
    const settings = await getTicketSettings(guild.id);
    const ticket = await getTicketById(ticketId);
    if (!ticket) return;
    const category = await getTicketCategory(guild.id, ticket.categoryId);

    if (!isStaffMember(member, settings, category)) {
      await interaction.reply({
        content: `${emojiMention(emojiler.common.reject)} Bu işlemi yalnızca destek yetkilileri gerçekleştirebilir.`,
        ephemeral: true
      });
      return;
    }

    const channel = interaction.channel as TextChannel;
    if (ticket.status === "locked") {
      await unlockTicket(ticketId, user, channel);
      await interaction.reply({ content: "Bilet kilidi açıldı.", ephemeral: true });
    } else {
      await lockTicket(ticketId, user, channel);
      await interaction.reply({ content: "Bilet kilitlendi.", ephemeral: true });
    }
    return;
  }

  // 6. Close Request -> Show Confirmation Card
  if (interaction.isButton() && customId.startsWith("lexnay-tk:close-request:")) {
    const ticketId = customId.split(":")[2]!;
    const ticket = await getTicketById(ticketId);
    if (!ticket) {
      await interaction.reply({ content: "Bilet kaydı bulunamadı.", ephemeral: true });
      return;
    }

    const confirmPayload = buildCloseConfirmationCard(ticket);
    await interaction.reply(confirmPayload as any);
    return;
  }

  // 7. Close Confirm -> Execute Close
  if (interaction.isButton() && customId.startsWith("lexnay-tk:close-confirm:")) {
    if (!guild || !interaction.channel || !interaction.channel.isTextBased()) return;
    const ticketId = customId.split(":")[2]!;
    const channel = interaction.channel as TextChannel;

    await interaction.reply({ content: "Bilet kapatma işlemi başlatıldı...", ephemeral: true });
    try {
      await closeTicket(ticketId, user, channel, client);
    } catch (err: any) {
      await interaction.followUp({ content: `Hata: ${err.message || err}`, ephemeral: true });
    }
    return;
  }

  // 8. Close Reason Modal Prompt
  if (interaction.isButton() && customId.startsWith("lexnay-tk:close-reason-modal:")) {
    const ticketId = customId.split(":")[2]!;
    const modal = new ModalBuilder()
      .setCustomId(`lexnay-tk:close-reason-submit:${ticketId}`)
      .setTitle("Bilet Kapatma Sebebi");

    const input = new TextInputBuilder()
      .setCustomId("close_reason")
      .setLabel("Kapatma Sebebi")
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder("Örn: Sorun çözüldü, kullanıcı bilgilendirildi.")
      .setRequired(true)
      .setMaxLength(300);

    const row = new ActionRowBuilder<TextInputBuilder>().addComponents(input);
    modal.addComponents(row);

    await interaction.showModal(modal);
    return;
  }

  // 9. Close Reason Modal Submit
  if (interaction.isModalSubmit() && customId.startsWith("lexnay-tk:close-reason-submit:")) {
    if (!guild || !interaction.channel || !interaction.channel.isTextBased()) return;
    const ticketId = customId.split(":")[2]!;
    const channel = interaction.channel as TextChannel;
    const reason = interaction.fields.getTextInputValue("close_reason");

    await interaction.reply({ content: "Bilet sebep belirtilerek kapatılıyor...", ephemeral: true });
    try {
      await closeTicket(ticketId, user, channel, client, reason);
    } catch (err: any) {
      await interaction.followUp({ content: `Hata: ${err.message || err}`, ephemeral: true });
    }
    return;
  }

  // 10. Close Cancel
  if (interaction.isButton() && customId.startsWith("lexnay-tk:close-cancel:")) {
    await interaction.message.delete().catch(() => null);
    await interaction.reply({ content: "Kapatma işlemi iptal edildi.", ephemeral: true });
    return;
  }

  // 10.1. Reopen Ticket Button
  if (interaction.isButton() && customId.startsWith("lexnay-tk:reopen:")) {
    if (!guild || !interaction.channel || !interaction.channel.isTextBased()) return;
    const ticketId = customId.split(":")[2]!;
    const settings = await getTicketSettings(guild.id);
    const ticket = await getTicketById(ticketId);
    const category = ticket ? await getTicketCategory(guild.id, ticket.categoryId) : null;

    if (!isStaffMember(member, settings, category)) {
      await interaction.reply({
        content: `${emojiMention(emojiler.common.reject)} Yalnızca destek yetkilileri bileti yeniden açabilir.`,
        ephemeral: true
      });
      return;
    }

    const channel = interaction.channel as TextChannel;
    await interaction.deferReply({ ephemeral: true });
    try {
      const res = await reopenTicket(ticketId, user, channel);
      await interaction.editReply({ content: res.message });
    } catch (err: any) {
      await interaction.editReply({ content: `Hata: ${err.message || err}` });
    }
    return;
  }

  // 10.2. Delete Ticket Channel Button (Logla & Sil)
  if (interaction.isButton() && customId.startsWith("lexnay-tk:delete-confirm:")) {
    if (!guild || !interaction.channel || !interaction.channel.isTextBased()) return;
    const ticketId = customId.split(":")[2]!;
    const settings = await getTicketSettings(guild.id);
    const ticket = await getTicketById(ticketId);
    const category = ticket ? await getTicketCategory(guild.id, ticket.categoryId) : null;

    if (!isStaffMember(member, settings, category)) {
      await interaction.reply({
        content: `${emojiMention(emojiler.common.reject)} Yalnızca destek yetkilileri bilet kanalını silebilir.`,
        ephemeral: true
      });
      return;
    }

    const channel = interaction.channel as TextChannel;
    await interaction.reply({
      content: `${emojiMention(emojiler.common.warning)} Bilet kanalı silme işlemi başlatıldı...`,
      ephemeral: true
    });
    try {
      await deleteTicketChannel(ticketId, user, channel, client);
    } catch (err: any) {
      await interaction.followUp({ content: `Hata: ${err.message || err}`, ephemeral: true });
    }
    return;
  }

  // 11. Live Transcript Button
  if (interaction.isButton() && customId.startsWith("lexnay-tk:transcript:")) {
    if (!guild || !interaction.channel || !interaction.channel.isTextBased()) return;
    const ticketId = customId.split(":")[2]!;
    const ticket = await getTicketById(ticketId);
    if (!ticket) return;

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
      closedReason: "Anlık Döküm"
    });

    await interaction.editReply({
      content: `${emojiMention(emojiler.common.list)} Güncel konuşma dökümü oluşturuldu:`,
      files: [htmlFile, txtFile]
    });
    return;
  }

  // 12. Member Modal Prompt
  if (interaction.isButton() && customId.startsWith("lexnay-tk:member-modal:")) {
    const ticketId = customId.split(":")[2]!;
    const modal = new ModalBuilder()
      .setCustomId(`lexnay-tk:member-submit:${ticketId}`)
      .setTitle("Bilet Üye Yönetimi");

    const inputUser = new TextInputBuilder()
      .setCustomId("target_user_id")
      .setLabel("Kullanıcı ID veya @Etiket")
      .setStyle(TextInputStyle.Short)
      .setPlaceholder("Örn: 123456789012345678")
      .setRequired(true);

    const inputAction = new TextInputBuilder()
      .setCustomId("target_action")
      .setLabel("İşlem: 'ekle' veya 'cikar'")
      .setStyle(TextInputStyle.Short)
      .setPlaceholder("ekle ya da cikar")
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(inputUser),
      new ActionRowBuilder<TextInputBuilder>().addComponents(inputAction)
    );

    await interaction.showModal(modal);
    return;
  }

  // 13. Member Modal Submit
  if (interaction.isModalSubmit() && customId.startsWith("lexnay-tk:member-submit:")) {
    if (!guild || !interaction.channel || !interaction.channel.isTextBased()) return;
    const ticketId = customId.split(":")[2]!;
    const rawUserId = interaction.fields.getTextInputValue("target_user_id").replace(/[<@!>]/g, "").trim();
    const action = interaction.fields.getTextInputValue("target_action").toLowerCase().trim();

    const targetMember = await guild.members.fetch(rawUserId).catch(() => null);
    if (!targetMember) {
      await interaction.reply({ content: "Belirtilen kullanıcı sunucuda bulunamadı.", ephemeral: true });
      return;
    }

    const channel = interaction.channel as TextChannel;
    if (action === "ekle" || action === "add") {
      const res = await addMemberToTicket(ticketId, targetMember, channel);
      await interaction.reply({ content: res.message, ephemeral: true });
    } else {
      const res = await removeMemberFromTicket(ticketId, targetMember, channel);
      await interaction.reply({ content: res.message, ephemeral: true });
    }
    return;
  }

  // 14. 5-Star Rating Feedback in DM
  if (interaction.isButton() && customId.startsWith("lexnay-tk:rate:")) {
    const parts = customId.split(":");
    const ticketId = parts[2]!;
    const stars = Number(parts[3] || "5");
    const ticket = await getTicketById(ticketId);

    if (ticket) {
      if (ticket.userId !== user.id || ticket.status !== "closed" || !Number.isInteger(stars) || stars < 1 || stars > 5) {
        await interaction.reply({ content: "Yalnızca kendi kapatılmış biletinizi 1–5 yıldız ile değerlendirebilirsiniz.", ephemeral: true });
        return;
      }
      const settings = await getTicketSettings(ticket.guildId);
      if (!settings.dmFeedbackSurvey) {
        await interaction.update({
          content: `${emojiMention(emojiler.common.warning)} Bu sunucuda memnuniyet anketi sistemi şu anda devre dışıdır.`,
          embeds: [],
          components: []
        });
        return;
      }
      await recordTicketFeedback(ticket.guildId, ticketId, user.id, stars, client);
      await interaction.update({
        content: `${emojiMention(emojiler.common.approve)} Değerlendirmeniz (${stars} ⭐) başarıyla kaydedildi! Teşekkür ederiz.`,
        embeds: [],
        components: []
      });
    } else {
      await interaction.reply({ content: "Geri bildirim kaydedilemedi.", ephemeral: true });
    }
    return;
  }

  // 15. Settings Toggle
  if (interaction.isButton() && customId === "lexnay-tk:settings-toggle") {
    if (!guild) return;
    const settings = await getTicketSettings(guild.id);
    const updated = await saveTicketSettings(guild.id, { enabled: !settings.enabled });
    const categories = await getTicketCategories(guild.id);
    const overview = buildTicketSettingsOverview(updated, categories.length);
    await (interaction as ButtonInteraction).update(overview as any);
    return;
  }

  // 16. Settings DM Toggle
  if (interaction.isButton() && customId === "lexnay-tk:settings-dm-toggle") {
    if (!guild) return;
    const settings = await getTicketSettings(guild.id);
    const updated = await saveTicketSettings(guild.id, {
      dmTranscript: !settings.dmTranscript
    });
    const categories = await getTicketCategories(guild.id);
    const overview = buildTicketSettingsOverview(updated, categories.length);
    await (interaction as ButtonInteraction).update(overview as any);
    return;
  }

  // 16.1. Settings Survey Toggle
  if (interaction.isButton() && customId === "lexnay-tk:settings-survey-toggle") {
    if (!guild) return;
    const settings = await getTicketSettings(guild.id);
    const updated = await saveTicketSettings(guild.id, {
      dmFeedbackSurvey: !settings.dmFeedbackSurvey
    });
    const categories = await getTicketCategories(guild.id);
    const overview = buildTicketSettingsOverview(updated, categories.length);
    await (interaction as ButtonInteraction).update(overview as any);
    return;
  }

  // 17. Settings Refresh
  if (interaction.isButton() && customId === "lexnay-tk:settings-refresh") {
    if (!guild) return;
    const settings = await getTicketSettings(guild.id);
    const categories = await getTicketCategories(guild.id);
    const overview = buildTicketSettingsOverview(settings, categories.length);
    await (interaction as ButtonInteraction).update(overview as any);
    return;
  }

  // ==========================================
  // MASTER PANEL INTERACTIONS (MERKEZİ YÖNETİM)
  // ==========================================

  // Master Panel Tab Navigation
  if (interaction.isButton() && customId.startsWith("lexnay-tk:nav:")) {
    if (!guild) return;
    const tab = customId.split(":")[2] as TicketPanelTab;
    const payload = await buildTicketMasterPanelPayload(guild, client, tab);
    await (interaction as ButtonInteraction).update(payload as any);
    return;
  }

  // Master Panel Toggle Enable
  if (interaction.isButton() && customId === "lexnay-tk:tab-toggle-enable") {
    if (!guild) return;
    const settings = await getTicketSettings(guild.id);
    await saveTicketSettings(guild.id, { enabled: !settings.enabled });
    const payload = await buildTicketMasterPanelPayload(guild, client, "main");
    await (interaction as ButtonInteraction).update(payload as any);
    return;
  }

  // Master Panel Toggle DM Transcript
  if (interaction.isButton() && customId === "lexnay-tk:toggle-dm-all") {
    if (!guild) return;
    const settings = await getTicketSettings(guild.id);
    const nextState = !settings.dmTranscript;
    await saveTicketSettings(guild.id, {
      dmTranscript: nextState
    });
    const payload = await buildTicketMasterPanelPayload(guild, client, "main");
    await (interaction as ButtonInteraction).update(payload as any);
    return;
  }

  // Master Panel Toggle Survey (Memnuniyet Anketi Aç/Kapat)
  if (interaction.isButton() && customId === "lexnay-tk:toggle-survey") {
    if (!guild) return;
    const settings = await getTicketSettings(guild.id);
    const nextState = !settings.dmFeedbackSurvey;
    await saveTicketSettings(guild.id, {
      dmFeedbackSurvey: nextState
    });
    const payload = await buildTicketMasterPanelPayload(guild, client, "main");
    await (interaction as ButtonInteraction).update(payload as any);
    return;
  }

  // Master Panel Select Staff Roles
  if (interaction.isRoleSelectMenu() && customId === "lexnay-tk:select-staff-roles") {
    if (!guild) return;
    await saveTicketSettings(guild.id, { defaultStaffRoleIds: interaction.values });
    const payload = await buildTicketMasterPanelPayload(guild, client, "main");
    await (interaction as RoleSelectMenuInteraction).update(payload as any);
    return;
  }

  // Master Panel Select Log Channel
  if (interaction.isChannelSelectMenu() && customId === "lexnay-tk:select-log-channel") {
    if (!guild) return;
    const selectedChannelId = interaction.values[0];
    await saveTicketSettings(guild.id, { logChannelId: selectedChannelId || null });
    const payload = await buildTicketMasterPanelPayload(guild, client, "main");
    await (interaction as ChannelSelectMenuInteraction).update(payload as any);
    return;
  }

  // Master Panel Deploy Channel Select
  if (interaction.isChannelSelectMenu() && customId === "lexnay-tk:deploy-channel-select") {
    if (!guild) return;
    const targetChannelId = interaction.values[0];
    if (!targetChannelId) return;
    const targetChannel = guild.channels.cache.get(targetChannelId) as TextChannel | undefined;

    if (!targetChannel || !targetChannel.isTextBased()) {
      await interaction.reply({
        content: `${emojiMention(emojiler.common.reject)} Geçerli bir metin kanalı bulunamadı.`,
        ephemeral: true
      });
      return;
    }

    const settings = await getTicketSettings(guild.id);
    const categories = await ensureDefaultTicketCategories(guild.id);
    const panelPayload = buildTicketOpenPanel(settings, categories, client);

    const sent = await targetChannel.send(panelPayload as any);
    await saveTicketSettings(guild.id, {
      panelChannelId: targetChannel.id,
      panelMessageId: sent.id
    });

    const payload = await buildTicketMasterPanelPayload(guild, client, "main");
    await (interaction as ChannelSelectMenuInteraction).update(payload as any);
    await interaction.followUp({
      content: `${emojiMention(emojiler.common.approve)} Bilet açılış paneli <#${targetChannel.id}> kanalına başarıyla kuruldu.`,
      ephemeral: true
    });
    return;
  }

  // Master Panel Open Settings Modal
  if (interaction.isButton() && customId === "lexnay-tk:open-settings-modal") {
    if (!guild) return;
    const settings = await getTicketSettings(guild.id);

    const modal = new ModalBuilder()
      .setCustomId("lexnay-tk:submit-settings-modal")
      .setTitle("Limit & Format Ayarları");

    const inputLimit = new TextInputBuilder()
      .setCustomId("modal_max_tickets")
      .setLabel("Kullanıcı Başı Bilet Limiti (1-5)")
      .setStyle(TextInputStyle.Short)
      .setValue(String(settings.maxTicketsPerUser))
      .setRequired(true);

    const inputFormat = new TextInputBuilder()
      .setCustomId("modal_naming_format")
      .setLabel("Kanal İsim Şablonu")
      .setStyle(TextInputStyle.Short)
      .setValue(settings.namingFormat)
      .setPlaceholder("talep-{number}")
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(inputLimit),
      new ActionRowBuilder<TextInputBuilder>().addComponents(inputFormat)
    );

    await interaction.showModal(modal);
    return;
  }

  // Master Panel Submit Settings Modal
  if (interaction.isModalSubmit() && customId === "lexnay-tk:submit-settings-modal") {
    if (!guild) return;
    const rawLimit = Number(interaction.fields.getTextInputValue("modal_max_tickets") || "1");
    const limit = Math.max(1, Math.min(5, isNaN(rawLimit) ? 1 : rawLimit));
    const format =
      interaction.fields.getTextInputValue("modal_naming_format").trim() || "talep-{number}";

    await saveTicketSettings(guild.id, {
      maxTicketsPerUser: limit,
      namingFormat: format
    });

    await interaction.reply({
      content: `${emojiMention(emojiler.common.approve)} Ayarlar kaydedildi: Limit = **${limit}**, Format = \`${format}\``,
      ephemeral: true
    });
    return;
  }

  // Master Panel Add Category Modal
  if (interaction.isButton() && customId === "lexnay-tk:cat-add-modal") {
    const modal = new ModalBuilder()
      .setCustomId("lexnay-tk:submit-cat-add-modal")
      .setTitle("Yeni Destek Departmanı Ekle");

    const inputId = new TextInputBuilder()
      .setCustomId("cat_id")
      .setLabel("Departman ID (küçük harf, örn: teknik)")
      .setStyle(TextInputStyle.Short)
      .setRequired(true);

    const inputName = new TextInputBuilder()
      .setCustomId("cat_name")
      .setLabel("Departman Adı (örn: Teknik Destek)")
      .setStyle(TextInputStyle.Short)
      .setRequired(true);

    const inputDesc = new TextInputBuilder()
      .setCustomId("cat_desc")
      .setLabel("Kısa Açıklama")
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true);

    const inputParentId = new TextInputBuilder()
      .setCustomId("cat_parent_id")
      .setLabel("Discord Kategori ID (İsteğe Bağlı)")
      .setStyle(TextInputStyle.Short)
      .setPlaceholder("Kanalların açılacağı üst kategori ID'si")
      .setRequired(false);

    const inputPrompt = new TextInputBuilder()
      .setCustomId("cat_prompt")
      .setLabel("Açılış Form Sorusu (İsteğe Bağlı)")
      .setStyle(TextInputStyle.Short)
      .setRequired(false);

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(inputId),
      new ActionRowBuilder<TextInputBuilder>().addComponents(inputName),
      new ActionRowBuilder<TextInputBuilder>().addComponents(inputDesc),
      new ActionRowBuilder<TextInputBuilder>().addComponents(inputParentId),
      new ActionRowBuilder<TextInputBuilder>().addComponents(inputPrompt)
    );

    await interaction.showModal(modal);
    return;
  }

  // Master Panel Submit Category Add Modal
  if (interaction.isModalSubmit() && customId === "lexnay-tk:submit-cat-add-modal") {
    if (!guild) return;
    const catId = interaction.fields
      .getTextInputValue("cat_id")
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "");
    const name = interaction.fields.getTextInputValue("cat_name");
    const desc = interaction.fields.getTextInputValue("cat_desc");
    const rawParentId = interaction.fields.getTextInputValue("cat_parent_id")?.trim() || null;
    const prompt = interaction.fields.getTextInputValue("cat_prompt") || null;

    let validParentId: string | null = null;
    if (rawParentId) {
      let parentChan = guild.channels.cache.get(rawParentId);
      if (!parentChan) {
        parentChan = (await guild.channels.fetch(rawParentId).catch(() => null)) as any;
      }
      if (parentChan && parentChan.type === ChannelType.GuildCategory) {
        validParentId = parentChan.id;
      } else {
        await interaction.reply({
          content: `${emojiMention(emojiler.common.reject)} Belirtilen Discord Kategori ID'si (\`${rawParentId}\`) sunucuda geçerli bir kategori kanalı değil.`,
          ephemeral: true
        });
        return;
      }
    }

    await saveTicketCategory(guild.id, {
      id: `${guild.id}-${catId}`,
      guildId: guild.id,
      name,
      description: desc,
      emojiJson: null,
      staffRoleIds: [],
      parentCategoryId: validParentId,
      modalPrompt: prompt,
      namingFormat: `${catId}-{number}`,
      orderIndex: 0
    });

    await interaction.reply({
      content: `${emojiMention(emojiler.common.approve)} **${name}** departmanı ${
        validParentId ? `<#${validParentId}> kategorisine bağlı olarak ` : ""
      }başarıyla eklendi.`,
      ephemeral: true
    });
    return;
  }

  // Master Panel Bind Category to Discord Parent Modal
  if (interaction.isButton() && customId === "lexnay-tk:cat-parent-modal") {
    const modal = new ModalBuilder()
      .setCustomId("lexnay-tk:submit-cat-parent-modal")
      .setTitle("Departmana Kategori ID Bağla");

    const inputCatId = new TextInputBuilder()
      .setCustomId("target_cat_id")
      .setLabel("Departman ID (örn: genel, sikayet, vip)")
      .setStyle(TextInputStyle.Short)
      .setPlaceholder("Ayarını değiştirmek istediğiniz departman ID'si")
      .setRequired(true);

    const inputParentId = new TextInputBuilder()
      .setCustomId("target_parent_id")
      .setLabel("Discord Kategori ID (veya sıfırla)")
      .setStyle(TextInputStyle.Short)
      .setPlaceholder("Discord kategori kanalı ID'si (sıfırlamak için 'sil')")
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(inputCatId),
      new ActionRowBuilder<TextInputBuilder>().addComponents(inputParentId)
    );

    await interaction.showModal(modal);
    return;
  }

  // Master Panel Submit Bind Category Modal
  if (interaction.isModalSubmit() && customId === "lexnay-tk:submit-cat-parent-modal") {
    if (!guild) return;
    const rawCatId = interaction.fields.getTextInputValue("target_cat_id").trim().toLowerCase();
    const rawParentId = interaction.fields.getTextInputValue("target_parent_id").trim();

    const categories = await getTicketCategories(guild.id);
    const cat = categories.find(
      (c) => c.id === rawCatId || c.id === `${guild.id}-${rawCatId}` || c.id.endsWith(`-${rawCatId}`)
    );

    if (!cat) {
      await interaction.reply({
        content: `${emojiMention(emojiler.common.reject)} \`${rawCatId}\` kimliğine sahip bir destek departmanı bulunamadı.`,
        ephemeral: true
      });
      return;
    }

    if (rawParentId.toLowerCase() === "sil" || rawParentId === "0" || !rawParentId) {
      await saveTicketCategory(guild.id, {
        ...cat,
        parentCategoryId: null
      });

      await interaction.reply({
        content: `${emojiMention(emojiler.common.approve)} **${cat.name}** departmanının özel Discord kategori bağı kaldırıldı. Artık varsayılan kategoride açılacaktır.`,
        ephemeral: true
      });
      return;
    }

    let parentChan = guild.channels.cache.get(rawParentId);
    if (!parentChan) {
      parentChan = (await guild.channels.fetch(rawParentId).catch(() => null)) as any;
    }

    if (!parentChan || parentChan.type !== ChannelType.GuildCategory) {
      await interaction.reply({
        content: `${emojiMention(emojiler.common.reject)} Belirtilen ID (\`${rawParentId}\`) sunucuda geçerli bir Discord kategori kanalı değil.`,
        ephemeral: true
      });
      return;
    }

    await saveTicketCategory(guild.id, {
      ...cat,
      parentCategoryId: parentChan.id
    });

    await interaction.reply({
      content: `${emojiMention(emojiler.common.approve)} **${cat.name}** departmanı başarıyla <#${parentChan.id}> (\`${parentChan.id}\`) kategorisine bağlandı! Artık bu departmana ait biletler bu kategori altında açılacaktır.`,
      ephemeral: true
    });
    return;
  }

  // Master Panel Category Delete Select
  if (interaction.isStringSelectMenu() && customId === "lexnay-tk:cat-delete-select") {
    if (!guild) return;
    const catId = interaction.values[0];
    if (catId && catId !== "none") {
      await deleteTicketCategory(guild.id, catId);
    }
    const payload = await buildTicketMasterPanelPayload(guild, client, "categories");
    await (interaction as StringSelectMenuInteraction).update(payload as any);
    return;
  }

  // Master Panel Blacklist Add Modal
  if (interaction.isButton() && customId === "lexnay-tk:bl-add-modal") {
    const modal = new ModalBuilder()
      .setCustomId("lexnay-tk:submit-bl-add-modal")
      .setTitle("Kullanıcı Destek Engeli");

    const inputUser = new TextInputBuilder()
      .setCustomId("bl_user_id")
      .setLabel("Kullanıcı ID veya @Etiket")
      .setStyle(TextInputStyle.Short)
      .setPlaceholder("123456789012345678")
      .setRequired(true);

    const inputReason = new TextInputBuilder()
      .setCustomId("bl_reason")
      .setLabel("Engelleme Gerekçesi")
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder("Spam bilet açma / troll")
      .setRequired(false);

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(inputUser),
      new ActionRowBuilder<TextInputBuilder>().addComponents(inputReason)
    );

    await interaction.showModal(modal);
    return;
  }

  // Master Panel Submit Blacklist Add Modal
  if (interaction.isModalSubmit() && customId === "lexnay-tk:submit-bl-add-modal") {
    if (!guild) return;
    const rawUser = interaction.fields
      .getTextInputValue("bl_user_id")
      .replace(/[<@!>]/g, "")
      .trim();
    const reason = interaction.fields.getTextInputValue("bl_reason") || "Belirtilmedi";

    await addTicketBlacklist(guild.id, rawUser, user.id, reason);
    await interaction.reply({
      content: `${emojiMention(emojiler.common.approve)} <@${rawUser}> destek karalistesine eklendi.`,
      ephemeral: true
    });
    return;
  }

  // Master Panel Blacklist Remove Select
  if (interaction.isStringSelectMenu() && customId === "lexnay-tk:bl-remove-select") {
    if (!guild) return;
    const targetUserId = interaction.values[0];
    if (targetUserId) {
      await removeTicketBlacklist(guild.id, targetUserId);
    }
    const payload = await buildTicketMasterPanelPayload(guild, client, "blacklist");
    await (interaction as StringSelectMenuInteraction).update(payload as any);
    return;
  }
}
