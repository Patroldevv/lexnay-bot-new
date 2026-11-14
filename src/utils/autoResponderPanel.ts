import { clip } from "./text.js";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ChatInputCommandInteraction,
  type Guild,
  type Interaction,
  type Message,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
  type ButtonInteraction
} from "discord.js";
import { emojiler, emojiMention, emojiObject } from "../emojiler.js";
import { section, textDisplay, thumbnail } from "./componentsV2.js";
import {
  canManageAutoResponders,
  createAutoResponder,
  deleteAutoResponder,
  getAutoResponderById,
  getAutoResponderSettings,
  getAutoResponders,
  saveAutoResponderSettings,
  toggleAutoResponder,
  toggleAutoResponderSystem,
  updateAutoResponder
} from "./autoResponderService.js";
import type { AutoResponder, AutoResponderMatchType } from "../database/schema/autoResponders.js";
import { logger } from "./logger.js";

export function isAutoResponderComponent(customId: string): boolean {
  return customId.startsWith("lexnay-ar:");
}

const ITEMS_PER_PAGE = 5;

export async function buildAutoResponderMasterPanelPayload(
  guild: Guild,
  options?: {
    page?: number;
    selectedId?: string | undefined;
    view?: "main" | "list" | "settings";
  }
) {
  const view = options?.view ?? "main";
  const page = options?.page ?? 1;
  const selectedId = options?.selectedId;

  const settings = await getAutoResponderSettings(guild.id);
  const responders = await getAutoResponders(guild.id);
  const totalCount = responders.length;
  const activeCount = responders.filter((r) => r.enabled).length;

  const botName = guild.client.user?.username ?? "Lexnay";
  const avatarUrl =
    guild.client.user?.displayAvatarURL({ size: 256 }) ??
    "https://cdn.discordapp.com/embed/avatars/0.png";

  const rows: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [];

  // ================= VIEW: MAIN =================
  if (view === "main") {
    const statusBadge = settings.enabled
      ? `${emojiMention(emojiler.common.approve)} **Açık**`
      : `${emojiMention(emojiler.common.reject)} **Kapalı**`;

    const replyModeText =
      settings.defaultReplyMode === "reply"
        ? "Mesaja Yanıt (Reply)"
        : settings.defaultReplyMode === "send"
        ? "Kanala Mesaj (Send)"
        : "Özel Mesaj (DM)";

    const card = {
      type: 17,
      accent_color: 0x5865f2,
      components: [
        section(
          thumbnail(avatarUrl, botName),
          textDisplay(
            `# ${emojiMention(emojiler.protection.system)} Oto-Cevap & Özel Tetikleyici Sistemi\n\n` +
              `Sunucunuzdaki belirli kelimelere, selamlara veya sorulara botun otomatik yanıt vermesini sağlar.\n\n` +
              `### 📊 Sistem Durumu ve Ayarlar\n` +
              `• **Sistem Durumu:** ${statusBadge}\n` +
              `• **Toplam Oto-Cevap:** \`${totalCount}\` adet (Aktif: \`${activeCount}\`)\n` +
              `• **Bekleme Süresi (Cooldown):** \`${settings.cooldownSeconds}\` saniye\n` +
              `• **Varsayılan Yanıt Şekli:** \`${replyModeText}\`\n` +
              `• **Tetikleyici Mesajı Sil:** \`${settings.defaultDeleteTrigger ? "Evet (Silinir)" : "Hayır"}\`\n\n` +
              `*Aşağıdaki butonları kullanarak yeni yanıtlar ekleyebilir, mevcutları listeleyebilir veya sistem ayarlarını düzenleyebilirsiniz.*`
          )
        )
      ]
    };

    const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("lexnay-ar:open-add-modal")
        .setLabel("Oto-Cevap Ekle")
        .setStyle(ButtonStyle.Success)
        .setEmoji(emojiObject(emojiler.common.approve)),
      new ButtonBuilder()
        .setCustomId("lexnay-ar:nav:list:1")
        .setLabel(`Oto-Cevapları Listele (${totalCount})`)
        .setStyle(ButtonStyle.Primary)
        .setEmoji(emojiObject(emojiler.common.list)),
      new ButtonBuilder()
        .setCustomId("lexnay-ar:nav:settings")
        .setLabel("Hızlı Ayarlar")
        .setStyle(ButtonStyle.Secondary)
        .setEmoji(emojiObject(emojiler.common.edit)),
      new ButtonBuilder()
        .setCustomId("lexnay-ar:toggle-system")
        .setLabel(settings.enabled ? "Sistemi Kapat" : "Sistemi Aç")
        .setStyle(settings.enabled ? ButtonStyle.Danger : ButtonStyle.Success)
        .setEmoji(emojiObject(settings.enabled ? emojiler.common.reject : emojiler.common.approve)),
      new ButtonBuilder()
        .setCustomId("lexnay-ar:refresh:main")
        .setLabel("Yenile")
        .setStyle(ButtonStyle.Secondary)
        .setEmoji(emojiObject(emojiler.common.refresh))
    );

    rows.push(row1);

    return {
      flags: 32768,
      components: [card, ...rows.map((r) => r.toJSON())]
    };
  }

  // ================= VIEW: LIST / DETAIL =================
  if (view === "list") {
    let selectedItem: AutoResponder | null = null;
    if (selectedId) {
      selectedItem = (await getAutoResponderById(guild.id, selectedId)) ?? null;
    }

    const totalPages = Math.max(1, Math.ceil(totalCount / ITEMS_PER_PAGE));
    const currentPage = Math.min(Math.max(1, page), totalPages);
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    const pageItems = responders.slice(startIndex, startIndex + ITEMS_PER_PAGE);

    const matchTypeLabels: Record<AutoResponderMatchType, string> = {
      exact: "Tam Eşleşme",
      contains: "İçerir",
      startsWith: "İle Başlar",
      endsWith: "İle Biter"
    };

    let contentText = "";

    if (selectedItem) {
      const matchLabel = matchTypeLabels[selectedItem.matchType] ?? selectedItem.matchType;
      const statusIcon = selectedItem.enabled
        ? `${emojiMention(emojiler.common.approve)} Aktif`
        : `${emojiMention(emojiler.common.reject)} Devre Dışı`;

      const previewResponse =
        selectedItem.response.length > 200
          ? clip(selectedItem.response, 197) + "..."
          : selectedItem.response;

      contentText =
        `# ${emojiMention(emojiler.common.list)} Oto-Cevap Detayı: \`${selectedItem.trigger}\`\n\n` +
        `• **ID:** \`${selectedItem.id}\`\n` +
        `• **Tetikleyici Kelime:** \`${selectedItem.trigger}\`\n` +
        `• **Eşleşme Türü:** \`${matchLabel}\`\n` +
        `• **Durum:** ${statusIcon}\n` +
        `• **Büyük/Küçük Harf Duyarlı:** \`${selectedItem.caseSensitive ? "Evet" : "Hayır"}\`\n` +
        `• **Yanıt Modu:** \`${selectedItem.replyMode}\`\n` +
        `• **Tetikleyiciyi Sil:** \`${selectedItem.deleteTrigger ? "Evet" : "Hayır"}\`\n` +
        `• **Toplam Tetiklenme:** \`${selectedItem.triggerCount}\` kez\n\n` +
        `**Botun Vereceği Yanıt:**\n\`\`\`\n${previewResponse}\n\`\`\``;
    } else {
      const listLines = pageItems.map((item, idx) => {
        const itemNumber = startIndex + idx + 1;
        const icon = item.enabled
          ? emojiMention(emojiler.common.approve)
          : emojiMention(emojiler.common.reject);
        const matchLabel = matchTypeLabels[item.matchType] ?? item.matchType;
        const shortResp =
          item.response.length > 40 ? clip(item.response, 37) + "..." : item.response;

        return `**${itemNumber}.** ${icon} \`${item.trigger}\` [${matchLabel}]\n   ↳ *${shortResp}* (\`${item.triggerCount}\` tetiklenme)`;
      });

      const bodyText =
        listLines.length > 0
          ? listLines.join("\n\n")
          : "*Bu sunucuda henüz kayıtlı bir oto-cevap bulunmuyor.*";

      contentText =
        `# ${emojiMention(emojiler.common.list)} Kayıtlı Oto-Cevaplar (Sayfa ${currentPage}/${totalPages})\n\n` +
        `${bodyText}\n\n` +
        `*Aşağıdaki menüden bir oto-cevabı seçerek düzenleyebilir veya silebilirsiniz.*`;
    }

    const card = {
      type: 17,
      accent_color: 0x5865f2,
      components: [
        section(
          thumbnail(avatarUrl, botName),
          textDisplay(contentText)
        )
      ]
    };

    // Item Seçim Menüsü
    if (pageItems.length > 0 && !selectedItem) {
      const selectMenu = new StringSelectMenuBuilder()
        .setCustomId("lexnay-ar:select-item")
        .setPlaceholder("İncelemek veya düzenlemek için bir oto-cevap seçin...")
        .addOptions(
          pageItems.map((item) => ({
            label: clip(item.trigger, 50),
            description: clip(item.response, 50),
            value: item.id,
            emoji: emojiObject(item.enabled ? emojiler.common.approve : emojiler.common.reject)
          }))
        );

      rows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(selectMenu));
    }

    // Buton Satırları
    if (selectedItem) {
      const actionRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`lexnay-ar:open-edit-modal:${selectedItem.id}`)
          .setLabel("Düzenle")
          .setStyle(ButtonStyle.Primary)
          .setEmoji(emojiObject(emojiler.common.edit)),
        new ButtonBuilder()
          .setCustomId(`lexnay-ar:toggle-item:${selectedItem.id}`)
          .setLabel(selectedItem.enabled ? "Pasifleştir" : "Aktifleştir")
          .setStyle(selectedItem.enabled ? ButtonStyle.Secondary : ButtonStyle.Success)
          .setEmoji(emojiObject(selectedItem.enabled ? emojiler.common.reject : emojiler.common.approve)),
        new ButtonBuilder()
          .setCustomId(`lexnay-ar:delete-item:${selectedItem.id}`)
          .setLabel("Sil")
          .setStyle(ButtonStyle.Danger)
          .setEmoji(emojiObject(emojiler.common.warning)),
        new ButtonBuilder()
          .setCustomId(`lexnay-ar:nav:list:${currentPage}`)
          .setLabel("Listeye Dön")
          .setStyle(ButtonStyle.Secondary)
          .setEmoji(emojiObject(emojiler.common.list)),
        new ButtonBuilder()
          .setCustomId("lexnay-ar:nav:main")
          .setLabel("Ana Panel")
          .setStyle(ButtonStyle.Secondary)
          .setEmoji(emojiObject(emojiler.common.refresh))
      );
      rows.push(actionRow);
    } else {
      const navRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`lexnay-ar:nav:list:${currentPage - 1}`)
          .setLabel("Önceki")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(currentPage <= 1),
        new ButtonBuilder()
          .setCustomId("lexnay-ar:open-add-modal")
          .setLabel("Yeni Ekle")
          .setStyle(ButtonStyle.Success)
          .setEmoji(emojiObject(emojiler.common.approve)),
        new ButtonBuilder()
          .setCustomId("lexnay-ar:nav:main")
          .setLabel("Ana Menü")
          .setStyle(ButtonStyle.Secondary)
          .setEmoji(emojiObject(emojiler.common.refresh)),
        new ButtonBuilder()
          .setCustomId(`lexnay-ar:nav:list:${currentPage + 1}`)
          .setLabel("Sonraki")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(currentPage >= totalPages)
      );
      rows.push(navRow);
    }

    return {
      flags: 32768,
      components: [card, ...rows.map((r) => r.toJSON())]
    };
  }

  // ================= VIEW: SETTINGS =================
  const replyModeText =
    settings.defaultReplyMode === "reply"
      ? "Mesaja Yanıt (Reply)"
      : settings.defaultReplyMode === "send"
      ? "Kanala Mesaj (Send)"
      : "Özel Mesaj (DM)";

  const card = {
    type: 17,
    accent_color: 0x5865f2,
    components: [
      section(
        thumbnail(avatarUrl, botName),
        textDisplay(
          `# ${emojiMention(emojiler.common.edit)} Oto-Cevap Hızlı Yapılandırma\n\n` +
            `Sunucu genelindeki oto-cevap davranışlarını özelleştirin:\n\n` +
            `• **Bekleme Süresi (Cooldown):** \`${settings.cooldownSeconds}\` saniye\n` +
            `• **Varsayılan Yanıt Türü:** \`${replyModeText}\`\n` +
            `• **Tetikleyici Mesajı Otomatik Sil:** \`${settings.defaultDeleteTrigger ? "Açık" : "Kapalı"}\`\n\n` +
            `*Aşağıdaki butonları kullanarak değerleri değiştirebilirsiniz.*`
        )
      )
    ]
  };

  const rowSettings = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("lexnay-ar:cycle-cooldown")
      .setLabel(`Cooldown: ${settings.cooldownSeconds}sn`)
      .setStyle(ButtonStyle.Primary)
      .setEmoji(emojiObject(emojiler.common.time)),
    new ButtonBuilder()
      .setCustomId("lexnay-ar:cycle-reply-mode")
      .setLabel(`Yanıt Modu: ${settings.defaultReplyMode}`)
      .setStyle(ButtonStyle.Primary)
      .setEmoji(emojiObject(emojiler.common.message)),
    new ButtonBuilder()
      .setCustomId("lexnay-ar:toggle-delete-trigger")
      .setLabel(`Mesajı Sil: ${settings.defaultDeleteTrigger ? "Açık" : "Kapalı"}`)
      .setStyle(settings.defaultDeleteTrigger ? ButtonStyle.Success : ButtonStyle.Secondary)
      .setEmoji(emojiObject(emojiler.common.edit)),
    new ButtonBuilder()
      .setCustomId("lexnay-ar:nav:main")
      .setLabel("Ana Menüye Dön")
      .setStyle(ButtonStyle.Secondary)
      .setEmoji(emojiObject(emojiler.common.refresh))
  );

  rows.push(rowSettings);

  return {
    flags: 32768,
    components: [card, ...rows.map((r) => r.toJSON())]
  };
}

export function buildAutoResponderAddModal(initial?: {
  trigger?: string;
  response?: string;
  matchType?: string;
  options?: string;
}) {
  const modal = new ModalBuilder()
    .setCustomId("lexnay-ar:submit-add-modal")
    .setTitle("Yeni Oto-Cevap Ekle");

  const triggerInput = new TextInputBuilder()
    .setCustomId("ar_trigger")
    .setLabel("Tetikleyici Kelime / Cümle")
    .setPlaceholder("Örn: sa, discord, fiyat, ip")
    .setStyle(TextInputStyle.Short)
    .setMinLength(1)
    .setMaxLength(100)
    .setRequired(true);

  if (initial?.trigger) triggerInput.setValue(initial.trigger);

  const responseInput = new TextInputBuilder()
    .setCustomId("ar_response")
    .setLabel("Botun Vereceği Yanıt (Değişken Destekli)")
    .setPlaceholder("Örn: Aleyküm selam {user}, hoş geldin!")
    .setStyle(TextInputStyle.Paragraph)
    .setMinLength(1)
    .setMaxLength(2000)
    .setRequired(true);

  if (initial?.response) responseInput.setValue(initial.response);

  const matchTypeInput = new TextInputBuilder()
    .setCustomId("ar_match_type")
    .setLabel("Eşleşme Türü (tam / içerir / başlar / biter)")
    .setPlaceholder("tam")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(20)
    .setRequired(false);

  if (initial?.matchType) matchTypeInput.setValue(initial.matchType);

  const optionsInput = new TextInputBuilder()
    .setCustomId("ar_options")
    .setLabel("Ek Seçenekler (örn: sil=evet, dm=evet)")
    .setPlaceholder("sil=evet, dm=hayır, duyarlı=hayır")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(100)
    .setRequired(false);

  if (initial?.options) optionsInput.setValue(initial.options);

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(triggerInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(responseInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(matchTypeInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(optionsInput)
  );

  return modal;
}

export function buildAutoResponderEditModal(item: AutoResponder) {
  const modal = new ModalBuilder()
    .setCustomId(`lexnay-ar:submit-edit-modal:${item.id}`)
    .setTitle(`Oto-Cevap Düzenle: ${clip(item.trigger, 20)}`);

  const triggerInput = new TextInputBuilder()
    .setCustomId("ar_trigger")
    .setLabel("Tetikleyici Kelime / Cümle")
    .setValue(item.trigger)
    .setStyle(TextInputStyle.Short)
    .setMinLength(1)
    .setMaxLength(100)
    .setRequired(true);

  const responseInput = new TextInputBuilder()
    .setCustomId("ar_response")
    .setLabel("Botun Vereceği Yanıt")
    .setValue(item.response)
    .setStyle(TextInputStyle.Paragraph)
    .setMinLength(1)
    .setMaxLength(2000)
    .setRequired(true);

  const matchLabelMap: Record<AutoResponderMatchType, string> = {
    exact: "tam",
    contains: "içerir",
    startsWith: "başlar",
    endsWith: "biter"
  };

  const matchTypeInput = new TextInputBuilder()
    .setCustomId("ar_match_type")
    .setLabel("Eşleşme Türü (tam / içerir / başlar / biter)")
    .setValue(matchLabelMap[item.matchType] ?? "tam")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(20)
    .setRequired(false);

  const optionsParts: string[] = [];
  if (item.deleteTrigger) optionsParts.push("sil=evet");
  if (item.replyMode !== "default") optionsParts.push(`mod=${item.replyMode}`);
  if (item.caseSensitive) optionsParts.push("duyarlı=evet");

  const optionsInput = new TextInputBuilder()
    .setCustomId("ar_options")
    .setLabel("Ek Seçenekler (sil=evet, mod=dm/reply/send)")
    .setValue(optionsParts.join(", "))
    .setStyle(TextInputStyle.Short)
    .setMaxLength(100)
    .setRequired(false);

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(triggerInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(responseInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(matchTypeInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(optionsInput)
  );

  return modal;
}

export async function showAutoResponderPanel(target: ChatInputCommandInteraction | Message) {
  const guild = target.guild;
  if (!guild) return;

  const userId = "user" in target ? target.user.id : target.author.id;
  const member = await guild.members.fetch(userId).catch(() => null);

  if (member && !canManageAutoResponders(member)) {
    const errorMsg = `${emojiMention(emojiler.common.reject)} Bu paneli görüntülemek için **Yönetici** veya **Sunucuyu Yönet** yetkisine sahip olmalısınız.`;
    if ("reply" in target) {
      if ("user" in target) {
        await target.reply({ content: errorMsg, ephemeral: true });
      } else {
        await target.reply({ content: errorMsg });
      }
    }
    return;
  }

  const payload = await buildAutoResponderMasterPanelPayload(guild, { view: "main" });

  if ("reply" in target) {
    await target.reply(payload);
  }
}

export async function handleAutoResponderComponent(interaction: Interaction) {
  if (!interaction.isButton() && !interaction.isStringSelectMenu() && !interaction.isModalSubmit()) {
    return;
  }

  const guild = interaction.guild;
  if (!guild || !interaction.member) return;

  const member = await guild.members.fetch(interaction.user.id).catch(() => null);
  if (!member || !canManageAutoResponders(member)) {
    await interaction.reply({
      content: `${emojiMention(emojiler.common.reject)} Bu işlemi gerçekleştirmek için yetkiniz bulunmuyor.`,
      ephemeral: true
    });
    return;
  }

  const customId = interaction.customId;

  // 1. MODAL AÇMA BUTONLARI
  if (customId === "lexnay-ar:open-add-modal") {
    if (interaction.isButton()) {
      const modal = buildAutoResponderAddModal();
      await interaction.showModal(modal);
    }
    return;
  }

  if (customId.startsWith("lexnay-ar:open-edit-modal:")) {
    if (interaction.isButton()) {
      const id = customId.split(":")[2]!;
      const item = await getAutoResponderById(guild.id, id);
      if (!item) {
        await interaction.reply({ content: "Oto-cevap bulunamadı.", ephemeral: true });
        return;
      }
      const modal = buildAutoResponderEditModal(item);
      await interaction.showModal(modal);
    }
    return;
  }

  // 2. MODAL SUBMIT İŞLEMLERİ
  if (interaction.isModalSubmit()) {
    if (customId === "lexnay-ar:submit-add-modal") {
      const trigger = interaction.fields.getTextInputValue("ar_trigger").trim();
      const response = interaction.fields.getTextInputValue("ar_response").trim();

      if (!trigger || !response) {
        await interaction.reply({
          content: `${emojiMention(emojiler.common.reject)} Tetikleyici veya yanıt boş bırakılamaz.`,
          ephemeral: true
        });
        return;
      }
      const rawMatch = interaction.fields.getTextInputValue("ar_match_type")?.trim().toLowerCase();
      const rawOptions = interaction.fields.getTextInputValue("ar_options")?.toLowerCase() ?? "";

      let matchType: AutoResponderMatchType = "exact";
      if (rawMatch === "içerir" || rawMatch === "icerir" || rawMatch === "contains") matchType = "contains";
      else if (rawMatch === "başlar" || rawMatch === "baslar" || rawMatch === "startswith") matchType = "startsWith";
      else if (rawMatch === "biter" || rawMatch === "endswith") matchType = "endsWith";

      const deleteTrigger = rawOptions.includes("sil=evet") || rawOptions.includes("sil=true");
      const caseSensitive = rawOptions.includes("duyarlı=evet") || rawOptions.includes("duyarlı=true");
      let replyMode: "default" | "reply" | "send" | "dm" = "default";
      if (rawOptions.includes("dm=evet") || rawOptions.includes("mod=dm")) replyMode = "dm";
      else if (rawOptions.includes("mod=send") || rawOptions.includes("mod=mesaj")) replyMode = "send";
      else if (rawOptions.includes("mod=reply")) replyMode = "reply";

      await createAutoResponder(guild.id, {
        trigger,
        response,
        matchType,
        caseSensitive,
        deleteTrigger,
        replyMode,
        createdByUserId: interaction.user.id
      });

      const updatedPayload = await buildAutoResponderMasterPanelPayload(guild, { view: "list", page: 1 });
      await interaction.reply({
        content: `${emojiMention(emojiler.common.approve)} \`${trigger}\` tetikleyicisi başarıyla eklendi!`,
        ephemeral: true
      });
      if (interaction.message) {
        await interaction.message.edit(updatedPayload).catch(() => null);
      }
      return;
    }

    if (customId.startsWith("lexnay-ar:submit-edit-modal:")) {
      const id = customId.split(":")[2]!;
      const trigger = interaction.fields.getTextInputValue("ar_trigger").trim();
      const response = interaction.fields.getTextInputValue("ar_response").trim();

      if (!trigger || !response) {
        await interaction.reply({
          content: `${emojiMention(emojiler.common.reject)} Tetikleyici veya yanıt boş bırakılamaz.`,
          ephemeral: true
        });
        return;
      }
      const rawMatch = interaction.fields.getTextInputValue("ar_match_type")?.trim().toLowerCase();
      const rawOptions = interaction.fields.getTextInputValue("ar_options")?.toLowerCase() ?? "";

      let matchType: AutoResponderMatchType = "exact";
      if (rawMatch === "içerir" || rawMatch === "icerir" || rawMatch === "contains") matchType = "contains";
      else if (rawMatch === "başlar" || rawMatch === "baslar" || rawMatch === "startswith") matchType = "startsWith";
      else if (rawMatch === "biter" || rawMatch === "endswith") matchType = "endsWith";

      const deleteTrigger = rawOptions.includes("sil=evet") || rawOptions.includes("sil=true");
      const caseSensitive = rawOptions.includes("duyarlı=evet") || rawOptions.includes("duyarlı=true");
      let replyMode: "default" | "reply" | "send" | "dm" = "default";
      if (rawOptions.includes("dm=evet") || rawOptions.includes("mod=dm")) replyMode = "dm";
      else if (rawOptions.includes("mod=send") || rawOptions.includes("mod=mesaj")) replyMode = "send";
      else if (rawOptions.includes("mod=reply")) replyMode = "reply";

      await updateAutoResponder(guild.id, id, {
        trigger,
        response,
        matchType,
        caseSensitive,
        deleteTrigger,
        replyMode
      });

      const updatedPayload = await buildAutoResponderMasterPanelPayload(guild, {
        view: "list",
        selectedId: id
      });
      await interaction.reply({
        content: `${emojiMention(emojiler.common.approve)} \`${trigger}\` oto-cevabı başarıyla güncellendi!`,
        ephemeral: true
      });
      if (interaction.message) {
        await interaction.message.edit(updatedPayload).catch(() => null);
      }
      return;
    }
  }

  // 3. SEÇİM MENÜSÜ: BİR OTO-CEVAP SEÇİLDİ
  if (interaction.isStringSelectMenu() && customId === "lexnay-ar:select-item") {
    const selectedId = interaction.values[0];
    const payload = await buildAutoResponderMasterPanelPayload(guild, {
      view: "list",
      selectedId
    });
    await interaction.update(payload);
    return;
  }

  // 4. BUTON AKSİYONLARI
  if (interaction.isButton()) {
    // Navigasyon
    if (customId === "lexnay-ar:nav:main" || customId === "lexnay-ar:refresh:main") {
      const payload = await buildAutoResponderMasterPanelPayload(guild, { view: "main" });
      await interaction.update(payload);
      return;
    }

    if (customId.startsWith("lexnay-ar:nav:list:")) {
      const pageNum = parseInt(customId.split(":")[3] ?? "1", 10) || 1;
      const payload = await buildAutoResponderMasterPanelPayload(guild, { view: "list", page: pageNum });
      await interaction.update(payload);
      return;
    }

    if (customId === "lexnay-ar:nav:settings") {
      const payload = await buildAutoResponderMasterPanelPayload(guild, { view: "settings" });
      await interaction.update(payload);
      return;
    }

    // Sistem Aç/Kapat
    if (customId === "lexnay-ar:toggle-system") {
      await toggleAutoResponderSystem(guild.id);
      const payload = await buildAutoResponderMasterPanelPayload(guild, { view: "main" });
      await interaction.update(payload);
      return;
    }

    // Tekil Oto-Cevap Aktif/Pasif
    if (customId.startsWith("lexnay-ar:toggle-item:")) {
      const id = customId.split(":")[2]!;
      await toggleAutoResponder(guild.id, id);
      const payload = await buildAutoResponderMasterPanelPayload(guild, {
        view: "list",
        selectedId: id
      });
      await interaction.update(payload);
      return;
    }

    // Tekil Oto-Cevap Sil
    if (customId.startsWith("lexnay-ar:delete-item:")) {
      const id = customId.split(":")[2]!;
      await deleteAutoResponder(guild.id, id);
      const payload = await buildAutoResponderMasterPanelPayload(guild, {
        view: "list",
        page: 1
      });
      await interaction.update(payload);
      return;
    }

    // Hızlı Ayarlar: Cooldown Döndür (3sn -> 5sn -> 10sn -> 1sn -> 3sn)
    if (customId === "lexnay-ar:cycle-cooldown") {
      const current = await getAutoResponderSettings(guild.id);
      const steps = [1, 3, 5, 10, 15];
      const nextIndex = (steps.indexOf(current.cooldownSeconds) + 1) % steps.length;
      const nextVal = steps[nextIndex] ?? 3;

      await saveAutoResponderSettings(guild.id, { cooldownSeconds: nextVal });
      const payload = await buildAutoResponderMasterPanelPayload(guild, { view: "settings" });
      await interaction.update(payload);
      return;
    }

    // Hızlı Ayarlar: Yanıt Modu Döndür (reply -> send -> dm -> reply)
    if (customId === "lexnay-ar:cycle-reply-mode") {
      const current = await getAutoResponderSettings(guild.id);
      const modes: ("reply" | "send" | "dm")[] = ["reply", "send", "dm"];
      const nextIndex = (modes.indexOf(current.defaultReplyMode) + 1) % modes.length;
      const nextMode = modes[nextIndex] ?? "reply";

      await saveAutoResponderSettings(guild.id, { defaultReplyMode: nextMode });
      const payload = await buildAutoResponderMasterPanelPayload(guild, { view: "settings" });
      await interaction.update(payload);
      return;
    }

    // Hızlı Ayarlar: Mesaj Silmeyi Aç/Kapat
    if (customId === "lexnay-ar:toggle-delete-trigger") {
      const current = await getAutoResponderSettings(guild.id);
      await saveAutoResponderSettings(guild.id, { defaultDeleteTrigger: !current.defaultDeleteTrigger });
      const payload = await buildAutoResponderMasterPanelPayload(guild, { view: "settings" });
      await interaction.update(payload);
      return;
    }
  }
}
