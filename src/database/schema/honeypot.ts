import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export type HoneypotAction = "ban" | "kick" | "jail" | "timeout";

export const honeypotSettings = sqliteTable("honeypot_settings", {
  guildId: text("guild_id").primaryKey(),
  enabled: integer("enabled", { mode: "boolean" }).default(false).notNull(),
  channelId: text("channel_id"),
  warningMessageId: text("warning_message_id"),
  action: text("action").$type<HoneypotAction>().default("ban").notNull(),
  timeoutDurationMs: integer("timeout_duration_ms").default(7 * 24 * 60 * 60 * 1000).notNull(),
  deleteMessage: integer("delete_message", { mode: "boolean" }).default(true).notNull(),
  dmNotification: integer("dm_notification", { mode: "boolean" }).default(true).notNull(),
  logChannelId: text("log_channel_id"),
  exemptRoleIds: text("exempt_role_ids", { mode: "json" }).$type<string[]>().$defaultFn(() => []).notNull(),
  triggerCount: integer("trigger_count").default(0).notNull(),
  banCount: integer("ban_count").default(0).notNull(),
  kickCount: integer("kick_count").default(0).notNull(),
  jailCount: integer("jail_count").default(0).notNull(),
  timeoutCount: integer("timeout_count").default(0).notNull(),
  lastTriggeredAt: integer("last_triggered_at", { mode: "timestamp" }),
  lastTriggeredUserId: text("last_triggered_user_id"),
  updatedAt: integer("updated_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
});

export type HoneypotSettings = typeof honeypotSettings.$inferSelect;
export type InsertHoneypotSettings = typeof honeypotSettings.$inferInsert;
