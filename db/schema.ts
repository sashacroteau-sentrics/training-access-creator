import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, check, index } from "drizzle-orm/sqlite-core";

export const settings = sqliteTable("settings", { key: text("key").primaryKey(), value: text("value").notNull() });
export const portalAccess = sqliteTable("portal_access", {
  email: text("email").primaryKey(),
  reportGroups: text("report_groups").notNull().default("{}"),
  role: text("role", {enum: ["team_member", "manager"]}).notNull().default("team_member")
}, table => [check("portal_access_role", sql`${table.role} IN ('team_member','manager')`)]);
export const requests = sqliteTable("requests", {
  id: text("id").primaryKey(), name: text("name").notNull(), active: text("active").unique(),
  status: text("status").notNull(), payload: text("payload").notNull(), author: text("author").notNull(),
  created: integer("created").notNull(), lock: text("lock"), expires: integer("expires").notNull().default(0)
});

export const importedGuides = sqliteTable("imported_guides", {
  gid: integer("gid").primaryKey(),
  name: text("name").notNull(),
  updated: integer("updated").notNull()
});

// The owner is configured outside the staff roster. Every staff credential is removed with its roster entry.
export const portalPasswords = sqliteTable("portal_passwords", {
  email: text("email").primaryKey(),
  staffEmail: text("staff_email").references(() => portalAccess.email, {onDelete: "cascade"}),
  principal: text("principal").notNull(),
  verifier: text("verifier").notNull(),
  revision: text("revision").notNull(),
  temporaryUntil: integer("temporary_until").notNull().default(0)
}, table => [check("credential_staff_email", sql`${table.staffEmail} IS NULL OR ${table.staffEmail} = ${table.email}`)]);

export const portalSessions = sqliteTable("portal_sessions", {
  digest: text("digest").primaryKey(),
  email: text("email").notNull().references(() => portalPasswords.email, {onDelete: "cascade"}),
  revision: text("revision").notNull(),
  expires: integer("expires").notNull()
}, table => [index("portal_sessions_account").on(table.email), index("portal_sessions_expiry").on(table.expires)]);

export const portalAuthAttempts = sqliteTable("portal_auth_attempts", {
  bucket: text("bucket").primaryKey(),
  expires: integer("expires").notNull(),
  attempts: integer("attempts").notNull()
}, table => [index("portal_attempts_expiry").on(table.expires)]);

export const portalAccountActivity = sqliteTable("portal_account_activity", {
  email: text("email").primaryKey().references(() => portalPasswords.email, {onDelete: "cascade"}),
  lastSignIn: integer("last_sign_in"),
  lastWorkspaceAccess: integer("last_workspace_access"),
  invitationNonce: text("invitation_nonce")
});
