import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const tempvoiceSettings = sqliteTable("tempvoice_settings", {
  guildId: text("guild_id").primaryKey(),
  settingsJson: text("settings_json").notNull(),
  revision: integer("revision").notNull().default(0),
});

export const tempvoiceRooms = sqliteTable(
  "tempvoice_rooms",
  {
    channelId: text("channel_id").primaryKey(),
    guildId: text("guild_id").notNull(),
    ownerId: text("owner_id").notNull(),
    hubId: text("hub_id"),
    panelMessageId: text("panel_message_id"),
    createdAt: integer("created_at").notNull(),
    ownerLeftAt: integer("owner_left_at"),
  },
  (t) => [index("tempvoice_rooms_guild").on(t.guildId, t.ownerId)],
);

export const tempvoicePrefs = sqliteTable(
  "tempvoice_prefs",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    prefsJson: text("prefs_json").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.userId] })],
);
