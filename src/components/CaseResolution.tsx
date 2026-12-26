import { CitingPapers } from "./Literature";
import type { caseResolution } from "@/lib/domain/case-resolution";
import "./case-resolution.css";

type Investigation = ReturnType<typeof caseResolution>;

export function CaseResolution({ record }: {record: Investigation}) {
  const { evidence, independence, graph, events, explanations, substitutions, communityAvailable } = record;
  const closed = record.resolution !== "outstanding";
  return <><section className="resolution" id="investigation" aria-labelledby="investigation-title">
    <h2 id="investigation-title">{closed ? "After the decision" : "What would settle this?"}</h2>
    <p>{record.next}</p>
    <section>
      <h3>What the evidence shows</h3>
      <p><strong>Observation</strong> · {evidence.arithmetic ? "Reported "+evidence.reported+" · Calculated "+evidence.computed+" · "+evidence.arithmetic.replaceAll("_"," ") : "Check the original source; no automated calculation here."}</p>
      <p><strong>Is it an error?</strong> · {record.resolution === "outstanding" ? "Open." : "Recorded outcome: "+record.resolution}</p>
      <p><strong>What changes?</strong> · {record.impact || "Impact on the conclusion is open."}</p>
      {record.unaffected && <p><strong>What still holds?</strong> · {record.unaffected}</p>}
      <p><strong>Why did it happen?</strong> · A calculation alone cannot show cause or intent. Check the methods and replies.</p>
      {events.filter(e=>e.kind.startsWith("Author response")).map(e=><p key={e.id}><a href={e.url}>{e.kind} · {e.date?.slice(0,10)}</a></p>)}
    </section>
    <div className="actions">
      {!closed && <a href="#verify">Share a check</a>}
      {communityAvailable && <a href="#compose-comment">{closed ? "Link later research" : "Propose an explanation"}</a>}
    </div>
    <dl>
      <div><dt>Case</dt><dd>{record.resolution}</dd></div>
      <div><dt>Review</dt><dd>{record.discussion?.label || (record.consensus === "uncontested reproduction" ? "Match reported" : record.consensus)}</dd></div>
      <div><dt>Response</dt><dd>{record.engagement}</dd></div>
    </dl>

    {independence ? <p>{independence.summary}</p> : <p role="status">Community checks unavailable.</p>}
    {(explanations.length > 0 || substitutions.length > 0) && <section>
      <h3>Explanations to test</h3>
      {substitutions.map(s => <p key={s.slot_index+":"+s.candidate_value}>Replacing {s.original_value} with {s.candidate_value} for {s.slot_label} gives {s.recomputed_result}. Check which value the paper uses.</p>)}
      {explanations.map(item => <div key={item.id}>
        <p><a href={"#comment-"+item.id}>{item.text}</a></p>
        {item.evidence.map(e => <p key={e.id}><a href={"#comment-"+e.id}>{e.stance === "supports" ? "Supporting evidence" : "Counterevidence"}</a> · {e.text}</p>)}
        <a href={"#comment-"+item.id}>Reply with evidence</a>
      </div>)}
    </section>}
    {events.length > 0 && <section>
      <h3>Case history</h3>
      <ol>{events.map(e => <li key={e.id}>
        {e.date ? <time dateTime={e.date}>{e.date.slice(0,10)}</time> : <time>Undated</time>}
        <a href={e.url}>{e.kind}</a>{e.actor && " · "+e.actor}
        {e.detail && <p>{e.detail}</p>}
      </li>)}</ol>
    </section>}
    <p><a href={"/monitoring?case="+encodeURIComponent(record.caseId)}>Scheduled checks and follow-up →</a></p>
    <details>
      <summary>Connected research</summary>
      {graph.works.map(work => <p key={[work.role, work.doi, work.pmid, work.pmcid].join(":")}>{work.role === "primary" ? "Primary paper" : "Companion paper"} · <a href={"/paper/"+encodeURIComponent(work.doi || work.pmid || work.pmcid || "")}>{work.title || work.doi}</a></p>)}
      {graph.sources.map(s => <p key={s.canonicalKey}>{s.registry} · <a href={s.url}>{s.id}</a></p>)}
      {graph.edges.map(e => <p key={e.caseId}><a href={e.url}>{e.title}</a><br/>{e.reasons.join(" · ")}</p>)}
      <p>Shared sources or citations alone do not show dependency.</p>
      {graph.downstream.map(item => <p key={item.id}><a href={item.url}>{item.relationship === "cites" ? "Reported citation" : "Proposed dependency"}</a> · <a href={"#comment-"+item.id}>{item.reason}</a></p>)}
      {communityAvailable && <a href="#compose-comment">Link later work using this result</a>}
    </details>
  </section>
  <CitingPapers scan={graph.literature} communityAvailable={communityAvailable}/>
  </>;
}
