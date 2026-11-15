import { clip } from "./text.js";
import { randomBytes } from "node:crypto";
import { MessageFlags, PermissionFlagsBits as P, type Guild, type Interaction, type Message } from "discord.js";
import type { ChatInputCommandInteraction } from "discord.js";
import { emojiler, emojiMention, emojiObject } from "../emojiler.js";
import { componentsV2Flags, container, textDisplay } from "./componentsV2.js";
import { getAutoRoleSettings, saveAutoRoleSettings, type AutoRoleSettings } from "./autoRoleService.js";

type Source = Message | ChatInputCommandInteraction;
type PanelSession = {
  ownerId: string; guildId: string; messageId: string; revision: number;
  settingsRevision: number; expiresAt: number; busy: boolean;
  view?: "roles" | "channels"; page?: number;
  choices?: { id: string; name: string }[];
  shown?: string[][];
  pendingRoles?: Set<string>;
};

const sessions = new Map<string, PanelSession>();
const icons = {
  system: emojiler.common.active, toggle: emojiler.common.active,
  roles: emojiler.common.user, channels: emojiler.common.channel,
  delay: emojiler.common.edit, human: emojiler.common.user,
  prev: emojiler.common.list, next: emojiler.common.list,
  refresh: emojiler.common.refresh, home: emojiler.bot.icon,
  "clear-log": emojiler.common.reject,
};
const icon = (key: keyof typeof icons) => emojiMention(icons[key]);
const button = (token: string, s: PanelSession, key: keyof typeof icons, label: string, style = 2) => ({ type: 2, style, label, custom_id: `lexnay-otorol:${token}:${s.revision}:${key}`, emoji: emojiObject(icons[key]) });
const row = (...components: Record<string, unknown>[]) => ({ type: 1, components });
const panel = (title: string, text: string, controls: Record<string, unknown>[]) => ({ flags: componentsV2Flags, components: [container(textDisplay(`## ${icon("system")} ${title}`), textDisplay(text), ...controls)], allowedMentions: { parse: [] } });
export const isAutoRoleComponent = (id: string) => id.startsWith("lexnay-otorol:");

async function canManage(guild: Guild, userId: string): Promise<boolean> {
  if (userId === guild.ownerId) return true;
  const member = await guild.members.fetch(userId).catch(() => null);
  return Boolean(member?.permissions.has(P.ManageGuild));
}

function rendered(token: string, s: PanelSession, settings: AutoRoleSettings) {
  s.settingsRevision = settings.revision;
  const roleList = settings.roleIds.length ? settings.roleIds.map(id => `<@&${id}>`).join(" ") : "Seçilmedi";
  return panel("Otorol Sistemi", [
    `Sistem: **${settings.enabled ? "Açık" : "Kapalı"}**`,
    `Roller (${settings.roleIds.length}/10): ${roleList}`,
    `İnsan filtresi: **${settings.humanOnly ? "Sadece insanlar" : "İnsan + Bot"}**`,
    `Gecikme: **${settings.delaySeconds} saniye**`,
    `Log kanalı: ${settings.logChannelId ? `<#${settings.logChannelId}>` : "Seçilmedi"}`,
    "Yeni üye katıldığında yapılandırılmış roller otomatik verilir.",
  ].join("\n"), [
    row(button(token, s, "toggle", settings.enabled ? "Sistemi Kapat" : "Sistemi Aç", 1), button(token, s, "human", settings.humanOnly ? "Botlara da ver" : "Sadece insanlar")),
    row(button(token, s, "roles", "Rolleri Ayarla"), button(token, s, "channels", "Log Kanalı"), button(token, s, "delay", "Gecikme Ayarla")),
  ]);
}

const dangerousPermissions = P.Administrator | P.ManageGuild | P.ManageRoles | P.BanMembers | P.KickMembers | P.ManageChannels | P.ManageWebhooks | P.ModerateMembers;

async function renderView(guild: Guild, token: string, s: PanelSession, settings: AutoRoleSettings) {
  const home = rendered(token, s, settings);
  if (!s.view) return home;
  if (!s.choices) {
    const me = await guild.members.fetchMe();
    if (s.view === "roles") {
      const roles = await guild.roles.fetch();
      s.choices = [...roles.values()].filter(r => r.id !== guild.id && !r.managed && r.position < me.roles.highest.position && !r.permissions.any(dangerousPermissions))
        .sort((a, b) => b.position - a.position || a.id.localeCompare(b.id)).map(r => ({ id: r.id, name: r.name }));
      s.pendingRoles = new Set(settings.roleIds);
    } else {
      const channels = await guild.channels.fetch();
      s.choices = [...channels.values()].filter(c => c && (c.type === 0 || c.type === 5) && c.permissionsFor(me)?.has(P.ViewChannel | P.SendMessages))
        .sort((a, b) => a!.position - b!.position || a!.id.localeCompare(b!.id)).map(c => ({ id: c!.id, name: c!.name }));
    }
  }
  if (s.view === "roles") {
    const selectSize = 25;
    const pageSize = selectSize * 2;
    const pages = Math.max(1, Math.ceil(s.choices.length / pageSize));
    s.page = Math.max(0, Math.min(s.page ?? 0, pages - 1));
    const pageChoices = s.choices.slice(s.page * pageSize, s.page * pageSize + pageSize);
    const selected = s.pendingRoles ?? new Set(settings.roleIds);
    const controls: Record<string, unknown>[] = [];
    s.shown = [];
    for (let group = 0; group < 2; group++) {
      const options = pageChoices.slice(group * selectSize, group * selectSize + selectSize);
      if (!options.length) break;
      s.shown.push(options.map(o => o.id));
      const defaults = options.filter(o => selected.has(o.id)).map(o => o.id);
      controls.push(row({
        type: 3, custom_id: `lexnay-otorol:${token}:${s.revision}:choose-${group}`,
        placeholder: `${s.page * pageSize + group * selectSize + 1}–${s.page * pageSize + group * selectSize + options.length}: Rolleri seçin`,
        min_values: 0, max_values: Math.min(options.length, 10),
        options: options.map(o => ({ label: clip(o.name, 100), value: o.id, default: defaults.includes(o.id) })),
      }));
    }
    controls.push(row({ ...button(token, s, "prev", "Önceki"), disabled: s.page === 0 }, button(token, s, "refresh", "Listeyi Yenile"), { ...button(token, s, "next", "Sonraki"), disabled: s.page === pages - 1 }));
    controls.push(row(button(token, s, "home", "Kaydet ve Dön", 3)));
    return panel("Otorol — Rol Seçimi", `Sayfa **${s.page + 1}/${pages}** | Toplam **${s.choices.length}** rol.\nSeçili roller: **${selected.size}/10**. Sayfalar arası geçiş yapabilirsiniz; dönünce kaydedilir.\n${selected.size >= 10 ? "Maksimum 10 rol sınırına ulaştınız." : ""}`, controls);
  }
  const pages = Math.max(1, Math.ceil(s.choices.length / 60));
  s.page = Math.max(0, Math.min(s.page ?? 0, pages - 1));
  const choices = s.choices.slice(s.page * 60, s.page * 60 + 60);
  const controls: Record<string, unknown>[] = [];
  s.shown = [];
  for (let group = 0; group < 4; group++) {
    const options = choices.slice(group * 15, group * 15 + 15);
    if (!options.length) break;
    s.shown.push(options.map(o => o.id));
    controls.push(row({
      type: 3, custom_id: `lexnay-otorol:${token}:${s.revision}:choose-${group}`,
      placeholder: `${s.page * 60 + group * 15 + 1}–${s.page * 60 + group * 15 + options.length}: Log kanalını seçin`,
      min_values: 1, max_values: 1,
      options: options.map(o => ({ label: clip(o.name, 100), value: o.id, default: o.id === settings.logChannelId })),
    }));
  }
  controls.push(row({ ...button(token, s, "prev", "Önceki"), disabled: s.page === 0 }, button(token, s, "refresh", "Listeyi Yenile"), { ...button(token, s, "next", "Sonraki"), disabled: s.page === pages - 1 }));
  controls.push(row(button(token, s, "clear-log", "Log Kanalını Temizle", 4), button(token, s, "home", "Ana Panele Dön")));
  return panel("Otorol — Log Kanalı", `Sayfa **${s.page + 1}/${pages}** | Toplam **${s.choices.length}** kanal.\nMevcut seçim: ${settings.logChannelId ? `<#${settings.logChannelId}>` : "Seçilmedi"}.`, controls);
}

export async function showAutoRolePanel(source: Source): Promise<void> {
  const guild = source.guild;
  if (!guild) {
    const payload = panel("Otorol Sistemi", "Bu panel yalnızca sunucuda kullanılabilir.", []);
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
  const settings = await getAutoRoleSettings(guild.id);
  for (const [key, old] of sessions) if (old.expiresAt < Date.now()) sessions.delete(key);
  if (sessions.size >= 1000) sessions.delete(sessions.keys().next().value!);
  const s: PanelSession = { ownerId: userId, guildId: guild.id, messageId: "", revision: 0, settingsRevision: settings.revision, expiresAt: Date.now() + 600_000, busy: false };
  const payload = rendered(token, s, settings);
  let sent: Message;
  if ("user" in source) sent = await source.editReply(payload as never) as Message;
  else sent = await source.reply(payload as never) as Message;
  s.messageId = "user" in source ? (await source.fetchReply()).id : sent.id;
  sessions.set(token, s);
}

export async function handleAutoRoleComponent(interaction: Interaction): Promise<void> {
  if (!interaction.isMessageComponent() && !interaction.isModalSubmit()) return;
  const [, token, rawRevision, action] = interaction.customId.split(":");
  const s = sessions.get(token ?? "");
  const reject = async (content: string) => interaction.reply({ ...panel("Otorol Sistemi", content, []), flags: componentsV2Flags | MessageFlags.Ephemeral } as never);
  if (!s || s.ownerId !== interaction.user.id || s.guildId !== interaction.guildId || s.messageId !== interaction.message?.id || s.revision !== Number(rawRevision) || s.expiresAt < Date.now() || s.busy) { await reject("Panel size ait değil, eski veya işlemi devam ediyor. Komutu yeniden açın."); return; }
  const guild = interaction.guild!;
  s.busy = true;
  try {
    if (!await canManage(guild, interaction.user.id)) { await reject("Bu işlem için güncel Sunucuyu Yönet yetkisi gerekir."); return; }
    const current = await getAutoRoleSettings(guild.id);
    if (current.revision !== s.settingsRevision) { await reject("Ayarlar başka panelden değişti. Paneli yeniden açın."); return; }

    if (interaction.isButton() && action === "delay") {
      await interaction.showModal({ custom_id: `lexnay-otorol:${token}:${s.revision}:save-delay`, title: "Otorol Gecikme Süresi", components: [{ type: 1, components: [{ type: 4, custom_id: "delay", label: "Gecikme (0–300 saniye)", style: 1, required: true, max_length: 3, value: String(current.delaySeconds) }] }] } as never);
      return;
    }

    if (interaction.isButton() && ["roles", "channels", "prev", "next", "refresh", "home"].includes(action!)) {
      await interaction.deferUpdate();
      if (action === "roles" || action === "channels") { s.view = action; s.page = 0; delete s.choices; }
      if (action === "home") {
        if (s.view === "roles" && s.pendingRoles) {
          const saved = await saveAutoRoleSettings(guild.id, { roleIds: [...s.pendingRoles] }, s.settingsRevision);
          s.settingsRevision = saved.revision;
          delete s.pendingRoles;
          delete s.view; delete s.choices;
          s.revision++;
          await interaction.editReply(await renderView(guild, token!, s, saved) as never);
          return;
        }
        delete s.view; delete s.choices;
      }
      if (action === "prev") s.page = Math.max(0, (s.page ?? 0) - 1);
      if (action === "next") s.page = (s.page ?? 0) + 1;
      if (action === "refresh") delete s.choices;
      s.revision++;
      await interaction.editReply(await renderView(guild, token!, s, current) as never);
      return;
    }

    let patch: Partial<AutoRoleSettings> | null = null;
    if (interaction.isButton()) {
      if (action === "toggle") patch = { enabled: !current.enabled };
      else if (action === "human") patch = { humanOnly: !current.humanOnly };
      else if (action === "clear-log") patch = { logChannelId: null };
    } else if (interaction.isStringSelectMenu() && action?.startsWith("choose-")) {
      const group = Number(action.slice(7));
      const shown = Number.isInteger(group) && group >= 0 && group < 4 ? s.shown?.[group] : undefined;
      if (!shown) { await reject("Geçersiz seçim grubu. Listeyi yenileyin."); return; }

      if (s.view === "roles") {
        const selected = new Set(interaction.values);
        const pending = s.pendingRoles ?? new Set(current.roleIds);
        for (const id of shown) { if (selected.has(id)) pending.add(id); else pending.delete(id); }
        if (pending.size > 10) { await reject("En fazla 10 otorol seçebilirsiniz. Bazı rolleri çıkarın."); return; }
        s.pendingRoles = pending;
        await interaction.deferUpdate();
        s.revision++;
        await interaction.editReply(await renderView(guild, token!, s, current) as never);
        return;
      }
      if (s.view === "channels") {
        if (interaction.values.length !== 1 || !shown.includes(interaction.values[0]!)) { await reject("Seçim bu menüde bulunmuyor. Listeyi yenileyin."); return; }
        const channelId = interaction.values[0]!;
        const channel = await guild.channels.fetch(channelId).catch(() => null);
        const me = guild.members.me ?? await guild.members.fetchMe();
        if (!channel || ![0, 5].includes(channel.type) || !channel.permissionsFor(me)?.has(P.ViewChannel | P.SendMessages)) throw new Error("Bot bu kanalda mesaj gönderemiyor.");
        patch = { logChannelId: channelId };
      }
    } else if (interaction.isModalSubmit() && action === "save-delay") {
      const raw = interaction.fields.getTextInputValue("delay").trim();
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 0 || n > 300) throw new Error("Gecikme 0–300 arası tam sayı olmalı.");
      patch = { delaySeconds: n };
    }

    if (!patch) { await reject("Geçersiz panel işlemi."); return; }
    await interaction.deferUpdate();
    if (!await canManage(guild, interaction.user.id)) throw new Error("İşlem sırasında yönetim yetkiniz kaldırıldı.");
    const saved = await saveAutoRoleSettings(guild.id, patch, s.settingsRevision);
    s.revision++;
    await interaction.editReply(await renderView(guild, token!, s, saved) as never);
  } catch (error) {
    if (interaction.deferred || interaction.replied) await interaction.followUp({ ...panel("Ayar Kaydedilemedi", error instanceof Error ? error.message : "Beklenmeyen hata.", []), flags: componentsV2Flags | MessageFlags.Ephemeral } as never);
    else await reject(error instanceof Error ? error.message : "Beklenmeyen hata.");
  } finally { s.busy = false; }
}
