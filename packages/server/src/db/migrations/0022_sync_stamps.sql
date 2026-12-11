CREATE TABLE `sync_stamps` (
	`kind` text PRIMARY KEY NOT NULL,
	`n` integer DEFAULT 0 NOT NULL,
	`seen` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
-- 同期の API の出力に影響する表が変わったら、該当する種類の数を増やす。
-- seen = 1 の行だけを更新するので、同期の API が数を読むまでの 2 回目以降の変更は書き込みにならない
INSERT INTO `sync_stamps` (`kind`) VALUES ('endpoints'), ('flows'), ('test-items'), ('roles'), ('authz-cells'), ('credentials'), ('scan-runs'), ('perspectives'), ('attributes'), ('templates'), ('users');
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_endpoints_insert` AFTER INSERT ON `endpoints` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'endpoints' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_endpoints_update` AFTER UPDATE ON `endpoints` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'endpoints' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_endpoints_delete` AFTER DELETE ON `endpoints` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'endpoints' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_authz_split_endpoints_insert` AFTER INSERT ON `authz_split_endpoints` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'endpoints' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_authz_split_endpoints_update` AFTER UPDATE ON `authz_split_endpoints` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'endpoints' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_authz_split_endpoints_delete` AFTER DELETE ON `authz_split_endpoints` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'endpoints' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_flows_insert` AFTER INSERT ON `flows` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'flows' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_flows_update` AFTER UPDATE ON `flows` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'flows' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_flows_delete` AFTER DELETE ON `flows` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'flows' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_flow_steps_insert` AFTER INSERT ON `flow_steps` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'flows' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_flow_steps_update` AFTER UPDATE ON `flow_steps` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'flows' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_flow_steps_delete` AFTER DELETE ON `flow_steps` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'flows' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_test_items_insert` AFTER INSERT ON `test_items` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'test-items' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_test_items_update` AFTER UPDATE ON `test_items` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'test-items' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_test_items_delete` AFTER DELETE ON `test_items` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'test-items' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_domain_roles_insert` AFTER INSERT ON `domain_roles` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'roles' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_domain_roles_update` AFTER UPDATE ON `domain_roles` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'roles' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_domain_roles_delete` AFTER DELETE ON `domain_roles` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'roles' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_authz_cells_insert` AFTER INSERT ON `authz_cells` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'authz-cells' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_authz_cells_update` AFTER UPDATE ON `authz_cells` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'authz-cells' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_authz_cells_delete` AFTER DELETE ON `authz_cells` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'authz-cells' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_domain_credentials_insert` AFTER INSERT ON `domain_credentials` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'credentials' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_domain_credentials_update` AFTER UPDATE ON `domain_credentials` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'credentials' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_domain_credentials_delete` AFTER DELETE ON `domain_credentials` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'credentials' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_domain_credential_users_insert` AFTER INSERT ON `domain_credential_users` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'credentials' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_domain_credential_users_update` AFTER UPDATE ON `domain_credential_users` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'credentials' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_domain_credential_users_delete` AFTER DELETE ON `domain_credential_users` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'credentials' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_scan_runs_insert` AFTER INSERT ON `scan_runs` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'scan-runs' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_scan_runs_update` AFTER UPDATE ON `scan_runs` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'scan-runs' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_scan_runs_delete` AFTER DELETE ON `scan_runs` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'scan-runs' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_scan_run_endpoints_insert` AFTER INSERT ON `scan_run_endpoints` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'scan-runs' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_scan_run_endpoints_update` AFTER UPDATE ON `scan_run_endpoints` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'scan-runs' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_scan_run_endpoints_delete` AFTER DELETE ON `scan_run_endpoints` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'scan-runs' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_scan_run_files_insert` AFTER INSERT ON `scan_run_files` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'scan-runs' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_scan_run_files_update` AFTER UPDATE ON `scan_run_files` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'scan-runs' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_scan_run_files_delete` AFTER DELETE ON `scan_run_files` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'scan-runs' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_perspectives_insert` AFTER INSERT ON `perspectives` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'perspectives' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_perspectives_update` AFTER UPDATE ON `perspectives` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'perspectives' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_perspectives_delete` AFTER DELETE ON `perspectives` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'perspectives' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_attributes_insert` AFTER INSERT ON `attributes` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'attributes' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_attributes_update` AFTER UPDATE ON `attributes` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'attributes' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_attributes_delete` AFTER DELETE ON `attributes` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'attributes' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_users_insert` AFTER INSERT ON `users` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'users' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_users_update` AFTER UPDATE ON `users` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'users' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_users_delete` AFTER DELETE ON `users` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'users' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_finding_templates_delete` AFTER DELETE ON `finding_templates` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` = 'templates' AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_endpoints_deleted` AFTER UPDATE OF `deleted` ON `endpoints` WHEN OLD.`deleted` <> NEW.`deleted` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` IN ('test-items', 'authz-cells') AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_flows_deleted` AFTER UPDATE OF `deleted` ON `flows` WHEN OLD.`deleted` <> NEW.`deleted` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` IN ('test-items') AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_domain_roles_deleted` AFTER UPDATE OF `deleted` ON `domain_roles` WHEN OLD.`deleted` <> NEW.`deleted` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` IN ('authz-cells') AND `seen` = 1; END;
--> statement-breakpoint
CREATE TRIGGER `sync_stamp_domains_deleted` AFTER UPDATE OF `deleted` ON `domains` WHEN OLD.`deleted` <> NEW.`deleted` BEGIN UPDATE `sync_stamps` SET `n` = `n` + 1, `seen` = 0 WHERE `kind` NOT IN ('templates', 'users') AND `seen` = 1; END;
