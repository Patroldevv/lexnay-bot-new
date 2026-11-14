import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
export const timedRoles = sqliteTable("timed_roles", {
  guildId: text("guild_id").notNull(), userId: text("user_id").notNull(), roleId: text("role_id").notNull(),
  actorId: text("actor_id").notNull(), reason: text("reason").notNull(), expiresAt: integer("expires_at").notNull(),
  version: text("version").notNull(), state: text("state").notNull(), issue: text("issue").notNull().default(""), createdAt: integer("created_at").notNull(),
}, t => [primaryKey({ columns: [t.guildId, t.userId, t.roleId] }), index("timed_roles_due").on(t.guildId, t.expiresAt)]);
