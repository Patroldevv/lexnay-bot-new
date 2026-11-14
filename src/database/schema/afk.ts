import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const afkUsers = sqliteTable("afk_users", {
  userId: text("user_id").primaryKey(),
  reason: text("reason").notNull().default("Belirtilmedi"),
  originalNickname: text("original_nickname"),
  originalGuildId: text("original_guild_id"),
  createdAt: integer("created_at").notNull()
});

export type AfkUserRecord = typeof afkUsers.$inferSelect;
export type InsertAfkUser = typeof afkUsers.$inferInsert;
