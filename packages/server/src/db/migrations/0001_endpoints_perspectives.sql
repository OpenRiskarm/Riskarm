CREATE TABLE `endpoints` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`domain_id` integer NOT NULL,
	`origin` text DEFAULT '' NOT NULL,
	`method` text NOT NULL,
	`path` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`parameters` text NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted` integer DEFAULT false NOT NULL,
	`deleted_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `endpoints_domain_origin_method_path_active_uq` ON `endpoints` (`domain_id`,`origin`,`method`,`path`) WHERE "endpoints"."deleted" = 0;--> statement-breakpoint
CREATE INDEX `endpoints_domain_id_deleted_idx` ON `endpoints` (`domain_id`,`deleted`);--> statement-breakpoint
CREATE TABLE `perspectives` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`category` text DEFAULT '' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`procedure` text DEFAULT '' NOT NULL,
	`references` text NOT NULL,
	`applies_to_methods` text NOT NULL,
	`default_template_id` integer,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`deleted` integer DEFAULT false NOT NULL,
	`deleted_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`default_template_id`) REFERENCES `finding_templates`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `perspectives_deleted_sort_order_idx` ON `perspectives` (`deleted`,`sort_order`);