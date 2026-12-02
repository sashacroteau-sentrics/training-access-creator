"use client";

import {useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode} from "react";
import {KeyRound, LockKeyhole, LogOut} from "lucide-react";
import {portalName} from "../lib/portal-name.mjs";
import {roleLabel, type PortalRole} from "./user-access";

export type AccountProfile = {email: string, role: PortalRole, needsPasswordChange: boolean};
export type PortalRequest = (action: string, fields?: Record<string, unknown>) => Promise<any>;
type RequestError = Error & {status?: number};
type Session = {
  profile: AccountProfile;
  api: PortalRequest;
  signOut: () => Promise<void>;
  passwordChanged: (profile: AccountProfile) => void;
};

const sessionChannel = "sentrics-portal-session";

function AccountFrame({children, photo = false}: {children: ReactNode, photo?: boolean}) {
  return <div className="accountPage">
    <header><div className="headin">
      <img className="brand" src="/assets/sentrics-logo.svg" alt="Sentrics"/>
      <span className="brandline"/><span className="appname">{portalName}</span>
    </div></header>
    <main className="accountMain"><section className={photo ? "accountPanel withPhoto" : "accountPanel"}>
      <div className="accountContent">{children}</div>
      {photo && <div className="accountPhoto"><img src="/assets/community-training.webp" alt=""/></div>}
    </section></main>
    <footer className="portalFooter">© 2026 Sentrics. All rights reserved.</footer>
  </div>;
}

function Login({api, signedIn}: {api: PortalRequest, signedIn: (profile: AccountProfile) => void}) {
  const [pending,setPending] = useState(false), [error,setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form=event.currentTarget, values=new FormData(form);
    setPending(true);setError("");
    try {
      const profile=await api("authLogin",{email:String(values.get("email")).trim(),password:values.get("password")});
      form.reset();signedIn(profile);
    } catch (cause) { setError((cause as Error).message); }
    finally { setPending(false); }
  }
  return <AccountFrame photo>
    <div className="cardIcon"><LockKeyhole aria-hidden="true"/></div>
    <h1>Sign in</h1>
    <p className="muted">Use your Sentrics portal email address and password.</p>
    <form className="accountForm" onSubmit={submit}>
      <label htmlFor="login-email">Email address</label>
      <input id="login-email" name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} required/>
      <label htmlFor="login-password">Password</label>
      <input id="login-password" name="password" type="password" autoComplete="current-password" required/>
      {error && <p className="alert error" role="alert">{error}</p>}
      <button className="primary" disabled={pending}>{pending?"Signing in…":"Sign in"}</button>
    </form>
    <p className="fieldHelp accountHelp">Need a first or replacement password? Contact your portal administrator.</p>
  </AccountFrame>;
}

function PasswordForm({email, currentLabel, submitLabel, onSave}: {
  email: string, currentLabel?: string, submitLabel: string,
  onSave: (current: string, next: string) => Promise<void>
}) {
  const [pending,setPending]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form=event.currentTarget, values=new FormData(form);
    const current=String(values.get("current")??""), next=String(values.get("next")??"");
    setError("");setMessage("");
    if ([...next].length<15 || [...next].length>128) {setError("Use 15 to 128 characters for the new password.");return;}
    if (next!==values.get("confirm")) {setError("The new passwords must match.");return;}
    if (currentLabel && next===current) {setError("Choose a password different from your current password.");return;}
    setPending(true);
    try { await onSave(current,next);form.reset();setMessage("Password updated."); }
    catch (cause) { setError((cause as Error).message); }
    finally { setPending(false); }
  }
  return <form className="accountForm" onSubmit={submit}>
    <input type="text" autoComplete="username" name="email" value={email} readOnly hidden/>
    {currentLabel && <><label htmlFor="profile-current">{currentLabel}</label>
      <input type="password" id="profile-current" autoComplete="current-password" name="current" required/></>}
    <label htmlFor="profile-next">New password</label>
    <input type="password" id="profile-next" autoComplete="new-password" name="next" required minLength={15} aria-describedby="password-length"/>
    <p id="password-length" className="fieldHelp">Use 15 to 128 characters. Spaces are welcome.</p>
    <label htmlFor="profile-confirm">Confirm new password</label>
    <input type="password" id="profile-confirm" autoComplete="new-password" name="confirm" required/>
    {error && <p className="alert error" role="alert">{error}</p>}
    {message && <p className="alert success" role="status">{message}</p>}
    <button className="primary" disabled={pending}>{pending?"Saving password…":submitLabel}</button>
  </form>;
}

export function Profile({profile, api, passwordChanged}: Pick<Session, "profile"|"api"|"passwordChanged">) {
  return <section className="card accountProfile">
    <dl className="accountFacts"><div><dt>Email address</dt><dd>{profile.email}</dd></div>
      <div><dt>Role</dt><dd>{roleLabel[profile.role]}</dd></div></dl>
    <h2>Change password</h2>
    <PasswordForm email={profile.email} currentLabel="Current password" submitLabel="Update password"
      onSave={async(currentPassword,newPassword)=>passwordChanged(await api("authChange",{currentPassword,newPassword}))}/>
  </section>;
}

function FirstPassword({profile, api, passwordChanged, signOut}: Session) {
  const [error,setError]=useState("");
  return <AccountFrame><div className="cardIcon"><KeyRound aria-hidden="true"/></div>
    <h1>Set your password</h1>
    <p className="muted">Choose a personal password for {profile.email} to open the workspace.</p>
    <PasswordForm email={profile.email} currentLabel="Temporary password" submitLabel="Save password and continue"
      onSave={async(currentPassword,newPassword)=>passwordChanged(await api("authChange",{currentPassword,newPassword}))}/>
    <button className="textBtn accountHelp" type="button" onClick={()=>void signOut().catch(cause=>setError(cause.message))}><LogOut size={16}/>Sign out</button>
    {error && <p className="alert error" role="alert">{error}</p>}
  </AccountFrame>;
}

type OwnerStatus = {available: boolean, email?: string, requiresVerification?: boolean};

function OwnerSetup({api, ready, standalone}: {api:PortalRequest,ready:(p:AccountProfile)=>void,standalone:boolean}) {
  const [status,setStatus]=useState<OwnerStatus|null>(null),[error,setError]=useState(""),[attempt,retry]=useState(0);
  useEffect(()=>{
    let active=true;
    setError("");
    void api("authOwnerStatus").then(value=>{if(active)setStatus(value);}).catch(cause=>{if(active)setError(cause.message);});
    return ()=>{active=false;};
  },[api,attempt]);
  return <AccountFrame><div className="cardIcon"><KeyRound aria-hidden="true"/></div><h1>Administrator setup</h1>
    {error ? <><p className="alert error" role="alert">{error}</p><button type="button" className="secondary" onClick={()=>retry(n=>n+1)}>Try again</button></> :
      !status ? <p role="status">Checking administrator access…</p> :
      status.available && status.email ? <><p className="muted">Set the portal password for {status.email}.</p>
        <PasswordForm email={status.email} submitLabel="Set administrator password" onSave={async(_current,newPassword)=>{
          ready(await api("authOwnerSetup",{newPassword}));
        }}/></> :
      status.requiresVerification && !standalone ? <><p className="muted">Verify the existing administrator account to set its first portal password.</p>
        <div className="actions"><a className="primary" href="/signin-with-chatgpt?return_to=%2F%3Fsetup%3Downer" target="_top">Verify administrator access</a></div></> :
      <p className="muted">{standalone ? "For first-time administrator setup, use the portal’s server setup command. If you already have a portal password, sign in below." : "Use the existing administrator’s portal password to sign in."}</p>}
    <a className="textBtn accountHelp" href="/">Back to sign in</a>
  </AccountFrame>;
}

export function PasswordGate({api, standalone, children}: {
  api:PortalRequest,standalone:boolean,children:(session:Session)=>ReactNode
}) {
  const [profile,setProfile]=useState<AccountProfile|null|undefined>();
  const [error,setError]=useState("");
  const [ownerSetup,setOwnerSetup]=useState(false);
  const revision=useRef(0),channel=useRef<BroadcastChannel|null>(null);
  const accept=useCallback((value:AccountProfile|null)=>{
    revision.current++;
    setError("");setProfile(value);
  },[]);
  const check=useCallback(async()=>{
    const request=++revision.current;
    try {
      const value=await api("authProfile") as AccountProfile;
      if(request===revision.current){setProfile(value);setError("");}
    } catch(cause) {
      if(request!==revision.current)return;
      const problem=cause as RequestError;
      if(problem.status===401 || problem.status===403){setProfile(null);setError("");}
      else {setProfile(undefined);setError(problem.message);}
    }
  },[api]);
  useEffect(()=>{
    setOwnerSetup(new URLSearchParams(window.location.search).get("setup")==="owner");
    void check();
    const sync=()=>void check();
    const visible=()=>{if(document.visibilityState==="visible")sync();};
    const restored=(event:PageTransitionEvent)=>{if(event.persisted)sync();};
    let changes:BroadcastChannel|null=null;
    if(typeof BroadcastChannel==="function"){
      changes=new BroadcastChannel(sessionChannel);channel.current=changes;changes.onmessage=sync;
    }
    window.addEventListener("pageshow",restored);document.addEventListener("visibilitychange",visible);
    return ()=>{revision.current++;window.removeEventListener("pageshow",restored);document.removeEventListener("visibilitychange",visible);changes?.close();channel.current=null;};
  },[check]);
  const signedIn=(value:AccountProfile)=>{
    if(ownerSetup){const url=new URL(window.location.href);url.searchParams.delete("setup");window.history.replaceState(null,"",url);setOwnerSetup(false);}
    accept(value);channel.current?.postMessage("changed");
  };
  const scopedApi=useCallback<PortalRequest>(async(action,fields)=>{
    try{return await api(action,fields);}
    catch(cause){
      const problem=cause as RequestError;
      if(problem.status===401 || (problem.status===403 && action==="state"))void check();
      throw cause;
    }
  },[api,check]);
  async function signOut(){
    await api("authLogout");accept(null);channel.current?.postMessage("changed");
  }

  if(profile===undefined)return <AccountFrame>{error?<><h1>Unable to open portal</h1><p className="alert error" role="alert">{error}</p>
    <button type="button" className="secondary" onClick={()=>void check()}>Try again</button></>:<p role="status">Opening the portal…</p>}</AccountFrame>;
  if(!profile)return ownerSetup ? <OwnerSetup api={api} standalone={standalone} ready={signedIn}/> : <Login api={api} signedIn={signedIn}/>;
  const session:Session={profile, api:scopedApi,signOut,passwordChanged:signedIn};
  if(profile.needsPasswordChange)return <FirstPassword key={profile.email} {...session}/>;
  return children(session);
}
