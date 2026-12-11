CREATE TABLE `finding_test_items` (
	`finding_id` integer NOT NULL,
	`test_item_id` integer NOT NULL,
	PRIMARY KEY(`finding_id`, `test_item_id`),
	FOREIGN KEY (`finding_id`) REFERENCES `findings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`test_item_id`) REFERENCES `test_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `finding_test_items_test_item_id_idx` ON `finding_test_items` (`test_item_id`);--> statement-breakpoint
-- 今までの紐づけ（同じ診断観点で、エンドポイントがロールの無い発生箇所にあるテスト項目）を移す。
-- ロール付きの発生箇所（認可のセル）だけで紐づいていたテスト項目は移さない
INSERT INTO `finding_test_items` (`finding_id`, `test_item_id`)
SELECT DISTINCT f.`id`, t.`id`
FROM `findings` f
JOIN `finding_locations` l ON l.`finding_id` = f.`id`
JOIN `test_items` t ON t.`domain_id` = f.`domain_id` AND t.`endpoint_id` = l.`endpoint_id` AND t.`perspective_id` = f.`perspective_id`
WHERE f.`perspective_id` IS NOT NULL AND l.`role_id` IS NULL;--> statement-breakpoint
-- drizzle-kit は findings.perspective_id を削除するために findings を作り直す SQL を出力するが、手で削除した。
-- SQLite は外部キーの列を DROP COLUMN できず、D1 はマイグレーションの中で外部キーを止められないため、
-- 作り直すと finding_locations などが CASCADE で消える。列は使わずに残し、index だけ削除する
-- （スナップショットとスキーマには列が無いので、次の generate で差分は出ない）
DROP INDEX `findings_domain_id_perspective_id_idx`;--> statement-breakpoint
-- drizzle-kit は ALTER TABLE ADD の外部キーに ON DELETE を出力しないため手で追記した（スキーマとスナップショットは cascade）
ALTER TABLE `perspectives` ADD `domain_id` integer REFERENCES domains(id) ON DELETE cascade;--> statement-breakpoint
CREATE INDEX `perspectives_domain_id_deleted_sort_order_idx` ON `perspectives` (`domain_id`,`deleted`,`sort_order`);
