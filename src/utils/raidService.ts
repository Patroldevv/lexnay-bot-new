import type { Guild, GuildMember } from "discord.js";
import { getAdvancedProtection } from "./advancedProtection.js";
import { applyJail, getJailEntry, getJailSettings, jailEmbed, jailError } from "./jailService.js";
import { recordHealthEvent } from "./serverHealth.js";
import { logger } from "./logger.js";

interface RaidState { startedAt: number; until: number; jailed: number; failed: number }
const joins = new Map<string, { id: string; at: number }[]>();
const active = new Map<string, RaidState>();
const queues = new Map<string, Promise<void>>();
const warned = new Map<string, number>();
const dayMs = 86_400_000;

export const raidJailReason = "Raid koruması: kısa sürede çok sayıda üye katıldı. Yetkili incelemesi bekleniyor.";

/** Why raid protection cannot run right now, or null when the jail system is ready. */
export async function raidBlocker(guildId: string): Promise<string | null> {
  const jail = await getJailSettings(guildId);
  if (!jail.enabled || !jail.ready || !jail.roleId) return "Raid koruması jail sistemini kullanır. Önce jail sistemini açıp kurulumunu tamamlayın.";
  if (jail.resetPending) return "Jail sıfırlaması bekliyor; tamamlanınca raid koruması kullanılabilir.";
  return null;
}

export function raidStatus(guildId: string, now = Date.now()): RaidState | null {
  const state = active.get(guildId);
  if (!state) return null;
  if (state.until <= now) { active.delete(guildId); return null; }
  return state;
}

export function endRaid(guildId: string): boolean {
  return active.delete(guildId);
}

/** Test helper: forget every tracked join and active raid. */
export function resetRaidState(): void {
  joins.clear(); active.clear(); queues.clear(); warned.clear();
}

const isSkipped = (member: GuildMember, accountAgeDays: number, now: number) =>
  member.user.bot || member.id === member.guild.ownerId ||
  (accountAgeDays > 0 && now - member.user.createdTimestamp >= accountAgeDays * dayMs);

async function jailJoiner(guild: Guild, member: GuildMember, state: RaidState, durationMs: number | undefined): Promise<void> {
  try {
    if (await getJailEntry(guild.id, member.id)) return;
    await applyJail(guild, guild.client.user!.id, { targetId: member.id, reason: raidJailReason, ...(durationMs ? { durationMs } : {}) });
    state.jailed++;
  } catch (error) {
    state.failed++;
    logger.warn(`Raid jail uygulanamadı (${guild.id}/${member.id}): ${jailError(error)}`);
  }
}

async function announce(guild: Guild, title: string, description: string): Promise<void> {
  const settings = await getJailSettings(guild.id);
  if (!settings.logChannelId) return;
  const channel = await guild.channels.fetch(settings.logChannelId).catch(() => null);
  if (!channel?.isSendable()) return;
  await channel.send({ embeds: [jailEmbed(guild.client.user!, title, description, 0xed4245)], allowedMentions: { parse: [] } }).catch(() => null);
}

/** Called for every join; starts raid mode on a burst and jails joiners while it is active. */
export async function handleRaidJoin(member: GuildMember, now = Date.now()): Promise<void> {
  if (member.user.bot) return;
  const guild = member.guild;
  const config = getAdvancedProtection(guild.id).raid;
  if (!config.enabled) return;
  const recent = (joins.get(guild.id) ?? []).filter(entry => now - entry.at <= config.windowSeconds * 1000);
  recent.push({ id: member.id, at: now });
  joins.set(guild.id, recent);
  if (joins.size > 2000) joins.delete(joins.keys().next().value!);

  let state = raidStatus(guild.id, now);
  let targets: string[];
  if (state) targets = [member.id];
  else if (recent.length > config.joinLimit) {
    const blocker = await raidBlocker(guild.id);
    if (blocker) {
      if (now - (warned.get(guild.id) ?? 0) > 600_000) {
        warned.set(guild.id, now);
        logger.warn(`Raid tespit edildi ancak engellenemedi (${guild.id}): ${blocker}`);
        await announce(guild, "Raid Tespit Edildi — Koruma Çalışamadı", blocker);
      }
      return;
    }
    state = { startedAt: now, until: now + config.durationMinutes * 60_000, jailed: 0, failed: 0 };
    active.set(guild.id, state);
    targets = recent.map(entry => entry.id);
    await recordHealthEvent(guild.id, "protection", "raid", { metadata: { joins: recent.length, windowSeconds: config.windowSeconds, limit: config.joinLimit } });
    await announce(guild, "Raid Koruması Etkinleşti",
      `${config.windowSeconds} saniyede **${recent.length}** üye katıldı (limit ${config.joinLimit}).\nRaid modu **${config.durationMinutes} dakika** boyunca açık; bu sürede katılan üyeler otomatik jail'e alınır.${config.accountAgeDays ? `\nYalnızca ${config.accountAgeDays} günden yeni hesaplar jail'e alınır.` : ""}`);
  } else return;

  const running = state;
  const durationMs = config.jailMinutes ? config.jailMinutes * 60_000 : undefined;
  const members: GuildMember[] = [];
  for (const id of targets) {
    const target = id === member.id ? member : guild.members.cache.get(id) ?? await guild.members.fetch(id).catch(() => null);
    if (target && !isSkipped(target, config.accountAgeDays, now)) members.push(target);
  }
  // Jailing is serialized per guild so a burst never runs two jail journals at once.
  const previous = queues.get(guild.id) ?? Promise.resolve();
  const work = previous.catch(() => {}).then(async () => { for (const target of members) await jailJoiner(guild, target, running, durationMs); });
  queues.set(guild.id, work);
  try { await work; } finally { if (queues.get(guild.id) === work) queues.delete(guild.id); }
}
