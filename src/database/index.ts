import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { config } from "../config.js";
import * as schema from "./schema/index.js";
import { logger } from "../utils/logger.js";

mkdirSync(dirname(config.databasePath), { recursive: true });

const sqlite = new DatabaseSync(config.databasePath);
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
    "CREATE TABLE IF NOT EXISTS `protection_settings` (`guild_id` text PRIMARY KEY NOT NULL, `link_enabled` integer DEFAULT 0 NOT NULL, `link_mode` text DEFAULT 'all' NOT NULL, `link_actions` text DEFAULT '[\"delete\"]' NOT NULL, `link_timeout_seconds` integer DEFAULT 60 NOT NULL, `spam_enabled` integer DEFAULT 0 NOT NULL, `spam_message_limit` integer DEFAULT 5 NOT NULL, `spam_window_seconds` integer DEFAULT 5 NOT NULL, `spam_duplicate_limit` integer DEFAULT 3 NOT NULL, `spam_actions` text DEFAULT '[\"delete\"]' NOT NULL, `spam_timeout_seconds` integer DEFAULT 60 NOT NULL, `caps_enabled` integer DEFAULT 0 NOT NULL, `caps_percent` integer DEFAULT 70 NOT NULL, `caps_min_letters` integer DEFAULT 8 NOT NULL, `caps_actions` text DEFAULT '[\"delete\"]' NOT NULL, `caps_timeout_seconds` integer DEFAULT 60 NOT NULL, `webhook_enabled` integer DEFAULT 0 NOT NULL, `webhook_mode` text DEFAULT 'strict' NOT NULL, `webhook_actions` text DEFAULT '[\"delete\",\"warn\"]' NOT NULL, `webhook_timeout_seconds` integer DEFAULT 60 NOT NULL, `webhook_recent_seconds` integer DEFAULT 20 NOT NULL, `everyone_enabled` integer DEFAULT 0 NOT NULL, `everyone_actions` text DEFAULT '[\"delete\",\"warn\"]' NOT NULL, `everyone_timeout_seconds` integer DEFAULT 60 NOT NULL, `everyone_affect_webhooks` integer DEFAULT 1 NOT NULL, `mention_enabled` integer DEFAULT 0 NOT NULL, `mention_limit` integer DEFAULT 5 NOT NULL, `mention_actions` text DEFAULT '[\"delete\"]' NOT NULL, `mention_timeout_seconds` integer DEFAULT 60 NOT NULL, `updated_at` integer NOT NULL);"
  ];

  for (const statement of statements) {
    sqlite.exec(statement);
  }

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
