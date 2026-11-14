import { ButtonStyle, ChannelType, ComponentType, MessageFlags, PermissionFlagsBits as P, TextInputStyle, type ChatInputCommandInteraction, type Guild, type Interaction, type Message } from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { componentsV2Flags, container, textDisplay } from "./componentsV2.js";
import { isOwner } from "./ownerOnly.js";
import {
  ProfanityInputError, findProfanity, getProfanitySettings, maxAllowWords, maxExemptChannels, maxExemptRoles, maxWords, parseWordInput, saveProfanitySettings,
  type ProfanityAction, type ProfanityPatch
} from "./profanity.js";
import { logger } from "./logger.js";

type Source = ChatInputCommandInteraction | Message;
type View = "home" | "exempt";
const prefix = "lexnay-prof:";
export const isProfanityComponent = (id: string) => id.startsWith(prefix);

const onOff = (value: boolean) => (value ? "**Açık**" : "Kapalı");
const button = (action: string, label: string, style: ButtonStyle = ButtonStyle.Secondary) => ({ type: ComponentType.Button, custom_id: prefix + action, label, style });
const row = (...components: Record<string, unknown>[]) => ({ type: ComponentType.ActionRow, components });
const field = (id: string, label: string, value: string, options: { paragraph?: boolean; required?: boolean; max?: number } = {}) => ({ type: ComponentType.ActionRow, components: [{
  type: ComponentType.TextInput, custom_id: id, label, style: options.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short, required: options.required ?? true, value, max_length: options.max ?? (options.paragraph ? 1500 : 10) }] });
const text = (content: string) => ({ flags: componentsV2Flags | MessageFlags.Ephemeral, components: [container(textDisplay(content))], allowedMentions: { parse: [] as never[] } });
const actionLabels: Record<ProfanityAction, string> = { delete: "Mesajı sil", warn: "Uyar", timeout: "Zamanaşımı" };

export async function canManageProfanity(guild: Guild, userId: string): Promise<boolean> {
  if (isOwner(userId) || userId === guild.ownerId) return true;
  const member = await guild.members.fetch(userId).catch(() => null);
  return Boolean(member?.permissions.has(P.Administrator) || member?.permissions.has(P.ManageGuild));
}

const duration = (seconds: number) => (seconds >= 86_400 ? `${Math.round(seconds / 8640) / 10} gün` : seconds >= 3600 ? `${Math.round(seconds / 360) / 10} saat` : seconds >= 60 ? `${Math.round(seconds / 6) / 10} dk` : `${seconds} sn`);

export function render(guild: Guild, view: View) {
  const config = getProfanitySettings(guild.id);
  const home = [
    `**Durum:** ${onOff(config.enabled)} · **Hazır liste:** ${config.useBuiltin ? `**Açık** (${config.builtinLevel === "strict" ? "Sıkı" : "Standart"})` : "Kapalı"} · **Oda adı filtresi:** ${onOff(config.filterRoomNames)}`,
    `**Özel yasaklı kelime:** ${config.words.length} / ${maxWords} · **Muaf kelime:** ${config.allowWords.length} / ${maxAllowWords}`,
    `**İşlemler:** ${config.actions.map((action) => action === "timeout" ? `${actionLabels[action]} (${duration(config.timeoutSeconds)})` : actionLabels[action]).join(" · ")}`,
    `**Muaf roller:** ${config.exemptRoleIds.length ? config.exemptRoleIds.map((id) => `<@&${id}>`).join(" ") : "Yok"}\n**Muaf kanallar:** ${config.exemptChannelIds.length ? config.exemptChannelIds.map((id) => `<#${id}>`).join(" ") : "Yok"}`,
    "Mesajları Yönet/Sunucuyu Yönet/Yönetici yetkisi olanlar ve bot sahipleri filtrelenmez. Düzenlenen mesajlar da kontrol edilir; harf değiştirme (s1k), araya nokta/boşluk koyma ve tekrarlanan harfler yakalanır.",
    "**Standart** seviye açık küfürleri, **Sıkı** seviye ek olarak yaygın hakaretleri (aptal, salak, gerizekalı…) yakalar.",
    "-# Kelime sonuna `*` koyarak kök eşleştirebilirsiniz: `salak*` → salaklık, salakça. Yanlış yakalanan kelimeleri **Muaf Kelimeler** ile serbest bırakın. **Mesajı Test Et** ile denemek ayarları bozmaz."
  ].join("\n\n");
  const exempt = `Küfür filtresinden muaf tutulacak **rolleri** (en fazla ${maxExemptRoles}) ve **kanalları / kategorileri** (en fazla ${maxExemptChannels}) seçin. Seçilen bir kategorinin içindeki tüm kanallar muaf olur.`;
  const controls = view === "home"
    ? [
      row(button("toggle", config.enabled ? "Filtreyi Kapat" : "Filtreyi Aç", config.enabled ? ButtonStyle.Danger : ButtonStyle.Success), button("builtin", config.useBuiltin ? "Hazır Liste: Kapat" : "Hazır Liste: Aç"), button("level", config.builtinLevel === "strict" ? "Seviye: Sıkı → Standart" : "Seviye: Standart → Sıkı"), button("rooms", config.filterRoomNames ? "Oda Adı Filtresi: Kapat" : "Oda Adı Filtresi: Aç")),
      row(button("act-delete", `${config.actions.includes("delete") ? "✔ " : ""}Sil`), button("act-warn", `${config.actions.includes("warn") ? "✔ " : ""}Uyar`), button("act-timeout", `${config.actions.includes("timeout") ? "✔ " : ""}Zamanaşımı`), button("timeout", "Süre")),
      row(button("add", "Kelime Ekle", ButtonStyle.Primary), button("remove", "Kelime Sil"), button("list", "Listeyi Göster"), button("allow", "Muaf Kelimeler")),
      row(button("view-exempt", "Muaf Rol ve Kanallar"), button("test", "Mesajı Test Et"), button("refresh", "Yenile"))
    ]
    : [
      row({ type: ComponentType.RoleSelect, custom_id: `${prefix}exempt-roles`, placeholder: "Muaf roller", min_values: 0, max_values: maxExemptRoles, default_values: config.exemptRoleIds.map((id) => ({ id, type: "role" })) }),
      row({ type: ComponentType.ChannelSelect, custom_id: `${prefix}exempt-channels`, placeholder: "Muaf kanallar ve kategoriler", min_values: 0, max_values: maxExemptChannels,
        channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildForum, ChannelType.GuildCategory], default_values: config.exemptChannelIds.map((id) => ({ id, type: "channel" })) }),
      row(button("home", "Geri"))
    ];
  return { flags: componentsV2Flags, allowedMentions: { parse: [] as never[] }, components: [container(textDisplay(`## ${view === "home" ? "Küfür Filtresi" : "Küfür Filtresi — Muaf Rol ve Kanallar"}`), textDisplay(view === "home" ? home : exempt), ...controls)] };
}

export async function showProfanityPanel(source: Source): Promise<void> {
  const guild = source.guild;
  const user = "user" in source ? source.user : source.author;
  const respond = (payload: unknown) => source.reply(payload as never);
  if (!guild) { await respond(text("Bu komut yalnız sunucuda kullanılabilir.")); return; }
  if (!await canManageProfanity(guild, user.id)) { await respond(text("Küfür filtresi ayarları için **Sunucuyu Yönet** yetkisi gerekiyor.")); return; }
  await respond(render(guild, "home"));
}

const chunk = (items: string[], size: number): string[] => {
  const parts: string[] = []; let current = "";
  for (const item of items) { if ((current + item).length > size) { parts.push(current); current = ""; } current += `${item}  `; }
  if (current) parts.push(current);
  return parts;
};

export async function handleProfanityComponent(interaction: Interaction, _client: LexnayClient): Promise<void> {
  if (!interaction.isMessageComponent() && !interaction.isModalSubmit()) return;
  const guild = interaction.guild;
  const action = interaction.customId.slice(prefix.length);
  const reject = (content: string) => (interaction.replied || interaction.deferred ? interaction.followUp(text(content) as never) : interaction.reply(text(content) as never));
  if (!guild) return;
  try {
    if (!await canManageProfanity(guild, interaction.user.id)) { await reject("Bu işlem için **Sunucuyu Yönet** yetkisi gerekiyor."); return; }
    const config = getProfanitySettings(guild.id);
    const save = (patch: ProfanityPatch) => saveProfanitySettings(guild.id, patch);
    let view: View = "home";
    let note: string | null = null;

    if (interaction.isModalSubmit()) {
      const value = (key: string) => interaction.fields.getTextInputValue(key);
      if (action === "add-submit") {
        const words = parseWordInput(value("words"));
        if (!words.length) throw new ProfanityInputError("En az bir kelime yazın.");
        const fresh = words.filter((word) => !config.words.includes(word));
        save({ words: [...config.words, ...fresh] });
        note = `${fresh.length} kelime eklendi${words.length - fresh.length ? `, ${words.length - fresh.length} zaten listedeydi` : ""}.`;
      } else if (action === "remove-submit") {
        const words = parseWordInput(value("words"));
        const present = words.filter((word) => config.words.includes(word));
        save({ words: config.words.filter((word) => !present.includes(word)) });
        note = `${present.length} kelime silindi${words.length - present.length ? `, ${words.length - present.length} listede yoktu` : ""}.`;
      } else if (action === "allow-submit") {
        const words = parseWordInput(value("words"));
        save({ allowWords: words });
        note = words.length ? `Muaf kelime listesi güncellendi (${words.length}).` : "Muaf kelime listesi temizlendi.";
      } else if (action === "timeout-submit") {
        const raw = value("seconds").trim();
        if (!/^\d+$/.test(raw)) throw new ProfanityInputError("Süre saniye cinsinden tam sayı olmalı.");
        save({ timeoutSeconds: Number(raw) });
      } else if (action === "test-submit") {
        const hit = findProfanity(value("message"), config);
        await interaction.reply(text(hit ? `**Yakalanır.** Eşleşen kural: \`${hit}\`` : "**Temiz.** Bu metin filtreye takılmaz.") as never);
        return;
      } else { await reject("Geçersiz form."); return; }
    } else if (interaction.isChannelSelectMenu()) {
      view = "exempt";
      if (action !== "exempt-channels") { await reject("Geçersiz seçim."); return; }
      save({ exemptChannelIds: interaction.values });
    } else if (interaction.isRoleSelectMenu()) {
      view = "exempt";
      if (action !== "exempt-roles") { await reject("Geçersiz seçim."); return; }
      if (interaction.values.includes(guild.id)) throw new ProfanityInputError("@everyone seçilemez.");
      save({ exemptRoleIds: interaction.values });
    } else if (interaction.isButton()) {
      const forms: Record<string, { title: string; components: Record<string, unknown>[] }> = {
        add: { title: "Kelime Ekle", components: [field("words", "Kelimeler (boşluk, virgül veya satır)", "", { paragraph: true })] },
        remove: { title: "Kelime Sil", components: [field("words", "Silinecek kelimeler", "", { paragraph: true })] },
        allow: { title: "Muaf Kelimeler", components: [field("words", "Filtrelenmeyecek kelimeler (boş = temizle)", config.allowWords.join(" "), { paragraph: true, required: false })] },
        timeout: { title: "Zamanaşımı Süresi", components: [field("seconds", "Süre, saniye (10 – 2419200)", String(config.timeoutSeconds), { max: 7 })] },
        test: { title: "Mesajı Test Et", components: [field("message", "Denenecek metin", "", { paragraph: true })] }
      };
      const form = forms[action];
      if (form) { await interaction.showModal({ custom_id: `${prefix}${action}-submit`, ...form } as never); return; }
      if (action === "list") {
        const parts = chunk(config.words.map((word) => `\`${word}\``), 1800);
        await interaction.reply(text(parts.length ? `**Özel yasaklı kelimeler (${config.words.length})**\n${parts[0]}` : `Özel yasaklı kelime yok.${config.useBuiltin ? " Hazır liste kullanılıyor." : ""}`) as never);
        // A full list does not fit one message; the rest follows instead of being cut off.
        for (const part of parts.slice(1)) await interaction.followUp(text(part) as never);
        return;
      }
      if (action === "view-exempt") view = "exempt";
      else if (action === "toggle") save({ enabled: !config.enabled });
      else if (action === "builtin") save({ useBuiltin: !config.useBuiltin });
      else if (action === "level") save({ builtinLevel: config.builtinLevel === "strict" ? "standard" : "strict" });
      else if (action === "rooms") save({ filterRoomNames: !config.filterRoomNames });
      else if (action.startsWith("act-")) {
        const key = action.slice(4) as ProfanityAction;
        if (!(key in actionLabels)) { await reject("Geçersiz işlem."); return; }
        const next = config.actions.includes(key) ? config.actions.filter((entry) => entry !== key) : [...config.actions, key];
        save({ actions: next });
      } else if (action !== "refresh" && action !== "home") { await reject("Geçersiz işlem."); return; }
    }
    const payload = render(guild, view);
    if (interaction.isModalSubmit()) {
      if (interaction.isFromMessage()) await interaction.update(payload as never); else await reject("Ayarlar kaydedildi.");
      if (note) await interaction.followUp(text(note) as never);
    } else await interaction.update(payload as never);
  } catch (error) {
    if (error instanceof ProfanityInputError) { await reject(error.message).catch(() => null); return; }
    logger.error("Küfür filtresi paneli işlenemedi.", error);
    await reject("İşlem tamamlanamadı. Birazdan tekrar deneyin.").catch(() => null);
  }
}
