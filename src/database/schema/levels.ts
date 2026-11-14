import {
  integer,
  primaryKey,
  sqliteTable,
  text,
  index,
} from "drizzle-orm/sqlite-core";
export const levelSettings = sqliteTable("level_settings", {
  guildId: text("guild_id").primaryKey(),
  settingsJson: text("settings_json").notNull(),
  revision: integer("revision").notNull().default(0),
});
export const levelProfiles = sqliteTable(
  "level_profiles",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    present: integer("present", { mode: "boolean" }).notNull().default(true),
    rewardPending: integer("reward_pending", { mode: "boolean" })
      .notNull()
      .default(true),
    textXp: integer("text_xp").notNull().default(0),
    voiceXp: integer("voice_xp").notNull().default(0),
    totalXp: integer("total_xp").notNull().default(0),
    lastTextXpAt: integer("last_text_xp_at").notNull().default(0),
    voiceDay: text("voice_day").notNull().default(""),
    voiceSeconds: integer("voice_seconds").notNull().default(0),
    updatedAt: integer("updated_at").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.userId] }),
    index("level_profiles_ranking").on(t.guildId, t.totalXp),
  ],
);
export const levelRewards = sqliteTable(
  "level_rewards",
  {
    guildId: text("guild_id").notNull(),
    level: integer("level").notNull(),
    roleId: text("role_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.level] })],
);
export const levelVoiceSessions = sqliteTable(
  "level_voice_sessions",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    channelId: text("channel_id").notNull(),
    accountedAt: integer("accounted_at").notNull(),
    eligible: integer("eligible", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.userId] })],
);
export const levelAuditLogs = sqliteTable("level_audit_logs", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  actorId: text("actor_id").notNull(),
  action: text("action").notNull(),
  details: text("details").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const levelRewardAssignments = sqliteTable(
  "level_reward_assignments",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    roleId: text("role_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.userId, t.roleId] })],
);
