import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export type TicketStatus = "open" | "locked" | "closed";
export type TicketPriority = "low" | "normal" | "high" | "urgent";

export const ticketSettings = sqliteTable("ticket_settings", {
  guildId: text("guild_id").primaryKey(),
  enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
  defaultParentCategoryId: text("default_parent_category_id"),
  logChannelId: text("log_channel_id"),
  defaultStaffRoleIds: text("default_staff_role_ids", { mode: "json" }).$type<string[]>().$defaultFn(() => []).notNull(),
  maxTicketsPerUser: integer("max_tickets_per_user").default(1).notNull(),
  dmTranscript: integer("dm_transcript", { mode: "boolean" }).default(true).notNull(),
  dmFeedbackSurvey: integer("dm_feedback_survey", { mode: "boolean" }).default(true).notNull(),
  namingFormat: text("naming_format").default("talep-{number}").notNull(),
  ticketCounter: integer("ticket_counter").default(0).notNull(),
  panelChannelId: text("panel_channel_id"),
  panelMessageId: text("panel_message_id"),
  updatedAt: integer("updated_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
});

export type TicketSettings = typeof ticketSettings.$inferSelect;
export type InsertTicketSettings = typeof ticketSettings.$inferInsert;

export const ticketCategories = sqliteTable("ticket_categories", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  emojiJson: text("emoji_json"),
  staffRoleIds: text("staff_role_ids", { mode: "json" }).$type<string[]>().$defaultFn(() => []).notNull(),
  parentCategoryId: text("parent_category_id"),
  modalPrompt: text("modal_prompt"),
  namingFormat: text("naming_format"),
  orderIndex: integer("order_index").default(0).notNull()
});

export type TicketCategory = typeof ticketCategories.$inferSelect;
export type InsertTicketCategory = typeof ticketCategories.$inferInsert;

export const tickets = sqliteTable("tickets", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  channelId: text("channel_id").notNull(),
  userId: text("user_id").notNull(),
  categoryId: text("category_id").notNull(),
  ticketNumber: integer("ticket_number").notNull(),
  status: text("status").$type<TicketStatus>().default("open").notNull(),
  priority: text("priority").$type<TicketPriority>().default("normal").notNull(),
  claimedByUserId: text("claimed_by_user_id"),
  closedByUserId: text("closed_by_user_id"),
  closedReason: text("closed_reason"),
  modalAnswersJson: text("modal_answers_json"),
  transcriptFileName: text("transcript_file_name"),
  claimedAt: integer("claimed_at", { mode: "timestamp" }),
  firstResponseAt: integer("first_response_at", { mode: "timestamp" }),
  createdAt: integer("created_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull(),
  closedAt: integer("closed_at", { mode: "timestamp" })
});

export type Ticket = typeof tickets.$inferSelect;
export type InsertTicket = typeof tickets.$inferInsert;

export const ticketFeedbacks = sqliteTable("ticket_feedbacks", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  ticketId: text("ticket_id").notNull(),
  userId: text("user_id").notNull(),
  staffId: text("staff_id"),
  rating: integer("rating").notNull(),
  comment: text("comment"),
  createdAt: integer("created_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
});

export type TicketFeedback = typeof ticketFeedbacks.$inferSelect;
export type InsertTicketFeedback = typeof ticketFeedbacks.$inferInsert;

export const ticketBlacklists = sqliteTable("ticket_blacklists", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  reason: text("reason"),
  addedByUserId: text("added_by_user_id").notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
});

export type TicketBlacklist = typeof ticketBlacklists.$inferSelect;
export type InsertTicketBlacklist = typeof ticketBlacklists.$inferInsert;
