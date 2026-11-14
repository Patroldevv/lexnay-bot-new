import { randomUUID } from "node:crypto";
import { sqlite } from "../database/index.js";

export type ModerationCaseLogSpec = {
  id?: string;
  caseId?: string;
  guildId?: string;
  action: string;
  actorId: string;
  data: Record<string, unknown>;
  createdAt?: Date;
};

export type CreateModerationCaseInput = {
  id?: string;
  guildId: string;
  type: string;
  targetId: string;
  moderatorId: string;
  reason?: string;
  durationMs?: number | null;
  status?: string;
  createdAt?: Date;
  expiresAt?: Date | null;
  revokedAt?: Date | null;
  revokedBy?: string | null;
  metadata?: Record<string, unknown>;
  onConflictIgnore?: boolean;
  buildLogs?: (context: {
    caseId: string;
    caseNumber: number;
    globalCaseNumber: number;
    createdAt: Date;
  }) => ModerationCaseLogSpec[];
};

export type CreatedModerationCase = {
  caseId: string;
  caseNumber: number;
  globalCaseNumber: number;
  status: string;
  createdAt: Date;
  inserted: boolean;
};

function toUnixSeconds(value: Date | null | undefined): number | null {
  return value ? Math.floor(value.getTime() / 1000) : null;
}

/**
 * Allocates guild and global case numbers and writes the case + audit logs
 * inside one immediate SQLite transaction so concurrent calls and shards
 * cannot allocate duplicate case numbers.
 */
export function createModerationCaseAtomic(input: CreateModerationCaseInput): CreatedModerationCase {
  const caseId = input.id ?? randomUUID();
  const createdAt = input.createdAt ?? new Date();
  const status = input.status ?? "active";
  const reason = input.reason ?? "Sebep belirtilmedi";
  const createdAtSec = Math.floor(createdAt.getTime() / 1000);
  const expiresAtSec = toUnixSeconds(input.expiresAt);
  const revokedAtSec = toUnixSeconds(input.revokedAt);
  const metadataJson = JSON.stringify(input.metadata ?? {});

  sqlite.exec("BEGIN IMMEDIATE;");
  try {
    if (input.onConflictIgnore) {
      const existing = sqlite
        .prepare("SELECT case_number, global_case_number, status, created_at FROM moderation_cases WHERE id = ?")
        .get(caseId) as {
          case_number: number;
          global_case_number: number;
          status: string;
          created_at: number;
        } | undefined;

      if (existing) {
        sqlite.exec("COMMIT;");
        return {
          caseId,
          caseNumber: Number(existing.case_number),
          globalCaseNumber: Number(existing.global_case_number),
          status: existing.status,
          createdAt: new Date(Number(existing.created_at) * 1000),
          inserted: false
        };
      }
    }

    const lastGuild = sqlite
      .prepare("SELECT coalesce(max(case_number), 0) AS value FROM moderation_cases WHERE guild_id = ?")
      .get(input.guildId) as { value: number } | undefined;
    const lastGlobal = sqlite
      .prepare("SELECT coalesce(max(global_case_number), 0) AS value FROM moderation_cases")
      .get() as { value: number } | undefined;

    const caseNumber = Number(lastGuild?.value ?? 0) + 1;
    const globalCaseNumber = Number(lastGlobal?.value ?? 0) + 1;

    sqlite
      .prepare(
        `INSERT INTO moderation_cases (
          id, guild_id, case_number, global_case_number, type, target_id,
          moderator_id, reason, duration_ms, status, created_at, expires_at,
          revoked_at, revoked_by, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        caseId,
        input.guildId,
        caseNumber,
        globalCaseNumber,
        input.type,
        input.targetId,
        input.moderatorId,
        reason,
        input.durationMs ?? null,
        status,
        createdAtSec,
        expiresAtSec,
        revokedAtSec,
        input.revokedBy ?? null,
        metadataJson
      );

    const logs = input.buildLogs?.({ caseId, caseNumber, globalCaseNumber, createdAt }) ?? [];
    if (logs.length > 0) {
      const insertLog = sqlite.prepare(
        `INSERT INTO moderation_case_logs (
          id, case_id, guild_id, action, actor_id, data_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      );

      for (const entry of logs) {
        insertLog.run(
          entry.id ?? randomUUID(),
          entry.caseId ?? caseId,
          entry.guildId ?? input.guildId,
          entry.action,
          entry.actorId,
          JSON.stringify(entry.data),
          Math.floor((entry.createdAt ?? createdAt).getTime() / 1000)
        );
      }
    }

    sqlite.exec("COMMIT;");
    return {
      caseId,
      caseNumber,
      globalCaseNumber,
      status,
      createdAt,
      inserted: true
    };
  } catch (error) {
    sqlite.exec("ROLLBACK;");
    throw error;
  }
}
