import type { Guild } from 'discord.js';
import { getLevelSettings } from './levelService.js';
import { componentsV2Flags, infoPanel } from './componentsV2.js';
import { emojiMention, emojiler } from '../emojiler.js';
// Bounded, short-lived notification cooldown. XP itself is never held here.
const sent = new Map<string, number>();
export async function notifyLevelUp(guild: Guild, userId: string, level: number): Promise<void> {
  const settings = await getLevelSettings(guild.id);
  if (!settings.announceChannelId) return;
  // Keyed by level so rapid consecutive level-ups are each announced, while duplicates stay suppressed.
  const key = `${guild.id}:${userId}:${level}`;
  const now = Date.now();
  for (const [id, time] of sent) if (now-time>60_000) sent.delete(id);
  if (sent.has(key) || sent.size >= 1000) return;
  sent.set(key,now);
  const channel = await guild.channels.fetch(settings.announceChannelId).catch(() => null);
  if (!channel?.isSendable()) return;
  await channel.send({ components: infoPanel(`${emojiMention(emojiler.common.active)} Seviye Atlandı`, [settings.announceTemplate.replaceAll("{user}", `<@${userId}>`).replaceAll("{level}", String(level)).replaceAll("{guild}", guild.name)]) as never, flags:componentsV2Flags, allowedMentions:{parse:[]} });
}
