CREATE TABLE `attributes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `attributes_name_unique` ON `attributes` ("name" COLLATE NOCASE);--> statement-breakpoint
ALTER TABLE `domains` ADD `attribute_ids` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `finding_templates` ADD `category` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `finding_templates` ADD `attribute_ids` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `perspectives` ADD `attribute_ids` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
-- 初期の属性と、既存のテンプレートの分類（既定のテンプレートとして紐付く診断観点の分類）。updated_at は変えない
INSERT INTO `attributes` (`name`, `created_at`, `updated_at`) VALUES
	('AWS', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	('CDN・リバースプロキシ', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	('クラウドストレージ', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	('GraphQL', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	('LLM', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	('XML', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	('ファイルアップロード', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	('利用者へのサブドメインの提供', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
--> statement-breakpoint
UPDATE `finding_templates` SET `category` = (
	SELECT `p`.`category` FROM `perspectives` `p`
	WHERE `p`.`default_template_id` = `finding_templates`.`id` AND `p`.`deleted` = 0
	ORDER BY `p`.`sort_order`, `p`.`id` LIMIT 1
)
WHERE EXISTS (
	SELECT 1 FROM `perspectives` `p`
	WHERE `p`.`default_template_id` = `finding_templates`.`id` AND `p`.`deleted` = 0
);
