CREATE TABLE `managers` (
	`email` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE `requests` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`active` text,
	`status` text NOT NULL,
	`payload` text NOT NULL,
	`author` text NOT NULL,
	`created` integer NOT NULL,
	`lock` text,
	`expires` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `requests_active_unique` ON `requests` (`active`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
