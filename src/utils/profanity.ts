import { clip } from "./text.js";
import { sqlite } from "../database/index.js";

export type ProfanityAction = "delete" | "warn" | "timeout";
export type BuiltinLevel = "standard" | "strict";
export interface ProfanitySettings {
  enabled: boolean;
  useBuiltin: boolean;
  /** "standard": clear profanity only. "strict": also common insults such as "aptal" or "salak". */
  builtinLevel: BuiltinLevel;
  words: string[];
  allowWords: string[];
  actions: ProfanityAction[];
  timeoutSeconds: number;
  exemptRoleIds: string[];
  exemptChannelIds: string[];
  filterRoomNames: boolean;
  revision: number;
}
export type ProfanityPatch = Partial<Omit<ProfanitySettings, "revision">>;

/** Validation failure whose message is safe to show to the administrator. */
export class ProfanityInputError extends Error {}

export const maxWords = 200, maxAllowWords = 100, maxExemptRoles = 10, maxExemptChannels = 25, maxWordLength = 32;
const idPattern = /^\d{17,20}$/;
const allActions: readonly ProfanityAction[] = ["delete", "warn", "timeout"];
const defaults = (): ProfanitySettings => ({
  enabled: false, useBuiltin: true, builtinLevel: "standard", words: [], allowWords: [], actions: ["delete", "warn"], timeoutSeconds: 60,
  exemptRoleIds: [], exemptChannelIds: [], filterRoomNames: true, revision: 0
});

// ---- Matching -------------------------------------------------------------------------------------------------

type Mode = "exact" | "prefix" | "suffix" | "contains";
interface Pattern { raw: string; text: string; mode: Mode; loose: boolean }

const turkishLetters = "çğıöşü";
const looseMap: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" };
const leet: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t" };
const symbolLeet: Record<string, string> = { "@": "a", "$": "s", "!": "i" };
const collapse = (value: string) => value.replace(/(.)\1+/gu, "$1");

/** Keeps Turkish letters, drops other accents (é → e). */
function strictForm(value: string): string {
  let out = "";
  for (const char of value) out += turkishLetters.includes(char) ? char : char.normalize("NFD").replace(/\p{M}/gu, "");
  return collapse(out);
}
const looseForm = (strict: string): string => collapse([...strict].map((char) => looseMap[char] ?? char).join(""));

/** Links, custom emoji and mentions are not typed words: their names and paths are never judged. */
const nonText = /(?:https?:\/\/|www\.)[^\s<>]+|<a?:\w+:\d+>|<(?:@[!&]?|#)\d+>/giu;

function prepare(text: string): string {
  let out = text.replace(nonText, " ").normalize("NFKC").replace(/[\p{Cf}­]/gu, "").toLocaleLowerCase("tr-TR");
  // "s i k t i r" and "s.i.k.t.i.r" are one word written with separators.
  out = out.replace(/(?<![\p{L}\p{N}])(?:\p{L}[\s._\-*]+){2,}\p{L}(?![\p{L}\p{N}])/gu, (spaced) => spaced.replace(/[\s._\-*]+/gu, ""));
  return out.replace(/(?<=\p{L})[@$!](?=\p{L})/gu, (symbol) => symbolLeet[symbol] ?? symbol);
}

export interface Tokens { strict: string[]; loose: string[] }
export function tokenize(text: string): Tokens {
  const strict: string[] = [], loose: string[] = [];
  for (const raw of prepare(text).split(/[^\p{L}\p{N}]+/u)) {
    if (!raw) continue;
    const token = /\p{L}/u.test(raw) ? [...raw].map((char) => leet[char] ?? char).join("") : raw;
    const folded = strictForm(token);
    strict.push(folded); loose.push(looseForm(folded));
  }
  return { strict, loose };
}

function parsePattern(raw: string, loose: boolean): Pattern | null {
  const trimmed = raw.trim().toLocaleLowerCase("tr-TR");
  const start = trimmed.startsWith("*"), end = trimmed.endsWith("*");
  const core = trimmed.replace(/^\*+|\*+$/g, "");
  if (!core) return null;
  const folded = strictForm(core);
  const text = loose ? looseForm(folded) : folded;
  return { raw: trimmed, text, loose, mode: start && end ? "contains" : end ? "prefix" : start ? "suffix" : "exact" };
}

const matches = (token: string, pattern: Pattern): boolean =>
  pattern.mode === "exact" ? token === pattern.text : pattern.mode === "prefix" ? token.startsWith(pattern.text)
    : pattern.mode === "suffix" ? token.endsWith(pattern.text) : token.includes(pattern.text);

/**
 * Ambiguous roots ("sik", "pic") are matched with Turkish letters intact, so "sık" (frequent) and "pic" (picture)
 * stay clean. Unambiguous ones are matched after folding, so "ORSPU" and "orospu" are the same word.
 */
const builtinStrict = [
  "sik", "sikt*", "siker*", "sikeyim*", "sikik*", "sikim*", "piç", "piçlik*", "piçler*", "sıçayım*", "sıçarım*", "sıçtığım*"
];
const builtinLoose = [
  "amk", "aq", "amq", "siktir*", "orospu*", "orspu*", "yarak*", "amcik*", "amcuk*", "aminakoy*", "aminakod*", "gotveren*", "gotunu*", "gotlek*", "gotos*",
  "tasak*", "saksocu*", "pezevenk*", "ibne*", "kahpe*", "kaltak*", "surtuk*", "yavsak*", "gavat*",
  // English profanity that is common in chat; kept to forms that are never ordinary words.
  "fuck*", "motherfuck*", "bitch*", "asshole*", "cunt*", "nigger*", "nigga*", "faggot*", "whore*"
];
// Milder insults. Only the "strict" level uses them, because some servers allow banter.
const builtinInsults = ["aptal*", "salak*", "gerizekali*", "dangalak*", "embesil*", "beyinsiz*", "serefsiz*", "haysiyetsiz*", "pust*", "andaval*", "mankafa*"];
const compile = (words: string[], loose: boolean) => words.map((word) => parsePattern(word, loose)).filter((pattern): pattern is Pattern => pattern !== null);
const standardPatterns: Pattern[] = [...compile(builtinStrict, false), ...compile(builtinLoose, true)];
const strictPatterns: Pattern[] = [...standardPatterns, ...compile(builtinInsults, true)];

const customPatterns = (words: string[]): Pattern[] => words.flatMap((word) => [parsePattern(word, false), parsePattern(word, true)]).filter((pattern): pattern is Pattern => pattern !== null);

/** Returns the rule that matched (for administrators only), or null when the text is clean. */
export function findProfanity(text: string, settings: Pick<ProfanitySettings, "useBuiltin" | "words" | "allowWords"> & { builtinLevel?: BuiltinLevel }): string | null {
  if (!text.trim()) return null;
  const tokens = tokenize(text);
  const allow = customPatterns(settings.allowWords);
  const blocked = [...(settings.useBuiltin ? (settings.builtinLevel === "strict" ? strictPatterns : standardPatterns) : []), ...customPatterns(settings.words)];
  if (!blocked.length) return null;
  for (let index = 0; index < tokens.strict.length; index++) {
    const strict = tokens.strict[index]!, loose = tokens.loose[index]!;
    if (allow.some((pattern) => matches(pattern.loose ? loose : strict, pattern))) continue;
    for (const pattern of blocked) if (matches(pattern.loose ? loose : strict, pattern)) return pattern.raw;
  }
  return null;
}

// ---- Settings -------------------------------------------------------------------------------------------------

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
const idList = (value: unknown, max: number) => (Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string" && idPattern.test(id)))].slice(0, max) : []);
const validWord = (word: unknown): word is string => typeof word === "string" && word.length <= maxWordLength + 2 && /^\*?[\p{L}\p{N}]+\*?$/u.test(word.trim()) && parsePattern(word, false) !== null;
const wordList = (value: unknown, max: number) => (Array.isArray(value) ? [...new Set(value.filter(validWord).map((word) => word.trim().toLocaleLowerCase("tr-TR")))].slice(0, max) : []);

export function normalizeProfanitySettings(raw: unknown, revision = 0): ProfanitySettings {
  const base = defaults(), source = isObject(raw) ? raw : {};
  const actions = Array.isArray(source.actions) ? [...new Set(source.actions.filter((action): action is ProfanityAction => allActions.includes(action as ProfanityAction)))] : base.actions;
  const timeout = typeof source.timeoutSeconds === "number" && Number.isSafeInteger(source.timeoutSeconds) && source.timeoutSeconds >= 10 && source.timeoutSeconds <= 2_419_200 ? source.timeoutSeconds : base.timeoutSeconds;
  return {
    enabled: bool(source.enabled, base.enabled), useBuiltin: bool(source.useBuiltin, base.useBuiltin), builtinLevel: source.builtinLevel === "strict" ? "strict" : "standard", words: wordList(source.words, maxWords), allowWords: wordList(source.allowWords, maxAllowWords),
    actions, timeoutSeconds: timeout, exemptRoleIds: idList(source.exemptRoleIds, maxExemptRoles), exemptChannelIds: idList(source.exemptChannelIds, maxExemptChannels),
    filterRoomNames: bool(source.filterRoomNames, base.filterRoomNames), revision
  };
}

const cache = new Map<string, { value: ProfanitySettings; at: number }>();
const cacheMs = 5_000;

export function getProfanitySettings(guildId: string, now = Date.now()): ProfanitySettings {
  const hit = cache.get(guildId);
  if (hit && now - hit.at < cacheMs) return hit.value;
  const row = sqlite.prepare("SELECT settings_json,revision FROM profanity_settings WHERE guild_id=?").get(guildId);
  let parsed: unknown = {};
  try { parsed = row ? JSON.parse(String(row.settings_json)) : {}; } catch { /* Corrupt JSON falls back to defaults. */ }
  const value = normalizeProfanitySettings(parsed, Number(row?.revision ?? 0));
  if (cache.size >= 2000) cache.delete(cache.keys().next().value!);
  cache.set(guildId, { value, at: now });
  return value;
}

export function saveProfanitySettings(guildId: string, patch: ProfanityPatch): ProfanitySettings {
  const current = getProfanitySettings(guildId, Date.now() + cacheMs + 1);
  const next = { ...current, ...patch };
  for (const [label, list, max] of [["Yasaklı kelime", next.words, maxWords], ["Muaf kelime", next.allowWords, maxAllowWords]] as const) {
    if (list.length > max) throw new ProfanityInputError(`${label} listesi en fazla ${max} kelime olabilir.`);
    for (const word of list) {
      const core = word.replace(/^\*+|\*+$/g, "");
      if (!parsePattern(word, false)) throw new ProfanityInputError(`"${word}" geçerli bir kelime değil.`);
      if (core.length > maxWordLength) throw new ProfanityInputError(`Kelimeler en fazla ${maxWordLength} karakter olabilir: "${clip(word, 20)}…"`);
      if (word.startsWith("*") && word.endsWith("*") && core.length < 3) throw new ProfanityInputError(`"${word}" çok kısa; her yerde eşleşen (*...*) kelimeler en az 3 harf olmalı.`);
      if (!/^\*?[\p{L}\p{N}]+\*?$/u.test(word.trim())) throw new ProfanityInputError(`"${word}": yalnızca harf ve rakam kullanın; başına/sonuna * koyarak kısmi eşleşme yapabilirsiniz.`);
    }
  }
  if (!next.actions.length) throw new ProfanityInputError("En az bir işlem seçili olmalı (sil, uyar veya zamanaşımı).");
  if (!Number.isSafeInteger(next.timeoutSeconds) || next.timeoutSeconds < 10 || next.timeoutSeconds > 2_419_200) throw new ProfanityInputError("Zamanaşımı süresi 10 saniye ile 28 gün arasında olmalı.");
  if (next.exemptRoleIds.length > maxExemptRoles) throw new ProfanityInputError(`En fazla ${maxExemptRoles} muaf rol seçilebilir.`);
  if (next.exemptChannelIds.length > maxExemptChannels) throw new ProfanityInputError(`En fazla ${maxExemptChannels} muaf kanal seçilebilir.`);
  const normalized = normalizeProfanitySettings(next, current.revision + 1);
  const { revision: _revision, ...json } = normalized;
  sqlite.prepare("INSERT INTO profanity_settings(guild_id,settings_json,revision) VALUES(?,?,?) ON CONFLICT(guild_id) DO UPDATE SET settings_json=excluded.settings_json,revision=excluded.revision")
    .run(guildId, JSON.stringify(json), normalized.revision);
  cache.delete(guildId);
  return normalized;
}

/** Splits administrator input (commas, spaces or lines) into words; each word is validated when saved. */
export function parseWordInput(input: string): string[] {
  return [...new Set(input.split(/[\n,;]+|\s+/).map((word) => word.trim().toLocaleLowerCase("tr-TR")).filter(Boolean))];
}

/** True when the room name must be refused or replaced. */
export function isBlockedRoomName(guildId: string, name: string): boolean {
  const settings = getProfanitySettings(guildId);
  return settings.enabled && settings.filterRoomNames && findProfanity(name, settings) !== null;
}
