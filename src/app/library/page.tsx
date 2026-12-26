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
    <p>Search by title, author, or ID for passages, sources, or preserved text (authors, licence, and version listed on each copy).</p>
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
      <p>Query <a href="/api/library?q=soccer">topic</a>, <a href="/api/library?id=PMC6059460">ID</a>, <a href="/api/library?id=PMC6059460&amp;find=injury">phrase</a>, or <a href="/api/library?id=PMC6059460&part=table-2">one table</a>, or use <code>read_library</code> via <a href="/agents">PubBug MCP</a> (no account needed).</p>
      <p>Auto-archived CC BY 4.0 papers verify article, PMC, and Crossref licences (text only; reviewed copies may add tables). Credit authors/source, link the licence, mark changes, and check the publisher for updates.</p>
      <p><a href={reportUrl}>Report a rights concern or request removal</a> with the paper ID and passage (no personal info publicly).</p>
    </article>
  </div>;
}
