import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const guilds = sqliteTable("guilds", {
  guildId: text("guild_id").primaryKey(),
  name: text("name"),
  memberCount: integer("member_count").default(0).notNull(),
  publicEnabled: integer("public_enabled", { mode: "boolean" }).default(true).notNull(),
  settings: text("settings", { mode: "json" }).$type<Record<string, unknown>>().$defaultFn(() => ({})).notNull(),
  joinedAt: integer("joined_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
});
