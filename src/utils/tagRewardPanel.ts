import { clip } from "./text.js";
import { randomBytes } from "node:crypto";
import { MessageFlags, PermissionFlagsBits as P, type Guild, type Interaction, type Message } from "discord.js";
import type { ChatInputCommandInteraction } from "discord.js";
import { emojiler, emojiMention, emojiObject } from "../emojiler.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { componentsV2Flags, container, textDisplay } from "./componentsV2.js";
import { getTagRewardSettings, reconcileTrackedGuildTagRoles, saveTagRewardSettings } from "./tagRewardService.js";

type Source = Message | ChatInputCommandInteraction;
type PanelSession = { ownerId: string; guildId: string; messageId: string; revision: number; settingsRevision: number; expiresAt: number; busy: boolean; snapshot: string; view?: "roles" | "channels"; page?: number; choices?: { id: string; name: string }[]; shown?: string[][] };
const sessions = new Map<string, PanelSession>();
const icons = { system: emojiler.common.active, role: emojiler.common.user, message: emojiler.common.message, edit: emojiler.common.edit, clear: emojiler.common.reject, roles: emojiler.common.user, channels: emojiler.common.channel, prev: emojiler.common.list, next: emojiler.common.list, refresh: emojiler.common.refresh, home: emojiler.bot.icon, "clear-role": emojiler.common.reject };
const icon = (key: keyof typeof icons) => emojiMention(icons[key]);
const button = (token: string, s: PanelSession, key: keyof typeof icons, label: string, style = 2) => ({ type: 2, style, label, custom_id: `lexnay-tag:${token}:${s.revision}:${key}`, emoji: emojiObject(icons[key]) });
const row = (...components: Record<string, unknown>[]) => ({ type: 1, components });
const panel = (title: string, text: string, controls: Record<string, unknown>[]) => ({ flags: componentsV2Flags, components: [container(textDisplay(`## ${icon("system")} ${title}`), textDisplay(text), ...controls)], allowedMentions: { parse: [] } });
export const isTagRewardComponent = (id: string) => id.startsWith("lexnay-tag:");

async function canManage(guild: Guild, userId: string): Promise<boolean> {
  if (userId === guild.ownerId) return true;
  const member = await guild.members.fetch(userId).catch(() => null);
  return Boolean(member?.permissions.has(P.ManageGuild));
}

function rendered(token: string, s: PanelSession, settings: Awaited<ReturnType<typeof getTagRewardSettings>>) {
  s.settingsRevision = settings.revision;
  s.snapshot = JSON.stringify(settings);
  return panel("Sunucu Tagı Ödülü", [
    `Sistem: **${settings.enabled ? "Açık" : "Kapalı"}**`,
    `Rol ödülü: **${settings.roleEnabled ? "Açık" : "Kapalı"}** ${settings.roleId ? `<@&${settings.roleId}>` : "(rol seçilmedi)"}`,
    `Mesaj: **${settings.messageEnabled ? "Açık" : "Kapalı"}** ${settings.channelId ? `<#${settings.channelId}>` : "(kanal seçilmedi)"}`,
    `Mesaj şablonu: ${settings.messageTemplate}`,
    "Tag eşleşmesi, profilindeki Sunucu Tagı'nın bu sunucuyla aynı olmasına göre yapılır. Tag kaldırılınca botun verdiği rol alınır."
  ].join("\n"), [
    row(button(token, s, "system", settings.enabled ? "Sistemi Kapat" : "Sistemi Aç", 1), button(token, s, "role", settings.roleEnabled ? "Rolü Kapat" : "Rolü Aç"), button(token, s, "message", settings.messageEnabled ? "Mesajı Kapat" : "Mesajı Aç")),
    row(button(token, s, "roles", "Ödül Rolünü Seç"), button(token, s, "channels", "Duyuru Kanalını Seç")),
    row(button(token, s, "edit", "Mesaj Şablonunu Düzenle"))
  ]);
}

const dangerousPermissions = P.Administrator | P.ManageGuild | P.ManageRoles | P.BanMembers | P.KickMembers | P.ManageChannels | P.ManageWebhooks | P.ModerateMembers;
async function renderView(guild: Guild, token: string, s: PanelSession, settings: Awaited<ReturnType<typeof getTagRewardSettings>>) {
  const home = rendered(token, s, settings);
  if (!s.view) return home;
  if (!s.choices) {
    const me = await guild.members.fetchMe();
    if (s.view === "roles") {
      const roles = await guild.roles.fetch();
      s.choices = [...roles.values()].filter(r => r.id !== guild.id && !r.managed && r.position < me.roles.highest.position && !r.permissions.any(dangerousPermissions))
        .sort((a, b) => b.position - a.position || a.id.localeCompare(b.id)).map(r => ({ id: r.id, name: r.name }));
    } else {
      const channels = await guild.channels.fetch();
      s.choices = [...channels.values()].filter(c => c && (c.type === 0 || c.type === 5) && c.permissionsFor(me)?.has(P.ViewChannel | P.SendMessages))
        .sort((a, b) => a!.position - b!.position || a!.id.localeCompare(b!.id)).map(c => ({ id: c!.id, name: c!.name }));
    }
  }
  const pages = Math.max(1, Math.ceil(s.choices.length / 60));
  s.page = Math.max(0, Math.min(s.page ?? 0, pages - 1));
  const choices = s.choices.slice(s.page * 60, s.page * 60 + 60);
  const selected = s.view === "roles" ? settings.roleId : settings.channelId;
  const controls: Record<string, unknown>[] = [];
  s.shown = [];
  for (let group = 0; group < 4; group++) {
    const options = choices.slice(group * 15, group * 15 + 15);
    if (!options.length) break;
    s.shown.push(options.map(o => o.id));
    controls.push(row({ type: 3, custom_id: `lexnay-tag:${token}:${s.revision}:choose-${group}`, placeholder: `${s.page * 60 + group * 15 + 1}–${s.page * 60 + group * 15 + options.length}: ${s.view === "roles" ? "Ödül rolünü" : "Duyuru kanalını"} seçin`, min_values: 1, max_values: 1,
      options: options.map(o => ({ label: clip(o.name, 100), value: o.id, default: o.id === selected })) }));
  }
  controls.push(row({ ...button(token, s, "prev", "Önceki"), disabled: s.page === 0 }, button(token, s, "refresh", "Listeyi Yenile"), { ...button(token, s, "next", "Sonraki"), disabled: s.page === pages - 1 }));
  controls.push(row(button(token, s, s.view === "roles" ? "clear-role" : "clear", s.view === "roles" ? "Rolü Temizle" : "Kanalı Temizle", 4), button(token, s, "home", "Ana Panele Dön")));
  return panel(s.view === "roles" ? "Tag Ödül Rolü" : "Tag Duyuru Kanalı", `Sayfa **${s.page + 1}/${pages}** | Toplam **${s.choices.length}** seçenek.\nMevcut seçim: ${selected ? (s.view === "roles" ? `<@&${selected}>` : `<#${selected}>`) : "Seçilmedi"}.\nHer sayfada dört menü, her menüde en fazla 15 seçenek bulunur. Seçtiğinizde kaydedilir.${choices.length ? "" : "\nKullanılabilir seçenek bulunamadı."}`, controls);
}

export async function showTagRewardPanel(source: Source): Promise<void> {
  const guild = source.guild;
  if (!guild) {
    const payload = panel("Sunucu Tagı Ödülü", "Bu panel yalnızca sunucuda kullanılabilir.", []);
    if ("user" in source) await source.reply(payload as never); else await source.reply(payload as never);
    return;
  }
  if ("user" in source && !source.deferred && !source.replied) await source.deferReply();
  const userId = "user" in source ? source.user.id : source.author.id;
  if (!await canManage(guild, userId)) {
    const payload = panel("Yetki Gerekli", "Sunucuyu Yönet yetkisi gerekir.", []);
    if ("user" in source) await source.editReply(payload as never); else await source.reply(payload as never);
    return;
  }
  const token = randomBytes(8).toString("hex");
  const settings = await getTagRewardSettings(guild.id);
  for (const [key, old] of sessions) if (old.expiresAt < Date.now()) sessions.delete(key);
  if (sessions.size >= 1000) sessions.delete(sessions.keys().next().value!);
  const s: PanelSession = { ownerId: userId, guildId: guild.id, messageId: "", revision: 0, settingsRevision: settings.revision, expiresAt: Date.now() + 600_000, busy: false, snapshot: JSON.stringify(settings) };
  const payload = rendered(token, s, settings);
  let sent: Message;
  if ("user" in source) sent = await source.editReply(payload as never) as Message;
  else sent = await source.reply(payload as never) as Message;
  s.messageId = "user" in source ? (await source.fetchReply()).id : sent.id;
  sessions.set(token, s);
}

const modalInput = { type: 1, components: [{ type: 4, custom_id: "template", label: "Mesaj metni ({user}, {tag}, {guild})", style: 2, required: true, max_length: 1000 }] };

export async function handleTagRewardComponent(interaction: Interaction, _client: LexnayClient): Promise<void> {
  if (!interaction.isMessageComponent() && !interaction.isModalSubmit()) return;
  const [, token, rawRevision, action] = interaction.customId.split(":");
  const s = sessions.get(token ?? "");
  const reject = async (content: string) => interaction.reply({ ...panel("Sunucu Tagı Ödülü", content, []), flags: componentsV2Flags | MessageFlags.Ephemeral } as never);
  if (!s || s.ownerId !== interaction.user.id || s.guildId !== interaction.guildId || s.messageId !== interaction.message?.id || s.revision !== Number(rawRevision) || s.expiresAt < Date.now() || s.busy) { await reject("Panel size ait değil, eski veya işlemi devam ediyor. Komutu yeniden açın."); return; }
  const guild = interaction.guild!;
  s.busy = true;
  try {
    if (!await canManage(guild, interaction.user.id)) { await reject("Bu işlem için güncel Sunucuyu Yönet yetkisi gerekir."); return; }
    const current = await getTagRewardSettings(guild.id);
    if (current.revision !== s.settingsRevision) { await reject("Ayarlar başka panelden değişti. Paneli yeniden açın."); return; }
    if (interaction.isButton() && action === "edit") {
      await interaction.showModal({ custom_id: `lexnay-tag:${token}:${s.revision}:save-template`, title: "Tag Duyuru Mesajı", components: [{ ...modalInput, components: [{ ...modalInput.components[0], value: current.messageTemplate }] }] } as never);
      return;
    }
    if (interaction.isButton() && ["roles", "channels", "prev", "next", "refresh", "home"].includes(action!)) {
      await interaction.deferUpdate();
      if (action === "roles" || action === "channels") { s.view = action; s.page = 0; delete s.choices; }
      if (action === "home") { delete s.view; delete s.choices; }
      if (action === "prev") s.page = Math.max(0, (s.page ?? 0) - 1);
      if (action === "next") s.page = (s.page ?? 0) + 1;
      if (action === "refresh") delete s.choices;
      s.revision++;
      await interaction.editReply(await renderView(guild, token!, s, current) as never);
      return;
    }
    let patch: Record<string, unknown> | null = null;
    if (interaction.isButton()) {
      if (action === "system") patch = { enabled: !current.enabled };
      else if (action === "role") patch = { roleEnabled: !current.roleEnabled };
      else if (action === "message") patch = { messageEnabled: !current.messageEnabled };
      else if (action === "clear") patch = { channelId: null };
      else if (action === "clear-role") patch = { roleId: null };
    } else if (interaction.isStringSelectMenu() && action?.startsWith("choose-")) {
      const group = Number(action.slice(7));
      const shown = Number.isInteger(group) && group >= 0 && group < 4 ? s.shown?.[group] : undefined;
      if (!s.view || interaction.values.length !== 1 || !shown?.includes(interaction.values[0]!)) { await reject("Seçim bu menüde bulunmuyor. Listeyi yenileyin."); return; }
      const id = interaction.values[0] ?? null;
      if (s.view === "roles" && id) {
        const role = await guild.roles.fetch(id).catch(() => null);
        const me = guild.members.me ?? await guild.members.fetchMe();
        if (!role || role.managed || role.id === guild.id || role.position >= me.roles.highest.position || role.permissions.any(P.Administrator | P.ManageGuild | P.ManageRoles | P.BanMembers | P.KickMembers | P.ManageChannels | P.ManageWebhooks | P.ModerateMembers) || !me.permissions.has(P.ManageRoles)) throw new Error("Bu rol ödül olarak güvenle kullanılamaz. Rolü botun en yüksek rolünün altına taşıyın.");
        patch = { roleId: id };
      } else if (s.view === "channels" && id) {
        const channel = await guild.channels.fetch(id).catch(() => null);
        const me = guild.members.me ?? await guild.members.fetchMe();
        if (!channel || ![0, 5].includes(channel.type) || !channel.permissionsFor(me)?.has(P.ViewChannel | P.SendMessages)) throw new Error("Bot bu mesaj kanalını kullanamıyor.");
        patch = { channelId: id };
      }
    } else if (interaction.isModalSubmit() && action === "save-template") {
      const template = interaction.fields.getTextInputValue("template").trim();
      if (!template) throw new Error("Mesaj şablonu boş olamaz.");
      patch = { messageTemplate: template };
    }
    if (!patch) { await reject("Geçersiz panel işlemi."); return; }
    await interaction.deferUpdate();
    if (!await canManage(guild, interaction.user.id)) throw new Error("İşlem sırasında yönetim yetkiniz kaldırıldı.");
    const saved = await saveTagRewardSettings(guild.id, patch, s.settingsRevision);
    s.revision++;
    const payload = await renderView(guild, token!, s, saved);
    await interaction.editReply(payload as never);
    if ("enabled" in patch || "roleEnabled" in patch || "roleId" in patch) {
      try { await reconcileTrackedGuildTagRoles(guild); }
      catch { await interaction.followUp({ ...panel("Rol Eşitlemesi Tamamlanamadı", "Ayar kaydedildi. Bazı üyelerin rolleri güncellenemedi; bot izinlerini kontrol edin.", []), flags: componentsV2Flags | MessageFlags.Ephemeral } as never); }
    }
  } catch (error) {
    if (interaction.deferred || interaction.replied) await interaction.followUp({ ...panel("Ayar Kaydedilemedi", error instanceof Error ? error.message : "Beklenmeyen hata.", []), flags: componentsV2Flags | MessageFlags.Ephemeral } as never);
    else await reject(error instanceof Error ? error.message : "Beklenmeyen hata.");
  } finally { s.busy = false; }
}
