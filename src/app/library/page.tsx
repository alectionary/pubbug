import { JsonLd } from "@/components/JsonLd";
import { libraryCount, libraryPage, manyCopiesSearchUrl, reportUrl } from "@/lib/mirror";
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
  const indexedTotal = q ? 0 : libraryCount();
  const totalMirrored = indexedTotal > 0 ? indexedTotal : papers.length;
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
    <nav className="pb-library-crumb" aria-label="Related pages">
      <a href="/literature">Citation tracker</a>
    </nav>
    <h1>Open paper library</h1>
    <p className="pb-library-lead">Search by title, author, or ID for passages, sources, or preserved text (authors, licence, and version listed on each copy).</p>
    <form action="/library" role="search">
      <input type="search" aria-label="Search papers" placeholder="Title, author, DOI, PMID or topic" name="q" defaultValue={q} maxLength={256}/>
      <button type="submit">Search</button>
    </form>
    <p className="pb-library-stats">
      {!q && totalMirrored > papers.length && (
        <span><strong>{totalMirrored.toLocaleString()}</strong> mirrored CC BY papers</span>
      )}
      <span><strong>{papers.length}</strong> {papers.length === 1 ? "paper" : "papers"} on this page</span>
      {q && <a href="/library">Clear search</a>}
      <a href={apiHref}>JSON catalogue</a>
      <a href="#access">Agent access and rights</a>
    </p>
    {papers.length === 0 && (
      <p className="empty-note">
        {q ? (
          <>
            No preserved papers match “{q}”. PubBug mirrors openly licensed papers we can verify. You might find it on{" "}
            <a href={manyCopiesSearchUrl(q)} target="_blank" rel="nofollow noopener noreferrer">
              Many Copies ↗
            </a>
            , <a href="/library">show all papers</a>, or{" "}
            <a href={"/?papers=1&q=" + encodeURIComponent(q)}>search all paper records</a>.
          </>
        ) : (
          <>
            No preserved papers on this page. For papers we don’t mirror ourselves, you might find them on{" "}
            <a href={manyCopiesSearchUrl()} target="_blank" rel="nofollow noopener noreferrer">
              Many Copies ↗
            </a>
            .
          </>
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
    {(start || next) && (
      <div className="pb-library-pager">
        {start && <a href={firstPageHref}>← First page</a>}
        {next && <a rel="next" href={"/library?" + nextParams.toString()}>Next papers →</a>}
      </div>
    )}
    <article id="access"><h2>Agent access and rights</h2>
      <p><a href="/library/help">ChatGPT and Codex plugin help, privacy and terms</a></p>
      <p>Query <a href="/api/library?q=soccer">topic</a>, <a href="/api/library?id=PMC6059460">ID</a>, <a href="/api/library?id=PMC6059460&amp;find=injury">phrase</a>, or <a href="/api/library?id=PMC6059460&part=table-2">one table</a>, or use <code>read_library</code> via <a href="/agents">PubBug MCP</a> (no account needed).</p>
      <p>Auto-archived CC BY 4.0 papers verify article, PMC, and Crossref licences (text only; reviewed copies may add tables). Credit authors/source, link the licence, mark changes, and check the publisher for updates.</p>
      <p>Looking for a paper we don’t mirror ourselves? You might find it on <a href={manyCopiesSearchUrl(q)} target="_blank" rel="nofollow noopener noreferrer">Many Copies ↗</a>.</p>
      <p><a href={reportUrl}>Report a rights concern or request removal</a> with the paper ID and passage (no personal info publicly).</p>
    </article>
  </div>;
}
