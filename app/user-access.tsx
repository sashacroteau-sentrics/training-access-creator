import {useEffect, useRef, useState, type FormEvent} from "react";
import type {PortalRequest} from "./password-account";
import {ChevronDown, UsersRound} from "lucide-react";

export type StaffRole="team_member"|"manager";
export type PortalRole=StaffRole|"admin";
export type PortalUser={email:string,role:PortalRole};
export const roleLabel:Record<PortalRole,string>={
  team_member:"Team member",manager:"Manager",admin:"Administrator"
};

type SignInDetails={email:string,temporaryPassword:string|null,expiresAt:number|null};
type IssuedPassword=SignInDetails & {temporaryPassword:string};
type Activity={email:string,temporaryUntil:number,lastSignIn:number|null,lastWorkspaceAccess:number|null,hasSession:number};
const time=(ms:number)=>new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeStyle:"short"}).format(ms);

function signInMessage({email,temporaryPassword,expiresAt}:SignInDetails){
  const lines=["Sign in to the Sentrics Client Training Access Creator.","",
    "Sign-in link: "+new URL("/",window.location.href).href,"Email address: "+email];
  if(temporaryPassword){
    lines.push("Temporary password: "+temporaryPassword,"","Enter the temporary password and choose a personal password at sign-in.",
      expiresAt?"The temporary password expires at "+new Date(expiresAt).toLocaleString(undefined,{year:"numeric",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"})+".":"The temporary password expires 24 hours after issue.");
  }else if(expiresAt===0){
    lines.push("","Sign in with your personal portal password.");
  }else if(expiresAt && expiresAt>Date.now()){
    lines.push("","Use the temporary password your administrator issued.");
  }else{
    lines.push("","Ask your administrator for a temporary password before signing in.");
  }
  return lines.join("\n");
}

function AccountActivity({entry}:{entry?:Activity}){
  const credential=!entry?"Password not issued":entry.temporaryUntil===0?"Personal password set":
    entry.temporaryUntil>Date.now()?"Temporary password issued":"Temporary password expired";
  const signIn=entry?.lastSignIn?"Last sign-in: "+time(entry.lastSignIn):
    (entry?.temporaryUntil===0 || entry?.hasSession)?"Signed in previously. Date unavailable.":"No recorded sign-in";
  return <div className="accountActivity"><small>{credential}</small><small>{signIn}</small>
    <small>{entry?.lastWorkspaceAccess?"Last workspace access: "+time(entry.lastWorkspaceAccess):"No recorded workspace access"}</small></div>;
}

function CopyAccountDetails({email,api,busy}:{email:string,api:PortalRequest,busy:boolean}){
  const [pending,setPending]=useState(false),[status,setStatus]=useState(""),[manual,setManual]=useState("");
  const field=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{if(manual){field.current?.focus();field.current?.select();}},[manual]);
  async function copy(){
    setPending(true);setStatus("");setManual("");
    try{
      const details:SignInDetails=await api("authCopyDetails",{email});
      const message=signInMessage(details);
      const copied=details.temporaryPassword?"Sign-in details and temporary password copied.":
        details.expiresAt===0?"Sign-in link and username copied. Use the personal password.":"Sign-in link and username copied. Issue a new temporary password if needed.";
      try{await navigator.clipboard.writeText(message);setStatus(copied);}
      catch{setManual(message);setStatus("Message selected. Use your device’s Copy command.");}
    }catch(error){setStatus((error as Error).message);}
    finally{setPending(false);}
  }
  return <div className="copyAccountDetails">
    <button type="button" className="textBtn" disabled={busy||pending} aria-label={"Copy sign-in details for "+email}
      onClick={()=>void copy()}>{pending?"Preparing details…":"Copy sign-in details"}</button>
    {status&&<small role="status">{status}</small>}
    {manual&&<><textarea ref={field} readOnly rows={7} spellCheck={false} aria-label={"Sign-in message for "+email} value={manual}/>
      <button type="button" className="textBtn" onClick={()=>{setManual("");setStatus("");}}>Done</button></>}
  </div>;
}
type Props={
  users:PortalUser[],admin:boolean,busy:boolean,local:boolean,
  api:PortalRequest,
  change:(email:string,previous:StaffRole|null,role:StaffRole|null)=>Promise<boolean>
};

function PasswordIssue({email,issue,close}: {
  email:string,issue:(email:string)=>Promise<IssuedPassword>,close:()=>void
}){
  const [expiresAt,setExpiry]=useState<number|null>(null);
  const [value,setValue]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const [copyStatus,setCopyStatus]=useState(""),[manualDetails,setManualDetails]=useState("");
  const field=useRef<HTMLInputElement>(null);
  const messageField=useRef<HTMLTextAreaElement>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{heading.current?.focus();},[]);
  useEffect(()=>{
    if(manualDetails){messageField.current?.focus();messageField.current?.select();}
  },[manualDetails]);
  async function generate(){
    if(busy)return;
    setBusy(true);setError("");
    try {const result=await issue(email);setExpiry(result.expiresAt);setValue(result.temporaryPassword);}
    catch(cause){setError((cause as Error).message);}
    finally{setBusy(false);}
  }
  async function copy(kind:"details"|"password"){
    const details=kind==="details";
    const content=details ? signInMessage({email,temporaryPassword:value,expiresAt}) : value;
    try {
      await navigator.clipboard.writeText(content);
      setManualDetails("");
      setCopyStatus(details?"Sign-in details copied.":"Password copied.");
    } catch {
      if(details){
        setManualDetails(content);
        messageField.current?.focus();messageField.current?.select();
      } else {
        setManualDetails("");
        field.current?.focus();field.current?.select();
      }
      setCopyStatus(details?"Sign-in details selected. Use your device’s Copy command.":"Password selected. Use your device’s Copy command.");
    }
  }
  return <div className="passwordIssue">
    <h4 ref={heading} tabIndex={-1}>{value?"Temporary password issued":"Issue a temporary password?"}</h4>
    <p>{value
      ?"Copy the sign-in details and share them privately with "+email+" before closing this panel."
      :"Issuing a password for "+email+" replaces any current password and signs the person out of active sessions."}</p>
    {value && <><label htmlFor="issued-password">Temporary password</label>
      <input ref={field} id="issued-password" type="text" autoComplete="off" spellCheck={false} readOnly value={value}/>
      {manualDetails && <><label htmlFor="issued-sign-in-details">Sign-in message</label>
        <textarea ref={messageField} id="issued-sign-in-details" readOnly rows={7} spellCheck={false} value={manualDetails}/></>}
      <p className="fieldHelp" role="status">{copyStatus || "The sign-in message includes the portal link, email address, temporary password, and first sign-in instructions."}</p>
    </>}
    {error && <p className="alert error" role="alert">{error}</p>}
    <div className="actions">
      {value ? <><button type="button" className="primary" onClick={()=>void copy("details")}>Copy sign-in details</button>
        <button type="button" className="secondary" onClick={()=>void copy("password")}>Copy password</button>
        <button type="button" className="secondary" onClick={close}>Done</button></> :
        <><button type="button" className="primary" disabled={busy} onClick={()=>void generate()}>{busy?"Issuing password…":"Confirm and issue"}</button>
          <button type="button" className="secondary" disabled={busy} onClick={close}>Cancel</button></>}
    </div>
  </div>;
}

export function UserAccess({users,admin,busy,local,change,api}:Props){
  const [activity,setActivity]=useState<Map<string,Activity>|null>(null),[activityError,setActivityError]=useState("");
  const [generation,reload]=useState(0);
  useEffect(()=>{
    if(!admin)return;
    let active=true;
    setActivity(null);setActivityError("");
    void api("authStaffActivity").then((items:Activity[])=>{
      if(active)setActivity(new Map(items.map(item=>[item.email,item])));
    }).catch((error:Error)=>{if(active)setActivityError(error.message);});
    return ()=>{active=false;};
  },[admin,api,users,generation]);
  async function issuePassword(email:string){
    const result:IssuedPassword=await api("authIssue",{email});
    reload(n=>n+1);
    return result;
  }
  const [email,setEmail]=useState(""),[role,setRole]=useState<StaffRole>("team_member");
  const [issueFor,setIssueFor]=useState<string|null>(null);
  async function add(event:FormEvent){
    event.preventDefault();
    const account=email.trim().toLowerCase();
    if(await change(account,null,admin?role:"team_member")){
      setEmail("");setRole("team_member");
      if(admin)setIssueFor(account);
    }
  }
  return <>
    <div className="cardIcon"><UsersRound/></div><h2>User access</h2>
    <p className="muted">Team members work with guides and training requests. Managers also grant and revoke team-member access. The administrator assigns manager roles and issues passwords.</p>
    <form onSubmit={add}>
      <div className="accessFields">
        <div><label htmlFor="access-email">Sign-in email</label>
          <input id="access-email" type="email" required maxLength={254} disabled={busy} value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@sentrics.com"/>
        </div>
        {admin&&<div><label htmlFor="access-role">Role</label><div className="accessSelect">
          <select id="access-role" value={role} disabled={busy} onChange={e=>setRole(e.target.value as StaffRole)}>
            <option value="team_member">Team member</option><option value="manager">Manager</option>
          </select><ChevronDown size={16} aria-hidden="true"/></div></div>}
      </div>
      <p className="fieldHelp">{local?"Access changes apply to sample accounts on this Mac.":"The person will use this email address as their portal username."}</p>
      <div className="actions"><button className="primary" disabled={busy||!email.trim()}>{admin?"Grant access":"Grant team-member access"}</button></div>
    </form>
    <div className="accessRosterHeading"><h3>People with access</h3>
      {admin&&<button type="button" className="textBtn" disabled={busy || (!activity && !activityError)} onClick={()=>reload(n=>n+1)}>Refresh activity</button>}</div>
    {admin&&!activity&&<p className="fieldHelp" role="status">{activityError||"Loading account activity…"}</p>}
    <ul className="accessRoster">{users.map(user=>{
      const assigned=user.role;
      const editable=assigned!=="admin"&&(admin||assigned==="team_member");
      const issuing=admin && editable && issueFor===user.email;
      return <li key={user.email} className="record accessRecord">
        <div><b>{user.email}</b><small>{roleLabel[assigned]}</small>
          {admin&&activity&&<AccountActivity entry={activity.get(user.email)}/>}</div>
        {editable&&<div className="accessControls">
          {admin&&!issuing&&<CopyAccountDetails email={user.email} api={api} busy={busy}/>}
          {admin&&<button type="button" disabled={busy||issuing} className="textBtn" aria-label={"Issue temporary password for "+user.email}
            onClick={()=>setIssueFor(user.email)}>Issue temporary password</button>}
          {admin&&<button type="button" disabled={busy} className="textBtn" aria-label={`Change ${user.email} to ${assigned==="manager"?"team member":"manager"}`}
            onClick={()=>void change(user.email,assigned,assigned==="manager"?"team_member":"manager")}>{assigned==="manager"?"Make team member":"Make manager"}</button>}
          <button type="button" disabled={busy} className="textBtn" aria-label={`Revoke access for ${user.email}`}
            onClick={()=>void change(user.email,assigned,null)}>Revoke access</button>
        </div>}
        {issuing&&<PasswordIssue email={user.email} issue={issuePassword} close={()=>setIssueFor(null)}/>}
      </li>;
    })}</ul>
  </>;
}
