import {useState,type ReactNode} from "react";
import {Check, Layers3, Plus} from "lucide-react";

export type GroupMatch = {id:number, name:string, exact:boolean, hasGuide:boolean};
type Course = {name:string, code:string, products:string[]};
export type Training = {current:(Course & {id:number})[], available:Course[], unavailable:{product:string, name:string, code:string}[]};

type GuideActions = {openGuide:(gid:number)=>void, createGuide:(gid:number)=>void, busy:boolean};

function GroupGuideRow({group,openGuide,createGuide,busy,chooseCourses}:GuideActions & {
  group:GroupMatch, chooseCourses?:(group:GroupMatch)=>void
}){
  return <div className="record groupGuideRow">
    <div><b>{group.name}</b><small>LMS group {group.id} · {group.hasGuide?"Guide saved":"No saved guide"}</small></div>
    <div className="groupGuideActions">
      {chooseCourses&&!group.hasGuide&&<button className="textBtn" disabled={busy} onClick={()=>chooseCourses(group)}
        aria-label={"Choose courses for "+group.name}>Choose courses</button>}
      {group.hasGuide?<a className="secondary" href={"?guide="+group.id} aria-label={"Open guide for "+group.name}
        onClick={event=>{
          if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
          event.preventDefault();if(!busy)openGuide(group.id);
        }}>Open guide</a>:
        <button className="secondary" disabled={busy} onClick={()=>createGuide(group.id)}
          aria-label={"Create guide for "+group.name}>Create guide</button>}
    </div>
  </div>;
}

export function GroupResults({groups,openGuide,createGuide,chooseCourses,busy,children}:GuideActions & {
  groups:GroupMatch[],chooseCourses?:(group:GroupMatch)=>void,children?:ReactNode
}){
  const [page,setPage]=useState(0);
  const pageSize=7;
  const lastPage=Math.max(0,Math.ceil(groups.length/pageSize)-1);
  const current=Math.min(page,lastPage);
  const offset=current*pageSize;
  return <>
    {groups.slice(offset,offset+pageSize).map(group=><GroupGuideRow key={group.id} group={group} busy={busy}
      chooseCourses={chooseCourses} openGuide={openGuide} createGuide={createGuide}/>)}
    {lastPage>0&&<nav className="actions groupPages" aria-label="Community result pages">
      <button type="button" className="secondary" disabled={busy||current===0} onClick={()=>setPage(current-1)}>Previous</button>
      <span role="status">Page {current+1} of {lastPage+1} · {offset+1}–{Math.min(offset+pageSize,groups.length)} of {groups.length} communities</span>
      <button type="button" className="secondary" disabled={busy||current===lastPage} onClick={()=>setPage(current+1)}>Next</button>
    </nav>}
    {current===lastPage&&children}
  </>;
}

export function SearchResult({name,groups,busy,choose,openGuide,createGuide,refine}:GuideActions & {
  name:string,groups:GroupMatch[],choose:(group:GroupMatch|null)=>void,refine:()=>void
}){
  const hasExact=groups.some(group=>group.exact);
  const title=hasExact?"This group exists":groups.length?"Possible matches found":"No matching group found";
  const message=hasExact?"Select the LMS group for the client community.":
    groups.length?"Check these group names before creating a new group.":
    "Create a group for “"+name+"” to continue. You’ll review its courses before the group is created.";
  return <section className="matches" aria-label="Group search result">
    <div role="status"><h3>{title}</h3><p className="muted">{message}</p></div>
    <GroupResults groups={groups} busy={busy} chooseCourses={choose} openGuide={openGuide} createGuide={createGuide}>
      {hasExact?
        <button type="button" className="secondary" disabled={busy} onClick={refine}>Search Another Community</button>:
        <button type="button" className="primary" disabled={busy} onClick={()=>choose(null)}>
          <Plus size={16} aria-hidden="true"/>Community Not Listed - Create NEW Guide
        </button>}
    </GroupResults>
  </section>;
}

type PickerProps = {
  name:string, existing:boolean, training:Training, add:string[], remove:number[],
  setAdd:(codes:string[])=>void, setRemove:(ids:number[])=>void,
  busy:boolean, preparingReview:boolean, back:()=>void, backLabel:string, saveCurrent?:()=>void, review:()=>void
};

export function TrainingPicker({name,existing,training,add,remove,setAdd,setRemove,busy,preparingReview,back,backLabel,saveCurrent,review}:PickerProps){
  const {current,available,unavailable}=training;
  const products=[...new Set(available.flatMap(course=>course.products))].sort((a,b)=>a.localeCompare(b));
  const toggle=<T,>(ids:T[],id:T)=>ids.includes(id)?ids.filter(value=>value!==id):[...ids,id];
  return <>
    <div className="cardIcon"><Layers3/></div><h2>Training for {name}</h2>
    <p className="muted">{existing?"Choose courses to remove and training to add in the same request.":"Choose training for this new group. TalentLMS verifies the selected courses at review."}</p>
    {existing&&<section className="courseSection" aria-label="Currently assigned courses">
      <h3>Currently assigned courses <small>({current.length})</small></h3>
      {current.length>0?<p className="fieldHelp">Courses stay assigned unless you request removal.</p>:<p className="muted">This group has no assigned courses.</p>}
      {current.map(course=>{
        const pending=remove.includes(course.id);
        return <div className={"courseRow"+(pending?" pendingRemoval":"")} key={course.id}>
          <div><strong>{course.name}</strong>
            <small>{[course.code && "Code "+course.code,...course.products].filter(Boolean).join(" · ")}</small>
            {pending&&<small className="pendingText">Removal requested</small>}
          </div>
          <button className="rowAction" disabled={busy} onClick={()=>setRemove(toggle(remove,course.id))}
            aria-label={(pending?"Undo removal of ":"Request removal of ")+course.name}>{pending?"Undo":"Request removal"}</button>
        </div>;
      })}
    </section>}
    {saveCurrent&&!(add.length||remove.length)&&<button className="secondary" disabled={busy} onClick={saveCurrent}>Create guide with current courses</button>}
    <section className="courseSection" aria-label="Training to add">
      <h3>Training to add</h3>
      {!products.length&&<p className="muted">{current.length?"No additional mapped courses are available.":"No mapped courses are available."}</p>}
      {products.map(product=>{
        const courses=available.filter(course=>course.products.includes(product));
        const unselected=courses.filter(course=>!add.includes(course.code));
        return <div className="productGroup" key={product}>
          <div className="productHeading"><h4>{product}</h4>{courses.length>1&&unselected.length>0&&
            <button className="rowAction" disabled={busy} aria-label={"Add all available "+product+" courses"}
              onClick={()=>setAdd([...add,...unselected.map(course=>course.code)])}>Add all</button>}</div>
          {courses.map(course=>{
            const pending=add.includes(course.code);
            return <div className="courseRow" key={course.code}><div><strong>{course.name}</strong>
              <small>{course.code&&"Code "+course.code}{pending&&" · Addition requested"}</small></div>
              <button className="rowAction" disabled={busy} aria-label={(pending?"Undo addition of ":"Add ")+course.name+" for "+product}
                onClick={()=>setAdd(toggle(add,course.code))}>{pending?<><Check size={14}/> Undo</>:<><Plus size={14}/> Add</>}</button>
            </div>;
          })}
        </div>;
      })}
      {unavailable.length>0&&<details><summary>Unavailable mappings ({unavailable.length})</summary>
        <p className="fieldHelp">Ask your administrator to check these catalog entries.</p>
        <ul>{unavailable.map(row=><li key={row.product+"|"+row.code}>{row.product} · {row.code} · {row.name}</li>)}</ul>
      </details>}
    </section>
    <div className="option"><strong>Automatic enrollment is on</strong>
      <p className="fieldHelp">Current group members receive newly added courses. Future members receive the group’s courses when they join.</p></div>
    <div className="actions"><button className="secondary" disabled={busy} onClick={back}>{backLabel}</button>
      <button className="primary" disabled={busy||!(add.length||remove.length)} onClick={review}>{preparingReview?"Preparing review…":"Review request"}</button></div>
  </>;
}
