import { clip } from "./text.js";
import { createRankCard } from "./rankCard.js";
import { levelThreshold } from "./levelCurve.js";
import { logger } from "./logger.js";
import { randomBytes } from "node:crypto";
import { MessageFlags, PermissionFlagsBits as P, ChannelType, type ChatInputCommandInteraction, type Message, type Interaction, type Guild, type GuildMember } from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { componentsV2Flags, container, textDisplay, section, thumbnail } from "./componentsV2.js";
import { emojiler, emojiMention, emojiObject, type LexnayEmoji } from "../emojiler.js";
import { getLevelSettings, saveLevelSettings, getLevelProfile, getLevelLeaderboard, getLevelRewards, saveLevelReward, adjustLevelXp, resetLevelProfile, syncLevelRewards, setLevelMemberPresent } from "./levelService.js";

type Source = ChatInputCommandInteraction | Message;
type PickerView = "rules" | "home" | "channels" | "roles" | "managers" | "announce" | "rewards" | "rewardRoles";
type Choice = { id: string; name: string };
type Session = { channelId?: string; view?: PickerView; selectionPage?: number; choices?: Choice[]; shown?: string[][]; rewardLevel?: number; owner: string; guild: string; message: string; expires: number; revision: number; kind: "rank" | "top" | "settings" | "confirm"; target: string; page: number; busy: boolean; pending?: { action: string; amount: number; reason: string }; snapshot?: string };
const sessions = new Map<string, Session>();
const icon = (key: keyof typeof emojiler.common) => emojiMention(emojiler.common[key]);
const cid = (token: string, s: Session, action: string) => `lexnay-level:${token}:${s.revision}:${action}`;
const buttonIcons: Record<string, LexnayEmoji> = {
  refresh: emojiler.common.refresh,
  "picker-refresh": emojiler.common.refresh,
  top: emojiler.common.list,
  prev: emojiler.common.list,
  next: emojiler.common.list,
  "picker-prev": emojiler.common.list,
  "picker-next": emojiler.common.list,
  confirm: emojiler.common.approve,
  cancel: emojiler.common.deny,
  toggle: emojiler.common.active,
  rules: emojiler.common.edit,
  "text-rules": emojiler.common.message,
  "voice-rules": emojiler.protection.system,
  "curve-rules": emojiler.common.edit,
  "notice-rules": emojiler.common.message,
  voice: emojiler.protection.system,
  include: emojiler.common.approve,
  rewards: emojiler.giveaway.gift,
  stack: emojiler.common.list,
  announce: emojiler.common.message,
  channels: emojiler.common.channel,
  roles: emojiler.common.user,
  managers: emojiler.protection.shield,
  "reward-add": emojiler.common.approve,
  "reward-delete": emojiler.common.warning,
  "announce-clear": emojiler.common.reject,
  home: emojiler.bot.icon
};
const button = (id: string, label: string, style = 2, disabled = false, customIcon?: LexnayEmoji) => ({
  type: 2, custom_id: id, label, style, disabled,
  emoji: emojiObject(customIcon ?? buttonIcons[id.split(":").at(-1)!] ?? emojiler.common.list)
});
const row = (...components: Record<string, unknown>[]) => ({ type: 1, components });
export const isLevelComponent = (id: string) => id.startsWith("lexnay-level:");
export const levelPayload = (title: string, text: string, controls: Record<string, unknown>[] = []) => ({ flags: componentsV2Flags, components: [container(textDisplay(`## ${icon("list")} ${title}`), textDisplay(text), ...controls)], allowedMentions: { parse: [] } });
export async function canManageLevels(guild: Guild, userId: string) {
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return false;
  const settings = await getLevelSettings(guild.id);
  return member.id === guild.ownerId || member.permissions.has(P.ManageGuild) || settings.managerRoleIds.some(id => member.roles.cache.has(id));
}
type LevelMessagePayload = ReturnType<typeof levelPayload> & { files?: { attachment: Buffer; name: string }[] };
async function render(guild: Guild, token: string, s: Session): Promise<LevelMessagePayload> {
  const id = (action: string) => cid(token, s, action);
  if (s.kind === "rank") {
    const member = await guild.members.fetch(s.target).catch(() => null);
    if (!member || member.user.bot) return levelPayload("Rank", "Bu kullanıcı sunucuda bulunamadı veya bir bot hesabıdır.");
    const profile = await getLevelProfile(guild.id, s.target);
    const settings = await getLevelSettings(guild.id);
    const start = levelThreshold(profile.level, settings.levelBase, settings.levelGrowth), next = levelThreshold(profile.level + 1, settings.levelBase, settings.levelGrowth);
    const progress = Math.max(0, Math.min(10, Math.floor((profile.totalXp - start) / (next - start) * 10)));
    const payload: LevelMessagePayload = levelPayload("Seviye Profili", `**${member.displayName.replace(/[@*_`~]/g, "")}**\nSeviye: **${profile.level}** | Sıra: **${profile.rank}** | Toplam XP: **${profile.totalXp}**\nMetin XP: ${profile.textXp} | Ses XP: ${profile.voiceXp}\nİlerleme: [${"=".repeat(progress)}${"-".repeat(10 - progress)}]\nSonraki seviyeye: **${Math.max(0, next - profile.totalXp)} XP**`, [row(button(id("refresh"), "Yenile"), button(id("top"), "Sıralama"))]);
    payload.components[0] = container(section(thumbnail(member.user.displayAvatarURL(), "Üye avatarı"), textDisplay(`## ${icon("user")} Seviye Profili`)), ...((payload.components[0]!.components as Record<string, unknown>[]).slice(1)));
    try {
      if (s.channelId) {
        const channel = await guild.channels.fetch(s.channelId).catch(() => null);
        const me = guild.members.me ?? await guild.members.fetchMe();
        if (!channel || !("permissionsFor" in channel) || !channel.permissionsFor(me)?.has(P.AttachFiles)) return payload;
      }
      const card = await createRankCard({
        displayName: member.displayName, username: member.user.username, guildName: guild.name,
        level: profile.level, rank: profile.rank, textXp: profile.textXp, voiceXp: profile.voiceXp,
        totalXp: profile.totalXp, levelBase: settings.levelBase, levelGrowth: settings.levelGrowth
      }, member.user.displayAvatarURL({ extension: "png", size: 256, forceStatic: true }));
      const name = `rank-${token}-${s.revision}.png`;
      payload.files = [{ attachment: card, name }];
      payload.components = [container(
        textDisplay(`## ${icon("user")} Seviye Profili`),
        { type: 12, items: [{ media: { url: `attachment://${name}` }, description: `Seviye ${profile.level}, sunucu sırası ${profile.rank}, toplam ${profile.totalXp} XP. Sonraki seviyeye ${Math.max(0, next-profile.totalXp)} XP.` }] },
        row(button(id("refresh"), "Yenile"), button(id("top"), "Sıralama"))
      )];
    } catch (error) {
      logger.warn(`Rank görseli oluşturulamadı; metinli profil gösteriliyor: ${error instanceof Error ? error.message : String(error)}`);
    }
    return payload;
  }
  if (s.kind === "top") {
    let result = await getLevelLeaderboard(guild.id, s.page);
    const members = new Map<string, GuildMember>();
    for (let attempt = 0; attempt < 10; attempt++) {
      let removed = false;
      for (const profile of result.entries) {
        try {
          const member = await guild.members.fetch(profile.userId);
          if (member.user.bot) { setLevelMemberPresent(guild.id, profile.userId, false); removed = true; }
          else members.set(profile.userId, member);
        } catch (error) {
          if ((error as {code?:number}).code === 10007) { setLevelMemberPresent(guild.id, profile.userId, false); removed = true; }
        }
      }
      if (!removed) break;
      result = await getLevelLeaderboard(guild.id, result.page);
    }
    s.page = result.page;
    const lines: string[] = [];
    for (const [index, profile] of result.entries.entries()) {
      const member = members.get(profile.userId);
      if (!member) continue;
      lines.push(`**${s.page * 10 + index + 1}.** ${member.displayName.replace(/[@*_`~]/g, "")} — Seviye ${profile.level} | ${profile.totalXp} XP`);
    }
    return levelPayload("Sunucu Sıralaması", `${lines.join("\n") || "Bu sayfada gösterilecek üye yok."}\n\nSayfa ${s.page + 1} / ${Math.max(1, Math.ceil(result.total / 10))}`, [row(button(id("prev"), "Önceki", 2, s.page <= 0), button(id("refresh"), "Yenile"), button(id("next"), "Sonraki", 2, (s.page + 1) * 10 >= result.total))]);
  }
  if (s.kind === "confirm") return levelPayload("XP İşlemini Onayla", `Hedef: <@${s.target}>\nİşlem: **${s.pending!.action}**\nMiktar: **${s.pending!.amount} XP**\nSebep: ${s.pending!.reason.replace(/[@*_`~]/g, "")}\nBu işlem profil ve ödül rollerini günceller.`, [row(button(id("confirm"), "Onayla", 4), button(id("cancel"), "Vazgeç"))]);
  const settings = await getLevelSettings(guild.id);
  s.snapshot = JSON.stringify(settings);
  const rewards = await getLevelRewards(guild.id);
  if (s.view === "rules") return levelPayload("XP ve Bildirim Ayarları", [
    `**Mesaj XP**: uygun mesaj başına ${settings.textMin}–${settings.textMax} XP. Aynı üye ${settings.textCooldown} saniyede bir kazanabilir.`,
    `**Ses XP**: dakikada ${settings.voiceRate} XP; günde en fazla ${settings.voiceDailyMinutes} dakika sayılır. Kanalda en az ${settings.voiceMinMembers} kişi olmalı.`,
    `**Seviye zorluğu**: ${settings.levelBase} × seviye + ${settings.levelGrowth} × seviye² toplam XP. Değerleri artırmak seviye atlamayı zorlaştırır; mevcut XP değişmez, üyelerin seviyeleri yeni kurala göre hesaplanır.`,
    `**Bildirim metni**: ${settings.announceTemplate}`,
    `Değiştirmek istediğiniz bölümü seçin. Her kutuya tek değer yazılır.`
  ].join("\n\n"), [
    row(button(id("text-rules"), "Mesaj XP Ayarları"), button(id("voice-rules"), "Ses XP Ayarları")),
    row(button(id("curve-rules"), "Seviye Zorluğu"), button(id("notice-rules"), "Bildirim Metni")),
    row(button(id("home"), "Ana Panele Dön"))
  ]);
  if (s.view && s.view !== "home") return renderPicker(guild, token, s);
  return levelPayload("Seviye Yönetimi", `Durum: **${settings.enabled ? "Aktif" : "Kapalı"}**\nMesaj: ${settings.textMin}–${settings.textMax} XP / ${settings.textCooldown} saniye\nSes: ${settings.voiceEnabled ? "Aktif" : "Kapalı"} | ${settings.voiceRate} XP/dakika | ${settings.voiceDailyMinutes} dakika/gün\nSes XP seviyeye ${settings.includeVoice ? "dahil" : "dahil değil"}.\nÖdül modu: ${settings.stackRewards ? "Birikimli" : "En yüksek rol"}\nBildirim kanalı: ${settings.announceChannelId ? `<#${settings.announceChannelId}>` : "Kapalı"}\nMuaf kanallar: ${settings.excludedChannelIds.length} | Muaf roller: ${settings.excludedRoleIds.length}\n\n**Rol Ödülleri**\n${rewards.slice(0, 12).map(r => `Seviye ${r.level}: <@&${r.roleId}>`).join("\n") || "Henüz ayarlanmadı."}`, [
    row(button(id("toggle"), settings.enabled ? "Sistemi Kapat" : "Sistemi Aç", 1, false, settings.enabled ? emojiler.common.reject : emojiler.common.active), button(id("rules"), "XP Kuralları"), button(id("voice"), "Ses Aç/Kapat"), button(id("include"), "Ses XP Dahil/Çıkar")),
    row(button(id("rewards"), "Ödül Rolleri"), button(id("stack"), "Ödül Modu"), button(id("refresh"), "Yenile")),
    row(button(id("announce"), "Level-up Bildirim Kanalı"), button(id("channels"), "XP Hariç Kanallar")),
    row(button(id("roles"), "XP Hariç Roller"), button(id("managers"), "Seviye Yönetici Rolleri"))
  ]);
}
const dangerousPermissions = [P.Administrator, P.ManageGuild, P.ManageRoles, P.BanMembers, P.KickMembers, P.ManageChannels, P.ManageWebhooks, P.ModerateMembers];
async function loadChoices(guild: Guild, s: Session): Promise<void> {
  if (s.view === "rewards") {
    const rewards = await getLevelRewards(guild.id);
    const roles = await guild.roles.fetch();
    s.choices = rewards.map(reward => ({ id: String(reward.level), name: `Seviye ${reward.level}: ${roles.get(reward.roleId)?.name ?? "Silinmiş rol"}` }));
  } else if (s.view === "channels" || s.view === "announce") {
    const channels = await guild.channels.fetch();
    s.choices = [...channels.values()].filter(channel => channel && (s.view === "announce" ? channel.type === ChannelType.GuildText : [ChannelType.GuildText, ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.GuildForum, ChannelType.GuildStageVoice, ChannelType.GuildAnnouncement].includes(channel.type)))
      .sort((a, b) => a!.position - b!.position || a!.id.localeCompare(b!.id)).map(channel => ({ id: channel!.id, name: channel!.name }));
  } else {
    const roles = await guild.roles.fetch();
    const me = s.view === "rewardRoles" ? (guild.members.me ?? await guild.members.fetchMe()) : null;
    s.choices = [...roles.values()].filter(role => role.id !== guild.id && (!me || (!role.managed && role.position < me.roles.highest.position && !role.permissions.any(dangerousPermissions))))
      .sort((a, b) => b.position - a.position || a.id.localeCompare(b.id)).map(role => ({ id: role.id, name: role.name }));
  }
}
async function renderPicker(guild: Guild, token: string, s: Session) {
  const id = (action: string) => cid(token, s, action);
  if (!s.choices) await loadChoices(guild, s);
  const choices = s.choices!;
  const pages = Math.max(1, Math.ceil(choices.length / 60));
  s.selectionPage = Math.max(0, Math.min(s.selectionPage ?? 0, pages - 1));
  const page = choices.slice(s.selectionPage * 60, s.selectionPage * 60 + 60);
  s.shown = [];
  const settings = await getLevelSettings(guild.id);
  const rewards = await getLevelRewards(guild.id);
  const view = s.view!;
  const titles: Record<string, string> = { channels: "XP Hariç Kanallar", roles: "XP Hariç Roller", managers: "Seviye Yönetici Rolleri", announce: "Level-up Bildirim Kanalı", rewards: "Ödül Rolleri", rewardRoles: `Seviye ${s.rewardLevel} İçin Ödül Rolü` };
  const multi = ["channels", "roles", "managers"].includes(view);
  const selected = view === "channels" ? settings.excludedChannelIds : view === "roles" ? settings.excludedRoleIds : view === "managers" ? settings.managerRoleIds : view === "announce" ? (settings.announceChannelId ? [settings.announceChannelId] : []) : view === "rewardRoles" ? rewards.filter(r => r.level === s.rewardLevel).map(r => r.roleId) : [];
  const controls: Record<string, unknown>[] = [];
  for (let group = 0; group < 4; group++) {
    const options = page.slice(group * 15, group * 15 + 15);
    if (!options.length) break;
    s.shown.push(options.map(choice => choice.id));
    const first = s.selectionPage * 60 + group * 15 + 1;
    controls.push(row({ type: 3, custom_id: id(`choose-${group}`), placeholder: `${first}–${first + options.length - 1}: ${view === "rewards" ? "Düzenlenecek ödülü seçin" : "Seçimleri düzenleyin"}`, min_values: multi ? 0 : 1, max_values: multi ? options.length : 1,
      options: options.map(choice => ({ label: clip(choice.name, 100), value: choice.id, description: view === "rewards" ? "Rolü değiştir veya ödülü kaldır" : `ID: ${choice.id}`, default: selected.includes(choice.id) })) }));
  }
  controls.push(row(button(id("picker-prev"), "Önceki", 2, s.selectionPage === 0), button(id("picker-refresh"), "Listeyi Yenile"), button(id("picker-next"), "Sonraki", 2, s.selectionPage === pages - 1)));
  if (view === "rewards") controls.push(row(button(id("reward-add"), "Ödül Ekle")));
  if (view === "rewardRoles") controls.push(row(button(id("reward-delete"), "Bu Seviye Ödülünü Kaldır", 4), button(id("rewards"), "Ödüllere Dön")));
  if (view === "announce") controls.push(row(button(id("announce-clear"), "Bildirimi Kapat", 4)));
  controls.push(row(button(id("home"), "Ana Panele Dön")));
  return levelPayload(titles[view]!, `Sayfa **${s.selectionPage + 1}/${pages}** | Toplam **${choices.length}** seçenek.\n${multi ? `Toplam seçili: **${selected.length}/100**. Diğer menü ve sayfalardaki seçimler korunur. Bir menüdeki tüm işaretleri kaldırmak yalnız o menüyü temizler.` : view === "announce" ? `Mevcut kanal: ${settings.announceChannelId ? `<#${settings.announceChannelId}>` : "Kapalı"}. Kanalı seçtiğinizde kaydedilir.` : view === "rewardRoles" ? "Rolü listeden seçtiğinizde ödül kaydedilir. Mevcut ödülü değiştirebilir veya kaldırabilirsiniz." : "Bir ödülü seçerek rolünü değiştirin veya kaldırın; yeni ödül için yalnız seviye numarasını girin."}\n${page.length ? "" : "Listelenecek seçenek bulunamadı."}`, controls);
}
async function open(source: Source, kind: Session["kind"], target = "", page = 0, pending?: Session["pending"]) {
  if ("user" in source && !source.deferred && !source.replied) await source.deferReply();
  const respond = (payload: unknown) => "user" in source && source.deferred ? source.editReply(payload as never) : source.reply(payload as never);
  const guild = source.guild;
  if (!guild) { await respond(levelPayload("Seviye", "Bu komut yalnız sunucuda kullanılabilir.") as never); return; }
  const owner = "user" in source ? source.user.id : source.author.id;
  if ((kind === "settings" || kind === "confirm") && !await canManageLevels(guild, owner)) { await respond(levelPayload("Yetki Gerekli", "Sunucuyu Yönet veya seviye yöneticisi rolü gereklidir.") as never); return; }
  for (const [key, value] of sessions) if (value.expires < Date.now()) sessions.delete(key);
  if (sessions.size >= 1000) sessions.delete(sessions.keys().next().value!);
  const token = randomBytes(8).toString("hex");
  const s: Session = { ...(source.channelId ? { channelId: source.channelId } : {}), owner, guild: guild.id, message: "", expires: Date.now() + 600_000, revision: 0, kind, target: target || owner, page: Math.max(0, Math.floor(page)), busy: false, ...(pending ? { pending } : {}) };
  const payload = await render(guild, token, s);
  const result = await respond(payload as never);
  s.message = "user" in source ? (await source.fetchReply()).id : (result as Message).id;
  sessions.set(token, s);
}
export const showLevelRank = (source: Source, target?: string) => open(source, "rank", target);
export const showLevelTop = (source: Source, page = 0) => open(source, "top", "", page);
export const showLevelSettings = (source: Source) => open(source, "settings");
export async function confirmLevelAdjustment(source: Source, target: string, action: string, amount: number, reason: string) {
  if (!["xp-ver", "xp-al", "sıfırla"].includes(action) || !Number.isSafeInteger(amount) || amount < 0 || amount > 1_000_000) { await source.reply(levelPayload("Geçersiz İşlem", "XP miktarı 0–1.000.000 arası tam sayı olmalıdır.") as never); return; }
  const member = source.guild ? await source.guild.members.fetch(target).catch(() => null) : null;
  if (!member || member.user.bot) { await source.reply(levelPayload("Geçersiz Hedef", "Hedef sunucudaki bir insan üye olmalıdır. Botlara XP işlemi uygulanamaz.") as never); return; }
  await open(source, "confirm", target, 0, { action, amount, reason: clip(reason, 300) });
}
const input = (id: string, label: string, value = "") => ({ type: 1, components: [{ type: 4, custom_id: id, label, style: id === "notice" ? 2 : 1, required: true, value, max_length: id === "notice" ? 1000 : 100 }] });
export async function handleLevelComponent(interaction: Interaction, _client: LexnayClient) {
  if (!interaction.isMessageComponent() && !interaction.isModalSubmit()) return;
  const [, token, revision, action] = interaction.customId.split(":");
  const s = sessions.get(token || "");
  const reject = async (text: string) => { await interaction.reply({ ...levelPayload("Seviye Paneli", text), flags: componentsV2Flags | MessageFlags.Ephemeral } as never); };
  if (!s || s.owner !== interaction.user.id || s.guild !== interaction.guildId || s.message !== interaction.message?.id || s.revision !== Number(revision) || s.expires < Date.now() || s.busy) { await reject("Panel size ait değil, güncelliğini yitirdi veya işlemi devam ediyor. Komutu tekrar açın."); return; }
  const guild = interaction.guild!;
  const save = (patch: Parameters<typeof saveLevelSettings>[1]) => saveLevelSettings(guild.id, patch, interaction.user.id, s.snapshot ? JSON.parse(s.snapshot).revision : undefined);
  s.busy = true;
  try {
    if ((s.kind === "settings" || s.kind === "confirm") && !await canManageLevels(guild, interaction.user.id)) { await reject("Bu işlem için güncel yönetim yetkiniz bulunmuyor."); return; }
    if (s.kind === "settings" && !["refresh", "picker-refresh", "home"].includes(action!) && s.snapshot !== JSON.stringify(await getLevelSettings(guild.id))) { await reject("Ayarlar başka bir panelden değişti. Önce Yenile düğmesine basın."); return; }
    if (interaction.isButton() && ["text-rules", "voice-rules", "curve-rules", "notice-rules", "reward-add"].includes(action!)) {
      const current = await getLevelSettings(guild.id);
      const forms: Record<string, { title: string; components: ReturnType<typeof input>[] }> = {
        "text-rules": { title: "Mesaj XP Ayarları", components: [input("textMin", "Mesaj başına en az XP (1–1000)", String(current.textMin)), input("textMax", "Mesaj başına en fazla XP (1–1000)", String(current.textMax)), input("textCooldown", "XP kazanma aralığı (saniye, 5–86400)", String(current.textCooldown))] },
        "voice-rules": { title: "Ses XP Ayarları", components: [input("voiceRate", "Dakikada kazanılan XP (1–1000)", String(current.voiceRate)), input("voiceDailyMinutes", "Günlük sayılacak süre (dakika, 1–1440)", String(current.voiceDailyMinutes)), input("voiceMinMembers", "Kanalda en az kaç kişi olmalı (1–99)", String(current.voiceMinMembers))] },
        "curve-rules": { title: "Seviye Zorluğu", components: [input("levelBase", "Temel XP katsayısı (1–10000)", String(current.levelBase)), input("levelGrowth", "Seviye artış katsayısı (1–10000)", String(current.levelGrowth))] },
        "notice-rules": { title: "Seviye Atlama Bildirimi", components: [input("notice", "Bildirim metni: {user}, {level}, {guild}", current.announceTemplate)] },
        "reward-add": { title: "Rol Ödülü", components: [input("level", "Ödülün verileceği seviye (1–10000)")] }
      };
      await interaction.showModal({ custom_id: cid(token!, s, `${action}-submit`), ...forms[action!] } as never); return;
    }
    if (interaction.isModalSubmit()) {
      if (["text-rules-submit", "voice-rules-submit", "curve-rules-submit"].includes(action!)) {
        const definitions: Record<string, [string, number, number][]> = {
          "text-rules-submit": [["textMin", 1, 1000], ["textMax", 1, 1000], ["textCooldown", 5, 86400]],
          "voice-rules-submit": [["voiceRate", 1, 1000], ["voiceDailyMinutes", 1, 1440], ["voiceMinMembers", 1, 99]],
          "curve-rules-submit": [["levelBase", 1, 10000], ["levelGrowth", 1, 10000]]
        };
        const patch: Record<string, number> = {};
        for (const [key, min, max] of definitions[action!]!) {
          const raw = interaction.fields.getTextInputValue(key).trim();
          const value = Number(raw);
          if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max) { await reject(`Her kutuya etikette belirtilen aralıkta tek bir tam sayı yazın (${min}–${max}).`); return; }
          patch[key] = value;
        }
        if (patch.textMin !== undefined && patch.textMin > patch.textMax!) { await reject("En az XP, en fazla XP değerinden büyük olamaz."); return; }
        await save(patch);
      } else if (action === "notice-rules-submit") {
        const notice = interaction.fields.getTextInputValue("notice").trim();
        if (!notice) { await reject("Bildirim metni boş bırakılamaz."); return; }
        await save({ announceTemplate: notice });
      } else if (action === "reward-add-submit") {
        const level = Number(interaction.fields.getTextInputValue("level"));
        if (!Number.isSafeInteger(level) || level < 1 || level > 10000) { await reject("Seviye 1–10000 arasında tam sayı olmalıdır."); return; }
        s.rewardLevel = level; s.view = "rewardRoles"; s.selectionPage = 0; delete s.choices;
      } else { await reject("Geçersiz form."); return; }
      s.revision++;
      if (interaction.isFromMessage()) await interaction.update(await render(guild, token!, s) as never);
      else await reject("Formun bağlı olduğu mesaj bulunamadı."); return;
    }
    await interaction.deferUpdate();
    if (s.kind === "confirm") {
      // A confirmation is consumed before any database/API side effect.
      sessions.delete(token!);
      let roleIssue = false;
      if (action === "confirm") {
        const member = await guild.members.fetch(s.target).catch(() => null);
        if (!member || member.user.bot) {
          await interaction.editReply(levelPayload("Geçersiz Hedef", "Hedef artık sunucuda değil veya bir bot hesabı. XP işlemi uygulanmadı.") as never); return;
        }
        const p = s.pending!;
        if (p.action === "sıfırla") await resetLevelProfile(guild.id, s.target, interaction.user.id);
        else await adjustLevelXp(guild.id, s.target, p.action === "xp-al" ? -p.amount : p.amount, interaction.user.id, p.reason);
        try { await syncLevelRewards(member); } catch { roleIssue = true; }
      }
      await interaction.editReply(levelPayload("XP İşlemi", action === "confirm" ? `XP işlemi tamamlandı.${roleIssue ? " Ödül rolleri güncellenemedi; XP işlemini tekrar uygulamayın. Bot izinlerini kontrol edin." : ""}` : "İşlem iptal edildi.") as never); return;
    }
    if (s.kind === "settings") {
      const current = await getLevelSettings(guild.id);
      if (action === "toggle") await save({ enabled: !current.enabled });
      if (action === "voice") await save({ voiceEnabled: !current.voiceEnabled });
      if (action === "include") await save({ includeVoice: !current.includeVoice });
      if (action === "stack") await save({ stackRewards: !current.stackRewards });
      if (interaction.isButton() && ["channels", "roles", "managers", "announce", "rewards", "home", "rules"].includes(action!)) {
        s.view = action as PickerView; s.selectionPage = 0; delete s.choices;
      }
      if (action === "picker-prev") s.selectionPage = Math.max(0, (s.selectionPage ?? 0) - 1);
      if (action === "picker-next") s.selectionPage = (s.selectionPage ?? 0) + 1;
      if (action === "picker-refresh" || action === "refresh") delete s.choices;
      if (action === "picker-refresh" && ["channels", "roles", "managers", "announce"].includes(s.view ?? "")) {
        await loadChoices(guild, s);
        const available = new Set(s.choices!.map(choice => choice.id));
        if (s.view === "announce") {
          if (current.announceChannelId && !available.has(current.announceChannelId)) await save({ announceChannelId: null });
        } else {
          const key = s.view === "channels" ? "excludedChannelIds" : s.view === "roles" ? "excludedRoleIds" : "managerRoleIds";
          const existing = current[key].filter(value => available.has(value));
          if (existing.length !== current[key].length) await save({ [key]: existing });
        }
      }
      if (action === "announce-clear") await save({ announceChannelId: null });
      if (action === "reward-delete" && s.view === "rewardRoles" && s.rewardLevel) {
        await saveLevelReward(guild.id, s.rewardLevel, null, interaction.user.id, JSON.parse(s.snapshot!).revision);
        s.view = "rewards"; delete s.choices; s.selectionPage = 0;
      }
      if (interaction.isStringSelectMenu() && action?.startsWith("choose-")) {
        const group = Number(action.slice("choose-".length));
        const shown = Number.isInteger(group) && group >= 0 && group < 4 ? s.shown?.[group] : undefined;
        const values = [...new Set(interaction.values)];
        if (!["channels", "roles", "managers"].includes(s.view ?? "") && values.length !== 1) throw new Error("Lütfen tek bir seçenek seçin.");
        if (!shown || values.some(value => !shown.includes(value))) { await interaction.followUp({ ...levelPayload("Geçersiz Seçim", "Seçim bu menüde bulunmuyor. Listeyi yenileyin."), flags: componentsV2Flags | MessageFlags.Ephemeral } as never); return; }
        if (s.view === "rewards") {
          s.rewardLevel = Number(values[0]); s.view = "rewardRoles"; s.selectionPage = 0; delete s.choices;
        } else if (s.view === "rewardRoles") {
          const role = await guild.roles.fetch(values[0]!).catch(() => null);
          const me = guild.members.me ?? await guild.members.fetchMe();
          if (!role || role.managed || role.id === guild.id || role.position >= me.roles.highest.position || role.permissions.any(dangerousPermissions) || !me.permissions.has(P.ManageRoles)) throw new Error("Rol artık yönetilebilir değil. Listeyi yenileyin.");
          await saveLevelReward(guild.id, s.rewardLevel!, role.id, interaction.user.id, JSON.parse(s.snapshot!).revision);
        } else if (s.view === "announce") {
          const channel = await guild.channels.fetch(values[0]!).catch(() => null);
          if (!channel || channel.type !== ChannelType.GuildText) throw new Error("Bildirim kanalı artık kullanılamıyor.");
          await save({ announceChannelId: channel.id });
        } else if (["channels", "roles", "managers"].includes(s.view ?? "")) {
          const key = s.view === "channels" ? "excludedChannelIds" : s.view === "roles" ? "excludedRoleIds" : "managerRoleIds";
          const next = [...current[key].filter(value => !shown.includes(value)), ...values];
          if (next.length > 100) { await interaction.followUp({ ...levelPayload("Seçim Sınırı", "En fazla 100 seçim kaydedilebilir. Önce başka bir sayfadan seçim kaldırın."), flags: componentsV2Flags | MessageFlags.Ephemeral } as never); return; }
          if (s.view === "channels") {
            const channels = await guild.channels.fetch();
            if (values.some(value => !channels.has(value))) throw new Error("Bir kanal silinmiş. Listeyi yenileyin.");
          } else {
            const roles = await guild.roles.fetch();
            if (values.some(value => !roles.has(value) || value === guild.id)) throw new Error("Bir rol artık kullanılamıyor. Listeyi yenileyin.");
          }
          await save({ [key]: next });
        }
      }
    } else { if (action === "top") s.kind = "top"; if (action === "prev") s.page = Math.max(0, s.page - 1); if (action === "next") s.page++; }
    s.revision++;
    await interaction.editReply({ ...await render(guild, token!, s), attachments: [] } as never);
  } finally { s.busy = false; }
}
