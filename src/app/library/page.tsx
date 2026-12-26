import { JsonLd } from "@/components/JsonLd";
import { libraryPage, reportUrl } from "@/lib/mirror";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";
import "./library.css";

export const dynamic = "force-dynamic";
const libraryDescription =
  "Search preserved research by author, DOI or topic. Read the original tables alongside PubBug checks and retrieve individual sections as JSON.";
export const metadata = buildMetadata({
  title: "Open paper library",
  path: "/library",
  description: libraryDescription,
});

export default async function Library({ searchParams }: { searchParams: Promise<{ q?: string; cursor?: string }> }) {
  const { q: query, cursor } = await searchParams;
  const q = typeof query === "string" ? query.slice(0, 256) : "";
  const start = typeof cursor === "string" && /^[1-9]\d{0,14}$/.test(cursor) ? cursor : "";
  const { papers, next } = await libraryPage(q, start);
  const apiParams = new URLSearchParams();
  if (q) apiParams.set("q", q);
  if (start) apiParams.set("cursor", start);
  const apiHref = apiParams.size ? "/api/library?" + apiParams.toString() : "/api/library";
  const firstPageHref = q ? "/library?" + new URLSearchParams({ q }).toString() : "/library";
  const nextParams = new URLSearchParams();
  if (q) nextParams.set("q", q);
  if (next) nextParams.set("cursor", next);
  return <div className="pb-library">
    <JsonLd
      data={[
        collectionListJsonLd({
          name: "Open paper library",
          description: libraryDescription,
          path: "/library",
          items: papers.map(p => ({
            name: p.title,
            path: p.url,
            ...(p.guide ? { description: p.guide } : {}),
          })),
        }),
        breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Open paper library", path: "/library" },
        ]),
      ]}
    />
    <a href="/literature">Citation tracker</a>
    <h1>Open paper library</h1>
    <p>Search by title, author or identifier. Open a paper to find a passage, check its source or download the preserved text. Each copy names its authors, licence and source version.</p>
    <form action="/library" role="search">
      <input type="search" aria-label="Search papers" placeholder="Title, author, DOI, PMID or topic" name="q" defaultValue={q} maxLength={256}/>
      <button type="submit">Search</button>
    </form>
    <p>{papers.length} {papers.length === 1 ? "paper" : "papers"} on this page {q && <a href="/library">Clear search</a>} · <a href={apiHref}>JSON catalogue</a> · <a href="#access">Agent access and rights</a></p>
    {papers.length === 0 && (
      <p className="empty-note">
        {q ? (
          <>
            No preserved papers match “{q}”. <a href="/library">Show all papers</a> or{" "}
            <a href={"/?papers=1&q=" + encodeURIComponent(q)}>search all paper records</a>.
          </>
        ) : (
          "No preserved papers on this page."
        )}
      </p>
    )}
    {papers.map(p => <article key={p.version}>
      <div className="library-meta">{p.citation}</div>
      <h2><a href={p.url}>{p.title}</a></h2>
      <p>{p.authors.join(", ")}</p>
      {p.guide && <p>{p.guide}</p>}
      {p.focus ? <><a href={p.url+"#"+p.focus}>Inspect {p.focus.replace("-", " ")}</a> · {p.tables.length} tables</> : <a href={p.url}>Read preserved text</a>} · <a href={p.api}>JSON</a> · <a href={p.license}>CC BY 4.0</a>
    </article>)}
    {start && <a href={firstPageHref}>First page</a>}{" "}
    {next && <a rel="next" href={"/library?" + nextParams.toString()}>Next papers →</a>}
    <article id="access"><h2>Agent access and rights</h2>
      <p>Search <a href="/api/library?q=soccer">by topic</a> or open a <a href="/api/library?id=PMC6059460">paper by ID</a>. Add <a href="/api/library?id=PMC6059460&amp;find=injury">a phrase to find</a>, select a section or request <a href="/api/library?id=PMC6059460&part=table-2">one table</a>. The same queries work with the <code>read_library</code> tool on <a href="/agents">PubBug MCP</a>. No account required.</p>
      <p>We check the article and PubMed Central licence. Automatically included papers also need a matching publisher licence in Crossref. They contain selected text only. Separately reviewed copies can include tables. This collection covers selected CC BY 4.0 articles. Credit the authors and source, link the licence and mark changes when reusing text. Check the publisher for corrections and exclusions.</p>
      <p><a href={reportUrl}>Report a rights concern or request removal</a>. Include the paper ID and affected passage. Public reports should omit personal information.</p>
    </article>
  </div>;
}
