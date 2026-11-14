import { clip } from "./text.js";
import { ChannelType, OverwriteType, PermissionFlagsBits as P, type Guild, type GuildMember, type VoiceBasedChannel, type VoiceChannel, type VoiceState } from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { hitCooldown } from "./cooldown.js";
import { isGuildApproved } from "./onboarding.js";
import { isOwner } from "./ownerOnly.js";
import { isBlockedRoomName } from "./profanity.js";
import { logger } from "./logger.js";
import { roomPanelPayload, type RoomView } from "./tempVoiceView.js";
import {
  clearPrefs, countRooms, deleteRoomRow, getPrefs, getRoom, getTempVoiceSettings, insertRoom, maxListedUsers, roomOwnedBy, roomsForGuilds, savePrefs,
  saveTempVoiceSettings, setOwnerLeftAt, setPanelMessage, setRoomOwner, type TempRoom, type TempVoiceSettings, type UserPrefs
} from "./tempVoiceStore.js";

export interface Result { ok: boolean; message: string }
export type RoomAction =
  | { type: "rename"; name: string } | { type: "limit"; value: number } | { type: "bitrate"; value: number }
  | { type: "lock" } | { type: "unlock" } | { type: "hide" } | { type: "show" }
  | { type: "permit" | "ban" | "unban" | "kick" | "transfer"; userId: string }
  | { type: "claim" } | { type: "reset" } | { type: "delete" };

type OverwriteData = { id: string; type: OverwriteType; allow: bigint; deny: bigint };
const queues = new Map<string, Promise<void>>();
const creating = new Set<string>();
const renameCooldownMs = 60_000;
const newRoomGraceMs = 15_000;
const ok = (message: string): Result => ({ ok: true, message });
const fail = (message: string): Result => ({ ok: false, message });

/** Channel names: no mentions, control or invisible characters, at most 100 characters. */
const invisibleCharacters = new RegExp("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u2028-\\u202F\\u2060\\uFEFF]", "g");
export function sanitizeRoomName(input: string, fallback = "Özel Oda"): string {
  const cleaned = clip(input.replace(invisibleCharacters, "").replace(/[@<>]/g, "").replace(/\s+/g, " ").trim(), 100).trim();
  return cleaned || fallback;
}

export function renderRoomName(template: string, member: Pick<GuildMember, "displayName">, guildName: string, number: number): string {
  const name = template.replaceAll("{kullanici}", sanitizeRoomName(member.displayName, "Üye")).replaceAll("{sunucu}", sanitizeRoomName(guildName, "Sunucu")).replaceAll("{no}", String(number));
  return sanitizeRoomName(name, `${sanitizeRoomName(member.displayName, "Üye")} odası`);
}

function mergeOverwrite(list: OverwriteData[], id: string, type: OverwriteType, allow: bigint, deny: bigint): void {
  const found = list.find((entry) => entry.id === id);
  if (!found) { list.push({ id, type, allow: allow & ~deny, deny }); return; }
  found.allow = (found.allow | allow) & ~deny;
  found.deny = (found.deny | deny) & ~allow;
}

async function voiceChannelOf(guild: Guild, channelId: string): Promise<VoiceChannel | null> {
  const found = guild.channels.cache.get(channelId) ?? await guild.channels.fetch(channelId).catch(() => null);
  return found && found.type === ChannelType.GuildVoice ? found : null;
}

const humansIn = (channel: VoiceBasedChannel) => channel.members.filter((member) => !member.user.bot);

export async function canControlRoom(guild: Guild, room: TempRoom, userId: string): Promise<boolean> {
  if (userId === room.ownerId || userId === guild.ownerId || isOwner(userId)) return true;
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return false;
  const settings = getTempVoiceSettings(guild.id);
  return member.permissions.has(P.Administrator) || member.permissions.has(P.ManageChannels) || settings.managerRoleIds.some((id) => member.roles.cache.has(id));
}

export function describeRoom(guild: Guild, room: TempRoom, channel: VoiceChannel): RoomView {
  const everyone = channel.permissionOverwrites.cache.get(guild.id);
  const memberOverwrites = [...channel.permissionOverwrites.cache.values()].filter((entry) => entry.type === OverwriteType.Member);
  return {
    channelId: channel.id, name: channel.name, ownerId: room.ownerId, ownerPresent: channel.members.has(room.ownerId),
    locked: Boolean(everyone?.deny.has(P.Connect)), hidden: Boolean(everyone?.deny.has(P.ViewChannel)), limit: channel.userLimit, bitrate: channel.bitrate,
    maxBitrate: guild.maximumBitrate, members: humansIn(channel).size, createdAt: room.createdAt,
    permitted: memberOverwrites.filter((entry) => entry.allow.has(P.Connect) && entry.id !== room.ownerId && entry.id !== guild.client.user?.id).length,
    banned: memberOverwrites.filter((entry) => entry.deny.has(P.Connect)).length, remembers: getTempVoiceSettings(guild.id).rememberPrefs
  };
}

/** Re-renders the control panel message of a room; failures only mean the panel is stale. */
export async function refreshRoomPanel(guild: Guild, room: TempRoom): Promise<void> {
  if (!room.panelMessageId) return;
  const channel = await voiceChannelOf(guild, room.channelId);
  if (!channel) return;
  try {
    const message = await channel.messages.fetch(room.panelMessageId);
    await message.edit(roomPanelPayload(describeRoom(guild, room, channel)) as never);
  } catch (error) { logger.warn(`Oda paneli güncellenemedi (${room.channelId}): ${String(error)}`); }
}

/** Current panel payload for a room, or null when the channel is gone. */
export async function panelPayloadFor(guild: Guild, room: TempRoom) {
  const channel = await voiceChannelOf(guild, room.channelId);
  return channel ? roomPanelPayload(describeRoom(guild, room, channel)) : null;
}

/** Sends a fresh control panel into the room chat and removes the previous one. */
export async function resendPanel(guild: Guild, room: TempRoom): Promise<Result> {
  const channel = await voiceChannelOf(guild, room.channelId);
  if (!channel) return fail("Bu oda artık yok.");
  const previous = room.panelMessageId;
  await postPanel(guild, room, channel);
  if (previous) await channel.messages.delete(previous).catch(() => null);
  return getRoom(room.channelId)?.panelMessageId !== previous ? ok("Kontrol paneli oda sohbetine gönderildi.") : fail("Panel gönderilemedi. Botun oda sohbetine yazma yetkisini kontrol et.");
}

async function postPanel(guild: Guild, room: TempRoom, channel: VoiceChannel): Promise<void> {
  try {
    const message = await channel.send(roomPanelPayload(describeRoom(guild, room, channel)) as never);
    setPanelMessage(room.channelId, message.id);
  } catch (error) { logger.warn(`Oda paneli gönderilemedi (${room.channelId}): ${String(error)}`); }
}

async function dropRoom(guild: Guild, room: TempRoom, reason: string): Promise<void> {
  deleteRoomRow(room.channelId);
  const channel = guild.channels.cache.get(room.channelId) ?? await guild.channels.fetch(room.channelId).catch(() => null);
  if (channel) await channel.delete(reason).catch((error) => logger.warn(`Özel oda silinemedi (${room.channelId}): ${String(error)}`));
}

function updatePrefs(guild: Guild, room: TempRoom, actorId: string, mutate: (prefs: UserPrefs) => void): void {
  if (actorId !== room.ownerId || !getTempVoiceSettings(guild.id).rememberPrefs) return;
  const prefs = getPrefs(guild.id, actorId);
  mutate(prefs);
  savePrefs(guild.id, actorId, prefs);
}
const addListed = (list: string[] | undefined, id: string) => [...new Set([...(list ?? []), id])].slice(-maxListedUsers);
const removeListed = (list: string[] | undefined, id: string) => (list ?? []).filter((entry) => entry !== id);

export interface CreateOutcome extends Result { channelId?: string }

/** Creates the owner's room from a hub join and moves them in. */
export async function createRoom(guild: Guild, member: GuildMember, hub: VoiceBasedChannel, now = Date.now()): Promise<CreateOutcome> {
  const settings = getTempVoiceSettings(guild.id);
  if (!settings.enabled || !isGuildApproved(guild.id)) return fail("Özel oda sistemi kapalı.");
  if (member.user.bot) return fail("Botlar oda oluşturamaz.");
  if (settings.creatorRoleIds.length && !settings.creatorRoleIds.some((id) => member.roles.cache.has(id))) return fail("Oda oluşturmak için gerekli role sahip değilsin.");
  const existing = roomOwnedBy(guild.id, member.id);
  if (existing) {
    const channel = await voiceChannelOf(guild, existing.channelId);
    if (channel) { await member.voice.setChannel(channel, "Özel oda: mevcut odaya taşındı").catch(() => null); return { ...ok("Zaten bir odan var; oraya taşındın."), channelId: channel.id }; }
    deleteRoomRow(existing.channelId);
  }
  if (settings.createCooldownSeconds && hitCooldown(`tv-create:${guild.id}:${member.id}`, settings.createCooldownSeconds * 1000, now)) return fail("Çok sık oda oluşturuyorsun, biraz bekle.");
  if (countRooms(guild.id) >= settings.maxRooms) return fail("Bu sunucuda açılabilecek özel oda sınırına ulaşıldı.");
  const me = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  if (!me?.permissions.has([P.ManageChannels, P.MoveMembers, P.ManageRoles])) return fail("Botta Kanalları Yönet, Üyeleri Taşı veya Rolleri Yönet yetkisi eksik.");

  const prefs = settings.rememberPrefs ? getPrefs(guild.id, member.id) : {};
  const parent = (settings.categoryId ? guild.channels.cache.get(settings.categoryId) : null) ?? (hub.parent ?? null);
  const category = parent && parent.type === ChannelType.GuildCategory ? parent : null;
  // Rooms keep the category's permission rules, so a private category stays private. The hub's own rules
  // (for example "cannot speak") belong to the hub only and are never copied.
  const overwrites: OverwriteData[] = [...(category?.permissionOverwrites.cache.values() ?? [])].map((entry) => ({ id: entry.id, type: entry.type, allow: entry.allow.bitfield, deny: entry.deny.bitfield }));
  // The bot also needs to write: the control panel lives in the room's own text chat.
  mergeOverwrite(overwrites, me.id, OverwriteType.Member, P.ViewChannel | P.Connect | P.ManageChannels | P.ManageRoles | P.MoveMembers | P.SendMessages | P.EmbedLinks, 0n);
  mergeOverwrite(overwrites, member.id, OverwriteType.Member, P.ViewChannel | P.Connect | P.Speak, 0n);
  if (prefs.locked) mergeOverwrite(overwrites, guild.id, OverwriteType.Role, 0n, P.Connect);
  if (prefs.hidden) mergeOverwrite(overwrites, guild.id, OverwriteType.Role, 0n, P.ViewChannel);
  for (const id of prefs.permitted ?? []) mergeOverwrite(overwrites, id, OverwriteType.Member, P.ViewChannel | P.Connect, 0n);
  for (const id of prefs.banned ?? []) mergeOverwrite(overwrites, id, OverwriteType.Member, 0n, P.ViewChannel | P.Connect);

  const number = countRooms(guild.id) + 1;
  // Remembered or templated names (which can contain the member's nickname) are checked by the profanity filter too.
  const remembered = prefs.name ? sanitizeRoomName(prefs.name) : null;
  const rendered = renderRoomName(settings.nameTemplate, member, guild.name, number);
  const name = remembered && !isBlockedRoomName(guild.id, remembered) ? remembered : isBlockedRoomName(guild.id, rendered) ? `Özel Oda ${number}` : rendered;
  const maxBitrate = guild.maximumBitrate;
  const channel = await guild.channels.create({
    name, type: ChannelType.GuildVoice, ...(category ? { parent: category.id } : {}), userLimit: prefs.limit ?? settings.defaultLimit,
    ...(prefs.bitrate ? { bitrate: Math.min(prefs.bitrate, maxBitrate) } : {}), permissionOverwrites: overwrites, reason: `Özel oda: ${member.user.username}`
  });
  const room: TempRoom = { channelId: channel.id, guildId: guild.id, ownerId: member.id, hubId: hub.id, panelMessageId: null, createdAt: now, ownerLeftAt: null };
  insertRoom(room);
  try { await member.voice.setChannel(channel, "Özel oda oluşturuldu"); }
  catch (error) {
    // The member left the hub while the room was being created.
    logger.info(`Özel oda sahibi taşınamadı, oda siliniyor (${guild.id}/${member.id}): ${String(error)}`);
    await dropRoom(guild, room, "Özel oda sahibi taşınamadı");
    return fail("Odaya taşınamadın.");
  }
  if (settings.sendPanel) await postPanel(guild, room, channel as VoiceChannel);
  return { ...ok("Odan hazır."), channelId: channel.id };
}

async function transferOwnership(guild: Guild, room: TempRoom, channel: VoiceChannel, newOwnerId: string): Promise<void> {
  await channel.permissionOverwrites.edit(newOwnerId, { ViewChannel: true, Connect: true, Speak: true }, { reason: "Özel oda sahibi değişti" });
  if (room.ownerId !== newOwnerId && room.ownerId !== guild.client.user?.id) await channel.permissionOverwrites.delete(room.ownerId, "Özel oda sahibi değişti").catch(() => null);
  setRoomOwner(room.channelId, newOwnerId);
  await refreshRoomPanel(guild, { ...room, ownerId: newOwnerId });
}

const isProtectedTarget = (guild: Guild, member: GuildMember) => member.id === guild.ownerId || member.permissions.has(P.Administrator) || member.permissions.has(P.ManageGuild);

/** Runs one room action for the actor. Owners and managers may act; claim needs presence in the room. */
export async function runRoomAction(guild: Guild, room: TempRoom, actorId: string, action: RoomAction): Promise<Result> {
  const channel = await voiceChannelOf(guild, room.channelId);
  if (!channel) { deleteRoomRow(room.channelId); return fail("Bu oda artık yok."); }
  const reason = `Özel oda: ${actorId}`;
  const isManager = actorId !== room.ownerId && await canControlRoom(guild, room, actorId);

  if (action.type === "claim") {
    if (room.ownerId === actorId) return fail("Bu oda zaten senin.");
    if (!channel.members.has(actorId)) return fail("Odayı devralmak için odada olmalısın.");
    if (channel.members.has(room.ownerId)) return fail("Oda sahibi hâlâ odada.");
    await transferOwnership(guild, room, channel, actorId);
    return ok("Odanın yeni sahibi sensin.");
  }
  if (!(actorId === room.ownerId || isManager)) return fail("Bu işlemi yalnızca oda sahibi yapabilir.");

  const target = "userId" in action ? await guild.members.fetch(action.userId).catch(() => null) : null;
  if ("userId" in action) {
    if (!target) return fail("Üye sunucuda bulunamadı.");
    if (target.user.bot) return fail("Botlara bu işlem uygulanamaz.");
    if (target.id === room.ownerId && action.type !== "permit") return fail("Oda sahibine bu işlem uygulanamaz.");
    if (action.type !== "permit" && action.type !== "unban" && target.id === actorId) return fail("Bu işlemi kendine uygulayamazsın.");
    if ((action.type === "ban" || action.type === "kick") && isProtectedTarget(guild, target) && !isManager) return fail("Yönetici yetkili üyelere bu işlem uygulanamaz.");
  }

  switch (action.type) {
    case "rename": {
      const name = sanitizeRoomName(action.name, "");
      if (!name) return fail("Geçerli bir oda adı yaz.");
      if (isBlockedRoomName(guild.id, name)) return fail("Oda adında uygunsuz kelime olamaz.");
      if (hitCooldown(`tv-rename:${channel.id}`, renameCooldownMs)) return fail("Oda adı çok sık değiştirilemez; bir dakika bekle.");
      await channel.setName(name, reason);
      updatePrefs(guild, room, actorId, (prefs) => { prefs.name = name; });
      return ok(`Oda adı **${name}** oldu.`);
    }
    case "limit": {
      if (!Number.isInteger(action.value) || action.value < 0 || action.value > 99) return fail("Limit 0–99 arasında olmalı (0 = sınırsız).");
      await channel.setUserLimit(action.value, reason);
      updatePrefs(guild, room, actorId, (prefs) => { prefs.limit = action.value; });
      return ok(action.value ? `Kullanıcı limiti **${action.value}** oldu.` : "Kullanıcı limiti kaldırıldı.");
    }
    case "bitrate": {
      const bits = action.value * 1000;
      if (!Number.isInteger(action.value) || action.value < 8 || bits > guild.maximumBitrate) return fail(`Ses kalitesi 8–${Math.floor(guild.maximumBitrate / 1000)} kbps arasında olmalı.`);
      await channel.setBitrate(bits, reason);
      updatePrefs(guild, room, actorId, (prefs) => { prefs.bitrate = bits; });
      return ok(`Ses kalitesi **${action.value} kbps** oldu.`);
    }
    case "lock": case "unlock": {
      const locked = action.type === "lock";
      await channel.permissionOverwrites.edit(guild.id, { Connect: locked ? false : null }, { reason });
      updatePrefs(guild, room, actorId, (prefs) => { prefs.locked = locked; });
      return ok(locked ? "Oda kilitlendi; yeni kimse katılamaz (izinliler hariç)." : "Oda kilidi açıldı.");
    }
    case "hide": case "show": {
      const hidden = action.type === "hide";
      await channel.permissionOverwrites.edit(guild.id, { ViewChannel: hidden ? false : null }, { reason });
      updatePrefs(guild, room, actorId, (prefs) => { prefs.hidden = hidden; });
      return ok(hidden ? "Oda gizlendi." : "Oda herkese görünür.");
    }
    case "permit": {
      await channel.permissionOverwrites.edit(target!.id, { ViewChannel: true, Connect: true }, { reason });
      updatePrefs(guild, room, actorId, (prefs) => { prefs.permitted = addListed(prefs.permitted, target!.id); prefs.banned = removeListed(prefs.banned, target!.id); });
      return ok(`<@${target!.id}> artık odaya girebilir.`);
    }
    case "ban": {
      await channel.permissionOverwrites.edit(target!.id, { ViewChannel: false, Connect: false }, { reason });
      if (target!.voice.channelId === channel.id) await target!.voice.disconnect(reason).catch(() => null);
      updatePrefs(guild, room, actorId, (prefs) => { prefs.banned = addListed(prefs.banned, target!.id); prefs.permitted = removeListed(prefs.permitted, target!.id); });
      return ok(`<@${target!.id}> odadan engellendi.`);
    }
    case "unban": {
      await channel.permissionOverwrites.delete(target!.id, reason).catch(() => null);
      updatePrefs(guild, room, actorId, (prefs) => { prefs.banned = removeListed(prefs.banned, target!.id); prefs.permitted = removeListed(prefs.permitted, target!.id); });
      return ok(`<@${target!.id}> için oda ayarı temizlendi.`);
    }
    case "kick": {
      if (target!.voice.channelId !== channel.id) return fail("Üye bu odada değil.");
      await target!.voice.disconnect(reason);
      return ok(`<@${target!.id}> odadan çıkarıldı.`);
    }
    case "transfer": {
      if (target!.voice.channelId !== channel.id) return fail("Odayı yalnızca odadaki birine devredebilirsin.");
      if (target!.id === room.ownerId) return fail("Bu üye zaten oda sahibi.");
      await transferOwnership(guild, room, channel, target!.id);
      return ok(`Oda sahipliği <@${target!.id}> kişisine devredildi.`);
    }
    case "reset": {
      const owner = await guild.members.fetch(room.ownerId).catch(() => null);
      const settings = getTempVoiceSettings(guild.id);
      const templated = owner ? renderRoomName(settings.nameTemplate, owner, guild.name, 1) : "Özel Oda";
      const name = isBlockedRoomName(guild.id, templated) ? "Özel Oda" : templated;
      const keep = new Set([room.ownerId, guild.client.user?.id]);
      for (const entry of [...channel.permissionOverwrites.cache.values()]) {
        if (entry.type === OverwriteType.Member && !keep.has(entry.id)) await channel.permissionOverwrites.delete(entry.id, reason).catch(() => null);
      }
      await channel.permissionOverwrites.edit(guild.id, { Connect: null, ViewChannel: null }, { reason });
      await channel.edit({ name, userLimit: settings.defaultLimit, bitrate: Math.min(64_000, guild.maximumBitrate), reason });
      if (actorId === room.ownerId) clearPrefs(guild.id, actorId);
      return ok("Oda varsayılan ayarlara döndürüldü.");
    }
    case "delete": {
      await dropRoom(guild, room, reason);
      return ok("Oda silindi.");
    }
  }
}

/** Like runRoomAction, but turns Discord API failures into a readable result and refreshes the panel. */
export async function performRoomAction(guild: Guild, room: TempRoom, actorId: string, action: RoomAction, refresh = true): Promise<Result> {
  try {
    const result = await runRoomAction(guild, room, actorId, action);
    if (refresh && result.ok && action.type !== "delete") { const current = getRoom(room.channelId); if (current) await refreshRoomPanel(guild, current); }
    return result;
  } catch (error) {
    logger.warn(`Özel oda işlemi başarısız (${guild.id}/${room.channelId}/${action.type}): ${String(error)}`);
    return fail("İşlem uygulanamadı. Botun kanal üzerindeki yetkilerini kontrol et.");
  }
}

/** The room the member is currently in, otherwise the one they own. */
export function roomForMember(guild: Guild, member: GuildMember): TempRoom | null {
  const current = member.voice.channelId ? getRoom(member.voice.channelId) : null;
  return current ?? roomOwnedBy(guild.id, member.id);
}

async function enqueue(guildId: string, work: () => Promise<void>): Promise<void> {
  const previous = queues.get(guildId) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(work);
  queues.set(guildId, current);
  try { await current; } finally { if (queues.get(guildId) === current) queues.delete(guildId); }
}

async function afterLeave(guild: Guild, room: TempRoom, leaverId: string, now: number): Promise<void> {
  const channel = await voiceChannelOf(guild, room.channelId);
  if (!channel) { deleteRoomRow(room.channelId); return; }
  if (humansIn(channel).size === 0) { await dropRoom(guild, room, "Özel oda boşaldı"); return; }
  if (leaverId === room.ownerId && !channel.members.has(room.ownerId)) setOwnerLeftAt(room.channelId, now);
}

/** Voice state hook: hub joins create rooms, empty rooms disappear, the owner's absence starts the transfer timer. */
export async function handleTempVoiceUpdate(oldState: VoiceState, newState: VoiceState, now = Date.now()): Promise<void> {
  const guild = newState.guild;
  await enqueue(guild.id, async () => {
    const settings = getTempVoiceSettings(guild.id);
    if (newState.channelId && newState.channelId !== oldState.channelId) {
      const hub = settings.enabled && settings.hubChannelIds.includes(newState.channelId) ? newState.channel : null;
      if (hub && newState.member && !creating.has(`${guild.id}:${newState.id}`)) {
        creating.add(`${guild.id}:${newState.id}`);
        try {
          const outcome = await createRoom(guild, newState.member, hub, now);
          // A refused member would otherwise stay parked in the hub.
          if (!outcome.ok && !outcome.channelId && newState.member.voice.channelId === hub.id) await newState.member.voice.disconnect(outcome.message).catch(() => null);
        } catch (error) {
          logger.error(`Özel oda oluşturulamadı (${guild.id}/${newState.id}).`, error);
          if (newState.member.voice.channelId === hub.id) await newState.member.voice.disconnect("Özel oda oluşturulamadı").catch(() => null);
        } finally { creating.delete(`${guild.id}:${newState.id}`); }
      }
      const joined = getRoom(newState.channelId);
      if (joined && joined.ownerId === newState.id && joined.ownerLeftAt) setOwnerLeftAt(joined.channelId, null);
    }
    if (oldState.channelId && oldState.channelId !== newState.channelId) {
      const left = getRoom(oldState.channelId);
      if (left) await afterLeave(guild, left, oldState.id, now);
    }
  });
}

/** Periodic safety net: removes rooms of deleted channels, empties and missed owner changes. */
export async function sweepTempVoice(client: LexnayClient, now = Date.now()): Promise<number> {
  let changed = 0;
  for (const room of roomsForGuilds([...client.guilds.cache.keys()])) {
    const guild = client.guilds.cache.get(room.guildId);
    if (!guild) continue;
    try {
      await enqueue(guild.id, async () => {
        const current = getRoom(room.channelId);
        if (!current) return;
        const channel = await voiceChannelOf(guild, current.channelId);
        if (!channel) { deleteRoomRow(current.channelId); changed++; return; }
        const humans = humansIn(channel);
        // A new room may still be waiting for its owner's voice state to arrive from Discord.
        if (now - current.createdAt < newRoomGraceMs) return;
        if (humans.size === 0) { await dropRoom(guild, current, "Özel oda boşaldı"); changed++; return; }
        if (channel.members.has(current.ownerId)) { if (current.ownerLeftAt) setOwnerLeftAt(current.channelId, null); return; }
        if (!current.ownerLeftAt) { setOwnerLeftAt(current.channelId, now); return; }
        const settings: TempVoiceSettings = getTempVoiceSettings(guild.id);
        if (now - current.ownerLeftAt < settings.transferSeconds * 1000) return;
        const heir = humans.first();
        if (!heir) return;
        await transferOwnership(guild, current, channel, heir.id);
        changed++;
      });
    } catch (error) { logger.warn(`Özel oda taraması başarısız (${room.guildId}/${room.channelId}): ${String(error)}`); }
  }
  return changed;
}

/** Channel deleted by hand: forget the room, and drop a deleted hub or category from the settings. */
export function forgetDeletedChannel(guildId: string, channelId: string): void {
  if (getRoom(channelId)) deleteRoomRow(channelId);
  const settings = getTempVoiceSettings(guildId);
  if (!settings.hubChannelIds.includes(channelId) && settings.categoryId !== channelId) return;
  try {
    saveTempVoiceSettings(guildId, {
      hubChannelIds: settings.hubChannelIds.filter((id) => id !== channelId), categoryId: settings.categoryId === channelId ? null : settings.categoryId,
      ...(settings.hubChannelIds.filter((id) => id !== channelId).length === 0 ? { enabled: false } : {})
    });
  } catch (error) { logger.warn(`Özel oda ayarı güncellenemedi (${guildId}): ${String(error)}`); }
}
