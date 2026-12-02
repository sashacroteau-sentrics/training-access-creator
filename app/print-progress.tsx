import {copyright,reportDate,reportRows} from "../lib/progress-report.mjs";
import type {Report} from "./community-progress";

export function PrintProgress({report,local}:{report:Report,local:boolean}){
  const rows=reportRows(report);
  const completed=rows.filter(row=>row.status.toLowerCase()==="completed").length;
  return <article className="printReport" aria-label="Printable learner progress report">
    <div className="reportMast"><img alt="Sentrics" src="/assets/sentrics-logo.svg" width="175" height="21"/><span>Training Access</span></div>
    <h2>Learner progress</h2><h3>{report.name}</h3>
    <p className="reportStamp">{local?"Sample data · ":""}Prepared {reportDate(report.checkedAt)}</p>
    <dl className="reportMetrics">{[["Group members",report.total],["Assigned courses",report.courses.length],["Course completions",completed]].map(([label,count])=><div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
    <table><thead><tr>{["Learner","Assigned course","Status","Progress"].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.length?rows.map((row,i)=><tr key={i}><td>{row.learner}</td><td>{row.course||"N/A"}</td><td>{row.status}</td><td>{row.progress||"N/A"}</td></tr>):
        <tr><td colSpan={4}>This group has no members.</td></tr>}</tbody>
      <tfoot><tr><td colSpan={4}>{copyright}</td></tr></tfoot>
    </table>
  </article>;
}
