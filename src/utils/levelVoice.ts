import type { Guild } from 'discord.js';
import type { LexnayClient } from '../client/LexnayClient.js';
import { sqlite } from '../database/index.js';
import { awardVoiceXp, getLevelSettings, syncLevelRewards } from './levelService.js';
import { notifyLevelUp } from './levelNotifications.js';
import { logger } from './logger.js';

type Session = { user_id: string; channel_id: string; accounted_at: number; eligible: number };
const pending = new Map<string, Promise<void>>();

/** Serialize transitions within the guild, so a leave cannot settle the same interval twice. */
export async function reconcileLevelVoice(guild: Guild, reset = false, now = Date.now()): Promise<void> {
  const previous = pending.get(guild.id) ?? Promise.resolve();
  const operation = previous.catch(() => {}).then(async () => {
    if (reset) sqlite.prepare('DELETE FROM level_voice_sessions WHERE guild_id = ?').run(guild.id);
    const settings = await getLevelSettings(guild.id);
    const rows = sqlite.prepare('SELECT * FROM level_voice_sessions WHERE guild_id = ?').all(guild.id) as Session[];
    const active = new Map<string, { channel: string; eligible: boolean }>();
    const counts = new Map<string, number>();
    if (settings.enabled && settings.voiceEnabled) {
      for (const state of guild.voiceStates.cache.values()) {
        const member = state.member ?? await guild.members.fetch(state.id).catch(() => null);
        if (!member || member.user.bot || !state.channelId || state.channelId === guild.afkChannelId || state.selfDeaf || state.serverDeaf || state.serverMute) continue;
        if (settings.excludedChannelIds.includes(state.channelId) || (state.channel?.parentId && settings.excludedChannelIds.includes(state.channel.parentId))) continue;
        if (settings.excludedRoleIds.some(id => member.roles.cache.has(id))) continue;
        active.set(state.id, { channel: state.channelId, eligible: false });
        counts.set(state.channelId, (counts.get(state.channelId) ?? 0) + 1);
      }
      for (const item of active.values()) item.eligible = (counts.get(item.channel) ?? 0) >= settings.voiceMinMembers;
    }
    const carry = new Map<string, number>();
    for (const row of rows) {
      // No offline/unobserved credit: only the most recent heartbeat interval is accountable.
      const elapsed = Math.max(0, Math.min(90_000, now - row.accounted_at));
      const current = active.get(row.user_id);
      const settledAt = now - (elapsed % 1000);
      if (row.eligible && current?.eligible && current.channel === row.channel_id) carry.set(row.user_id, elapsed < 1000 ? row.accounted_at : settledAt);
      if (row.eligible && settings.enabled && settings.voiceEnabled && elapsed >= 1000) {
        const award = await awardVoiceXp(guild.id, row.user_id, Math.floor(elapsed / 1000), settledAt, row.accounted_at);
        if (award && award.profile.level > award.previousLevel) await notifyLevelUp(guild, row.user_id, award.profile.level).catch(error => logger.error("Seviye bildirimi başarısız.", error));
        const member = guild.members.cache.get(row.user_id);
        if (member && award && award.profile.level !== award.previousLevel) await syncLevelRewards(member).catch(error => logger.error('Seviye rolü eşitlenemedi.', error));
      }
    }
    // Single synchronous transaction; a failed replacement leaves previous session rows intact.
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      sqlite.prepare('DELETE FROM level_voice_sessions WHERE guild_id = ?').run(guild.id);
      const insert = sqlite.prepare('INSERT INTO level_voice_sessions (guild_id,user_id,channel_id,accounted_at,eligible) VALUES (?,?,?,?,?)');
      for (const [id, item] of active) insert.run(guild.id, id, item.channel, carry.get(id) ?? now, item.eligible ? 1 : 0);
      sqlite.exec('COMMIT');
    } catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  });
  pending.set(guild.id, operation);
  try { await operation; } finally { if (pending.get(guild.id) === operation) pending.delete(guild.id); }
}

export async function startLevelVoice(client: LexnayClient): Promise<void> {
  for (const guild of client.guilds.cache.values()) await reconcileLevelVoice(guild, true);
  let running = false;
  setInterval(() => {
    if (running) return;
    running = true;
    void (async () => {
      for (const guild of client.guilds.cache.values()) await reconcileLevelVoice(guild);
    })().catch(error => logger.error('Seviye ses kontrolü başarısız.', error)).finally(() => { running = false; });
  }, 60_000).unref();
}
