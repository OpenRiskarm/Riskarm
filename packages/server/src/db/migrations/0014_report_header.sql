ALTER TABLE `settings` ADD `report_header_logo` text;--> statement-breakpoint
ALTER TABLE `settings` ADD `report_header_logo_x` real DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `report_header_logo_y` real DEFAULT 20 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `report_header_logo_height` real DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `report_header_color_start` text DEFAULT '#0D0F1C' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `report_header_color_end` text DEFAULT '#293056' NOT NULL;