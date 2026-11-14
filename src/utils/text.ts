/**
 * Cuts a string to at most `max` UTF-16 units without ever splitting a character.
 * `slice` can cut an emoji (a surrogate pair) in half, and Discord rejects the whole message when it
 * contains half an emoji, which is how long channel, role and category names broke select menus.
 */
export function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  let out = "";
  for (const char of value) {
    if (out.length + char.length > max) break;
    out += char;
  }
  return out;
}

/** Replaces lone surrogates (half emoji) with U+FFFD. Safe to apply to any text bound for Discord. */
export function wellFormed(value: string): string {
  return (value as string & { toWellFormed?: () => string }).toWellFormed?.() ?? value;
}

/** Deep copy of a request body with every string made well-formed; non-plain values (Buffer, Date...) pass through. */
export function sanitizeBody<T>(value: T): T {
  if (typeof value === "string") return wellFormed(value) as T;
  if (Array.isArray(value)) return value.map(sanitizeBody) as T;
  if (value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = sanitizeBody(item);
    return out as T;
  }
  return value;
}
