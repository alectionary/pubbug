import { ReadingList } from "@/components/ReadingList";
import { buildMetadata } from "@/lib/seo";
import { caseReading } from "@/lib/domain/case-reading";
import { paperLink } from "@/lib/community";
import { literatureIndex, nextInvestigations } from "@/lib/domain/literature";
import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";
import "./literature.css";

export const dynamic = "force-dynamic";
export const metadata = buildMetadata({
  title:"Which later papers used the research?",
  description:"Follow citation links and inspect passages where later studies may have used a result under review.",
  path:"/literature",
});

export default async function Page() {
  const data = await community().catch(() => null);
  const cases = unifiedCases(data);
  const rows = await literatureIndex(cases);
  const picks = nextInvestigations(rows ?? [], cases);
  const leads = rows?.flatMap(({scan,c}) => {
    const first = scan.examples.find(example => example.kind !== "citation");
    return scan.candidates > 0 && first ? [{scan,c,first}] : [];
  }) ?? [];
  const sources = [...new Map(rows?.map(({scan}) => [scan.doi,scan])).values()];
  const checked = sources.reduce((n,s) => n+s.checked,0);
  const indexed = sources.reduce((n,s) => n+s.indexed,0);
  return <div className="literature-index">
    <a href="/cases">← Investigation cases</a> · <a href="/library">Open paper library</a>
    <h1>Which later papers used the research?</h1>
    <p>Look for a passage where a later study used the original result. A citation alone doesn’t establish that connection.</p>
    {!data && <p role="status">Community submissions are temporarily unavailable.</p>}
    {!rows?.length ? <p role="status">Citation scans are unavailable. <a href="/library">Search the open paper library</a> for a title, author or DOI.</p> : <>
      <p className="scan-totals"><strong>{rows.length} of {cases.length} cases indexed</strong> · {indexed.toLocaleString("en")} citation links · {checked.toLocaleString("en")} full-text checks</p>
      <p><a href="#leads">Browse {leads.length} cases with possible uses</a></p>
      <details><summary>How we trace citations</summary><p>We follow OpenAlex and OpenCitations links and read available PubMed Central text. A later conclusion may still stand if the earlier result changes. Missing text leaves that question open.</p></details>
      {!!picks.length && <section>
        <h2>Which result would you check next?</h2>
        <p>These {picks.length} later papers have PubMed Central IDs outside the current list of findings. The scan puts passages that mention a specific result first. A match alone tells us nothing about whether the later paper is right.</p>
        <ReadingList label="suggested papers" terms={picks.map(({row,c}) => [row.title,row.pmc,row.excerpt,c.doi,caseReading(c).title].join(" "))}>
          {picks.map(({row,c})=><article key={row.pmc}>
            <h3><a href={paperLink(row.pmc)}>{row.title}</a></h3>
            <p>Does this passage rely on the result in <a href={c.canonicalPath+"#citing-papers"}>{caseReading(c).title}</a>?</p>
            <blockquote>{row.excerpt}</blockquote>
            <a href={"https://pmc.ncbi.nlm.nih.gov/articles/"+row.pmc+"/"}>Read the passage in context</a> · <a href={paperLink(row.pmc)}>Check the later paper</a>
          </article>)}
        </ReadingList>
      </section>}
      <h2 id="leads">{leads.length} cases with possible uses</h2>
      <p>Each excerpt marks the reference to the original paper with [source]. Open the case to check the passage and add evidence.</p>
      <ReadingList label="citation leads" terms={leads.map(({first,c}) => [caseReading(c).title,c.doi,first.title,first.pmc,first.excerpt].join(" "))}>
      {leads.map(({scan,c,first}) => {
        return <article key={c.caseId}>
          <div className="scan-meta">{first.kind==="result_candidate" ? "Possible result match" : "Possible study use"} · {scan.candidates} {scan.candidates===1?"passage":"passages"} to check</div>
          <h3><a href={c.canonicalPath+"#citing-papers"}>{caseReading(c).title}</a></h3>
          <p>Later paper · <a href={"https://pmc.ncbi.nlm.nih.gov/articles/"+first.pmc+"/"}>{first.title}</a></p>
          <blockquote>{first.excerpt}</blockquote>
          <a href={c.canonicalPath+"#citing-papers"}>Check the evidence →</a>
        </article>;
      })}
      </ReadingList>
    </>}
  </div>;
}
