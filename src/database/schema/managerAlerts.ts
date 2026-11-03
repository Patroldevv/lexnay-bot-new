import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Milliseconds are used for delivery cursors and interaction expiry.
export const managerAlertIncidents = sqliteTable("manager_alert_incidents", {
  id: text("id").primaryKey(),
  bucket: text("bucket").notNull().unique(),
  generation: integer("generation").notNull(),
  guildId: text("guild_id").notNull(),
  channelId: text("channel_id").notNull(),
  targetId: text("target_id"),
  targetName: text("target_name").notNull(),
  webhookId: text("webhook_id"),
  reason: text("reason").notNull(),
  content: text("content").notNull(),
  outcome: text("outcome").notNull(),
  count: integer("count").default(1).notNull(),
  notifiedCount: integer("notified_count").default(0).notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull()
});

export const managerAlertDeliveries = sqliteTable("manager_alert_deliveries", {
  id: text("id").primaryKey(),
  generation: integer("generation").notNull(),
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  channelId: text("channel_id"),
  messageId: text("message_id"),
  incidentIds: text("incident_ids", { mode: "json" }).$type<string[]>().notNull(),
  revision: integer("revision").default(0).notNull(),
  view: text("view").default("view").notNull(),
  selectedId: text("selected_id"),
  seconds: integer("seconds"),
  expiresAt: integer("expires_at").notNull()
});

export const managerAlertState = sqliteTable("manager_alert_state", {
  guildId: text("guild_id").primaryKey(),
  lastSentAt: integer("last_sent_at").default(0).notNull(),
  sent: integer("sent").default(0).notNull(),
  failed: integer("failed").default(0).notNull(),
  note: text("note").default("").notNull()
});

export const managerAlertActions = sqliteTable("manager_alert_actions", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  incidentId: text("incident_id").notNull(),
  kind: text("kind").$type<"timeout" | "webhook">().notNull(),
  actorId: text("actor_id").notNull(),
  targetId: text("target_id").notNull(),
  status: text("status").$type<"pending" | "succeeded" | "failed" | "uncertain">().notNull(),
  until: integer("until"),
  result: text("result").default("").notNull(),
  createdAt: integer("created_at").notNull()
});
