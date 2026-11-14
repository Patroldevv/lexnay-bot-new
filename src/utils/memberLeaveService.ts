import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import {
  AuditLogEvent,
  PermissionFlagsBits,
  type Guild,
  type GuildAuditLogsEntry,
  type GuildBan,
  type GuildMember,
  type PartialGuildMember
} from "discord.js";
import { db } from "../database/index.js";
import {
  memberLeaveLogs,
  moderationCases,
  type MemberLeaveReasonType
} from "../database/schema/index.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { getModerationManagerRoleIds } from "./moderationActions.js";
import { isOwner } from "./ownerOnly.js";
import { logger } from "./logger.js";

export type { MemberLeaveReasonType };
export type LeaveFilter = "all" | MemberLeaveReasonType;
export type MemberLeaveRow = typeof memberLeaveLogs.$inferSelect;
type ModerationCaseRow = typeof moderationCases.$inferSelect;

export type AuditMatchSnapshot = {
  id: string;
  reasonType: "kicked" | "banned";
  reason: string | null;
  executorId: string | null;
  createdAtMs: number;
};

export type MemberLeaveViewRecord = {
  id: string;
  guildId: string;
  userId: string;
  userTag: string | null;
  userAvatarUrl: string | null;
  reasonType: MemberLeaveReasonType;
  reason: string | null;
  moderatorId: string | null;
  caseId: string | null;
  caseNumber: number | null;
  auditEntryId: string | null;
  hasAuditPermission: boolean;
  joinedAt: Date | null;
  leftAt: Date;
  metadata: Record<string, unknown>;
  source: "recorded" | "fallback";
};

export type LeaveFilterCounts = {
  all: number;
  kicked: number;
  banned: number;
  left: number;
  unknown: number;
};

export type LeaveUserQueryResult = {
  foundGuild: boolean;
  guildId: string;
  guildName: string | null;
  guildIconUrl: string;
  authorized: boolean;
  isCurrentlyInGuild: boolean;
  currentMemberJoinedAt: Date | null;
  targetId: string;
  targetTag: string | null;
  targetAvatarUrl: string;
  records: MemberLeaveViewRecord[];
  totalRecords: number;
  fallbackRecord: MemberLeaveViewRecord | null;
  hasAuditPermission: boolean;
  hasBanPermission: boolean;
};

export type LeaveListQueryResult = {
  foundGuild: boolean;
  guildId: string;
  guildName: string | null;
  guildIconUrl: string;
  authorized: boolean;
  records: MemberLeaveViewRecord[];
  total: number;
  counts: LeaveFilterCounts;
  hasAuditPermission: boolean;
};

type GuildLeaveProbe = {
  found: boolean;
  authorized: boolean;
  guildName: string | null;
  guildIconUrl: string;
  hasAuditPermission: boolean;
  hasBanPermission: boolean;
  isCurrentlyInGuild: boolean;
  currentMemberJoinedAtMs: number | null;
  targetTag: string | null;
  targetAvatarUrl: string | null;
  activeBan: { reason: string | null } | null;
  latestAudit: AuditMatchSnapshot | null;
};

const AUDIT_CORRELATION_WINDOW_MS = 25_000;
const CASE_CORRELATION_WINDOW_MS = 120_000;
const DEDUPE_LEAVE_WINDOW_MS = 2_000;
const DEFAULT_AVATAR_URL = "https://cdn.discordapp.com/embed/avatars/0.png";

function extractAuditTargetId(entry: Pick<GuildAuditLogsEntry, "target" | "targetId">): string | null {
  if (typeof entry.target === "object" && entry.target !== null && "id" in entry.target && entry.target.id) {
    return String(entry.target.id);
  }

  return entry.targetId ? String(entry.targetId) : null;
}

function getFallbackAvatar(client?: { user?: { displayAvatarURL?: (opts: { size: number }) => string } | null } | null): string {
  return client?.user?.displayAvatarURL?.({ size: 256 }) ?? DEFAULT_AVATAR_URL;
}

function toViewRecord(row: MemberLeaveRow): MemberLeaveViewRecord {
  return {
    id: row.id,
    guildId: row.guildId,
    userId: row.userId,
    userTag: row.userTag,
    userAvatarUrl: row.userAvatarUrl,
    reasonType: row.reasonType,
    reason: row.reason,
    moderatorId: row.moderatorId,
    caseId: row.caseId,
    caseNumber: row.caseNumber,
    auditEntryId: row.auditEntryId,
    hasAuditPermission: row.hasAuditPermission !== 0,
    joinedAt: row.joinedAt,
    leftAt: row.leftAt,
    metadata: row.metadata,
    source: "recorded"
  };
}

async function resolveBotMember(guild: Guild) {
  if (guild.members?.me) {
    return guild.members.me;
  }

  if (typeof guild.members?.fetchMe === "function") {
    return guild.members.fetchMe().catch(() => null);
  }

  return null;
}

async function getUsedAuditIds(guildId: string): Promise<Set<string>> {
  const rows = await db
    .select({ auditEntryId: memberLeaveLogs.auditEntryId })
    .from(memberLeaveLogs)
    .where(eq(memberLeaveLogs.guildId, guildId));

  const used = new Set<string>();
  for (const row of rows) {
    if (row.auditEntryId) {
      used.add(row.auditEntryId);
    }
  }
  return used;
}

async function fetchGuildBanSafe(guild: Guild, userId: string): Promise<GuildBan | null> {
  if (typeof guild.bans?.fetch !== "function") {
    return null;
  }

  return guild.bans.fetch(userId).catch(() => null);
}

async function fetchLatestAuditSnapshot(
  guild: Guild,
  targetId: string,
  options: { afterMs?: number; limit?: number; usedAuditIds?: Set<string> } = {}
): Promise<{ hasPermission: boolean; readSucceeded: boolean; entry: AuditMatchSnapshot | null }> {
  const me = await resolveBotMember(guild);
  const hasPermission = Boolean(me?.permissions?.has?.(PermissionFlagsBits.ViewAuditLog));

  if (!hasPermission || typeof guild.fetchAuditLogs !== "function") {
    return { hasPermission, readSucceeded: false, entry: null };
  }

  const limit = options.limit ?? 15;
  const [banLogs, kickLogs] = await Promise.all([
    guild.fetchAuditLogs({ type: AuditLogEvent.MemberBanAdd, limit }).catch(() => null),
    guild.fetchAuditLogs({ type: AuditLogEvent.MemberKick, limit }).catch(() => null)
  ]);

  const readSucceeded = banLogs !== null && kickLogs !== null;
  const candidates: AuditMatchSnapshot[] = [];

  for (const [entries, reasonType] of [
    [banLogs?.entries, "banned"],
    [kickLogs?.entries, "kicked"]
  ] as const) {
    if (!entries) continue;
    for (const entry of entries.values()) {
      if (extractAuditTargetId(entry) !== targetId) continue;
      if (options.usedAuditIds?.has(entry.id)) continue;
      const createdAtMs = entry.createdTimestamp ?? entry.createdAt?.getTime?.() ?? 0;
      if (options.afterMs !== undefined && createdAtMs < options.afterMs) continue;

      candidates.push({
        id: entry.id,
        reasonType,
        reason: entry.reason ?? null,
        executorId: entry.executorId ?? null,
        createdAtMs
      });
    }
  }

  candidates.sort((left, right) => right.createdAtMs - left.createdAtMs);
  return {
    hasPermission,
    readSucceeded,
    entry: candidates[0] ?? null
  };
}

async function findRelevantLeaveCase(
  guildId: string,
  targetId: string,
  options: { referenceMs: number; allowActiveBanWithoutWindow?: boolean; preferredTypes?: Array<"ban" | "tempban" | "kick"> }
): Promise<ModerationCaseRow | null> {
  const rows = await db
    .select()
    .from(moderationCases)
    .where(
      and(
        eq(moderationCases.guildId, guildId),
        eq(moderationCases.targetId, targetId),
        inArray(moderationCases.type, options.preferredTypes ?? ["ban", "tempban", "kick"]),
        ne(moderationCases.status, "revoked")
      )
    )
    .orderBy(desc(moderationCases.createdAt))
    .limit(5);

  const windowStart = options.referenceMs - CASE_CORRELATION_WINDOW_MS;
  const windowEnd = options.referenceMs + 10_000;

  for (const row of rows) {
    const createdMs = row.createdAt.getTime();
    if (createdMs >= windowStart && createdMs <= windowEnd) {
      return row;
    }
    if (
      options.allowActiveBanWithoutWindow &&
      (row.type === "ban" || row.type === "tempban") &&
      row.status === "active"
    ) {
      return row;
    }
  }

  return null;
}

function classifyLeaveFromEvidence(input: {
  banInfo: { reason: string | null } | null;
  auditEntry: AuditMatchSnapshot | null;
  caseRow: ModerationCaseRow | null;
  hasAuditPermission: boolean;
  auditReadSucceeded: boolean;
}): {
  reasonType: MemberLeaveReasonType;
  reason: string | null;
  moderatorId: string | null;
  caseId: string | null;
  caseNumber: number | null;
  auditEntryId: string | null;
} {
  const { banInfo, auditEntry, caseRow, hasAuditPermission, auditReadSucceeded } = input;
  const isBanCase = caseRow && (caseRow.type === "ban" || caseRow.type === "tempban");

  if (auditEntry?.reasonType === "banned" || banInfo || isBanCase) {
    return {
      reasonType: "banned",
      reason: caseRow?.reason ?? auditEntry?.reason ?? banInfo?.reason ?? null,
      moderatorId: caseRow?.moderatorId ?? auditEntry?.executorId ?? null,
      caseId: caseRow?.id ?? null,
      caseNumber: caseRow?.caseNumber ?? null,
      auditEntryId: auditEntry?.reasonType === "banned" ? auditEntry.id : null
    };
  }

  if (auditEntry?.reasonType === "kicked" || caseRow?.type === "kick") {
    return {
      reasonType: "kicked",
      reason: caseRow?.reason ?? auditEntry?.reason ?? null,
      moderatorId: caseRow?.moderatorId ?? auditEntry?.executorId ?? null,
      caseId: caseRow?.id ?? null,
      caseNumber: caseRow?.caseNumber ?? null,
      auditEntryId: auditEntry?.reasonType === "kicked" ? auditEntry.id : null
    };
  }

  return {
    reasonType: hasAuditPermission && auditReadSucceeded ? "left" : "unknown",
    reason: null,
    moderatorId: null,
    caseId: null,
    caseNumber: null,
    auditEntryId: null
  };
}

/**
 * Records a guild departure in SQLite and inspects moderation cases, ban list,
 * and audit logs so kicks/bans/self-leaves/unknowns are classified reliably.
 */
export async function recordMemberLeave(
  member: GuildMember | PartialGuildMember,
  options: { now?: Date } = {}
): Promise<MemberLeaveRow | null> {
  const now = options.now ?? new Date();
  const nowMs = now.getTime();
  const guild = member.guild;

  const [latestExisting] = await db
    .select()
    .from(memberLeaveLogs)
    .where(and(eq(memberLeaveLogs.guildId, guild.id), eq(memberLeaveLogs.userId, member.id)))
    .orderBy(desc(memberLeaveLogs.leftAt))
    .limit(1);

  if (latestExisting && Math.abs(nowMs - latestExisting.leftAt.getTime()) < DEDUPE_LEAVE_WINDOW_MS) {
    return latestExisting;
  }

  const usedAuditIds = await getUsedAuditIds(guild.id);
  const [banInfo, auditSnapshot] = await Promise.all([
    fetchGuildBanSafe(guild, member.id),
    fetchLatestAuditSnapshot(guild, member.id, {
      afterMs: nowMs - AUDIT_CORRELATION_WINDOW_MS,
      limit: 10,
      usedAuditIds
    })
  ]);

  const caseRow = await findRelevantLeaveCase(guild.id, member.id, {
    referenceMs: nowMs,
    allowActiveBanWithoutWindow: Boolean(banInfo)
  });

  const classified = classifyLeaveFromEvidence({
    banInfo: banInfo ? { reason: banInfo.reason ?? null } : null,
    auditEntry: auditSnapshot.entry,
    caseRow,
    hasAuditPermission: auditSnapshot.hasPermission,
    auditReadSucceeded: auditSnapshot.readSucceeded
  });

  const joinedAt = member.joinedAt ?? (member.joinedTimestamp ? new Date(member.joinedTimestamp) : null);
  const userTag = member.user?.tag ?? member.user?.username ?? null;
  const userAvatarUrl = typeof member.user?.displayAvatarURL === "function"
    ? member.user.displayAvatarURL({ size: 256 })
    : null;

  const row: typeof memberLeaveLogs.$inferInsert = {
    id: randomUUID(),
    guildId: guild.id,
    userId: member.id,
    userTag,
    userAvatarUrl,
    reasonType: classified.reasonType,
    reason: classified.reason,
    moderatorId: classified.moderatorId,
    caseId: classified.caseId,
    caseNumber: classified.caseNumber,
    auditEntryId: classified.auditEntryId,
    hasAuditPermission: auditSnapshot.hasPermission ? 1 : 0,
    joinedAt,
    leftAt: now,
    metadata: {
      bot: Boolean(member.user?.bot),
      auditReadSucceeded: auditSnapshot.readSucceeded
    }
  };

  await db.insert(memberLeaveLogs).values(row).onConflictDoNothing();
  const [inserted] = await db
    .select()
    .from(memberLeaveLogs)
    .where(eq(memberLeaveLogs.id, row.id))
    .limit(1);

  return inserted ?? null;
}

/**
 * Upgrades a recent "left" or "unknown" departure row when Discord delivers
 * the corresponding kick/ban audit log entry moments after GuildMemberRemove.
 */
export async function correlateLeaveFromAuditEntry(
  entry: GuildAuditLogsEntry,
  guild: Guild
): Promise<boolean> {
  if (entry.action !== AuditLogEvent.MemberKick && entry.action !== AuditLogEvent.MemberBanAdd) {
    return false;
  }

  const targetId = extractAuditTargetId(entry);
  if (!targetId) {
    return false;
  }

  const reasonType: "kicked" | "banned" = entry.action === AuditLogEvent.MemberBanAdd ? "banned" : "kicked";
  const usedAuditIds = await getUsedAuditIds(guild.id);
  if (usedAuditIds.has(entry.id)) {
    return false;
  }

  const cutoff = new Date((entry.createdTimestamp ?? Date.now()) - AUDIT_CORRELATION_WINDOW_MS);
  const [recentRow] = await db
    .select()
    .from(memberLeaveLogs)
    .where(
      and(
        eq(memberLeaveLogs.guildId, guild.id),
        eq(memberLeaveLogs.userId, targetId),
        gte(memberLeaveLogs.leftAt, cutoff)
      )
    )
    .orderBy(desc(memberLeaveLogs.leftAt))
    .limit(1);

  if (!recentRow || (recentRow.reasonType !== "left" && recentRow.reasonType !== "unknown")) {
    return false;
  }

  const caseRow = await findRelevantLeaveCase(guild.id, targetId, {
    referenceMs: entry.createdTimestamp ?? Date.now(),
    allowActiveBanWithoutWindow: reasonType === "banned",
    preferredTypes: reasonType === "banned" ? ["ban", "tempban"] : ["kick"]
  });

  await db
    .update(memberLeaveLogs)
    .set({
      reasonType,
      reason: caseRow?.reason ?? entry.reason ?? recentRow.reason ?? null,
      moderatorId: caseRow?.moderatorId ?? entry.executorId ?? recentRow.moderatorId ?? null,
      caseId: caseRow?.id ?? recentRow.caseId ?? null,
      caseNumber: caseRow?.caseNumber ?? recentRow.caseNumber ?? null,
      auditEntryId: entry.id,
      hasAuditPermission: 1,
      metadata: {
        ...recentRow.metadata,
        correlatedByAudit: true
      }
    })
    .where(eq(memberLeaveLogs.id, recentRow.id));

  return true;
}

/**
 * Upgrades a recent departure row when GuildBanAdd confirms a ban (useful even
 * when ViewAuditLog is disabled on the guild).
 */
export async function correlateLeaveFromBanAdd(ban: GuildBan): Promise<boolean> {
  const cutoff = new Date(Date.now() - AUDIT_CORRELATION_WINDOW_MS);
  const [recentRow] = await db
    .select()
    .from(memberLeaveLogs)
    .where(
      and(
        eq(memberLeaveLogs.guildId, ban.guild.id),
        eq(memberLeaveLogs.userId, ban.user.id),
        gte(memberLeaveLogs.leftAt, cutoff)
      )
    )
    .orderBy(desc(memberLeaveLogs.leftAt))
    .limit(1);

  if (!recentRow || (recentRow.reasonType !== "left" && recentRow.reasonType !== "unknown")) {
    return false;
  }

  const caseRow = await findRelevantLeaveCase(ban.guild.id, ban.user.id, {
    referenceMs: Date.now(),
    allowActiveBanWithoutWindow: true,
    preferredTypes: ["ban", "tempban"]
  });

  await db
    .update(memberLeaveLogs)
    .set({
      reasonType: "banned",
      reason: caseRow?.reason ?? ban.reason ?? recentRow.reason ?? null,
      moderatorId: caseRow?.moderatorId ?? recentRow.moderatorId ?? null,
      caseId: caseRow?.id ?? recentRow.caseId ?? null,
      caseNumber: caseRow?.caseNumber ?? recentRow.caseNumber ?? null,
      metadata: {
        ...recentRow.metadata,
        correlatedByBanAdd: true
      }
    })
    .where(eq(memberLeaveLogs.id, recentRow.id));

  return true;
}

export async function hasGuildLeaveInspectPermission(
  guild: Guild,
  viewerId: string,
  managerRoleIds: string[]
): Promise<boolean> {
  if (isOwner(viewerId) || guild.ownerId === viewerId) {
    return true;
  }

  const member = guild.members.cache.get(viewerId) ?? (typeof guild.members?.fetch === "function"
    ? await guild.members.fetch(viewerId).catch(() => null)
    : null);
  if (!member) {
    return false;
  }

  return (
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    member.permissions.has(PermissionFlagsBits.ManageGuild) ||
    member.permissions.has(PermissionFlagsBits.KickMembers) ||
    member.permissions.has(PermissionFlagsBits.BanMembers) ||
    member.permissions.has(PermissionFlagsBits.ModerateMembers) ||
    managerRoleIds.some((roleId) => member.roles.cache.has(roleId))
  );
}

async function probeGuildLocally(
  client: LexnayClient,
  guild: Guild,
  input: {
    targetId: string | null;
    viewerId: string;
    needsAuthCheck: boolean;
    managerRoleIds: string[];
    usedAuditIds: Set<string>;
  }
): Promise<GuildLeaveProbe> {
  const guildIconUrl = guild.iconURL?.({ size: 256 }) ?? getFallbackAvatar(client);
  const authorized = input.needsAuthCheck
    ? await hasGuildLeaveInspectPermission(guild, input.viewerId, input.managerRoleIds)
    : true;

  const me = await resolveBotMember(guild);
  const hasAuditPermission = Boolean(me?.permissions?.has?.(PermissionFlagsBits.ViewAuditLog));
  const hasBanPermission = Boolean(me?.permissions?.has?.(PermissionFlagsBits.BanMembers));

  if (!authorized || !input.targetId) {
    return {
      found: true,
      authorized,
      guildName: guild.name,
      guildIconUrl,
      hasAuditPermission,
      hasBanPermission,
      isCurrentlyInGuild: false,
      currentMemberJoinedAtMs: null,
      targetTag: null,
      targetAvatarUrl: null,
      activeBan: null,
      latestAudit: null
    };
  }

  const cachedMember = guild.members?.cache?.get?.(input.targetId) ?? null;
  const fetchedMember = cachedMember ?? (typeof guild.members?.fetch === "function"
    ? await guild.members.fetch(input.targetId).catch(() => null)
    : null);

  const [banInfo, auditSnapshot] = await Promise.all([
    fetchedMember ? Promise.resolve(null) : fetchGuildBanSafe(guild, input.targetId),
    fetchedMember
      ? Promise.resolve({ hasPermission: hasAuditPermission, readSucceeded: false, entry: null })
      : fetchLatestAuditSnapshot(guild, input.targetId, {
        limit: 50,
        usedAuditIds: input.usedAuditIds
      })
  ]);

  let targetTag = fetchedMember?.user?.tag ?? fetchedMember?.user?.username ?? banInfo?.user?.tag ?? banInfo?.user?.username ?? null;
  let targetAvatarUrl = typeof fetchedMember?.user?.displayAvatarURL === "function"
    ? fetchedMember.user.displayAvatarURL({ size: 256 })
    : typeof banInfo?.user?.displayAvatarURL === "function"
      ? banInfo.user.displayAvatarURL({ size: 256 })
      : null;

  if (!targetTag && typeof client.users?.fetch === "function") {
    const user = client.users.cache?.get?.(input.targetId) ?? await client.users.fetch(input.targetId).catch(() => null);
    if (user) {
      targetTag = user.tag ?? user.username ?? null;
      if (typeof user.displayAvatarURL === "function") {
        targetAvatarUrl = user.displayAvatarURL({ size: 256 });
      }
    }
  }

  return {
    found: true,
    authorized: true,
    guildName: guild.name,
    guildIconUrl,
    hasAuditPermission,
    hasBanPermission,
    isCurrentlyInGuild: Boolean(fetchedMember),
    currentMemberJoinedAtMs: fetchedMember?.joinedTimestamp ?? fetchedMember?.joinedAt?.getTime?.() ?? null,
    targetTag,
    targetAvatarUrl,
    activeBan: banInfo ? { reason: banInfo.reason ?? null } : null,
    latestAudit: auditSnapshot.entry
  };
}

async function probeGuildForLeave(
  client: LexnayClient,
  input: {
    guildId: string;
    targetId: string | null;
    viewerId: string;
    needsAuthCheck: boolean;
  }
): Promise<GuildLeaveProbe> {
  const managerRoleIds = input.needsAuthCheck ? await getModerationManagerRoleIds(input.guildId) : [];
  const usedAuditIds = input.targetId ? [...await getUsedAuditIds(input.guildId)] : [];

  const localGuild = client.guilds.cache.get(input.guildId)
    ?? (client.shard ? null : await client.guilds.fetch?.(input.guildId).catch(() => null));

  if (localGuild) {
    return probeGuildLocally(client, localGuild, {
      ...input,
      managerRoleIds,
      usedAuditIds: new Set(usedAuditIds)
    });
  }

  if (!client.shard) {
    return {
      found: false,
      authorized: false,
      guildName: null,
      guildIconUrl: getFallbackAvatar(client),
      hasAuditPermission: false,
      hasBanPermission: false,
      isCurrentlyInGuild: false,
      currentMemberJoinedAtMs: null,
      targetTag: null,
      targetAvatarUrl: null,
      activeBan: null,
      latestAudit: null
    };
  }

  const results = (await client.shard.broadcastEval(
    async (shardClient, context) => {
      const guild = shardClient.guilds.cache.get(context.guildId);
      if (!guild) {
        return null;
      }

      const guildIconUrl = guild.iconURL({ size: 256 }) ?? shardClient.user?.displayAvatarURL({ size: 256 }) ?? "https://cdn.discordapp.com/embed/avatars/0.png";
      let authorized = !context.needsAuthCheck;
      if (context.needsAuthCheck) {
        if (guild.ownerId === context.viewerId) {
          authorized = true;
        } else {
          const viewerMember = guild.members.cache.get(context.viewerId) ?? await guild.members.fetch(context.viewerId).catch(() => null);
          if (viewerMember) {
            authorized =
              viewerMember.permissions.has("Administrator") ||
              viewerMember.permissions.has("ManageGuild") ||
              viewerMember.permissions.has("KickMembers") ||
              viewerMember.permissions.has("BanMembers") ||
              viewerMember.permissions.has("ModerateMembers") ||
              context.managerRoleIds.some((roleId: string) => viewerMember.roles.cache.has(roleId));
          }
        }
      }

      const me = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
      const hasAuditPermission = Boolean(me?.permissions.has("ViewAuditLog"));
      const hasBanPermission = Boolean(me?.permissions.has("BanMembers"));

      if (!authorized || !context.targetId) {
        return {
          found: true,
          authorized,
          guildName: guild.name,
          guildIconUrl,
          hasAuditPermission,
          hasBanPermission,
          isCurrentlyInGuild: false,
          currentMemberJoinedAtMs: null,
          targetTag: null,
          targetAvatarUrl: null,
          activeBan: null,
          latestAudit: null
        };
      }

      const targetMember = guild.members.cache.get(context.targetId) ?? await guild.members.fetch(context.targetId).catch(() => null);
      const banInfo = targetMember ? null : await guild.bans.fetch(context.targetId).catch(() => null);
      let latestAudit = null;

      if (!targetMember && hasAuditPermission) {
        const usedSet = new Set<string>(context.usedAuditIds);
        const [banLogs, kickLogs] = await Promise.all([
          guild.fetchAuditLogs({ type: context.banEvent, limit: 50 }).catch(() => null),
          guild.fetchAuditLogs({ type: context.kickEvent, limit: 50 }).catch(() => null)
        ]);

        const matches = [];
        for (const [entries, reasonType] of [
          [banLogs?.entries, "banned"],
          [kickLogs?.entries, "kicked"]
        ] as const) {
          if (!entries) continue;
          for (const entry of entries.values()) {
            const entryTargetId = typeof entry.target === "object" && entry.target !== null && "id" in entry.target
              ? String(entry.target.id)
              : entry.targetId ? String(entry.targetId) : null;
            if (entryTargetId !== context.targetId || usedSet.has(entry.id)) continue;
            matches.push({
              id: entry.id,
              reasonType,
              reason: entry.reason ?? null,
              executorId: entry.executorId ?? null,
              createdAtMs: entry.createdTimestamp ?? entry.createdAt.getTime()
            });
          }
        }
        matches.sort((left, right) => right.createdAtMs - left.createdAtMs);
        latestAudit = matches[0] ?? null;
      }

      let targetTag = targetMember?.user.tag ?? banInfo?.user.tag ?? null;
      let targetAvatarUrl = targetMember?.user.displayAvatarURL({ size: 256 }) ?? banInfo?.user.displayAvatarURL({ size: 256 }) ?? null;
      if (!targetTag) {
        const user = shardClient.users.cache.get(context.targetId) ?? await shardClient.users.fetch(context.targetId).catch(() => null);
        if (user) {
          targetTag = user.tag ?? user.username ?? null;
          targetAvatarUrl = user.displayAvatarURL({ size: 256 });
        }
      }

      return {
        found: true,
        authorized: true,
        guildName: guild.name,
        guildIconUrl,
        hasAuditPermission,
        hasBanPermission,
        isCurrentlyInGuild: Boolean(targetMember),
        currentMemberJoinedAtMs: targetMember?.joinedTimestamp ?? null,
        targetTag,
        targetAvatarUrl,
        activeBan: banInfo ? { reason: banInfo.reason ?? null } : null,
        latestAudit
      };
    },
    {
      context: {
        guildId: input.guildId,
        targetId: input.targetId,
        viewerId: input.viewerId,
        needsAuthCheck: input.needsAuthCheck,
        managerRoleIds,
        usedAuditIds,
        banEvent: AuditLogEvent.MemberBanAdd,
        kickEvent: AuditLogEvent.MemberKick
      }
    }
  )) as Array<GuildLeaveProbe | null>;

  return results.find((item): item is GuildLeaveProbe => item !== null) ?? {
    found: false,
    authorized: false,
    guildName: null,
    guildIconUrl: getFallbackAvatar(client),
    hasAuditPermission: false,
    hasBanPermission: false,
    isCurrentlyInGuild: false,
    currentMemberJoinedAtMs: null,
    targetTag: null,
    targetAvatarUrl: null,
    activeBan: null,
    latestAudit: null
  };
}

async function reconcileLatestLeaveIfNeeded(
  guildId: string,
  targetId: string,
  probe: GuildLeaveProbe
): Promise<void> {
  if (probe.isCurrentlyInGuild) {
    return;
  }

  const [latest] = await db
    .select()
    .from(memberLeaveLogs)
    .where(and(eq(memberLeaveLogs.guildId, guildId), eq(memberLeaveLogs.userId, targetId)))
    .orderBy(desc(memberLeaveLogs.leftAt))
    .limit(1);

  if (!latest || (latest.reasonType !== "left" && latest.reasonType !== "unknown")) {
    return;
  }

  const validAudit = probe.latestAudit && probe.latestAudit.createdAtMs >= latest.leftAt.getTime() - AUDIT_CORRELATION_WINDOW_MS
    ? probe.latestAudit
    : null;
  const caseRow = await findRelevantLeaveCase(guildId, targetId, {
    referenceMs: latest.leftAt.getTime(),
    allowActiveBanWithoutWindow: Boolean(probe.activeBan)
  });

  if (!probe.activeBan && !validAudit && !caseRow) {
    return;
  }

  const next = classifyLeaveFromEvidence({
    banInfo: probe.activeBan,
    auditEntry: validAudit,
    caseRow,
    hasAuditPermission: probe.hasAuditPermission,
    auditReadSucceeded: true
  });

  if (next.reasonType !== "kicked" && next.reasonType !== "banned") {
    return;
  }

  try {
    await db
      .update(memberLeaveLogs)
      .set({
        reasonType: next.reasonType,
        reason: next.reason ?? latest.reason,
        moderatorId: next.moderatorId ?? latest.moderatorId,
        caseId: next.caseId ?? latest.caseId,
        caseNumber: next.caseNumber ?? latest.caseNumber,
        auditEntryId: next.auditEntryId ?? latest.auditEntryId,
        metadata: {
          ...latest.metadata,
          reconciledOnQuery: true
        }
      })
      .where(eq(memberLeaveLogs.id, latest.id));
  } catch (error) {
    logger.warn(
      `member_leave_logs on-demand reconciliation skipped: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

async function buildHistoricalFallbackRecord(
  guildId: string,
  targetId: string,
  probe: GuildLeaveProbe
): Promise<MemberLeaveViewRecord | null> {
  if (probe.isCurrentlyInGuild) {
    return null;
  }

  const [latestCase] = await db
    .select()
    .from(moderationCases)
    .where(
      and(
        eq(moderationCases.guildId, guildId),
        eq(moderationCases.targetId, targetId),
        inArray(moderationCases.type, ["ban", "tempban", "kick"]),
        ne(moderationCases.status, "revoked")
      )
    )
    .orderBy(desc(moderationCases.createdAt))
    .limit(1);

  const auditEntry = probe.latestAudit;

  if (probe.activeBan || auditEntry?.reasonType === "banned" || (latestCase && (latestCase.type === "ban" || latestCase.type === "tempban") && latestCase.status === "active")) {
    const isBanCase = latestCase && (latestCase.type === "ban" || latestCase.type === "tempban");
    const banTimestamp = auditEntry?.reasonType === "banned"
      ? new Date(auditEntry.createdAtMs)
      : isBanCase
        ? latestCase.createdAt
        : new Date();

    return {
      id: "fallback",
      guildId,
      userId: targetId,
      userTag: probe.targetTag,
      userAvatarUrl: probe.targetAvatarUrl,
      reasonType: "banned",
      reason: (isBanCase ? latestCase.reason : null) ?? auditEntry?.reason ?? probe.activeBan?.reason ?? null,
      moderatorId: (isBanCase ? latestCase.moderatorId : null) ?? auditEntry?.executorId ?? null,
      caseId: isBanCase ? latestCase.id : null,
      caseNumber: isBanCase ? latestCase.caseNumber : null,
      auditEntryId: auditEntry?.reasonType === "banned" ? auditEntry.id : null,
      hasAuditPermission: probe.hasAuditPermission,
      joinedAt: null,
      leftAt: banTimestamp,
      metadata: { historicalFallback: true },
      source: "fallback"
    };
  }

  if (auditEntry?.reasonType === "kicked" || latestCase?.type === "kick") {
    const kickCase = latestCase?.type === "kick" ? latestCase : null;
    const kickTimestamp = auditEntry?.reasonType === "kicked"
      ? new Date(auditEntry.createdAtMs)
      : kickCase?.createdAt ?? new Date();

    return {
      id: "fallback",
      guildId,
      userId: targetId,
      userTag: probe.targetTag,
      userAvatarUrl: probe.targetAvatarUrl,
      reasonType: "kicked",
      reason: kickCase?.reason ?? auditEntry?.reason ?? null,
      moderatorId: kickCase?.moderatorId ?? auditEntry?.executorId ?? null,
      caseId: kickCase?.id ?? null,
      caseNumber: kickCase?.caseNumber ?? null,
      auditEntryId: auditEntry?.reasonType === "kicked" ? auditEntry.id : null,
      hasAuditPermission: probe.hasAuditPermission,
      joinedAt: null,
      leftAt: kickTimestamp,
      metadata: { historicalFallback: true },
      source: "fallback"
    };
  }

  return null;
}

export async function queryUserLeaveHistory(
  client: LexnayClient,
  input: { guildId: string; targetId: string; viewerId: string; page: number; pageSize: number }
): Promise<LeaveUserQueryResult> {
  const needsAuthCheck = input.targetId !== input.viewerId && !isOwner(input.viewerId);
  const probe = await probeGuildForLeave(client, {
    guildId: input.guildId,
    targetId: input.targetId,
    viewerId: input.viewerId,
    needsAuthCheck
  });

  if (!probe.found || !probe.authorized) {
    return {
      foundGuild: probe.found,
      guildId: input.guildId,
      guildName: probe.guildName,
      guildIconUrl: probe.guildIconUrl,
      authorized: false,
      isCurrentlyInGuild: false,
      currentMemberJoinedAt: null,
      targetId: input.targetId,
      targetTag: null,
      targetAvatarUrl: getFallbackAvatar(client),
      records: [],
      totalRecords: 0,
      fallbackRecord: null,
      hasAuditPermission: probe.hasAuditPermission,
      hasBanPermission: probe.hasBanPermission
    };
  }

  await reconcileLatestLeaveIfNeeded(input.guildId, input.targetId, probe);

  const whereClause = and(
    eq(memberLeaveLogs.guildId, input.guildId),
    eq(memberLeaveLogs.userId, input.targetId)
  );

  const [countRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(memberLeaveLogs)
    .where(whereClause);

  const totalRecords = Number(countRow?.count ?? 0);
  const totalPages = Math.max(1, Math.ceil(totalRecords / input.pageSize));
  const clampedPage = Math.min(Math.max(0, input.page), totalPages - 1);

  const rows = totalRecords > 0
    ? await db
      .select()
      .from(memberLeaveLogs)
      .where(whereClause)
      .orderBy(desc(memberLeaveLogs.leftAt))
      .limit(input.pageSize)
      .offset(clampedPage * input.pageSize)
    : [];

  const records = rows.map(toViewRecord);
  const fallbackRecord = totalRecords === 0
    ? await buildHistoricalFallbackRecord(input.guildId, input.targetId, probe)
    : null;

  return {
    foundGuild: true,
    guildId: input.guildId,
    guildName: probe.guildName,
    guildIconUrl: probe.guildIconUrl,
    authorized: true,
    isCurrentlyInGuild: probe.isCurrentlyInGuild,
    currentMemberJoinedAt: probe.currentMemberJoinedAtMs ? new Date(probe.currentMemberJoinedAtMs) : null,
    targetId: input.targetId,
    targetTag: probe.targetTag ?? records[0]?.userTag ?? null,
    targetAvatarUrl: probe.targetAvatarUrl ?? records[0]?.userAvatarUrl ?? getFallbackAvatar(client),
    records,
    totalRecords,
    fallbackRecord,
    hasAuditPermission: probe.hasAuditPermission,
    hasBanPermission: probe.hasBanPermission
  };
}

export async function queryGuildLeaveList(
  client: LexnayClient,
  input: { guildId: string; viewerId: string; filter: LeaveFilter; page: number; pageSize: number }
): Promise<LeaveListQueryResult> {
  const needsAuthCheck = !isOwner(input.viewerId);
  const probe = await probeGuildForLeave(client, {
    guildId: input.guildId,
    targetId: null,
    viewerId: input.viewerId,
    needsAuthCheck
  });

  const emptyCounts: LeaveFilterCounts = { all: 0, kicked: 0, banned: 0, left: 0, unknown: 0 };

  if (!probe.found || !probe.authorized) {
    return {
      foundGuild: probe.found,
      guildId: input.guildId,
      guildName: probe.guildName,
      guildIconUrl: probe.guildIconUrl,
      authorized: false,
      records: [],
      total: 0,
      counts: emptyCounts,
      hasAuditPermission: probe.hasAuditPermission
    };
  }

  const groupedCounts = await db
    .select({
      reasonType: memberLeaveLogs.reasonType,
      count: sql<number>`count(*)`
    })
    .from(memberLeaveLogs)
    .where(eq(memberLeaveLogs.guildId, input.guildId))
    .groupBy(memberLeaveLogs.reasonType);

  const counts: LeaveFilterCounts = { ...emptyCounts };
  for (const item of groupedCounts) {
    const count = Number(item.count ?? 0);
    counts.all += count;
    if (item.reasonType === "kicked" || item.reasonType === "banned" || item.reasonType === "left" || item.reasonType === "unknown") {
      counts[item.reasonType] = count;
    }
  }

  const total = input.filter === "all" ? counts.all : counts[input.filter];
  const totalPages = Math.max(1, Math.ceil(total / input.pageSize));
  const clampedPage = Math.min(Math.max(0, input.page), totalPages - 1);

  const condition = input.filter === "all"
    ? eq(memberLeaveLogs.guildId, input.guildId)
    : and(eq(memberLeaveLogs.guildId, input.guildId), eq(memberLeaveLogs.reasonType, input.filter));

  const rows = total > 0
    ? await db
      .select()
      .from(memberLeaveLogs)
      .where(condition)
      .orderBy(desc(memberLeaveLogs.leftAt))
      .limit(input.pageSize)
      .offset(clampedPage * input.pageSize)
    : [];

  return {
    foundGuild: true,
    guildId: input.guildId,
    guildName: probe.guildName,
    guildIconUrl: probe.guildIconUrl,
    authorized: true,
    records: rows.map(toViewRecord),
    total,
    counts,
    hasAuditPermission: probe.hasAuditPermission
  };
}
