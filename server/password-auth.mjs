import {createHash, createHmac, randomBytes, scrypt, timingSafeEqual} from "node:crypto";
import {fail, normalize} from "./lms.mjs";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const PASSWORD_SCHEME = "scrypt-16384-8-5";
const DUMMY_VERIFIER = PASSWORD_SCHEME + ":" + "00".repeat(16) + ":" + "00".repeat(32);
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const hash = value => createHash("sha256").update(value).digest("hex");
const nonce = size => randomBytes(size).toString("base64url");
const statement = (db,sql,...args) => db.prepare(sql).bind(...args);

function database(env) {
  if (!env.DB) fail("The account service is unavailable.",503);
  return env.DB.withSession?.("first-primary") ?? env.DB;
}

function accountEmail(value) {
  if (typeof value!=="string" || value.length>254) return "";
  const email=normalize(value);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

function allowedPassword(value) {
  if (typeof value!=="string" || value.length>256 || Array.from(value).length>128 || Array.from(value).length<15) {
    fail("Use a password between 15 and 128 characters.");
  }
}
function derive(password,salt) {
  return new Promise((resolve,reject) => scrypt(password,salt,32,{N:16384,r:8,p:5,maxmem:32*1024*1024},
    (err,key)=>err?reject(err):resolve(key)));
}
async function verifier(password) {
  const salt=randomBytes(16);
  const key=await derive(password,salt);
  return PASSWORD_SCHEME+":"+salt.toString("hex")+":"+key.toString("hex");
}
async function matchesPassword(password,saved) {
  const [scheme,salt,key]=saved.split(":");
  if (scheme!==PASSWORD_SCHEME || !/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{64}$/.test(key)) return false;
  return timingSafeEqual(await derive(password,Buffer.from(salt,"hex")),Buffer.from(key,"hex"));
}
function rejectedLogin() {fail("The email or password is incorrect, or the temporary password has expired.",401);}
function signedOut() {fail("Sign in to open the staff portal.",401);}

// Counters are reserved before hashing. The guarded UPSERT also caps parallel attempts.
async function reserveAttempt(db,bucket,limit,now) {
  const saved=await statement(db,`INSERT INTO portal_auth_attempts(bucket,expires,attempts) VALUES (?,?,1)
    ON CONFLICT(bucket) DO UPDATE SET
      expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END,
      attempts=CASE WHEN expires<=? THEN 1 ELSE attempts+1 END
    WHERE expires<=? OR attempts<? RETURNING attempts`,bucket,now+10*MINUTE,now,now,now,limit).first();
  if (!saved) fail("Too many attempts. Try again in ten minutes.",429);
}
async function throttle(db,email,clientIp) {
  const now=Date.now();
  await statement(db,"DELETE FROM portal_auth_attempts WHERE expires<=?",now).run();
  if (clientIp) await reserveAttempt(db,"ip:"+hash(clientIp),60,now);
  else await reserveAttempt(db,"all",240,now);
  await reserveAttempt(db,"email:"+hash(email),10,now);
}

const roleSQL = "CASE WHEN c.staff_email IS NULL AND c.email=? THEN 'admin' ELSE a.role END";
const accountJoin = "FROM portal_passwords c LEFT JOIN portal_access a ON a.email=c.staff_email";
const activeRole = role => ["admin","manager","team_member"].includes(role);
async function sessionRow(db,owner,token) {
  if (typeof token!=="string" || !TOKEN_PATTERN.test(token)) return null;
  const now=Date.now();
  const row=await statement(db,`SELECT c.*, ${roleSQL} AS role ${accountJoin}
    JOIN portal_sessions s ON s.email=c.email AND s.revision=c.revision
    WHERE s.digest=? AND s.expires>? AND (c.temporary_until=0 OR c.temporary_until>?)`,owner,hash(token),now,now).first();
  return row && activeRole(row.role) ? row : null;
}
function profile(row) {
  return {email:row.email,role:row.role,needsPasswordChange:Boolean(row.temporary_until)};
}
export async function resolvePasswordSession(env,token) {
  if (!token) return null;
  const row=await sessionRow(database(env),accountEmail(env.PORTAL_OWNER_EMAIL),token);
  return row ? {...profile(row),userId:row.principal} : null;
}
function newSession(db,email,revision,owner,temporaryUntil=0) {
  const now=Date.now();
  const lifetime=temporaryUntil ? Math.min(15*MINUTE,temporaryUntil-now) : 12*HOUR;
  const maxAge=Math.floor(lifetime/1000);
  if (maxAge<=0) rejectedLogin();
  const token=nonce(32);
  const insert=statement(db,`INSERT INTO portal_sessions(digest,email,revision,expires)
    SELECT ?,c.email,c.revision,? ${accountJoin}
    WHERE c.email=? AND c.revision=? AND (${roleSQL}) IN ('admin','manager','team_member')
      AND (c.temporary_until=0 OR c.temporary_until>?)`,hash(token),now+maxAge*1000,email,revision,owner,now);
  return {insert,token,maxAge};
}
// Only the server and the live, unused invitation nonce together reproduce the issued password.
function invitationPassword(master,email,seed) {
  if (!master || !seed) return null;
  const key=Buffer.from(master,"base64");
  if (key.length!==32) return null;
  const invitationKey=createHmac("sha256",key).update("Sentrics portal: temporary invitation key v1").digest();
  return createHmac("sha256",invitationKey).update(JSON.stringify([email,seed]))
    .digest().subarray(0,18).toString("base64url");
}
function recordSignIn(db,token) {
  return statement(db,`INSERT INTO portal_account_activity(email,last_sign_in)
    SELECT email,? FROM portal_sessions WHERE digest=?
    ON CONFLICT(email) DO UPDATE SET last_sign_in=MAX(COALESCE(last_sign_in,0),excluded.last_sign_in),
    invitation_nonce=NULL`,Date.now(),hash(token));
}
export async function recordWorkspaceAccess(env,token) {
  const db=database(env),now=Date.now();
  await statement(db,`INSERT INTO portal_account_activity(email,last_workspace_access)
    SELECT c.email,? FROM portal_sessions s JOIN portal_passwords c ON c.email=s.email AND c.revision=s.revision
    WHERE s.digest=? AND s.expires>? AND c.temporary_until=0
    ON CONFLICT(email) DO UPDATE SET last_workspace_access=MAX(COALESCE(last_workspace_access,0),excluded.last_workspace_access)`,now,hash(token),now).run();
}
async function staffActivity(db) {
  await statement(db,`UPDATE portal_account_activity SET invitation_nonce=NULL WHERE invitation_nonce IS NOT NULL
    AND email IN (SELECT email FROM portal_passwords WHERE temporary_until<=?)`,Date.now()).run();
  const rows=await db.prepare(`SELECT c.email,c.temporary_until AS temporaryUntil,
    a.last_sign_in AS lastSignIn,a.last_workspace_access AS lastWorkspaceAccess,
    EXISTS(SELECT 1 FROM portal_sessions s WHERE s.email=c.email) AS hasSession
    FROM portal_passwords c LEFT JOIN portal_account_activity a ON a.email=c.email`).all();
  return {data:rows.results};
}
async function copyDetails(db,master,emailValue) {
  const email=accountEmail(emailValue);
  const query=statement(db,`SELECT a.email,c.revision,c.verifier,c.temporary_until,n.invitation_nonce
    FROM portal_access a LEFT JOIN portal_passwords c ON c.staff_email=a.email
    LEFT JOIN portal_account_activity n ON n.email=c.email WHERE a.email=?`,email);
  const row=await query.first();
  if (!row) fail("This person no longer has staff access. Refresh User access.",404);
  const expiresAt=row.temporary_until??null;
  const details={email,expiresAt,temporaryPassword:null};
  if (!expiresAt || expiresAt<=Date.now()) return {data:details};
  const candidate=invitationPassword(master,email,row.invitation_nonce);
  if (!candidate || !await matchesPassword(candidate,row.verifier)) return {data:details};
  const current=await query.first();
  if (!current || current.revision!==row.revision || current.invitation_nonce!==row.invitation_nonce || current.temporary_until<=Date.now()) {
    fail("This account changed. Copy its sign-in details again.",409);
  }
  return {data:{...details,temporaryPassword:candidate}};
}
async function login(db,owner,input,ctx) {
  const email=accountEmail(input.email);
  if (!email || typeof input.password!=="string" || !input.password || input.password.length>256) rejectedLogin();
  await throttle(db,email,ctx.clientIp);
  const row=await statement(db,`SELECT c.*, ${roleSQL} AS role ${accountJoin} WHERE c.email=?`,owner,email).first();
  const valid=await matchesPassword(input.password,row?.verifier ?? DUMMY_VERIFIER);
  if (!valid || !row || !activeRole(row.role)) rejectedLogin();
  const session=newSession(db,email,row.revision,owner,row.temporary_until);
  const operations=[
    session.insert,
    recordSignIn(db,session.token),
    statement(db,"DELETE FROM portal_sessions WHERE expires<=?",Date.now()),
    statement(db,"UPDATE portal_auth_attempts SET attempts=MAX(0,attempts-1) WHERE bucket=?","email:"+hash(email))
  ];
  // A prior hosted ID is accepted only when supplied by the server's verified identity provider.
  const previous=ctx.trustedIdentity;
  if (previous?.userId && accountEmail(previous.email)===email && previous.userId!==row.principal) {
    operations.push(statement(db,`UPDATE requests SET author=? WHERE author=?
      AND EXISTS (SELECT 1 FROM portal_sessions WHERE digest=?)`,row.principal,previous.userId,hash(session.token)));
  }
  const [result]=await db.batch(operations);
  if (!result.meta.changes) rejectedLogin();
  return {data:profile(row),token:session.token,maxAge:session.maxAge};
}
async function ownerStatus(db,owner,identity) {
  const initialized=Boolean(owner && await statement(db,"SELECT 1 AS present FROM portal_passwords WHERE email=?",owner).first());
  if (initialized || !owner) return {available:false,requiresVerification:false};
  return identity?.userId && accountEmail(identity.email)===owner
    ? {available:true,requiresVerification:false,email:owner}
    : {available:false,requiresVerification:true};
}
async function setupOwner(db,owner,input,ctx) {
  if (!(await ownerStatus(db,owner,ctx.trustedOwner)).available) fail("Administrator setup is unavailable.",403);
  allowedPassword(input.newPassword);
  const revision=nonce(16), saved=await verifier(input.newPassword);
  const session=newSession(db,owner,revision,owner);
  const [,created]=await db.batch([
    statement(db,`INSERT INTO portal_passwords(email,staff_email,principal,verifier,revision,temporary_until)
      VALUES(?,NULL,?,?,?,0) ON CONFLICT(email) DO NOTHING`,owner,ctx.trustedOwner.userId,saved,revision),
    session.insert,
    recordSignIn(db,session.token)
  ]);
  if (!created.meta.changes) fail("The administrator password is already set. Sign in.",409);
  return {data:{email:owner,role:"admin",needsPasswordChange:false},token:session.token,maxAge:session.maxAge};
}
async function issue(db,owner,input,ctx,master) {
  const email=accountEmail(input.email);
  if (!email || email===owner) fail("Choose an approved staff account.");
  const target=await statement(db,`SELECT a.email,c.revision FROM portal_access a
    LEFT JOIN portal_passwords c ON c.email=a.email WHERE a.email=?`,email).first();
  if (!target) fail("Grant portal access to this person first.",404);
  const seed=nonce(24);
  const shareable=invitationPassword(master,email,seed);
  const temporaryPassword=shareable??nonce(18), saved=await verifier(temporaryPassword);
  const revision=nonce(16), now=Date.now();
  // Recheck the administrator's current session and target's previous revision in the write.
  const issued=statement(db,`INSERT INTO portal_passwords(email,staff_email,principal,verifier,revision,temporary_until)
    SELECT a.email,a.email,a.email,?,?,? FROM portal_access a
    WHERE a.email=? AND COALESCE((SELECT revision FROM portal_passwords WHERE email=a.email),'')=?
    AND EXISTS(SELECT 1 FROM portal_sessions s JOIN portal_passwords c ON c.email=s.email AND c.revision=s.revision
      WHERE s.digest=? AND c.email=? AND c.staff_email IS NULL AND c.temporary_until=0 AND s.expires>?)
    ON CONFLICT(email) DO UPDATE SET verifier=excluded.verifier, revision=excluded.revision,
      temporary_until=excluded.temporary_until`,saved,revision,now+24*HOUR,email,target.revision??"",hash(ctx.token),owner,now);
  const updated="EXISTS (SELECT 1 FROM portal_passwords WHERE email=? AND revision=?)";
  const [result]=await db.batch([
    issued,
    statement(db,`INSERT INTO portal_account_activity(email,invitation_nonce)
      SELECT email,? FROM portal_passwords WHERE email=? AND revision=?
      ON CONFLICT(email) DO UPDATE SET invitation_nonce=excluded.invitation_nonce`,shareable?seed:null,email,revision),
    statement(db,"DELETE FROM portal_sessions WHERE email=? AND revision<>? AND "+updated,email,revision,email,revision),
    statement(db,"DELETE FROM portal_auth_attempts WHERE bucket=? AND "+updated,"email:"+hash(email),email,revision)
  ]);
  if (!result.meta.changes) fail("Account access changed. Refresh and try again.",409);
  return {data:{email,temporaryPassword,expiresAt:now+24*HOUR}};
}
async function change(db,owner,input,ctx,row) {
  allowedPassword(input.newPassword);
  if (typeof input.currentPassword!=="string" || input.currentPassword.length>256) fail("Enter the current password.");
  await throttle(db,row.email,ctx.clientIp);
  if (!await matchesPassword(input.currentPassword,row.verifier)) fail("The current password is incorrect.",400);
  if (input.currentPassword===input.newPassword) fail("Choose a different new password.");
  const saved=await verifier(input.newPassword), revision=nonce(16), now=Date.now();
  const session=newSession(db,row.email,revision,owner);
  const [updated,created]=await db.batch([
    statement(db,`UPDATE portal_passwords SET verifier=?, revision=?, temporary_until=0
      WHERE email=? AND revision=? AND (temporary_until=0 OR temporary_until>?)
      AND EXISTS(SELECT 1 FROM portal_sessions WHERE digest=? AND email=? AND revision=? AND expires>?)`,
      saved,revision,row.email,row.revision,now,hash(ctx.token),row.email,row.revision,now),
    session.insert,
    statement(db,`DELETE FROM portal_sessions WHERE email=? AND revision=? AND EXISTS
      (SELECT 1 FROM portal_passwords WHERE email=? AND revision=?)`,row.email,row.revision,row.email,revision)
  ]);
  if (!updated.meta.changes || !created.meta.changes) fail("This account changed. Sign in again.",401);
  return {data:{...profile(row),needsPasswordChange:false},token:session.token,maxAge:session.maxAge};
}
export async function handlePasswordAction(env,input,ctx={}) {
  const db=database(env),owner=accountEmail(env.PORTAL_OWNER_EMAIL);
  switch (input.action) {
    case "authOwnerStatus": return {data:await ownerStatus(db,owner,ctx.trustedOwner)};
    case "authOwnerSetup": return setupOwner(db,owner,input,ctx);
    case "authLogin": return login(db,owner,input,ctx);
    case "authLogout":
      if (typeof ctx.token==="string" && TOKEN_PATTERN.test(ctx.token)) {
        await statement(db,"DELETE FROM portal_sessions WHERE digest=?",hash(ctx.token)).run();
      }
      return {data:{},token:null,maxAge:0};
    case "authProfile":
    case "authIssue":
    case "authStaffActivity":
    case "authCopyDetails":
    case "authChange": {
      const account=await sessionRow(db,owner,ctx.token);
      if (!account) signedOut();
      if (input.action==="authProfile") return {data:profile(account)};
      if (input.action==="authChange") return change(db,owner,input,ctx,account);
      if (account.role!=="admin" || account.temporary_until) fail("Administrator access required.",403);
      if (input.action==="authStaffActivity") return staffActivity(db);
      if (input.action==="authCopyDetails") return copyDetails(db,env.LMS_VAULT_KEY,input.email);
      return issue(db,owner,input,ctx,env.LMS_VAULT_KEY);
    }
    default: fail("Unknown account action.",400);
  }
}
