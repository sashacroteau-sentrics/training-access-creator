import {fail} from "./lms.mjs";
import {handlePortal} from "./portal.mjs";
import {handlePasswordAction, recordWorkspaceAccess, resolvePasswordSession} from "./password-auth.mjs";

const authActions = new Set([
  "authProfile", "authLogin", "authLogout", "authChange", "authIssue", "authStaffActivity", "authCopyDetails", "authOwnerStatus", "authOwnerSetup"
]);

const cookieName = secure => secure ? "__Host-sentrics_session" : "sentrics_local_session";

export function readSessionCookie(header, secure = true) {
  const name = cookieName(secure) + "=";
  const matches = String(header ?? "").split(";").map(value => value.trim()).filter(value => value.startsWith(name));
  return matches.length === 1 ? matches[0].slice(name.length) : "";
}

export function sessionCookie(token, maxAge, secure = true) {
  const value = token ?? "";
  if (value && !/^[A-Za-z0-9_-]{32,160}$/.test(value)) throw Error("Invalid session token.");
  const seconds = value ? Math.trunc(maxAge) : 0;
  if (!Number.isSafeInteger(seconds) || (value && seconds <= 0)) throw Error("Invalid session lifetime.");
  return cookieName(secure) + "=" + value + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + seconds + (secure ? "; Secure" : "");
}

/** @param {any} env @param {any} input @param {any} context
 * @returns {Promise<{data:any,token?:string|null,maxAge?:number}>} */
export async function handleBrowserPortal(env, input, context) {
  if (!input || typeof input !== "object" || Array.isArray(input) || typeof input.action !== "string") {
    fail("Choose a portal action.", 400);
  }
  if (authActions.has(input.action)) return handlePasswordAction(env, input, context);
  const session = await resolvePasswordSession(env, context.token);
  if (!session) fail("Sign in to open the staff portal.", 401);
  if (session.needsPasswordChange) fail("Set a personal password before opening the workspace.", 403);
  const data=await handlePortal(env, session, input, context.previewLms ?? null);
  if (input.action==="state") await recordWorkspaceAccess(env,context.token);
  return {data};
}
