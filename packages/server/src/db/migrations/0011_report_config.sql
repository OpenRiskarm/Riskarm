ALTER TABLE `domains` ADD `report_layout` text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE `domains` ADD `report_author` text;--> statement-breakpoint
ALTER TABLE `domains` ADD `report_sections` text;--> statement-breakpoint
ALTER TABLE `settings` ADD `report_author` text DEFAULT '' NOT NULL;