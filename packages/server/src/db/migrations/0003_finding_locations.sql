CREATE TABLE `finding_locations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`finding_id` integer NOT NULL,
	`endpoint_id` integer NOT NULL,
	`parameter` text DEFAULT '' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`finding_id`) REFERENCES `findings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`endpoint_id`) REFERENCES `endpoints`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `finding_locations_finding_id_sort_order_idx` ON `finding_locations` (`finding_id`,`sort_order`);--> statement-breakpoint
-- 旧形式の発生箇所（URL 文字列）はエンドポイントに対応付けられないため移行せず破棄する
ALTER TABLE `finding_templates` DROP COLUMN `locations`;--> statement-breakpoint
ALTER TABLE `findings` DROP COLUMN `locations`;