import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { configuredCourseChoices } from "../server/training.mjs";
import { handlePortal } from "../server/portal.mjs";
import { initializePreview, localLms } from "../server/local-lms.mjs";
import { parseTable, formatTable } from "../server/catalog-text.mjs";

const migration = readFileSync(new URL("../drizzle/0000_sleepy_moondragon.sql",import.meta.url),"utf8");
const accessMigration=readFileSync(new URL("../drizzle/0001_portal_access.sql",import.meta.url),"utf8");
const guideMigration=readFileSync(new URL("../drizzle/0002_imported_guides.sql",import.meta.url),"utf8");
const reportMigration=readFileSync(new URL("../drizzle/0003_community_report_access.sql",import.meta.url),"utf8");
const owner = {userId:"owner",email:"owner@example.test"};
const manager = {userId:"pm",email:"pm@example.test"};

// SQLite runs the actual schema and SQL without changing the preview database.
async function workspace(t,initialManager) {
  const sql = new DatabaseSync(":memory:");
  t.after(()=>sql.close());
  const db = {
    prepare(query) {
      const bound=(args=[])=>({
        bind:(...values)=>bound(values), first:()=>sql.prepare(query).get(...args)??null,
        all:()=>({results:sql.prepare(query).all(...args)}), run:()=>({meta:sql.prepare(query).run(...args)}),
      });
      return bound();
    },
    batch(statements) {
      sql.exec("BEGIN");
      try { for(const stmt of statements)stmt.run();sql.exec("COMMIT"); }
      catch(error){sql.exec("ROLLBACK");throw error;}
    },
  };
  if(initialManager){
    sql.exec(migration);
    sql.prepare("INSERT INTO managers(email) VALUES(?)").run(initialManager);
  }
  await initializePreview(db,migration,accessMigration,guideMigration,reportMigration);
  const env={DB:db,PORTAL_OWNER_EMAIL:owner.email};
  const lms=localLms(db);
  const request=(action,fields={},identity=owner)=>handlePortal(env,identity,{action,...fields},lms);
  const advance=id=>request("advance",{id});
  async function finish(id){
    for(let n=0;n<40;n++){const result=await advance(id);if(result.status==="done")return;}
    assert.fail("Request did not finish.");
  }
  const upgrade=()=>request("preview",{name:"Juniper Grove (Demo)",groupId:1,products:["Ensure"],retire:["CompanionOne"]});
  return {sql,db,env,lms,request,advance,finish,upgrade};
}
const rejectsStatus=(promise,status)=>assert.rejects(promise,error=>error.status===status);

test("upgrade, interrupted write, verified member enrollment and preserved completion", async t=>{
  const {sql,db,lms,request,advance,finish,upgrade}=await workspace(t);
  const plan=await upgrade(), id=plan.id;
  assert.deepEqual(plan.diff,{add:[103],remove:[102],keep:[101,104]});
  assert.equal(plan.people,2);
  await rejectsStatus(request("guide",{id}),409);
  assert.equal((await advance(id)).status,"courses");
  const original=lms.call; let interrupt=true;
  lms.call=async(...args)=>{
    const result=await original(...args);
    if(interrupt){interrupt=false;throw Error("Simulated lost reply after a successful write");}
    return result;
  };
  await assert.rejects(advance(id),/lost reply/);
  assert.equal((await request("state")).jobs[0].status,"courses");
  assert.equal((await request("detail",{id})).status,"courses");
  await finish(id);
  assert.equal((await advance(id)).status,"done");
  assert.deepEqual((await lms.list("groups/1/courses")).map(x=>x.id),[101,103,104]);
  assert.deepEqual((await lms.list("courses/103/users")).map(x=>x.user_id),[21,22]);
  assert.equal(sql.prepare("SELECT completed FROM demo_enrollments WHERE course_id=102 AND user_id=21").get().completed,1);
  assert.deepEqual(await request("guide",{id}),{name:"Juniper Grove (Demo)",key:"DEMO-GROVE"});
  await initializePreview(db,migration,accessMigration,guideMigration,reportMigration);
  assert.deepEqual((await lms.list("groups/1/courses")).map(x=>x.id),[101,103,104]);
});
test("new group, duplicate submissions, close matches and reprinting",async t=>{
  const {lms,request,advance,finish}=await workspace(t);
  const fields={name:"New Sample Community",products:["CompanionOne"],auto:false};
  const a=await request("preview",fields),b=await request("preview",fields);
  await advance(a.id);
  await rejectsStatus(advance(b.id),409);
  await finish(a.id);
  await Promise.all([advance(a.id),advance(a.id)]);
  const [group]=await request("search",{name:fields.name.toUpperCase()});
  assert.ok(group.exact);
  assert.equal(a.auto,true);
  assert.equal((await lms.one("groups/"+group.id)).auto_enroll,1);
  assert.equal((await lms.list("groups")).filter(g=>g.name===fields.name).length,1);
  const guide=await request("guide",{id:a.id});
  assert.ok(guide.key.length>0);assert.deepEqual(guide,await request("guide",{id:a.id}));
  assert.ok((await request("search",{name:"Junpier"})).some(g=>g.id===1));
  await rejectsStatus(request("preview",fields),409);
});
test("retire only, shared courses, and mandatory enrollment even with an old opt-out", async t=>{
  const {request,finish,lms}=await workspace(t);
  const plan=await request("preview",{name:"Juniper Grove",groupId:1,products:[],retire:["CompanionOne"],auto:false});
  assert.deepEqual(plan.diff,{add:[],remove:[102],keep:[101,104]});
  await finish(plan.id);
  const next=await request("preview",{name:"Juniper Grove",groupId:1,products:["Ensure"],auto:false});
  await finish(next.id);
  assert.equal((await lms.one("groups/1")).auto_enroll,1);
  assert.deepEqual((await lms.list("courses/103/users")).map(row=>row.user_id),[21,22]);
});
test("authorization, revocation, leading zeros, mapping edits, and disabled live connection",async t=>{
  const {env,request}=await workspace(t);
  await rejectsStatus(request("state",{},null),401);
  await rejectsStatus(request("state",{},manager),403);
  await request("manager",{email:manager.email});
  assert.equal((await request("state",{},manager)).admin,false);
  for(const action of ["manager","mapping","catalog","connect","confirmSetting"])await rejectsStatus(request(action,{},manager),403);
  await request("manager",{email:manager.email,remove:true});
  await rejectsStatus(request("search",{name:"Juniper"},manager),403);
  const before=(await request("state")).rows;
  const rows=parseTable('Product,Course code,Course name\n"Other",001,"Orientation, shared"');
  assert.equal(rows[0].code,"001"); assert.deepEqual(parseTable(formatTable(rows)),rows);
  const plan=await request("preview",{name:"Mapping Demo",products:["Ensure"]});
  await request("mapping",{previous:before,rows});
  await rejectsStatus(request("mapping",{previous:before,rows}),409);
  await rejectsStatus(request("advance",{id:plan.id}),409);
  await rejectsStatus(request("connect",{key:"example-only"}),403);
  await rejectsStatus(handlePortal({...env,TALENTLMS_MODE:"live"},owner,{action:"ping"}),403);
});
test("a missing enrollment flag finishes in the portal, including previously paused guides",async t=>{
  const {sql,lms,request,advance,finish,upgrade}=await workspace(t);
  delete lms.setAutoEnroll;
  const original=lms.one;
  lms.one=async(...args)=>{const g=await original(...args);delete g.auto_enroll;return g;};
  const {id}=await upgrade();
  assert.equal((await advance(id)).status,"courses");
  sql.prepare("UPDATE requests SET status='manual' WHERE id=?").run(id);
  assert.equal((await request("detail",{id})).label,"Ready to finish the guide");
  await rejectsStatus(request("guide",{id}),409);
  const groupCount=(await lms.list("groups")).length;
  await finish(id);
  assert.equal((await request("guide",{id})).key,"DEMO-GROVE");
  assert.equal((await lms.list("groups")).length,groupCount);
  assert.deepEqual((await lms.list("courses/103/users")).map(row=>row.user_id),[21,22]);
  assert.equal((await request("guideIndex")).length,1);
});
test("an unusable key or explicitly disabled enrollment blocks completion and permits retry",async t=>{
  const {sql,lms,request,advance,finish,upgrade}=await workspace(t);
  const {id}=await upgrade();
  delete lms.setAutoEnroll;
  sql.prepare("UPDATE demo_groups SET auto_enroll=0 WHERE id=1").run();
  await assert.rejects(advance(id),/Automatic enrollment is off/);
  await rejectsStatus(request("guide",{id}),409);
  sql.prepare("UPDATE demo_groups SET auto_enroll=1, key='' WHERE id=1").run();
  await assert.rejects(advance(id),/no sign-up key/);
  await rejectsStatus(request("guide",{id}),409);
  sql.prepare("UPDATE demo_groups SET key='DEMO-GROVE' WHERE id=1").run();
  await finish(id);
  assert.equal((await request("guide",{id})).key,"DEMO-GROVE");
});
test("reconcile a new group after losing its creation response",async t=>{
  const {lms,request,advance,finish}=await workspace(t);
  const original=lms.one;
  let failed=false;
  lms.one=async(...args)=>{
    const group=await original(...args);
    if(args[1]==="POST"&&!failed){failed=true;throw Error("Interrupted creation reply");}
    return group;
  };
  const {id}=await request("preview",{name:"Retry Example",products:["Ensure"]});
  await assert.rejects(advance(id),/Interrupted/);
  await finish(id);
  assert.equal((await lms.list("groups")).filter(g=>g.name==="Retry Example").length,1);
});


test("new group choices use saved mappings and resolve selected codes at live review", async t=>{
  const {request,lms,sql,finish}=await workspace(t);
  const {rows}=await request("state");
  const choices=configuredCourseChoices(rows);
  assert.deepEqual(choices.current,[]);
  const shared=choices.available.filter(course=>course.code==="001");
  assert.equal(shared.length,1);
  assert.deepEqual(shared[0].products,["CompanionOne","Ensure"]);
  const fields={name:"Copper Hollow",groupId:null,seenCourseIds:[],reviewedMatches:[],removeCourseIds:[],addCourseCodes:["001","003"],auto:false};
  const originalCount=(await lms.list("groups")).length;
  const plan=await request("preview",fields);
  assert.deepEqual(plan.diff,{add:[101,103],remove:[],keep:[]});
  assert.equal(plan.auto,true);
  assert.equal((await lms.list("groups")).length,originalCount);
  await rejectsStatus(request("preview",{...fields,addCourseIds:[101]}),400);
  await rejectsStatus(request("preview",{...fields,addCourseCodes:[1]}),400);
  await rejectsStatus(request("preview",{...fields,addCourseCodes:["004"]}),409);
  await rejectsStatus(request("preview",{...fields,name:"Juniper Grove (Demo)"}),409);
  await finish(plan.id);
  const [group]=await request("search",{name:fields.name});
  assert.equal((await lms.one("groups/"+group.id)).auto_enroll,1);
  sql.prepare("INSERT INTO demo_courses VALUES (501,'003','Duplicate course code')").run();
  await rejectsStatus(request("preview",{...fields,name:"Diamond Harbor"}),409);
  const list=lms.list;
  lms.list=async path=>path==="courses"?[{id:101,code:"001"},{id:103,code:"003",status:"inactive"}]:list(path);
  await rejectsStatus(request("preview",{...fields,name:"Diamond Harbor"}),409);
});

test("an older partly applied request switches enrollment on when resumed",async t=>{
  const {request,sql,lms,finish}=await workspace(t);
  const {id}=await request("preview",{name:"Juniper Grove",groupId:1,addCourseCodes:["003"],
    removeCourseIds:[102],seenCourseIds:[101,102,104]});
  sql.prepare("UPDATE requests SET status='courses',payload=json_set(payload,'$.auto',json('false')) WHERE id=?").run(id);
  await lms.setAutoEnroll(1,false);
  await finish(id);
  assert.equal((await lms.one("groups/1")).auto_enroll,1);
  assert.deepEqual((await lms.list("courses/103/users")).map(row=>row.user_id),[21,22]);
});

test("course picker loads all assignments and changes only the named courses", async t=>{
  const {request,finish,lms,sql}=await workspace(t);
  const inventory=await request("training",{groupId:1});
  assert.deepEqual(inventory.current.map(c=>[c.id,c.code]),[[101,"001"],[102,"002"],[104,"004"]]);
  assert.deepEqual(inventory.current[0].products,["CompanionOne","Ensure"]);
  assert.deepEqual(inventory.current[2].products,[]);
  assert.deepEqual(inventory.available.map(c=>c.id),[103]);
  const fields={name:"Juniper Grove (Demo)",groupId:1,seenCourseIds:[101,102,104],addCourseIds:[103],removeCourseIds:[102]};
  const plan=await request("preview",fields);
  assert.deepEqual(plan.diff,{add:[103],remove:[102],keep:[101,104]});
  assert.equal(plan.people,2);
  await finish(plan.id);
  assert.deepEqual((await lms.list("groups/1/courses")).map(c=>c.id),[101,103,104]);
  assert.equal(sql.prepare("SELECT completed FROM demo_enrollments WHERE user_id=21 AND course_id=102").get().completed,1);
  assert.deepEqual((await request("training",{groupId:1})).available.map(c=>c.id),[102]);
});
test("permit individual removal and block stale selections and unavailable additions",async t=>{
  const {request,finish,sql}=await workspace(t);
  const base={name:"Juniper Grove (Demo)",groupId:1,addCourseIds:[],removeCourseIds:[104],seenCourseIds:[101,102,104]};
  const plan=await request("preview",base);
  assert.deepEqual(plan.diff,{add:[],remove:[104],keep:[101,102]});
  await rejectsStatus(request("preview",{...base,removeCourseIds:[103]}),409);
  await rejectsStatus(request("preview",{...base,addCourseIds:[999]}),409);
  await rejectsStatus(request("preview",{...base,addCourseIds:[],removeCourseIds:[]}),400);
  await finish(plan.id);
  await rejectsStatus(request("preview",base),409);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM demo_group_courses WHERE group_id=1").get().n,2);
});
test("an exact search uses its group, similar names require review, an unmatched name creates on apply",async t=>{
  const {request,finish,lms}=await workspace(t);
  const fields={groupId:null,addCourseIds:[103],removeCourseIds:[],seenCourseIds:[],reviewedMatches:[]};
  const results=await request("search",{name:"juniper grove demo"});
  assert.equal(results[0].id,1);assert.equal(results[0].exact,true);
  await rejectsStatus(request("preview",{...fields,name:"JUNIPER GROVE DEMO"}),409);
  const similar=await request("search",{name:"Juniper East"});
  assert.equal(similar.length,2);assert.ok(similar.every(g=>!g.exact));
  await rejectsStatus(request("preview",{...fields,name:"Juniper East"}),409);
  assert.ok((await request("preview",{...fields,name:"Juniper East",reviewedMatches:similar.map(g=>g.id)})).id);
  assert.deepEqual(await request("search",{name:"Copper Hollow"}),[]);
  const before=(await lms.list("groups")).length;
  const plan=await request("preview",{...fields,name:"Copper Hollow"});
  assert.equal((await lms.list("groups")).length,before);
  await finish(plan.id);assert.equal((await lms.list("groups")).length,before+1);
  assert.ok((await request("search",{name:"Copper Hollow"}))[0].exact);
});

test("remove orientation and add Ensure in one request while keeping CompanionOne",async t=>{
  const {request,finish,lms}=await workspace(t);
  const plan=await request("preview",{name:"Juniper Grove (Demo)",groupId:1,seenCourseIds:[101,102,104],
    addCourseIds:[103],removeCourseIds:[101]});
  assert.deepEqual(plan.diff,{add:[103],remove:[101],keep:[102,104]});
  await finish(plan.id);
  assert.deepEqual((await lms.list("groups/1/courses")).map(course=>course.id),[102,103,104]);
});

test("assign Ensure without retaining any CompanionOne courses",async t=>{
  const {request,finish,lms}=await workspace(t);
  const plan=await request("preview",{name:"Juniper Grove (Demo)",groupId:1,seenCourseIds:[101,102,104],
    addCourseIds:[103],removeCourseIds:[101,102]});
  assert.deepEqual(plan.diff,{add:[103],remove:[101,102],keep:[104]});
  await finish(plan.id);
  assert.deepEqual((await lms.list("groups/1/courses")).map(course=>course.id),[103,104]);
});

test("one library guide per group, including earlier requests, repeated saves and concurrent saves",async t=>{
  const {request,sql}=await workspace(t);
  const old={gid:1,name:"Juniper Grove (Demo)",products:["CompanionOne"],names:{101:"Orientation"},diff:{add:[101],remove:[],keep:[]}};
  sql.prepare("INSERT INTO requests(id,name,status,payload,author,created) VALUES(?,?,'done',?,?,?)").run("legacy",old.name,JSON.stringify(old),"pm",1);
  assert.equal((await request("guideIndex")).length,1);
  await request("saveCurrentGuide",{groupId:1});
  const before=await request("libraryDetail",{groupId:1});
  assert.equal(before.revisions.length,1);
  assert.deepEqual(before.revisions[0].courses,["Orientation"]);
  const search=()=>request("search",{name:"Juniper"});
  assert.equal((await search()).find(group=>group.id===2).hasGuide,false);
  await Promise.all([request("saveCurrentGuide",{groupId:2}),request("saveCurrentGuide",{groupId:2})]);
  const guides=await request("guideIndex");
  assert.equal((await search()).find(group=>group.id===2).hasGuide,true);
  assert.equal(guides.length,2);
  assert.equal(guides.find(guide=>guide.gid===2).revisions,1);
  assert.deepEqual((await request("currentAssignments",{groupId:2})).courses,[]);
});

test("a course correction revises the same guide; current assignments reflect external changes",async t=>{
  const {request,finish,lms}=await workspace(t);
  await request("saveCurrentGuide",{groupId:1});
  const draft=await request("preview",{name:"Juniper Grove (Demo)",groupId:1,seenCourseIds:[101,102,104],
    addCourseIds:[103],removeCourseIds:[102]});
  assert.equal((await request("guideIndex"))[0].revisions,1);
  await request("advance",{id:draft.id});
  assert.equal((await request("currentAssignments",{groupId:1})).openRequest,draft.id);
  await rejectsStatus(request("downloadCurrentGuide",{groupId:1}),409);
  await finish(draft.id);
  const guides=await request("guideIndex");
  assert.equal(guides.length,1);assert.equal(guides[0].gid,1);assert.equal(guides[0].revisions,2);
  const {revisions}=await request("libraryDetail",{groupId:1});
  assert.equal(revisions[0].id,draft.id);
  assert.ok(revisions[1].courses.includes("CompanionOne essentials"));
  assert.ok(revisions[0].courses.includes("Ensure essentials"));
  await lms.call("group-courses","DELETE",{group_id:1,course_id:104});
  assert.deepEqual((await request("currentAssignments",{groupId:1})).courses.map(c=>c.id),[101,103]);
  assert.deepEqual(await request("downloadCurrentGuide",{groupId:1}),{name:"Juniper Grove (Demo)",key:"DEMO-GROVE"});
  assert.equal((await request("state")).jobs.find(j=>j.id===revisions[1].id).label,"Previous revision");
  assert.equal((await request("guideIndex"))[0].revisions,2);
});

test("saved guides stay searchable during a connection outage and keep the live error separate",async t=>{
  const {request,env}=await workspace(t);
  await request("saveCurrentGuide",{groupId:1});
  assert.equal((await handlePortal(env,owner,{action:"guideIndex"})).length,1);
  assert.equal((await handlePortal(env,owner,{action:"libraryDetail",groupId:1})).revisions.length,1);
  await rejectsStatus(handlePortal(env,owner,{action:"currentAssignments",groupId:1}),403);
  for(const action of ["guideIndex","libraryDetail","saveCurrentGuide","currentAssignments","downloadCurrentGuide"])
    await rejectsStatus(request(action,{groupId:1},manager),403);
});

test("team members use guides and requests, managers manage team members, only the owner assigns managers",async t=>{
  const {request}=await workspace(t,manager.email);
  const member={userId:"worker",email:"member@example.test"};
  const change=(actor,email,previous,role)=>request("updateAccess",{email,previous,role},actor);
  assert.equal((await request("state",{},manager)).role,"manager");
  await change(manager,member.email.toUpperCase(),null,"team_member");
  const memberState=await request("state",{},member);
  assert.equal(memberState.role,"team_member");
  assert.deepEqual(memberState.users,[]);
  assert.deepEqual(memberState.managers,[]);
  await request("saveCurrentGuide",{groupId:1},member);
  assert.equal((await request("guideIndex",{},member)).length,1);
  const draft=await request("preview",{name:"Juniper Grove (Demo)",groupId:1,addCourseIds:[103],
    removeCourseIds:[102],seenCourseIds:[101,102,104]},member);
  for(let step=0;step<40;step++)if((await request("advance",{id:draft.id},member)).status==="done")break;
  assert.equal((await request("detail",{id:draft.id},member)).status,"done");
  for(const action of ["manager","catalog","connect","ping","mapping","confirmSetting"]){
    await rejectsStatus(request(action,{},member),403);
    await rejectsStatus(request(action,{},manager),403);
  }
  await rejectsStatus(change(member,"new@example.test",null,"team_member"),403);
  await rejectsStatus(change(manager,"new@example.test",null,"manager"),403);
  await rejectsStatus(change(manager,member.email,"team_member","manager"),403);
  await rejectsStatus(change(manager,owner.email,"team_member",null),403);
  await rejectsStatus(change(owner,owner.email,null,"manager"),403);
  await rejectsStatus(change(owner,"extra@example.test",null,"admin"),400);
  await change(owner,member.email,"team_member","manager");
  await rejectsStatus(change(manager,member.email,"team_member",null),409);
  await rejectsStatus(change(manager,member.email,"manager",null),403);
  assert.equal((await request("state",{},member)).role,"manager");
  await change(owner,member.email,"manager","team_member");
  await change(manager,member.email,"team_member",null);
  await rejectsStatus(request("state",{},member),403);
});

test("upgrading existing access and reopening the preview preserve manager changes and revocations",async t=>{
  const {request,db}=await workspace(t,manager.email);
  assert.equal((await request("state",{},manager)).role,"manager");
  await request("updateAccess",{email:manager.email,previous:"manager",role:"team_member"});
  await initializePreview(db,migration,accessMigration,guideMigration,reportMigration);
  assert.equal((await request("state",{},manager)).role,"team_member");
  await request("updateAccess",{email:manager.email,previous:"team_member",role:null});
  await initializePreview(db,migration,accessMigration,guideMigration,reportMigration);
  await rejectsStatus(request("state",{},manager),403);
});

test("read-only pilot checks both catalogs, stores a verified key, and accepts only TalentLMS reads",async t=>{
  const {env,sql}=await workspace(t);
  const databaseConfig={...env,TALENTLMS_MODE:"read_only",LMS_VAULT_KEY:btoa("a".repeat(32))};
  const post=(action,fields={})=>handlePortal(databaseConfig,owner,{action,...fields});
  assert.equal((await post("state")).liveEnabled,false);
  // Use the isolated in-memory store to exercise the configuration of a fresh pilot.
  sql.prepare("DELETE FROM settings WHERE key='demo_seed_v1'").run();
  let rejectCourses=false;
  const paths=[];
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    const target=new URL(url);
    assert.equal(target.origin,"https://sentrics360training.talentlms.com");
    assert.equal(options.method,"GET");
    assert.equal(options.headers["X-API-Version"],"2025-01-01");
    paths.push(target.pathname);
    if(rejectCourses && target.pathname.endsWith("/courses"))return Response.json({unexpected:true});
    return Response.json({_data:[]});
  });
  await post("connect",{key:"test-credential-only"});
  assert.deepEqual(paths,["/api/v2/groups","/api/v2/courses"]);
  const saved=sql.prepare("SELECT value FROM settings WHERE key='connection'").get().value;
  assert.ok(saved&&!saved.includes("test-credential-only"));
  const state=await post("state");
  assert.ok(state.connected&&state.readOnly);
  await post("ping");
  assert.deepEqual(await post("search",{name:"Example"}),[]);
  await rejectsStatus(post("advance",{id:"draft"}),403);
  await rejectsStatus(post("confirmSetting",{id:"draft"}),403);
  rejectCourses=true;
  await rejectsStatus(post("connect",{key:"replacement-test-key"}),502);
  assert.equal(sql.prepare("SELECT value FROM settings WHERE key='connection'").get().value,saved);
  const {makeLms}=await import("../server/lms.mjs");
  const lms=makeLms("fixture",()=>assert.fail("Unexpected LMS write"),true);
  for(const method of ["POST","PATCH","PUT","DELETE"])await rejectsStatus(lms.call("groups",method,{}),403);
});

test("a saved key finds LMS groups before any guides exist and keeps same-name group IDs separate",async t=>{
  const {env,sql}=await workspace(t);
  sql.prepare("DELETE FROM settings WHERE key IN ('demo_seed_v1','products')").run();
  const config={...env,TALENTLMS_MODE:"read_only",LMS_VAULT_KEY:btoa("x".repeat(32))};
  const post=(action,fields={})=>handlePortal(config,owner,{action,...fields});
  const groups=[{id:81,name:"Maple Court"},{id:82,name:"Maple Court"}];
  const courses=[{id:201,name:"Orientation",code:"001"}];
  const paths=new Map([
    ["/api/v2/groups",groups],["/api/v2/courses",courses],
    ["/api/v2/groups/82",{...groups[1],key:"sample-group-key"}],["/api/v2/groups/82/courses",courses]
  ]);
  t.mock.method(globalThis,"fetch",async(input,options)=>{
    const path=new URL(input).pathname;
    assert.equal(options.method,"GET");
    assert.equal(options.headers["X-API-Key"],"sample-rest-key");
    assert.ok(paths.has(path),path);
    return Response.json({_data:paths.get(path)});
  });
  await post("connect",{key:"sample-rest-key"});
  const find=async()=>(await post("search",{name:"Maple Court"})).map(({id,hasGuide})=>[id,hasGuide]);
  assert.deepEqual(await find(),[[81,false],[82,false]]);
  assert.deepEqual(await post("guideIndex"),[]);
  await Promise.all([post("saveCurrentGuide",{groupId:82}),post("saveCurrentGuide",{groupId:82})]);
  assert.deepEqual(await find(),[[81,false],[82,true]]);
  assert.deepEqual((await post("guideIndex")).map(({gid,revisions})=>[gid,revisions]),[[82,1]]);
  assert.deepEqual((await post("currentAssignments",{groupId:82})).courses,courses);
});

test("only the administrator imports groups, and shared group searches use zero LMS calls after import",async t=>{
  const {sql,env,lms,request}=await workspace(t,manager.email);
  const member={userId:"team",email:"team@example.test"};
  await request("updateAccess",{email:member.email,previous:null,role:"team_member"});
  for(const identity of [manager,member])await rejectsStatus(request("importGroupGuides",{},identity),403);
  await request("saveCurrentGuide",{groupId:1});
  assert.deepEqual(await request("importGroupGuides"),{total:2,added:1,existing:1});
  for(const identity of [owner,manager,member]){
    // The hosted adapter has neither a live connection nor a key in this configuration.
    const offline=(action,fields={})=>handlePortal(env,identity,{action,...fields});
    assert.deepEqual((await offline("search",{name:"Juniper"})).map(g=>[g.id,g.hasGuide]),[[1,true],[2,true]]);
    assert.equal((await offline("guideIndex")).length,2);
    assert.equal((await offline("libraryDetail",{groupId:2})).imported.name,"Juniper Terrace (Demo)");
    assert.deepEqual((await request("downloadCurrentGuide",{groupId:2},identity)).name,"Juniper Terrace (Demo)");
  }
  const group=await lms.one("groups","POST",{name:"Sample Orchid",key:"sample-only"});
  assert.deepEqual(await request("search",{name:"Orchid"}),[]);
  assert.equal((await request("searchLive",{name:"Orchid"}))[0].id,group.id);
  sql.prepare("UPDATE demo_groups SET name='Sample Orchid West' WHERE id=?").run(group.id);
  assert.deepEqual(await request("importGroupGuides"),{total:3,added:1,existing:2});
  assert.deepEqual(await request("importGroupGuides"),{total:3,added:0,existing:3});
  assert.equal((await request("search",{name:"Orchid West"}))[0].hasGuide,true);
  assert.equal((await request("guideIndex")).length,3);
  assert.equal((await request("libraryDetail",{groupId:1})).revisions.length,1);
  assert.deepEqual((await request("libraryDetail",{groupId:2})).revisions,[]);
  assert.deepEqual((await request("currentAssignments",{groupId:1})).courses.map(c=>c.id),[101,102,104]);
});

test("nightly comparison includes directly created groups after a manual import and skips portal-created groups",async t=>{
  const {db,request,lms,finish}=await workspace(t,manager.email);
  const {importGroupGuides,lastOvernightCheck}=await import("../server/guide-library.mjs");
  await request("importGroupGuides");
  const time=Date.UTC(2027,0,1,8);
  const check=(started,service=lms)=>importGroupGuides(db,service,{overnight:true,started});
  const first=await check(time);
  assert.equal(first.total,2);
  assert.deepEqual(first.outsidePortal,[]);
  const direct=await lms.one("groups","POST",{name:"Sample Cedar",key:"local-example"});
  const plan=await request("preview",{name:"Sample Rowan",products:["Ensure"]});
  await finish(plan.id);
  await request("importGroupGuides");
  await rejectsStatus(request("overnightGroupCheck",{},manager),403);
  const member={userId:"tester",email:"member@example.test"};
  await request("updateAccess",{email:member.email,previous:null,role:"team_member"});
  await rejectsStatus(request("overnightGroupCheck",{},member),403);
  assert.equal((await request("state",{},member)).overnight,null);
  const day=86400000;
  const failed={...lms,list:async()=>{throw Error("LMS unavailable");}};
  await assert.rejects(check(time+day,failed),/unavailable/);
  assert.deepEqual(await lastOvernightCheck(db),first);
  const second=await check(time+day);
  assert.equal(second.newlySeen,2);
  assert.deepEqual(second.outsidePortal,[{id:direct.id,name:direct.name}]);
  assert.deepEqual(await check(time+day+60000,failed),second);
  assert.equal((await check(time+2*day)).outsidePortal.length,0);
  assert.equal((await request("guideIndex")).length,4);
});

test("the hosted overnight tool uses the signed-in administrator and reads back the committed report",async t=>{
  const {env,sql}=await workspace(t,manager.email);
  sql.prepare("DELETE FROM settings WHERE key='demo_seed_v1'").run();
  const config={...env,TALENTLMS_MODE:"read_only",TALENTLMS_API_KEY:"fixture-key"};
  const {groupCheckTool}=await import("../server/group-check-tool.mjs");
  const call=(method,params,identity)=>groupCheckTool({jsonrpc:"2.0",id:7,method,params},config,identity);
  const catalog=await call("tools/list",{},null);
  const params={name:catalog.result.tools[0].name,arguments:{}};
  for(const identity of [null, manager])assert.ok((await call("tools/call",params,identity)).result.isError);
  assert.equal((await call("tools/call",{...params,arguments:{userId:"owner"}},manager)).error.code,-32602);
  let reads=0;
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    assert.equal(options.method,"GET");assert.equal(new URL(url).pathname,"/api/v2/groups");reads++;
    return Response.json({_data:[{id:47,name:"Sample Springs"}]});
  });
  const reply=await call("tools/call",params,owner);
  const report=JSON.parse(reply.result.content[0].text);
  assert.equal(report.total,1);assert.equal(report.baseline,true);
  assert.deepEqual(JSON.parse((await call("tools/call",params,owner)).result.content[0].text),report);
  assert.equal(reads,1);
  assert.deepEqual((await handlePortal(config,owner,{action:"state"})).overnight,report);
});

test("the tenant address check uses no key and failed catalog checks identify the failing resource",async t=>{
  const {env,request,sql}=await workspace(t);
  const {makeLms,verifyConnection,checkApiAddress}=await import("../server/lms.mjs");
  await rejectsStatus(request("checkApiAddress"),403);
  const config={...env,TALENTLMS_MODE:"read_only",LMS_VAULT_KEY:btoa("k".repeat(32))};
  sql.prepare("DELETE FROM settings WHERE key='demo_seed_v1'").run();
  const safeLog=[];
  t.mock.method(console,"warn",(...args)=>safeLog.push(args));
  const probe=t.mock.method(globalThis,"fetch",async(url,options)=>{
    assert.equal(new URL(url).host,"sentrics360training.talentlms.com");
    assert.equal(options.method,"GET");assert.equal(options.redirect,"manual");
    assert.equal(options.headers["X-API-Key"],undefined);
    return new Response("",{status:401});
  });
  assert.match((await handlePortal(config,owner,{action:"checkApiAddress"})).message,/without a key/);
  await rejectsStatus(handlePortal(config,null,{action:"checkApiAddress"}),401);
  await assert.rejects(checkApiAddress(async()=>new Response("",{status:403})),/403 before a key was sent/);
  probe.mock.restore();
  const credential="fixture-rest-only";
  for(const [status,type,expected] of [
    [401,"application/json",/courses request returned HTTP 401.*API tile/],
    [403,"application/json",/courses request returned HTTP 403.*domain is active/],
    [403,"text/html",/courses request returned HTTP 403.*network access restriction/],
  ]){
    const checked=[];
    const responseLms=makeLms(credential,async(url,options)=>{
      checked.push(new URL(url).pathname);
      assert.equal(options.headers["X-API-Key"],credential);assert.equal(options.redirect,"manual");
      if(checked.length===1)return Response.json({_data:[]});
      return new Response("untrusted upstream content",{status,headers:{"Content-Type":type}});
    },true);
    await assert.rejects(verifyConnection(responseLms),expected);
    assert.deepEqual(checked,["/api/v2/groups","/api/v2/courses"]);
  }
  assert.equal(safeLog.length,3);
  assert.ok(!JSON.stringify(safeLog).includes(credential));
});

test("group search follows TalentLMS pagination and stops at the reported last page even with a next link",async()=>{
  const {makeLms}=await import("../server/lms.mjs");
  const queries=[];
  const lms=makeLms("fixture",async input=>{
    const url=new URL(input);
    assert.equal(url.host,"sentrics360training.talentlms.com");
    queries.push(url.searchParams.get("cursor"));
    const page=queries.length;
    assert.ok(page<=3,"must stop at the advertised last page");
    const groups=Array.from({length:100},(_,i)=>({id:100*page+i,name:"Test Manor "+(100*page+i)}));
    if(page===3)groups[99].name="Manor Lake";
    return Response.json({_data:groups,_meta:{pagination:{page,total_pages:3}},
      _links:{next:"https://training.sentrics.com/api/v2/groups?cursor="+(page+1)}});
  },true);
  const results=await lms.findGroups("Manor Lake");
  assert.deepEqual(queries,[null,"2","3"]);
  assert.equal(results.length,300);assert.equal(new Set(results.map(g=>g.id)).size,300);assert.equal(results[0].name,"Manor Lake");assert.ok(results[0].exact);
});

test("page traversal handles terminal links, missing links, empty results and repeated pages",async()=>{
  const {makeLms}=await import("../server/lms.mjs");
  const items=Array.from({length:100},(_,i)=>({id:i+1}));
  const run=async(responses)=>{
    const read=makeLms("fixture",async()=>{assert.ok(responses.length,"unnecessary page request");return Response.json(responses.shift());},true);
    return read.list("groups");
  };
  assert.deepEqual(await run([{_data:items,_links:{last:"?page%5Bnumber%5D=1",next:"?page%5Bnumber%5D=2"}}]),items);
  assert.deepEqual(await run([{_data:[],_meta:{pagination:{page:1,total_pages:0}},_links:{next:"?page=1"}}]),[]);
  assert.deepEqual(await run([{_data:[{id:4}],_meta:{pagination:{page:1,total_pages:2}}},{_data:[{id:9}],_meta:{pagination:{page:2,total_pages:2}}}]),[{id:4},{id:9}]);
  assert.deepEqual(await run([items,[{id:101}]]),[...items,{id:101}]);
  await assert.rejects(run([items,items]),/repeated the previous page/);
  await assert.rejects(run([{_data:items,_links:{next:"?next=2"}},{_data:[{id:101}],_links:{next:"?next=2"}}]),/repeated a page link/);
});

test("group lookup accepts a documented list beyond the former 500-page limit",async()=>{
  const {makeLms}=await import("../server/lms.mjs");
  let requested=0;
  const lms=makeLms("fixture",async input=>{
    const page=Number(new URL(input).searchParams.get("page[number]"));
    assert.equal(page,++requested);
    return Response.json({_data:[{id:page,name:page===501?"Manor Lake":"Another community"}],
      _meta:{pagination:{page,total_pages:501}}});
  },true);
  const result=await lms.findGroups("manor lake");
  assert.equal(requested,501);assert.equal(result[0].id,501);
});

test("a community needs no product mappings to search and view its assigned courses",async t=>{
  const {request,lms}=await workspace(t);
  const state=await request("state");
  await request("mapping",{previous:state.rows,rows:[]});
  const list=lms.list;
  lms.list=async path=>{assert.notEqual(path,"courses");return list(path);};
  const groups=await request("search",{name:"Juniper Grove"});
  const training=await request("training",{groupId:groups[0].id});
  assert.equal(training.current.length,3);
  assert.deepEqual(training.available,[]);
});

test("reports are limited to assigned communities and access ends on revocation",async t=>{
  const {request,sql,lms}=await workspace(t);
  const member={userId:"member",email:"member@example.test"};
  await request("updateAccess",{email:member.email,previous:null,role:"team_member"});
  await request("updateAccess",{email:manager.email,previous:null,role:"manager"});
  for(const identity of [member,manager]){
    assert.deepEqual(await request("reportSearch",{name:"Juniper",live:true},identity),[]);
    await rejectsStatus(request("setReportAccess",{email:identity.email,groupId:1,grant:true},identity),403);
    await rejectsStatus(request("communityProgress",{groupId:1},identity),403);
    await request("setReportAccess",{email:identity.email,groupId:1,grant:true});
    assert.deepEqual((await request("reportSearch",{name:"Juniper"},identity)).map(g=>g.id),[1]);
    await rejectsStatus(request("communityProgress",{groupId:2},identity),403);
    const report=await request("communityProgress",{groupId:1},identity);
    assert.equal(report.total,2);
    assert.deepEqual(report.learners[0].progress.map(c=>[c.status,c.percent]),[["not_attempted",0],["completed",100],["not_enrolled",null]]);
  }
  await request("setReportAccess",{email:manager.email,groupId:1,grant:false});
  await rejectsStatus(request("communityProgress",{groupId:1},manager),403);
  await request("updateAccess",{email:member.email,previous:"team_member",role:null});
  await request("updateAccess",{email:member.email,previous:null,role:"team_member"});
  await rejectsStatus(request("communityProgress",{groupId:1},member),403);
  await rejectsStatus(request("communityProgress",{groupId:1},null),401);
  for(let i=31;i<40;i++)sql.prepare("INSERT INTO demo_members VALUES(1,?)").run(i);
  const second=await request("communityProgress",{groupId:1,page:2});
  assert.equal(second.learners.length,4);
  const one=lms.one;
  lms.one=async (path,...args)=>path.startsWith("users/")?{unreadable:true}:one(path,...args);
  await rejectsStatus(request("communityProgress",{groupId:1}),502);
});

test("only the administrator applies an exact-name pilot and reaches guide confirmation directly",async t=>{
  const {env,sql,request}=await workspace(t);
  const name="Pilot Community";
  await request("manager",{email:manager.email});
  sql.prepare("DELETE FROM settings WHERE key='demo_seed_v1'").run();
  const config={...env,TALENTLMS_MODE:"pilot",TALENTLMS_PILOT_COMMUNITIES:JSON.stringify([name]),TALENTLMS_API_KEY:"local-fixture"};
  const post=(action,fields={},identity=owner)=>handlePortal(config,identity,{action,...fields});
  let group=null;
  const assigned=new Set(), writes=[];
  const catalog=[{id:101,code:"001",name:"Orientation"},{id:102,code:"002",name:"CompanionOne essentials"},{id:103,code:"003",name:"Ensure essentials"}];
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    const path=new URL(url).pathname.replace("/api/v2/","");
    if(opts.method!=="GET"){
      writes.push(path);
      const body=JSON.parse(opts.body);
      if(path==="groups"){
        assert.equal(body.name,name);assert.equal(body.auto_sync,true);assert.equal(body.key.length,16);
        group={id:9,name:body.name,key:body.key};
        return Response.json({_data:group});
      }
      assert.equal(path,"group-courses");assert.equal(body.group_id,9);assigned.add(body.course_id);
      return new Response(null,{status:204});
    }
    if(path==="groups")return Response.json({_data:group?[group]:[]});
    if(path==="groups/9")return Response.json({_data:group});
    if(path==="courses")return Response.json({_data:catalog});
    if(path==="groups/9/courses")return Response.json({_data:catalog.filter(c=>assigned.has(c.id))});
    assert.ok(path.endsWith("/users"));return Response.json({_data:[]});
  });
  const other=await post("preview",{name:"Outside Community",products:["Ensure"]});
  assert.equal(other.canApply,false);
  await rejectsStatus(post("advance",{id:other.id,name}),403);
  const managerPlan=await post("preview",{name,products:["Ensure"]},manager);
  assert.equal(managerPlan.canApply,false);
  await rejectsStatus(post("advance",{id:managerPlan.id},manager),403);
  assert.deepEqual(writes,[]);
  const plan=await post("preview",{name,products:["Ensure"]});
  assert.equal(plan.canApply,true);
  assert.equal((await post("advance",{id:plan.id})).status,"courses");
  group.name="Different group name";
  await rejectsStatus(post("advance",{id:plan.id}),409);
  group.name=name;
  for(let i=0;i<20;i++)if((await post("advance",{id:plan.id})).status==="done")break;
  assert.equal((await post("detail",{id:plan.id})).status,"done");
  assert.equal((await post("guide",{id:plan.id})).name,name);
  assert.deepEqual(writes,["groups","group-courses","group-courses"]);
  assert.deepEqual((await post("guideIndex")).map(g=>g.gid),[9]);
});

test("staff guide pilot creates any new community for each approved role and reuses an existing group",async t=>{
  const {env,lms,sql,request}=await workspace(t);
  const member={userId:"staff",email:"staff@example.test"};
  await request("updateAccess",{email:member.email,previous:null,role:"team_member"});
  await request("manager",{email:manager.email});
  sql.prepare("DELETE FROM settings WHERE key='demo_seed_v1'").run();
  const config={...env,TALENTLMS_MODE:"guide_pilot",TALENTLMS_API_KEY:"fixture"};
  const post=(identity,action,fields={})=>handlePortal(config,identity,{action,...fields});
  const creations=[];
  t.mock.method(globalThis,"fetch",async (url,opts)=>{
    const path=new URL(url).pathname.replace("/api/v2/","");
    if(opts.method==="GET"){
      const data=/^groups\/\d+$/.test(path)?await lms.one(path):await lms.list(path);
      return Response.json({_data:data});
    }
    const body=JSON.parse(opts.body);
    if(path==="groups"){
      creations.push(body.name);
      assert.equal(body.auto_sync,true);
      const group=await lms.one(path,opts.method,body);
      await lms.setAutoEnroll(group.id,true);
      return Response.json({_data:group});
    }
    await lms.call(path,opts.method,body);
    return new Response(null,{status:204});
  });
  const fields={addCourseCodes:["003"],removeCourseIds:[],seenCourseIds:[],reviewedMatches:[]};
  await rejectsStatus(post({userId:"guest",email:"guest@example.test"},"preview",{...fields,name:"Harbor View"}),403);
  for(const [identity,name] of [[member,"Cedar Ridge"],[manager,"Ocean Walk"],[owner,"Amber Falls"]]){
    const state=await post(identity,"state");
    assert.ok(state.pilotAvailable&&!state.readOnly);
    assert.equal((await post(identity,"search",{name})).length,0);
    const plan=await post(identity,"preview",{...fields,name});
    assert.equal(plan.canApply,true);
    assert.equal((await post(identity,"advance",{id:plan.id})).status,"courses");
    await rejectsStatus(post(identity===owner?member:owner,"advance",{id:plan.id}),403);
    for(let i=0;i<20;i++)if((await post(identity,"advance",{id:plan.id})).status==="done")break;
    assert.equal((await post(identity,"detail",{id:plan.id})).status,"done");
    assert.equal((await post(identity,"guide",{id:plan.id})).name,name);
    await rejectsStatus(post(identity,"preview",{...fields,name}),409);
  }
  assert.deepEqual(creations,["Cedar Ridge","Ocean Walk","Amber Falls"]);
  assert.equal((await post(member,"saveCurrentGuide",{groupId:1})).gid,1);
  const existing={...fields,groupId:1,name:"Juniper Grove (Demo)",seenCourseIds:[101,102,104]};
  const edit=await post(member,"preview",existing);
  assert.equal(edit.canApply,false);
  await rejectsStatus(post(member,"advance",{id:edit.id}),403);
  assert.equal((await post(owner,"preview",existing)).canApply,true);
  await rejectsStatus(post(member,"importGroupGuides"),403);
});
