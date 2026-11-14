import { randomBytes } from "node:crypto";
import { ComponentType, MessageFlags, PermissionFlagsBits as P, type ChatInputCommandInteraction, type Guild, type Interaction, type Message } from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { formatHours, formatNumber, safeName } from "./cardKit.js";
import { loadDiscordAvatar } from "./rankCard.js";
import { renderListCard, renderOverviewCard, renderUserCard, type ListItem } from "./statsCard.js";
import { getTopChannels, getTopMembers, getUserStats, PAGE_SIZE, type StatsKind } from "./statsService.js";
import { hitCooldown } from "./cooldown.js";
import { TEMPVOICE_BUCKET } from "./tempVoiceStore.js";
import { logger } from "./logger.js";

type Source = ChatInputCommandInteraction | Message;
type View = "overview" | "messageMembers" | "voiceMembers" | "messageChannels" | "voiceChannels";
type Session = { owner: string; guild: string; message: string; view: View; range: 1 | 7 | 14; page: number; pages: number; expires: number; busy: boolean };

const sessions = new Map<string, Session>();
const prefix = "lexnay-stats:";
const nextRange = { 1: 7, 7: 14, 14: 1 } as const;
const viewLabels: Record<View, string> = {
  overview: "Genel Bakış", messageMembers: "Top Mesaj Üyeleri", voiceMembers: "Top Ses Üyeleri",
  messageChannels: "Top Mesaj Kanalları", voiceChannels: "Top Ses Kanalları"
};
const busyText = "Kart oluşturma şu an yoğun. Birkaç saniye sonra tekrar deneyin.";
export const isStatsComponent = (id: string) => id.startsWith(prefix);

const isInteraction = (source: Source): source is ChatInputCommandInteraction => "user" in source;
const authorId = (source: Source) => (isInteraction(source) ? source.user.id : source.author.id);

async function send(source: Source, payload: Record<string, unknown>): Promise<Message> {
  if (isInteraction(source)) {
    if (!source.deferred && !source.replied) await source.deferReply();
    await source.editReply(payload as never);
    return source.fetchReply();
  }
  return source.reply({ ...payload, allowedMentions: { parse: [], repliedUser: false } } as never);
}
const notice = (source: Source, text: string) => send(source, { content: text, allowedMentions: { parse: [] } });

async function canAttach(source: Source): Promise<boolean> {
  if (isInteraction(source) || !source.guild) return true;
  const me = source.guild.members.me ?? await source.guild.members.fetchMe().catch(() => null);
  return !me || !("permissionsFor" in source.channel) || Boolean(source.channel.permissionsFor(me)?.has(P.AttachFiles));
}

async function memberName(guild: Guild, id: string): Promise<string> {
  const member = guild.members.cache.get(id) ?? await guild.members.fetch(id).catch(() => null);
  if (member) return safeName(member.displayName, safeName(member.user.username, "Üye"));
  const user = await guild.client.users.fetch(id).catch(() => null);
  return user ? safeName(user.username, "Üye") : "Ayrılmış Üye";
}
const channelName = (guild: Guild, id: string) => id === TEMPVOICE_BUCKET ? "Özel Odalar" : safeName(guild.channels.cache.get(id)?.name ?? "", "silinmiş kanal");
const guildIcon = (guild: Guild) => {
  const url = guild.iconURL({ extension: "png", size: 128, forceStatic: true });
  return url ? loadDiscordAvatar(url) : Promise.resolve(undefined);
};
const formatValue = (kind: StatsKind, value: number) => (kind === "voice" ? `${formatHours(value)} sa` : formatNumber(value));

async function members(guild: Guild, kind: StatsKind, range: number, page: number, size = PAGE_SIZE) {
  const result = getTopMembers(kind, guild.id, range, page, size);
  const items: ListItem[] = await Promise.all(result.rows.map(async row => ({ name: await memberName(guild, row.id), value: formatValue(kind, row.value) })));
  return { ...result, items };
}
function channels(guild: Guild, kind: StatsKind, range: number, page: number, size = PAGE_SIZE) {
  const result = getTopChannels(kind, guild.id, range, page, size);
  const items: ListItem[] = result.rows.map(row => ({ name: `${kind === "voice" ? "" : "#"}${channelName(guild, row.id)}`, value: formatValue(kind, row.value) }));
  return { ...result, items };
}

/** Cards read many rows; one request per member every few seconds keeps busy servers responsive. */
const cooling = (source: Source, guildId: string) => hitCooldown(`stats:${guildId}:${authorId(source)}`, 4000);

export async function showUserStats(source: Source, targetId: string): Promise<void> {
  const guild = source.guild;
  if (!guild) { await notice(source, "Bu komut yalnız sunucuda kullanılabilir."); return; }
  if (cooling(source, guild.id)) { await notice(source, "Lütfen birkaç saniye bekleyip tekrar deneyin."); return; }
  if (!await canAttach(source)) { await notice(source, "Kart göndermek için bu kanalda **Dosya Ekle** iznim olmalı."); return; }
  if (isInteraction(source) && !source.deferred && !source.replied) await source.deferReply();
  const member = await guild.members.fetch(targetId).catch(() => null);
  if (!member || member.user.bot) { await notice(source, "Bu kullanıcı sunucuda bulunamadı veya bir bot hesabı."); return; }
  const stats = getUserStats(guild.id, member.id);
  try {
    const avatarUrl = member.user.displayAvatarURL({ extension: "png", size: 256, forceStatic: true });
    const card = await renderUserCard({
      displayName: member.displayName, username: member.user.username, guildName: guild.name,
      createdAt: member.user.createdTimestamp, joinedAt: member.joinedTimestamp,
      stats,
      textChannel: stats.topTextChannel ? channelName(guild, stats.topTextChannel.id) : null,
      voiceChannel: stats.topVoiceChannel ? channelName(guild, stats.topVoiceChannel.id) : null,
      ...(await loadDiscordAvatar(avatarUrl).then(avatar => (avatar ? { avatar } : {})))
    });
    await send(source, { files: [{ attachment: card, name: `stats-${member.id}.png` }] });
  } catch (error) {
    logger.warn(`İstatistik kartı oluşturulamadı: ${error instanceof Error ? error.message : String(error)}`);
    await notice(source, busyText);
  }
}

async function renderView(guild: Guild, s: Session): Promise<Buffer> {
  const common = { guildName: guild.name, range: s.range, ...(await guildIcon(guild).then(icon => (icon ? { guildIcon: icon } : {}))) };
  if (s.view === "overview") {
    const [messageMembers, voiceMembers] = await Promise.all([members(guild, "messages", s.range, 0, 3), members(guild, "voice", s.range, 0, 3)]);
    return renderOverviewCard({
      ...common,
      messageMembers: messageMembers.items, voiceMembers: voiceMembers.items,
      messageChannels: channels(guild, "messages", s.range, 0, 3).items, voiceChannels: channels(guild, "voice", s.range, 0, 3).items
    });
  }
  const kind: StatsKind = s.view.startsWith("voice") ? "voice" : "messages";
  const result = s.view.endsWith("Members") ? await members(guild, kind, s.range, s.page) : channels(guild, kind, s.range, s.page);
  s.page = result.page; s.pages = result.pages;
  return renderListCard({ ...common, title: viewLabels[s.view], kind, items: result.items, offset: result.page * PAGE_SIZE });
}

const button = (id: string, label: string, disabled = false, style = 2) => ({ type: ComponentType.Button, custom_id: id, label, style, disabled });
function controls(token: string, s: Session) {
  const id = (action: string) => `${prefix}${token}:${action}`;
  const rows: Record<string, unknown>[] = [{
    type: ComponentType.ActionRow,
    components: [{
      type: ComponentType.StringSelect, custom_id: id("view"), placeholder: "Görünüm seçin", min_values: 1, max_values: 1,
      options: (Object.keys(viewLabels) as View[]).map(view => ({ label: viewLabels[view], value: view, default: view === s.view }))
    }]
  }];
  if (s.view !== "overview") rows.push({
    type: ComponentType.ActionRow,
    components: [
      button(id("first"), "İlk", s.page <= 0, 3), button(id("prev"), "Önceki", s.page <= 0, 3),
      button(id("page"), `${s.page + 1}/${s.pages}`, true), button(id("next"), "Sonraki", s.page + 1 >= s.pages, 3), button(id("last"), "Son", s.page + 1 >= s.pages, 3)
    ]
  });
  rows.push({ type: ComponentType.ActionRow, components: [button(id("range"), `Süre: ${s.range} gün`), button(id("refresh"), "Yenile")] });
  return rows;
}

export async function showTopStats(source: Source): Promise<void> {
  const guild = source.guild;
  if (!guild) { await notice(source, "Bu komut yalnız sunucuda kullanılabilir."); return; }
  if (cooling(source, guild.id)) { await notice(source, "Lütfen birkaç saniye bekleyip tekrar deneyin."); return; }
  if (!await canAttach(source)) { await notice(source, "Kart göndermek için bu kanalda **Dosya Ekle** iznim olmalı."); return; }
  if (isInteraction(source) && !source.deferred && !source.replied) await source.deferReply();
  for (const [key, value] of sessions) if (value.expires < Date.now()) sessions.delete(key);
  if (sessions.size >= 1000) sessions.delete(sessions.keys().next().value!);
  const token = randomBytes(8).toString("hex");
  const s: Session = { owner: authorId(source), guild: guild.id, message: "", view: "overview", range: 14, page: 0, pages: 1, expires: Date.now() + 600_000, busy: false };
  try {
    const card = await renderView(guild, s);
    const message = await send(source, { files: [{ attachment: card, name: `top-${token}-0.png` }], components: controls(token, s) });
    s.message = message.id;
    sessions.set(token, s);
  } catch (error) {
    logger.warn(`Top kartı oluşturulamadı: ${error instanceof Error ? error.message : String(error)}`);
    await notice(source, busyText);
  }
}

export async function handleStatsComponent(interaction: Interaction, _client: LexnayClient): Promise<void> {
  if (!interaction.isMessageComponent()) return;
  const [token = "", action = ""] = interaction.customId.slice(prefix.length).split(":");
  const s = sessions.get(token);
  if (!s || s.owner !== interaction.user.id || s.guild !== interaction.guildId || s.message !== interaction.message.id || s.expires < Date.now() || s.busy) {
    await interaction.reply({ content: "Bu panel size ait değil, süresi doldu veya işlem sürüyor. Komutu yeniden çalıştırın.", flags: MessageFlags.Ephemeral });
    return;
  }
  const guild = interaction.guild!;
  s.busy = true;
  try {
    await interaction.deferUpdate();
    if (interaction.isStringSelectMenu() && action === "view") {
      const view = interaction.values[0] as View;
      if (!(view in viewLabels)) throw new Error("Geçersiz görünüm.");
      s.view = view; s.page = 0;
    } else if (action === "range") s.range = nextRange[s.range];
    else if (action === "first") s.page = 0;
    else if (action === "prev") s.page = Math.max(0, s.page - 1);
    else if (action === "next") s.page = Math.min(s.pages - 1, s.page + 1);
    else if (action === "last") s.page = s.pages - 1;
    else if (action !== "refresh") return;
    const card = await renderView(guild, s);
    s.expires = Date.now() + 600_000;
    await interaction.editReply({ files: [{ attachment: card, name: `top-${token}-${Date.now()}.png` }], attachments: [], components: controls(token, s) } as never);
  } catch (error) {
    logger.warn(`Top paneli güncellenemedi: ${error instanceof Error ? error.message : String(error)}`);
    await interaction.followUp({ content: busyText, flags: MessageFlags.Ephemeral }).catch(() => {});
  } finally { s.busy = false; }
}
