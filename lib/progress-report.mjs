export const copyright="© 2026 Sentrics. All rights reserved.";
export const statusLabel=value=>{
  const words=String(value||"unavailable").replace(/[_-]/g," ");
  return words.charAt(0).toUpperCase()+words.slice(1);
};
export const reportDate=ms=>new Intl.DateTimeFormat("en-US",{month:"long",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"}).format(ms);

/** @param {(page:number)=>Promise<any>} readPage @param {(page:number,pages:number)=>void} [onProgress] */
export async function readFullReport(readPage,onProgress=()=>{}){
  const first=await readPage(1);
  const learners=[],ids=new Set();
  for(let page=1;page<=first.pages;page++){
    const part=page===1?first:await readPage(page);
    if(part.rosterVersion!==first.rosterVersion || part.page!==page || part.pages!==first.pages)throw Error("Group membership or courses changed. Refresh the report and export again.");
    for(const member of part.learners){
      if(ids.has(member.id))throw Error("The group roster changed. Refresh and try again.");
      ids.add(member.id);learners.push(member);
    }
    onProgress(page,first.pages);
  }
  if(learners.length!==first.total)throw Error("The complete roster was unavailable. Refresh and try again.");
  return {...first,learners,checkedAt:Date.now()};
}

/** @returns {{learner:string,course:string,status:string,progress:string}[]} */
export function reportRows(report){
  const names=new Map(report.courses.map(c=>[c.id,c.name]));
  return report.learners.flatMap(member=>member.progress.length?member.progress.map(p=>({
    learner:member.name,course:names.get(p.courseId),status:statusLabel(p.status),progress:p.percent==null?"":p.percent+"%"
  })):[{learner:member.name,course:"",status:"No group courses",progress:""}]);
}

export function csvReport(report){
  const columns=["Community","Learner","Course","Status","Progress","Report date","Publisher","Copyright"];
  const rows=reportRows(report);
  if(!rows.length)rows.push({learner:"",course:"",status:"No group members",progress:""});
  function field(value){
    let text=String(value??"");
    if(/^\s*[=+@-]/.test(text)||/^[\t\r\n]/.test(text))text="'"+text;
    return '"'+text.replaceAll('"','""')+'"';
  }
  const stamp=new Date(report.checkedAt).toISOString();
  return "\uFEFF"+[columns,...rows.map(r=>[report.name,r.learner,r.course,r.status,r.progress,stamp,report.sample?"Sentrics (sample report)":"Sentrics",copyright])]
    .map(row=>row.map(field).join(",")).join("\r\n")+"\r\n";
}

export function saveReportFile(report,blob,extension){
  const safeName=report.name.replace(/[^\p{L}\p{N} _-]/gu," ").replace(/\s+/g," ").trim()||"Community";
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");
  const date=new Date(report.checkedAt);
  const localDate=[date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
  a.download=safeName+" - Learner Progress - "+localDate+"."+extension;
  a.href=url;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
