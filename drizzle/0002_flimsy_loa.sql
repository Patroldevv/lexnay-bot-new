CREATE TABLE `moderation_case_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`case_id` text NOT NULL,
	`guild_id` text NOT NULL,
	`action` text NOT NULL,
	`actor_id` text NOT NULL,
	`data_json` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `moderation_cases` (
	`id` text PRIMARY KEY NOT NULL,
	`guild_id` text NOT NULL,
	`case_number` integer NOT NULL,
	`type` text NOT NULL,
	`target_id` text NOT NULL,
	`moderator_id` text NOT NULL,
	`reason` text DEFAULT 'Sebep belirtilmedi' NOT NULL,
	`duration_ms` integer,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer,
	`revoked_at` integer,
	`revoked_by` text,
	`metadata_json` text NOT NULL
);
