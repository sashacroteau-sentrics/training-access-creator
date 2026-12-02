import {useEffect,useRef,useState} from "react";
import {csvReport,readFullReport,saveReportFile,statusLabel} from "../lib/progress-report.mjs";
import {progressPdf} from "../lib/progress-pdf.mjs";
import {PrintProgress} from "./print-progress";
import {Download,Printer,RefreshCw,Search} from "lucide-react";

type Lookup=(action:string,params:Record<string,unknown>)=>Promise<any>;
type Match={id:number,name:string};
export type Report={
  name:string,rosterVersion:string,total:number,page:number,pages:number,checkedAt:number,courses:{id:number,name:string}[],
  learners:{id:number,name:string,progress:{courseId:number,status:string,percent:number|null}[]}[]
};
function Roster({gid,lookup,back,backLabel,local}:{gid:number,lookup:Lookup,back:()=>void,backLabel:string,local:boolean}){
  const [full,setFull]=useState<Report|null>(null),[exporting,setExporting]=useState(false),[exportError,setExportError]=useState(""),[loadingMessage,setLoadingMessage]=useState("");
  const mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  async function exportReport(format:"preview"|"csv"|"pdf"){
    if(exporting)return;
    setExporting(true);setExportError("");setLoadingMessage("Preparing the full community report…");
    try{
      if(format==="pdf"&&full){
        const latest=await lookup("communityProgress",{groupId:gid,page:1});
        if(latest.rosterVersion!==full.rosterVersion)throw Error("Group membership or courses changed. Open a fresh printable report.");
        if(!mounted.current)return;
        const pdf=await progressPdf(full);
        if(mounted.current)saveReportFile(full,pdf,"pdf");
        return;
      }
      const data=await readFullReport(async(page:number)=>{
        if(!mounted.current)throw Error("Report closed.");
        return lookup("communityProgress",{groupId:gid,page});
      },(page:number,pages:number)=>{if(mounted.current)setLoadingMessage("Collected learner page "+page+" of "+pages+".");});
      if(!mounted.current)return;
      data.sample=local;
      if(format==="preview"){setFull(data);return;}
      const blob=format==="pdf"?await progressPdf(data):new Blob([csvReport(data)],{type:"text/csv;charset=utf-8"});
      if(mounted.current){if(full)setFull(data);saveReportFile(data,blob,format);}
    }catch(e){if(mounted.current){setFull(null);setExportError(e instanceof Error?e.message:"The report could not be prepared.");}}
    finally{if(mounted.current){setExporting(false);setLoadingMessage("");}}
  }
  const backControl=<button className="sectionBack" onClick={back}>{backLabel}</button>;
  const exportStatus=<>{loadingMessage&&<p className="fieldHelp" role="status">{loadingMessage}</p>}{exportError&&<p className="alert error" role="alert">{exportError}</p>}</>;
  const [page,setPage]=useState(1),[refresh,setRefresh]=useState(0);
  const [report,setReport]=useState<Report|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(true);
  useEffect(()=>{
    let current=true;
    setLoading(true);setError("");setReport(null);
    lookup("communityProgress",{groupId:gid,page}).then(data=>{if(current)setReport(data);})
      .catch(e=>{if(current)setError(e.message);}).finally(()=>{if(current)setLoading(false);});
    return ()=>{current=false;};
  },[gid,page,refresh,lookup]);
  if(loading)return <>{backControl}<p role="status">Loading the group roster and course progress…</p></>;
  if(error)return <>{backControl}<p className="alert error" role="alert">{error}</p><button className="secondary" onClick={()=>setRefresh(n=>n+1)}>Retry report</button></>;
  if(!report)return null;
  if(full)return <><div className="printControls"><button className="sectionBack" disabled={exporting} onClick={()=>{setFull(null);setExportError("");}}>Back to learner progress</button>
    <div className="actions"><button className="primary" disabled={exporting} onClick={()=>window.print()}><Printer size={16}/> Print / save PDF</button>
    <button className="secondary" disabled={exporting} onClick={()=>void exportReport("pdf")}><Download size={16}/> Download PDF</button></div></div>
    {exportStatus}<PrintProgress report={full} local={local}/></>;
  const courseNames=new Map(report.courses.map(course=>[course.id,course.name]));
  return <>{backControl}<h2>{report.name}</h2>
    <p className="fieldHelp">{report.total} group member{report.total===1?"":"s"} · {report.courses.length} assigned course{report.courses.length===1?"":"s"} · Checked {new Date(report.checkedAt).toLocaleString()}</p>
    <div className="actions reportActions"><button className="primary" disabled={exporting} onClick={()=>void exportReport("preview")}><Printer size={16}/> Print / PDF</button>
    <button className="secondary" disabled={exporting} onClick={()=>void exportReport("csv")}><Download size={16}/> Download CSV</button>
    <button className="textBtn" disabled={exporting} onClick={()=>{setExportError("");setRefresh(n=>n+1);}}><RefreshCw size={15}/> Refresh progress</button></div>{exportStatus}
    {!report.total&&<p>This group has no members yet.</p>}
    {!report.courses.length&&<p>This group has no assigned courses.</p>}
    {report.learners.length>0&&<div className="progressTable"><table><caption className="sr-only">Group members and progress in assigned courses</caption>
      <thead><tr><th scope="col">Group member</th><th scope="col">Course</th><th scope="col">Status</th><th scope="col">Progress</th></tr></thead>
      {report.learners.map(member=><tbody key={member.id}>{member.progress.length?member.progress.map((entry,index)=>
        <tr key={entry.courseId}>{index===0&&<th scope="rowgroup" rowSpan={member.progress.length}>{member.name}</th>}
          <td>{courseNames.get(entry.courseId)}</td><td>{statusLabel(entry.status)}</td><td>{entry.percent===null?"N/A":entry.percent+"%"}</td></tr>):
        <tr><th scope="row">{member.name}</th><td colSpan={3}>No group courses</td></tr>}</tbody>)}
    </table></div>}
    {report.pages>1&&<nav className="actions" aria-label="Learner report pages">
      <button className="secondary" disabled={report.page===1} onClick={()=>setPage(report.page-1)}>Previous</button>
      <span>Page {report.page} of {report.pages}</span>
      <button className="secondary" disabled={report.page===report.pages} onClick={()=>setPage(report.page+1)}>Next</button>
    </nav>}
  </>;
}

export function CommunityProgress({lookup,initialGroup,admin,back,backLabel,local}:{lookup:Lookup,initialGroup:number|null,admin:boolean,back:()=>void,backLabel:string,local:boolean}){
  const [gid,setGid]=useState(initialGroup),[query,setQuery]=useState(""),[matches,setMatches]=useState<Match[]|null>(null);
  const [page,setPage]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState("");
  async function search(live:boolean){
    setBusy(true);setMatches(null);setError("");setPage(0);
    try{setMatches(await lookup("reportSearch",{name:query.trim(),live}));}
    catch(e){setError(e instanceof Error?e.message:"The search failed.");}
    finally{setBusy(false);}
  }
  return <section className="card reportCard">{gid?<Roster key={gid} gid={gid} lookup={lookup} local={local}
    back={initialGroup?back:()=>setGid(null)} backLabel={initialGroup?backLabel:"Back to search results"}/>:<>
    <button className="sectionBack" disabled={busy} onClick={matches?()=>{setMatches(null);setError("");setPage(0);}:back}>{matches?"Back to community search":backLabel}</button>
    <form onSubmit={e=>{e.preventDefault();void search(false);}}>
      <label htmlFor="report-search">Community name</label><input id="report-search" type="search" value={query} minLength={2} maxLength={150}
        disabled={busy} onChange={e=>{setQuery(e.target.value);setMatches(null);setError("");}}/>
      <div className="actions"><button className="primary" disabled={busy||query.trim().length<2}><Search size={16}/>{busy?"Searching…":"Find community"}</button></div>
    </form>
    {error&&<p className="alert error" role="alert">{error}</p>}
    {matches&&<><p className="fieldHelp" role="status">{matches.length?matches.length+" matching groups":"No matching community available to you."}</p>
      {matches.slice(page*7,(page+1)*7).map(group=><button key={group.id} className="record" onClick={()=>setGid(group.id)}>
        <div><b>{group.name}</b><small>Group {group.id}</small></div><span>View progress</span></button>)}
      {matches.length>7&&<nav className="actions" aria-label="Group result pages"><button className="secondary" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
        <span>Page {page+1} of {Math.ceil(matches.length/7)}</span><button className="secondary" disabled={(page+1)*7>=matches.length} onClick={()=>setPage(page+1)}>Next</button></nav>}
      {admin&&<button className="textBtn" disabled={busy} onClick={()=>void search(true)}>Check TalentLMS for newer groups</button>}</>}
  </>}</section>;
}
