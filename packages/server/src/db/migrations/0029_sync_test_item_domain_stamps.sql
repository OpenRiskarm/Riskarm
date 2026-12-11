CREATE TABLE `sync_test_item_stamps` (
	`domain_id` integer PRIMARY KEY NOT NULL,
	`n` integer DEFAULT 0 NOT NULL,
	`seen` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- 同期の API の診断項目の出力が変わったら、そのドメインの数を増やす。seen の扱いは 0022 の sync_stamps と同じ。
-- 0022 の診断項目の数は、ドメインごとの数を読まない同期 CLI のために残す
INSERT INTO `sync_test_item_stamps` (`domain_id`) SELECT `id` FROM `domains`;
--> statement-breakpoint
CREATE TRIGGER `sync_test_item_stamp_domains_insert` AFTER INSERT ON `domains` BEGIN INSERT INTO `sync_test_item_stamps` (`domain_id`) VALUES (NEW.`id`); END;
--> statement-breakpoint
CREATE TRIGGER `sync_test_item_stamp_test_items_insert` AFTER INSERT ON `test_items` BEGIN UPDATE `sync_test_item_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `domain_id` = NEW.`domain_id` AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_test_item_stamp_test_items_update` AFTER UPDATE ON `test_items` BEGIN UPDATE `sync_test_item_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `domain_id` IN (OLD.`domain_id`, NEW.`domain_id`) AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_test_item_stamp_test_items_delete` AFTER DELETE ON `test_items` BEGIN UPDATE `sync_test_item_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `domain_id` = OLD.`domain_id` AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_test_item_stamp_endpoints_deleted` AFTER UPDATE OF `deleted` ON `endpoints` WHEN OLD.`deleted` <> NEW.`deleted` BEGIN UPDATE `sync_test_item_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `domain_id` = NEW.`domain_id` AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_test_item_stamp_flows_deleted` AFTER UPDATE OF `deleted` ON `flows` WHEN OLD.`deleted` <> NEW.`deleted` BEGIN UPDATE `sync_test_item_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `domain_id` = NEW.`domain_id` AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_test_item_stamp_domains_deleted` AFTER UPDATE OF `deleted` ON `domains` WHEN OLD.`deleted` <> NEW.`deleted` BEGIN UPDATE `sync_test_item_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `domain_id` = NEW.`id` AND `seen` = 1; END;
