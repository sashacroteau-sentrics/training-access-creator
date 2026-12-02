import {useEffect,useState,type FormEvent} from "react";
import {BookOpen,Download,FilePlus2,FolderOpen,RefreshCw,Search} from "lucide-react";
import {newGuideLabel} from "./portal-navigation";
import {CommunitySearchInput} from "./community-search-input";
import {GroupResults,type GroupMatch} from "./training-steps";

export type GuideSummary={gid:number,name:string,updated:number,revisions:number};
type Revision={id:string,name:string,updated:number,courses:string[],added:string[],removed:string[]};
type Assignment={id:number,name:string,code?:string};
type Current={name:string,courses:Assignment[],checkedAt:number,hasKey:boolean,openRequest:string|null};
type Lookup=(action:string,params:Record<string,unknown>)=>Promise<any>;
const date=(ms:number)=>new Date(ms).toLocaleString();
const matching=(guides:GuideSummary[],term:string)=>guides.filter(guide=>guide.name.toLocaleLowerCase().includes(term.trim().toLocaleLowerCase()));

function GuideResults({guides,open}:{guides:GuideSummary[],open:(id:number)=>void}){
  return <div className="guideRecords">{guides.map(guide=>
    <a className="record guideRecord" key={guide.gid} href={"?guide="+guide.gid} onClick={event=>{
      if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      event.preventDefault();open(guide.gid);
    }}>
      <div><b>{guide.name}</b><small>Group {guide.gid} · Updated {date(guide.updated)}</small></div><span>Open guide</span>
    </a>)}</div>;
}

type HomeProps={
  open:(gid:number)=>void,createGuide:(gid:number)=>void,startNewGuide:()=>void,
  guides:GuideSummary[],browse:()=>void,lookup:Lookup,busy:boolean,connected:boolean,lastImport:number|null
};
export function GuideHome({guides,open,createGuide,startNewGuide,browse,lookup,busy,connected,lastImport}:HomeProps){
  const [query,setQuery]=useState("");
  const [results,setResults]=useState<GroupMatch[]|null>(null);
  const [searching,setSearching]=useState(false),[error,setError]=useState("");
  const [live,setLive]=useState(false);
  const term=query.trim();
  const pending=busy||searching;
  async function search(checkLive:boolean,term=query.trim()){
    if(term.length<2||pending||(!connected&&(checkLive||!lastImport)))return;
    setLive(checkLive||!lastImport);
    setSearching(true);setError("");setResults(null);
    try{setResults(await lookup(checkLive?"searchLive":"search",{name:term}));}
    catch(error){setError(error instanceof Error?error.message:"Group search failed. Please retry.");}
    finally{setSearching(false);}
  }
  return <div className="homeActions">
    <section className="card homeSearch"><div className="cardIcon"><Search/></div><h2>Locate an LMS Community Group</h2>
      <form onSubmit={(event:FormEvent)=>{event.preventDefault();void search(false);}}><label htmlFor="group-home-query">Community name</label>
        <div className="guideSearch"><CommunitySearchInput id="group-home-query" value={query} guides={guides} disabled={pending}
          placeholder="Enter all or part of a community name" onChange={value=>{setQuery(value);setResults(null);setError("");}}
          onChoose={name=>{setQuery(name);void search(false,name);}}/>
          <button className="primary" disabled={pending||(!connected&&!lastImport)||term.length<2}><Search size={16}/>{searching?"Searching…":"Search groups"}</button></div></form>
      {lastImport&&<p className="fieldHelp">Group list last updated on {new Date(lastImport).toLocaleDateString("en-US",{month:"long",day:"numeric",year:"numeric",timeZone:"America/New_York"})}.</p>}
      {!connected&&!lastImport&&<p className="fieldHelp">Ask your portal administrator to connect TalentLMS in Management.</p>}
      {error&&<p className="alert error" role="alert">{error}</p>}
      {results!==null&&<><p className="fieldHelp" role="status">{results.length?
        (live?"TalentLMS matches":"Saved group matches")+" for “"+term+"”":(live?"No matching group found in TalentLMS":"No matching group in the saved list")+" for “"+term+"”."}</p>
        <GroupResults key={term} groups={results} openGuide={open} createGuide={createGuide} busy={pending}/>
        {lastImport&&!live&&connected&&<button className="textBtn" disabled={pending} onClick={()=>void search(true)}>Check TalentLMS for newer groups</button>}</>}
    </section>
    <button className="card homeAction" disabled={pending} onClick={startNewGuide}><FilePlus2/><span><strong>{newGuideLabel}</strong><small>Set up a new group or change a community’s courses.</small></span></button>
    <button className="card homeAction" disabled={pending} onClick={browse}><FolderOpen/><span><strong>Guide Repository</strong><small>Browse all saved community guides.</small></span></button>
  </div>;
}

export function GuideDirectory({guides,open}:{guides:GuideSummary[],open:(id:number)=>void}){
  const [query,setQuery]=useState(""),[page,setPage]=useState(0);
  const results=matching(guides,query);
  const size=30, pages=Math.ceil(results.length/size);
  const currentPage=Math.max(0,Math.min(page,pages-1));
  return <section className="card"><label htmlFor="guide-filter">Find a community guide</label>
    <input id="guide-filter" value={query} onChange={event=>{setQuery(event.target.value);setPage(0);}} placeholder="Search by community name"/>
    <p className="fieldHelp" role="status">{results.length?results.length+" saved guide"+(results.length===1?"":"s"):"No saved guides match this search."}</p>
    <GuideResults guides={results.slice(currentPage*size,(currentPage+1)*size)} open={open}/>
    {pages>1&&<div className="actions"><button className="secondary" disabled={currentPage===0} onClick={()=>setPage(currentPage-1)}>Previous</button>
      <span>Page {currentPage+1} of {pages}</span><button className="secondary" disabled={currentPage+1>=pages} onClick={()=>setPage(currentPage+1)}>Next</button></div>}
  </section>;
}

export function CommunityGuide({gid,lookup,edit,resume,download,progress,busy}:{
  gid:number,lookup:Lookup,edit:(group:GroupMatch)=>void,resume:(id:string)=>void,
  download:()=>void,progress? :()=>void,busy:boolean
}){
  const [cycle,refresh]=useState(0),[revisions,setRevisions]=useState<Revision[]>([]),[current,setCurrent]=useState<Current|null>(null);
  const [imported,setImported]=useState<{name:string,updated:number}|null>(null);
  const [loading,setLoading]=useState(true),[error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    setLoading(true);setCurrent(null);setError("");setRevisions([]);setImported(null);
    async function load(){
      try{
        const saved=await lookup("libraryDetail",{groupId:gid});
        if(!active)return;
        setRevisions(saved.revisions);setImported(saved.imported);
        const fresh=await lookup("currentAssignments",{groupId:gid});
        if(active)setCurrent(fresh);
      }catch(e){if(active)setError(e instanceof Error?e.message:"Please retry.");}
      finally{if(active)setLoading(false);}
    }
    void load();
    return ()=>{active=false;};
  },[gid,cycle,lookup]);
  const latest=revisions[0];
  return <section className="card">
    <div className="cardIcon"><BookOpen/></div><h2>{current?.name??imported?.name??latest?.name??"Community guide"}</h2>
    {latest&&<p className="fieldHelp">Group {gid} · Current guide saved {date(latest.updated)}</p>}
    {!latest&&imported&&<p className="fieldHelp">Group {gid} · Imported {date(imported.updated)}</p>}
    <h3>Currently assigned courses</h3>
    {loading&&<p role="status">Checking assignments…</p>}
    {error&&<div className="alert error" role="alert">Current assignments unavailable. {error}</div>}
    {current&&<><p className="fieldHelp">Checked {date(current.checkedAt)}</p>
      {current.courses.length?<ul className="assignmentList">{current.courses.map(c=><li key={c.id}><strong>{c.name||"Course "+c.id}</strong>{c.code&&<small>Code {c.code}</small>}</li>)}</ul>:<p>This group has no assigned courses.</p>}
      {current.openRequest&&<p className="fieldHelp">An open request is updating this group.</p>}
      {!current.hasKey&&<p className="fieldHelp">A verified group key is needed to download the guide.</p>}</>}
    <div className="actions">
      {current&&(current.openRequest?<button disabled={busy} className="primary" onClick={()=>resume(current.openRequest!)}>Resume open request</button>:
        <button disabled={busy} className="primary" onClick={()=>edit({id:gid,name:current.name,exact:true,hasGuide:true})}>Correct course assignments</button>)}
      {progress&&<button className="secondary" onClick={progress}>View learner progress</button>}
      {current?.hasKey&&!current.openRequest&&<button disabled={busy} className="secondary" onClick={download}><Download size={16}/>Download current guide</button>}
      <button disabled={loading||busy} className="textBtn" onClick={()=>refresh(c=>c+1)}><RefreshCw size={15}/>Refresh assignments</button>
    </div>
    {error&&latest&&<details className="revision"><summary>Last saved course list · {date(latest.updated)}</summary><p>{latest.courses.join(", ")||"No assigned courses"}</p></details>}
    {revisions.length>1&&<section className="guideHistory"><h3>Previous revisions</h3>
      {revisions.slice(1).map((r,index)=><details className="revision" key={r.id}><summary>Revision {revisions.length-index-1} · {date(r.updated)}</summary>
        <p><b>Saved courses</b> {r.courses.join(", ")||"None"}</p><p><b>Added</b> {r.added.join(", ")||"None"}</p><p><b>Removed</b> {r.removed.join(", ")||"None"}</p></details>)}
    </section>}
  </section>;
}
