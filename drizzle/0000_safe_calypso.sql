CREATE TABLE `bot_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `giveaway_entries` (
	`giveaway_id` text NOT NULL,
	`user_id` text NOT NULL,
	`weight` integer DEFAULT 1 NOT NULL,
	`joined_at` integer NOT NULL,
	`left_at` integer,
	PRIMARY KEY(`giveaway_id`, `user_id`)
);
--> statement-breakpoint
CREATE TABLE `giveaway_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`giveaway_id` text,
	`guild_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`data` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `giveaway_settings` (
	`guild_id` text PRIMARY KEY NOT NULL,
	`manager_role_ids` text NOT NULL,
	`settings` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `giveaway_winners` (
	`giveaway_id` text NOT NULL,
	`user_id` text NOT NULL,
	`reroll_index` integer DEFAULT 0 NOT NULL,
	`drawn_at` integer NOT NULL,
	PRIMARY KEY(`giveaway_id`, `user_id`, `reroll_index`)
);
--> statement-breakpoint
CREATE TABLE `giveaways` (
	`id` text PRIMARY KEY NOT NULL,
	`guild_id` text NOT NULL,
	`channel_id` text NOT NULL,
	`message_id` text,
	`created_by` text NOT NULL,
	`prize` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`winner_count` integer DEFAULT 1 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`requirements_json` text NOT NULL,
	`boost_rules_json` text NOT NULL,
	`metadata_json` text DEFAULT '{}' NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `guilds` (
	`guild_id` text PRIMARY KEY NOT NULL,
	`name` text,
	`member_count` integer DEFAULT 0 NOT NULL,
	`public_enabled` integer DEFAULT true NOT NULL,
	`settings` text NOT NULL,
	`joined_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
