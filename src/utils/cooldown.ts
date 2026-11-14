const entries = new Map<string, number>();
const maxEntries = 10_000;

/**
 * Returns true while the key is still cooling down (and leaves it untouched);
 * otherwise starts a new cooldown and returns false.
 */
export function hitCooldown(key: string, ms: number, now = Date.now()): boolean {
  const until = entries.get(key);
  if (until !== undefined && until > now) return true;
  if (entries.size >= maxEntries) {
    for (const [id, expiry] of entries) if (expiry <= now) entries.delete(id);
    if (entries.size >= maxEntries) entries.delete(entries.keys().next().value!);
  }
  entries.set(key, now + ms);
  return false;
}

/** Test helper. */
export function resetCooldowns(): void { entries.clear(); }
