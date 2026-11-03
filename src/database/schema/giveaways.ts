import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const giveawaySettings = sqliteTable("giveaway_settings", {
  guildId: text("guild_id").primaryKey(),
  managerRoleIds: text("manager_role_ids", { mode: "json" }).$type<string[]>().$defaultFn(() => []).notNull(),
  settings: text("settings", { mode: "json" }).$type<Record<string, unknown>>().$defaultFn(() => ({})).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
});

export const giveaways = sqliteTable("giveaways", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  channelId: text("channel_id").notNull(),
  messageId: text("message_id"),
  createdBy: text("created_by").notNull(),
  prize: text("prize").notNull(),
  description: text("description").default("").notNull(),
  winnerCount: integer("winner_count").default(1).notNull(),
  status: text("status").default("active").notNull(),
  requirements: text("requirements_json", { mode: "json" }).$type<Record<string, unknown>>().$defaultFn(() => ({})).notNull(),
  boostRules: text("boost_rules_json", { mode: "json" }).$type<Record<string, unknown>>().$defaultFn(() => ({})).notNull(),
  metadata: text("metadata_json", { mode: "json" }).$type<Record<string, unknown>>().$defaultFn(() => ({})).notNull(),
  startsAt: integer("starts_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull(),
  endsAt: integer("ends_at", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
});

export const giveawayEntries = sqliteTable(
  "giveaway_entries",
  {
    giveawayId: text("giveaway_id").notNull(),
    userId: text("user_id").notNull(),
    weight: integer("weight").default(1).notNull(),
    joinedAt: integer("joined_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull(),
    leftAt: integer("left_at", { mode: "timestamp" })
  },
  (table) => ({
    pk: primaryKey({ columns: [table.giveawayId, table.userId] })
  })
);

export const giveawayConditionStats = sqliteTable(
  "giveaway_condition_stats",
  {
    giveawayId: text("giveaway_id").notNull(),
    userId: text("user_id").notNull(),
    messages: integer("messages").default(0).notNull(),
    invites: integer("invites").default(0).notNull(),
    voiceSeconds: integer("voice_seconds").default(0).notNull(),
    level: integer("level").default(0).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
  },
  (table) => ({
    pk: primaryKey({ columns: [table.giveawayId, table.userId] })
  })
);

export const giveawayWinners = sqliteTable(
  "giveaway_winners",
  {
    giveawayId: text("giveaway_id").notNull(),
    userId: text("user_id").notNull(),
    rerollIndex: integer("reroll_index").default(0).notNull(),
    drawnAt: integer("drawn_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
  },
  (table) => ({
    pk: primaryKey({ columns: [table.giveawayId, table.userId, table.rerollIndex] })
  })
);

export const giveawayLogs = sqliteTable("giveaway_logs", {
  id: text("id").primaryKey(),
  giveawayId: text("giveaway_id"),
  guildId: text("guild_id").notNull(),
  actorId: text("actor_id").notNull(),
  action: text("action").notNull(),
  data: text("data", { mode: "json" }).$type<Record<string, unknown>>().$defaultFn(() => ({})).notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
});
