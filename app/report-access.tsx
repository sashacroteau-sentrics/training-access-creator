import {useEffect,useState} from "react";
import type {GuideSummary} from "./guide-library";
import type {PortalUser} from "./user-access";

type Lookup=(action:string,params:Record<string,unknown>)=>Promise<any>;
export function ReportAccess({users,guides,lookup}:{users:PortalUser[],guides:GuideSummary[],lookup:Lookup}){
  const [email,setEmail]=useState(""),[query,setQuery]=useState(""),[page,setPage]=useState(0);
  const [assigned,setAssigned]=useState<Record<string,string>>({}),[loading,setLoading]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    let active=true;
    setAssigned({});setError("");
    if(!email){setLoading(false);return;}
    setLoading(true);
    lookup("reportAccess",{email}).then(rows=>{if(active)setAssigned(rows);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[email,refresh,lookup]);
  async function update(id:number,grant:boolean){
    setLoading(true);setError("");setNotice("");
    try{await lookup("setReportAccess",{email,groupId:id,grant});setNotice(grant?"Community report access granted.":"Community report access removed.");setRefresh(n=>n+1);}
    catch(e){setError(e instanceof Error?e.message:"Access change failed.");setLoading(false);}
  }
  const term=query.trim().toLowerCase();
  const matches=term.length>=2?guides.filter(g=>g.name.toLowerCase().includes(term)&&!Object.hasOwn(assigned,g.gid)):[];
  const pages=Math.max(1,Math.ceil(matches.length/7));
  const current=Math.min(page,pages-1);
  return <><h2>Community report access</h2><p>Choose who sees learner names and progress for each community. Administrators have access to all reports.</p>
    <label htmlFor="report-person">Team member or manager</label><select id="report-person" disabled={loading} value={email} onChange={e=>{setEmail(e.target.value);setNotice("");setQuery("");setPage(0);}}>
    <option value="">Choose a person</option>{users.filter(user=>user.role!=="admin").map(user=><option key={user.email}>{user.email}</option>)}</select>
    {users.length<=1&&<p className="fieldHelp">Grant portal access in User access first.</p>}
    {error&&<p className="alert error" role="alert">{error}</p>}{notice&&<p className="fieldHelp" role="status">{notice}</p>}
    {email&&<>{loading?<p role="status">Updating report access…</p>:<><button className="sectionBack" onClick={()=>{setEmail("");setNotice("");setQuery("");setPage(0);}}>Back to people</button><h3>Assigned communities</h3>
    {Object.entries(assigned).length?Object.entries(assigned).map(([id,name])=><div className="record" key={id}><b>{name}</b><button className="textBtn" onClick={()=>void update(Number(id),false)}>Remove access</button></div>):<p>No community reports assigned.</p>}
    <label htmlFor="assign-community">Find a community to assign</label><input id="assign-community" type="search" value={query} placeholder="Community name" onChange={e=>{setQuery(e.target.value);setPage(0);}}/>
    {term.length>=2&&!matches.length&&<p>No additional matching communities in the guide repository.</p>}
    {matches.slice(7*current,7*current+7).map(g=><div key={g.gid} className="record"><div><b>{g.name}</b><small>Group {g.gid}</small></div><button className="secondary" onClick={()=>void update(g.gid,true)}>Grant report access</button></div>)}
    {pages>1&&<div className="actions"><button className="secondary" disabled={!current} onClick={()=>setPage(current-1)}>Previous</button><span>Page {current+1} of {pages}</span><button className="secondary" disabled={current+1>=pages} onClick={()=>setPage(current+1)}>Next</button></div>}</>}</>}
  </>;
}
