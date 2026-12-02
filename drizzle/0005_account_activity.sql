CREATE TABLE `portal_account_activity` (
	`email` text PRIMARY KEY NOT NULL,
	`last_sign_in` integer,
	`last_workspace_access` integer,
	`invitation_nonce` text,
	FOREIGN KEY (`email`) REFERENCES `portal_passwords`(`email`) ON UPDATE no action ON DELETE cascade
);
