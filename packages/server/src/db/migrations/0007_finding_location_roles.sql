ALTER TABLE `finding_locations` ADD `role_id` integer REFERENCES domain_roles(id);--> statement-breakpoint
CREATE INDEX `finding_locations_role_id_idx` ON `finding_locations` (`role_id`);