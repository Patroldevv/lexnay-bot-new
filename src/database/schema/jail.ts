import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export type JailRoleSnapshot = { id: string; permissions: string };
export type JailOverwriteSnapshot = { allow: string; deny: string; mask: string; granted: boolean; existed: boolean };
export type JailResource = { id: string; kind: "role" | "channel" | "category" };
export const defaultJailReason = "Sunucu kurallarına aykırı davranış";
export const defaultJailNotice = "Jail süresince yalnızca bu alana erişebilirsin. Yetkililerle bu kanaldan iletişim kurabilirsin.";

export const jailSettings = sqliteTable("jail_settings", {
  guildId: text("guild_id").primaryKey(),
  enabled: integer("enabled", { mode: "boolean" }).default(false).notNull(),
  ready: integer("ready", { mode: "boolean" }).default(false).notNull(),
  quarantineEnabled: integer("quarantine_enabled", { mode: "boolean" }).default(false).notNull(),
  quarantineDays: integer("quarantine_days").default(30).notNull(),
  quarantineSince: integer("quarantine_since", { mode: "timestamp_ms" }),
  managerRoleIds: text("manager_role_ids", { mode: "json" }).$type<string[]>().$defaultFn(() => []).notNull(),
  baseRoleId: text("base_role_id"),
  roleId: text("role_id"),
  categoryId: text("category_id"),
  channelId: text("channel_id"),
  logChannelId: text("log_channel_id"),
  managedResources: text("managed_resources", { mode: "json" }).$type<JailResource[]>().$defaultFn(() => []).notNull(),
  resetPending: integer("reset_pending", { mode: "boolean" }).default(false).notNull(),
  reason: text("reason").default(defaultJailReason).notNull(),
  notice: text("notice").default(defaultJailNotice).notNull(),
  imageUrl: text("image_url"),
  issue: text("issue").default("").notNull(),
  revision: integer("revision").default(0).notNull()
});

// The journal is written before Discord mutations and retained until restoration succeeds.
export const jailEntries = sqliteTable("jail_entries", {
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  caseId: text("case_id").notNull(),
  roleId: text("role_id").notNull(),
  status: text("status").$type<"applying" | "active" | "releasing">().notNull(),
  roles: text("roles_json", { mode: "json" }).$type<JailRoleSnapshot[]>().notNull(),
  overwrites: text("overwrites_json", { mode: "json" }).$type<Record<string, JailOverwriteSnapshot>>().$defaultFn(() => ({})).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  releaseActorId: text("release_actor_id"),
  releaseReason: text("release_reason"),
  issue: text("issue").default("").notNull()
}, (table) => [primaryKey({ columns: [table.guildId, table.userId] })]);

// Keep join work durable and remember staff approvals across rejoins/restarts.
export const jailQuarantines = sqliteTable("jail_quarantines", {
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  joinedAt: integer("joined_at", { mode: "timestamp_ms" }).notNull(),
  accountCreatedAt: integer("account_created_at", { mode: "timestamp_ms" }).notNull(),
  status: text("status").$type<"pending" | "applied" | "approved">().notNull(),
  issue: text("issue").default("").notNull()
}, (table) => [primaryKey({ columns: [table.guildId, table.userId] })]);
