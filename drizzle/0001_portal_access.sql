ALTER TABLE managers RENAME TO portal_access;
--> statement-breakpoint
ALTER TABLE portal_access ADD COLUMN role TEXT DEFAULT 'team_member' NOT NULL
  CONSTRAINT portal_access_role CHECK (role IN ('team_member', 'manager'));
--> statement-breakpoint
UPDATE portal_access SET role = 'manager';
