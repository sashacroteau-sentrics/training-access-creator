import {fail,normalize} from "./lms.mjs";

export async function changeAccess(db,actor,ownerEmail,input) {
  const admin=actor.role==="admin";
  if(!admin && actor.role!=="manager")fail("Manager access required.",403);
  const email=normalize(input.email);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)fail("Enter a valid sign-in email.");
  if(email===ownerEmail || email===actor.email)fail("Choose another portal user.",403);

  const {previous,role}=input;
  const allowed=[null,"team_member","manager"];
  if(!allowed.includes(previous)||!allowed.includes(role)||previous===role)fail("Choose a valid access change.");
  if(!admin && (previous==="manager"||role==="manager"))fail("Only the administrator assigns or changes manager access.",403);

  // Verify the actor and the target's expected role in the same write.
  const authorized="(?=1 OR EXISTS (SELECT 1 FROM portal_access WHERE email=? AND role='manager'))";
  const actorParams=[Number(admin),actor.email];
  let result;
  if(previous===null) {
    result=await db.prepare("INSERT INTO portal_access(email,role) SELECT ?,? WHERE "+authorized+
      " ON CONFLICT(email) DO NOTHING").bind(email,role,...actorParams).run();
  } else if(role===null) {
    result=await db.prepare("DELETE FROM portal_access WHERE email=? AND role=? AND "+authorized)
      .bind(email,previous,...actorParams).run();
  } else {
    result=await db.prepare("UPDATE portal_access SET role=? WHERE email=? AND role=? AND "+authorized)
      .bind(role,email,previous,...actorParams).run();
  }
  if(!result.meta.changes)fail("Access has changed. Review the current user list before trying again.",409);
}
