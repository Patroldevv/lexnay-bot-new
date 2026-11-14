import { sqlite } from "../database/index.js";

export type EscalationAction = "warn" | "timeout" | "jail" | "kick" | "ban";
export interface EscalationStep { strikes: number; action: EscalationAction; seconds: number }
export interface AdvancedProtection {
  raid: { enabled: boolean; joinLimit: number; windowSeconds: number; durationMinutes: number; jailMinutes: number; accountAgeDays: number };
  escalation: { enabled: boolean; recordWarns: boolean; windowMinutes: number; strikeCooldownSeconds: number; steps: EscalationStep[] };
  bots: { enabled: boolean; allowedBotIds: string[] };
  staff: { enabled: boolean; multiplier: number; timeoutSeconds: number };
  revision: number;
}
export type AdvancedProtectionPatch = {
  raid?: Partial<AdvancedProtection["raid"]>;
  escalation?: Partial<AdvancedProtection["escalation"]>;
  bots?: Partial<AdvancedProtection["bots"]>;
  staff?: Partial<AdvancedProtection["staff"]>;
};

/** Validation failure whose message is safe to show to the administrator. */
export class ProtectionInputError extends Error {}

export const maxTimeoutSeconds = 28 * 86_400;
export const maxEscalationSteps = 10;
export const defaultSteps: EscalationStep[] = [
  { strikes: 3, action: "timeout", seconds: 600 },
  { strikes: 5, action: "jail", seconds: 3600 },
  { strikes: 8, action: "kick", seconds: 0 }
];
const defaults = (): AdvancedProtection => ({
  raid: { enabled: false, joinLimit: 8, windowSeconds: 10, durationMinutes: 10, jailMinutes: 0, accountAgeDays: 0 },
  escalation: { enabled: false, recordWarns: true, windowMinutes: 60, strikeCooldownSeconds: 30, steps: defaultSteps.map(step => ({ ...step })) },
  bots: { enabled: false, allowedBotIds: [] },
  staff: { enabled: true, multiplier: 3, timeoutSeconds: 300 },
  revision: 0
});

const cache = new Map<string, { value: AdvancedProtection; at: number }>();
const cacheMs = 5_000;
const idPattern = /^\d{17,20}$/;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const integer = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max ? value : fallback;
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);

/** Tolerant reader: stored JSON is repaired field by field instead of rejected. */
export function normalizeAdvancedProtection(raw: unknown, revision = 0): AdvancedProtection {
  const base = defaults();
  const source = isObject(raw) ? raw : {};
  const raid = isObject(source.raid) ? source.raid : {}, escalation = isObject(source.escalation) ? source.escalation : {};
  const bots = isObject(source.bots) ? source.bots : {}, staff = isObject(source.staff) ? source.staff : {};
  const steps = Array.isArray(escalation.steps) ? normalizeSteps(escalation.steps) : base.escalation.steps;
  return {
    raid: {
      enabled: bool(raid.enabled, base.raid.enabled), joinLimit: integer(raid.joinLimit, base.raid.joinLimit, 2, 100),
      windowSeconds: integer(raid.windowSeconds, base.raid.windowSeconds, 3, 300), durationMinutes: integer(raid.durationMinutes, base.raid.durationMinutes, 1, 1440),
      jailMinutes: integer(raid.jailMinutes, base.raid.jailMinutes, 0, 10_080), accountAgeDays: integer(raid.accountAgeDays, base.raid.accountAgeDays, 0, 365)
    },
    escalation: {
      enabled: bool(escalation.enabled, base.escalation.enabled), recordWarns: bool(escalation.recordWarns, base.escalation.recordWarns),
      windowMinutes: integer(escalation.windowMinutes, base.escalation.windowMinutes, 1, 1440),
      strikeCooldownSeconds: integer(escalation.strikeCooldownSeconds, base.escalation.strikeCooldownSeconds, 5, 600), steps
    },
    bots: { enabled: bool(bots.enabled, base.bots.enabled), allowedBotIds: Array.isArray(bots.allowedBotIds) ? [...new Set(bots.allowedBotIds.filter((id): id is string => typeof id === "string" && idPattern.test(id)))].slice(0, 100) : [] },
    staff: { enabled: bool(staff.enabled, base.staff.enabled), multiplier: integer(staff.multiplier, base.staff.multiplier, 2, 10), timeoutSeconds: integer(staff.timeoutSeconds, base.staff.timeoutSeconds, 10, maxTimeoutSeconds) },
    revision
  };
}

function normalizeSteps(list: unknown[]): EscalationStep[] {
  const byStrikes = new Map<number, EscalationStep>();
  for (const item of list) {
    if (!isObject(item)) continue;
    const strikes = integer(item.strikes, 0, 1, 100);
    const action = item.action;
    if (!strikes || (action !== "warn" && action !== "timeout" && action !== "jail" && action !== "kick" && action !== "ban")) continue;
    const seconds = action === "timeout" ? integer(item.seconds, 600, 10, maxTimeoutSeconds) : action === "jail" ? integer(item.seconds, 0, 0, 365 * 86_400) : 0;
    byStrikes.set(strikes, { strikes, action, seconds });
  }
  return [...byStrikes.values()].sort((a, b) => a.strikes - b.strikes).slice(0, maxEscalationSteps);
}

export function getAdvancedProtection(guildId: string, now = Date.now()): AdvancedProtection {
  const hit = cache.get(guildId);
  if (hit && now - hit.at < cacheMs) return hit.value;
  const row = sqlite.prepare("SELECT settings_json,revision FROM protection_advanced WHERE guild_id=?").get(guildId);
  let parsed: unknown = {};
  try { parsed = row ? JSON.parse(String(row.settings_json)) : {}; } catch { /* Corrupt JSON falls back to defaults. */ }
  const value = normalizeAdvancedProtection(parsed, Number(row?.revision ?? 0));
  if (cache.size >= 2000) cache.delete(cache.keys().next().value!);
  cache.set(guildId, { value, at: now });
  return value;
}

/** Strict writer: invalid input is rejected with a message the panel can show. */
export function saveAdvancedProtection(guildId: string, patch: AdvancedProtectionPatch): AdvancedProtection {
  const current = getAdvancedProtection(guildId, Date.now() + cacheMs + 1);
  const next: AdvancedProtection = {
    raid: { ...current.raid, ...patch.raid }, escalation: { ...current.escalation, ...patch.escalation },
    bots: { ...current.bots, ...patch.bots }, staff: { ...current.staff, ...patch.staff }, revision: current.revision + 1
  };
  const checks: [string, number, number, number][] = [
    ["Raid katılım limiti", next.raid.joinLimit, 2, 100], ["Raid zaman aralığı (sn)", next.raid.windowSeconds, 3, 300],
    ["Raid süresi (dk)", next.raid.durationMinutes, 1, 1440], ["Raid jail süresi (dk)", next.raid.jailMinutes, 0, 10_080],
    ["Hesap yaşı (gün)", next.raid.accountAgeDays, 0, 365], ["İhlal penceresi (dk)", next.escalation.windowMinutes, 1, 1440],
    ["İhlal bekleme süresi (sn)", next.escalation.strikeCooldownSeconds, 5, 600], ["Yetkili çarpanı", next.staff.multiplier, 2, 10],
    ["Yetkili timeout süresi (sn)", next.staff.timeoutSeconds, 10, maxTimeoutSeconds]
  ];
  for (const [label, value, min, max] of checks) if (!Number.isSafeInteger(value) || value < min || value > max) throw new ProtectionInputError(`${label} ${min}–${max} arasında tam sayı olmalı.`);
  if (next.escalation.steps.length > maxEscalationSteps) throw new ProtectionInputError(`En fazla ${maxEscalationSteps} basamak tanımlanabilir.`);
  if (next.bots.allowedBotIds.length > 100 || next.bots.allowedBotIds.some(id => !idPattern.test(id))) throw new ProtectionInputError("İzinli bot listesi en fazla 100 geçerli ID içerebilir.");
  next.bots.allowedBotIds = [...new Set(next.bots.allowedBotIds)];
  const normalized = normalizeAdvancedProtection(next, next.revision);
  const { revision: _revision, ...json } = normalized;
  sqlite.prepare("INSERT INTO protection_advanced(guild_id,settings_json,revision) VALUES(?,?,?) ON CONFLICT(guild_id) DO UPDATE SET settings_json=excluded.settings_json,revision=excluded.revision")
    .run(guildId, JSON.stringify(json), normalized.revision);
  cache.delete(guildId);
  return normalized;
}

const actionAliases: Record<string, EscalationAction> = {
  warn: "warn", uyar: "warn", uyarı: "warn", uyari: "warn",
  timeout: "timeout", zamanaşımı: "timeout", zamanasimi: "timeout", sustur: "timeout",
  jail: "jail", kick: "kick", at: "kick", ban: "ban", yasakla: "ban"
};
export const actionLabels: Record<EscalationAction, string> = { warn: "Uyarı", timeout: "Zamanaşımı", jail: "Jail", kick: "Atma", ban: "Yasaklama" };

/** "3:timeout:600, 5:jail:3600, 8:kick" → steps; seconds apply to timeout and jail only. */
export function parseSteps(input: string): EscalationStep[] {
  const parts = input.split(/[\n,;]+/).map(part => part.trim()).filter(Boolean);
  if (!parts.length) throw new ProtectionInputError("En az bir basamak yazın. Örnek: 3:timeout:600");
  if (parts.length > maxEscalationSteps) throw new ProtectionInputError(`En fazla ${maxEscalationSteps} basamak yazılabilir.`);
  const seen = new Set<number>();
  const steps = parts.map(part => {
    const [rawStrikes = "", rawAction = "", rawSeconds] = part.split(":").map(piece => piece.trim());
    const strikes = Number(rawStrikes), action = actionAliases[rawAction.toLocaleLowerCase("tr-TR")];
    if (!/^\d+$/.test(rawStrikes) || strikes < 1 || strikes > 100) throw new ProtectionInputError(`"${part}": ihlal sayısı 1–100 olmalı.`);
    if (!action) throw new ProtectionInputError(`"${part}": işlem uyar, timeout, jail, kick veya ban olmalı.`);
    if (seen.has(strikes)) throw new ProtectionInputError(`${strikes}. ihlal için birden fazla işlem yazılmış.`);
    seen.add(strikes);
    if (action !== "timeout" && action !== "jail") return { strikes, action, seconds: 0 } satisfies EscalationStep;
    const min = action === "timeout" ? 10 : 0, max = action === "timeout" ? maxTimeoutSeconds : 365 * 86_400;
    if (rawSeconds !== undefined && rawSeconds !== "" && !/^\d+$/.test(rawSeconds)) throw new ProtectionInputError(`"${part}": süre saniye cinsinden tam sayı olmalı.`);
    const seconds = rawSeconds ? Number(rawSeconds) : action === "timeout" ? 600 : 0;
    if (!Number.isSafeInteger(seconds) || seconds < min || seconds > max) throw new ProtectionInputError(`"${part}": süre ${min}–${max} saniye olmalı.`);
    return { strikes, action, seconds } satisfies EscalationStep;
  });
  return steps.sort((a, b) => a.strikes - b.strikes);
}

export function formatSteps(steps: EscalationStep[]): string {
  return steps.map(step => `${step.strikes}:${step.action}${step.action === "timeout" || (step.action === "jail" && step.seconds) ? `:${step.seconds}` : ""}`).join(", ");
}

export function describeStep(step: EscalationStep): string {
  const time = step.seconds >= 3600 ? `${Math.round(step.seconds / 360) / 10} sa` : step.seconds >= 60 ? `${Math.round(step.seconds / 6) / 10} dk` : `${step.seconds} sn`;
  return `${step.strikes}. ihlal → ${actionLabels[step.action]}${step.action === "timeout" || (step.action === "jail" && step.seconds) ? ` (${time})` : step.action === "jail" ? " (süresiz)" : ""}`;
}

/** Parses a list of bot IDs or mentions separated by spaces, commas or lines. */
export function parseBotIds(input: string): string[] {
  const ids = input.split(/[\s,;]+/).map(token => token.replace(/[<@!>]/g, "")).filter(Boolean);
  if (ids.some(id => !idPattern.test(id))) throw new ProtectionInputError("Bot ID'leri 17–20 haneli sayı olmalı.");
  if (new Set(ids).size > 100) throw new ProtectionInputError("En fazla 100 bot izinli olabilir.");
  return [...new Set(ids)];
}

export function pickStep(steps: EscalationStep[], count: number): EscalationStep | undefined {
  return steps.find(step => step.strikes === count);
}

/** Counts a violation unless one was already counted within the cooldown, so a burst is one incident. */
export function registerStrike(guildId: string, userId: string, rule: string, settings: AdvancedProtection["escalation"], now = Date.now()): { counted: boolean; count: number } {
  const since = now - settings.windowMinutes * 60_000;
  const last = Number(sqlite.prepare("SELECT MAX(created_at) AS at FROM protection_strikes WHERE guild_id=? AND user_id=?").get(guildId, userId)?.at ?? 0);
  const countSql = "SELECT COUNT(*) AS n FROM protection_strikes WHERE guild_id=? AND user_id=? AND created_at>=?";
  if (last && now - last < settings.strikeCooldownSeconds * 1000) return { counted: false, count: Number(sqlite.prepare(countSql).get(guildId, userId, since)?.n ?? 0) };
  sqlite.prepare("INSERT INTO protection_strikes(guild_id,user_id,rule,created_at) VALUES(?,?,?,?)").run(guildId, userId, rule, now);
  return { counted: true, count: Number(sqlite.prepare(countSql).get(guildId, userId, since)?.n ?? 0) };
}

export function clearStrikes(guildId: string, userId: string): void {
  sqlite.prepare("DELETE FROM protection_strikes WHERE guild_id=? AND user_id=?").run(guildId, userId);
}

export function pruneStrikes(now = Date.now()): void {
  sqlite.prepare("DELETE FROM protection_strikes WHERE created_at<?").run(now - 2 * 86_400_000);
}
