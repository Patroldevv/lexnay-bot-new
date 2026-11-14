import { integer, sqliteTable, text, index } from "drizzle-orm/sqlite-core";

export const rolePanels = sqliteTable("role_panels", {
  id: text("id").primaryKey(), guildId: text("guild_id").notNull(), draftJson: text("draft_json").notNull(),
  publishedJson: text("published_json"), revision: integer("revision").notNull().default(0),
  publishedRevision: integer("published_revision").notNull().default(0), active: integer("active").notNull().default(0),
  channelId: text("channel_id"), messageId: text("message_id"), issue: text("issue").notNull().default(""),
}, t => [index("role_panels_guild").on(t.guildId)]);

export const rolePanelOperations = sqliteTable("role_panel_operations", {
  id: text("id").primaryKey(), guildId: text("guild_id").notNull(), panelId: text("panel_id").notNull(),
  userId: text("user_id").notNull(), status: text("status").notNull(), details: text("details").notNull(), createdAt: integer("created_at").notNull(),
}, t => [index("role_panel_ops_guild").on(t.guildId, t.createdAt)]);
