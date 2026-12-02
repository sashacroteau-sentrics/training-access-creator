"use client";
import {portalName} from "../lib/portal-name.mjs";
import {useState,useEffect,useRef} from "react";
import {Building2,ListChecks,FileText,Search,Settings2,ClipboardList,BookOpen,Download,Check,Menu,X,Plug,History,Home,FolderOpen,ShieldCheck,CheckCircle2,LogOut,CirclePlay,UserRound} from "lucide-react";
import {downloadGuide as guideDownload} from "../lib/guide.mjs";
import {formatTable,parseTable} from "../server/catalog-text.mjs";
import {GuideHome,GuideDirectory,CommunityGuide,type GuideSummary} from "./guide-library";
import {GuideProgress,type GuideTask} from "./guide-progress";
import {Tutorials} from "./tutorials";
import {CommunitySearchInput} from "./community-search-input";
import {ReportAccess} from "./report-access";
import {usePortalNavigation,screenLabel,newGuideLabel} from "./portal-navigation";
import {CommunityProgress} from "./community-progress";
import {PasswordGate,Profile,type AccountProfile,type PortalRequest} from "./password-account";
import {UserAccess,roleLabel,type PortalRole,type StaffRole,type PortalUser} from "./user-access";
type Row={product:string,code:string,name:string};
type Job={id:string,name:string,status:string,label:string,created?:number,gid?:number,products?:string[],canApply?:boolean};
type AppState={local:boolean,liveEnabled:boolean,apiHost:string,readOnly:boolean,pilotAvailable:boolean,reportGroups:{id:number,name:string}[],admin:boolean,role:PortalRole,email:string,connected:boolean,lastImport:number|null,overnight:{checkedAt:number,total:number,baseline:boolean,newlySeen:number,outsidePortal:{id:number,name:string}[]}|null,guides:GuideSummary[],rows:Row[],jobs:Job[],users:PortalUser[]};
import {configuredCourseChoices} from "../server/training.mjs";
import {SearchResult, TrainingPicker, type Training, type GroupMatch} from "./training-steps";
type Plan={id:string,name:string,gid:number|null,canApply:boolean,products:string[],people:number,diff:{add:number[],remove:number[],keep:number[]},names:Record<string,string>};
async function request(action:string,extra:Record<string,unknown>={}){
 const r=await fetch("/api/portal",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,...extra})});
 const x=await r.json().catch(()=>({})) as {data:any,error?:string};
 if(!r.ok)throw Object.assign(Error(x.error||"The portal could not complete this request. Please try again."),{status:r.status});
 if(!Object.hasOwn(x,"data"))throw Error("The portal response was unavailable. Please try again.");
 return x.data;
}
const steps=["Community","Products","Review"];
export default function Portal({localPreview,proxyAuth=false}:{localPreview:boolean,proxyAuth?:boolean}){
 return <PasswordGate api={request} standalone={proxyAuth}>{session=>
   <Workspace key={session.profile.email} localPreview={localPreview} {...session}/>
 }</PasswordGate>;
}

function Workspace({localPreview,profile,api,signOut,passwordChanged}:{
 localPreview:boolean,profile:AccountProfile,api:PortalRequest,signOut:()=>Promise<void>,passwordChanged:(profile:AccountProfile)=>void
}){
 const [state,S]=useState<AppState|null>(null),[busy,B]=useState(false),[error,E]=useState(""),[notice,N]=useState(""),[denied,D]=useState(0);
 const [step,F]=useState(0),[name,A]=useState(""),[found,H]=useState<GroupMatch[]|null>(null),[gid,G]=useState<number|null>(null);
 const [guideTask,setGuideTask]=useState<GuideTask|null>(null);
 const actionInFlight=useRef(false);
 const navigation=usePortalNavigation();
 const {tab,section,guideId,reportGroup}=navigation.screen;
 const [correcting,setCorrecting]=useState(false);
 const showProgress=(id:number|null)=>nav("Reports",{reportGroup:id});
 const [training,setTraining]=useState<Training|null>(null);
 const [addCourses,setAddCourses]=useState<string[]>([]),[removeCourses,setRemoveCourses]=useState<number[]>([]);
 const chosenName=found?.find(group=>group.id===gid)?.name??name.trim();
 const [plan,P]=useState<Plan|null>(null),[job,J]=useState<Job|null>(null),[key,K]=useState(""),[sheet,Y]=useState(""),[filter,L]=useState(""),[mobile,W]=useState(false),[liveCourses,C]=useState<Row[]>([]);
 const refresh=async()=>{
   try{
     const data:AppState=await api("state");S(data);
     if(data.role==="team_member"&&tab==="Management")navigation.reset();
     return data;
   }catch(e:any){
     if(e.status===401||e.status===403){S(null);D(e.status);navigation.reset();}
     throw e;
   }
 };
 const boot=async()=>{try{await refresh();D(0);E("");}catch(e:any){D(e.status||500);E(e.message);}};
 useEffect(()=>{
   function readLocation(){
     const query=new URLSearchParams(window.location.search);
     const id=Number(query.get("guide"));
     if(Number.isSafeInteger(id)&&id>0)navigation.openLinkedGuide(id);
     else if(query.get("view")==="tutorials")navigation.go("Tutorials");
   }
   readLocation();void boot();
 },[]);
 async function act(fn:()=>Promise<void>,task:GuideTask|null=null){
   if(actionInFlight.current)return false;
   actionInFlight.current=true;setGuideTask(task);
   B(true);E("");N("");
   try{await fn();return true;}
   catch(e:any){E(e.message||"Please try again.");return false;}
   finally{actionInFlight.current=false;setGuideTask(null);B(false);}
 }
 useEffect(()=>{
   const id=guideId;
   const url=new URL(window.location.href);
   if(!state)return;
   if(id)url.searchParams.set("guide",String(id));else url.searchParams.delete("guide");
   if(tab==="Tutorials")url.searchParams.set("view","tutorials");else if(url.searchParams.get("view")==="tutorials")url.searchParams.delete("view");
   window.history.replaceState(null,"",url);
 },[guideId,tab,!!state]);
 const clearMessages=()=>{E("");N("");W(false);};
 const back=()=>{navigation.back();clearMessages();};
 const nav=(tabName:string,details:Partial<typeof navigation.screen>={})=>{
   navigation.go(tabName,details);clearMessages();
   if(tabName==="Guide Repository"&&!details.guideId)void api("guideIndex").then(guides=>S(prev=>prev?{...prev,guides}:prev)).catch(e=>E(e.message));
 };
 const openGuide=(id:number)=>nav("Guide Repository",{guideId:id});
 const manage=(sectionName:string)=>void act(async()=>{
   const data=await refresh();
   if(data.role==="team_member"){nav("Home");return;}
   nav("Management",{section:data.admin?sectionName:"User access"});Y(formatTable(data.rows));
 });
 const changeAccess=(email:string,previous:StaffRole|null,role:StaffRole|null)=>act(async()=>{
   try{await api("updateAccess",{email,previous,role});}
   catch(e:any){if(e.status===403||e.status===409)await refresh();throw e;}
   await refresh();N(role?roleLabel[role]+" access saved for "+email+".":"Access revoked for "+email+".");
 });
 function startNewGuide(){
   setCorrecting(false);
   J(null);
   F(0);
   A("");
   H(null);
   G(null);
   P(null);
   setTraining(null);
   setAddCourses([]);
   setRemoveCourses([]);
   nav(newGuideLabel);
 }
 const search=(term=name,live=false)=>void act(async()=>{
   A(term);H(null);G(null);setTraining(null);P(null);
   H(await api(live?"searchLive":"search",{name:term}));
 });
 const loadTraining=async(group:GroupMatch|null,fromGuide:boolean)=>{
   const groupId=group?.id??null;
   const inventory=group ? await api("training",{groupId}) : configuredCourseChoices(state?.rows??[]);
   if(fromGuide&&group){J(null);A(group.name);H([group]);nav(newGuideLabel);}
   setCorrecting(fromGuide);G(groupId);setTraining(inventory);setAddCourses([]);setRemoveCourses([]);P(null);F(1);
 };
 const pick=(group:GroupMatch|null)=>{
   if(training && !correcting && gid===(group?.id??null)){F(1);return;}
   void act(()=>loadTraining(group,false));
 };
 const saveCurrent=(groupId:number)=>void act(async()=>{
   const guide=await api("saveCurrentGuide",{groupId});
   await refresh();openGuide(guide.gid);N("The community guide is ready.");
 },"save");
 const review=()=>void act(async()=>{
   if(!training)return;
   const plan=await api("preview",{name:chosenName,groupId:gid,addCourseCodes:addCourses,removeCourseIds:removeCourses,
     seenCourseIds:training.current.map(course=>course.id),reviewedMatches:found?.map(group=>group.id)??[]});
   P(plan);F(2);
 },"review");
 const view=async(id:string)=>{const j=await api("detail",{id});if(j.status==="done"&&j.gid){openGuide(j.gid);return;}J(j);nav(newGuideLabel);};
 const run=async(id:string)=>{
   try {
     for(let count=0;count<1000;count++){
       const next=await api("advance",{id});
       J({id,name:plan?.name||job?.name||name,status:next.status,label:next.label});
       if(next.status==="done")break;
     }
   } finally {
     const saved=await api("detail",{id});
     if(saved.status!=="draft")J(saved);
     await refresh();
     if(saved.status==="done"&&saved.gid){openGuide(saved.gid);N("Course changes verified. The current guide is ready.");}
   }
 };
 const sample=()=>void act(()=>guideDownload("Sample Community","SAMPLE-ONLY",true));
 const managesAccess=state?.role==="admin"||state?.role==="manager";
 const needsMappings=step===1&&state?.rows.length===0;
 const changeName=(v:string)=>{A(v);H(null);G(null);setTraining(null);P(null);};
 const guideStage=guideTask==="apply" && job ? (job.status==="done"?"Opening the saved guide.":job.status==="manual" ? "Continuing the saved request." : job.label) : undefined;
 if(!state)return <main className="workspaceLoading"><img className="brand" src="/assets/sentrics-logo.svg" alt="Sentrics"/>{denied>0?<><p className="alert error" role="alert">{error}</p><div className="actions"><button className="secondary" onClick={boot}>Try again</button><button className="textBtn" onClick={()=>void act(signOut)}>Sign out</button></div></>:<p role="status">Opening the workspace…</p>}</main>;
 const mini=<div className="paperwrap" aria-hidden="true"><img className="sampleCover" src="/assets/community-guide-preview.webp" alt=""/></div>;
 return <><header><div className="headin"><img className="brand" src="/assets/sentrics-logo.svg" alt="Sentrics"/><span className="brandline"/><span className="appname">{portalName}</span><div className="headright"><span className="portalTag"><ShieldCheck size={16}/> {localPreview?"Local preview":state?.pilotAvailable?"Live LMS pilot":state?.readOnly?"Read-only LMS test":"Team portal"}</span><button aria-label="Toggle navigation" className="mobileNav" onClick={()=>W(!mobile)}>{mobile?<X/>:<Menu/>}</button></div></div></header>
 <div className="shell"><aside className={mobile?"side open":"side"}><nav aria-label="Portal navigation"><div className="navTitle">Workspace</div>{[["Home",Home],["Guide Repository",FolderOpen],[newGuideLabel,ClipboardList],["Request History",History],...(state?[["Reports",ListChecks]]:[]),...(managesAccess?[["Management",Settings2]]:[]),["Tutorials",CirclePlay],["Profile",UserRound]].map(([title,Icon]:any)=><button disabled={busy} key={title} aria-current={tab===title?"page":undefined} onClick={()=>title==="Reports"?showProgress(null):title==="Management"?manage("User access"):title===newGuideLabel?startNewGuide():nav(title)} className={tab===title?"navItem active":"navItem"}><Icon size={20}/>{title}</button>)}</nav><div className="sidefoot"><span className="avatar">{state.email.charAt(0).toUpperCase()}</span><div><b>{roleLabel[state.role]}</b><small>Signed in</small></div><button type="button" className="signout" disabled={busy} onClick={()=>void act(signOut)} aria-label="Sign out" title="Sign out"><LogOut size={17}/></button></div></aside>
 <main>{guideTask&&<GuideProgress key={guideTask} task={guideTask} stage={guideStage}/>}<div className="crumb">{portalName} <span>/</span> {tab}</div>
 <div className={tab==="Home"&&state?"homeHero":undefined}><div className={tab==="Home"&&state?"homeHeroCopy":undefined}><h1>{tab==="Home"?"Community Training Guides":tab==="Guide Repository"?"Guide Repository":tab===newGuideLabel?newGuideLabel:tab==="Management"?"Portal Management":tab==="Reports"?"Community Progress Reports":tab==="Tutorials"?"Tutorials":tab==="Profile"?"Profile":"Request History"}</h1>
 <p className="intro">{tab==="Home"?"Find or create LMS access guides for client communities and track learner progress.":tab==="Guide Repository"?"Open a guide to see current course assignments, make a correction, or download the handout.":tab===newGuideLabel?"Set up training for a new community or update an existing group.":tab==="Profile"?"View your account and update your portal password.":tab==="Tutorials"?"Choose a walkthrough to see each step in the portal.":tab==="Reports"?"Choose a community to see its members and their progress in group courses.":tab==="Management"?(state?.admin?"Manage portal access, product courses, and the LMS connection.":"Manage team-member access to the portal."):"Resume an open request or download a community’s access guide."}</p></div>{tab==="Home"&&state&&<div className="homeHeroPhoto"><img src="/assets/community-training.webp" alt="Two community staff members reviewing training together on a tablet" width="1774" height="887"/></div>}</div>
 {state&&tab!=="Home"&&!(tab===newGuideLabel&&!job&&step>0)&&tab!=="Reports"&&<button className="sectionBack" disabled={busy} onClick={back}>Back to {screenLabel(navigation.previous)}</button>}
 {error&&<div className="alert error" role="alert">{error}</div>}{notice&&<div className="alert success" role="status">{notice}</div>}
 {tab==="Profile"&&<Profile profile={{...profile,email:state.email,role:state.role}} api={api} passwordChanged={passwordChanged}/>}
 <div hidden={tab!=="Home"}><GuideHome guides={state.guides} lookup={api} open={openGuide} createGuide={saveCurrent} startNewGuide={startNewGuide} lastImport={state.lastImport} connected={state.connected} busy={busy} browse={()=>nav("Guide Repository")}/></div>
 {tab==="Tutorials"&&<Tutorials role={state.role} selected={navigation.screen.tutorialId} open={tutorialId=>nav("Tutorials",{tutorialId})}/>}
 {tab==="Reports"&&<CommunityProgress key={reportGroup??"search"} initialGroup={reportGroup} local={state.local} back={back} backLabel={"Back to "+screenLabel(navigation.previous)} admin={state.admin} lookup={api}/>}
 {tab==="Guide Repository"&&guideId&&<CommunityGuide key={guideId} gid={guideId} lookup={api} progress={state.admin || state.reportGroups.some(group=>group.id===guideId)?()=>showProgress(guideId):undefined}
   edit={g=>void act(()=>loadTraining(g,true))} resume={id=>void act(()=>view(id))} busy={busy}
   download={()=>void act(async()=>{const g=await api("downloadCurrentGuide",{groupId:guideId});await guideDownload(g.name,g.key,state.local);})}/>}
   <div hidden={tab!=="Guide Repository"||!!guideId}><GuideDirectory guides={state.guides} open={openGuide}/></div>
 <div hidden={tab!==newGuideLabel}><div className="requestgrid"><div>
 {(!state.connected||needsMappings)&&!job&&<div className="setupNotice"><Plug size={20}/><div><b>{state.connected?"Training to add":"Connect TalentLMS"}</b><span>{!state.connected?"Connect TalentLMS to check live groups and current courses.":"Add product course mappings to offer new training."}</span></div>{state.admin&&<button disabled={busy} className="textBtn" onClick={()=>manage(!state.connected?"Connection":"Product courses")}>Set up</button>}</div>}
 <section className="card formCard">{job?<><div className="cardIcon"><FileText/></div><h2>{job.name}</h2>{!guideTask&&<p className="muted" aria-live="polite">{job.label}</p>}{job.status==="done"?<><div className="success result"><CheckCircle2/> {state.local?"Sample group key and course assignments verified.":"TalentLMS verified the group key and course assignments."}</div><button className="primary" disabled={busy} onClick={()=>void act(async()=>{const g=await api("guide",{id:job.id});await guideDownload(g.name,g.key,state.local);})}><Download size={17}/> Download access guide</button></>:<button disabled={busy||!job.canApply} className="primary" onClick={()=>void act(()=>run(job.id),"apply")}>{busy?"Processing…":job.status==="manual"?"Finish guide":"Resume request"}</button>}<div className="actions"><button disabled={busy} className="textBtn" onClick={startNewGuide}>Start another request</button></div></>:<>
 <ol className="steps" aria-label="Request progress">{steps.map((s,i)=><li key={s} aria-current={i===step?"step":undefined} className={i===step?"current":i<step?"complete":""}><span>{i<step?<Check size={14}/>:i+1}</span>{s}</li>)}</ol>
 <div hidden={step!==0}><div className="cardIcon"><Building2/></div><h2>Find a Community</h2><p className="muted">Search by community name. Select the matching LMS group, or start a new guide if the community is not listed.</p><form onSubmit={e=>{e.preventDefault();search();}}><label htmlFor="community">Community name</label>
 <CommunitySearchInput id="community" disabled={busy} guides={state.guides} value={name} onChange={changeName} onChoose={term=>search(term)} placeholder="Enter the community name"/><p className="fieldHelp">{state.local?<>Try <strong>Juniper</strong> to find sample groups, or enter a new name.</>:"Use the community name as listed in TalentLMS."}</p><div className="actions"><button className="primary" disabled={busy||(!state.connected&&!state.lastImport)||name.trim().length<2}><Search size={17}/>{busy?"Searching…":"Search groups"}</button></div></form>
 {found && state.connected && state.lastImport && !found.some(group=>group.exact) && <button className="textBtn" disabled={busy} onClick={()=>search(name,true)}>Check TalentLMS for newer groups</button>}
 {found&&<SearchResult key={name.trim()} name={name.trim()} groups={found} busy={busy} choose={pick} openGuide={openGuide} createGuide={saveCurrent} refine={()=>{H(null);const field=document.getElementById("community") as HTMLInputElement;field.focus();field.select();}}/>}</div>{step===1&&training?
 <TrainingPicker name={chosenName} existing={gid!==null} training={training} add={addCourses} remove={removeCourses}
   setAdd={setAddCourses} setRemove={setRemoveCourses} busy={busy} preparingReview={guideTask==="review"} back={()=>correcting?back():F(0)} backLabel={correcting?"Back to guide":"Back to search"}
   saveCurrent={gid&&!state.guides.some(g=>g.gid===gid)?()=>saveCurrent(gid):undefined} review={review}/>:step===2&&plan&&<><div className="cardIcon"><ListChecks/></div><h2>Review course changes</h2><p className="muted">{plan.gid?"Update group":"Create group"} · {plan.name}</p>{(["add","remove","keep"] as const).map(k=><div className="reviewRow" key={k}><strong>{{add:"Add",remove:"Remove",keep:"Keep"}[k]}</strong><span>{plan.diff[k].map(id=>plan.names[id]||"Course "+id).join(", ")||"None"}</span></div>)}<p className="fieldHelp">{plan.people>0?"New courses will be assigned automatically to "+plan.people+" current group member"+(plan.people===1?".":"s."):"Automatic enrollment is on for this group."}</p>{!plan.canApply&&<p className="fieldHelp">{state.readOnly?"The LMS connection is read-only.":plan.gid&&!state.admin?"An administrator handles course changes to an existing LMS group.":"Live changes are unavailable for this request."}</p>}<div className="actions"><button className="secondary" disabled={busy} onClick={()=>F(1)}>Back to courses</button><button className="primary" disabled={busy||!plan.canApply} onClick={()=>void act(()=>run(plan.id),"apply")}>{busy?"Creating guide…":"Confirm Guide Creation"}</button></div></>}
 </>}</section></div><aside className="guidecard">{mini}<div className="guidebody"><div className="minor"><FileText size={15}/> Community handout</div><h2>LMS access guide</h2><p>Screenshots walk staff through registration, email validation, and joining their group with the community key.</p><button className="secondary" disabled={busy} onClick={sample}><Download size={16}/> Sample PDF</button></div></aside></div></div>
 {tab==="Request History"&&<section className="card"><label htmlFor="filter">Find a request</label><input id="filter" value={filter} onChange={e=>L(e.target.value)} placeholder="Search by community name"/><div className="records">{state.jobs.filter(j=>j.name.toLowerCase().includes(filter.toLowerCase())).map(j=><button disabled={busy} className="record" key={j.id} onClick={()=>void act(()=>view(j.id))}><div><b>{j.name}</b><small>{new Date(j.created!).toLocaleDateString()}</small></div><span>{j.label}</span></button>)}{!state.jobs.some(j=>j.name.toLowerCase().includes(filter.toLowerCase()))&&<p className="muted">No matching requests.</p>}</div></section>}
 {tab==="Management"&&managesAccess&&<section className="card">{state.admin&&<div className="tabs">{["User access","Connection","Product courses","Guide import","Report access"].map(s=><button className={section===s?"selected":""} key={s} disabled={busy} onClick={()=>nav("Management",{section:s})} aria-pressed={section===s}>{s}</button>)}</div>}
 {state.admin&&section==="Guide import"?<><div className="cardIcon"><FolderOpen/></div><h2>Import LMS groups</h2>
   <p className="muted">Add a shared guide for each TalentLMS group. Existing guides keep their links. Team members search the imported list and see current courses when they open a guide.</p>
   {state.lastImport&&<p className="fieldHelp">Last import {new Date(state.lastImport).toLocaleString()}</p>}
   <div className="actions"><button disabled={busy||!state.connected} className="primary" onClick={()=>void act(async()=>{
     const result=await api("importGroupGuides");await refresh();
     N(result.total+" LMS groups checked. "+result.added+" guides added. "+result.existing+" existing guides kept.");
   })}>{busy?"Importing groups…":"Import all LMS groups"}</button><button className="secondary" disabled={busy} onClick={()=>nav("Guide Repository")}>Open guide repository</button></div>
   {state.overnight&&<section className="guideHistory"><h3>Last overnight check</h3>
     <p>{new Date(state.overnight.checkedAt).toLocaleString()} · {state.overnight.total.toLocaleString()} LMS groups checked.</p>
     <p>{state.overnight.baseline?"Saved the initial group list for future comparisons.":state.overnight.outsidePortal.length+" newly observed groups without a portal creation request."}</p>
     {state.overnight.outsidePortal.length>0&&<ul>{state.overnight.outsidePortal.map(group=><li key={group.id}><a href={"?guide="+group.id} onClick={e=>{if(!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();openGuide(group.id);}}}>{group.name}</a></li>)}</ul>}
   </section>}
   {!state.connected&&<p className="fieldHelp">Connect TalentLMS before importing groups.</p>}
 </>:state.admin&&section==="Connection"&&(state.local||!state.liveEnabled)?<><div className="cardIcon"><Plug/></div><h2>{state.local?"Local sample catalog":"Live connection disabled"}</h2><p className="muted">{state.local?"Group searches, course changes, and enrollment use sample records stored on this Mac.":"Live access requires pilot approval and server configuration."}</p>{state.local&&<div className="connectionState"><CheckCircle2 size={18}/> Sample catalog ready</div>}</>:state.admin&&section==="Connection"?<><div className="cardIcon"><Plug/></div><h2>TalentLMS connection</h2><p className="muted">{state.pilotAvailable?"Administrator pilot connection to ":state.readOnly?"Read-only connection to ":"API connection to "}{state.apiHost}</p><p className="stat">{state.connected?"REST API key saved":"Awaiting REST API key"}</p><label htmlFor="apiKey">{state.connected?"Replace REST API key":"REST API key"}</label><input id="apiKey" type="password" value={key} onChange={e=>K(e.target.value)} autoComplete="new-password" placeholder="Paste the key from the API tile"/><p className="fieldHelp">In TalentLMS, open Account &amp; Settings → Integrations → API. Enable the API, save, and copy the REST API key from that tile. The xAPI integration uses a different credential. This test reads groups and courses and saves the encrypted key after both checks pass.</p><div className="actions"><button disabled={busy||!key.trim()} className="primary" onClick={()=>void act(async()=>{await api("connect",{key});K("");await refresh();N("Verified access to groups and courses. API key saved.");})}>{busy?"Checking…":"Test and save key"}</button><button disabled={busy} className="secondary" onClick={()=>void act(async()=>{const result=await api("checkApiAddress");N(result.message);})}>Check API address</button>{state.connected&&<button disabled={busy} className="secondary" onClick={()=>void act(async()=>{await api("ping");N("TalentLMS responded successfully.");})}>Test saved connection</button>}</div></>:state.admin&&section==="Report access"?<ReportAccess users={state.users} guides={state.guides} lookup={api}/>:state.admin&&section==="Product courses"?<><div className="cardIcon"><BookOpen/></div><h2>Product course mappings</h2><p className="muted">Use one row per product and course. A shared course belongs on each applicable product row.</p><label htmlFor="courseRows">Product, course code, course name</label><textarea id="courseRows" value={sheet} onChange={e=>Y(e.target.value)} rows={8} spellCheck={false}/><p className="fieldHelp">Paste three spreadsheet columns or import a CSV. Saving replaces the mapping table. Review matches course codes against the {state.local?"sample":"TalentLMS"} catalog.</p><div className="actions"><button className="primary" disabled={busy} onClick={()=>void act(async()=>{const rows=parseTable(sheet);await api("mapping",{rows,previous:state.rows});const saved=await refresh();Y(formatTable(saved.rows));N(saved.rows.length+" product-course mappings saved.");})}>Save mappings</button><label className="secondary fileLabel">Import CSV<input type="file" accept=".csv,.tsv,.txt" onChange={e=>{const f=e.target.files?.[0];if(f)void act(async()=>{const rows=parseTable(await f.text());Y(formatTable(rows));N("Import loaded. Review the rows and save mappings.");});}}/></label></div><div className="option"><button disabled={busy||!state.connected} className="textBtn" onClick={()=>void act(async()=>{C(await api("catalog"));N(state.local?"Sample course catalog loaded.":"Course catalog loaded.");})}>Look up {state.local?"sample":"live"} course codes</button>{liveCourses.length>0&&<div className="scrollTable"><table><thead><tr><th>Course code</th><th>Course name</th></tr></thead><tbody>{liveCourses.map((c,i)=><tr key={i}><td>{c.code}</td><td>{c.name}</td></tr>)}</tbody></table></div>}</div></>:<UserAccess users={state.users} admin={state.admin} busy={busy} local={state.local} api={api} change={changeAccess}/>}

 </section>}
 </main></div><footer className="portalFooter">© 2026 Sentrics. All rights reserved.</footer></>;
}
