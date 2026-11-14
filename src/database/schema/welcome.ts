import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
export const welcomeSettings = sqliteTable("welcome_settings", {
 guildId:text("guild_id").primaryKey(),config:text("config_json").notNull(),revision:integer("revision").notNull().default(0),
});
export const welcomeMembers = sqliteTable("welcome_members", {
 guildId:text("guild_id").notNull(),userId:text("user_id").notNull(),session:text("session").notNull(),present:integer("present").notNull(),updatedAt:integer("updated_at").notNull(),
},t=>[primaryKey({columns:[t.guildId,t.userId]}),index("welcome_members_time").on(t.updatedAt)]);
export const welcomeDeliveries = sqliteTable("welcome_deliveries", {
 guildId:text("guild_id").notNull(),id:text("id").notNull(),userId:text("user_id").notNull(),kind:text("kind").notNull(),target:text("target").notNull(),status:text("status").notNull(),message:text("message").notNull(),errorCode:integer("error_code"),createdAt:integer("created_at").notNull(),
},t=>[primaryKey({columns:[t.guildId,t.id]}),index("welcome_delivery_time").on(t.createdAt),index("welcome_delivery_guild").on(t.guildId,t.createdAt)]);
