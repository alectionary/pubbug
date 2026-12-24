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
    <details>
      <summary>What the evidence shows</summary>
      <p><strong>Observation</strong> · {evidence.arithmetic ? "Reported "+evidence.reported+" · Calculated "+evidence.computed+" · "+evidence.arithmetic.replaceAll("_"," ") : "Check the original source. No automatic calculation is available here."}</p>
      <p><strong>Is it an error?</strong> · {record.resolution === "outstanding" ? "The question remains open." : "Recorded outcome: "+record.resolution}</p>
      <p><strong>What changes?</strong> · {record.impact || "The effect on the conclusion remains open."}</p>
      {record.unaffected && <p><strong>What still holds?</strong> · {record.unaffected}</p>}
      <p><strong>Why did it happen?</strong> · A calculation alone can’t establish cause or intent. Check the methods and any replies.</p>
      {events.filter(e=>e.kind.startsWith("Author response")).map(e=><p key={e.id}><a href={e.url}>{e.kind} · {e.date?.slice(0,10)}</a></p>)}
    </details>
    <div className="actions">
      {!closed && <a href="#verify">Share a check</a>}
      {communityAvailable && <a href="#compose-comment">{closed ? "Link later research" : "Propose an explanation"}</a>}
    </div>
    <dl>
      <div><dt>Case</dt><dd>{record.resolution}</dd></div>
      <div><dt>Review</dt><dd>{record.discussion?.label || (record.consensus === "uncontested reproduction" ? "Match reported" : record.consensus)}</dd></div>
      <div><dt>Response</dt><dd>{record.engagement}</dd></div>
    </dl>

    {independence ? <p>{independence.summary}</p> : <p role="status">Community checks are unavailable right now.</p>}
    {(explanations.length > 0 || substitutions.length > 0) && <details open>
      <summary>Explanations to test</summary>
      {substitutions.map(s => <p key={s.slot_index+":"+s.candidate_value}>Using {s.candidate_value} instead of {s.original_value} for {s.slot_label} gives {s.recomputed_result}. Check which value the paper specifies.</p>)}
      {explanations.map(item => <div key={item.id}>
        <p><a href={"#comment-"+item.id}>{item.text}</a></p>
        {item.evidence.map(e => <p key={e.id}><a href={"#comment-"+e.id}>{e.stance === "supports" ? "Supporting evidence" : "Counterevidence"}</a> · {e.text}</p>)}
        <a href={"#comment-"+item.id}>Reply with evidence</a>
      </div>)}
    </details>}
    <details>
      <summary>Case history ({events.length})</summary>
      <ol>{events.map(e => <li key={e.id}>
        {e.date ? <time dateTime={e.date}>{e.date.slice(0,10)}</time> : <time>Undated</time>}
        <a href={e.url}>{e.kind}</a>{e.actor && " · "+e.actor}
        {e.detail && <p>{e.detail}</p>}
      </li>)}</ol>
    </details>
    <p><a href={"/monitoring?case="+encodeURIComponent(record.caseId)}>See scheduled checks and follow up on this result →</a></p>
    <details>
      <summary>Connected research</summary>
      {graph.works.map(work => <p key={[work.role, work.doi, work.pmid, work.pmcid].join(":")}>{work.role === "primary" ? "Primary paper" : "Companion paper"} · <a href={"/paper/"+encodeURIComponent(work.doi || work.pmid || work.pmcid || "")}>{work.title || work.doi}</a></p>)}
      {graph.sources.map(s => <p key={s.canonicalKey}>{s.registry} · <a href={s.url}>{s.id}</a></p>)}
      {graph.edges.map(e => <p key={e.caseId}><a href={e.url}>{e.title}</a><br/>{e.reasons.join(" · ")}</p>)}
      <p>Shared sources and citations alone cannot establish that a conclusion depends on this result.</p>
      {graph.downstream.map(item => <p key={item.id}><a href={item.url}>{item.relationship === "cites" ? "Reported citation" : "Proposed dependency"}</a> · <a href={"#comment-"+item.id}>{item.reason}</a></p>)}
      {communityAvailable && <a href="#compose-comment">Link later work and explain which result it uses</a>}
    </details>
  </section>
  <CitingPapers scan={graph.literature} communityAvailable={communityAvailable}/>
  </>;
}
