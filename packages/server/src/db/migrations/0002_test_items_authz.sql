CREATE TABLE `authz_cells` (
	`endpoint_id` integer NOT NULL,
	`role_id` integer NOT NULL,
	`expected` text,
	`actual` text DEFAULT 'UNVERIFIED' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`endpoint_id`, `role_id`),
	FOREIGN KEY (`endpoint_id`) REFERENCES `endpoints`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`role_id`) REFERENCES `domain_roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `domain_roles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`domain_id` integer NOT NULL,
	`name` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`deleted` integer DEFAULT false NOT NULL,
	`deleted_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `domain_roles_domain_name_active_uq` ON `domain_roles` (`domain_id`,`name`) WHERE "domain_roles"."deleted" = 0;--> statement-breakpoint
CREATE INDEX `domain_roles_domain_id_deleted_sort_order_idx` ON `domain_roles` (`domain_id`,`deleted`,`sort_order`);--> statement-breakpoint
CREATE TABLE `test_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`domain_id` integer NOT NULL,
	`endpoint_id` integer NOT NULL,
	`perspective_id` integer NOT NULL,
	`progress` text DEFAULT 'NOT_STARTED' NOT NULL,
	`result` text DEFAULT 'UNDETERMINED' NOT NULL,
	`assignee_user_id` integer,
	`note` text DEFAULT '' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted` integer DEFAULT false NOT NULL,
	`deleted_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`endpoint_id`) REFERENCES `endpoints`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`perspective_id`) REFERENCES `perspectives`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`assignee_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `test_items_endpoint_perspective_uq` ON `test_items` (`endpoint_id`,`perspective_id`);--> statement-breakpoint
CREATE INDEX `test_items_domain_id_deleted_idx` ON `test_items` (`domain_id`,`deleted`);--> statement-breakpoint
CREATE INDEX `test_items_assignee_user_id_deleted_idx` ON `test_items` (`assignee_user_id`,`deleted`);--> statement-breakpoint
-- drizzle-kit は ALTER TABLE ADD の外部キーに ON DELETE を出力しないため手で追記した（スキーマとスナップショットは set null）
ALTER TABLE `findings` ADD `perspective_id` integer REFERENCES perspectives(id) ON DELETE set null;--> statement-breakpoint
CREATE INDEX `findings_domain_id_perspective_id_idx` ON `findings` (`domain_id`,`perspective_id`);