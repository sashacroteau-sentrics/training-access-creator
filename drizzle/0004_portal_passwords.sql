CREATE TABLE `portal_auth_attempts` (
	`bucket` text PRIMARY KEY NOT NULL,
	`expires` integer NOT NULL,
	`attempts` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `portal_attempts_expiry` ON `portal_auth_attempts` (`expires`);--> statement-breakpoint
CREATE TABLE `portal_passwords` (
	`email` text PRIMARY KEY NOT NULL,
	`staff_email` text,
	`principal` text NOT NULL,
	`verifier` text NOT NULL,
	`revision` text NOT NULL,
	`temporary_until` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`staff_email`) REFERENCES `portal_access`(`email`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "credential_staff_email" CHECK("portal_passwords"."staff_email" IS NULL OR "portal_passwords"."staff_email" = "portal_passwords"."email")
);
--> statement-breakpoint
CREATE TABLE `portal_sessions` (
	`digest` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`revision` text NOT NULL,
	`expires` integer NOT NULL,
	FOREIGN KEY (`email`) REFERENCES `portal_passwords`(`email`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `portal_sessions_account` ON `portal_sessions` (`email`);--> statement-breakpoint
CREATE INDEX `portal_sessions_expiry` ON `portal_sessions` (`expires`);