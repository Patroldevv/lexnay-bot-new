import { clip } from "./text.js";
import { sqlite } from "../database/index.js";

export interface TempVoiceSettings {
  enabled: boolean;
  hubChannelIds: string[];
  categoryId: string | null;
  nameTemplate: string;
  defaultLimit: number;
  maxRooms: number;
  createCooldownSeconds: number;
  transferSeconds: number;
  managerRoleIds: string[];
  creatorRoleIds: string[];
  sendPanel: boolean;
  rememberPrefs: boolean;
  revision: number;
}
export type TempVoicePatch = Partial<Omit<TempVoiceSettings, "revision">>;
export interface TempRoom { channelId: string; guildId: string; ownerId: string; hubId: string | null; panelMessageId: string | null; createdAt: number; ownerLeftAt: number | null }
export interface UserPrefs { name?: string; limit?: number; locked?: boolean; hidden?: boolean; bitrate?: number; permitted?: string[]; banned?: string[] }

/** Validation failure whose message is safe to show to the administrator. */
export class TempVoiceInputError extends Error {}

export const maxHubs = 5, maxRoleChoices = 10, maxListedUsers = 25;
/** Voice time spent in any temporary room is counted under this single statistics channel id. */
export const TEMPVOICE_BUCKET = "tempvoice";
const idPattern = /^\d{17,20}$/;
const defaults = (): TempVoiceSettings => ({
  enabled: false, hubChannelIds: [], categoryId: null, nameTemplate: "{kullanici} odası", defaultLimit: 0, maxRooms: 50,
  createCooldownSeconds: 10, transferSeconds: 30, managerRoleIds: [], creatorRoleIds: [], sendPanel: true, rememberPrefs: true, revision: 0
});

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const integer = (value: unknown, fallback: number, min: number, max: number) => (typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max ? value : fallback);
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
const ids = (value: unknown, max: number) => (Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string" && idPattern.test(id)))].slice(0, max) : []);

export function normalizeTempVoiceSettings(raw: unknown, revision = 0): TempVoiceSettings {
  const base = defaults(), source = isObject(raw) ? raw : {};
  const template = typeof source.nameTemplate === "string" && source.nameTemplate.trim() && source.nameTemplate.length <= 60 ? source.nameTemplate : base.nameTemplate;
  return {
    enabled: bool(source.enabled, base.enabled), hubChannelIds: ids(source.hubChannelIds, maxHubs),
    categoryId: typeof source.categoryId === "string" && idPattern.test(source.categoryId) ? source.categoryId : null,
    nameTemplate: template, defaultLimit: integer(source.defaultLimit, base.defaultLimit, 0, 99), maxRooms: integer(source.maxRooms, base.maxRooms, 1, 200),
    createCooldownSeconds: integer(source.createCooldownSeconds, base.createCooldownSeconds, 0, 600), transferSeconds: integer(source.transferSeconds, base.transferSeconds, 5, 600),
    managerRoleIds: ids(source.managerRoleIds, maxRoleChoices), creatorRoleIds: ids(source.creatorRoleIds, maxRoleChoices),
    sendPanel: bool(source.sendPanel, base.sendPanel), rememberPrefs: bool(source.rememberPrefs, base.rememberPrefs), revision
  };
}

const cache = new Map<string, { value: TempVoiceSettings; at: number }>();
const cacheMs = 5_000;

export function getTempVoiceSettings(guildId: string, now = Date.now()): TempVoiceSettings {
  const hit = cache.get(guildId);
  if (hit && now - hit.at < cacheMs) return hit.value;
  const row = sqlite.prepare("SELECT settings_json,revision FROM tempvoice_settings WHERE guild_id=?").get(guildId);
  let parsed: unknown = {};
  try { parsed = row ? JSON.parse(String(row.settings_json)) : {}; } catch { /* Corrupt JSON falls back to defaults. */ }
  const value = normalizeTempVoiceSettings(parsed, Number(row?.revision ?? 0));
  if (cache.size >= 2000) cache.delete(cache.keys().next().value!);
  cache.set(guildId, { value, at: now });
  return value;
}

export function saveTempVoiceSettings(guildId: string, patch: TempVoicePatch): TempVoiceSettings {
  const current = getTempVoiceSettings(guildId, Date.now() + cacheMs + 1);
  const next = { ...current, ...patch };
  const checks: [string, number, number, number][] = [
    ["Varsayılan limit", next.defaultLimit, 0, 99], ["Toplam oda sınırı", next.maxRooms, 1, 200],
    ["Oluşturma bekleme süresi (sn)", next.createCooldownSeconds, 0, 600], ["Devir süresi (sn)", next.transferSeconds, 5, 600]
  ];
  for (const [label, value, min, max] of checks) if (!Number.isSafeInteger(value) || value < min || value > max) throw new TempVoiceInputError(`${label} ${min}–${max} arasında tam sayı olmalı.`);
  const template = typeof next.nameTemplate === "string" ? next.nameTemplate.trim() : "";
  if (!template || template.length > 60) throw new TempVoiceInputError("Oda adı şablonu 1–60 karakter olmalı.");
  if (next.hubChannelIds.length > maxHubs || next.hubChannelIds.some(id => !idPattern.test(id))) throw new TempVoiceInputError(`En fazla ${maxHubs} oluşturma kanalı seçilebilir.`);
  if (next.categoryId !== null && !idPattern.test(next.categoryId)) throw new TempVoiceInputError("Geçersiz kategori.");
  for (const list of [next.managerRoleIds, next.creatorRoleIds]) if (list.length > maxRoleChoices || list.some(id => !idPattern.test(id))) throw new TempVoiceInputError(`En fazla ${maxRoleChoices} rol seçilebilir.`);
  next.nameTemplate = template;
  const normalized = normalizeTempVoiceSettings({ ...next }, current.revision + 1);
  const { revision: _revision, ...json } = normalized;
  sqlite.prepare("INSERT INTO tempvoice_settings(guild_id,settings_json,revision) VALUES(?,?,?) ON CONFLICT(guild_id) DO UPDATE SET settings_json=excluded.settings_json,revision=excluded.revision")
    .run(guildId, JSON.stringify(json), normalized.revision);
  cache.delete(guildId);
  return normalized;
}

const toRoom = (row: Record<string, unknown>): TempRoom => ({
  channelId: String(row.channel_id), guildId: String(row.guild_id), ownerId: String(row.owner_id), hubId: row.hub_id == null ? null : String(row.hub_id),
  panelMessageId: row.panel_message_id == null ? null : String(row.panel_message_id), createdAt: Number(row.created_at), ownerLeftAt: row.owner_left_at == null ? null : Number(row.owner_left_at)
});

export const getRoom = (channelId: string): TempRoom | null => {
  const row = sqlite.prepare("SELECT * FROM tempvoice_rooms WHERE channel_id=?").get(channelId);
  return row ? toRoom(row) : null;
};
export const isTempRoom = (channelId: string): boolean => sqlite.prepare("SELECT 1 AS x FROM tempvoice_rooms WHERE channel_id=?").get(channelId) !== undefined;
export const roomOwnedBy = (guildId: string, ownerId: string): TempRoom | null => {
  const row = sqlite.prepare("SELECT * FROM tempvoice_rooms WHERE guild_id=? AND owner_id=? ORDER BY created_at LIMIT 1").get(guildId, ownerId);
  return row ? toRoom(row) : null;
};
export const listRooms = (guildId: string): TempRoom[] => sqlite.prepare("SELECT * FROM tempvoice_rooms WHERE guild_id=? ORDER BY created_at").all(guildId).map(toRoom);
export const roomsForGuilds = (guildIds: string[]): TempRoom[] => {
  if (!guildIds.length) return [];
  return sqlite.prepare(`SELECT * FROM tempvoice_rooms WHERE guild_id IN (${guildIds.map(() => "?").join(",")})`).all(...guildIds).map(toRoom);
};
export const countRooms = (guildId: string): number => Number(sqlite.prepare("SELECT COUNT(*) AS n FROM tempvoice_rooms WHERE guild_id=?").get(guildId)?.n ?? 0);
export function insertRoom(room: Omit<TempRoom, "ownerLeftAt">): void {
  sqlite.prepare("INSERT OR REPLACE INTO tempvoice_rooms(channel_id,guild_id,owner_id,hub_id,panel_message_id,created_at,owner_left_at) VALUES(?,?,?,?,?,?,NULL)")
    .run(room.channelId, room.guildId, room.ownerId, room.hubId, room.panelMessageId, room.createdAt);
}
export const deleteRoomRow = (channelId: string): void => { sqlite.prepare("DELETE FROM tempvoice_rooms WHERE channel_id=?").run(channelId); };
export const setRoomOwner = (channelId: string, ownerId: string): void => { sqlite.prepare("UPDATE tempvoice_rooms SET owner_id=?,owner_left_at=NULL WHERE channel_id=?").run(ownerId, channelId); };
export const setOwnerLeftAt = (channelId: string, at: number | null): void => { sqlite.prepare("UPDATE tempvoice_rooms SET owner_left_at=? WHERE channel_id=?").run(at, channelId); };
export const setPanelMessage = (channelId: string, messageId: string | null): void => { sqlite.prepare("UPDATE tempvoice_rooms SET panel_message_id=? WHERE channel_id=?").run(messageId, channelId); };

export function getPrefs(guildId: string, userId: string): UserPrefs {
  const row = sqlite.prepare("SELECT prefs_json FROM tempvoice_prefs WHERE guild_id=? AND user_id=?").get(guildId, userId);
  if (!row) return {};
  try {
    const raw = JSON.parse(String(row.prefs_json));
    if (!isObject(raw)) return {};
    const prefs: UserPrefs = {};
    if (typeof raw.name === "string" && raw.name.trim()) prefs.name = clip(raw.name, 100);
    if (typeof raw.limit === "number" && Number.isSafeInteger(raw.limit) && raw.limit >= 0 && raw.limit <= 99) prefs.limit = raw.limit;
    if (typeof raw.locked === "boolean") prefs.locked = raw.locked;
    if (typeof raw.hidden === "boolean") prefs.hidden = raw.hidden;
    if (typeof raw.bitrate === "number" && Number.isSafeInteger(raw.bitrate) && raw.bitrate >= 8_000 && raw.bitrate <= 384_000) prefs.bitrate = raw.bitrate;
    prefs.permitted = ids(raw.permitted, maxListedUsers); prefs.banned = ids(raw.banned, maxListedUsers);
    return prefs;
  } catch { return {}; }
}
export function savePrefs(guildId: string, userId: string, prefs: UserPrefs, now = Date.now()): void {
  sqlite.prepare("INSERT INTO tempvoice_prefs(guild_id,user_id,prefs_json,updated_at) VALUES(?,?,?,?) ON CONFLICT(guild_id,user_id) DO UPDATE SET prefs_json=excluded.prefs_json,updated_at=excluded.updated_at")
    .run(guildId, userId, JSON.stringify(prefs), now);
}
export const clearPrefs = (guildId: string, userId: string): void => { sqlite.prepare("DELETE FROM tempvoice_prefs WHERE guild_id=? AND user_id=?").run(guildId, userId); };
