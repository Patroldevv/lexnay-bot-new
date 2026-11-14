import { clip } from "./text.js";
import { moderationDmEntryRow } from "./moderationDmEntry.js";
import { randomUUID } from "node:crypto";
import { ButtonStyle, ChannelType, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, PermissionFlagsBits as P, escapeMarkdown,
  type ButtonInteraction, type ChannelSelectMenuInteraction, type ChatInputCommandInteraction, type Message, type ModalSubmitInteraction,
  type RoleSelectMenuInteraction, type StringSelectMenuInteraction, type User } from "discord.js";
import { emojiler, emojiMention, type LexnayEmoji } from "../emojiler.js";
import { prefixUsage } from "./commandUsage.js";
import { checkJailRole, jailBot, syncJailChannel } from "./jailPermissions.js";
import { applyJail, releaseJail, getJailEntry, getJailSettings, saveJailSettings, jailEntriesForGuild, jailManager, setupJail, withJailLock,
  jailError, parseJailInput, maxJailDuration, type JailInput } from "./jailService.js";
import { parseModerationDuration } from "./moderationActions.js";
import { componentsV2Flags, section, textDisplay, thumbnail } from "./componentsV2.js";
import { getJailResetPlan, resetJail, type JailResetPlan } from "./jailReset.js";

export type JailSource = ChatInputCommandInteraction | Message;
type JailInteraction = ButtonInteraction | RoleSelectMenuInteraction | ChannelSelectMenuInteraction | StringSelectMenuInteraction | ModalSubmitInteraction;
type View = "main" | "roles" | "channels" | "setup" | "active" | "help" | "confirm" | "reset" | "quarantine";
type RoleTarget = "staff" | "base" | "role";
type ChannelTarget = "chat" | "log";
type Session = { id: string; guildId: string; ownerId: string; messageId: string; channelId: string; revision: number; settingsRevision: number;
  expires: number; busy: boolean; view: View; page: number; roleTarget: RoleTarget; channelTarget: ChannelTarget;
  choices: Record<string, string[]>; resetResources?: JailResetPlan["remove"]; command?: "jail" | "unjail"; input?: JailInput };
const sessions = new Map<string, Session>();
const lifetime = 10 * 60_000;
const selectSize = 25;
const selectionPageSize = selectSize * 3;
const prefix = "lexnay-jail:";
const row = (...components: Record<string, unknown>[]) => ({ type: 1, components });
const idFor = (s: Session, action: string) => `${prefix}${s.id}:${s.revision}:${action}`;
const button = (s: Session, action: string, label: string, emoji: LexnayEmoji, style = ButtonStyle.Secondary, disabled = false) =>
  ({ type: 2, custom_id: idFor(s, action), label, emoji, style, disabled });
const mention = (id: string | null, role = false) => id ? role ? `<@&${id}>` : `<#${id}>` : "Ayarlanmamış";
const footerRow = (s: Session) => row(button(s, "main", "Geri", emojiler.common.list), button(s, "refresh", "Yenile", emojiler.common.refresh));
const clean = (text: string) => escapeMarkdown(text).replace(/@/g, "@\u200b");
const blue = 0x5865f2;
const red = 0xed4245;
const green = 0x2ecc71;

function separator(): Record<string, unknown> {
  return {
    type: 14,
    divider: true,
    spacing: 1
  };
}

function jailContainer(accentColor: number, ...components: Record<string, unknown>[]): Record<string, unknown> {
  return {
    type: 17,
    accent_color: accentColor,
    components
  };
}

function v2Payload(actor: User, guildName: string, accentColor: number, components: Record<string, unknown>[]) {
  return {
    components: [
      jailContainer(
        accentColor,
        ...components,
        textDisplay(`-# ${clean(guildName)} • ${clean(actor.username)} • <t:${Math.floor(Date.now() / 1000)}:t>`)
      )
    ] as never,
    flags: componentsV2Flags as never,
    allowedMentions: { parse: [] as never[], repliedUser: false }
  };
}

function noticePayload(actor: User, title: string, description: string, accentColor = blue, flags = componentsV2Flags) {
  return {
    components: [
      jailContainer(
        accentColor,
        textDisplay(`## ${title}`),
        textDisplay(description),
        separator(),
        textDisplay(`- ${clean(actor.username)} • <t:${Math.floor(Date.now() / 1000)}:t>`)
      )
    ] as never,
    flags: flags as never,
    allowedMentions: { parse: [] as never[], repliedUser: false }
  };
}

export function isJailComponent(customId: string): boolean { return customId.startsWith(prefix); }

function prune(): void {
  for (const [id, session] of sessions) if (session.expires < Date.now() && !session.busy) sessions.delete(id);
}

export async function replyJail(source: JailSource, title: string, description: string, error = false): Promise<void> {
  const actor = "author" in source ? source.author : source.user;
  const payload = noticePayload(actor, title, description, error ? red : blue);
  if ("author" in source) await source.reply(payload);
  else if (source.deferred || source.replied) await source.editReply(payload);
  else await source.reply({ ...payload, flags: MessageFlags.Ephemeral | componentsV2Flags });
}

export function jailUsage(): string {
  return [`● Süreli: \`${prefixUsage("jail")} @üye 1 saat sebep\``, `● Süresiz: \`${prefixUsage("jail")} @üye sebep\``,
    `● Kaldır: \`${prefixUsage("unjail")} @üye sebep\``, `● Ayarlar: \`${prefixUsage("jail-ayar")}\``,
    "● Etiket yerine kullanıcı ID'si de kullanılabilir.", "● Süre örnekleri: `10dk`, `2 gün 5 saat`. En fazla 365 gün.",
    "● Jail öncesi roller kaydedilir. Ceza sonunda uygun roller geri verilir.",
    "● Yeni hesap karantinası jail-ayar > Karantina bölümünden açılır. Unjail ile serbest bırakılanlar yeniden otomatik karantinaya alınmaz.",
    "● Mevcut timeout cezası devam ediyorsa jail sohbetine yazılamaz."].join("\n");
}

export async function showJailPanel(source: JailSource, view: View = "main", command?: "jail" | "unjail", input?: JailInput): Promise<void> {
  if (!source.guild) { await replyJail(source, "Sunucu Gerekli", "Bu komut sunucuda kullanılabilir.", true); return; }
  const actor = "author" in source ? source.author : source.user;
  if (!("author" in source) && !source.deferred) await source.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const settings = await getJailSettings(source.guild.id);
    await jailManager(source.guild, actor.id, settings, view !== "confirm" && view !== "help");
    if (view === "confirm" && input) {
      const active = await getJailEntry(source.guild.id, input.targetId);
      if (command === "jail" && (!settings.ready || !settings.enabled)) throw new Error("Jail sistemi hazır veya aktif değil. Jail ayar panelini kontrol et.");
      if (command === "jail" && active) throw new Error("Bu kullanıcının zaten aktif veya tamamlanmayı bekleyen bir jail kaydı var.");
      if (command === "unjail" && !active) throw new Error("Bu kullanıcıya ait aktif jail kaydı yok.");
    }
    prune();
    if (sessions.size >= 1000) throw new Error("Şu anda çok fazla açık panel var. Biraz sonra tekrar dene.");
    const s: Session = { id: randomUUID(), guildId: source.guild.id, ownerId: actor.id, messageId: "", channelId: source.channelId,
      revision: 0, settingsRevision: settings.revision, expires: Date.now() + lifetime, busy: false, view, page: 0,
      roleTarget: "staff", channelTarget: "chat", choices: {},
      ...(command ? { command } : {}), ...(input ? { input } : {}) };
    const payload = await buildJailPanel(source.guild, actor, s);
    const message = "author" in source ? await source.reply(payload) : await source.editReply(payload);
    s.messageId = message.id;
    sessions.set(s.id, s);
  } catch (error) { await replyJail(source, "Jail İşlemi", jailError(error), true); }
}

export async function runJailCommand(source: JailSource, command: "jail" | "unjail", args?: string[]): Promise<void> {
  try {
    if (!source.guild) { await replyJail(source, "Sunucu Gerekli", "Bu komut sunucuda kullanılabilir.", true); return; }
    const settings = await getJailSettings(source.guild.id);
    const noTarget = "author" in source ? !args?.length : !source.options.getUser("kullanıcı") && !source.options.getString("id");
    if (noTarget) {
      if (command === "jail" && !settings.ready) await showJailPanel(source);
      else {
        await jailManager(source.guild, "author" in source ? source.author.id : source.user.id, settings);
        await replyJail(source, `${emojiMention(emojiler.common.list)} Jail Kullanımı`, jailUsage());
      }
      return;
    }
    let input: JailInput;
    if ("author" in source) {
      if (command === "jail") input = parseJailInput(args!);
      else input = parseJailInput([args![0]!, "süresiz", ...args!.slice(1)]);
    } else {
      const targetId = source.options.getUser("kullanıcı")?.id ?? source.options.getString("id") ?? "";
      if (!/^\d{17,20}$/.test(targetId)) throw new Error("Geçerli bir kullanıcı veya kullanıcı ID'si seçmelisin.");
      const text = command === "jail" ? source.options.getString("süre") : null;
      const durationMs = text ? parseModerationDuration(text, maxJailDuration) : null;
      if (text && !durationMs) throw new Error("Süre 1 saniye ile 365 gün arasında olmalı. Örnek: 10dk, 2 gün 5 saat.");
      input = { targetId, ...(durationMs ? { durationMs } : {}), ...(source.options.getString("sebep") ? { reason: source.options.getString("sebep")! } : {}) };
    }
    await showJailPanel(source, "confirm", command, input);
  } catch (error) { await replyJail(source, "Jail Kullanımı", `${jailError(error)}\n\n${jailUsage()}`, true); }
}

type SelectChoice = { label: string; value: string; description: string };

function selectionRows(s: Session, options: SelectChoice[], selected: string[], label: string, multiple = false) {
  const pages = Math.max(1, Math.ceil(options.length / selectionPageSize));
  s.page = Math.max(0, Math.min(pages - 1, s.page));
  const start = s.page * selectionPageSize;
  const visible = options.slice(start, start + selectionPageSize);
  const rows: Record<string, unknown>[] = [];
  for (let offset = 0; offset < visible.length; offset += selectSize) {
    const chunk = visible.slice(offset, offset + selectSize);
    const action = `pick-${offset / selectSize}`;
    const ids = chunk.map((option) => option.value);
    // Remember the rendered menu, so reordered/deleted roles cannot replace another page's selections.
    s.choices[action] = ids;
    const available = multiple ? selectSize - selected.filter((id) => !ids.includes(id)).length : 1;
    rows.push(row({ type: 3, custom_id: idFor(s, action),
      placeholder: `${label} • ${start + offset + 1}-${start + offset + chunk.length}`,
      min_values: multiple ? 0 : 1, max_values: Math.max(1, Math.min(available, chunk.length)), disabled: available <= 0,
      options: chunk.map((option) => ({ ...option, default: selected.includes(option.value) })) }));
  }
  rows.push(row(
    ...(pages > 1 ? [button(s, "prev", "Önceki", emojiler.common.list, ButtonStyle.Secondary, s.page === 0),
      button(s, "next", "Sonraki", emojiler.common.list, ButtonStyle.Secondary, s.page === pages - 1)] : []),
    button(s, "main", "Geri", emojiler.common.list), button(s, "refresh", "Yenile", emojiler.common.refresh)
  ));
  return { rows, summary: `${options.length} ${s.view === "roles" ? "rol" : "kanal"} • Sayfa **${s.page + 1}/${pages}**` };
}

export async function buildJailPanel(guild: NonNullable<JailSource["guild"]>, actor: User, s: Session) {
  const settings = await getJailSettings(guild.id);
  s.choices = {};
  const e = emojiler.common;
  const title = `${emojiMention(emojiler.protection.shield)} Jail Ayarları`;
  const icon = guild.iconURL({ size: 256 }) ?? guild.client.user?.displayAvatarURL({ size: 256 }) ?? actor.displayAvatarURL({ size: 128 });
  let accent = blue;
  let body: Record<string, unknown>[] = [];
  let controls: Record<string, unknown>[] = [];
  if (s.view === "main") {
    const entries = await jailEntriesForGuild(guild.id);
    accent = settings.enabled ? green : blue;
    body = [
      section(thumbnail(icon, `${guild.name} sunucu görseli`), textDisplay([
        `## ${title}`,
        `${emojiMention(settings.enabled ? e.active : e.reject)} **${settings.enabled ? "Aktif" : "Kapalı"}** • ${settings.ready ? "Kurulum hazır" : "Kurulum gerekli"} • **${entries.length}** kayıt`
      ].join("\n"))),
      textDisplay([
        `**Yetkili:** ${settings.managerRoleIds.slice(0, 3).map((id) => mention(id, true)).join(" ") || "Ayarlanmamış"}${settings.managerRoleIds.length > 3 ? ` • +${settings.managerRoleIds.length - 3} rol` : ""}`,
        `**Roller:** Jail ${mention(settings.roleId, true)} • Üye ${mention(settings.baseRoleId, true)}`,
        `**Kanallar:** Sohbet ${mention(settings.channelId)} • Log ${mention(settings.logChannelId)}`,
        `**Karantina:** ${settings.quarantineEnabled ? settings.enabled && settings.ready ? `Aktif • hesap yaşı ${settings.quarantineDays} günden düşük olan yeni katılımlar` : "Beklemede • jail kapalı veya kurulum hazır değil" : "Kapalı"}`
      ].join("\n"))
    ];
    if (settings.issue) body.push(textDisplay(`### ${emojiMention(emojiler.protection.warning)} Kontrol Gerekiyor\n${clip(clean(settings.issue), 1000)}`));
    if (entries.some((entry) => entry.issue)) body.push(textDisplay(`### ${emojiMention(e.list)} Bekleyen İşlemler\nTamamlanamayan ceza işlemleri var. Aktif Cezalar bölümünü kontrol et.`));
    controls = [row(
      button(s, "toggle", settings.enabled ? "Aktif" : "Kapalı", settings.enabled ? e.active : e.reject, settings.enabled ? ButtonStyle.Success : ButtonStyle.Secondary, !settings.ready),
      button(s, "quarantine", "Karantina", emojiler.protection.shield, settings.quarantineEnabled && settings.ready && settings.enabled ? ButtonStyle.Success : ButtonStyle.Secondary),
      button(s, "roles", "Roller", e.moderationUser), button(s, "channels", "Kanallar", e.channel)),
      row(button(s, "setup", settings.ready ? "İzinleri Onar" : "Otomatik Kur", e.edit, ButtonStyle.Primary),
        button(s, "active", "Cezalar", e.list), button(s, "texts", "Bildirim", e.message), button(s, "refresh", "Yenile", e.refresh), button(s, "reset", "Sıfırla", e.reject, ButtonStyle.Danger))];
    if (settings.resetPending) controls = [row(button(s, "reset", "Sıfırlamayı Tamamla", e.reject, ButtonStyle.Danger), button(s, "refresh", "Yenile", e.refresh))];
  } else if (s.view === "quarantine") {
    const active = settings.quarantineEnabled && settings.ready && settings.enabled;
    accent = active ? green : blue;
    body = [textDisplay([
      `## ${emojiMention(emojiler.protection.shield)} Yeni Hesap Karantinası`,
      `${emojiMention(active ? e.active : e.reject)} **${active ? "Aktif" : settings.quarantineEnabled ? "Beklemede" : "Kapalı"}** • Hesap yaşı: **${settings.quarantineDays} gün**`,
      `Sunucuya katıldığı anda hesabı ${settings.quarantineDays} günden yeni olan üyeler jail alanına alınır.`,
      "Bu kontrol üyelik süresine değil, hesabın açılış tarihi ile sunucuya katıldığı an arasındaki farka bakar.",
      `**Kaldırma:** \`${prefixUsage("unjail")} @üye\` veya \`/unjail\`. Yetkili kaldırana kadar ceza süresiz kalır.`,
      "Yetkili serbest bıraktığında onay kaydı tutulur; aynı kişi yeniden girerse otomatik karantinaya düşmez.",
      "Botlar, sunucu sahibi, yöneticiler ve jail yetkili rolleri muaftır.",
      ...(settings.quarantineSince ? [`**Kapsam başlangıcı:** <t:${Math.floor(settings.quarantineSince.getTime() / 1000)}:f>`] : []),
      "Etkinleştirme ve hesap yaşı değişiklikleri sonraki katılımlar için geçerlidir. Bot kapalıyken katılanlar açılışta kontrol edilir.",
      ...(!settings.ready || !settings.enabled ? ["**Jail kurulumunun hazır ve aktif olması gerekli.**"] : [])
    ].join("\n"))];
    controls = [row(button(s, "quarantine-toggle", active ? "Aktif" : settings.quarantineEnabled ? "Beklemede" : "Kapalı", active ? e.active : e.reject,
      active ? ButtonStyle.Success : ButtonStyle.Secondary, !settings.quarantineEnabled && (!settings.ready || !settings.enabled)),
      button(s, "quarantine-age", "Hesap Yaşı", e.edit)), footerRow(s)];
  } else if (s.view === "roles") {
    const target = s.roleTarget;
    const labels = { staff: "Yetkili Roller", base: "Üye Rolü", role: "Jail Rolü" };
    const currentRoles = await guild.roles.fetch();
    const selected = (target === "staff" ? settings.managerRoleIds : [target === "base" ? settings.baseRoleId : settings.roleId])
      .filter((id): id is string => !!id && id !== guild.id && !!currentRoles.get(id) && !currentRoles.get(id)!.managed);
    const options = [...currentRoles.values()].filter((role) => role.id !== guild.id && !role.managed)
      .sort((a, b) => b.comparePositionTo(a) || a.id.localeCompare(b.id))
      .map((role) => ({ label: clip(role.name, 100), value: role.id, description: `ID: ${role.id}` }));
    const page = selectionRows(s, options, selected, labels[target], target === "staff");
    body = [textDisplay([
      `## ${emojiMention(e.moderationUser)} Jail Rolleri`,
      `**${labels[target]}:** ${selected.map((id) => mention(id, true)).join(" ") || "Ayarlanmamış"}`,
      target === "staff" ? `**${selected.length}/25** yetkili rolü` : target === "base" ? "Jail rolü bu rolün üstüne oluşturulur." : "Seçilmezse otomatik oluşturulur. Rolün sunucu izinleri kapalı olmalı.",
      page.summary,
      ...(options.length ? [] : ["Seçilebilecek normal sunucu rolü bulunamadı."])
    ].join("\n"))];
    controls = [row(...(["staff", "base", "role"] as const).map((value) => button(s, `roles-${value}`, labels[value], e.moderationUser,
      value === target ? ButtonStyle.Primary : ButtonStyle.Secondary))), ...page.rows];
  } else if (s.view === "channels") {
    const target = s.channelTarget;
    const labels = { chat: "Jail Sohbet", log: "Jail Log" };
    const selected = target === "chat" ? settings.channelId : settings.logChannelId;
    const currentChannels = await guild.channels.fetch();
    const options = [...currentChannels.values()].filter((channel) => channel?.type === ChannelType.GuildText)
      .sort((a, b) => (a.parent?.position ?? -1) - (b.parent?.position ?? -1) || (a.parentId ?? "").localeCompare(b.parentId ?? "") || a.position - b.position || a.id.localeCompare(b.id))
      .map((channel) => ({ label: clip(channel.name, 100), value: channel.id,
        description: `${clip(channel.parent?.name ?? "Kategorisiz", 60)} • ID: ${channel.id}` }));
    const page = selectionRows(s, options, selected ? [selected] : [], labels[target]);
    body = [textDisplay([
      `## ${emojiMention(e.channel)} Jail Kanalları`,
      `**${labels[target]}:** ${mention(selected)}`,
      target === "chat" ? "Erişim: cezalı üyeler ve jail yetkilileri." : "Erişim: yalnızca jail yetkilileri.",
      page.summary,
      ...(options.length ? [] : ["Metin kanalı bulunamadı. Otomatik kurulum kanal oluşturabilir."])
    ].join("\n"))];
    controls = [row(...(["chat", "log"] as const).map((value) => button(s, `channels-${value}`, labels[value], e.channel,
      value === target ? ButtonStyle.Primary : ButtonStyle.Secondary))), ...page.rows];
  } else if (s.view === "reset") {
    accent = red;
    const plan = await getJailResetPlan(guild, settings);
    s.resetResources = plan.remove;
    const resources = [...plan.remove.map((resource) => ({ ...resource, remove: true })), ...plan.keep.map((resource) => ({ ...resource, remove: false }))];
    const pages = Math.max(1, Math.ceil(resources.length / 10));
    s.page = Math.max(0, Math.min(pages - 1, s.page));
    body = [textDisplay([
      `## ${emojiMention(e.reject)} Jail Sistemini Sıfırla`,
      `**${plan.remove.length}** kaynak silinecek • **${plan.keep.length}** kaynak korunacak`,
      "Ayarlar sıfırlanır. Silinen kanalların mesajları geri getirilemez. Ceza sicili korunur.",
      "Elle seçilen veya oluşturucusu doğrulanamayan rol/kanallar ve mevcut izinleri korunur.",
      ...(plan.legacyUnverified ? ["Bazı eski kaynakların oluşturucusu doğrulanamadı; bu kaynaklar silinmeyecek."] : []),
      ...(plan.activeCount ? [`**${plan.activeCount} aktif/bekleyen kayıt var.** Önce unjail işlemlerini tamamla.`] : []),
      ...(settings.resetPending ? ["Yarım kalan sıfırlamaya devam edilecek."] : [])
    ].join("\n"))];
    if (resources.length) body.push(textDisplay(resources.slice(s.page * 10, s.page * 10 + 10).map((resource) =>
      `● **${resource.remove ? "Silinecek" : "Korunacak"}:** ${resource.kind === "role" ? "Rol" : resource.kind === "category" ? "Kategori" : "Kanal"} ${mention(resource.id, resource.kind === "role")}`
    ).join("\n")));
    if (pages > 1) body.push(textDisplay(`Sayfa **${s.page + 1}/${pages}**`));
    controls = [row(
      button(s, "reset-confirm", "Sıfırlamayı Onayla", e.reject, ButtonStyle.Danger, plan.activeCount > 0),
      button(s, "main", "Vazgeç", e.list),
      ...(pages > 1 ? [button(s, "prev", "Önceki", e.list, ButtonStyle.Secondary, s.page === 0),
        button(s, "next", "Sonraki", e.list, ButtonStyle.Secondary, s.page === pages - 1)] : [])
    )];
  } else if (s.view === "setup") {
    const missing = [
      !settings.baseRoleId ? "Üye rolü" : "",
      !settings.managerRoleIds.length ? "Jail yetkili rolü" : ""
    ].filter(Boolean);
    body = [
      textDisplay([
        `## ${emojiMention(e.edit)} Jail Kurulumu`,
        `● Üye rolü: ${mention(settings.baseRoleId, true)} ${settings.baseRoleId ? "" : "(zorunlu)"}`,
        `● Yetkili roller: ${settings.managerRoleIds.map((id) => mention(id, true)).join(" ") || "Ayarlanmamış"} ${settings.managerRoleIds.length ? "" : "(zorunlu)"}`,
        `● Jail rolü: ${settings.roleId ? mention(settings.roleId, true) : "Jailed oluşturulacak"}`,
        `● Sohbet: ${settings.channelId ? mention(settings.channelId) : "jail-sohbet oluşturulacak"}`,
        `● Log: ${settings.logChannelId ? mention(settings.logChannelId) : "jail-log oluşturulacak"}`,
        "",
        ...(missing.length ? [`### ${emojiMention(emojiler.protection.warning)} Eksik Ayar`, `${missing.join(" ve ")} seçilmeden otomatik kurulum başlamaz.`] : []),
        "Jail ve üye rolleri normal sunucu rolü olmalı, entegrasyon/everyone rolü olmamalı ve bot rolünün altında bulunmalı.",
        "Üye rolü yönetici veya rol yönetme yetkisi taşımamalı.",
        "Tüm metin, ses ve kategori kanalları jail rolüne kapatılır.",
        "Jail sohbet ve log kanallarının mevcut erişim izinleri yeniden düzenlenir.",
        "Yeni Jail kategorisi kanal listesinin altında açılır. Tamamlandığında sistem aktif olur."
      ].join("\n"))
    ];
    controls = [row(button(s, "install", "Kurulumu Onayla", e.approve, ButtonStyle.Success), button(s, "main", "Vazgeç", e.reject, ButtonStyle.Secondary), button(s, "help", "Kullanım", e.list))];
  } else if (s.view === "active") {
    const entries = await jailEntriesForGuild(guild.id);
    const pages = Math.max(1, Math.ceil(entries.length / 5));
    s.page = Math.max(0, Math.min(pages - 1, s.page));
    body = [textDisplay(`## ${emojiMention(e.list)} Jail Kayıtları\n**${entries.length}** kayıt • Sayfa **${s.page + 1}/${pages}**`)];
    for (const entry of entries.slice(s.page * 5, s.page * 5 + 5)) body.push(separator(), textDisplay([
        `### <@${entry.userId}>`,
        `● Durum: ${entry.status === "active" ? "Aktif" : entry.status === "releasing" ? "Rol iadesi bekliyor" : "Uygulanıyor"}`,
        `Bitiş: ${entry.expiresAt ? `<t:${Math.floor(entry.expiresAt.getTime() / 1000)}:R>` : "Süresiz"}`,
        ...(entry.issue ? [`● Sorun: ${clip(clean(entry.issue), 500)}`] : [])].join("\n")));
    if (!entries.length) body.push(separator(), textDisplay("Aktif veya tamamlanmayı bekleyen jail kaydı yok."));
    controls = [row(button(s, "prev", "Önceki", e.list, ButtonStyle.Secondary, s.page === 0), button(s, "next", "Sonraki", e.list, ButtonStyle.Secondary, s.page === pages - 1)), footerRow(s)];
  } else if (s.view === "confirm" && s.input) {
    const input = s.input;
    const target = await guild.client.users.fetch(input.targetId).catch(() => null);
    const targetIcon = target?.displayAvatarURL({ size: 128 }) ?? icon;
    body = [section(thumbnail(targetIcon, "Hedef kullanıcı görseli"), textDisplay([
        `## ${emojiMention(emojiler.protection.shield)} ${s.command === "jail" ? "Jail Uygulansın mı?" : "Jail Kaldırılsın mı?"}`,
        `● Kullanıcı: <@${input.targetId}> • \`${input.targetId}\``,
        `● Sebep: ${clean(input.reason || (s.command === "jail" ? settings.reason : "Yetkili tarafından kaldırıldı"))}`,
        ...(s.command === "jail" ? [`● Süre: ${input.durationMs ? formatJailDuration(input.durationMs) : "Süresiz"}`, "● Mevcut roller kaydedilecek; jail boyunca erişimi kısıtlanacak."] : ["● Kayıtlı roller kontrol edilerek geri verilecek."])
      ].join("\n")))];
    controls = [row(button(s, "execute", "Onayla", e.approve, ButtonStyle.Success), button(s, "cancel", "Vazgeç", e.reject, ButtonStyle.Danger))];
  } else {
    body = [textDisplay(`## ${emojiMention(e.list)} Jail Kullanımı\n${jailUsage()}`)];
    controls = [footerRow(s)];
  }
  return v2Payload(actor, guild.name, accent, [...body, separator(), ...controls, moderationDmEntryRow(actor.id)]);
}

export async function handleJailComponent(interaction: JailInteraction): Promise<void> {
  const [, token, revision, action] = interaction.customId.split(":");
  const s = token ? sessions.get(token) : undefined;
  const deny = async (message: string) => {
    const payload = noticePayload(interaction.user, "Jail Paneli", message, red, MessageFlags.Ephemeral | componentsV2Flags);
    if (interaction.deferred || interaction.replied) await interaction.followUp(payload); else await interaction.reply(payload);
  };
  if (!s || s.expires < Date.now()) { await deny("Bu panelin süresi doldu. Komutu yeniden kullan."); return; }
  if (s.ownerId !== interaction.user.id || s.guildId !== interaction.guildId || s.channelId !== interaction.channelId
    || !interaction.message || s.messageId !== interaction.message.id) { await deny("Bu panel sana ait değil."); return; }
  if (s.busy || Number(revision) !== s.revision) { await deny("Panel güncellendi veya işlem sürüyor. Güncel kontrolleri kullan."); return; }
  if (action === "quarantine-age" && interaction.isButton() && s.view === "quarantine") {
    s.busy = true;
    try {
      const settings = await getJailSettings(s.guildId);
      await jailManager(interaction.guild!, interaction.user.id, settings, true);
      if (settings.resetPending || settings.revision !== s.settingsRevision) throw new Error("Ayarlar değişti. Paneli yenile.");
      await interaction.showModal(new ModalBuilder().setCustomId(idFor(s, "save-quarantine")).setTitle("Yeni Hesap Karantinası")
        .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("days")
          .setLabel("Minimum hesap yaşı (1-365 gün)").setStyle(TextInputStyle.Short).setRequired(true)
          .setValue(String(settings.quarantineDays)).setMinLength(1).setMaxLength(3))));
    } catch (error) { await deny(jailError(error)); }
    finally { s.busy = false; }
    return;
  }
  if (action === "texts" && interaction.isButton() && s.view === "main") {
    const settings = await getJailSettings(s.guildId);
    if (settings.resetPending) { await deny("Önce yarım kalan sıfırlamayı tamamla."); return; }
    const modal = new ModalBuilder().setCustomId(idFor(s, "save-texts")).setTitle("Jail Bildirim Ayarları");
    for (const [id, label, value, max, required] of [
      ["reason", "Varsayılan sebep", settings.reason, 512, true], ["notice", "Jail sohbet bildirimi", settings.notice, 1000, true],
      ["image", "Görsel / GIF HTTPS adresi (isteğe bağlı)", settings.imageUrl ?? "", 500, false]
    ] as const) modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder()
      .setCustomId(id).setLabel(label).setValue(value).setRequired(required).setMaxLength(max).setStyle(id === "notice" ? TextInputStyle.Paragraph : TextInputStyle.Short)));
    await interaction.showModal(modal);
    return;
  }
  s.busy = true;
  try {
    await interaction.deferUpdate();
    await interaction.editReply(noticePayload(interaction.user, "Jail Paneli Güncelleniyor", "Güncel roller, kanallar ve yetkiler kontrol ediliyor..."));
    const guild = interaction.guild!;
    const settings = await getJailSettings(guild.id);
    await jailManager(guild, interaction.user.id, settings, !s.command);
    if (settings.resetPending && !["reset", "reset-confirm", "main", "refresh", "prev", "next"].includes(action ?? "")) {
      throw new Error("Önce yarım kalan sıfırlamayı tamamla.");
    }
    if (settings.revision !== s.settingsRevision && action !== "refresh") {
      s.settingsRevision = settings.revision; s.view = s.command ? "confirm" : "main"; s.revision++;
      await interaction.editReply(await buildJailPanel(guild, interaction.user, s));
      await deny("Ayarlar başka bir panelden değişti. Güncel bilgileri kontrol edip tekrar dene.");
      return;
    }
    if (s.command) {
      if (!interaction.isButton() || s.view !== "confirm" || !["execute", "cancel"].includes(action ?? "")) throw new Error("Geçersiz onay işlemi.");
      if (action === "cancel") {
        sessions.delete(s.id);
        await interaction.editReply(noticePayload(interaction.user, "İşlem İptal Edildi", "Jail durumunda değişiklik yapılmadı."));
        return;
      }
      await interaction.editReply(noticePayload(interaction.user, "Jail İşlemi", "Roller ve kanal erişimleri kontrol ediliyor..."));
      if (s.command === "jail") {
        await applyJail(guild, interaction.user.id, s.input!, settings.revision);
        await interaction.editReply(noticePayload(interaction.user, `${emojiMention(emojiler.common.approve)} Jail Uygulandı`, `<@${s.input!.targetId}> jail alanına alındı. Önceki rolleri kaydedildi.`, green));
      } else {
        const result = await releaseJail(guild, interaction.user.id, s.input!.targetId, s.input!.reason);
        await interaction.editReply(noticePayload(interaction.user, "Jail Kaldırma", result.pending ? "Üye sunucuda değil. Ceza kaldırıldı; kayıtlı rolleri döndüğünde geri verilecek." : `<@${s.input!.targetId}> için jail kaldırıldı ve uygun roller geri verildi.`, green));
      }
      sessions.delete(s.id);
      return;
    }
    if (action === "reset-confirm") {
      if (!interaction.isButton() || s.view !== "reset" || !s.resetResources) throw new Error("Önce sıfırlama özetini açıp onayla.");
      const result = await resetJail(guild, interaction.user.id, s.resetResources, settings.revision, s.channelId, async (text) => {
        await interaction.editReply(noticePayload(interaction.user, "Jail Sıfırlanıyor", text)).catch(() => null);
      });
      sessions.delete(s.id);
      await interaction.editReply(noticePayload(interaction.user, `${emojiMention(emojiler.common.approve)} Jail Sıfırlandı`,
        `Jail ayarları sıfırlandı. **${result.remove.length}** kaynak temizlendi; **${result.keep.length}** kaynak korundu. Ceza sicili duruyor.\nYeni kurulum: \`${prefixUsage("jail-ayar")}\``, green));
      return;
    } else if (action === "install") {
      if (!interaction.isButton() || s.view !== "setup") throw new Error("Önce kurulum özetini açmalısın.");
      await interaction.editReply(noticePayload(interaction.user, "Jail Kuruluyor", "Rol ve kanal izinleri hazırlanıyor..."));
      await setupJail(guild, interaction.user.id, async (text) => {
        await interaction.editReply(noticePayload(interaction.user, "Jail Kuruluyor", text)).catch(() => null);
      }, settings.revision);
      s.view = "main";
    } else if (interaction.isStringSelectMenu() || interaction.isModalSubmit() || action === "toggle" || action === "quarantine-toggle") {
      await withJailLock(guild.id, async () => {
        const fresh = await getJailSettings(guild.id);
        if (fresh.revision !== settings.revision) throw new Error("Ayarlar değişti. Paneli yenile.");
        await jailManager(guild, interaction.user.id, fresh, true);
        const patch: Parameters<typeof saveJailSettings>[1] = {};
        const roleSelection = interaction.isStringSelectMenu() && s.view === "roles";
        const channelSelection = interaction.isStringSelectMenu() && s.view === "channels";
        if (interaction.isStringSelectMenu()) {
          const choices = action ? s.choices[action] : undefined;
          if (!choices || (!roleSelection && !channelSelection) || interaction.values.length > selectSize
            || new Set(interaction.values).size !== interaction.values.length || interaction.values.some((id) => !choices.includes(id))) {
            throw new Error("Yalnızca açık menüdeki seçenekleri kullanabilirsin. Liste değiştiyse paneli yenile.");
          }
        }
        if (roleSelection && interaction.isStringSelectMenu()) {
          const currentRoles = await guild.roles.fetch();
          const target = s.roleTarget;
          const roles = target === "staff"
            ? [...fresh.managerRoleIds.filter((id) => !s.choices[action!]!.includes(id) && id !== guild.id && currentRoles.has(id) && !currentRoles.get(id)!.managed), ...interaction.values]
            : interaction.values;
          if (roles.length > 25) throw new Error("En fazla 25 yetkili rolü seçebilirsin. Önce mevcut seçimlerden birini kaldır.");
          if (roles.some((id) => id === guild.id || !currentRoles.has(id) || currentRoles.get(id)!.managed)) throw new Error("Geçerli sunucu rolleri seçmelisin; everyone ve entegrasyon rolleri kullanılamaz.");
          if (target === "staff") {
            if (roles.includes(fresh.roleId ?? "") || roles.includes(fresh.baseRoleId ?? "")) throw new Error("Üye/jail rolü jail yetkilisi olarak seçilemez.");
            if (roles.length === fresh.managerRoleIds.length && roles.every((id) => fresh.managerRoleIds.includes(id))) return;
            patch.managerRoleIds = roles;
          } else {
            if (roles.length !== 1) throw new Error("Tek bir rol seçmelisin.");
            const role = currentRoles.get(roles[0]!);
            checkJailRole(role, await jailBot(guild));
            if (target === "base" && (role.permissions.has(P.Administrator) || role.permissions.has(P.ManageRoles))) throw new Error("Üye rolü yönetici veya rol yönetme yetkisi taşımamalı.");
            if (fresh.managerRoleIds.includes(role.id) || role.id === (target === "role" ? fresh.baseRoleId : fresh.roleId)) throw new Error("Jail, üye ve yetkili rolleri farklı olmalı.");
            if (target === "role" && role.permissions.bitfield !== 0n) throw new Error("Jail rolünün tüm sunucu izinleri kapalı olmalı.");
            if (role.id === (target === "role" ? fresh.roleId : fresh.baseRoleId)) return;
            if (target === "role") patch.roleId = role.id; else patch.baseRoleId = role.id;
          }
        } else if (channelSelection && interaction.isStringSelectMenu()) {
          if (interaction.values.length !== 1) throw new Error("Tek bir metin kanalı seçmelisin.");
          const channel = await guild.channels.fetch(interaction.values[0]!, { force: true });
          if (!channel || channel.type !== ChannelType.GuildText || channel.guild.id !== guild.id) throw new Error("Sunucudan bir metin kanalı seçmelisin.");
          if (channel.id === (s.channelTarget === "chat" ? fresh.logChannelId : fresh.channelId)) throw new Error("Sohbet ve log kanalları farklı olmalı.");
          if (channel.id === (s.channelTarget === "chat" ? fresh.channelId : fresh.logChannelId)) return;
          if (s.channelTarget === "chat") patch.channelId = channel.id; else patch.logChannelId = channel.id;
        } else if (interaction.isModalSubmit() && action === "save-quarantine" && s.view === "quarantine") {
          const value = interaction.fields.getTextInputValue("days").trim();
          if (!/^\d{1,3}$/.test(value) || Number(value) < 1 || Number(value) > 365) throw new Error("Hesap yaşı sınırı 1 ile 365 gün arasında tam sayı olmalı.");
          patch.quarantineDays = Number(value);
        } else if (action === "quarantine-toggle" && interaction.isButton() && s.view === "quarantine") {
          if (!fresh.quarantineEnabled && (!fresh.ready || !fresh.enabled)) throw new Error("Önce jail kurulumunu tamamla ve sistemi aktifleştir.");
          patch.quarantineEnabled = !fresh.quarantineEnabled;
        } else if (interaction.isModalSubmit()) {
          if (action !== "save-texts" || s.view !== "main") throw new Error("Geçersiz bildirim formu.");
          const reason = interaction.fields.getTextInputValue("reason").trim();
          const notice = interaction.fields.getTextInputValue("notice").trim();
          const image = interaction.fields.getTextInputValue("image").trim();
          if (!reason || reason.length > 512 || !notice || notice.length > 1000 || image.length > 500) throw new Error("Sebep ve bildirim metni boş bırakılamaz; uzunluk sınırlarını kontrol et.");
          if (image) {
            let url: URL;
            try { url = new URL(image); } catch { throw new Error("Geçerli bir HTTPS görsel bağlantısı gir."); }
            if (url.protocol !== "https:" || url.username || url.password) throw new Error("Görsel bağlantısı HTTPS olmalı.");
          }
          Object.assign(patch, { reason, notice, imageUrl: image || null });
        } else {
          if (action !== "toggle" || !interaction.isButton() || s.view !== "main" || !fresh.ready) throw new Error("Önce kurulumu tamamla ve güncel paneldeki kontrolleri kullan.");
          patch.enabled = !fresh.enabled;
        }
        const syncStaff = roleSelection && s.roleTarget === "staff" && fresh.ready;
        if ((roleSelection || channelSelection) && !syncStaff) {
          if ((await jailEntriesForGuild(guild.id)).length) throw new Error("Aktif veya rol iadesi bekleyen kayıtlar varken rol/kanal düzeni değiştirilemez. Önce bu kayıtları tamamla.");
          Object.assign(patch, { ready: false, enabled: false, issue: "Seçimler kaydedildi. Kurulumu çalıştırarak izinleri uygula." });
        }
        await interaction.editReply(noticePayload(interaction.user, "Ayarlar Güncelleniyor", "Seçimlerin kaydediliyor..."));
        const saved = await saveJailSettings(guild.id, patch);
        if (syncStaff) {
          try {
            const bot = await jailBot(guild);
            const channels = await guild.channels.fetch();
            for (const id of [saved.categoryId, saved.channelId, saved.logChannelId]) {
              const channel = id ? channels.get(id) : null;
              if (channel) await syncJailChannel(channel, saved, bot);
            }
          } catch (error) {
            await saveJailSettings(guild.id, { enabled: false, ready: false, issue: jailError(error) });
            throw error;
          }
        }
      });
    } else {
      if (!interaction.isButton()) throw new Error("Geçersiz panel işlemi.");
      if (["main", "roles", "channels", "setup", "active", "help", "reset", "quarantine"].includes(action ?? "")) { s.view = action as View; s.page = 0; }
      else if (s.view === "roles" && ["roles-staff", "roles-base", "roles-role"].includes(action ?? "")) {
        s.roleTarget = action!.slice(6) as RoleTarget; s.page = 0;
      } else if (s.view === "channels" && ["channels-chat", "channels-log"].includes(action ?? "")) {
        s.channelTarget = action!.slice(9) as ChannelTarget; s.page = 0;
      }
      else if (action === "prev" && ["active", "roles", "channels", "reset"].includes(s.view)) s.page--;
      else if (action === "next" && ["active", "roles", "channels", "reset"].includes(s.view)) s.page++;
      else if (action !== "refresh") throw new Error("Geçersiz panel işlemi.");
      if (s.view !== "roles" && s.view !== "channels") {
        await guild.roles.fetch();
        await guild.channels.fetch();
      }
    }
    s.revision++; s.settingsRevision = (await getJailSettings(guild.id)).revision;
    await interaction.editReply(await buildJailPanel(guild, interaction.user, s));
  } catch (error) {
    if (s.command) {
      sessions.delete(s.id);
      await interaction.editReply(noticePayload(interaction.user, "Jail İşlemi Tamamlanamadı", jailError(error), red)).catch(() => null);
    } else {
      s.view = "main"; s.revision++; s.settingsRevision = (await getJailSettings(s.guildId)).revision;
      await interaction.editReply(await buildJailPanel(interaction.guild!, interaction.user, s)).catch(() => null);
      await deny(jailError(error));
    }
  } finally { s.busy = false; }
}

setInterval(prune, 60_000).unref();

function formatJailDuration(ms: number): string {
  let remaining = Math.floor(ms / 1000);
  const parts: string[] = [];
  for (const [unit, size] of [["gün", 86400], ["saat", 3600], ["dakika", 60], ["saniye", 1]] as const) {
    const value = Math.floor(remaining / size);
    if (value) parts.push(`${value} ${unit}`);
    remaining %= size;
  }
  return parts.join(" ");
}
