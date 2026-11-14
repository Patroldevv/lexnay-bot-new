import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export type PunishmentLadderStep = {
  step: number;
  action: "warn" | "timeout" | "mute" | "kick" | "jail" | "tempban" | "ban";
  durationMs?: number;
};

export type PunishmentCategoryConfig = {
  id: string;
  name: string;
  description?: string | undefined;
  emoji?: string | undefined;
  enabled: boolean;
  ladder: PunishmentLadderStep[];
};

export const moderationCases = sqliteTable("moderation_cases", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  caseNumber: integer("case_number").notNull(),
  globalCaseNumber: integer("global_case_number").default(0).notNull(),
  type: text("type").notNull(),
  targetId: text("target_id").notNull(),
  moderatorId: text("moderator_id").notNull(),
  reason: text("reason").default("Sebep belirtilmedi").notNull(),
  durationMs: integer("duration_ms"),
  status: text("status").default("active").notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp" }),
  revokedAt: integer("revoked_at", { mode: "timestamp" }),
  revokedBy: text("revoked_by"),
  metadata: text("metadata_json", { mode: "json" }).$type<Record<string, unknown>>().$defaultFn(() => ({})).notNull()
});

export const moderationSettings = sqliteTable("moderation_settings", {
  guildId: text("guild_id").primaryKey(),
  managerRoleIds: text("manager_role_ids", { mode: "json" }).$type<string[]>().$defaultFn(() => []).notNull(),
  muteMode: text("mute_mode").default("role").notNull(),
  muteRoleId: text("mute_role_id"),
  muteBaseRoleId: text("mute_base_role_id"),
  requireCategory: integer("require_category").default(0).notNull(),
  punishmentCategories: text("punishment_categories_json", { mode: "json" }).$type<PunishmentCategoryConfig[]>().$defaultFn(() => []).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
});

export const moderationCaseLogs = sqliteTable("moderation_case_logs", {
  id: text("id").primaryKey(),
  caseId: text("case_id").notNull(),
  guildId: text("guild_id").notNull(),
  action: text("action").notNull(),
  actorId: text("actor_id").notNull(),
  data: text("data_json", { mode: "json" }).$type<Record<string, unknown>>().$defaultFn(() => ({})).notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
});

export type MemberLeaveReasonType = "left" | "kicked" | "banned" | "unknown";

export const memberLeaveLogs = sqliteTable("member_leave_logs", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  userTag: text("user_tag"),
  userAvatarUrl: text("user_avatar_url"),
  reasonType: text("reason_type").$type<MemberLeaveReasonType>().default("unknown").notNull(),
  reason: text("reason"),
  moderatorId: text("moderator_id"),
  caseId: text("case_id"),
  caseNumber: integer("case_number"),
  auditEntryId: text("audit_entry_id"),
  hasAuditPermission: integer("has_audit_permission").default(1).notNull(),
  joinedAt: integer("joined_at", { mode: "timestamp" }),
  leftAt: integer("left_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull(),
  metadata: text("metadata_json", { mode: "json" }).$type<Record<string, unknown>>().$defaultFn(() => ({})).notNull()
});
