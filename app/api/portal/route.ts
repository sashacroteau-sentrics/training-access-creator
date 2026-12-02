import {env} from "cloudflare:workers";
import {getChatGPTUser} from "../../chatgpt-auth";
import {handleBrowserPortal, readSessionCookie, sessionCookie} from "../../../server/browser-portal.mjs";
import {fail} from "../../../server/lms.mjs";
export const dynamic="force-dynamic";

const privateHeaders = {"Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff"};
let previewSetup: Promise<void> | undefined;
async function getPreviewLms(){
  const db = env.DB;
  if(!import.meta.env.DEV || !db)return null;
  const {initializePreview,localLms}=await import("../../../server/local-lms.mjs");
  const {default: migration}=await import("../../../drizzle/0000_sleepy_moondragon.sql?raw");
  const {default: accessMigration}=await import("../../../drizzle/0001_portal_access.sql?raw");
  const {default: guideMigration}=await import("../../../drizzle/0002_imported_guides.sql?raw");
  const {default: reportMigration}=await import("../../../drizzle/0003_community_report_access.sql?raw");
  const {default: passwordMigration}=await import("../../../drizzle/0004_portal_passwords.sql?raw");
  const {default: activityMigration}=await import("../../../drizzle/0005_account_activity.sql?raw");
  previewSetup??=(async()=>{
    await initializePreview(db,migration,accessMigration,guideMigration,reportMigration);
    const statements=[passwordMigration,activityMigration].join("--> statement-breakpoint").split("--> statement-breakpoint").map(sql=>sql.trim()).filter(Boolean);
    await db.batch(statements.map(sql=>db.prepare(sql.replace(/^CREATE (UNIQUE )?(TABLE|INDEX) (?!IF NOT EXISTS)/i,"CREATE $1$2 IF NOT EXISTS "))));
  })().catch(error=>{previewSetup=undefined;throw error;});
  await previewSetup;
  return localLms(db);
}

async function readInput(request: Request) {
  const limit=2_500_000;
  if(Number(request.headers.get("content-length"))>limit)fail("The submitted list is too large.",413);
  const reader=request.body?.getReader();
  if(!reader)return fail("Invalid JSON.");
  const decoder=new TextDecoder();
  let text="",size=0;
  try{
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>limit){await reader.cancel();fail("The submitted list is too large.",413);}
      text+=decoder.decode(value,{stream:true});
    }
  }finally{reader.releaseLock();}
  try{return JSON.parse(text+decoder.decode());}catch{fail("Invalid JSON.");}
}

export async function POST(request:Request){
  const url=new URL(request.url);
  if(request.headers.get("origin")!==url.origin || request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json"){
    return Response.json({error:"Use this site to submit the form."},{status:403,headers:privateHeaders});
  }
  try{
    const input=await readInput(request);
    const secure=!import.meta.env.DEV || url.protocol==="https:";
    const ownerAction=input?.action==="authOwnerStatus" || input?.action==="authOwnerSetup";
    const verifiedIdentity=ownerAction || input?.action==="authLogin" ? await getChatGPTUser() : null;
    const result=await handleBrowserPortal(env,input,{
      token:readSessionCookie(request.headers.get("cookie"),secure),
      trustedOwner:ownerAction ? verifiedIdentity : null,
      trustedIdentity:verifiedIdentity,
      clientIp:request.headers.get("cf-connecting-ip") || (import.meta.env.DEV ? "loopback" : null),
      previewLms:await getPreviewLms()
    });
    const responseHeaders=new Headers(privateHeaders);
    if(!result)throw Error("Missing portal response.");
    if("token" in result)responseHeaders.set("Set-Cookie",sessionCookie(result.token,result.maxAge,secure));
    return Response.json({data:result.data},{headers:responseHeaders});
  }catch(error){
    const failure=error as {status?:number,message?:string};
    return Response.json({error:failure.status?failure.message:"The portal could not complete this step. Review the request and retry."},{status:failure.status??500,headers:privateHeaders});
  }
}
