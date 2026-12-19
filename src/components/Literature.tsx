import { paperLink } from "@/lib/community";
import type { Literature } from "@/lib/domain/literature";

export function CitingPapers({scan}: {scan:Literature | null}) {
  if (!scan) return <details id="citing-papers"><summary>Later papers</summary>
    <p>No current scan is available for this claim. Other papers may still use the result.</p></details>;
  const leads = scan.examples.filter(row => row.kind !== "citation");
  const references = scan.examples.filter(row => row.kind === "citation");
  return <details id="citing-papers" open={leads.length>0}>
    <summary>Later papers · {scan.candidates ? scan.candidates+" possible "+(scan.candidates===1?"use":"uses")+" to check" : scan.indexed+" citations indexed"}</summary>
    <p>{scan.provider} listed {scan.total.toLocaleString("en")} citing works on {scan.updated.slice(0,10)}. PubBug indexed {scan.indexed.toLocaleString("en")} and checked {scan.checked.toLocaleString("en")} full texts from PubMed Central.{scan.pending>0 && " "+scan.pending.toLocaleString("en")+" await checking."}</p>
    <p>{scan.partial && "The citation search is incomplete. "}A citation can provide background. Even a paper that uses the study’s data may rely on a different result.</p>
    {leads.length>0 ? <>
      <p>PubBug looks for words about reuse near a reference to this paper. [source] marks that reference. Check the original passage before reporting a dependency.</p>
      {leads.slice(0,5).map(row => <article className="literature-lead" key={row.work}>
        <strong>{row.kind==="result_candidate" ? "Possible match to this result" : "Possible use of the study"}</strong>
        <p><a href={"https://pmc.ncbi.nlm.nih.gov/articles/"+row.pmc+"/"}>{row.title}</a> {row.year}</p>
        <blockquote>{row.excerpt}</blockquote>
        {row.pmc && <a href={paperLink(row.pmc)}>Check this later paper on PubBug</a>}
        <small>Matched words · {[...new Set([...row.signals,...row.matches])].join(", ")} · <a href={row.xml}>Source XML</a></small>
      </article>)}
      {leads.length>5 && <details><summary>More possible uses</summary>{leads.slice(5).map(row =>
        <p key={row.work}><a href={"https://pmc.ncbi.nlm.nih.gov/articles/"+row.pmc+"/"}>{row.title}</a> · {row.excerpt}</p>)}</details>}
      {scan.candidates>leads.length && <p>Showing the first {leads.length} matches.</p>}
    </> : <p>No matching passage found so far. Unavailable text and indirect references can hide a dependency.</p>}
    {references.length>0 && <details><summary>Sample citations</summary><ul>
      {references.slice(0,5).map(row => <li key={row.work}><a href={(row.work.startsWith("W") ? "https://openalex.org/" : "https://w3id.org/oc/meta/")+row.work}>{row.title}</a> {row.year}</li>)}
    </ul></details>}
    <a href="#compose-comment">Add evidence about a later paper</a>
  </details>;
}
