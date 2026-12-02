import assert from "node:assert/strict";
import {spawn,spawnSync} from "node:child_process";
import {randomBytes} from "node:crypto";
import {once} from "node:events";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createInterface} from "node:readline";
import test from "node:test";
import {fileURLToPath} from "node:url";
import {openDatabase} from "../lightsail/database.mjs";
import {recordExistingGuide} from "../server/guide-library.mjs";

const owner="owner@example.test",member="member@example.test",manager="manager@example.test";
const executable=file=>fileURLToPath(new URL("../lightsail/"+file,import.meta.url));
const secret=()=>randomBytes(20).toString("base64url");
const cookie=response=>response.headers.get("set-cookie")?.split(";")[0];

async function start(t,env){
  const child=spawn(process.execPath,[executable("server.mjs")],{env,stdio:["ignore","pipe","inherit"]});
  const exited=once(child,"exit");
  t.after(async()=>{
    if(child.exitCode===null&&child.signalCode===null)child.kill("SIGTERM");
    await exited;
  });
  const lines=createInterface({input:child.stdout});
  const ready=await Promise.race([once(lines,"line").then(([message])=>message),
    exited.then(()=>{throw Error("The standalone API exited before opening its local port.");})]);
  const port=ready.match(/127\.0\.0\.1:(\d+)/)?.[1];assert.ok(port);
  return (action,fields={},session="",extra={})=>fetch("http://127.0.0.1:"+port+"/api/portal",{
    method:"POST",headers:{origin:env.PORTAL_PUBLIC_ORIGIN,"Content-Type":"application/json",cookie:session,...extra},
    body:JSON.stringify({action,...fields})
  });
}
async function successfulData(response){
  assert.equal(response.status,200);
  return (await response.json()).data;
}
function fixture(t){
  const dataDir=mkdtempSync(join(tmpdir(),"sentrics-api-"));
  // Cleanup also works when setup fails before starting the listener.
  t.after(()=>rmSync(dataDir,{recursive:true,force:true}));
  return {PORT:"0",PORTAL_OWNER_EMAIL:owner,PORTAL_PUBLIC_ORIGIN:"https://portal.example.test",PORTAL_DATA_DIR:dataDir};
}
function setupOwner(env,password){
  return spawnSync(process.execPath,[executable("setup-owner.mjs")],{env,input:password+"\n"+password+"\n",encoding:"utf8"});
}

test("standalone password sign-in, local owner provisioning and staff password lifecycle",{timeout:60000},async t=>{
  const env=fixture(t),ownerPass=secret();
  const db=openDatabase(env.PORTAL_DATA_DIR);
  await recordExistingGuide(db,{id:7,name:"Fixture Community"},[{id:11,name:"Fixture course"}],"sample");
  db.close();
  const first=setupOwner(env,ownerPass);
  assert.equal(first.status,0,first.stderr);
  assert.ok(!first.stdout.includes(ownerPass)&&!first.stderr.includes(ownerPass));
  assert.notEqual(setupOwner(env,secret()).status,0,"A second setup must preserve the administrator password");

  const post=await start(t,env);
  assert.equal((await post("state")).status,401);
  const spoofed={"X-Sentrics-Email":owner,"X-Sentrics-Gateway":secret()};
  assert.equal((await post("guideIndex",{},"",spoofed)).status,401);
  assert.equal((await post("authOwnerSetup",{newPassword:secret()},"",spoofed)).status,403);
  assert.equal((await post("authLogin",{email:owner,password:ownerPass},"",{origin:"https://other.example.test"})).status,403);

  const auth=await post("authLogin",{email:owner.toUpperCase(),password:ownerPass});
  assert.equal((await successfulData(auth)).role,"admin");
  assert.match(auth.headers.get("set-cookie"),/HttpOnly/i);
  assert.match(auth.headers.get("set-cookie"),/; Secure/i);
  const ownerSession=cookie(auth);
  const state=await successfulData(await post("state",{},ownerSession));
  assert.equal(state.guides[0].gid,7);
  const details=await successfulData(await post("libraryDetail",{groupId:7},ownerSession));
  assert.deepEqual(details.revisions[0].courses,["Fixture course"]);

  await successfulData(await post("updateAccess",{email:member,role:"team_member",previous:null},ownerSession));
  const initial=await successfulData(await post("authIssue",{email:member},ownerSession));
  const login=await post("authLogin",{email:member,password:initial.temporaryPassword});
  assert.equal((await successfulData(login)).needsPasswordChange,true);
  const temporarySession=cookie(login);
  assert.equal((await post("state",{},temporarySession)).status,403);
  const personal=secret();
  const changed=await post("authChange",{currentPassword:initial.temporaryPassword,newPassword:personal},temporarySession);
  assert.equal((await successfulData(changed)).needsPasswordChange,false);
  const memberSession=cookie(changed);
  assert.equal((await post("state",{},temporarySession)).status,401);
  assert.equal((await successfulData(await post("state",{},memberSession))).role,"team_member");
  assert.equal((await post("authIssue",{email:manager},memberSession)).status,403);
  const profile=await successfulData(await post("authProfile",{},memberSession));
  assert.equal(profile.email,member);
  const next=secret();
  const voluntary=await post("authChange",{currentPassword:personal,newPassword:next},memberSession);
  const rotated=cookie(voluntary);
  await successfulData(voluntary);
  assert.equal((await post("authProfile",{},memberSession)).status,401);
  assert.equal((await post("authLogin",{email:member,password:personal})).status,401);
  const fresh=await post("authLogin",{email:member,password:next});
  await successfulData(fresh);
  const signedOut=await post("authLogout",{},cookie(fresh));
  await successfulData(signedOut);
  assert.match(signedOut.headers.get("set-cookie"),/Max-Age=0/i);
  assert.equal((await post("authProfile",{},cookie(fresh))).status,401);
  await successfulData(await post("authIssue",{email:member},ownerSession));
  assert.equal((await post("authProfile",{},rotated)).status,401);
  assert.equal((await post("authLogin",{email:member,password:next})).status,401);
});

test("explicit legacy gateway retains authenticated API access",{timeout:15000},async t=>{
  const env=fixture(t),gateway=secret()+secret();
  const post=await start(t,{...env,PORTAL_AUTH_MODE:"legacy_gateway",PORTAL_PROXY_TOKEN:gateway});
  const headers={"X-Sentrics-Email":owner,"X-Sentrics-Gateway":gateway};
  assert.equal((await post("state",{},"",{"X-Sentrics-Email":owner})).status,401);
  const state=await successfulData(await post("state",{},"",headers));
  assert.equal(state.admin,true);assert.equal(state.liveEnabled,false);
  assert.equal((await post("currentAssignments",{groupId:7},"",headers)).status,403);
});
