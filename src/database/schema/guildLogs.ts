import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const guildLogSettings = sqliteTable("guild_log_settings", {
  guildId: text("guild_id").primaryKey(),
  enabled: integer("enabled", { mode: "boolean" }).default(false).notNull(),
  channelId: text("channel_id"),
  disabledEvents: text("disabled_events", { mode: "json" }).$type<string[]>().default([]).notNull(),
  channels: text("channels", { mode: "json" }).$type<Record<string, string>>().default({}).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
});

export const guildLogSetup = sqliteTable("guild_log_setup", {
  guildId: text("guild_id").primaryKey(),
  token: text("token").notNull(),
  categoryId: text("category_id"),
  channels: text("channels", { mode: "json" }).$type<Record<string, string>>().default({}).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
});

export const guildLogMessages = sqliteTable("guild_log_messages", {
  messageId: text("message_id").primaryKey(),
  guildId: text("guild_id").notNull(),
  channelId: text("channel_id").notNull(),
  authorId: text("author_id"),
  authorName: text("author_name"),
  authorAvatar: text("author_avatar"),
  content: text("content"),
  attachments: text("attachments").default("").notNull(),
  version: integer("version").notNull(),
  recordedAt: integer("recorded_at").notNull()
}, (table) => [index("guild_log_messages_guild_time").on(table.guildId, table.recordedAt), index("guild_log_messages_time").on(table.recordedAt)]);
