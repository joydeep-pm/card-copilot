CREATE TABLE `consent_audit_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`source` text NOT NULL,
	`consent_key` text NOT NULL,
	`event_type` text NOT NULL,
	`previous_value` text,
	`new_value` text,
	`metadata` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `consent_audit_events_user_id_idx` ON `consent_audit_events` (`user_id`);
--> statement-breakpoint
CREATE INDEX `consent_audit_events_consent_key_idx` ON `consent_audit_events` (`consent_key`);
--> statement-breakpoint
CREATE INDEX `consent_audit_events_source_idx` ON `consent_audit_events` (`source`);
--> statement-breakpoint
CREATE INDEX `consent_audit_events_created_at_idx` ON `consent_audit_events` (`created_at`);
