import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const autoRoleSettings = sqliteTable("autorole_settings", {
  guildId: text("guild_id").primaryKey(),
  settingsJson: text("settings_json").notNull(),
  revision: integer("revision").notNull().default(0),
});
