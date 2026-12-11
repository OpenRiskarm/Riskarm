CREATE TABLE `domains` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`url` text DEFAULT '' NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`survey_items` text NOT NULL,
	`created_at` text NOT NULL,
	`deleted` integer DEFAULT false NOT NULL,
	`deleted_at` text
);
--> statement-breakpoint
CREATE INDEX `domains_deleted_created_at_idx` ON `domains` (`deleted`,`created_at`);--> statement-breakpoint
CREATE TABLE `finding_templates` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`severity` text DEFAULT 'その他' NOT NULL,
	`feasibility` text DEFAULT '不可' NOT NULL,
	`risk_level` text DEFAULT 'その他' NOT NULL,
	`severity_reason` text DEFAULT '' NOT NULL,
	`feasibility_reason` text DEFAULT '' NOT NULL,
	`locations` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`reproduction_steps` text NOT NULL,
	`solutions` text DEFAULT '' NOT NULL,
	`other_remarks` text DEFAULT '' NOT NULL,
	`references` text NOT NULL,
	`not_found` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `findings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`domain_id` integer NOT NULL,
	`assigned_user_id` integer,
	`reviewer_user_id` integer,
	`status` text DEFAULT 'NOT_STARTED' NOT NULL,
	`not_found` integer DEFAULT false NOT NULL,
	`severity` text DEFAULT 'その他' NOT NULL,
	`feasibility` text DEFAULT '不可' NOT NULL,
	`risk_level` text DEFAULT 'その他' NOT NULL,
	`severity_reason` text DEFAULT '' NOT NULL,
	`feasibility_reason` text DEFAULT '' NOT NULL,
	`locations` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`reproduction_steps` text NOT NULL,
	`solutions` text DEFAULT '' NOT NULL,
	`other_remarks` text DEFAULT '' NOT NULL,
	`references` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted` integer DEFAULT false NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`assigned_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`reviewer_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `findings_domain_id_deleted_idx` ON `findings` (`domain_id`,`deleted`);--> statement-breakpoint
CREATE INDEX `findings_assigned_user_id_deleted_idx` ON `findings` (`assigned_user_id`,`deleted`);--> statement-breakpoint
CREATE INDEX `findings_reviewer_user_id_deleted_idx` ON `findings` (`reviewer_user_id`,`deleted`);--> statement-breakpoint
CREATE INDEX `findings_deleted_idx` ON `findings` (`deleted`);--> statement-breakpoint
CREATE TABLE `notification_channels` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`type` text NOT NULL,
	`config` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`report_title` text DEFAULT '脆弱性診断結果_{{domain.name}}' NOT NULL,
	`not_found_prefix` text DEFAULT '[未検出]' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`username` text NOT NULL,
	`password_hash` text NOT NULL,
	`is_admin` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);