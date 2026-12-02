import {createServer} from "node:http";
import {isIP} from "node:net";
import {timingSafeEqual} from "node:crypto";
import {openDatabase} from "./database.mjs";
import {handleBrowserPortal, readSessionCookie, sessionCookie} from "../server/browser-portal.mjs";
import {handlePortal} from "../server/portal.mjs";
import {fail} from "../server/lms.mjs";

const {PORTAL_PUBLIC_ORIGIN:origin,PORTAL_OWNER_EMAIL}=process.env;
if(!origin || new URL(origin).origin!==origin ||
  !(origin.startsWith("https://") || ["localhost","127.0.0.1"].includes(new URL(origin).hostname)))
  throw Error("Set PORTAL_PUBLIC_ORIGIN to the portal HTTPS origin or a loopback test origin.");
if(!PORTAL_OWNER_EMAIL)throw Error("Set the portal owner email.");
const authMode=process.env.PORTAL_AUTH_MODE??"password";
if(!["password","legacy_gateway"].includes(authMode))throw Error("Choose password or legacy_gateway for PORTAL_AUTH_MODE.");
const gatewayToken=Buffer.from(process.env.PORTAL_PROXY_TOKEN??"");
if(authMode==="legacy_gateway" && gatewayToken.length<32)
  throw Error("The legacy gateway requires its private token of at least 32 characters.");
if(["read_only","pilot","guide_pilot","live"].includes(process.env.TALENTLMS_MODE) && Buffer.from(process.env.LMS_VAULT_KEY??"","base64").length!==32)
  throw Error("Live configuration requires a 32-byte base64 LMS_VAULT_KEY.");
process.umask(0o077);
const db=openDatabase(process.env.PORTAL_DATA_DIR);
const env={DB:db,PORTAL_OWNER_EMAIL,TALENTLMS_MODE:process.env.TALENTLMS_MODE,
  TALENTLMS_PILOT_COMMUNITIES:process.env.TALENTLMS_PILOT_COMMUNITIES,
  LMS_VAULT_KEY:process.env.LMS_VAULT_KEY,TALENTLMS_API_KEY:process.env.TALENTLMS_API_KEY};
const secure=origin.startsWith("https://");

function legacyIdentity(request){
  if(authMode!=="legacy_gateway")return null;
  const supplied=Buffer.from(String(request.headers["x-sentrics-gateway"]??""));
  const email=String(request.headers["x-sentrics-email"]??"").trim().toLowerCase();
  if(supplied.length!==gatewayToken.length || !timingSafeEqual(supplied,gatewayToken) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    fail("Sign in through the portal gateway.",401);
  return {email,userId:email};
}

async function readBody(request){
  const chunks=[];let length=0;
  for await(const chunk of request){
    length+=chunk.length;if(length>2500000)fail("The submitted list is too large.",413);
    chunks.push(chunk);
  }
  try{return JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{fail("Invalid JSON.");}
}

const server=createServer(async (request,response)=>{
  const headers={"Content-Type":"application/json","Cache-Control":"private, no-store"};
  try{
    if(request.url!=="/api/portal")fail("Page not found.",404);
    if(request.method!=="POST")fail("Submit a portal request.",405);
    if(request.headers.origin!==origin || request.headers["content-type"]?.split(";")[0].trim().toLowerCase()!=="application/json")
      fail("Use this portal to submit the form.",403);
    // The HTTPS proxy overwrites this header; the API only listens on loopback.
    const forwarded=request.headers["x-sentrics-client-ip"];
    const clientIp=typeof forwarded==="string"&&isIP(forwarded) ? forwarded : request.socket.remoteAddress;
    const trustedGateway=legacyIdentity(request);
    const token=readSessionCookie(request.headers.cookie??"",secure);
    const input=await readBody(request);
    const result=trustedGateway && !token && typeof input?.action==="string" && !input.action.startsWith("auth")
      ? {data:await handlePortal(env,trustedGateway,input)}
      : await handleBrowserPortal(env,input,{token,clientIp,trustedOwner:trustedGateway});
    if(result.token!==undefined)headers["Set-Cookie"]=sessionCookie(result.token,result.maxAge,secure);
    response.writeHead(200,headers).end(JSON.stringify({data:result.data}));
  }catch(error){
    response.writeHead(error.status??500,headers).end(JSON.stringify({error:error.status?error.message:"The portal could not complete this step."}));
  }
});

server.listen(Number(process.env.PORT??3000),"127.0.0.1",()=>{
  console.log("Training Access API listening on 127.0.0.1:"+server.address().port);
});
function stop(){server.close(()=>db.close());}
process.once("SIGTERM",stop);process.once("SIGINT",stop);
