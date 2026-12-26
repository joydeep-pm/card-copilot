CREATE TABLE `card_database` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`issuer` text NOT NULL,
	`card_name` text NOT NULL,
	`card_type` text NOT NULL,
	`network` text NOT NULL,
	`annual_fee` integer DEFAULT 0 NOT NULL,
	`metadata` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`parent_category` text,
	`common_mccs` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_name_unique` ON `categories` (`name`);--> statement-breakpoint
CREATE TABLE `merchants` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`search_aliases` text NOT NULL,
	`primary_category` text NOT NULL,
	`secondary_categories` text,
	`default_channel` text NOT NULL,
	`channel_support` text NOT NULL,
	`metadata` text
);
--> statement-breakpoint
CREATE TABLE `metadata` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `milestone_definitions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`card_id` integer NOT NULL,
	`type` text NOT NULL,
	`threshold` real NOT NULL,
	`bonus_type` text NOT NULL,
	`bonus_value` real NOT NULL,
	`period` text NOT NULL,
	`description` text NOT NULL,
	FOREIGN KEY (`card_id`) REFERENCES `card_database`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `milestone_state` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_card_id` integer NOT NULL,
	`milestone_def_id` integer NOT NULL,
	`period` text NOT NULL,
	`period_start` integer NOT NULL,
	`period_end` integer NOT NULL,
	`current_value` real DEFAULT 0 NOT NULL,
	`threshold_value` real NOT NULL,
	`is_achieved` integer DEFAULT false NOT NULL,
	`last_updated` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_card_id`) REFERENCES `user_cards`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`milestone_def_id`) REFERENCES `milestone_definitions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `milestone_state_user_card_id_idx` ON `milestone_state` (`user_card_id`);--> statement-breakpoint
CREATE TABLE `reward_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`card_id` integer NOT NULL,
	`category` text NOT NULL,
	`channels` text NOT NULL,
	`rate` real NOT NULL,
	`point_value` real DEFAULT 1 NOT NULL,
	`cap_type` text,
	`cap_amount` real,
	`priority` integer DEFAULT 0 NOT NULL,
	`exclusions` text,
	FOREIGN KEY (`card_id`) REFERENCES `card_database`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `reward_rules_card_id_idx` ON `reward_rules` (`card_id`);--> statement-breakpoint
CREATE TABLE `user_cards` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`card_db_id` integer,
	`display_name` text NOT NULL,
	`last_4_digits` text,
	`network` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`custom_rewards` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`card_db_id`) REFERENCES `card_database`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `user_cards_user_id_idx` ON `user_cards` (`user_id`);--> statement-breakpoint
CREATE INDEX `user_cards_card_db_id_idx` ON `user_cards` (`card_db_id`);--> statement-breakpoint
CREATE TABLE `user_preferences` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`google_id` text NOT NULL,
	`email` text NOT NULL,
	`display_name` text,
	`photo_url` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_google_id_unique` ON `users` (`google_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);