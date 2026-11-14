import { integer, primaryKey, sqliteTable, text, index } from "drizzle-orm/sqlite-core";

export const moderationDmSettings = sqliteTable("moderation_dm_settings", {
  guildId: text("guild_id").primaryKey(), enabled: integer("enabled").notNull().default(1), template: text("template").notNull(), revision: integer("revision").notNull().default(0),
});
export const moderationDmDeliveries = sqliteTable("moderation_dm_deliveries", {
  id: text("id").notNull(), guildId: text("guild_id").notNull(), targetId: text("target_id").notNull(), actorId: text("actor_id").notNull(),
  action: text("action").notNull(), phase: text("phase").notNull(), status: text("status").notNull(), caseId: text("case_id"),
  errorCode: integer("error_code"), message: text("message").notNull(), createdAt: integer("created_at").notNull(),
}, t => [primaryKey({ columns: [t.guildId, t.id] }), index("moderation_dm_delivery_time").on(t.createdAt), index("moderation_dm_delivery_guild").on(t.guildId, t.createdAt)]);
