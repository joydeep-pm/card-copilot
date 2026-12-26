DROP INDEX `ingestion_events_source_event_uniq`;
--> statement-breakpoint
CREATE UNIQUE INDEX `ingestion_events_source_event_uniq` ON `ingestion_events` (`user_id`, `source`, `source_event_id`);
--> statement-breakpoint
ALTER TABLE `milestone_definitions` ADD COLUMN `retired` integer DEFAULT false NOT NULL;
