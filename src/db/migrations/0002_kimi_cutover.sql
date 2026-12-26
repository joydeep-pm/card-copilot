CREATE TABLE `merchant_reward_matrix` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`issuer` text NOT NULL,
	`card_name` text NOT NULL,
	`card_id` integer,
	`merchant_key` text NOT NULL,
	`merchant_label` text NOT NULL,
	`channel` text DEFAULT 'any' NOT NULL,
	`rate` real,
	`point_value` real DEFAULT 1 NOT NULL,
	`cap_text` text,
	`raw_earn_rate` text NOT NULL,
	`parse_status` text NOT NULL,
	`is_scoreable` integer DEFAULT false NOT NULL,
	`priority` integer DEFAULT 100 NOT NULL,
	`metadata` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`card_id`) REFERENCES `card_database`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `merchant_reward_matrix_card_id_idx` ON `merchant_reward_matrix` (`card_id`);
--> statement-breakpoint
CREATE INDEX `merchant_reward_matrix_merchant_key_idx` ON `merchant_reward_matrix` (`merchant_key`);
--> statement-breakpoint
CREATE INDEX `merchant_reward_matrix_source_idx` ON `merchant_reward_matrix` (`source`);
--> statement-breakpoint
CREATE TABLE `user_custom_reward_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_card_id` integer NOT NULL,
	`merchant_key` text NOT NULL,
	`merchant_label` text,
	`channel` text DEFAULT 'any' NOT NULL,
	`rate` real NOT NULL,
	`point_value` real DEFAULT 1 NOT NULL,
	`cap_type` text,
	`cap_amount` real,
	`notes` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_card_id`) REFERENCES `user_cards`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `user_custom_reward_rules_user_card_id_idx` ON `user_custom_reward_rules` (`user_card_id`);
--> statement-breakpoint
CREATE INDEX `user_custom_reward_rules_merchant_key_idx` ON `user_custom_reward_rules` (`merchant_key`);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_custom_reward_rules_card_merchant_channel_uniq` ON `user_custom_reward_rules` (`user_card_id`,`merchant_key`,`channel`);
