CREATE TABLE `ingestion_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`source` text NOT NULL,
	`source_event_id` text,
	`parse_status` text DEFAULT 'parsed' NOT NULL,
	`merchant_key` text,
	`merchant_label` text,
	`channel` text DEFAULT 'any' NOT NULL,
	`amount` real,
	`currency` text DEFAULT 'INR' NOT NULL,
	`event_timestamp` integer,
	`raw_payload` text,
	`parsed_payload` text,
	`parse_notes` text,
	`parse_error` text,
	`metadata` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ingestion_events_user_id_idx` ON `ingestion_events` (`user_id`);
--> statement-breakpoint
CREATE INDEX `ingestion_events_parse_status_idx` ON `ingestion_events` (`parse_status`);
--> statement-breakpoint
CREATE INDEX `ingestion_events_source_idx` ON `ingestion_events` (`source`);
--> statement-breakpoint
CREATE INDEX `ingestion_events_created_at_idx` ON `ingestion_events` (`created_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `ingestion_events_source_event_uniq` ON `ingestion_events` (`source`,`source_event_id`);
