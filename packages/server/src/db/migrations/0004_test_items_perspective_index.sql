DROP INDEX `test_items_domain_id_deleted_idx`;--> statement-breakpoint
CREATE INDEX `test_items_domain_id_deleted_perspective_id_idx` ON `test_items` (`domain_id`,`deleted`,`perspective_id`);