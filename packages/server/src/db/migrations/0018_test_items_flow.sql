-- drizzle-kit が出力した SQL を手で書き換えた。
-- D1 はマイグレーションの中で外部キーを止められない（PRAGMA foreign_keys=OFF が効かない）ため、
-- そのまま DROP TABLE test_items を実行すると finding_test_items の行が CASCADE で消える。
-- 新しい finding_test_items を先に作っても、test_items の DROP で同じく消える。
-- そこで紐づけを外部キーの無い表に退避し、finding_test_items を消してから test_items を作り直して戻す。
-- また drizzle-kit は新しい列 flow_id を古い表から SELECT し、CHECK の列を作り直し中の表名で修飾するので、
-- flow_id は NULL で埋め、CHECK の列は修飾しない
CREATE TABLE `__new_test_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`domain_id` integer NOT NULL,
	`endpoint_id` integer,
	`flow_id` integer,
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
	FOREIGN KEY (`flow_id`) REFERENCES `flows`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`perspective_id`) REFERENCES `perspectives`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`assignee_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "test_items_target_check" CHECK((`endpoint_id` IS NULL) <> (`flow_id` IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_test_items`("id", "domain_id", "endpoint_id", "flow_id", "perspective_id", "progress", "result", "assignee_user_id", "note", "version", "deleted", "deleted_at", "created_at", "updated_at") SELECT "id", "domain_id", "endpoint_id", NULL, "perspective_id", "progress", "result", "assignee_user_id", "note", "version", "deleted", "deleted_at", "created_at", "updated_at" FROM `test_items`;--> statement-breakpoint
CREATE TABLE `__finding_test_items_backup` (
	`finding_id` integer NOT NULL,
	`test_item_id` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `__finding_test_items_backup` (`finding_id`, `test_item_id`) SELECT `finding_id`, `test_item_id` FROM `finding_test_items`;--> statement-breakpoint
DROP TABLE `finding_test_items`;--> statement-breakpoint
DROP TABLE `test_items`;--> statement-breakpoint
ALTER TABLE `__new_test_items` RENAME TO `test_items`;--> statement-breakpoint
CREATE TABLE `finding_test_items` (
	`finding_id` integer NOT NULL,
	`test_item_id` integer NOT NULL,
	PRIMARY KEY(`finding_id`, `test_item_id`),
	FOREIGN KEY (`finding_id`) REFERENCES `findings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`test_item_id`) REFERENCES `test_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `finding_test_items_test_item_id_idx` ON `finding_test_items` (`test_item_id`);--> statement-breakpoint
INSERT INTO `finding_test_items` (`finding_id`, `test_item_id`) SELECT `finding_id`, `test_item_id` FROM `__finding_test_items_backup`;--> statement-breakpoint
DROP TABLE `__finding_test_items_backup`;--> statement-breakpoint
CREATE UNIQUE INDEX `test_items_endpoint_perspective_uq` ON `test_items` (`endpoint_id`,`perspective_id`) WHERE `endpoint_id` IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `test_items_flow_perspective_uq` ON `test_items` (`flow_id`,`perspective_id`) WHERE `flow_id` IS NOT NULL;--> statement-breakpoint
CREATE INDEX `test_items_domain_id_deleted_perspective_id_idx` ON `test_items` (`domain_id`,`deleted`,`perspective_id`);--> statement-breakpoint
CREATE INDEX `test_items_assignee_user_id_deleted_idx` ON `test_items` (`assignee_user_id`,`deleted`);
