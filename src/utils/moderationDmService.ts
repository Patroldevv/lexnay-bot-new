import { clip } from "./text.js";
import { PermissionFlagsBits as P, type Guild } from "discord.js";
import { sqlite } from "../database/index.js";
import { componentsV2Flags, container, textDisplay } from "./componentsV2.js";
import { emojiler, emojiMention } from "../emojiler.js";
import { queueGuildLog } from "./guildLogDelivery.js";
import { logger } from "./logger.js";

export const defaultModerationDmTemplate = "**{sunucu}**\nİşlem: **{islem}**\nDurum: **{durum}**\nSebep: {sebep}\nSüre: {sure}\nTarih: {tarih}";
/** The member who is punished never sees which staff member acted; {yetkili} stays valid in saved templates. */
export const anonymousStaff = "Sunucu yetkilisi";
export const moderationDmVariables = ["sunucu", "uye", "yetkili", "islem", "sebep", "sure", "durum", "tarih", "ceza_id"] as const;
export interface ModerationDmSettings { enabled: boolean; template: string; revision: number }
export interface ModerationDmInput {
  key: string; targetId: string; actorId: string; action: string; reason: string; phase: "before" | "after";
  durationMs?: number | null; caseId?: string | null; caseNumber?: number | null; test?: boolean;
}
export interface ModerationDmResult { status: "sent" | "failed" | "disabled" | "pending" | "skipped"; errorCode: number | null; message: string }
const actionNames: Record<string, string> = { ban: "Yasaklama", tempban: "Süreli Yasaklama", unban: "Yasak Kaldırma", kick: "Sunucudan Atma", warn: "Uyarı", unwarn: "Uyarı Kaldırma", timeout: "Zamanaşımı", untimeout: "Zamanaşımı Kaldırma", mute: "Susturma", unmute: "Susturma Kaldırma", jail: "Jail", unjail: "Jail Kaldırma", test: "Deneme Bildirimi" };
let lastPrune = 0;
const testCooldowns = new Map<string, number>();
export async function getModerationDmSettings(guildId: string): Promise<ModerationDmSettings> {
  const row = sqlite.prepare("SELECT * FROM moderation_dm_settings WHERE guild_id=?").get(guildId);
  return { enabled: row ? Boolean(row.enabled) : true, template: row ? String(row.template) : defaultModerationDmTemplate, revision: Number(row?.revision ?? 0) };
}
export function validateModerationDmTemplate(template: string): void {
  if (typeof template !== "string" || !template.trim() || template.length > 1200) throw new Error("Şablon 1–1200 karakter olmalı.");
  for (const match of template.matchAll(/\{([^{}\n]+)\}/g)) if (!moderationDmVariables.includes(match[1] as typeof moderationDmVariables[number])) throw new Error(`Bilinmeyen değişken: {${match[1]}}`);
}
export async function saveModerationDmSettings(guildId: string, patch: Partial<Pick<ModerationDmSettings, "enabled" | "template">>, expected?: number): Promise<ModerationDmSettings> {
  sqlite.exec("BEGIN IMMEDIATE");
  try {
    const row = sqlite.prepare("SELECT * FROM moderation_dm_settings WHERE guild_id=?").get(guildId);
    const current = { enabled: row ? Boolean(row.enabled) : true, template: row ? String(row.template) : defaultModerationDmTemplate, revision: Number(row?.revision ?? 0) };
    if (expected !== undefined && current.revision !== expected) throw new Error("Ayarlar başka panelden değişti. Yenileyin.");
    const next = { ...current, ...patch, revision: current.revision + 1 };
    if (typeof next.enabled !== "boolean") throw new Error("Geçersiz açık/kapalı ayarı.");
    validateModerationDmTemplate(next.template);
    sqlite.prepare("INSERT INTO moderation_dm_settings VALUES(?,?,?,?) ON CONFLICT(guild_id) DO UPDATE SET enabled=excluded.enabled,template=excluded.template,revision=excluded.revision").run(guildId, Number(next.enabled), next.template, next.revision);
    sqlite.exec("COMMIT"); return next;
  } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
}
export async function requireModerationDmManager(guild: Guild, userId: string): Promise<void> {
  const member = await guild.members.fetch({ user: userId, force: true });
  if (userId !== guild.ownerId && !member.permissions.has(P.ManageGuild)) throw new Error("Ceza DM ayarları için Sunucuyu Yönet yetkisi gerekir.");
}
function duration(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms) || ms < 0) return "Belirtilmedi / süresiz";
  let seconds = Math.ceil(ms / 1000); const chunks: string[] = [];
  for (const [size, label] of [[86400, "gün"], [3600, "saat"], [60, "dakika"], [1, "saniye"]] as const) { const value = Math.floor(seconds / size); if (value) chunks.push(`${value} ${label}`); seconds %= size; }
  return chunks.join(" ");
}
export function renderModerationDm(guild: Pick<Guild, "name">, template: string, input: ModerationDmInput) {
  const vars: Record<string, string> = { sunucu: clip(guild.name, 100), uye: `<@${input.targetId}>`, yetkili: anonymousStaff, islem: actionNames[input.action] ?? clip(input.action, 60), sebep: clip(input.reason, 1000), sure: duration(input.durationMs), durum: input.phase === "before" ? "Uygulanacak — işlem öncesi bildirim" : input.action.startsWith("un") ? "Kaldırıldı" : "Uygulandı", tarih: `<t:${Math.floor(Date.now() / 1000)}:F>`, ceza_id: input.caseNumber ? `#${input.caseNumber}` : "Henüz oluşmadı / bilinmiyor" };
  const body = clip(template.replace(/\{([^{}\n]+)\}/g, (token, key: string) => vars[key] ?? token), 3500);
  const stage = input.test ? "Deneme" : input.phase === "before" ? "İşlem Öncesi — Uygulanacak" : "İşlem Sonrası";
  return { flags: componentsV2Flags, components: [container(textDisplay(`## ${emojiMention(emojiler.common.message)} Ceza Bildirimi — ${stage}`), textDisplay(body))], allowedMentions: { parse: [] } };
}
export function moderationDmStats(guildId: string) {
  const rows = sqlite.prepare("SELECT status,count(*) n FROM moderation_dm_deliveries WHERE guild_id=? AND created_at>? GROUP BY status").all(guildId, Date.now() - 86400_000);
  const counts: Record<string, number> = {}; for (const row of rows) counts[String(row.status)] = Number(row.n);
  return { sent: counts.sent ?? 0, failed: counts.failed ?? 0, disabled: counts.disabled ?? 0, pending: counts.pending ?? 0 };
}
export function linkModerationDmCase(guildId: string, key: string, caseId: string): void {
  try { sqlite.prepare("UPDATE moderation_dm_deliveries SET case_id=? WHERE guild_id=? AND id=? AND case_id IS NULL").run(caseId, guildId, key); }
  catch (error) { logger.warn(`DM ceza bağlantısı kaydedilemedi (${guildId}): ${String(error)}`); }
}
export async function sendModerationDm(guild: Guild, input: ModerationDmInput): Promise<ModerationDmResult> {
  try {
    if (Date.now() - lastPrune > 3600_000) { lastPrune = Date.now(); sqlite.prepare("DELETE FROM moderation_dm_deliveries WHERE rowid IN (SELECT rowid FROM moderation_dm_deliveries WHERE created_at<? LIMIT 1000)").run(Date.now() - 90 * 86400_000); }
    if (input.test && input.actorId !== input.targetId) return { status: "skipped", errorCode: null, message: "Deneme yalnızca kendinize gönderilebilir." };
    if (input.test) {
      const key = `${guild.id}:${input.actorId}`, now = Date.now();
      for (const [id, at] of testCooldowns) if (now - at > 15_000) testCooldowns.delete(id);
      if (testCooldowns.has(key)) return { status: "skipped", errorCode: null, message: "Yeni deneme için 15 saniye bekleyin." };
      if (testCooldowns.size >= 1000) testCooldowns.delete(testCooldowns.keys().next().value!);
      testCooldowns.set(key, now);
    }
    const settings = await getModerationDmSettings(guild.id), enabled = settings.enabled || input.test === true;
    const claim = sqlite.prepare("INSERT OR IGNORE INTO moderation_dm_deliveries VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(input.key, guild.id, input.targetId, input.actorId, input.action, input.phase, enabled ? "pending" : "disabled", input.caseId ?? null, null, enabled ? "Gönderim sonucu bekleniyor; restart sonrası otomatik tekrar denenmez." : "Sunucu ayarında DM kapalı.", Date.now());
    if (!Number(claim.changes)) {
      const row = sqlite.prepare("SELECT status,error_code,message FROM moderation_dm_deliveries WHERE guild_id=? AND id=?").get(guild.id, input.key)!;
      return { status: String(row.status) as ModerationDmResult["status"], errorCode: row.error_code === null ? null : Number(row.error_code), message: String(row.message) };
    }
    if (!enabled) return { status: "disabled", errorCode: null, message: "Sunucu ayarında DM kapalı." };
    let result: ModerationDmResult;
    try {
      const user = await guild.client.users.fetch(input.targetId);
      if (user.bot) result = { status: "skipped", errorCode: null, message: "Bot hesabına ceza DM'si gönderilmedi." };
      else {
        const current = await getModerationDmSettings(guild.id);
        if (!current.enabled && !input.test) result = { status: "disabled", errorCode: null, message: "Gönderim sırasında DM ayarı kapatıldı." };
        else { await user.send(renderModerationDm(guild, current.template, input) as never); result = { status: "sent", errorCode: null, message: "DM gönderildi." }; }
      }
    } catch (error) {
      const code = Number((error as { code?: number })?.code);
      result = { status: "failed", errorCode: Number.isFinite(code) ? code : null, message: code === 50007 ? "DM gönderilemiyor: gizlilik, engelleme veya erişim kısıtı olabilir." : `DM gönderimi başarısız${Number.isFinite(code) ? ` (Discord ${code})` : " (ağ/API hatası)"}.` };
    }
    sqlite.prepare("UPDATE moderation_dm_deliveries SET status=?,error_code=?,message=? WHERE guild_id=? AND id=?").run(result.status, result.errorCode, result.message, guild.id, input.key);
    if (result.status === "failed") {
      logger.warn(`Ceza DM (${guild.id}/${input.targetId}): ${result.message}`);
      await queueGuildLog(guild, "moderation", { componentsV2: true, title: "Ceza DM Gönderilemedi", fields: [{ name: "Hedef", value: `<@${input.targetId}>` }, { name: "İşlem", value: `${actionNames[input.action] ?? input.action} • ${input.phase === "before" ? "İşlem öncesi" : "İşlem sonrası"}` }, { name: "Yetkili", value: `<@${input.actorId}>` }, { name: "Teslimat sonucu", value: result.message }, { name: "Discord Hata Kodu", value: result.errorCode === null ? "Ağ/API hatası; kod yok" : String(result.errorCode) }, { name: "Ceza ID", value: input.caseNumber ? `#${input.caseNumber}` : "Henüz oluşmadı / bilinmiyor" }] });
    }
    return result;
  } catch (error) {
    logger.error("Ceza DM kayıt/gönderim servisi başarısız.", error);
    return { status: "failed", errorCode: null, message: "DM kayıt/gönderim servisi tamamlanamadı; ceza işlemi devam eder." };
  }
}
