import type { GuildMember } from "discord.js";
import { roleExemptionKeys, type ProtectionRoleExemptions, type RoleExemptionKey } from "../database/schema/protection.js";

export const maxExemptRoles = 100;
export const exemptionPageSize = 25;

export function isRoleExemptionKey(key: string): key is RoleExemptionKey {
  return (roleExemptionKeys as readonly string[]).includes(key);
}

export function normalizeRoleExemptions(value: unknown, guildId: string): ProtectionRoleExemptions {
  const result: ProtectionRoleExemptions = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  for (const key of roleExemptionKeys) {
    const ids: unknown = Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
    if (!Array.isArray(ids)) continue;
    const valid = [...new Set(ids.filter((id): id is string => typeof id === "string" && /^\d{17,20}$/.test(id) && id !== guildId))]
      .sort().slice(0, maxExemptRoles);
    if (valid.length) result[key] = valid;
  }
  return result;
}

export function hasExemptRole(member: GuildMember | null, guildId: string, ids: readonly string[]): boolean {
  return Boolean(member && member.guild.id === guildId && ids.some((id) => id !== guildId && member.roles.cache.has(id)));
}
