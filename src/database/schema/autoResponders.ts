import { integer, sqliteTable, text, index } from "drizzle-orm/sqlite-core";

export type AutoResponderMatchType = "exact" | "contains" | "startsWith" | "endsWith";
export type AutoResponderReplyMode = "reply" | "send" | "dm";

export const autoResponderSettings = sqliteTable("auto_responder_settings", {
  guildId: text("guild_id").primaryKey(),
  enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
  cooldownSeconds: integer("cooldown_seconds").default(3).notNull(),
  defaultReplyMode: text("default_reply_mode").$type<AutoResponderReplyMode>().default("reply").notNull(),
  defaultDeleteTrigger: integer("default_delete_trigger", { mode: "boolean" }).default(false).notNull(),
  ignoredChannelIds: text("ignored_channel_ids", { mode: "json" }).$type<string[]>().$defaultFn(() => []).notNull(),
  ignoredRoleIds: text("ignored_role_ids", { mode: "json" }).$type<string[]>().$defaultFn(() => []).notNull(),
  managerRoleIds: text("manager_role_ids", { mode: "json" }).$type<string[]>().$defaultFn(() => []).notNull(),
  logChannelId: text("log_channel_id"),
  updatedAt: integer("updated_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
});

export type AutoResponderSettings = typeof autoResponderSettings.$inferSelect;
export type InsertAutoResponderSettings = typeof autoResponderSettings.$inferInsert;

export const autoResponders = sqliteTable(
  "auto_responders",
  {
    id: text("id").primaryKey(),
    guildId: text("guild_id").notNull(),
    trigger: text("trigger").notNull(),
    response: text("response").notNull(),
    matchType: text("match_type").$type<AutoResponderMatchType>().default("exact").notNull(),
    caseSensitive: integer("case_sensitive", { mode: "boolean" }).default(false).notNull(),
    enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
    replyMode: text("reply_mode").$type<AutoResponderReplyMode | "default">().default("default").notNull(),
    deleteTrigger: integer("delete_trigger", { mode: "boolean" }).default(false).notNull(),
    embed: integer("embed", { mode: "boolean" }).default(false).notNull(),
    triggerCount: integer("trigger_count").default(0).notNull(),
    createdByUserId: text("created_by_user_id").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
  },
  (table) => [
    index("auto_responders_guild_idx").on(table.guildId)
  ]
);

export type AutoResponder = typeof autoResponders.$inferSelect;
export type InsertAutoResponder = typeof autoResponders.$inferInsert;
