CREATE TABLE IF NOT EXISTS `moderation_settings` (
  `guild_id` text PRIMARY KEY NOT NULL,
  `manager_role_ids` text NOT NULL,
  `updated_at` integer NOT NULL
);
