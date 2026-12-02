import {env} from "cloudflare:workers";
import {getChatGPTUser} from "../chatgpt-auth";
import {groupCheckTool} from "../../server/group-check-tool.mjs";

export const dynamic="force-dynamic";

export async function POST(request:Request){
  const headers={"Cache-Control":"private, no-store"};
  const origin=request.headers.get("origin");
  if(origin&&origin!==new URL(request.url).origin)return new Response(null,{status:403,headers});
  if(!request.headers.get("content-type")?.startsWith("application/json"))return new Response(null,{status:415,headers});
  let message;
  try{message=await request.json();}
  catch{return Response.json({jsonrpc:"2.0",id:null,error:{code:-32700,message:"Invalid JSON."}},{status:400,headers});}
  const reply=await groupCheckTool(message,env,await getChatGPTUser());
  return reply?Response.json(reply,{headers}):new Response(null,{status:202,headers});
}
