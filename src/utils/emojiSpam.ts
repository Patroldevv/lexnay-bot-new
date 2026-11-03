import emojiRegex from "emoji-regex";

export const emojiLimits = {
  message: { min: 1, max: 100, fallback: 10 },
  window: { min: 0, max: 500, fallback: 20 },
  seconds: { min: 2, max: 60, fallback: 5 }
} as const;

export function clampEmojiLimit(value: number, kind: keyof typeof emojiLimits): number {
  const { min, max, fallback } = emojiLimits[kind];
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value))) : fallback;
}

export function countMessageEmojis(content: string): number {
  let count = 0;
  const unicodeContent = content.replace(/<a?:[A-Za-z0-9_]{2,32}:\d{17,20}>/g, () => {
    count++;
    return " ";
  });
  // Keep joiners, variation selectors and skin tones intact for Unicode sequences.
  for (const _match of unicodeContent.matchAll(emojiRegex())) count++;
  return count;
}

type EmojiSettings = {
  emojiMessageLimit: number;
  emojiWindowLimit: number;
  emojiWindowSeconds: number;
};
type EmojiMessage = { guildId: string | null; channelId: string; id: string; author: { id: string }; content: string };
type Entry = { count: number; at: number };
type Bucket = { entries: Map<string, Entry>; expires: number };
export type EmojiHit = { triggered: boolean; messageCount: number; windowCount: number };

export class EmojiSpamTracker {
  private readonly buckets = new Map<string, Bucket>();
  private nextCleanup = 0;

  check(message: EmojiMessage, settings: EmojiSettings, now = Date.now()): EmojiHit {
    const count = countMessageEmojis(message.content);
    const result = { triggered: count > settings.emojiMessageLimit, messageCount: count, windowCount: 0 };
    if (now >= this.nextCleanup) {
      for (const [key, bucket] of this.buckets) if (bucket.expires <= now) this.buckets.delete(key);
      this.nextCleanup = now + 30_000;
    }
    if (!message.guildId || !settings.emojiWindowLimit) return result;

    const key = `${message.guildId}:${message.channelId}:${message.author.id}`;
    const windowMs = settings.emojiWindowSeconds * 1000;
    const bucket = this.buckets.get(key) ?? { entries: new Map<string, Entry>(), expires: 0 };
    for (const [id, entry] of bucket.entries) if (entry.at + windowMs <= now) bucket.entries.delete(id);

    const previous = bucket.entries.get(message.id);
    // An edit replaces this message's contribution; repeated deliveries do not add to it.
    if (!count) bucket.entries.delete(message.id);
    else if (!previous || previous.count !== count) {
      bucket.entries.delete(message.id);
      bucket.entries.set(message.id, { count, at: now });
    }
    if (!bucket.entries.size) {
      this.buckets.delete(key);
      return result;
    }

    // Every retained entry has at least one emoji, so this cap preserves an exceeded limit.
    while (bucket.entries.size > settings.emojiWindowLimit + 1) bucket.entries.delete(bucket.entries.keys().next().value!);
    bucket.expires = Math.max(...Array.from(bucket.entries.values(), (entry) => entry.at)) + windowMs;
    if (!this.buckets.has(key) && this.buckets.size >= 5000) this.buckets.delete(this.buckets.keys().next().value!);
    this.buckets.delete(key);
    this.buckets.set(key, bucket);
    result.windowCount = Array.from(bucket.entries.values()).reduce((sum, entry) => sum + entry.count, 0);
    result.triggered ||= count > 0 && result.windowCount > settings.emojiWindowLimit;
    return result;
  }

  resetGuild(guildId: string): void {
    for (const key of this.buckets.keys()) if (key.startsWith(guildId + ":")) this.buckets.delete(key);
  }

  resetChannelMember(guildId: string, channelId: string, userId: string): void {
    this.buckets.delete(`${guildId}:${channelId}:${userId}`);
  }
}
