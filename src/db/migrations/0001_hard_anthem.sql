ALTER TABLE `users` ADD `mobile_number` text;--> statement-breakpoint
ALTER TABLE `users` ADD `monthly_spend` text;--> statement-breakpoint
CREATE INDEX `milestone_state_period_lookup_idx` ON `milestone_state` (`user_card_id`,`period`);