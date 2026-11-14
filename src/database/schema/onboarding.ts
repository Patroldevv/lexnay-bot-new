import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const guildOnboarding = sqliteTable("guild_onboarding", {
  guildId: text("guild_id").primaryKey(),
  version: integer("version").notNull().default(0),
  acceptedBy: text("accepted_by"),
  acceptedAt: integer("accepted_at"),
  welcomedAt: integer("welcomed_at"),
  leftAt: integer("left_at"),
});
