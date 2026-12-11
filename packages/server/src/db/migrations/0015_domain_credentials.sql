CREATE TABLE `domain_credential_users` (
	`credential_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	PRIMARY KEY(`credential_id`, `user_id`),
	FOREIGN KEY (`credential_id`) REFERENCES `domain_credentials`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `domain_credential_users_user_id_idx` ON `domain_credential_users` (`user_id`);--> statement-breakpoint
CREATE TABLE `domain_credentials` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`domain_id` integer NOT NULL,
	`role_id` integer,
	`username` text NOT NULL,
	`password` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`role_id`) REFERENCES `domain_roles`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `domain_credentials_domain_id_idx` ON `domain_credentials` (`domain_id`);--> statement-breakpoint
CREATE INDEX `domain_credentials_role_id_idx` ON `domain_credentials` (`role_id`);