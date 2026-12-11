CREATE TABLE `authz_split_endpoints` (
	`endpoint_id` integer PRIMARY KEY NOT NULL,
	FOREIGN KEY (`endpoint_id`) REFERENCES `endpoints`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
DROP INDEX `finding_locations_role_id_idx`;--> statement-breakpoint
ALTER TABLE `finding_locations` ADD `target` text DEFAULT 'OWN' NOT NULL;--> statement-breakpoint
CREATE INDEX `finding_locations_role_id_endpoint_id_idx` ON `finding_locations` (`role_id`,`endpoint_id`);--> statement-breakpoint
-- drizzle-kit が出力する PRAGMA foreign_keys は D1 のマイグレーションでは効かないので削除した。
-- authz_cells を参照する外部キーは無いので、作り直しても他のテーブルの行は CASCADE で消えない
CREATE TABLE `__new_authz_cells` (
	`endpoint_id` integer NOT NULL,
	`role_id` integer NOT NULL,
	`target` text DEFAULT 'OWN' NOT NULL,
	`expected` text,
	`actual` text DEFAULT 'UNVERIFIED' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`endpoint_id`, `role_id`, `target`),
	FOREIGN KEY (`endpoint_id`) REFERENCES `endpoints`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`role_id`) REFERENCES `domain_roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_authz_cells`("endpoint_id", "role_id", "target", "expected", "actual", "note", "updated_at") SELECT "endpoint_id", "role_id", 'OWN', "expected", "actual", "note", "updated_at" FROM `authz_cells`;--> statement-breakpoint
DROP TABLE `authz_cells`;--> statement-breakpoint
ALTER TABLE `__new_authz_cells` RENAME TO `authz_cells`;
