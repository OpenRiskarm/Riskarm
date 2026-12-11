CREATE TABLE `finding_flows` (
	`finding_id` integer NOT NULL,
	`flow_id` integer NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`finding_id`, `flow_id`),
	FOREIGN KEY (`finding_id`) REFERENCES `findings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`flow_id`) REFERENCES `flows`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `finding_flows_flow_id_idx` ON `finding_flows` (`flow_id`);--> statement-breakpoint
CREATE TABLE `flow_steps` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`flow_id` integer NOT NULL,
	`sort_order` integer NOT NULL,
	`content` text DEFAULT '' NOT NULL,
	`endpoint_id` integer,
	`role_id` integer,
	FOREIGN KEY (`flow_id`) REFERENCES `flows`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`endpoint_id`) REFERENCES `endpoints`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`role_id`) REFERENCES `domain_roles`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `flow_steps_flow_id_sort_order_idx` ON `flow_steps` (`flow_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `flow_steps_endpoint_id_idx` ON `flow_steps` (`endpoint_id`);--> statement-breakpoint
CREATE INDEX `flow_steps_role_id_idx` ON `flow_steps` (`role_id`);--> statement-breakpoint
CREATE TABLE `flows` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`domain_id` integer NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted` integer DEFAULT false NOT NULL,
	`deleted_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `flows_domain_id_deleted_idx` ON `flows` (`domain_id`,`deleted`);--> statement-breakpoint
ALTER TABLE `perspectives` ADD `target` text DEFAULT 'ENDPOINT' NOT NULL;