import { caseParticipation } from "@/lib/review-scope";
import { caseReading } from "@/lib/domain/case-reading";
import { resolutionCounts, unifiedCases, STATUS_LABELS } from "@/lib/ledger";
import { community } from "@/lib/store";

export async function Accountability(){
  const data = await community().catch(()=>null);
  const cases=unifiedCases(data);
  const totals=resolutionCounts(cases);
  const revised=cases.filter(c=>c.revised);
  const entries=cases.flatMap(c=>{
    const {assessments,comments}=caseParticipation(c,data);
    return [
      ...assessments.map(({entry,outcome})=>({entry,c,role:outcome==="Challenge"?"Challenged a result":"Repeated a check"})),
      ...comments.filter(e=>!assessments.some(a=>a.entry.number===e.number) && ["against","supports","explanation"].includes(e.comment.contribution || "")).map(entry=>({entry,c,role:entry.comment.contribution==="against"?"Offered counterevidence":entry.comment.contribution==="supports"?"Supported an explanation":"Proposed an explanation"}))
    ];
  }).sort((a,b)=>b.entry.created-a.entry.created);
  const challenged=new Set(entries.filter(e=>e.role==="Challenged a result").map(e=>e.c.caseId));
  return <section id="accountability" className="card">
    <h2>How often does PubBug change its findings?</h2>
    <p>{revised.length} of {cases.length} {data?"published":"saved"} cases carry a revision flag. That includes changes in wording. We can’t reliably count material changes or attribute decisions to individual challenges yet.</p>
    <p>{totals.withdrawn} withdrawn · {totals.overturned} overturned · {totals.outstanding} without a final decision · {totals.corrected} corrected · {totals.retracted} retracted</p>
    <p>These are case outcomes. A journal correction or retraction can concern another part of the paper. These counts cannot measure PubBug’s accuracy.</p>
    <details><summary>Inspect revisions, withdrawals and reversals</summary>
      {cases.filter(c=>c.revised || ["withdrawn","overturned"].includes(c.baseStatus)).map(c=><p key={c.caseId}><a href={c.canonicalPath+"#investigation"}>{caseReading(c).title}</a> · {STATUS_LABELS[c.baseStatus]} {c.revisionNote}</p>)}
    </details>
    <h3>Credit for checking the work</h3>
    {data ? <>
      <p>{challenged.size} of {cases.length} cases have a challenge on the current version. A challenge is a request to examine evidence. Reader votes never decide the outcome.</p>
      {entries.slice(0,20).map(({entry,c,role})=><p key={c.caseId+":"+entry.number}>{entry.anonymous || !entry.handle?"Anonymous":<a href={"/people/"+entry.handle}>@{entry.handle}</a>} · <a href={"/records/"+entry.number}>{role}</a> · <a href={c.canonicalPath}>{caseReading(c).title}</a></p>)}
      {!entries.length && <p>No current reviews recorded.</p>}
    </>:<p>Community reports are temporarily unavailable.</p>}
  </section>;
}
