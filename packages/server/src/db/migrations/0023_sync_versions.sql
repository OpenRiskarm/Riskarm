ALTER TABLE `attributes` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `authz_cells` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `domain_roles` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `domain_credentials` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `perspectives` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
-- 同期の API の出力に version が加わるので、次の取得ですべての種類を読み直させる
UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0;
