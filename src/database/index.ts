import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { config } from "../config.js";
import * as schema from "./schema/index.js";
import { logger } from "../utils/logger.js";

mkdirSync(dirname(config.databasePath), { recursive: true });

export const sqlite = new DatabaseSync(config.databasePath);
sqlite.exec("PRAGMA journal_mode = WAL;");
sqlite.exec("PRAGMA foreign_keys = ON;");
sqlite.exec("PRAGMA busy_timeout = 5000;");

export const db = drizzle(async (sql, params, method) => {
  const statement = sqlite.prepare(sql);
  const normalizedParams = normalizeSqliteParams(params);

  if (method === "run") {
    statement.run(...normalizedParams);
    return { rows: [] };
  }

  statement.setReturnArrays(true);

  if (method === "get") {
    const row = statement.get(...normalizedParams);
    return { rows: (row ?? undefined) as never };
  }

  return { rows: statement.all(...normalizedParams) };
}, { schema });

applyLocalMigrations();

export async function checkDatabaseConnection(): Promise<boolean> {
  try {
    sqlite.exec("SELECT 1");
    return true;
  } catch {
    return false;
  }
}

export async function closeDatabase(): Promise<void> {
  sqlite.close();
}

export function persistDatabase(): void {
  sqlite.exec("PRAGMA wal_checkpoint(PASSIVE);");
}

function applyLocalMigrations(): void {
  const statements = [
    "CREATE TABLE IF NOT EXISTS afk_users(user_id text PRIMARY KEY, reason text NOT NULL, original_nickname text, original_guild_id text, created_at integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS welcome_settings(guild_id text PRIMARY KEY,config_json text NOT NULL,revision integer NOT NULL DEFAULT 0);",
    "CREATE TABLE IF NOT EXISTS welcome_members(guild_id text NOT NULL,user_id text NOT NULL,session text NOT NULL,present integer NOT NULL,updated_at integer NOT NULL,PRIMARY KEY(guild_id,user_id));",
    "CREATE INDEX IF NOT EXISTS welcome_members_time ON welcome_members(updated_at);",
    "CREATE TABLE IF NOT EXISTS welcome_deliveries(guild_id text NOT NULL,id text NOT NULL,user_id text NOT NULL,kind text NOT NULL,target text NOT NULL,status text NOT NULL,message text NOT NULL,error_code integer,created_at integer NOT NULL,PRIMARY KEY(guild_id,id));",
    "CREATE INDEX IF NOT EXISTS welcome_delivery_time ON welcome_deliveries(created_at);",
    "CREATE INDEX IF NOT EXISTS welcome_delivery_guild ON welcome_deliveries(guild_id,created_at);",
    "CREATE TABLE IF NOT EXISTS timed_roles(guild_id text NOT NULL,user_id text NOT NULL,role_id text NOT NULL,actor_id text NOT NULL,reason text NOT NULL,expires_at integer NOT NULL,state text NOT NULL,issue text NOT NULL DEFAULT '',created_at integer NOT NULL,version text NOT NULL,PRIMARY KEY(guild_id,user_id,role_id));",
    "CREATE INDEX IF NOT EXISTS timed_roles_due ON timed_roles(guild_id,expires_at);",
    "CREATE TABLE IF NOT EXISTS moderation_dm_settings(guild_id text PRIMARY KEY,enabled integer NOT NULL DEFAULT 1,template text NOT NULL,revision integer NOT NULL DEFAULT 0);",
    "CREATE TABLE IF NOT EXISTS moderation_dm_deliveries(id text NOT NULL,guild_id text NOT NULL,target_id text NOT NULL,actor_id text NOT NULL,action text NOT NULL,phase text NOT NULL,status text NOT NULL,case_id text,error_code integer,message text NOT NULL,created_at integer NOT NULL,PRIMARY KEY(guild_id,id));",
    "CREATE INDEX IF NOT EXISTS moderation_dm_delivery_time ON moderation_dm_deliveries(created_at);",
    "CREATE INDEX IF NOT EXISTS moderation_dm_delivery_guild ON moderation_dm_deliveries(guild_id,created_at);",
    "CREATE TABLE IF NOT EXISTS role_panels(id text PRIMARY KEY,guild_id text NOT NULL,draft_json text NOT NULL,published_json text,revision integer NOT NULL DEFAULT 0,published_revision integer NOT NULL DEFAULT 0,active integer NOT NULL DEFAULT 0,channel_id text,message_id text,issue text NOT NULL DEFAULT '');",
    "CREATE INDEX IF NOT EXISTS role_panels_guild ON role_panels(guild_id);",
    "CREATE TABLE IF NOT EXISTS role_panel_operations(id text PRIMARY KEY,guild_id text NOT NULL,panel_id text NOT NULL,user_id text NOT NULL,status text NOT NULL,details text NOT NULL,created_at integer NOT NULL);",
    "CREATE INDEX IF NOT EXISTS role_panel_ops_guild ON role_panel_operations(guild_id,created_at);",
    "CREATE TABLE IF NOT EXISTS tag_reward_settings(guild_id text PRIMARY KEY,settings_json text NOT NULL,revision integer NOT NULL DEFAULT 0);",
    "CREATE TABLE IF NOT EXISTS tag_reward_assignments(guild_id text NOT NULL,user_id text NOT NULL,role_id text NOT NULL,status text NOT NULL DEFAULT 'pending',PRIMARY KEY(guild_id,user_id,role_id));",
    "CREATE TABLE IF NOT EXISTS tag_reward_members(guild_id text NOT NULL,user_id text NOT NULL,matched integer NOT NULL DEFAULT 0,PRIMARY KEY(guild_id,user_id));",
    "CREATE TABLE IF NOT EXISTS profanity_settings(guild_id text PRIMARY KEY,settings_json text NOT NULL,revision integer NOT NULL DEFAULT 0);",
    "CREATE TABLE IF NOT EXISTS tempvoice_settings(guild_id text PRIMARY KEY,settings_json text NOT NULL,revision integer NOT NULL DEFAULT 0);",
    "CREATE TABLE IF NOT EXISTS tempvoice_rooms(channel_id text PRIMARY KEY,guild_id text NOT NULL,owner_id text NOT NULL,hub_id text,panel_message_id text,created_at integer NOT NULL,owner_left_at integer);",
    "CREATE INDEX IF NOT EXISTS tempvoice_rooms_guild ON tempvoice_rooms(guild_id,owner_id);",
    "CREATE TABLE IF NOT EXISTS tempvoice_prefs(guild_id text NOT NULL,user_id text NOT NULL,prefs_json text NOT NULL,updated_at integer NOT NULL,PRIMARY KEY(guild_id,user_id));",
    "CREATE TABLE IF NOT EXISTS guild_onboarding(guild_id text PRIMARY KEY,version integer NOT NULL DEFAULT 0,accepted_by text,accepted_at integer,welcomed_at integer,left_at integer);",
    "CREATE TABLE IF NOT EXISTS protection_advanced(guild_id text PRIMARY KEY,settings_json text NOT NULL,revision integer NOT NULL DEFAULT 0);",
    "CREATE TABLE IF NOT EXISTS protection_strikes(guild_id text NOT NULL,user_id text NOT NULL,rule text NOT NULL,created_at integer NOT NULL);",
    "CREATE INDEX IF NOT EXISTS protection_strikes_user ON protection_strikes(guild_id,user_id,created_at);",
    "CREATE TABLE IF NOT EXISTS stats_messages(guild_id text NOT NULL,user_id text NOT NULL,channel_id text NOT NULL,day text NOT NULL,count integer NOT NULL DEFAULT 0,PRIMARY KEY(guild_id,user_id,channel_id,day));",
    "CREATE INDEX IF NOT EXISTS stats_messages_day ON stats_messages(guild_id,day);",
    "CREATE TABLE IF NOT EXISTS stats_voice(guild_id text NOT NULL,user_id text NOT NULL,channel_id text NOT NULL,day text NOT NULL,seconds integer NOT NULL DEFAULT 0,PRIMARY KEY(guild_id,user_id,channel_id,day));",
    "CREATE INDEX IF NOT EXISTS stats_voice_day ON stats_voice(guild_id,day);",
    "CREATE TABLE IF NOT EXISTS stats_voice_sessions(guild_id text NOT NULL,user_id text NOT NULL,channel_id text NOT NULL,accounted_at integer NOT NULL,PRIMARY KEY(guild_id,user_id));",
    "CREATE TABLE IF NOT EXISTS level_reward_assignments(guild_id text NOT NULL,user_id text NOT NULL,role_id text NOT NULL,PRIMARY KEY(guild_id,user_id,role_id));",
    "CREATE TABLE IF NOT EXISTS level_settings (guild_id text PRIMARY KEY, settings_json text NOT NULL, revision integer NOT NULL DEFAULT 0);",
    "CREATE TABLE IF NOT EXISTS level_profiles (guild_id text NOT NULL, user_id text NOT NULL, text_xp integer NOT NULL DEFAULT 0, voice_xp integer NOT NULL DEFAULT 0, total_xp integer NOT NULL DEFAULT 0, present integer NOT NULL DEFAULT 1, reward_pending integer NOT NULL DEFAULT 1, last_text_xp_at integer NOT NULL DEFAULT 0, voice_day text NOT NULL DEFAULT '', voice_seconds integer NOT NULL DEFAULT 0, updated_at integer NOT NULL DEFAULT 0, PRIMARY KEY(guild_id,user_id));",
    "CREATE INDEX IF NOT EXISTS level_profiles_ranking ON level_profiles(guild_id,total_xp);",
    "CREATE TABLE IF NOT EXISTS level_rewards(guild_id text NOT NULL, level integer NOT NULL, role_id text NOT NULL, PRIMARY KEY(guild_id,level));",
    "CREATE TABLE IF NOT EXISTS level_voice_sessions(guild_id text NOT NULL,user_id text NOT NULL,channel_id text NOT NULL,accounted_at integer NOT NULL,eligible integer NOT NULL DEFAULT 0,PRIMARY KEY(guild_id,user_id));",
    "CREATE TABLE IF NOT EXISTS level_audit_logs(id text PRIMARY KEY,guild_id text NOT NULL,user_id text NOT NULL,actor_id text NOT NULL,action text NOT NULL,details text NOT NULL,created_at integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS jail_settings (guild_id text PRIMARY KEY NOT NULL, enabled integer DEFAULT 0 NOT NULL, ready integer DEFAULT 0 NOT NULL, manager_role_ids text DEFAULT '[]' NOT NULL, base_role_id text, role_id text, category_id text, channel_id text, log_channel_id text, reason text DEFAULT 'Sunucu kurallarına aykırı davranış' NOT NULL, notice text DEFAULT 'Jail süresince yalnızca bu alana erişebilirsin. Yetkililerle bu kanaldan iletişim kurabilirsin.' NOT NULL, image_url text, issue text DEFAULT '' NOT NULL, revision integer DEFAULT 0 NOT NULL);",
    "CREATE TABLE IF NOT EXISTS jail_entries (guild_id text NOT NULL, user_id text NOT NULL, case_id text NOT NULL, role_id text NOT NULL, status text NOT NULL, roles_json text NOT NULL, overwrites_json text DEFAULT '{}' NOT NULL, expires_at integer, release_actor_id text, release_reason text, issue text DEFAULT '' NOT NULL, PRIMARY KEY (guild_id, user_id));",
    "CREATE INDEX IF NOT EXISTS jail_entries_expiry ON jail_entries (expires_at);",
    "CREATE TABLE IF NOT EXISTS jail_quarantines (guild_id text NOT NULL, user_id text NOT NULL, joined_at integer NOT NULL, account_created_at integer NOT NULL, status text NOT NULL, issue text DEFAULT '' NOT NULL, PRIMARY KEY (guild_id, user_id));",
    "CREATE INDEX IF NOT EXISTS jail_quarantines_pending ON jail_quarantines (status, guild_id, user_id);",
    "CREATE TABLE IF NOT EXISTS guild_health_events (id text PRIMARY KEY NOT NULL, guild_id text NOT NULL, kind text NOT NULL, key text NOT NULL, user_id text, channel_id text, count integer DEFAULT 1 NOT NULL, metadata_json text DEFAULT '{}' NOT NULL, created_at integer NOT NULL);",
    "CREATE INDEX IF NOT EXISTS guild_health_events_guild_time ON guild_health_events (guild_id, created_at);",
    "CREATE INDEX IF NOT EXISTS guild_health_events_kind_time ON guild_health_events (guild_id, kind, created_at);",
    "CREATE TABLE IF NOT EXISTS manager_alert_incidents (id text PRIMARY KEY NOT NULL, bucket text UNIQUE NOT NULL, generation integer NOT NULL, guild_id text NOT NULL, channel_id text NOT NULL, target_id text, target_name text NOT NULL, webhook_id text, reason text NOT NULL, content text NOT NULL, outcome text NOT NULL, count integer DEFAULT 1 NOT NULL, notified_count integer DEFAULT 0 NOT NULL, created_at integer NOT NULL, updated_at integer NOT NULL);",
    "CREATE INDEX IF NOT EXISTS manager_alert_incidents_guild ON manager_alert_incidents (guild_id, updated_at);",
    "CREATE TABLE IF NOT EXISTS manager_alert_deliveries (id text PRIMARY KEY NOT NULL, generation integer NOT NULL, guild_id text NOT NULL, user_id text NOT NULL, channel_id text, message_id text, incident_ids text NOT NULL, revision integer DEFAULT 0 NOT NULL, view text DEFAULT 'view' NOT NULL, selected_id text, seconds integer, expires_at integer NOT NULL);",
    "CREATE INDEX IF NOT EXISTS manager_alert_deliveries_expiry ON manager_alert_deliveries (expires_at);",
    "CREATE TABLE IF NOT EXISTS manager_alert_state (guild_id text PRIMARY KEY NOT NULL, last_sent_at integer DEFAULT 0 NOT NULL, sent integer DEFAULT 0 NOT NULL, failed integer DEFAULT 0 NOT NULL, note text DEFAULT '' NOT NULL);",
    "CREATE TABLE IF NOT EXISTS manager_alert_actions (id text PRIMARY KEY NOT NULL, guild_id text NOT NULL, incident_id text NOT NULL, kind text NOT NULL, actor_id text NOT NULL, target_id text NOT NULL, status text NOT NULL, until integer, result text DEFAULT '' NOT NULL, created_at integer NOT NULL);",
    "CREATE UNIQUE INDEX IF NOT EXISTS manager_alert_action_once ON manager_alert_actions (incident_id, kind) WHERE status != 'failed';",
    "CREATE UNIQUE INDEX IF NOT EXISTS manager_alert_action_pending ON manager_alert_actions (guild_id, target_id, kind) WHERE status = 'pending';",
    "CREATE TABLE IF NOT EXISTS guild_log_settings (guild_id text PRIMARY KEY NOT NULL, enabled integer DEFAULT 0 NOT NULL, channel_id text, disabled_events text DEFAULT '[]' NOT NULL, channels text DEFAULT '{}' NOT NULL, updated_at integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS guild_log_setup (guild_id text PRIMARY KEY NOT NULL, token text NOT NULL, category_id text, channels text DEFAULT '{}' NOT NULL, updated_at integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS guild_log_messages (message_id text PRIMARY KEY NOT NULL, guild_id text NOT NULL, channel_id text NOT NULL, author_id text, author_name text, author_avatar text, content text, attachments text DEFAULT '' NOT NULL, version integer NOT NULL, recorded_at integer NOT NULL);",
    "CREATE INDEX IF NOT EXISTS guild_log_messages_guild_time ON guild_log_messages (guild_id, recorded_at);",
    "CREATE INDEX IF NOT EXISTS guild_log_messages_time ON guild_log_messages (recorded_at);",
    "CREATE TABLE IF NOT EXISTS `bot_settings` (`key` text PRIMARY KEY NOT NULL, `value` text NOT NULL, `updated_at` integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS `guilds` (`guild_id` text PRIMARY KEY NOT NULL, `name` text, `member_count` integer DEFAULT 0 NOT NULL, `public_enabled` integer DEFAULT true NOT NULL, `settings` text NOT NULL, `joined_at` integer NOT NULL, `updated_at` integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS `giveaway_settings` (`guild_id` text PRIMARY KEY NOT NULL, `manager_role_ids` text NOT NULL, `settings` text NOT NULL, `updated_at` integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS `giveaways` (`id` text PRIMARY KEY NOT NULL, `guild_id` text NOT NULL, `channel_id` text NOT NULL, `message_id` text, `created_by` text NOT NULL, `prize` text NOT NULL, `description` text DEFAULT '' NOT NULL, `winner_count` integer DEFAULT 1 NOT NULL, `status` text DEFAULT 'active' NOT NULL, `requirements_json` text NOT NULL, `boost_rules_json` text NOT NULL, `metadata_json` text DEFAULT '{}' NOT NULL, `starts_at` integer NOT NULL, `ends_at` integer NOT NULL, `updated_at` integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS `giveaway_entries` (`giveaway_id` text NOT NULL, `user_id` text NOT NULL, `weight` integer DEFAULT 1 NOT NULL, `joined_at` integer NOT NULL, `left_at` integer, PRIMARY KEY(`giveaway_id`, `user_id`));",
    "CREATE TABLE IF NOT EXISTS `giveaway_condition_stats` (`giveaway_id` text NOT NULL, `user_id` text NOT NULL, `messages` integer DEFAULT 0 NOT NULL, `invites` integer DEFAULT 0 NOT NULL, `voice_seconds` integer DEFAULT 0 NOT NULL, `level` integer DEFAULT 0 NOT NULL, `updated_at` integer NOT NULL, PRIMARY KEY(`giveaway_id`, `user_id`));",
    "CREATE TABLE IF NOT EXISTS `giveaway_winners` (`giveaway_id` text NOT NULL, `user_id` text NOT NULL, `reroll_index` integer DEFAULT 0 NOT NULL, `drawn_at` integer NOT NULL, PRIMARY KEY(`giveaway_id`, `user_id`, `reroll_index`));",
    "CREATE TABLE IF NOT EXISTS `giveaway_logs` (`id` text PRIMARY KEY NOT NULL, `giveaway_id` text, `guild_id` text NOT NULL, `actor_id` text NOT NULL, `action` text NOT NULL, `data` text NOT NULL, `created_at` integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS `moderation_settings` (`guild_id` text PRIMARY KEY NOT NULL, `manager_role_ids` text NOT NULL, `mute_mode` text DEFAULT 'role' NOT NULL, `mute_role_id` text, `mute_base_role_id` text, `require_category` integer DEFAULT 0 NOT NULL, `punishment_categories_json` text DEFAULT '[]' NOT NULL, `updated_at` integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS `moderation_cases` (`id` text PRIMARY KEY NOT NULL, `guild_id` text NOT NULL, `case_number` integer NOT NULL, `global_case_number` integer DEFAULT 0 NOT NULL, `type` text NOT NULL, `target_id` text NOT NULL, `moderator_id` text NOT NULL, `reason` text DEFAULT 'Sebep belirtilmedi' NOT NULL, `duration_ms` integer, `status` text DEFAULT 'active' NOT NULL, `created_at` integer NOT NULL, `expires_at` integer, `revoked_at` integer, `revoked_by` text, `metadata_json` text DEFAULT '{}' NOT NULL);",
    "CREATE TABLE IF NOT EXISTS `moderation_case_logs` (`id` text PRIMARY KEY NOT NULL, `case_id` text NOT NULL, `guild_id` text NOT NULL, `action` text NOT NULL, `actor_id` text NOT NULL, `data_json` text NOT NULL, `created_at` integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS `protection_settings` (`guild_id` text PRIMARY KEY NOT NULL, `link_enabled` integer DEFAULT 0 NOT NULL, `link_mode` text DEFAULT 'all' NOT NULL, `link_actions` text DEFAULT '[\"delete\"]' NOT NULL, `link_timeout_seconds` integer DEFAULT 60 NOT NULL, `spam_enabled` integer DEFAULT 0 NOT NULL, `spam_message_limit` integer DEFAULT 5 NOT NULL, `spam_window_seconds` integer DEFAULT 5 NOT NULL, `spam_duplicate_limit` integer DEFAULT 3 NOT NULL, `spam_actions` text DEFAULT '[\"delete\"]' NOT NULL, `spam_timeout_seconds` integer DEFAULT 60 NOT NULL, `caps_enabled` integer DEFAULT 0 NOT NULL, `caps_percent` integer DEFAULT 70 NOT NULL, `caps_min_letters` integer DEFAULT 8 NOT NULL, `caps_actions` text DEFAULT '[\"delete\"]' NOT NULL, `caps_timeout_seconds` integer DEFAULT 60 NOT NULL, `webhook_enabled` integer DEFAULT 0 NOT NULL, `webhook_mode` text DEFAULT 'strict' NOT NULL, `webhook_actions` text DEFAULT '[\"delete\",\"warn\"]' NOT NULL, `webhook_timeout_seconds` integer DEFAULT 60 NOT NULL, `webhook_recent_seconds` integer DEFAULT 20 NOT NULL, `everyone_enabled` integer DEFAULT 0 NOT NULL, `everyone_actions` text DEFAULT '[\"delete\",\"warn\"]' NOT NULL, `everyone_timeout_seconds` integer DEFAULT 60 NOT NULL, `everyone_affect_webhooks` integer DEFAULT 1 NOT NULL, `mention_enabled` integer DEFAULT 0 NOT NULL, `mention_limit` integer DEFAULT 5 NOT NULL, `mention_actions` text DEFAULT '[\"delete\"]' NOT NULL, `mention_timeout_seconds` integer DEFAULT 60 NOT NULL, `updated_at` integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS `honeypot_settings` (`guild_id` text PRIMARY KEY NOT NULL, `enabled` integer DEFAULT 0 NOT NULL, `channel_id` text, `warning_message_id` text, `action` text DEFAULT 'ban' NOT NULL, `timeout_duration_ms` integer DEFAULT 604800000 NOT NULL, `delete_message` integer DEFAULT 1 NOT NULL, `dm_notification` integer DEFAULT 1 NOT NULL, `log_channel_id` text, `exempt_role_ids` text DEFAULT '[]' NOT NULL, `trigger_count` integer DEFAULT 0 NOT NULL, `ban_count` integer DEFAULT 0 NOT NULL, `kick_count` integer DEFAULT 0 NOT NULL, `jail_count` integer DEFAULT 0 NOT NULL, `timeout_count` integer DEFAULT 0 NOT NULL, `last_triggered_at` integer, `last_triggered_user_id` text, `updated_at` integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS `antinuke_settings` (`guild_id` text PRIMARY KEY NOT NULL, `enabled` integer DEFAULT 0 NOT NULL, `action` text DEFAULT 'roles_remove' NOT NULL, `whitelist_user_ids` text DEFAULT '[]' NOT NULL, `whitelist_role_ids` text DEFAULT '[]' NOT NULL, `channel_delete_limit` integer DEFAULT 3 NOT NULL, `channel_create_limit` integer DEFAULT 3 NOT NULL, `role_delete_limit` integer DEFAULT 3 NOT NULL, `role_create_limit` integer DEFAULT 3 NOT NULL, `role_update_protect` integer DEFAULT 1 NOT NULL, `ban_limit` integer DEFAULT 3 NOT NULL, `kick_limit` integer DEFAULT 3 NOT NULL, `bot_add_protect` integer DEFAULT 1 NOT NULL, `webhook_limit` integer DEFAULT 3 NOT NULL, `guild_update_protect` integer DEFAULT 1 NOT NULL, `window_seconds` integer DEFAULT 10 NOT NULL, `revert_changes` integer DEFAULT 1 NOT NULL, `dm_alerts` integer DEFAULT 1 NOT NULL, `log_channel_id` text, `incident_count` integer DEFAULT 0 NOT NULL, `last_incident_at` integer, `last_incident_user_id` text, `last_incident_type` text, `updated_at` integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS `ticket_settings` (`guild_id` text PRIMARY KEY NOT NULL, `enabled` integer DEFAULT 1 NOT NULL, `default_parent_category_id` text, `log_channel_id` text, `default_staff_role_ids` text DEFAULT '[]' NOT NULL, `max_tickets_per_user` integer DEFAULT 1 NOT NULL, `dm_transcript` integer DEFAULT 1 NOT NULL, `dm_feedback_survey` integer DEFAULT 1 NOT NULL, `naming_format` text DEFAULT 'talep-{number}' NOT NULL, `ticket_counter` integer DEFAULT 0 NOT NULL, `panel_channel_id` text, `panel_message_id` text, `updated_at` integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS `ticket_categories` (`id` text PRIMARY KEY NOT NULL, `guild_id` text NOT NULL, `name` text NOT NULL, `description` text NOT NULL, `emoji_json` text, `staff_role_ids` text DEFAULT '[]' NOT NULL, `parent_category_id` text, `modal_prompt` text, `naming_format` text, `order_index` integer DEFAULT 0 NOT NULL);",
    "CREATE TABLE IF NOT EXISTS `tickets` (`id` text PRIMARY KEY NOT NULL, `guild_id` text NOT NULL, `channel_id` text NOT NULL, `user_id` text NOT NULL, `category_id` text NOT NULL, `ticket_number` integer NOT NULL, `status` text DEFAULT 'open' NOT NULL, `priority` text DEFAULT 'normal' NOT NULL, `claimed_by_user_id` text, `closed_by_user_id` text, `closed_reason` text, `modal_answers_json` text, `transcript_file_name` text, `claimed_at` integer, `first_response_at` integer, `created_at` integer NOT NULL, `closed_at` integer);",
    "CREATE TABLE IF NOT EXISTS `ticket_feedbacks` (`id` text PRIMARY KEY NOT NULL, `guild_id` text NOT NULL, `ticket_id` text NOT NULL, `user_id` text NOT NULL, `staff_id` text, `rating` integer NOT NULL, `comment` text, `created_at` integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS `ticket_blacklists` (`id` text PRIMARY KEY NOT NULL, `guild_id` text NOT NULL, `user_id` text NOT NULL, `reason` text, `added_by_user_id` text NOT NULL, `created_at` integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS `auto_responder_settings` (`guild_id` text PRIMARY KEY NOT NULL, `enabled` integer DEFAULT 1 NOT NULL, `cooldown_seconds` integer DEFAULT 3 NOT NULL, `default_reply_mode` text DEFAULT 'reply' NOT NULL, `default_delete_trigger` integer DEFAULT 0 NOT NULL, `ignored_channel_ids` text DEFAULT '[]' NOT NULL, `ignored_role_ids` text DEFAULT '[]' NOT NULL, `manager_role_ids` text DEFAULT '[]' NOT NULL, `log_channel_id` text, `updated_at` integer NOT NULL);",
    "CREATE TABLE IF NOT EXISTS `auto_responders` (`id` text PRIMARY KEY NOT NULL, `guild_id` text NOT NULL, `trigger` text NOT NULL, `response` text NOT NULL, `match_type` text DEFAULT 'exact' NOT NULL, `case_sensitive` integer DEFAULT 0 NOT NULL, `enabled` integer DEFAULT 1 NOT NULL, `reply_mode` text DEFAULT 'default' NOT NULL, `delete_trigger` integer DEFAULT 0 NOT NULL, `embed` integer DEFAULT 0 NOT NULL, `trigger_count` integer DEFAULT 0 NOT NULL, `created_by_user_id` text NOT NULL, `created_at` integer NOT NULL, `updated_at` integer NOT NULL);",
    "CREATE INDEX IF NOT EXISTS `auto_responders_guild_idx` ON `auto_responders` (`guild_id`);",
    "CREATE TABLE IF NOT EXISTS `member_leave_logs` (`id` text PRIMARY KEY NOT NULL, `guild_id` text NOT NULL, `user_id` text NOT NULL, `user_tag` text, `user_avatar_url` text, `reason_type` text DEFAULT 'unknown' NOT NULL, `reason` text, `moderator_id` text, `case_id` text, `case_number` integer, `audit_entry_id` text, `has_audit_permission` integer DEFAULT 1 NOT NULL, `joined_at` integer, `left_at` integer NOT NULL, `metadata_json` text DEFAULT '{}' NOT NULL);",
    "CREATE INDEX IF NOT EXISTS `idx_member_leave_logs_guild_left` ON `member_leave_logs` (`guild_id`, `left_at` DESC);",
    "CREATE INDEX IF NOT EXISTS `idx_member_leave_logs_guild_user_left` ON `member_leave_logs` (`guild_id`, `user_id`, `left_at` DESC);",
    "CREATE UNIQUE INDEX IF NOT EXISTS `idx_member_leave_logs_audit_entry` ON `member_leave_logs` (`guild_id`, `audit_entry_id`) WHERE `audit_entry_id` IS NOT NULL;",
    "CREATE TABLE IF NOT EXISTS `autorole_settings` (`guild_id` text PRIMARY KEY NOT NULL, `settings_json` text NOT NULL, `revision` integer NOT NULL DEFAULT 0);"
  ];

  for (const statement of statements) {
    sqlite.exec(statement);
  }
  if (!sqlite.prepare("PRAGMA table_info(timed_roles)").all().some(column => column.name === "version")) {
    sqlite.exec("ALTER TABLE timed_roles ADD COLUMN version text NOT NULL DEFAULT ''");
    sqlite.exec("UPDATE timed_roles SET version=lower(hex(randomblob(16))) WHERE version=''");
  }
  try { sqlite.exec("ALTER TABLE level_profiles ADD COLUMN present integer NOT NULL DEFAULT 1"); } catch { /* Existing level profile schema. */ }
  try { sqlite.exec("ALTER TABLE level_profiles ADD COLUMN reward_pending integer NOT NULL DEFAULT 1"); } catch { /* Existing level reward schema. */ }

  try {
    sqlite.exec("ALTER TABLE `giveaways` ADD COLUMN `metadata_json` text DEFAULT '{}' NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `moderation_cases` ADD COLUMN `global_case_number` integer DEFAULT 0 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `moderation_settings` ADD COLUMN `mute_mode` text DEFAULT 'role' NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `moderation_settings` ADD COLUMN `mute_role_id` text;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `moderation_settings` ADD COLUMN `mute_base_role_id` text;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `moderation_settings` ADD COLUMN `require_category` integer DEFAULT 0 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `moderation_settings` ADD COLUMN `punishment_categories_json` text DEFAULT '[]' NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `link_enabled` integer DEFAULT 0 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `link_mode` text DEFAULT 'all' NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `link_actions` text DEFAULT '[\"delete\"]' NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `link_timeout_seconds` integer DEFAULT 60 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `spam_enabled` integer DEFAULT 0 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `spam_message_limit` integer DEFAULT 5 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `spam_window_seconds` integer DEFAULT 5 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `spam_duplicate_limit` integer DEFAULT 3 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `spam_actions` text DEFAULT '[\"delete\"]' NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `spam_timeout_seconds` integer DEFAULT 60 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `caps_enabled` integer DEFAULT 0 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `caps_percent` integer DEFAULT 70 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `caps_min_letters` integer DEFAULT 8 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `caps_actions` text DEFAULT '[\"delete\"]' NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `caps_timeout_seconds` integer DEFAULT 60 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `webhook_enabled` integer DEFAULT 0 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `webhook_mode` text DEFAULT 'strict' NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `webhook_actions` text DEFAULT '[\"delete\",\"warn\"]' NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `webhook_timeout_seconds` integer DEFAULT 60 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `webhook_recent_seconds` integer DEFAULT 20 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `everyone_enabled` integer DEFAULT 0 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `everyone_actions` text DEFAULT '[\"delete\",\"warn\"]' NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `everyone_timeout_seconds` integer DEFAULT 60 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `everyone_affect_webhooks` integer DEFAULT 1 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `mention_enabled` integer DEFAULT 0 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `mention_limit` integer DEFAULT 5 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `mention_actions` text DEFAULT '[\"delete\"]' NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  try {
    sqlite.exec("ALTER TABLE `protection_settings` ADD COLUMN `mention_timeout_seconds` integer DEFAULT 60 NOT NULL;");
  } catch {
    // Column already exists on databases migrated by an earlier run.
  }

  // Serialize schema inspection and updates when shards start against the same database.
  sqlite.exec("BEGIN IMMEDIATE;");
  try {
    const protectionColumns = new Set(sqlite.prepare("PRAGMA table_info(protection_settings)").all().map((column) => column.name));
    for (const [name, definition] of [
      ["emoji_enabled", "integer DEFAULT 0 NOT NULL"],
      ["manager_alerts_enabled", "integer DEFAULT 0 NOT NULL"],
      ["manager_alert_cooldown_seconds", "integer DEFAULT 120 NOT NULL"],
      ["manager_alert_generation", "integer DEFAULT 0 NOT NULL"],
      ["role_exemptions", "text DEFAULT '{}' NOT NULL"],
      ["emoji_message_limit", "integer DEFAULT 10 NOT NULL"],
      ["emoji_window_limit", "integer DEFAULT 20 NOT NULL"],
      ["emoji_window_seconds", "integer DEFAULT 5 NOT NULL"],
      ["emoji_actions", "text DEFAULT '[\"delete\"]' NOT NULL"],
      ["emoji_timeout_seconds", "integer DEFAULT 60 NOT NULL"]
    ] as const) {
      if (!protectionColumns.has(name)) sqlite.exec(`ALTER TABLE protection_settings ADD COLUMN ${name} ${definition};`);
    }
    for (const [table, additions] of [
      ["jail_settings", [["managed_resources", "text DEFAULT '[]' NOT NULL"], ["reset_pending", "integer DEFAULT 0 NOT NULL"],
        ["quarantine_enabled", "integer DEFAULT 0 NOT NULL"], ["quarantine_days", "integer DEFAULT 30 NOT NULL"], ["quarantine_since", "integer"]]],
      ["manager_alert_incidents", [["generation", "integer DEFAULT 0 NOT NULL"]]],
      ["manager_alert_deliveries", [["generation", "integer DEFAULT 0 NOT NULL"], ["view", "text DEFAULT 'view' NOT NULL"], ["selected_id", "text"], ["seconds", "integer"]]]
    ] as const) {
      const columns = new Set(sqlite.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
      for (const [name, definition] of additions) if (!columns.has(name)) sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition};`);
    }
    sqlite.exec("COMMIT;");
  } catch (error) {
    sqlite.exec("ROLLBACK;");
    throw error;
  }

  logger.info("SQLite tabloları hazır.");
}

function normalizeSqliteParams(params: unknown[]): SQLInputValue[] {
  return params.map<SQLInputValue>((param) => {
    if (param instanceof Date) {
      return Math.floor(param.getTime() / 1000);
    }

    if (Array.isArray(param) || (param && typeof param === "object")) {
      return JSON.stringify(param);
    }

    if (typeof param === "boolean") {
      return param ? 1 : 0;
    }

    if (
      param === null ||
      typeof param === "number" ||
      typeof param === "bigint" ||
      typeof param === "string" ||
      ArrayBuffer.isView(param)
    ) {
      return param as SQLInputValue;
    }

    return String(param);
  });
}
