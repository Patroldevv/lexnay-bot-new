import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export type GuildHealthKind = "member" | "protection" | "quarantine";

export const guildHealthEvents = sqliteTable("guild_health_events", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  kind: text("kind").$type<GuildHealthKind>().notNull(),
  key: text("key").notNull(),
  userId: text("user_id"),
  channelId: text("channel_id"),
  count: integer("count").default(1).notNull(),
  metadata: text("metadata_json", { mode: "json" }).$type<Record<string, unknown>>().$defaultFn(() => ({})).notNull(),
  createdAt: integer("created_at").notNull()
}, (table) => [
  index("guild_health_events_guild_time").on(table.guildId, table.createdAt),
  index("guild_health_events_kind_time").on(table.guildId, table.kind, table.createdAt)
]);
