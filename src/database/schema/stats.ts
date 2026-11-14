import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const statsMessages = sqliteTable(
  "stats_messages",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    channelId: text("channel_id").notNull(),
    day: text("day").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.userId, t.channelId, t.day] }),
    index("stats_messages_day").on(t.guildId, t.day),
  ],
);

export const statsVoice = sqliteTable(
  "stats_voice",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    channelId: text("channel_id").notNull(),
    day: text("day").notNull(),
    seconds: integer("seconds").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.userId, t.channelId, t.day] }),
    index("stats_voice_day").on(t.guildId, t.day),
  ],
);

export const statsVoiceSessions = sqliteTable(
  "stats_voice_sessions",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    channelId: text("channel_id").notNull(),
    accountedAt: integer("accounted_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.userId] })],
);
