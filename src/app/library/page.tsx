import { libraryPage, reportUrl } from "@/lib/mirror";
import { buildMetadata } from "@/lib/seo";
import "./library.css";

export const dynamic = "force-dynamic";
export const metadata = buildMetadata({
  title: "Open paper library", path: "/library",
  description: "Search preserved research by author, DOI or topic. Read the original tables alongside PubBug checks and retrieve individual sections as JSON.",
});

export default async function Library({ searchParams }: { searchParams: Promise<{ q?: string; cursor?: string }> }) {
  const { q: query, cursor } = await searchParams;
  const q = typeof query === "string" ? query.slice(0, 256) : "";
  const start = typeof cursor === "string" && /^[1-9]\d{0,14}$/.test(cursor) ? cursor : "";
  const { papers, next } = await libraryPage(q, start);
  const params = new URLSearchParams({ q });
  if (start) params.set("cursor", start);
  return <div className="pb-library">
    <a href="/literature">Citation tracker</a>
    <h1>Open paper library</h1>
    <p>Search by title, author or identifier. Open a paper to find a passage, check its source or download the preserved text. Each copy names its authors, licence and source version.</p>
    <form action="/library" role="search">
      <input type="search" aria-label="Search papers" placeholder="Title, author, DOI, PMID or topic" name="q" defaultValue={q} maxLength={256}/>
      <button type="submit">Search</button>
    </form>
    <p>{papers.length} {papers.length === 1 ? "paper" : "papers"} on this page {q && <a href="/library">Clear search</a>} · <a href={"/api/library?"+params.toString()}>JSON catalogue</a> · <a href="#access">Agent access and rights</a></p>
    {papers.map(p => <article key={p.version}>
      <div className="library-meta">{p.citation}</div>
      <h2><a href={p.url}>{p.title}</a></h2>
      <p>{p.authors.join(", ")}</p>
      {p.guide && <p>{p.guide}</p>}
      {p.focus ? <><a href={p.url+"#"+p.focus}>Inspect {p.focus.replace("-", " ")}</a> · {p.tables.length} tables</> : <a href={p.url}>Read preserved text</a>} · <a href={p.api}>JSON</a> · <a href={p.license}>CC BY 4.0</a>
    </article>)}
    {start && <a href={"/library?q="+encodeURIComponent(q)}>First page</a>}{" "}
    {next && <a rel="next" href={"/library?"+new URLSearchParams({ q, cursor: next }).toString()}>Next papers →</a>}
    <article id="access"><h2>Agent access and rights</h2>
      <p>Search <a href="/api/library?q=soccer">by topic</a> or open a <a href="/api/library?id=PMC6059460">paper by ID</a>. Add <a href="/api/library?id=PMC6059460&amp;find=injury">a phrase to find</a>, select a section or request <a href="/api/library?id=PMC6059460&part=table-2">one table</a>. The same queries work with the <code>read_library</code> tool on <a href="/agents">PubBug MCP</a>. No account required.</p>
      <p>We check the article and PubMed Central licence. Automatically included papers also need a matching publisher licence in Crossref. They contain selected text only. Separately reviewed copies can include tables. This collection covers selected CC BY 4.0 articles. Credit the authors and source, link the licence and mark changes when reusing text. Check the publisher for corrections and exclusions.</p>
      <p><a href={reportUrl}>Report a rights concern or request removal</a>. Include the paper ID and affected passage. Public reports should omit personal information.</p>
    </article>
  </div>;
}
