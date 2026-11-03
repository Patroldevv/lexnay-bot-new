CREATE TABLE `giveaway_condition_stats` (
	`giveaway_id` text NOT NULL,
	`user_id` text NOT NULL,
	`messages` integer DEFAULT 0 NOT NULL,
	`invites` integer DEFAULT 0 NOT NULL,
	`voice_seconds` integer DEFAULT 0 NOT NULL,
	`level` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`giveaway_id`, `user_id`)
);
