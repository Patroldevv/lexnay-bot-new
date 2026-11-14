/** Pure level curve shared by the service, panel and rank card (no database dependency). */
export function levelThreshold(level: number, base = 100, growth = 50): number {
  return base * level + growth * level * level;
}
export function levelFromXp(xp: number, base = 100, growth = 50): number {
  return Math.max(
    0,
    Math.floor(
      (-base + Math.sqrt(base * base + 4 * growth * Math.max(0, xp))) /
        (2 * growth),
    ),
  );
}
