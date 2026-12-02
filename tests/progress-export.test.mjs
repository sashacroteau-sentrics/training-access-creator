import assert from "node:assert/strict";
import test from "node:test";
import {readFullReport,csvReport,reportRows} from "../lib/progress-report.mjs";

const pages=[1,2,3].map(page=>({
  page,pages:3,total:17,name:"Juniper",checkedAt:0,rosterVersion:"same",courses:[{id:1,name:'Care, "Essentials"'}],
  learners:Array.from({length:page===3?3:7},(_,offset)=>{
    const id=(page-1)*7+offset+1;
    return {id,name:id===1?"=Formula":"Learner "+id,progress:[{courseId:1,status:"not_enrolled",percent:null}]};
  })
}));
test("exports read every authorized page, including the last learner, and preserve CSV values",async()=>{
  const requested=[];
  const report=await readFullReport(async page=>{requested.push(page);return pages[page-1];});
  assert.deepEqual(requested,[1,2,3]);assert.equal(reportRows(report).length,17);
  const csv=csvReport(report);
  assert.ok(csv.startsWith("\uFEFF"));assert.ok(csv.includes("\r\n"));
  assert.ok(csv.includes(`"'=Formula","Care, ""Essentials""","Not enrolled",""`));
  assert.ok(csv.includes('"Learner 17"'));assert.ok(csv.includes("© 2026 Sentrics."));
});
test("an incomplete list, roster change or loss of report access stops the whole export",async()=>{
  for(const patch of [{rosterVersion:"changed"},{learners:[pages[0].learners[0]]},{learners:[]}]){
    await assert.rejects(readFullReport(async page=>page===2?{...pages[1],...patch}:pages[page-1]));
  }
  await assert.rejects(readFullReport(async page=>{if(page===2)throw Error("No report access");return pages[page-1];}),/access/);
});
test("empty community and members with no courses have clear export rows",()=>{
  assert.match(csvReport({...pages[0],learners:[]}),/No group members/);
  assert.match(csvReport({...pages[0],courses:[],learners:[{name:"Alice",progress:[]}]}),/No group courses/);
});
