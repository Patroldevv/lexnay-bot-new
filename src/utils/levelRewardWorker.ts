import type { LexnayClient } from '../client/LexnayClient.js';
import { sqlite } from '../database/index.js';
import { syncLevelRewards, setLevelMemberPresent } from './levelService.js';
import { logger } from './logger.js';

const cursors = new Map<string, string>();

/** Bounded durable work: permission/API failures leave the profile pending for the next sweep. */
export async function sweepLevelRewards(client: LexnayClient): Promise<void> {
  for (const id of cursors.keys()) if (!client.guilds.cache.has(id)) cursors.delete(id);
  for (const guild of client.guilds.cache.values()) {
    const query = sqlite.prepare('SELECT user_id FROM level_profiles WHERE guild_id=? AND present=1 AND reward_pending=1 AND user_id>? ORDER BY user_id LIMIT 20');
    let rows = query.all(guild.id, cursors.get(guild.id) ?? '');
    if (!rows.length) rows = query.all(guild.id, '');
    for (const row of rows) {
      cursors.set(guild.id, String(row.user_id));
      try {
        const member = await guild.members.fetch(String(row.user_id));
        await syncLevelRewards(member);
      } catch (error) {
        if ((error as { code?:number }).code === 10007) setLevelMemberPresent(guild.id, String(row.user_id), false);
        else logger.error('Seviye rol ödülü yeniden denenecek.', error);
      }
    }
  }
}
