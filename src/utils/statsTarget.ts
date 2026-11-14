import type { Message } from "discord.js";

/** First mention, or the first argument when it is a mention-like or raw user ID. */
export function parseUserTarget(message: Message, args: string[]): string | null {
  const mentioned = message.mentions.users.first()?.id;
  if (mentioned) return mentioned;
  const raw = args[0]?.replace(/[<@!>]/g, "");
  return raw && /^\d{17,20}$/.test(raw) ? raw : null;
}
