import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const botSettings = sqliteTable("bot_settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).$type<Record<string, unknown>>().$defaultFn(() => ({})).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
});
