ALTER TABLE `finding_templates` ADD `deleted` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `finding_templates` ADD `deleted_at` text;--> statement-breakpoint
CREATE TRIGGER `sync_stamp_finding_templates_deleted` AFTER UPDATE OF `deleted` ON `finding_templates` WHEN OLD.`deleted` <> NEW.`deleted` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` IN ('templates', 'perspectives') AND `seen` = 1; END;
