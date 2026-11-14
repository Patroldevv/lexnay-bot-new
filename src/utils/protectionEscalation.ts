import type { Guild, GuildMember } from "discord.js";
import { PermissionFlagsBits as P } from "discord.js";
import { randomUUID } from "node:crypto";
import { clearStrikes, describeStep, getAdvancedProtection, maxTimeoutSeconds, pickStep, registerStrike, type EscalationStep } from "./advancedProtection.js";
import { applyJail, jailError } from "./jailService.js";
import { createModerationCaseAtomic } from "./moderationCaseStore.js";
import { sendModerationDm } from "./moderationDmService.js";
import { formatAuditReason } from "./moderationActions.js";
import { isOwner } from "./ownerOnly.js";
import { recordHealthEvent } from "./serverHealth.js";
import { logger } from "./logger.js";

export interface ViolationInput {
  guild: Guild;
  member: GuildMember | null;
  userId: string;
  isBot: boolean;
  reason: string;
  actions: readonly string[];
  ruleKeys: readonly string[];
  channelId: string;
}
export interface EscalationOutcome { step: EscalationStep; count: number; ok: boolean; note: string }

const warnCooldown = new Map<string, number>();
const running = new Set<string>();
const warnCooldownMs = 60_000;

function recordCase(guild: Guild, type: string, userId: string, reason: string, durationMs: number | null, metadata: Record<string, unknown>) {
  const botId = guild.client.user!.id;
  return createModerationCaseAtomic({
    guildId: guild.id, type, targetId: userId, moderatorId: botId, reason, status: "active", durationMs,
    ...(durationMs ? { expiresAt: new Date(Date.now() + durationMs) } : {}),
    metadata: { protection: true, ...metadata },
    buildLogs: ({ caseNumber, globalCaseNumber }) => [{ action: type, actorId: botId, data: { caseNumber, globalCaseNumber, targetId: userId, reason, system: "protection" } }]
  });
}

/** Warn actions leave a moderation record, at most once a minute per member so a burst is one entry. */
export function recordProtectionWarn(guild: Guild, userId: string, reason: string, ruleKeys: readonly string[], now = Date.now()): boolean {
  const key = `${guild.id}:${userId}`;
  if (now - (warnCooldown.get(key) ?? 0) < warnCooldownMs) return false;
  for (const [id, at] of warnCooldown) if (now - at >= warnCooldownMs) warnCooldown.delete(id);
  if (warnCooldown.size >= 5000) warnCooldown.delete(warnCooldown.keys().next().value!);
  warnCooldown.set(key, now);
  recordCase(guild, "warn", userId, reason, null, { rules: ruleKeys });
  return true;
}

async function notify(guild: Guild, userId: string, action: string, phase: "before" | "after", reason: string, durationMs: number | null, caseInfo?: { caseId: string; caseNumber: number }) {
  await sendModerationDm(guild, {
    key: `protection:${guild.id}:${userId}:${action}:${randomUUID()}`, targetId: userId, actorId: guild.client.user!.id, action, reason, phase, durationMs,
    caseId: caseInfo?.caseId ?? null, caseNumber: caseInfo?.caseNumber ?? null
  }).catch(() => null);
}

async function executeStep(guild: Guild, member: GuildMember | null, userId: string, step: EscalationStep, reason: string, isBot: boolean): Promise<{ ok: boolean; note: string }> {
  const bot = guild.client.user!;
  const me = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  const audit = formatAuditReason(reason, bot.id);
  const meta = { rules: reason };
  // Bots cannot be warned, timed out or jailed, so only removal applies to them.
  if (isBot && step.action !== "kick" && step.action !== "ban") return { ok: false, note: "Bot hesabına bu basamak uygulanmaz." };
  if (step.action === "warn") {
    const created = recordCase(guild, "warn", userId, reason, null, meta);
    await notify(guild, userId, "warn", "after", reason, null, created);
    return { ok: true, note: "Uyarı kaydı oluşturuldu." };
  }
  if (step.action === "ban") {
    await notify(guild, userId, "ban", "before", reason, null);
    await guild.bans.create(userId, { reason: audit, deleteMessageSeconds: 3600 });
    recordCase(guild, "ban", userId, reason, null, meta);
    return { ok: true, note: "Yasaklandı." };
  }
  if (!member) return { ok: false, note: "Üye artık sunucuda değil." };
  if (step.action === "kick") {
    if (!me?.permissions.has(P.KickMembers) || !member.kickable) return { ok: false, note: "Bot bu üyeyi atamıyor (yetki veya rol sırası)." };
    await notify(guild, userId, "kick", "before", reason, null);
    await member.kick(audit);
    recordCase(guild, "kick", userId, reason, null, meta);
    return { ok: true, note: "Sunucudan atıldı." };
  }
  const timeout = async (seconds: number, note: string) => {
    if (!me?.permissions.has(P.ModerateMembers) || !member.moderatable) return { ok: false, note: "Bot bu üyeye zamanaşımı uygulayamıyor (yetki veya rol sırası)." };
    const ms = Math.min(seconds, maxTimeoutSeconds) * 1000;
    await member.timeout(ms, audit);
    const created = recordCase(guild, "timeout", userId, reason, ms, meta);
    await notify(guild, userId, "timeout", "after", reason, ms, created);
    return { ok: true, note };
  };
  if (step.action === "timeout") return timeout(step.seconds, "Zamanaşımı uygulandı.");
  try {
    await applyJail(guild, bot.id, { targetId: userId, reason, ...(step.seconds ? { durationMs: step.seconds * 1000 } : {}) });
    return { ok: true, note: "Jail uygulandı." };
  } catch (error) {
    logger.warn(`Koruma jail basamağı uygulanamadı, zamanaşımına dönüştürülüyor (${guild.id}/${userId}): ${jailError(error)}`);
    const fallback = await timeout(Math.min(step.seconds || 3600, maxTimeoutSeconds), "Jail uygulanamadı; zamanaşımı uygulandı.");
    return fallback.ok ? fallback : { ok: false, note: jailError(error) };
  }
}

/** Records a warn entry for "warn" actions and moves repeat offenders up the configured ladder. */
export async function applyViolationConsequences(input: ViolationInput): Promise<EscalationOutcome | null> {
  const { guild, userId } = input;
  const config = getAdvancedProtection(guild.id);
  const warns = input.actions.includes("warn") && config.escalation.recordWarns && !input.isBot;
  if (!warns && !config.escalation.enabled) return null;
  if (isOwner(userId) || userId === guild.ownerId || userId === guild.client.user?.id) return null;
  const reason = `[Koruma] ${input.reason}`;
  if (warns) recordProtectionWarn(guild, userId, reason, input.ruleKeys);
  if (!config.escalation.enabled) return null;

  const strike = registerStrike(guild.id, userId, input.ruleKeys.join(","), config.escalation);
  if (!strike.counted) return null;
  const step = pickStep(config.escalation.steps, strike.count);
  if (!step) return null;
  const lock = `${guild.id}:${userId}`;
  if (running.has(lock)) return null;
  running.add(lock);
  try {
    const stepReason = `${reason} — ${describeStep(step)}`;
    let result: { ok: boolean; note: string };
    try { result = await executeStep(guild, input.member, userId, step, stepReason, input.isBot); }
    catch (error) { result = { ok: false, note: error instanceof Error ? error.message : String(error) }; }
    if (result.ok && (step.action === "kick" || step.action === "ban")) clearStrikes(guild.id, userId);
    if (!result.ok) logger.warn(`Koruma basamağı uygulanamadı (${guild.id}/${userId}): ${result.note}`);
    await recordHealthEvent(guild.id, "protection", "escalation", { userId, channelId: input.channelId, metadata: { step: describeStep(step), count: strike.count, ok: result.ok, note: result.note } });
    return { step, count: strike.count, ...result };
  } finally { running.delete(lock); }
}
