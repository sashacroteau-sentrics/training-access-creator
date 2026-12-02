export function fail(message, status=400) { const e = new Error(message); e.status = status; throw e; }
export const normalize = v => String(v ?? "").normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
export const clean = v => String(v ?? "").trim().replace(/\s+/g," ");
export const groupKey = g => typeof g?.key === "string" ? g.key : typeof g?.group_key === "string" ? g.group_key : "";
export const idOf = (row,kind) => {
  const id = Number(row[kind+"_id"] ?? row[kind]?.id ?? row.id);
  if (!Number.isSafeInteger(id) || id < 1) fail("TalentLMS returned a record without a valid ID.",502);
  return id;
};
const positive = value => value===true || value===1 || value==="1" || value==="true";
export function autoStatus(group) {
  for (const key of ["auto_sync","auto_enroll","auto_enroll_users","auto_enroll_users_to_training","auto_assign_courses","auto_enroll_users_to_courses","automatically_assign_courses"]) {
    if (group[key] != null) return positive(group[key]);
  }
  return null;
}
// Sentrics' branded learner URL is a DNS alias for this TalentLMS tenant.
export const apiHost="sentrics360training.talentlms.com";
const apiBase="https://"+apiHost+"/api/v2/";
const firstPage="?page[number]=1&page[size]=1";

async function requestLms(transport,path,method,key,body) {
  const headers={"Accept":"application/json","X-API-Version":"2025-01-01"};
  if(key)headers["X-API-Key"]=key;
  const options={method,redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(15000),headers};
  if(body!==undefined){
    headers["Content-Type"]="application/json";
    options.body=JSON.stringify(body);
  }
  try{return await transport(apiBase+path,options);}
  catch{fail("The TalentLMS API address did not respond. Check the connection and retry.",502);}
}

// This check never sends a saved or entered key, or returns training records.
export async function checkApiAddress(transport=fetch){
  const response=await requestLms(transport,"groups"+firstPage,"GET");
  await response.body?.cancel();
  if(response.status===401)return {message:"The API address responded with HTTP 401 to a request without a key. Use Test and save key to verify the REST key."};
  if(response.status===403)fail("The API address returned HTTP 403 before a key was sent. Ask your administrator to check API availability and network access for "+apiHost+".",502);
  fail("The API address returned HTTP "+response.status+" to a request without a key. This did not verify API authentication.",502);
}

function pageLink(value,base){
  if(typeof value!=="string"||!value.trim())return null;
  try{return new URL(value,base);}catch{return null;}
}

export function makeLms(key, transport=fetch, readOnly=false) {
  if (!key) fail("An administrator needs to connect TalentLMS in Management.",428);
  async function call(path, method="GET", body) {
    if(readOnly && method!=="GET")fail("This TalentLMS connection is read-only.",403);
    const response=await requestLms(transport,path,method,key,body);
    if (response.status===204) return {};
    if (!response.ok) {
      if([401,403].includes(response.status)){
        const status=response.status;
        const resource=path.split(/[/?]/,1)[0];
        const format=response.headers.get("content-type")?.includes("json")?"JSON":"non-JSON";
        console.warn("TalentLMS API request denied",{method,resource,status,format});
        const prefix="The "+resource+" request returned HTTP "+status+" from "+apiHost+". ";
        if(status===401)fail(prefix+"Check that the API is enabled and saved, then copy the current REST API key from the API tile for this tenant.",502);
        if(format==="JSON")fail(prefix+"Confirm the TalentLMS domain is active and API access is enabled and saved.",502);
        fail(prefix+"The response was outside the usual JSON API format. Use Check API address to help identify a domain or network access restriction.",502);
      }
      if(response.status>=300&&response.status<400)fail("The TalentLMS API redirected the request. Credentials were not forwarded. Check the tenant address.",502);
      if (response.status===429) fail("TalentLMS reached its request limit. Wait a moment and try again.",429);
      fail("TalentLMS returned HTTP "+response.status+" for "+method+" "+path.split("?")[0]+". Review the group in TalentLMS before continuing.",502);
    }
    try { return await response.json(); } catch { fail("The portal returned a web page instead of API data. Check the TalentLMS API integration.",502); }
  }
  async function* pages(path) {
    const resource=new URL(path,apiBase);
    const numberedQuery=number=>new URLSearchParams({"page[number]":String(number),"page[size]":"100"});
    let query=numberedQuery(1);
    const seenQueries=new Set();
    let lastIds;
    for(let page=1;;page++){
      query.sort();
      const queryString=query.toString();
      if(seenQueries.has(queryString))fail("TalentLMS repeated a page link. The lookup is incomplete.",502);
      seenQueries.add(queryString);
      const response=await call(path+"?"+queryString);
      const items=Array.isArray(response)?response:response?._data??response?.data;
      if(!Array.isArray(items))fail("TalentLMS returned an unreadable list.",502);
      const pagination=response._meta?.pagination??response.meta?.pagination;
      const links=response._links??response.links;
      const lastLink=pageLink(links?.last,resource);
      const lastRaw=pagination?.total_pages??lastLink?.searchParams.get("page[number]")??lastLink?.searchParams.get("page");
      const last=lastRaw==null||lastRaw===""?NaN:Number(lastRaw);
      const hasLast=Number.isSafeInteger(last)&&last>=0;
      const reportedPage=Number(pagination?.page);
      if(Number.isSafeInteger(reportedPage)&&reportedPage>0&&reportedPage!==page)
        fail("TalentLMS returned an unexpected page. The lookup is incomplete.",502);
      if(!items.length){
        if(hasLast&&page<last)fail("TalentLMS returned an empty page before the end of the list.",502);
        return;
      }

      const ids=JSON.stringify(items.map(row=>row.id??row.user_id??row.course_id??row.group_id??row));
      if(ids===lastIds)fail("TalentLMS repeated the previous page. The lookup is incomplete.",502);
      lastIds=ids;
      yield items;
      if(hasLast&&page>=last)return;

      if(typeof links?.next==="string"&&links.next.trim()){
        const next=pageLink(links.next,resource);
        if(!next||next.pathname.replace(/\/$/,"")!==resource.pathname.replace(/\/$/,"")||!next.search)
          fail("TalentLMS returned an invalid next-page link.",502);
        // Only use the query. Credentials always go to the configured tenant and resource.
        query=next.searchParams;
      }else{
        if(!hasLast&&((links&&Object.hasOwn(links,"next"))||items.length<100))return;
        query=numberedQuery(page+1);
      }
    }
  }
  async function list(path){
    const records=[];
    for await(const items of pages(path))records.push(...items);
    return records;
  }
  async function findGroups(name){
    const found=new Map();
    for await(const items of pages("groups")){
      for(const group of matches(items,name))found.set(group.id,group);
    }
    return [...found.values()].sort(compareMatches);
  }
  async function one(path,method,body) { const r=await call(path,method,body);return r._data??r.data??r; }
  return {list,one,call,findGroups};
}
// A bounded connection check also verifies empty group and course catalogs.
export async function verifyConnection(lms){
  for(const resource of ["groups","courses"]){
    const result=await lms.call(resource+firstPage);
    if(!Array.isArray(result?._data??result?.data??result))
      fail("TalentLMS returned an unexpected "+resource+" response.",502);
  }
}
const compareMatches=(a,b)=>b.rank-a.rank||a.name.localeCompare(b.name)||a.id-b.id;
export function matches(groups, name) {
  const comparable = s=>normalize(s).replace(/[^\p{L}\p{N}]+/gu," ").trim();
  const q=comparable(name);
  if(!q)fail("Enter a community name with a letter or number.");
  const generic=new Set(["the","and","of","at","senior","living","community","demo"]);
  const words=q.split(" ").filter(w=>w.length>2 && !generic.has(w));
  // One insertion, deletion, substitution, or transposition in a distinctive word.
  function near(a,b) {
    if(a.length<4 || b.length<4 || Math.abs(a.length-b.length)>1)return false;
    let i=0;
    while(i<a.length && a[i]===b[i])i++;
    if(a.length!==b.length)return a.length>b.length?a.slice(i+1)===b.slice(i):a.slice(i)===b.slice(i+1);
    return a.slice(i+1)===b.slice(i+1) ||
      (a[i]===b[i+1] && a[i+1]===b[i] && a.slice(i+2)===b.slice(i+2));
  }
  return groups.filter(g=>typeof g.name==="string"&&g.name.trim()).map(g=>{
    const n=comparable(g.name),tokens=n.split(" ");
    const exact=n===q;
    const rank=exact?1000:n.includes(q)||q.includes(n)?750:
      words.reduce((score,w)=>score+(tokens.includes(w)?10:tokens.some(t=>near(w,t))?4:0),0);
    return {id:idOf(g,"group"),name:g.name,exact,rank};
  }).filter(x=>x.rank).sort(compareMatches);
}
export function courseDiff(current,wanted,retired) {
  const target=new Set(wanted);const old=new Set(retired);const have=new Set(current);
  return {add:[...target].filter(x=>!have.has(x)),remove:[...have].filter(x=>old.has(x)&&!target.has(x)),keep:[...have].filter(x=>!old.has(x)||target.has(x))};
}
export function cleanMappings(rows) {
  if(!Array.isArray(rows)||rows.length>10000)fail("Supply a product, course code, and course name for each row.");
  const seen=new Set(),result=[];
  for(const row of rows) {
    const product=clean(row.product),code=clean(row.code),name=clean(row.name);
    if(!product||!code||!name||product.length>120||code.length>160||name.length>400)fail("Every row needs a product, course code, and course name.");
    const identity=JSON.stringify([normalize(product),normalize(code)]);
    if(seen.has(identity))continue;
    seen.add(identity); result.push({product,code,name});
  }
  return result;
}
export function resolveProducts(rows, labels, catalog, allowInactive=false) {
  const selected=new Set(labels.map(normalize));const result=new Map();
  if([...selected].some(p=>!rows.some(r=>normalize(r.product)===p)))fail("The product catalog changed. Review your selection.");
  for (const row of rows.filter(r=>selected.has(normalize(r.product)))) {
    const hits=catalog.filter(c=>normalize(c.code)===normalize(row.code));
    if(hits.length!==1)fail("Resolve the course code "+row.code+" for "+row.product+" in Management.");
    const c=hits[0];
    if(!allowInactive && (c.status==="inactive"||c.status==="archived"||c.is_active===false))fail("The mapped course "+row.code+" is inactive in TalentLMS.");
    result.set(idOf(c,"course"),c.name??row.name);
  }
  return result;
}
