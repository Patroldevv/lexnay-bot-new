import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const tagRewardSettings = sqliteTable("tag_reward_settings", {
  guildId: text("guild_id").primaryKey(),
  settingsJson: text("settings_json").notNull(),
  revision: integer("revision").notNull().default(0),
});

export const tagRewardAssignments = sqliteTable("tag_reward_assignments", {
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  roleId: text("role_id").notNull(),
  status: text("status").notNull().default("pending"),
}, (t) => [primaryKey({ columns: [t.guildId, t.userId, t.roleId] })]);

export const tagRewardMembers = sqliteTable("tag_reward_members", {
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  matched: integer("matched", { mode: "boolean" }).notNull().default(false),
}, (t) => [primaryKey({ columns: [t.guildId, t.userId] })]);
