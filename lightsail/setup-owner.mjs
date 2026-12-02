import {createInterface} from "node:readline";
import {Writable} from "node:stream";
import {openDatabase} from "./database.mjs";
import {handlePasswordAction} from "../server/password-auth.mjs";

async function readPassword(){
  const hidden=new Writable({write(_chunk,_encoding,done){done();}});
  const reader=createInterface({input:process.stdin,output:hidden,terminal:Boolean(process.stdin.isTTY),historySize:0});
  reader.on("SIGINT",()=>reader.close());
  const lines=reader[Symbol.asyncIterator]();
  try {
    if(process.stdin.isTTY)process.stderr.write("New administrator password: ");
    const first=await lines.next();
    if(first.done)throw Error("Password entry cancelled.");
    if(process.stdin.isTTY)process.stderr.write("\nConfirm administrator password: ");
    const second=await lines.next();
    if(second.done||second.value!==first.value)throw Error("Passwords do not match.");
    return first.value;
  } finally {
    reader.close();
    if(process.stdin.isTTY)process.stderr.write("\n");
  }
}

async function main(){
  const email=process.env.PORTAL_OWNER_EMAIL?.trim().toLowerCase();
  if(!email||!/^\S+@\S+\.\S+$/u.test(email))throw Error("Set PORTAL_OWNER_EMAIL to the configured administrator’s email.");
  process.umask(0o077);
  const db=openDatabase(process.env.PORTAL_DATA_DIR);
  try {
    const env={DB:db,PORTAL_OWNER_EMAIL:email};
    // The operator already has filesystem access to this instance's private database.
    const context={trustedOwner:{email,userId:email},clientIp:null,token:null};
    const status=await handlePasswordAction(env,{action:"authOwnerStatus"},context);
    if(!status.data.available)throw Error("This administrator already has a portal password.");
    const newPassword=await readPassword();
    const result=await handlePasswordAction(env,{action:"authOwnerSetup",newPassword},context);
    if(result.token)await handlePasswordAction(env,{action:"authLogout"},{...context,token:result.token});
    console.log("Administrator sign-in is ready. Open the portal and sign in with the configured email.");
  } finally {db.close();}
}

main().catch(error=>{console.error(error.message);process.exitCode=1;});
