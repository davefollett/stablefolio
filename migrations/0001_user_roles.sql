ALTER TABLE `users` ADD `primary_role` text DEFAULT 'horse_owner' NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `system_role` text DEFAULT 'user' NOT NULL;