CREATE TABLE `scan_run_endpoints` (
	`scan_run_id` integer NOT NULL,
	`endpoint_id` integer NOT NULL,
	PRIMARY KEY(`scan_run_id`, `endpoint_id`),
	FOREIGN KEY (`scan_run_id`) REFERENCES `scan_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`endpoint_id`) REFERENCES `endpoints`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `scan_run_endpoints_endpoint_id_idx` ON `scan_run_endpoints` (`endpoint_id`);--> statement-breakpoint
CREATE TABLE `scan_run_files` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`scan_run_id` integer NOT NULL,
	`storage_key` text NOT NULL,
	`filename` text NOT NULL,
	`size` integer NOT NULL,
	`content_type` text NOT NULL,
	`uploaded_by_user_id` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`scan_run_id`) REFERENCES `scan_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`uploaded_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `scan_run_files_scan_run_id_idx` ON `scan_run_files` (`scan_run_id`);--> statement-breakpoint
CREATE INDEX `scan_run_files_uploaded_by_user_id_idx` ON `scan_run_files` (`uploaded_by_user_id`);--> statement-breakpoint
CREATE TABLE `scan_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`domain_id` integer NOT NULL,
	`tool` text NOT NULL,
	`command` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`executed_at` text NOT NULL,
	`created_by_user_id` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `scan_runs_domain_id_executed_at_idx` ON `scan_runs` (`domain_id`,`executed_at`);--> statement-breakpoint
CREATE INDEX `scan_runs_created_by_user_id_idx` ON `scan_runs` (`created_by_user_id`);