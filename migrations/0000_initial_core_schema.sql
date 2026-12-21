CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `accounts_user_id_idx` ON `accounts` (`user_id`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token` text NOT NULL,
	`expires_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_unique` ON `sessions` (`token`);--> statement-breakpoint
CREATE INDEX `sessions_user_id_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`phone` text,
	`timezone` text DEFAULT 'America/New_York' NOT NULL,
	`unit_system` text DEFAULT 'imperial' NOT NULL,
	`sms_opt_in_at` integer,
	`managed_by_user_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`managed_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE INDEX `users_managed_by_idx` ON `users` (`managed_by_user_id`);--> statement-breakpoint
CREATE TABLE `verifications` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `verifications_identifier_idx` ON `verifications` (`identifier`);--> statement-breakpoint
CREATE TABLE `barns` (
	`id` text PRIMARY KEY NOT NULL,
	`facility_id` text,
	`name` text NOT NULL,
	`barn_type` text DEFAULT 'home' NOT NULL,
	`address` text,
	`is_sample` integer DEFAULT false NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`deleted_by_user_id` text,
	FOREIGN KEY (`facility_id`) REFERENCES `facilities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`deleted_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `barns_facility_id_idx` ON `barns` (`facility_id`,`deleted_at`);--> statement-breakpoint
CREATE INDEX `barns_deleted_at_idx` ON `barns` (`deleted_at`);--> statement-breakpoint
CREATE TABLE `facilities` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`address` text,
	`created_by_user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`deleted_by_user_id` text,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`deleted_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `facilities_deleted_at_idx` ON `facilities` (`deleted_at`);--> statement-breakpoint
CREATE TABLE `horse_barn_placements` (
	`id` text PRIMARY KEY NOT NULL,
	`horse_id` text NOT NULL,
	`barn_id` text,
	`barn_name_snapshot` text NOT NULL,
	`arrived_on` text NOT NULL,
	`departed_on` text,
	`notes` text,
	`created_by_user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`horse_id`) REFERENCES `horses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`barn_id`) REFERENCES `barns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `horse_barn_placements_horse_idx` ON `horse_barn_placements` (`horse_id`,`departed_on`);--> statement-breakpoint
CREATE INDEX `horse_barn_placements_barn_idx` ON `horse_barn_placements` (`barn_id`,`departed_on`);--> statement-breakpoint
CREATE TABLE `horses` (
	`id` text PRIMARY KEY NOT NULL,
	`current_barn_id` text,
	`barn_name` text NOT NULL,
	`registered_name` text,
	`nicknames_json` text DEFAULT '[]' NOT NULL,
	`breed` text,
	`sex` text,
	`colour` text,
	`foal_year` integer,
	`foal_date` text,
	`height_value` real,
	`height_unit` text DEFAULT 'hh' NOT NULL,
	`markings` text,
	`import_from` text,
	`import_date` text,
	`import_notes` text,
	`coggins_date` text,
	`feed_notes` text,
	`exercise_notes` text,
	`photo_attachment_id` text,
	`status` text DEFAULT 'active' NOT NULL,
	`arrived_on` text,
	`created_by_user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`deleted_by_user_id` text,
	FOREIGN KEY (`current_barn_id`) REFERENCES `barns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`deleted_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `horses_current_barn_idx` ON `horses` (`current_barn_id`,`deleted_at`);--> statement-breakpoint
CREATE INDEX `horses_status_idx` ON `horses` (`status`,`deleted_at`);--> statement-breakpoint
CREATE TABLE `barn_membership_horses` (
	`membership_id` text NOT NULL,
	`horse_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`membership_id`, `horse_id`),
	FOREIGN KEY (`membership_id`) REFERENCES `barn_memberships`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`horse_id`) REFERENCES `horses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `barn_membership_horses_horse_idx` ON `barn_membership_horses` (`horse_id`);--> statement-breakpoint
CREATE TABLE `barn_memberships` (
	`id` text PRIMARY KEY NOT NULL,
	`barn_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`provider_type` text,
	`horse_scope` text DEFAULT 'all' NOT NULL,
	`permissions_json` text,
	`status` text DEFAULT 'active' NOT NULL,
	`invited_by_user_id` text,
	`joined_at` integer NOT NULL,
	`removed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`barn_id`) REFERENCES `barns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`invited_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `barn_memberships_user_idx` ON `barn_memberships` (`user_id`,`status`);--> statement-breakpoint
CREATE INDEX `barn_memberships_barn_idx` ON `barn_memberships` (`barn_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `barn_memberships_active_unique` ON `barn_memberships` (`barn_id`,`user_id`) WHERE "barn_memberships"."status" = 'active';--> statement-breakpoint
CREATE TABLE `facility_memberships` (
	`id` text PRIMARY KEY NOT NULL,
	`facility_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`invited_by_user_id` text,
	`joined_at` integer NOT NULL,
	`removed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`facility_id`) REFERENCES `facilities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`invited_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `facility_memberships_user_idx` ON `facility_memberships` (`user_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `facility_memberships_active_unique` ON `facility_memberships` (`facility_id`,`user_id`) WHERE "facility_memberships"."status" = 'active';--> statement-breakpoint
CREATE TABLE `horse_ownerships` (
	`id` text PRIMARY KEY NOT NULL,
	`horse_id` text NOT NULL,
	`user_id` text NOT NULL,
	`share_bps` integer DEFAULT 10000 NOT NULL,
	`is_primary_owner` integer DEFAULT false NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer,
	`acquisition_type` text DEFAULT 'initial' NOT NULL,
	`history_visible_from` integer,
	`created_by_user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`horse_id`) REFERENCES `horses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `horse_ownerships_user_active_idx` ON `horse_ownerships` (`user_id`,`ends_at`);--> statement-breakpoint
CREATE INDEX `horse_ownerships_horse_active_idx` ON `horse_ownerships` (`horse_id`,`ends_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `horse_ownerships_active_unique` ON `horse_ownerships` (`horse_id`,`user_id`) WHERE "horse_ownerships"."ends_at" IS NULL;--> statement-breakpoint
CREATE TABLE `horse_shares` (
	`id` text PRIMARY KEY NOT NULL,
	`horse_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`provider_type` text,
	`permissions_json` text,
	`starts_at` integer NOT NULL,
	`ends_at` integer,
	`granted_by_user_id` text NOT NULL,
	`revoked_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`horse_id`) REFERENCES `horses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`granted_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `horse_shares_user_idx` ON `horse_shares` (`user_id`,`revoked_at`);--> statement-breakpoint
CREATE INDEX `horse_shares_horse_idx` ON `horse_shares` (`horse_id`,`revoked_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `horse_shares_active_unique` ON `horse_shares` (`horse_id`,`user_id`) WHERE "horse_shares"."revoked_at" IS NULL AND "horse_shares"."ends_at" IS NULL;--> statement-breakpoint
CREATE TABLE `invitations` (
	`id` text PRIMARY KEY NOT NULL,
	`invite_type` text NOT NULL,
	`email` text NOT NULL,
	`facility_id` text,
	`barn_id` text,
	`horse_id` text,
	`role` text NOT NULL,
	`share_bps` integer,
	`horse_scope` text,
	`permissions_json` text,
	`token_hash` text NOT NULL,
	`invited_by_user_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	`accepted_by_user_id` text,
	`accepted_at` integer,
	`revoked_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`facility_id`) REFERENCES `facilities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`barn_id`) REFERENCES `barns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`horse_id`) REFERENCES `horses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`invited_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`accepted_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invitations_token_hash_unique` ON `invitations` (`token_hash`);--> statement-breakpoint
CREATE INDEX `invitations_email_idx` ON `invitations` (`email`,`accepted_at`);--> statement-breakpoint
CREATE INDEX `invitations_barn_idx` ON `invitations` (`barn_id`);--> statement-breakpoint
CREATE INDEX `invitations_horse_idx` ON `invitations` (`horse_id`);--> statement-breakpoint
CREATE TABLE `audit_events` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_user_id` text,
	`facility_id` text,
	`barn_id` text,
	`horse_id` text,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`action` text NOT NULL,
	`before_json` text,
	`after_json` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`facility_id`) REFERENCES `facilities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`barn_id`) REFERENCES `barns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`horse_id`) REFERENCES `horses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `audit_events_entity_idx` ON `audit_events` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `audit_events_horse_idx` ON `audit_events` (`horse_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `audit_events_barn_idx` ON `audit_events` (`barn_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `audit_events_actor_idx` ON `audit_events` (`actor_user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `horse_identifiers` (
	`id` text PRIMARY KEY NOT NULL,
	`horse_id` text NOT NULL,
	`identifier_type` text NOT NULL,
	`authority_name` text,
	`membership_tier` text,
	`value_ciphertext` text NOT NULL,
	`value_iv` text NOT NULL,
	`key_version` integer DEFAULT 1 NOT NULL,
	`value_blind_index` text,
	`notes` text,
	`created_by_user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`deleted_by_user_id` text,
	FOREIGN KEY (`horse_id`) REFERENCES `horses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`deleted_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `horse_identifiers_horse_idx` ON `horse_identifiers` (`horse_id`,`deleted_at`);--> statement-breakpoint
CREATE INDEX `horse_identifiers_blind_idx` ON `horse_identifiers` (`identifier_type`,`value_blind_index`);