import { apiHost, matches, checkApiAddress, makeLms, verifyConnection, clean, normalize, fail, idOf, groupKey, autoStatus, courseDiff, cleanMappings, resolveProducts } from "./lms.mjs";
import {listGuides,guideRevisions,recordExistingGuide,hasSavedGuide,importGroupGuides,lastOvernightCheck} from "./guide-library.mjs";
import {communityProgress} from "./progress.mjs";
import {changeAccess} from "./access.mjs";
import {trainingOptions, explicitCoursePlan} from "./training.mjs";
import { seal, unseal } from "./vault.mjs";

const sorted=xs=>[...new Set(xs)].sort((a,b)=>a-b);
const same=(a,b)=>JSON.stringify(sorted(a))===JSON.stringify(sorted(b));
const MAX_WRITES=8;
const keyForNewGroup=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>"23456789ABCDEFGHJKLMNPQRSTUVWXYZ"[v%32]).join("");
const statusMessage={setup:"Checking group settings",courses:"Updating group courses",members:"Assigning training to current members",verify:"Verifying the access guide",manual:"Ready to finish the guide",done:"Guide ready"};
/** @param {any} env @param {any} identity @param {any} input
 * @param {ReturnType<typeof import("./local-lms.mjs").localLms> | null} previewLms */
export async function handlePortal(env, identity, input, previewLms=null) {
  const db=env.DB;
  if(!identity?.userId||!identity.email)fail("Sign in to open the staff portal.",401);
  if(!db)fail("The portal database is unavailable.",503);
  const email=normalize(identity.email);
  const ownerEmail=normalize(env.PORTAL_OWNER_EMAIL);
  const admin=!!ownerEmail && email===ownerEmail;
  const stmt=(s,...v)=>db.prepare(s).bind(...v);
  const first=(s,...v)=>stmt(s,...v).first();
  const all=async(s,...v)=>(await stmt(s,...v).all()).results;
  const run=(s,...v)=>stmt(s,...v).run();
  const get=async k=>(await first("SELECT value FROM settings WHERE key=?",k))?.value;
  const set=(k,v)=>run("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",k,v);
  if(!input || typeof input !== "object" || Array.isArray(input))fail("Submit a portal request.");
  const action=input.action;
  const local=Boolean(previewLms);
  const pilot=!local && env.TALENTLMS_MODE==="pilot";
  const staffPilot=!local && env.TALENTLMS_MODE==="guide_pilot";
  const readOnly=!local && env.TALENTLMS_MODE==="read_only";
  const canWriteRequest=action==="advance" || action==="confirmSetting";
  let pilotNames=[];
  if(pilot && admin){
    try{
      const names=JSON.parse(env.TALENTLMS_PILOT_COMMUNITIES??"[]");
      if(Array.isArray(names) && names.every(name=>typeof name==="string" && clean(name).length>=2 && clean(name).length<=79))
        pilotNames=names.map(clean);
    }catch{ /* An invalid list enables no communities. */ }
  }
  const allowedNames=new Set(pilotNames.map(normalize));
  const canApply=(name,newGroup)=>local || env.TALENTLMS_MODE==="live" ||
    (staffPilot && (admin || newGroup)) || (pilot && admin && allowedNames.has(normalize(name)));
  const liveEnabled=!local && (readOnly || pilot || staffPilot || env.TALENTLMS_MODE==="live") && !(await get("demo_seed_v1"));
  const access=admin?null:await first("SELECT role,report_groups FROM portal_access WHERE email=?",email);
  const role=admin?"admin":access?.role;
  const reportGroups=Object.entries(JSON.parse(access?.report_groups??"{}")).map(([id,name])=>({id:Number(id),name}));
  if(!["admin","manager","team_member"].includes(role))fail("Ask a portal manager to grant you access.",403);
  const managesAccess=admin||role==="manager";
  const mappings=async()=>JSON.parse(await get("products")??"[]");
  if(action==="guideIndex")return listGuides(db);
  if(action==="state"){
    const guides=await listGuides(db);
    const latest=new Set(guides.map(guide=>guide.latestRequest));
    const requests=await all("SELECT id,name,status,created FROM requests WHERE status!='draft' ORDER BY created DESC,rowid DESC");
    const jobs=requests.map(r=>({...r,label:r.status==="done"&&!latest.has(r.id)?"Previous revision":statusMessage[r.status]}));
    const users=managesAccess?await all("SELECT email,role FROM portal_access WHERE email!=? ORDER BY email",ownerEmail):[];
    if(managesAccess&&ownerEmail)users.unshift({email:ownerEmail,role:"admin"});
    return {admin,role,email,local,liveEnabled,readOnly:readOnly || (pilot && !allowedNames.size),pilotAvailable:staffPilot || allowedNames.size>0,reportGroups,apiHost,connected:local||Boolean(liveEnabled && (env.TALENTLMS_API_KEY||await get("connection"))),
      overnight:admin?await lastOvernightCheck(db):null,lastImport:Number(await get("group_import_at"))||null,rows:await mappings(),guides,jobs,users,managers:admin?users.filter(user=>user.role==="manager").map(user=>user.email):[]};
  }
  if(["reportAccess","setReportAccess","overnightGroupCheck","importGroupGuides","connect","checkApiAddress","ping","catalog","mapping","manager","confirmSetting"].includes(action)&&!admin)fail("Administrator access required.",403);
  if(action==="updateAccess"){
    await changeAccess(db,{email,role},ownerEmail,input);
    return {};
  }
  // Older administrator screens use this action to add or revoke managers.
  if(action==="manager"){
    const addr=normalize(input.email);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)||addr.length>254||addr===ownerEmail)fail("Enter a manager’s sign-in email.");
    const previous=(await first("SELECT role FROM portal_access WHERE email=?",addr))?.role??null;
    if(input.remove ? previous==="manager" : previous!=="manager")
      await changeAccess(db,{email,role},ownerEmail,{email:addr,previous,role:input.remove?null:"manager"});
    return {};
  }
  if(action==="mapping"){const rows=cleanMappings(input.rows);
    const old=await get("products")??"[]";
    if(JSON.stringify(input.previous)!==old)fail("Someone updated the catalog. Refresh before saving.",409);
    const write=await run("INSERT INTO settings (key,value) VALUES('products',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE value=?",JSON.stringify(rows),old);
    if(!write.meta.changes)fail("The catalog changed. Refresh before saving.",409);return {};
  }
  if(action==="checkApiAddress"){
    if(!liveEnabled)fail("Live TalentLMS access is disabled.",403);
    return checkApiAddress();
  }
  if(action==="connect"&&!liveEnabled)fail("Live TalentLMS access is disabled.",403);
  if(action==="connect"){const key=String(input.key??"").trim();if(key.length<8||key.length>512)fail("Enter the REST API key from the API tile.");
    await verifyConnection(makeLms(key,fetch,true));
    await set("connection",await seal(key,env.LMS_VAULT_KEY));return {ok:true};
  }
  if(action==="libraryDetail"){
    const gid=readGroupId(input.groupId);
    const revisions=await guideRevisions(db,gid);
    const imported=await first("SELECT name,updated FROM imported_guides WHERE gid=?",gid);
    if(!revisions.length&&!imported)fail("No saved guide for this group.",404);
    return {gid,revisions,imported};
  }
  let recipient="";
  if(action==="reportAccess" || action==="setReportAccess"){
    recipient=normalize(input.email);
    const account=await first("SELECT report_groups FROM portal_access WHERE email=?",recipient);
    if(!account)fail("Choose a current team member or manager.",404);
    if(action==="reportAccess")return JSON.parse(account.report_groups);
    if(typeof input.grant!=="boolean" || !readGroupId(input.groupId))fail("Choose a community and access change.");
    if(!input.grant){
      await run("UPDATE portal_access SET report_groups=json_remove(report_groups,?) WHERE email=?",'$."'+input.groupId+'"',recipient);
      return {};
    }
  }
  if(action==="reportSearch"){
    const query=clean(input.name);
    if(query.length<2 || query.length>150)fail("Enter a community name between 2 and 150 characters.");
    if(!admin)return matches(reportGroups,query).map(({id,name})=>({id,name}));
  }
  const searchGroups=action==="search"||action==="searchLive"||action==="reportSearch";
  const term=searchGroups?clean(input.name):"";
  if(searchGroups&&(term.length<2||term.length>150))fail("Enter a community name between 2 and 150 characters.");
  if((action==="search" || (action==="reportSearch" && !input.live)) && !allowedNames.has(normalize(term))){
    const lastImport=Number(await get("group_import_at"));
    if(lastImport){
      const guides=(await listGuides(db)).filter(guide=>guide.updated>=lastImport);
      return matches(guides.map(guide=>({id:guide.gid,name:guide.name})),term).map(group=>({...group,hasGuide:true}));
    }
  }
  if(!local&&!liveEnabled)fail("Live TalentLMS access is disabled.",403);
  if(canWriteRequest && (readOnly || (pilot && !(admin && allowedNames.size))))fail("This TalentLMS connection is read-only.",403);
  const credential=local?null:(await unseal(await get("connection"),env.LMS_VAULT_KEY) || env.TALENTLMS_API_KEY);
  let lms=previewLms??makeLms(credential,fetch,true);
  if(action==="communityProgress"){
    const gid=readGroupId(input.groupId);
    if(!gid)fail("Select a community to view progress.");
    const authorized=async()=>admin || Boolean(await first("SELECT 1 AS ok FROM portal_access WHERE email=? AND json_extract(report_groups,?) IS NOT NULL",email,'$."'+gid+'"'));
    if(!await authorized())fail("You do not have report access for this community.",403);
    const report=await communityProgress(lms,gid,input.page??1);
    if(!await authorized())fail("Report access changed. Search for the community again.",403);
    return report;
  }
  if(action==="setReportAccess"){
    const gid=readGroupId(input.groupId);
    const group=await lms.one("groups/"+gid);
    const saved=await run("UPDATE portal_access SET report_groups=json_set(report_groups,?,?) WHERE email=?",'$."'+gid+'"',clean(group.name),recipient);
    if(!saved.meta.changes)fail("This person’s portal access changed. Refresh before assigning a community.",409);
    return {};
  }
  if(action==="catalog")return (await lms.list("courses")).map(c=>({code:c.code??"",name:c.name??"",id:idOf(c,"course")}));
  if(action==="ping"){if(local)await lms.list("groups");else await verifyConnection(lms);return {ok:true};}
  if(action==="overnightGroupCheck")return importGroupGuides(db,lms,{overnight:true});
  if(action==="importGroupGuides")return importGroupGuides(db,lms);
  if(searchGroups){
    const [groups,guides]=await Promise.all([lms.findGroups(term),listGuides(db)]);
    const savedIds=new Set(guides.map(guide=>guide.gid));
    return groups.map(group=>({...group,hasGuide:savedIds.has(group.id)}));
  }
  const coursesOf=async id=>(await lms.list("groups/"+id+"/courses")).map(c=>({id:idOf(c,"course"),name:c.name??c.course?.name??c.course_name,code:c.code??c.course?.code??c.course_code}));
  function readGroupId(value){
    if(value==null)return null;
    if(!Number.isSafeInteger(value)||value<1)fail("Select a group from the search results.");
    return value;
  }
  async function checkNewGroup(name,reviewedMatches){
    const found=await lms.findGroups(name);
    if(found.some(group=>group.exact))fail("This group already exists. Search again and select the existing group.",409);
    if(reviewedMatches!==undefined && (!Array.isArray(reviewedMatches) || found.some(group=>!reviewedMatches.includes(group.id))))
      fail("A possible match needs review. Search for the community again.",409);
  }
  if(["currentAssignments","saveCurrentGuide","downloadCurrentGuide"].includes(action)){
    const gid=readGroupId(input.groupId);
    if(!gid)fail("Choose an existing group.");
    if(action!=="saveCurrentGuide" && !(await hasSavedGuide(db,gid)))
      fail("No saved guide for this group.",404);
    const [group,courses]=await Promise.all([lms.one("groups/"+gid),coursesOf(gid)]);
    const active=await first("SELECT id FROM requests WHERE active IS NOT NULL AND (CAST(json_extract(payload,'$.gid') AS INTEGER)=? OR active=?)",gid,normalize(group.name));
    const key=groupKey(group);
    if(action==="currentAssignments")return {name:group.name,courses,checkedAt:Date.now(),auto:autoStatus(group),hasKey:Boolean(key),openRequest:active?.id??null};
    if(active)fail("Finish the open request before saving or printing this guide.",409);
    if(!key)fail("The group needs a verified key before saving or printing its guide.",409);
    if(action==="downloadCurrentGuide")return {name:group.name,key};
    await recordExistingGuide(db,{id:gid,name:group.name},courses,identity.userId);
    if(!(await hasSavedGuide(db,gid)))fail("A request is open for this group. Resume the request from history.",409);
    return {gid};
  }
  async function courseInputs(gid){
    const [current,rows]=await Promise.all([gid?coursesOf(gid):[],mappings()]);
    const needsCatalog=rows.length>0||current.some(course=>!course.name||course.code===undefined);
    return {current,rows,catalog:needsCatalog?await lms.list("courses"):[]};
  }
  if(action==="training"){
    const gid=readGroupId(input.groupId);
    const {current,rows,catalog}=await courseInputs(gid);
    return trainingOptions(current,rows,catalog);
  }
  if(action==="preview"){
    let name=clean(input.name);if(name.length<2||name.length>150)fail("Enter a community name between 2 and 150 characters.");
    const gid=readGroupId(input.groupId);
    const explicit=input.addCourseCodes!==undefined || input.addCourseIds!==undefined || input.removeCourseIds!==undefined;
    const reviewedMatches=explicit?(input.reviewedMatches??[]):undefined;
    if(gid){const group=await lms.one("groups/"+gid);name=group.name;}
    else {if(name.length>79)fail("A new TalentLMS group name must be 79 characters or fewer.");await checkNewGroup(name,reviewedMatches);}
    const {current,rows,catalog}=await courseInputs(gid);
    let plan;
    if(explicit){
      plan=explicitCoursePlan(trainingOptions(current,rows,catalog),input);
    }else{
      // Support product-based reviews from previously opened versions of the portal.
      const want=input.products,old=input.retire??[];
      if(!Array.isArray(want)||!Array.isArray(old)||!(want.length||old.length)||[...want,...old].some(x=>typeof x!=="string")||want.some(w=>old.map(normalize).includes(normalize(w))))fail("Choose products to add or retire.");
      if(!gid&&old.length)fail("A new group has no retired products.");
      const target=resolveProducts(rows,want,catalog),retired=resolveProducts(rows,old,catalog,true);
      if(!target.size&&!retired.size)fail("Choose at least one mapped product.");
      const retiring=new Set(old.map(normalize));
      const sharedCodes=new Set(rows.filter(row=>!retiring.has(normalize(row.product))).map(row=>normalize(row.code)));
      for(const course of catalog)if(sharedCodes.has(normalize(course.code)))retired.delete(idOf(course,"course"));
      plan={diff:courseDiff(current.map(c=>c.id),[...target.keys()],[...retired.keys()]),
        names:Object.fromEntries([...current.map(c=>[c.id,c.name]),...retired,...target]),products:want,want:[...target.keys()]};
    }
    const {diff,names,products}=plan;
    const people=gid&&diff.add.length?(await lms.list("groups/"+gid+"/users")).length:0;
    const state={gid,name,old:current.map(c=>c.id),...plan,reviewedMatches,retire:input.retire??[],auto:true,people,rows:JSON.stringify(rows),key:gid?null:keyForNewGroup(),memberIndex:0};
    const id=crypto.randomUUID();await run("INSERT INTO requests(id,name,status,payload,author,created) VALUES(?,?,'draft',?,?,?)",id,name,JSON.stringify(state),identity.userId,Date.now());
    return {id,name,gid,canApply:canApply(name,gid===null),diff,names,products,retire:state.retire,auto:state.auto,people};
  }
  const id=String(input.id??"");const job=await first("SELECT * FROM requests WHERE id=?",id);
  if(!job||(job.status==="draft"&&job.author!==identity.userId))fail("Request not found.",404);
  const data=JSON.parse(job.payload);
  if(action==="guide"){
    if(job.status!=="done")fail("Finish this request before downloading the guide.",409);
    const group=await lms.one("groups/"+data.gid);const key=groupKey(group);if(!key)fail("This group has no active group key. Check TalentLMS.",409);
    return {name:group.name,key};
  }
  // New-group requests retain their generated key after TalentLMS assigns a group ID.
  const permitted=canApply(data.name,Boolean(data.key)) && (!(pilot || staffPilot) || job.author===identity.userId);
  if(canWriteRequest){
    if(!permitted)fail("This account does not have permission to apply this request.",403);
    if((pilot || staffPilot) && data.gid){
      const target=await lms.one("groups/"+data.gid);
      if(normalize(target.name)!==normalize(data.name))fail("The group name changed. Review the group before continuing.",409);
    }
    lms=previewLms??makeLms(credential,fetch,false);
  }
  if(action==="detail")return {id,name:job.name,canApply:permitted,status:job.status,label:statusMessage[job.status],gid:data.gid,products:data.products,auto:job.status==="done"?data.auto:true};
  // A tab from an older release may still submit the retired confirmation button.
  if(action==="confirmSetting" && job.status!=="manual")fail("Refresh this request before continuing.",409);
  if(!canWriteRequest)fail("Unknown request.");
  if(job.status==="done")return {status:"done",label:statusMessage.done};

  async function checkGuideGroup(gid){
    let group=await lms.one("groups/"+gid);
    if(autoStatus(group)===false && lms.setAutoEnroll){
      await lms.setAutoEnroll(gid,true);
      group=await lms.one("groups/"+gid);
    }
    if(!groupKey(group))fail("The group has no sign-up key. Contact Learning & Development with the community name.",409);
    // Some tenants omit the enrollment flag on reads, including after creating with auto_sync enabled.
    if(autoStatus(group)===false)fail("Automatic enrollment is off for this group. Contact Learning & Development with the community name.",409);
  }
  const lock=crypto.randomUUID(),now=Date.now();
  if(job.status==="draft"){
    if(now-job.created>60*60*1000||data.rows!==JSON.stringify(await mappings()))fail("The review expired or mappings changed. Review a new request.",409);
    if(data.gid&&!same((await coursesOf(data.gid)).map(c=>c.id),data.old))fail("Group courses changed. Start a fresh review before submitting.",409);
    if(!data.gid)await checkNewGroup(data.name,data.reviewedMatches);
    const busy=await first("SELECT id FROM requests WHERE active=?",normalize(data.name));
    if(busy&&busy.id!==id)fail("Another request is open for this community. Resume it from Request history.",409);
    try{await run("UPDATE requests SET status='setup',active=? WHERE id=? AND status='draft'",normalize(data.name),id);}catch{fail("Another request is open for this community. Open Request history.",409);}
  }
  const acquired=await run("UPDATE requests SET lock=?,expires=? WHERE id=? AND expires<=? AND status NOT IN ('done','draft')",lock,now+240000,id,now);
  if(!acquired.meta.changes)fail("This request is being processed. Refresh its status shortly.",409);
  try {
    const live=await first("SELECT status,payload FROM requests WHERE id=?",id);
    const s=JSON.parse(live.payload);
    // Resume previously paused requests with the same group, course plan and lock.
    let stage=live.status==="manual"?"setup":live.status;
    // Recheck settings and member enrollment when resuming an older opt-out request.
    if(s.auto!==true){
      s.auto=true;s.memberIndex=0;stage="setup";
    }
    if(stage==="setup"){
      if(!s.gid){
        const existing=(await lms.findGroups(s.name)).filter(g=>g.exact);
        if(existing.length){const g=await lms.one("groups/"+existing[0].id);if(groupKey(g)!==s.key)fail("A different group now uses this name. Review the group in TalentLMS.",409);s.gid=existing[0].id;}
        else {const g=await lms.one("groups","POST",{name:s.name,key:s.key,auto_sync:true});s.gid=idOf(g,"group");}
      }
      await checkGuideGroup(s.gid);
      stage="courses";
    }else if(stage==="courses"){
      const ids=(await coursesOf(s.gid)).map(c=>c.id);
      const add=s.diff.add.filter(i=>!ids.includes(i));const remove=s.diff.remove.filter(i=>ids.includes(i));
      const ops=[...add.map(i=>[i,"POST"]),...remove.map(i=>[i,"DELETE"])];
      for(const [cid,method] of ops.slice(0,MAX_WRITES))await lms.call("group-courses",method,{group_id:s.gid,course_id:cid});
      if(!ops.length)stage=s.diff.add.length?"members":"verify";
    }else if(stage==="members"){
      const cid=s.diff.add[s.memberIndex];
      if(cid==null)stage="verify";
      else{
        const users=(await lms.list("groups/"+s.gid+"/users")).map(u=>idOf(u,"user"));
        const enrolled=new Set((await lms.list("courses/"+cid+"/users")).map(u=>idOf(u,"user")));
        const missing=users.filter(u=>!enrolled.has(u));
        for(const uid of missing.slice(0,MAX_WRITES))await lms.call("enrollments","POST",{course_id:cid,user_id:uid,role:"learner"});
        if(!missing.length)s.memberIndex++;
      }
    }else if(stage==="verify"){
      const verifiedCourses=await coursesOf(s.gid);
      const ids=verifiedCourses.map(c=>c.id);
      if(![...s.want,...s.diff.keep].every(i=>ids.includes(i))||s.diff.remove.some(i=>ids.includes(i)))fail("TalentLMS course assignments differ from the approved review. Check the group before retrying.",409);
      await checkGuideGroup(s.gid);
      stage="done";
      if(s.diff.add.length){
        const members=(await lms.list("groups/"+s.gid+"/users")).map(row=>idOf(row,"user"));
        for(const [index,cid] of s.diff.add.entries()){
          const enrolled=new Set((await lms.list("courses/"+cid+"/users")).map(row=>idOf(row,"user")));
          if(members.some(uid=>!enrolled.has(uid))){s.memberIndex=index;stage="members";break;}
        }
      }
      if(stage==="done"){
        s.verifiedAt=Date.now();
        s.verifiedCourses=verifiedCourses;
      }
    }
    const saved=await run("UPDATE requests SET status=?,payload=?,active=CASE WHEN ?='done' THEN NULL ELSE active END,lock=NULL,expires=0 WHERE id=? AND lock=?",stage,JSON.stringify(s),stage,id,lock);
    if(!saved.meta.changes)fail("The request lock expired. Refresh before continuing.",409);
    return {status:stage,label:statusMessage[stage]};
  }finally{await run("UPDATE requests SET lock=NULL,expires=0 WHERE id=? AND lock=?",id,lock);}
}
