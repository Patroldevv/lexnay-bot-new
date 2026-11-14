import { clip } from "./text.js";
import { randomBytes } from "node:crypto";
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags,
  PermissionFlagsBits, StringSelectMenuBuilder,
  type ButtonInteraction, type ChatInputCommandInteraction, type Guild, type GuildBasedChannel,
  type GuildMember, type Message, type NonThreadGuildBasedChannel, type StringSelectMenuInteraction, type User
} from "discord.js";
import { emojiler, emojiMention, emojiObject } from "../emojiler.js";
import { isOwner } from "./ownerOnly.js";
import { buildGuildLogEmbed, lastLogFailure, safeLogText } from "./guildLogDelivery.js";
import { scanGuildLogHistory, type HistoryScan } from "./guildLogArchive.js";
import { reconcileDeleteAudit } from "./guildDeleteAudit.js";
import { autoLogCategoryName, autoLogChannelNames, setupGuildLogs, type LogSetupResult } from "./guildLogSetup.js";
import {
  canSendLog, getGuildLogSettings, isLogType, logTypes,
  saveGuildLogSettings, type LogType
} from "./guildLogSettings.js";

type Interaction = ButtonInteraction | StringSelectMenuInteraction;
type Scope = LogType | "general";
type Session = {
  id: string; ownerId: string; guildId: string; messageId: string;
  scope: Scope; page: number; picker: boolean; setup: boolean; revision: number; busy: boolean;
  expires: number; choices: string[];
};
const sessions = new Map<string, Session>();
const guildLocks = new Set<string>();
const prefix = "lexnay-guildlog";
const sessionTtl = 15 * 60_000;
const channelPageSize = 100;

export function isGuildLogComponent(customId: string): boolean {
  return customId.startsWith(`${prefix}:`);
}

async function requireManager(guild: Guild, userId: string): Promise<GuildMember> {
  const member = await guild.members.fetch({ user: userId, force: true });
  if (!isOwner(userId) && guild.ownerId !== userId && !member.permissions.has(PermissionFlagsBits.ManageGuild)) {
    throw new Error("Log ayarları için Sunucuyu Yönet yetkisi gerekiyor.");
  }
  return member;
}

function panelEmbed(guild: Guild, user: User, title: string): EmbedBuilder {
  const embed = new EmbedBuilder().setColor(0x5865f2)
    .setTitle(`${emojiMention(emojiler.common.list)} ${title}`)
    .setFooter({ text: `${clip(guild.name, 100)} • ${user.username}`, iconURL: user.displayAvatarURL({ size: 128 }) })
    .setTimestamp();
  const icon = guild.iconURL({ size: 128 });
  if (icon) embed.setThumbnail(icon);
  return embed;
}

export async function showGuildLogPanel(source: ChatInputCommandInteraction | Message | StringSelectMenuInteraction): Promise<void> {
  const user = "author" in source ? source.author : source.user;
  if (!source.guild) {
    const payload = { embeds: [new EmbedBuilder().setColor(0xe74c3c).setDescription("Log ayarları yalnızca sunucuda kullanılabilir.")] };
    if ("author" in source) await source.reply(payload);
    else await source.reply({ ...payload, flags: MessageFlags.Ephemeral });
    return;
  }
  const guild = source.guild;
  const loading = { embeds: [panelEmbed(guild, user, "Log Ayarları").setDescription("Ayarlar yükleniyor...")], components: [] };
  const message = "author" in source ? await source.reply(loading) : null;
  if (!("author" in source)) {
    if (source.isStringSelectMenu()) {
      if (source.replied || source.deferred) await source.editReply(loading);
      else await source.update(loading);
    }
    else await source.deferReply();
  }
  const edit = async (payload: Awaited<ReturnType<typeof render>>) => {
    if (message) return message.edit(payload);
    if (!("author" in source)) return source.editReply(payload);
  };
  try {
    const actor = await requireManager(guild, user.id);
    for (const [key, session] of sessions) if (session.expires < Date.now()) sessions.delete(key);
    if (sessions.size >= 1000) sessions.delete(sessions.keys().next().value!);
    const session: Session = {
      id: randomBytes(8).toString("hex"), ownerId: user.id, guildId: guild.id,
      messageId: message?.id ?? (!("author" in source) && source.isStringSelectMenu() ? source.message.id : ""),
      scope: "general", page: 0, picker: false, setup: false, revision: 0, busy: false, expires: Date.now() + sessionTtl, choices: []
    };
    sessions.set(session.id, session);
    const sent = await edit(await render(guild, user, actor, session));
    if (sent) session.messageId = sent.id;
  } catch (error) {
    await edit({ embeds: [panelEmbed(guild, user, "Log Ayarları").setColor(0xe74c3c).setDescription(safeLogText(error instanceof Error ? error.message : "Panel açılamadı."))], components: [], allowedMentions: { parse: [], repliedUser: false } });
  }
}

function button(session: Session, action: string, label: string, style = ButtonStyle.Secondary, disabled = false): ButtonBuilder {
  return new ButtonBuilder().setCustomId(`${prefix}:${session.id}:${session.revision}:${action}`).setLabel(label).setStyle(style).setDisabled(disabled);
}

export function buildChannelSelectRows(channels: readonly GuildBasedChannel[], session: Pick<Session, "id" | "revision" | "page">): ActionRowBuilder<StringSelectMenuBuilder>[] {
  const visible = channels.slice(session.page * channelPageSize, (session.page + 1) * channelPageSize);
  const menus: ActionRowBuilder<StringSelectMenuBuilder>[] = [];
  for (let offset = 0; offset < visible.length; offset += 25) {
    const group = visible.slice(offset, offset + 25);
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`${prefix}:${session.id}:${session.revision}:channel:${offset / 25}`)
      .setPlaceholder(`Log kanalını seç (${session.page * channelPageSize + offset + 1}-${session.page * channelPageSize + offset + group.length})`)
      .addOptions(group.map((channel) => ({
        label: clip(`#${channel.name}`, 100), value: channel.id,
        description: clip(`${channel.parent?.name ?? "Kategorisiz"} • ${channel.id}`, 100),
        emoji: emojiObject(emojiler.common.channel)
      })));
    menus.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu));
  }
  return menus;
}

async function render(guild: Guild, user: User, actor: GuildMember, session: Session) {
  const settings = await getGuildLogSettings(guild.id, true);
  const bot = await guild.members.fetchMe();
  const title = session.scope === "general" ? "Sunucu Logları" : logTypes[session.scope];
  const embed = panelEmbed(guild, user, session.picker ? `${title} • Kanal Seçimi` : title);
  const components: Array<ActionRowBuilder<StringSelectMenuBuilder> | ActionRowBuilder<ButtonBuilder>> = [];
  if (session.setup) {
    const names = Object.values(autoLogChannelNames);
    embed.setTitle(`${emojiMention(emojiler.common.channel)} Otomatik Log Kurulumu`)
      .setDescription(`**${autoLogCategoryName}** kategorisi sunucunun en altına yerleştirilir.\nHer log türü için ayrı kanal hazırlanır.`)
      .addFields(
        { name: `${names.length} Log Kanalı`, value: names.map((name) => `• \`#${name}\``).join("\n") },
        { name: "Erişim", value: "Yeni kategori normal üyelere kapalıdır; kuran kişi, bot ve yöneticiler görebilir. Mevcut kanalların özel izinleri korunur." },
        { name: "Mevcut Ayarlar", value: "Log türlerinin hedefleri bu kanallara bağlanır ve genel sistem açılır. Kapattığın log türleri kapalı kalır. Eski kanallar ve kayıtlar silinmez." },
        { name: "Tekrar Kurulum", value: "Daha önce kurulan kanallar kullanılır, yalnızca eksikler açılır. Taşınan otomatik log kanalları kategoriye geri alınır." }
      );
    components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
      button(session, "install", "Kurulumu Başlat", ButtonStyle.Success).setEmoji(emojiObject(emojiler.common.approve)),
      button(session, "back", "Geri")
    ));
  } else if (session.picker) {
    const fetched = await guild.channels.fetch();
    const channels = [...fetched.values()].filter((channel): channel is NonThreadGuildBasedChannel => Boolean(channel && canSendLog(channel, bot) && channel.permissionsFor(actor)?.has(PermissionFlagsBits.ViewChannel)))
      .sort((a, b) => (a.parent?.position ?? -1) - (b.parent?.position ?? -1) || a.rawPosition - b.rawPosition || a.id.localeCompare(b.id));
    const pages = Math.max(1, Math.ceil(channels.length / channelPageSize));
    session.page = Math.max(0, Math.min(session.page, pages - 1));
    session.choices = channels.slice(session.page * channelPageSize, (session.page + 1) * channelPageSize).map((channel) => channel.id);
    embed.setDescription(channels.length
      ? `**${channels.length} uygun kanal** • Sayfa **${session.page + 1}/${pages}**`
      : "Uygun kanal bulunamadı. Botun Kanalı Gör, Mesaj Gönder ve Bağlantı Yerleştir izinlerini kontrol edin.");
    components.push(...buildChannelSelectRows(channels, session));
    components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
      button(session, "prev", "Önceki", ButtonStyle.Secondary, session.page === 0),
      button(session, "page", `${session.page + 1}/${pages}`, ButtonStyle.Secondary, true),
      button(session, "next", "Sonraki", ButtonStyle.Secondary, session.page === pages - 1),
      button(session, "refresh", "Yenile").setEmoji(emojiObject(emojiler.common.refresh)),
      button(session, "back", "Geri")
    ));
  } else {
    const enabled = session.scope === "general" ? settings.enabled : !settings.disabledEvents.includes(session.scope);
    const channelId = session.scope === "general" ? settings.channelId : settings.channels[session.scope] ?? settings.channelId;
    embed.setColor(enabled ? 0x2ecc71 : 0x5865f2).setDescription([
      `${emojiMention(enabled ? emojiler.common.active : emojiler.common.reject)} **${enabled ? "Aktif" : "Kapalı"}**`,
      `${emojiMention(emojiler.common.channel)} ${channelId ? `<#${channelId}>` : session.scope === "general" && Object.keys(settings.channels).length ? `${Object.keys(settings.channels).length} türe özel kanal` : "Kanal ayarlanmamış"}`,
      ...(session.scope !== "general" && !settings.channels[session.scope] ? ["Genel log kanalı kullanılır."] : []),
      ...(!settings.enabled && session.scope !== "general" ? ["Genel log sistemi kapalı; kayıtlar gönderilmiyor."] : [])
    ].join("\n"));
    if (session.scope === "general") {
      const lines = Object.entries(logTypes).map(([key, label]) => `${emojiMention(settings.disabledEvents.includes(key) ? emojiler.common.reject : emojiler.common.active)} ${label}${settings.channels[key] ? ` → <#${settings.channels[key]}>` : ""}`);
      embed.addFields({ name: "Mesaj ve Üyeler", value: lines.slice(0, 6).join("\n") }, { name: "Sunucu ve Sistemler", value: lines.slice(6).join("\n") });
      embed.addFields({ name: "Mesaj Arşivi", value: "30 gün saklanır. Geçmiş taraması, erişilebilen her kanalın son 100 mesajını alır." });
    }
    if (!bot.permissions.has(PermissionFlagsBits.ViewAuditLog)) embed.addFields({ name: "Eksik İzin", value: "Denetim Kaydını Gör izni yok. Manuel atma ve yetkili bilgili denetim kayıtları alınamaz." });
    const failure = lastLogFailure(guild.id);
    if (failure) embed.addFields({ name: "Son Gönderim Hatası", value: safeLogText(failure, 500) });
    const menu = new StringSelectMenuBuilder().setCustomId(`${prefix}:${session.id}:${session.revision}:scope`).setPlaceholder("Log türünü seç")
      .addOptions([{ label: "Genel Ayarlar", value: "general", default: session.scope === "general" }, ...Object.entries(logTypes).map(([value, label]) => ({ label, value, default: value === session.scope }))]);
    components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu));
    const settingsRow = new ActionRowBuilder<ButtonBuilder>();
    if (session.scope === "general") settingsRow.addComponents(
      button(session, "setup", "Otomatik Kur", ButtonStyle.Primary).setEmoji(emojiObject(emojiler.protection.system))
    );
    settingsRow.addComponents(
      button(session, "pick", "Kanal Seç", session.scope === "general" ? ButtonStyle.Secondary : ButtonStyle.Primary).setEmoji(emojiObject(emojiler.common.channel)),
      button(session, "toggle", enabled ? "Aktif" : "Aktif Et", enabled ? ButtonStyle.Success : ButtonStyle.Secondary)
        .setEmoji(emojiObject(enabled ? emojiler.common.active : emojiler.common.reject))
    );
    components.push(settingsRow);
    components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
      button(session, "test", "Test Gönder", ButtonStyle.Secondary, !channelId).setEmoji(emojiObject(emojiler.common.message)),
      button(session, "scan", "Geçmişi Tara", ButtonStyle.Secondary, !settings.enabled).setEmoji(emojiObject(emojiler.common.time)),
      button(session, "refresh", "Yenile").setEmoji(emojiObject(emojiler.common.refresh))
    ));
    components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`lexnay-protection:back:${user.id}`).setLabel("Koruma Paneli").setStyle(ButtonStyle.Secondary)
        .setEmoji(emojiObject(emojiler.protection.shield)),
      button(session, "reset", session.scope === "general" ? "Kanalı Kaldır" : "Genel Kanalı Kullan", ButtonStyle.Danger, session.scope === "general" ? !settings.channelId : !settings.channels[session.scope])
        .setEmoji(emojiObject(emojiler.common.reject))
    ));
  }
  return { embeds: [embed], components, allowedMentions: { parse: [] as never[], repliedUser: false } };
}

export async function handleGuildLogComponent(interaction: Interaction): Promise<void> {
  const [, id, revision, action] = interaction.customId.split(":");
  const session = id ? sessions.get(id) : undefined;
  const deny = async (text: string) => {
    await interaction.reply({ embeds: [new EmbedBuilder().setColor(0xe74c3c).setDescription(text).setFooter({ text: interaction.user.username, iconURL: interaction.user.displayAvatarURL({ size: 128 }) })], flags: MessageFlags.Ephemeral });
  };
  if (!session || session.expires < Date.now()) { await deny("Panelin süresi doldu. `l!log-ayar` veya koruma menüsünden tekrar açın."); return; }
  if (session.ownerId !== interaction.user.id || session.guildId !== interaction.guildId || session.messageId !== interaction.message.id) { await deny("Bu log paneli sana ait değil."); return; }
  if (session.busy || guildLocks.has(session.guildId) || Number(revision) !== session.revision) { await deny("Panel güncelleniyor veya bu menü eski. Güncel paneli kullanın."); return; }
  const guild = interaction.guild;
  if (!guild) { await deny("Bu panel yalnızca sunucuda kullanılabilir."); return; }
  session.busy = true;
  guildLocks.add(guild.id);
  session.revision++;
  try {
    await interaction.update({ embeds: [panelEmbed(guild, interaction.user, "Log Ayarları").setDescription("Güncelleniyor...")], components: [] });
    const actor = await requireManager(guild, interaction.user.id);
    const settings = structuredClone(await getGuildLogSettings(guild.id, true));
    let scanRequested = false;
    let scanResult: HistoryScan | null = null;
    let setupResult: LogSetupResult | null = null;
    if (session.setup && !["install", "back", "refresh"].includes(action ?? "")) throw new Error("Güncel kurulum panelini kullanın.");
    if (action === "setup" && session.scope === "general" && !session.picker) {
      session.setup = true;
    } else if (action === "install" && session.setup && !interaction.isStringSelectMenu()) {
      try {
        setupResult = await setupGuildLogs(guild, interaction.user.id, async (progress) => {
          await interaction.editReply({
            embeds: [panelEmbed(guild, interaction.user, "Log Kanalları Kuruluyor")
              .setDescription(`**${progress.completed}/${progress.total} kanal hazır**\n${progress.label}\n\nKurulum sürüyor; işlemler tamamlanınca panel açılacak.`)],
            components: [], allowedMentions: { parse: [] }
          });
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : "Discord işlemi tamamlanamadı.";
        throw new Error(`${detail}\n\nKurulum tamamlanmadı. Oluşan kanallar kaydedildi; tekrar denendiğinde eksikler tamamlanır. Log hedefleri topluca değiştirilmedi.`, { cause: error });
      }
      session.setup = false;
      scanRequested = !settings.enabled;
    } else if (action === "scope" && interaction.isStringSelectMenu()) {
      const value = interaction.values[0] ?? "";
      if (value !== "general" && !isLogType(value)) throw new Error("Geçersiz log türü.");
      session.scope = value;
    } else if (action === "pick") { session.picker = true; session.page = 0; }
    else if (action === "back") { session.picker = false; session.setup = false; }
    else if (action === "prev" && session.picker) session.page--;
    else if (action === "next" && session.picker) session.page++;
    else if (action === "channel" && interaction.isStringSelectMenu() && session.picker) {
      const channelId = interaction.values[0] ?? "";
      if (!session.choices.includes(channelId)) throw new Error("Seçilen kanal bu sayfada bulunmuyor.");
      const channel = await guild.channels.fetch(channelId, { force: true });
      const bot = await guild.members.fetchMe();
      if (!channel || channel.guild.id !== guild.id || !canSendLog(channel, bot) || !channel.permissionsFor(actor)?.has(PermissionFlagsBits.ViewChannel)) throw new Error("Kanal silinmiş veya erişim izinleri değişmiş. Kanal listesini yenileyin.");
      if (session.scope === "general") { scanRequested = !settings.channelId || !settings.enabled; settings.channelId = channel.id; settings.enabled = true; }
      else settings.channels = { ...settings.channels, [session.scope]: channel.id };
      await saveGuildLogSettings(settings);
      session.picker = false;
    } else if (action === "toggle" && !session.picker) {
      if (session.scope === "general") {
        if (!settings.enabled && !settings.channelId && !Object.keys(settings.channels).length) throw new Error("Önce bir log kanalı seçin.");
        settings.enabled = !settings.enabled;
        scanRequested = settings.enabled;
      } else settings.disabledEvents = settings.disabledEvents.includes(session.scope) ? settings.disabledEvents.filter((key) => key !== session.scope) : [...settings.disabledEvents, session.scope];
      await saveGuildLogSettings(settings);
    } else if (action === "reset" && !session.picker) {
      if (session.scope === "general") settings.channelId = null;
      else { settings.channels = { ...settings.channels }; delete settings.channels[session.scope]; }
      if (!settings.channelId && !Object.keys(settings.channels).length) settings.enabled = false;
      await saveGuildLogSettings(settings);
    } else if (action === "scan" && !session.picker) {
      if (!settings.enabled) throw new Error("Geçmiş taraması için log sistemi açık olmalı.");
      scanRequested = true;
    } else if (action === "test" && !session.picker) {
      const type = session.scope === "general" ? "protection" : session.scope;
      const channelId = session.scope === "general" ? settings.channelId : settings.channels[type] ?? settings.channelId;
      const channel = channelId ? await guild.channels.fetch(channelId, { force: true }) : null;
      const bot = await guild.members.fetchMe();
      if (!channel || !canSendLog(channel, bot) || !channel.isTextBased() || !channel.isSendable() || !channel.permissionsFor(actor)?.has(PermissionFlagsBits.ViewChannel)) throw new Error("Test gönderilemedi. Kanal ve bot izinlerini kontrol edin.");
      await channel.send({ embeds: [buildGuildLogEmbed(guild, type, { title: "Log Kanalı Testi", description: `Kanal erişimi doğrulandı.\nYetkili: <@${interaction.user.id}>`, user: interaction.user, color: 0x2ecc71 })], allowedMentions: { parse: [] } });
    } else if (action !== "refresh") throw new Error("Geçersiz panel işlemi.");
    if (scanRequested) {
      await reconcileDeleteAudit(guild, true);
      const progress = async (result: HistoryScan) => {
        await interaction.editReply({ embeds: [panelEmbed(guild, interaction.user, "Mesaj Geçmişi Taranıyor").setDescription(`**${result.channels} kanal** • **${result.messages} mesaj**\nKanal başına son 100 mesaj arşivleniyor.`)], components: [] });
      };
      await progress({ channels: 0, messages: 0, skipped: 0, failed: 0, busy: false });
      scanResult = await scanGuildLogHistory(guild, progress);
    }
    session.expires = Date.now() + sessionTtl;
    const payload = await render(guild, interaction.user, actor, session);
    if (setupResult) payload.embeds[0]!.addFields({ name: "Kurulum Tamamlandı", value: `<#${setupResult.categoryId}>\n${setupResult.created} yeni kanal • ${setupResult.reused} mevcut kanal kullanıldı` });
    if (scanResult) payload.embeds[0]!.addFields({ name: "Geçmiş Taraması", value: scanResult.busy ? "Bu sunucuda başka bir geçmiş taraması sürüyor. Tamamlandıktan sonra tekrar deneyin." : `${scanResult.channels} kanal • ${scanResult.messages} mesaj işlendi\n${scanResult.skipped} uygun olmayan kanal • ${scanResult.failed} okuma hatası` });
    await interaction.editReply(payload);
  } catch (error) {
    const embed = panelEmbed(guild, interaction.user, "Log Ayarları").setColor(0xe74c3c).setDescription(safeLogText(error instanceof Error ? error.message : "İşlem tamamlanamadı."));
    const payload = { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button(session, "refresh", "Yenile"), button(session, "back", "Geri"))] };
    if (interaction.replied || interaction.deferred) await interaction.editReply(payload).catch(() => null);
    else await deny("Panel güncellenemedi. Tekrar açın.").catch(() => null);
  } finally {
    session.busy = false;
    guildLocks.delete(guild.id);
  }
}
