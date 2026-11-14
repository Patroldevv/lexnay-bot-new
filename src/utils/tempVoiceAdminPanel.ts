import { ButtonStyle, ChannelType, ComponentType, MessageFlags, OverwriteType, PermissionFlagsBits as P, TextInputStyle, type ChatInputCommandInteraction, type Guild, type Interaction, type Message } from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { componentsV2Flags, container, textDisplay } from "./componentsV2.js";
import { isOwner } from "./ownerOnly.js";
import { listRooms, getTempVoiceSettings, saveTempVoiceSettings, TempVoiceInputError, maxHubs, maxRoleChoices, type TempVoicePatch } from "./tempVoiceStore.js";
import { logger } from "./logger.js";

type Source = ChatInputCommandInteraction | Message;
type View = "home" | "hubs" | "roles";
const prefix = "lexnay-tva:";
export const isTempVoiceAdminComponent = (id: string) => id.startsWith(prefix);

const onOff = (value: boolean) => (value ? "**Açık**" : "Kapalı");
const button = (action: string, label: string, style: ButtonStyle = ButtonStyle.Secondary) => ({ type: ComponentType.Button, custom_id: prefix + action, label, style });
const row = (...components: Record<string, unknown>[]) => ({ type: ComponentType.ActionRow, components });
const field = (id: string, label: string, value: string, max = 4) => ({ type: ComponentType.ActionRow, components: [{ type: ComponentType.TextInput, custom_id: id, label, style: TextInputStyle.Short, required: true, value, max_length: max }] });
const text = (content: string) => ({ flags: componentsV2Flags | MessageFlags.Ephemeral, components: [container(textDisplay(content))], allowedMentions: { parse: [] as never[] } });

export async function canManageTempVoice(guild: Guild, userId: string): Promise<boolean> {
  if (isOwner(userId) || userId === guild.ownerId) return true;
  const member = await guild.members.fetch(userId).catch(() => null);
  return Boolean(member?.permissions.has(P.Administrator) || member?.permissions.has(P.ManageGuild));
}

function permissionLines(guild: Guild): string {
  const me = guild.members.me;
  const need: [bigint, string][] = [[P.ManageChannels, "Kanalları Yönet"], [P.MoveMembers, "Üyeleri Taşı"], [P.ManageRoles, "Rolleri Yönet"]];
  return need.map(([bit, label]) => `${me?.permissions.has(bit) ? "✅" : "❌"} ${label}`).join(" · ");
}

export function render(guild: Guild, view: View) {
  const config = getTempVoiceSettings(guild.id);
  const rooms = listRooms(guild.id).length;
  const hubs = config.hubChannelIds.length ? config.hubChannelIds.map((id) => `<#${id}>`).join(" ") : "Seçilmedi";
  const warning = config.enabled && !config.hubChannelIds.length ? "\n⚠️ Sistem açık ama oluşturma kanalı seçilmedi; **Otomatik Kurulum** veya **Kanallar** ile ekleyin." : "";
  const body = view === "home"
    ? [
      `**Durum:** ${onOff(config.enabled)} · Aktif oda: **${rooms}** / ${config.maxRooms}`,
      `**Oluşturma kanalları:** ${hubs}\n**Kategori:** ${config.categoryId ? `<#${config.categoryId}>` : "Oluşturma kanalıyla aynı"}`,
      `**Oda adı:** \`${config.nameTemplate}\` *(değişkenler: {kullanici} {sunucu} {no})*\n**Varsayılan limit:** ${config.defaultLimit || "Sınırsız"} · **Oluşturma bekleme:** ${config.createCooldownSeconds} sn · **Sahip devri:** ${config.transferSeconds} sn`,
      `**Yönetici roller:** ${config.managerRoleIds.length ? config.managerRoleIds.map((id) => `<@&${id}>`).join(" ") : "Yok"}\n**Oluşturabilen roller:** ${config.creatorRoleIds.length ? config.creatorRoleIds.map((id) => `<@&${id}>`).join(" ") : "Herkes"}`,
      `**Oda kontrol paneli:** ${onOff(config.sendPanel)} · **Üye tercihlerini hatırla:** ${onOff(config.rememberPrefs)}`,
      `**Bot yetkileri:** ${permissionLines(guild)}${warning}`,
      "-# Üyeler oluşturma kanalına girince kendi odalarını alır. Oda içi komutlar: `l!oda` / `/oda`."
    ].join("\n\n")
    : view === "hubs"
      ? `Üyelerin girerek oda oluşturacağı **ses kanallarını** (en fazla ${maxHubs}) ve odaların açılacağı **kategoriyi** seçin. Kategori boş bırakılırsa oda, oluşturma kanalının kategorisinde açılır.`
      : `**Yönetici roller** her odayı yönetebilir (en fazla ${maxRoleChoices}). **Oluşturabilen roller** seçilirse yalnızca bu rollerdekiler oda açabilir; boşsa herkes açabilir.`;
  const controls = view === "home"
    ? [
      row(button("toggle", config.enabled ? "Sistemi Kapat" : "Sistemi Aç", config.enabled ? ButtonStyle.Danger : ButtonStyle.Success), button("setup", "Otomatik Kurulum", ButtonStyle.Primary), button("settings", "Oda Ayarları")),
      row(button("view-hubs", "Kanallar ve Kategori"), button("view-roles", "Roller"), button("panel-toggle", config.sendPanel ? "Odada Panel: Kapat" : "Odada Panel: Aç"), button("prefs-toggle", config.rememberPrefs ? "Tercihler: Kapat" : "Tercihler: Aç")),
      row(button("refresh", "Yenile"))
    ]
    : view === "hubs"
      ? [
        row({ type: ComponentType.ChannelSelect, custom_id: `${prefix}hubs`, placeholder: "Oluşturma kanalları (ses)", channel_types: [ChannelType.GuildVoice], min_values: 0, max_values: maxHubs, default_values: config.hubChannelIds.map((id) => ({ id, type: "channel" })) }),
        row({ type: ComponentType.ChannelSelect, custom_id: `${prefix}category`, placeholder: "Oda kategorisi", channel_types: [ChannelType.GuildCategory], min_values: 0, max_values: 1, default_values: config.categoryId ? [{ id: config.categoryId, type: "channel" }] : [] }),
        row(button("home", "Geri"))
      ]
      : [
        row({ type: ComponentType.RoleSelect, custom_id: `${prefix}managers`, placeholder: "Yönetici roller", min_values: 0, max_values: maxRoleChoices, default_values: config.managerRoleIds.map((id) => ({ id, type: "role" })) }),
        row({ type: ComponentType.RoleSelect, custom_id: `${prefix}creators`, placeholder: "Oluşturabilen roller (boş = herkes)", min_values: 0, max_values: maxRoleChoices, default_values: config.creatorRoleIds.map((id) => ({ id, type: "role" })) }),
        row(button("home", "Geri"))
      ];
  const title = view === "home" ? "Özel Oda Sistemi" : view === "hubs" ? "Özel Oda — Kanallar ve Kategori" : "Özel Oda — Roller";
  return { flags: componentsV2Flags, allowedMentions: { parse: [] as never[] }, components: [container(textDisplay(`## ${title}`), textDisplay(body), ...controls)] };
}

export async function showTempVoiceAdminPanel(source: Source): Promise<void> {
  const guild = source.guild;
  const user = "user" in source ? source.user : source.author;
  const respond = (payload: unknown) => source.reply(payload as never);
  if (!guild) { await respond(text("Bu komut yalnız sunucuda kullanılabilir.")); return; }
  if (!await canManageTempVoice(guild, user.id)) { await respond(text("Özel oda ayarları için **Sunucuyu Yönet** yetkisi gerekiyor.")); return; }
  await respond(render(guild, "home"));
}

/** Creates the category and the join-to-create channel, and turns the system on. */
async function autoSetup(guild: Guild): Promise<string> {
  const me = guild.members.me ?? await guild.members.fetchMe();
  if (!me.permissions.has([P.ManageChannels, P.MoveMembers, P.ManageRoles])) throw new TempVoiceInputError("Kurulum için botta Kanalları Yönet, Üyeleri Taşı ve Rolleri Yönet yetkisi olmalı.");
  const category = await guild.channels.create({ name: "Özel Odalar", type: ChannelType.GuildCategory, reason: "Özel oda otomatik kurulumu" });
  const hub = await guild.channels.create({
    name: "Oda Oluştur", type: ChannelType.GuildVoice, parent: category.id, reason: "Özel oda otomatik kurulumu",
    permissionOverwrites: [{ id: guild.id, type: OverwriteType.Role, deny: [P.Speak] }, { id: me.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.Connect, P.ManageChannels, P.MoveMembers] }]
  });
  const current = getTempVoiceSettings(guild.id);
  saveTempVoiceSettings(guild.id, { enabled: true, hubChannelIds: [...new Set([...current.hubChannelIds, hub.id])].slice(-maxHubs), categoryId: category.id });
  return `Kurulum tamamlandı: ${hub} kanalına giren üye kendi odasını alır.`;
}

export async function handleTempVoiceAdminComponent(interaction: Interaction, _client: LexnayClient): Promise<void> {
  if (!interaction.isMessageComponent() && !interaction.isModalSubmit()) return;
  const guild = interaction.guild;
  const action = interaction.customId.slice(prefix.length);
  const reject = (content: string) => (interaction.replied || interaction.deferred ? interaction.followUp(text(content) as never) : interaction.reply(text(content) as never));
  if (!guild) return;
  try {
    if (!await canManageTempVoice(guild, interaction.user.id)) { await reject("Bu işlem için **Sunucuyu Yönet** yetkisi gerekiyor."); return; }
    const config = getTempVoiceSettings(guild.id);
    const save = (patch: TempVoicePatch) => saveTempVoiceSettings(guild.id, patch);
    let view: View = "home";

    if (interaction.isModalSubmit()) {
      const value = (key: string) => interaction.fields.getTextInputValue(key).trim();
      const whole = (key: string) => { const raw = value(key); if (!/^\d+$/.test(raw)) throw new TempVoiceInputError("Sayı alanlarına yalnızca tam sayı yazın."); return Number(raw); };
      if (action !== "settings-submit") { await reject("Geçersiz form."); return; }
      save({ nameTemplate: value("nameTemplate"), defaultLimit: whole("defaultLimit"), maxRooms: whole("maxRooms"), createCooldownSeconds: whole("createCooldownSeconds"), transferSeconds: whole("transferSeconds") });
    } else if (interaction.isChannelSelectMenu()) {
      view = "hubs";
      const channels = interaction.values.map((id) => guild.channels.cache.get(id));
      if (action === "hubs") {
        if (channels.some((channel) => !channel || channel.type !== ChannelType.GuildVoice)) throw new TempVoiceInputError("Yalnızca ses kanalları seçilebilir.");
        save({ hubChannelIds: interaction.values });
      } else if (action === "category") {
        if (channels.some((channel) => !channel || channel.type !== ChannelType.GuildCategory)) throw new TempVoiceInputError("Yalnızca kategori seçilebilir.");
        save({ categoryId: interaction.values[0] ?? null });
      } else { await reject("Geçersiz seçim."); return; }
    } else if (interaction.isRoleSelectMenu()) {
      view = "roles";
      if (interaction.values.includes(guild.id)) throw new TempVoiceInputError("@everyone seçilemez.");
      if (action === "managers") save({ managerRoleIds: interaction.values });
      else if (action === "creators") save({ creatorRoleIds: interaction.values });
      else { await reject("Geçersiz seçim."); return; }
    } else if (interaction.isButton()) {
      if (action === "settings") {
        await interaction.showModal({ custom_id: `${prefix}settings-submit`, title: "Özel Oda Ayarları", components: [
          field("nameTemplate", "Oda adı ({kullanici} {sunucu} {no})", config.nameTemplate, 60), field("defaultLimit", "Varsayılan limit (0–99, 0 = sınırsız)", String(config.defaultLimit), 2),
          field("maxRooms", "Toplam oda sınırı (1–200)", String(config.maxRooms), 3), field("createCooldownSeconds", "Oluşturma bekleme süresi, sn (0–600)", String(config.createCooldownSeconds), 3),
          field("transferSeconds", "Sahip yokken devir süresi, sn (5–600)", String(config.transferSeconds), 3)] } as never);
        return;
      }
      if (action === "view-hubs") view = "hubs";
      else if (action === "view-roles") view = "roles";
      else if (action === "toggle") {
        if (!config.enabled && !config.hubChannelIds.length) throw new TempVoiceInputError("Önce bir oluşturma kanalı seçin veya Otomatik Kurulum'u kullanın.");
        save({ enabled: !config.enabled });
      } else if (action === "panel-toggle") save({ sendPanel: !config.sendPanel });
      else if (action === "prefs-toggle") save({ rememberPrefs: !config.rememberPrefs });
      else if (action === "setup") {
        await interaction.deferUpdate();
        const message = await autoSetup(guild);
        await interaction.editReply(render(guild, "home") as never);
        await interaction.followUp(text(message) as never);
        return;
      } else if (action !== "refresh" && action !== "home") { await reject("Geçersiz işlem."); return; }
    }
    const payload = render(guild, view);
    if (interaction.isModalSubmit()) { if (interaction.isFromMessage()) await interaction.update(payload as never); else await reject("Ayarlar kaydedildi."); }
    else await interaction.update(payload as never);
  } catch (error) {
    if (error instanceof TempVoiceInputError) { await reject(error.message).catch(() => null); return; }
    logger.error("Özel oda ayar paneli işlenemedi.", error);
    await reject("İşlem tamamlanamadı. Botun yetkilerini kontrol edip tekrar deneyin.").catch(() => null);
  }
}
