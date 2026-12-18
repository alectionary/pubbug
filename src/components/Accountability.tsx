import { revisionBreakdown } from "@/lib/domain/audit-desk";
import { discussion } from "@/lib/domain/disputes";
import { caseParticipation } from "@/lib/review-scope";
import { caseReading } from "@/lib/domain/case-reading";
import { resolutionCounts, unifiedCases, STATUS_LABELS } from "@/lib/ledger";
import { community } from "@/lib/store";

export async function Accountability(){
  const data = await community().catch(()=>null);
  const cases=unifiedCases(data);
  const totals=resolutionCounts(cases);
  const {revised,explicit}=revisionBreakdown(cases);
  const entries=cases.flatMap(c=>{
    const {assessments,comments}=caseParticipation(c,data);
    return [
      ...assessments.map(({entry,outcome})=>({entry,c,role:outcome==="Challenge"?"Challenged a result":"Repeated a check"})),
      ...comments.filter(e=>!assessments.some(a=>a.entry.number===e.number) && ["against","supports","explanation"].includes(e.comment.contribution || "")).map(entry=>({entry,c,role:entry.comment.contribution==="against"?"Offered counterevidence":entry.comment.contribution==="supports"?"Supported an explanation":"Proposed an explanation"}))
    ];
  }).toSorted((a,b)=>b.entry.created-a.entry.created);
  const decisions=cases.flatMap(c=>discussion(c,caseParticipation(c,data)).questions.map(q=>({c,q,decision:q.log.at(-1)})));
  const settled=decisions.filter(d=>!d.q.open);
  const changed=settled.filter(d=>d.decision?.disposition==="amended" || d.decision?.disposition==="withdrawn");
  const challenged=new Set(entries.filter(e=>e.role==="Challenged a result").map(e=>e.c.caseId));
  return <section id="accountability" className="card">
    <h2>How often does PubBug change its findings?</h2>
    <p>PubBug revised {revised.length} of {cases.length} {data?"published":"saved"} cases. Some edits changed only the wording.</p>
    <p>{explicit.length} revision notes explicitly withdraw a statement. For example, an editor can withdraw a proposed explanation while the original observation still stands.</p>
    <details><summary>Read the statements we withdrew</summary>
      <p>We count each revised case once when its note says “we withdraw” or “we also withdraw”. Other wording may describe a similar change.</p>
      {explicit.map(c=><p key={c.caseId}><a href={c.canonicalPath+"#investigation"}>{caseReading(c).title}</a> · {c.revisionNote}</p>)}
    </details>
    <h3>What happened to the cases?</h3>
    <p>{totals.withdrawn} whole cases withdrawn · {totals.overturned} overturned · {totals.outstanding} without a final decision · {totals.corrected} corrected · {totals.retracted} retracted</p>
    <p>A journal may correct a different part of the paper. These counts alone can’t tell us how often PubBug was right.</p>
    <details><summary>Inspect all revisions, withdrawals and reversals</summary>
      {cases.filter(c=>c.revised || ["withdrawn","overturned"].includes(c.baseStatus)).map(c=><p key={c.caseId}><a href={c.canonicalPath+"#investigation"}>{caseReading(c).title}</a> · {STATUS_LABELS[c.baseStatus]} {c.revisionNote}</p>)}
    </details>
    <h3>Reader challenges</h3>
    {data ? <>
      <p>{challenged.size} of {cases.length} cases have a challenge on the current version. A challenge is a request to examine evidence. Reader votes never decide the outcome.</p>
      {decisions.length>0 && <p>Readers disputed {decisions.length} specific observations or interpretations. {decisions.length-settled.length} remain open. {settled.length>0 && <>Editors amended or withdrew the claim in {changed.length} of {settled.length} decisions.</>} This count excludes older challenges that don’t identify the disputed point.</p>}
      {settled.map(({c,q,decision})=><p key={c.caseId+q.subject}><a href={c.canonicalPath+"#discussion"}>{q.wording}</a> · {decision?.disposition} · {decision?.reason}</p>)}
      {!!entries.length && <details><summary>Recent contributions</summary>{entries.slice(0,20).map(({entry,c,role})=><p key={c.caseId+":"+entry.number}>{entry.anonymous || !entry.handle?"Anonymous":<a href={"/people/"+entry.handle}>@{entry.handle}</a>} · <a href={"/records/"+entry.number}>{role}</a> · <a href={c.canonicalPath}>{caseReading(c).title}</a></p>)}</details>}
      {!entries.length && <p>No current reviews recorded.</p>}
    </>:<p>Community reports are temporarily unavailable.</p>}
  </section>;
}
