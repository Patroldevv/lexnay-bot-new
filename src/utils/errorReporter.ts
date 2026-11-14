import { clip as cut } from "./text.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { REST, Routes } from "discord.js";
import { config } from "../config.js";
import { guardRequests, type Rest } from "../client/LexnayClient.js";
import { componentsV2Flags, container, textDisplay } from "./componentsV2.js";
import { logger, setErrorListener } from "./logger.js";

export type Sender = (body: Record<string, unknown>) => Promise<void>;
export interface ReporterOptions { send: Sender; shard?: () => string; now?: () => number; /** Pause after each message, to stay clear of Discord rate limits. */ spacingMs?: number }

const dedupeMs = 5 * 60_000;
const windowMs = 10 * 60_000;
const maxPerWindow = 15;
/** Discord API errors that are routine (deleted things, missing access) and not worth a notification. */
const routineCodes = new Set([10003, 10007, 10008, 10062, 40060, 50001, 50007, 50013]);
// Discord bot tokens look like <id>.<time>.<hmac>.
const tokenPattern = /[A-Za-z0-9_-]{23,28}\.[A-Za-z0-9_-]{6,7}\.[A-Za-z0-9_-]{27,}/g;

let options: ReporterOptions | null = null;
const seen = new Map<string, { at: number; suppressed: number }>();
let sentAt: number[] = [];
let suppressedByCap = 0;
let chain: Promise<void> = Promise.resolve();
let reporting = false;
/** Marks work started by the reporter itself, so its own failures are never reported back. */
const inReporter = new AsyncLocalStorage<true>();

export function redact(value: string): string {
  let out = value.replace(tokenPattern, "[gizli]");
  for (const secret of [config.token, process.env.DISCORD_TOKEN ?? ""]) if (secret.length > 8) out = out.split(secret).join("[gizli]");
  return out;
}
const clip = (value: string, max: number) => (value.length > max ? `${cut(value, max - 1)}…` : value);

function describe(error: unknown): { text: string; code: number | null } {
  if (error instanceof Error) {
    const rawCode = (error as { code?: unknown }).code;
    const code = typeof rawCode === "number" ? rawCode : null;
    const status = (error as { status?: unknown }).status;
    const head = `${error.name}: ${error.message}${code !== null ? ` (kod ${code})` : ""}${typeof status === "number" ? ` [HTTP ${status}]` : ""}`;
    return { text: `${head}\n${(error.stack ?? "").split("\n").slice(1, 8).join("\n")}`.trim(), code };
  }
  return { text: error === undefined || error === "" ? "" : typeof error === "string" ? error : (() => { try { return JSON.stringify(error); } catch { return String(error); } })(), code: null };
}

function enqueue(body: Record<string, unknown>): void {
  const send = options?.send;
  if (!send) return;
  chain = chain.then(() => inReporter.run(true, () => send(body))).catch((error) => logger.warn(`Hata bildirimi gönderilemedi: ${String(error)}`))
    .then(() => new Promise<void>((resolve) => setTimeout(resolve, options?.spacingMs ?? 1000).unref()));
}

function post(title: string, color: number, lines: string[], now: number): void {
  if (!options) return;
  sentAt = sentAt.filter((time) => now - time < windowMs);
  if (sentAt.length >= maxPerWindow) { suppressedByCap++; return; }
  sentAt.push(now);
  const extra = suppressedByCap ? `\n-# Yoğunluk nedeniyle ${suppressedByCap} bildirim atlandı.` : "";
  suppressedByCap = 0;
  const shard = options.shard?.() ?? "";
  const body = clip(`${lines.join("\n")}${extra}\n-# ${shard ? `Shard ${shard} · ` : ""}<t:${Math.floor(now / 1000)}:T>`, 3800);
  enqueue({ flags: componentsV2Flags, allowed_mentions: { parse: [] }, components: [{ ...container(textDisplay(`## ${title}`), textDisplay(body)), accent_color: color }] });
}

/** Reports a logged error; identical errors are collapsed for a few minutes and bursts are capped. */
export function reportError(message: string, error?: unknown): void {
  if (!options || reporting || inReporter.getStore()) return;
  reporting = true;
  try {
    const { text, code } = describe(error);
    if (code !== null && routineCodes.has(code)) return;
    const now = options.now?.() ?? Date.now();
    const firstFrame = text.split("\n").slice(0, 2).join("|");
    const key = `${message}|${firstFrame}`.slice(0, 300);
    const known = seen.get(key);
    if (known && now - known.at < dedupeMs) { known.suppressed++; return; }
    const repeats = known?.suppressed ?? 0;
    if (seen.size >= 500) seen.delete(seen.keys().next().value!);
    seen.set(key, { at: now, suppressed: 0 });
    const detail = text ? `\n\`\`\`\n${clip(redact(text), 1500)}\n\`\`\`` : "";
    post("Hata", 0xed4245, [`**${clip(redact(message), 300)}**${repeats ? ` *(önceki bildirimden bu yana ${repeats} tekrar)*` : ""}${detail}`], now);
  } finally { reporting = false; }
}

const acknowledgements: number[] = [];
let lastDuplicateWarning = Number.NEGATIVE_INFINITY;
const duplicateWindowMs = 10 * 60_000, duplicateWarnEveryMs = 60 * 60_000;

/**
 * Discord answers 40060 when an interaction was already acknowledged. A few of them in a short time means
 * another process with the same token answered first, so the owner is told once an hour.
 */
export function noteDuplicateAcknowledgement(now = Date.now()): void {
  if (!options) return;
  acknowledgements.push(now);
  while (acknowledgements.length && now - acknowledgements[0]! > duplicateWindowMs) acknowledgements.shift();
  if (acknowledgements.length < 3 || now - lastDuplicateWarning < duplicateWarnEveryMs) return;
  lastDuplicateWarning = now;
  reportEvent("Çift Bot Örneği Şüphesi",
    "Son 10 dakikada birden fazla etkileşim \"zaten yanıtlandı\" hatası verdi. Aynı bot token'ıyla başka bir yerde (bilgisayar, ikinci sunucu) bir örnek daha çalışıyor olabilir; her tıklamayı ikisi birden yanıtlamaya çalışır, komutlar iki kez uygulanabilir. Fazla olanı durdurun.", true);
}

/** Lifecycle notices such as a shard going down or coming up. */
export function reportEvent(title: string, text: string, critical = false): void {
  if (!options) return;
  post(title, critical ? 0xed4245 : 0x57f287, [clip(redact(text), 1500)], options.now?.() ?? Date.now());
}

export function installErrorReporter(next: ReporterOptions): void {
  options = next;
  setErrorListener(reportError);
}

export function resetErrorReporter(): void {
  options = null; acknowledgements.length = 0; lastDuplicateWarning = Number.NEGATIVE_INFINITY; seen.clear(); sentAt = []; suppressedByCap = 0; chain = Promise.resolve(); reporting = false;
  setErrorListener(null);
}

/** Wires the reporter to the configured channel; the channel must belong to the configured server. */
export function installDiscordErrorReporter(shard?: () => string): void {
  const { channelId, guildId } = config.errorLog;
  if (!config.token || !/^\d{17,20}$/.test(channelId)) return;
  const rest = new REST({ version: "10" }).setToken(config.token);
  guardRequests(rest as unknown as Rest);
  let verified: boolean | null = null;
  installErrorReporter({
    ...(shard ? { shard } : {}),
    async send(body) {
      if (verified === null) {
        const channel = await rest.get(Routes.channel(channelId)) as { guild_id?: string };
        verified = channel.guild_id === guildId;
        if (!verified) logger.warn("Hata bildirim kanalı yapılandırılan sunucuya ait değil; bildirimler kapatıldı.");
      }
      if (verified) await rest.post(Routes.channelMessages(channelId), { body });
    }
  });
}
