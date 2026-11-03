import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export type LinkProtectionMode = "all" | "discord";
export type LinkProtectionAction = "delete" | "warn" | "timeout";
export type MentionProtectionAction = "delete" | "warn" | "timeout";
export type SpamProtectionAction = "delete" | "warn" | "timeout";
export type CapsProtectionAction = "delete" | "warn" | "timeout";
export type EmojiProtectionAction = "delete" | "warn" | "timeout";
export type WebhookProtectionAction = "delete" | "warn" | "timeout";
export type WebhookProtectionMode = "strict" | "suspicious";
export type EveryoneProtectionAction = "delete" | "warn" | "timeout";
export const roleExemptionKeys = ["link", "spam", "caps", "emoji", "mention", "everyone"] as const;
export type RoleExemptionKey = typeof roleExemptionKeys[number];
export type ProtectionRoleExemptions = Partial<Record<RoleExemptionKey, string[]>>;

export const protectionSettings = sqliteTable("protection_settings", {
  guildId: text("guild_id").primaryKey(),
  roleExemptions: text("role_exemptions", { mode: "json" }).$type<ProtectionRoleExemptions>().$defaultFn(() => ({})).notNull(),
  managerAlertsEnabled: integer("manager_alerts_enabled", { mode: "boolean" }).default(false).notNull(),
  managerAlertCooldownSeconds: integer("manager_alert_cooldown_seconds").default(120).notNull(),
  managerAlertGeneration: integer("manager_alert_generation").default(0).notNull(),
  linkEnabled: integer("link_enabled", { mode: "boolean" }).default(false).notNull(),
  linkMode: text("link_mode").$type<LinkProtectionMode>().default("all").notNull(),
  linkActions: text("link_actions", { mode: "json" }).$type<LinkProtectionAction[]>().$defaultFn(() => ["delete"]).notNull(),
  linkTimeoutSeconds: integer("link_timeout_seconds").default(60).notNull(),
  spamEnabled: integer("spam_enabled", { mode: "boolean" }).default(false).notNull(),
  spamMessageLimit: integer("spam_message_limit").default(5).notNull(),
  spamWindowSeconds: integer("spam_window_seconds").default(5).notNull(),
  spamDuplicateLimit: integer("spam_duplicate_limit").default(3).notNull(),
  spamActions: text("spam_actions", { mode: "json" }).$type<SpamProtectionAction[]>().$defaultFn(() => ["delete"]).notNull(),
  spamTimeoutSeconds: integer("spam_timeout_seconds").default(60).notNull(),
  capsEnabled: integer("caps_enabled", { mode: "boolean" }).default(false).notNull(),
  capsPercent: integer("caps_percent").default(70).notNull(),
  capsMinLetters: integer("caps_min_letters").default(8).notNull(),
  capsActions: text("caps_actions", { mode: "json" }).$type<CapsProtectionAction[]>().$defaultFn(() => ["delete"]).notNull(),
  capsTimeoutSeconds: integer("caps_timeout_seconds").default(60).notNull(),
  emojiEnabled: integer("emoji_enabled", { mode: "boolean" }).default(false).notNull(),
  emojiMessageLimit: integer("emoji_message_limit").default(10).notNull(),
  emojiWindowLimit: integer("emoji_window_limit").default(20).notNull(),
  emojiWindowSeconds: integer("emoji_window_seconds").default(5).notNull(),
  emojiActions: text("emoji_actions", { mode: "json" }).$type<EmojiProtectionAction[]>().$defaultFn(() => ["delete"]).notNull(),
  emojiTimeoutSeconds: integer("emoji_timeout_seconds").default(60).notNull(),
  webhookEnabled: integer("webhook_enabled", { mode: "boolean" }).default(false).notNull(),
  webhookMode: text("webhook_mode").$type<WebhookProtectionMode>().default("strict").notNull(),
  webhookActions: text("webhook_actions", { mode: "json" }).$type<WebhookProtectionAction[]>().$defaultFn(() => ["delete", "warn"]).notNull(),
  webhookTimeoutSeconds: integer("webhook_timeout_seconds").default(60).notNull(),
  webhookRecentSeconds: integer("webhook_recent_seconds").default(20).notNull(),
  everyoneEnabled: integer("everyone_enabled", { mode: "boolean" }).default(false).notNull(),
  everyoneActions: text("everyone_actions", { mode: "json" }).$type<EveryoneProtectionAction[]>().$defaultFn(() => ["delete", "warn"]).notNull(),
  everyoneTimeoutSeconds: integer("everyone_timeout_seconds").default(60).notNull(),
  everyoneAffectWebhooks: integer("everyone_affect_webhooks", { mode: "boolean" }).default(true).notNull(),
  mentionEnabled: integer("mention_enabled", { mode: "boolean" }).default(false).notNull(),
  mentionLimit: integer("mention_limit").default(5).notNull(),
  mentionActions: text("mention_actions", { mode: "json" }).$type<MentionProtectionAction[]>().$defaultFn(() => ["delete"]).notNull(),
  mentionTimeoutSeconds: integer("mention_timeout_seconds").default(60).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).$defaultFn(() => new Date()).notNull()
});
