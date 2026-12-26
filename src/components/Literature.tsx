import { ReadingList } from "./ReadingList";
import { paperLink } from "@/lib/community";
import type { Literature } from "@/lib/domain/literature";

const number = (value:number) => value.toLocaleString("en");

export function CitingPapers({scan, communityAvailable}: {scan:Literature | null; communityAvailable:boolean}) {
  if (!scan) return <section id="citing-papers">
    <h2>Later papers</h2>
    <p>No current scan is available for this claim. Other papers may still use the result.</p>
  </section>;
  const leads = scan.examples.filter(row => row.kind !== "citation");
  const references = scan.examples.filter(row => row.kind === "citation");
  return <section id="citing-papers" aria-labelledby="later-heading">
    <h2 id="later-heading">Later papers</h2>
    <p>{scan.candidates ? <><strong>{number(scan.candidates)} possible {scan.candidates===1?"use":"uses"}</strong> in {number(scan.checked)} full texts. A paper may cite the study without using the result in question.</> : <>No matching passage found in {number(scan.checked)} full texts so far. Unavailable text and indirect references can hide a dependency.</>} {scan.partial && "The citation search is incomplete."}</p>
    <details className="scan-method">
      <summary>How PubBug checked these citations</summary>
      <p>{scan.provider} listed {number(scan.total)} citing works on {scan.updated.slice(0,10)}. PubBug indexed {number(scan.indexed)} and checked {number(scan.checked)} full texts from PubMed Central.{scan.pending>0 && " "+number(scan.pending)+" await checking."}</p>
      <p>PubBug looks for words about reuse near a reference to the original paper. [source] marks that reference. Check the original passage before reporting a dependency.</p>
    </details>
    <ReadingList label="passages" terms={leads.map(row => [row.title,row.pmc,row.excerpt,row.year].join(" "))}>
    {leads.map(row => <article className="citation-entry" key={row.work}>
      <span className="citation-meta">{row.year && row.year+" · "}{row.kind==="result_candidate" ? "Possible match to this result" : "Possible use of the study"}</span>
      <h3 className="citation-title">{row.title}</h3>
      <div className="citation-body">
        <blockquote>{row.excerpt}</blockquote>
        <div className="citation-actions">
          {row.pmc && <><a href={"https://pmc.ncbi.nlm.nih.gov/articles/"+row.pmc+"/"}>Read paper ↗</a>
          <a href={paperLink(row.pmc)}>Check on PubBug</a></>}
          <a href={row.xml}>Source XML</a>
        </div>
        <small>Matched words · {[...new Set([...row.signals,...row.matches])].join(", ")}</small>
      </div>
    </article>)}
    </ReadingList>
    {scan.candidates>leads.length && <p>Showing {leads.length} of {number(scan.candidates)} matches.</p>}
    {references.length>0 && <details className="scan-method"><summary>Sample citations</summary><ul>
      {references.slice(0,5).map(row => <li key={row.work}><a href={(row.work.startsWith("W") ? "https://openalex.org/" : "https://w3id.org/oc/meta/")+row.work}>{row.title}</a> {row.year}</li>)}
    </ul></details>}
    {communityAvailable && <a className="add-citation" href="#compose-comment">Add evidence about a later paper →</a>}
  </section>;
}
