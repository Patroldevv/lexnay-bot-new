import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const protectionAdvanced = sqliteTable("protection_advanced", {
  guildId: text("guild_id").primaryKey(),
  settingsJson: text("settings_json").notNull(),
  revision: integer("revision").notNull().default(0),
});

export const protectionStrikes = sqliteTable(
  "protection_strikes",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    rule: text("rule").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("protection_strikes_user").on(t.guildId, t.userId, t.createdAt)],
);
