const active = new Set<string>();

export function acquireProtectionAction(guildId: string, targetId: string, kind: "timeout" | "webhook"): (() => void) | null {
  const key = guildId + ":" + kind + ":" + targetId;
  if (active.has(key)) return null;
  active.add(key);
  return () => { active.delete(key); };
}
