CREATE TABLE `revisions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` integer NOT NULL,
	`version` integer NOT NULL,
	`full` integer NOT NULL,
	`data` text NOT NULL,
	`changed_fields` text NOT NULL,
	`user_id` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `revisions_entity_version_unique` ON `revisions` (`entity_type`,`entity_id`,`version`);--> statement-breakpoint
CREATE INDEX `revisions_entity_full_version_idx` ON `revisions` (`entity_type`,`entity_id`,`version`) WHERE "revisions"."full" = 1;--> statement-breakpoint
CREATE INDEX `revisions_user_id_idx` ON `revisions` (`user_id`);--> statement-breakpoint
ALTER TABLE `domains` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `finding_templates` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
-- 既にあるドメインとテンプレートは、これまでの更新を記録していない。版 2 から始め、最も古い版を作成時の内容として示さない
UPDATE `domains` SET `version` = 2;--> statement-breakpoint
UPDATE `finding_templates` SET `version` = 2;
