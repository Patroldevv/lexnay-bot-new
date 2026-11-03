import {
  AuditLogEvent, PermissionFlagsBits, type Guild, type GuildAuditLogsEntry, type GuildBan,
  type GuildBasedChannel, type GuildMember, type Message, type PartialGuildMember,
  type PartialMessage, type Role, type VoiceState
} from "discord.js";
import { queueGuildLog, safeLogText, type GuildLogEntry } from "./guildLogDelivery.js";
import { isDeleteAuditEntry, logDeleteAuditEntry, rememberDeletedMessageForAudit, requestDeleteAuditCheck } from "./guildDeleteAudit.js";
import { forgetLogMessage, getMessageSnapshot, messageSnapshot, rememberLogMessage, shouldArchive, type MessageSnapshot } from "./guildLogArchive.js";
export { rememberLogMessage } from "./guildLogArchive.js";

const voiceJoins = new Map<string, { channelId: string; at: number }>();
const seenAudit = new Map<string, number>();
const messageTasks = new Map<string, Promise<void>>();

async function serializeMessageEvent(id: string, work: () => Promise<void>): Promise<void> {
  const previous = messageTasks.get(id) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(work);
  messageTasks.set(id, current);
  try { await current; }
  finally { if (messageTasks.get(id) === current) messageTasks.delete(id); }
}
const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, at] of seenAudit) if (now - at > 60_000) seenAudit.delete(key);
}, 60_000);
cleanup.unref();

function messageFields(message: Message | PartialMessage, saved: MessageSnapshot | null): NonNullable<GuildLogEntry["fields"]> {
  const authorId = saved?.authorId ?? message.author?.id;
  return [
    { name: "Mesaj Sahibi", value: authorId ? `<@${authorId}> • \`${authorId}\`` : "Bu mesaj daha önce kaydedilmedi; mesaj sahibi alınamıyor." },
    { name: "Kanal", value: `<#${message.channelId}>` },
    { name: "Mesaj ID", value: `\`${message.id}\`` }
  ];
}

function contentText(saved: MessageSnapshot | null): string {
  if (!saved || saved.content === null) return "Mesaj arşivde yok. Daha önce kaydedilmemiş veya saklama/kapasite sınırını aşmış olabilir.";
  return saved.content ? safeLogText(saved.content, 1000) : "Metin yok.";
}

function transcriptUser(message: Message | PartialMessage, saved: MessageSnapshot | null): string {
  const id = saved?.authorId ?? message.author?.id;
  const name = saved?.authorName ?? message.author?.username;
  if (!id) return "Bilinmiyor";
  return name ? `${name} (${id})` : id;
}

export async function logMessageDelete(message: Message | PartialMessage): Promise<void> {
  return serializeMessageEvent(message.id, () => processMessageDelete(message));
}

async function processMessageDelete(message: Message | PartialMessage): Promise<void> {
  if (!message.guild) return;
  await requestDeleteAuditCheck(message.guild);
  const saved = await getMessageSnapshot(message);
  const deletedAuthorId = saved?.authorId ?? message.author?.id;
  await forgetLogMessage(message);
  if (deletedAuthorId === message.client.user?.id) return;
  rememberDeletedMessageForAudit(saved, {
    guildId: message.guildId,
    channelId: message.channelId,
    messageId: message.id,
    authorId: message.author?.id ?? null
  });
  await queueGuildLog(message.guild, "messageDelete", {
    title: "Mesaj Silindi", color: 0xe74c3c,
    user: message.author ?? (saved?.authorId && saved.authorAvatar ? { id: saved.authorId, username: saved.authorName, displayAvatarURL: () => saved.authorAvatar! } : null),
    fields: [...messageFields(message, saved), { name: "Mesaj İçeriği", value: contentText(saved) },
      ...(saved?.attachments ? [{ name: "Ekler", value: safeLogText(saved.attachments, 1000) }] : [])]
  });
}

export async function logMessageUpdate(before: Message | PartialMessage, after: Message | PartialMessage): Promise<void> {
  return serializeMessageEvent(after.id, () => processMessageUpdate(before, after));
}

async function processMessageUpdate(before: Message | PartialMessage, after: Message | PartialMessage): Promise<void> {
  if (!after.guild || after.author?.id === after.client.user?.id) return;
  const saved = await getMessageSnapshot(before);
  if (!(await shouldArchive(after.guild.id))) return;
  const current = after.partial ? await after.fetch().catch(() => null) : after;
  if (!current || current.author.id === current.client.user.id) return;
  const updated = messageSnapshot(current);
  await rememberLogMessage(current);
  // Embed previews and pin updates must not look like edits to the user's text.
  if (saved && saved.content === updated.content && saved.attachments === updated.attachments) return;
  if (!saved && !current.editedTimestamp) return;
  await queueGuildLog(current.guild!, "messageUpdate", {
    title: "Mesaj Düzenlendi", color: 0xf1c40f, user: current.author,
    description: `[Mesaja Git](${current.url})`,
    fields: [...messageFields(current, updated), { name: "Önce", value: contentText(saved) }, { name: "Sonra", value: contentText(updated) },
      ...(saved?.attachments !== updated.attachments ? [
        { name: "Önceki Ekler", value: safeLogText(saved?.attachments ?? "Bilinmiyor", 800) || "Yok" },
        { name: "Yeni Ekler", value: safeLogText(updated.attachments, 800) || "Yok" }
      ] : [])]
  });
}

export async function logMessageBulk(items: Iterable<Message | PartialMessage>, channel: GuildBasedChannel): Promise<void> {
  await requestDeleteAuditCheck(channel.guild);
  const entries: Array<{ message: Message | PartialMessage; saved: MessageSnapshot | null }> = [];
  for (const message of items) {
    await serializeMessageEvent(message.id, async () => {
      entries.push({ message, saved: await getMessageSnapshot(message) });
      await forgetLogMessage(message);
    });
  }
  const cachedCount = entries.filter(({ saved }) => saved !== null).length;
  const transcript = entries.map(({ message, saved }) => [
    `ID: ${message.id} | Kullanıcı: ${transcriptUser(message, saved)}`,
    saved?.content ?? "İçerik arşivde bulunamadı.", saved?.attachments ?? "", ""
  ].join("\n")).join("\n");
  await queueGuildLog(channel.guild, "messageBulk", {
    title: "Mesajlar Toplu Silindi", color: 0xe74c3c,
    fields: [{ name: "Kanal", value: `<#${channel.id}>`, inline: true },
      { name: "Silinen Mesaj", value: String(entries.length), inline: true },
      { name: "İçeriği Bilinen", value: `${cachedCount}/${entries.length}`, inline: true },
      { name: "Arşiv", value: "Bilinen mesajlar metin dosyasına eklenir. Dosya için Dosya Ekle izni gerekir." }], transcript
  });
}

export async function logVoiceChange(before: VoiceState, after: VoiceState): Promise<void> {
  const key = `${after.guild.id}:${after.id}`;
  const previous = voiceJoins.get(key);
  const changed = before.channelId !== after.channelId;
  if (changed) {
    if (after.channelId) {
      if (voiceJoins.size >= 10_000) voiceJoins.delete(voiceJoins.keys().next().value!);
      voiceJoins.set(key, { channelId: after.channelId, at: Date.now() });
    } else voiceJoins.delete(key);
  }
  const states: Array<[keyof VoiceState, string]> = [
    ["selfMute", "Mikrofon kapalı"], ["selfDeaf", "Kulaklık kapalı"],
    ["serverMute", "Sunucu susturması"], ["serverDeaf", "Sunucu sağırlaştırması"],
    ["streaming", "Ekran paylaşımı"], ["selfVideo", "Kamera"], ["suppress", "Sahnede dinleyici"]
  ];
  const differences = states.filter(([key]) => before[key] !== after[key]).map(([key, label]) => `${label}: **${after[key] ? "Açık" : "Kapalı"}**`);
  if (!changed && (!after.channelId || !differences.length)) return;
  const title = !before.channelId ? "Ses Kanalına Katıldı" : !after.channelId ? "Ses Kanalından Ayrıldı" : changed ? "Ses Kanalı Değişti" : "Ses Durumu Değişti";
  await queueGuildLog(after.guild, "voice", {
    title, user: after.member?.user ?? before.member?.user ?? null,
    fields: [{ name: "Kullanıcı", value: `<@${after.id}>\n\`${after.id}\`` },
      ...(before.channelId ? [{ name: changed ? "Önceki Kanal" : "Kanal", value: `<#${before.channelId}>`, inline: true }] : []),
      ...(after.channelId && changed ? [{ name: "Yeni Kanal", value: `<#${after.channelId}>`, inline: true }] : []),
      ...(changed && before.channelId ? [{ name: "Önceki Kanalda Kalma Süresi", value: previous?.channelId === before.channelId ? `${Math.max(0, Math.floor((Date.now() - previous.at) / 1000))} saniye` : "Oturum başlangıcı bilinmiyor (bot yeniden başlamış olabilir)." }] : []),
      ...(!changed ? [{ name: "Değişiklikler", value: differences.join("\n") }] : [])]
  });
}

export async function logMemberJoin(member: GuildMember): Promise<void> {
  await queueGuildLog(member.guild, "member", { title: "Üye Katıldı", user: member.user, color: 0x2ecc71,
    fields: [{ name: "Üye", value: `<@${member.id}>\n\`${member.id}\``, inline: true },
      { name: "Hesap Açılışı", value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:F>`, inline: true },
      { name: "Üye Sayısı", value: String(member.guild.memberCount), inline: true }] });
}

export async function logMemberLeave(member: GuildMember | PartialGuildMember): Promise<void> {
  voiceJoins.delete(`${member.guild.id}:${member.id}`);
  await queueGuildLog(member.guild, "member", { title: "Üye Ayrıldı", user: member.user, color: 0xe74c3c,
    fields: [{ name: "Üye", value: `<@${member.id}>\n\`${member.id}\`` },
      { name: "Sunucuya Katılım", value: member.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:F>` : "Bilinmiyor" },
      { name: "Ayrılma", value: "Sunucudan ayrıldı. Atma/yasaklama varsa ayrı moderasyon kaydında gösterilir." }] });
}

export async function logMemberChange(before: GuildMember | PartialGuildMember, after: GuildMember): Promise<void> {
  const fields: NonNullable<GuildLogEntry["fields"]> = [{ name: "Üye", value: `<@${after.id}>\n\`${after.id}\`` }];
  if (!before.partial) {
    if (before.nickname !== after.nickname) fields.push({ name: "Takma Ad", value: `${safeLogText(before.nickname ?? "Yok")} → ${safeLogText(after.nickname ?? "Yok")}` });
    const added = after.roles.cache.filter((role) => !before.roles.cache.has(role.id));
    const removed = before.roles.cache.filter((role) => !after.roles.cache.has(role.id));
    if (added.size) fields.push({ name: "Eklenen Roller", value: added.map((role) => `<@&${role.id}>`).join(", ") });
    if (removed.size) fields.push({ name: "Kaldırılan Roller", value: removed.map((role) => `<@&${role.id}>`).join(", ") });
    if (before.communicationDisabledUntilTimestamp !== after.communicationDisabledUntilTimestamp) fields.push({ name: "Timeout", value: after.communicationDisabledUntilTimestamp ? `<t:${Math.floor(after.communicationDisabledUntilTimestamp / 1000)}:F>` : "Kaldırıldı / süresi doldu" });
    if (before.premiumSinceTimestamp !== after.premiumSinceTimestamp) fields.push({ name: "Boost", value: after.premiumSinceTimestamp ? "Başladı" : "Sona erdi" });
    if (before.pending !== after.pending) fields.push({ name: "Üyelik Onayı", value: after.pending ? "Bekliyor" : "Tamamlandı" });
  } else fields.push({ name: "Önceki Durum", value: "Üye önbellekte bulunmadığından önceki değerler karşılaştırılamadı." });
  if (fields.length === 1) return;
  await queueGuildLog(after.guild, "member", { title: "Üye Güncellendi", fields, user: after.user });
}

function channelDetails(channel: GuildBasedChannel): Record<string, string> {
  const details: Record<string, string> = { Ad: channel.name, Kategori: channel.parentId ?? "Yok" };
  if ("topic" in channel) details.Konu = channel.topic ?? "Yok";
  if ("rateLimitPerUser" in channel) details["Yavaş Mod"] = String(channel.rateLimitPerUser);
  if ("nsfw" in channel) details["Yaş Sınırı"] = channel.nsfw ? "Var" : "Yok";
  if ("bitrate" in channel) details["Ses Kalitesi"] = `${channel.bitrate / 1000} kbps`;
  if ("userLimit" in channel) details["Üye Sınırı"] = String(channel.userLimit);
  if ("archived" in channel) details["Arşiv"] = channel.archived ? "Açık" : "Kapalı";
  if ("locked" in channel) details["Kilit"] = channel.locked ? "Açık" : "Kapalı";
  return details;
}

function changedFields(before: Record<string, string>, after: Record<string, string>): NonNullable<GuildLogEntry["fields"]> {
  return Object.keys(after).filter((key) => before[key] !== after[key]).map((name) => ({ name, value: `Önce: ${safeLogText(before[name] ?? "Bilinmiyor", 400)}\nSonra: ${safeLogText(after[name]!, 400)}` }));
}

export async function logChannelChange(channel: GuildBasedChannel, action: "create" | "delete" | "update", before?: GuildBasedChannel): Promise<void> {
  const changes = before ? changedFields(channelDetails(before), channelDetails(channel)) : [];
  if (before && "permissionOverwrites" in before && "permissionOverwrites" in channel) {
    const ids = new Set([...before.permissionOverwrites.cache.keys(), ...channel.permissionOverwrites.cache.keys()]);
    const lines: string[] = [];
    for (const id of ids) {
      const old = before.permissionOverwrites.cache.get(id);
      const current = channel.permissionOverwrites.cache.get(id);
      if (old?.allow.bitfield === current?.allow.bitfield && old?.deny.bitfield === current?.deny.bitfield) continue;
      lines.push(`Hedef ${id}\nÖnce izin: ${old?.allow.toArray().join(", ") || "Yok"}; ret: ${old?.deny.toArray().join(", ") || "Yok"}\nSonra izin: ${current?.allow.toArray().join(", ") || "Yok"}; ret: ${current?.deny.toArray().join(", ") || "Yok"}`);
    }
    if (lines.length) changes.push({ name: "Kanal İzinleri", value: safeLogText(lines.join("\n"), 1000) });
  }
  if (action === "update" && !changes.length) return;
  await queueGuildLog(channel.guild, "channel", { title: `Kanal ${action === "create" ? "Oluşturuldu" : action === "delete" ? "Silindi" : "Güncellendi"}`,
    color: action === "delete" ? 0xe74c3c : 0x5865f2,
    fields: [{ name: "Kanal", value: `${safeLogText(channel.name)}\n\`${channel.id}\`` }, ...changes] });
}

export async function logRoleChange(role: Role, action: "create" | "delete" | "update", before?: Role): Promise<void> {
  const details = (value: Role) => ({ Ad: value.name, Renk: value.hexColor, Yetkiler: value.permissions.toArray().join(", ") || "Yok", "Ayrı Gösterim": String(value.hoist), Etiketlenebilir: String(value.mentionable), Sıra: String(value.position) });
  const changes = before ? changedFields(details(before), details(role)) : [];
  if (action === "update" && !changes.length) return;
  await queueGuildLog(role.guild, "role", { title: `Rol ${action === "create" ? "Oluşturuldu" : action === "delete" ? "Silindi" : "Güncellendi"}`,
    color: action === "delete" ? 0xe74c3c : 0x5865f2,
    fields: [{ name: "Rol", value: `${safeLogText(role.name)}\n\`${role.id}\`` }, ...changes] });
}

export async function logGuildChange(before: Guild, after: Guild): Promise<void> {
  const details = (guild: Guild) => ({ Ad: guild.name, Açıklama: guild.description ?? "Yok", Sahip: guild.ownerId,
    "Doğrulama Seviyesi": String(guild.verificationLevel), "İçerik Filtresi": String(guild.explicitContentFilter),
    "İki Aşamalı Doğrulama": String(guild.mfaLevel), "AFK Kanalı": guild.afkChannelId ?? "Yok",
    "AFK Süresi": String(guild.afkTimeout), "Sistem Kanalı": guild.systemChannelId ?? "Yok",
    Görsel: guild.iconURL() ?? "Yok", Banner: guild.bannerURL() ?? "Yok", "Özel Davet": guild.vanityURLCode ?? "Yok" });
  const fields = changedFields(details(before), details(after));
  if (fields.length) await queueGuildLog(after, "guild", { title: "Sunucu Ayarları Değişti", fields });
}

export async function logBanFallback(ban: GuildBan, removed: boolean): Promise<void> {
  if (ban.guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) return;
  await queueGuildLog(ban.guild, "moderation", { title: removed ? "Yasak Kaldırıldı" : "Üye Yasaklandı", user: ban.user,
    fields: [{ name: "Üye", value: `<@${ban.user.id}>\n\`${ban.user.id}\`` },
      { name: "Sebep", value: safeLogText(ban.reason ?? "Discord sebep bilgisi iletmedi.") },
      { name: "Yetkili", value: "Denetim Kaydını Gör izni olmadığından okunamadı." }] });
}

export async function logAuditEntry(entry: GuildAuditLogsEntry, guild: Guild): Promise<void> {
  if (isDeleteAuditEntry(entry)) {
    await logDeleteAuditEntry(entry, guild);
    return;
  }
  if (seenAudit.has(entry.id) || Date.now() - entry.createdTimestamp > 60_000) return;
  if (seenAudit.size >= 5000) seenAudit.delete(seenAudit.keys().next().value!);
  seenAudit.set(entry.id, Date.now());
  const titles: Partial<Record<AuditLogEvent, string>> = {
    [AuditLogEvent.MemberBanAdd]: "Üye Yasaklandı", [AuditLogEvent.MemberBanRemove]: "Yasak Kaldırıldı",
    [AuditLogEvent.MemberKick]: "Üye Atıldı", [AuditLogEvent.MemberMove]: "Üye Ses Kanalına Taşındı",
    [AuditLogEvent.MemberDisconnect]: "Üye Sesten Çıkarıldı", [AuditLogEvent.WebhookCreate]: "Webhook Oluşturuldu",
    [AuditLogEvent.WebhookUpdate]: "Webhook Düzenlendi", [AuditLogEvent.WebhookDelete]: "Webhook Silindi"
  };
  const title = titles[entry.action];
  if (!title) return;
  const webhook = [AuditLogEvent.WebhookCreate, AuditLogEvent.WebhookUpdate, AuditLogEvent.WebhookDelete].includes(entry.action);
  // Bot commands already include the actual moderator and case number in their own record.
  if (!webhook && entry.executorId === guild.client.user.id) return;
  await queueGuildLog(guild, webhook ? "protection" : "moderation", {
    title, user: entry.executor, timestamp: new Date(entry.createdTimestamp),
    fields: [{ name: "Yetkili", value: entry.executorId ? `<@${entry.executorId}>\n\`${entry.executorId}\`` : "Discord bildirmedi.", inline: true },
      { name: "Hedef", value: entry.targetId ? (webhook ? `\`${entry.targetId}\`` : `<@${entry.targetId}>\n\`${entry.targetId}\``) : "Discord tekil hedef bildirmedi.", inline: true },
      { name: "Sebep", value: safeLogText(entry.reason ?? "Sebep belirtilmedi") },
      { name: "Denetim Kaydı", value: `\`${entry.id}\`` }]
  });
}
