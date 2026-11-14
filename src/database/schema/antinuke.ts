import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export type AntinukeAction = "roles_remove" | "quarantine" | "ban" | "kick";

export const antinukeSettings = sqliteTable("antinuke_settings", {
  guildId: text("guild_id").primaryKey(),
  enabled: integer("enabled", { mode: "boolean" }).default(false).notNull(),
  action: text("action").$type<AntinukeAction>().default("roles_remove").notNull(),
  whitelistUserIds: text("whitelist_user_ids", { mode: "json" }).$type<string[]>().$defaultFn(() => []).notNull(),
  whitelistRoleIds: text("whitelist_role_ids", { mode: "json" }).$type<string[]>().$defaultFn(() => []).notNull(),
  channelDeleteLimit: integer("channel_delete_limit").default(3).notNull(),
  channelCreateLimit: integer("channel_create_limit").default(3).notNull(),
  roleDeleteLimit: integer("role_delete_limit").default(3).notNull(),
  roleCreateLimit: integer("role_create_limit").default(3).notNull(),
  roleUpdateProtect: integer("role_update_protect", { mode: "boolean" }).default(true).notNull(),
  banLimit: integer("ban_limit").default(3).notNull(),
  kickLimit: integer("kick_limit").default(3).notNull(),
  botAddProtect: integer("bot_add_protect", { mode: "boolean" }).default(true).notNull(),
  webhookLimit: integer("webhook_limit").default(3).notNull(),
  guildUpdateProtect: integer("guild_update_protect", { mode: "boolean" }).default(true).notNull(),
  windowSeconds: integer("window_seconds").default(10).notNull(),
  revertChanges: integer("revert_changes", { mode: "boolean" }).default(true).notNull(),
  dmAlerts: integer("dm_alerts", { mode: "boolean" }).default(true).notNull(),
  logChannelId: text("log_channel_id"),
  incidentCount: integer("incident_count").default(0).notNull(),
  lastIncidentAt: integer("last_incident_at", { mode: "timestamp" }),
  lastIncidentUserId: text("last_incident_user_id"),
  lastIncidentType: text("last_incident_type"),
  updatedAt: integer("updated_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
});

export type AntinukeSettings = typeof antinukeSettings.$inferSelect;
export type InsertAntinukeSettings = typeof antinukeSettings.$inferInsert;
