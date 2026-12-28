import { CitationLinks } from "./CitationLinks";
import { PubmedLinks } from "./PubmedLinks";
import { dependencies, withCitationTitles } from "@/lib/dependency-index";
import { lookupPaperScans, searchScanIndex } from "@/lib/scan-index";
import { doiKey } from "@/lib/domain/map-sources";
import Experiment from "./Experiment";
import "../citations/map.css";
import "./dependencies.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "What if you left one result out?", robots: { index: false, follow: true } };
const trace = (id: string) => "/dependencies?id=" + encodeURIComponent(id);
const number = (n = 0) => n.toLocaleString("en-US");
const map = (id: string) => "/citations?id=" + encodeURIComponent(id);
type Edge = { pmc: number; version: number; ordinal: number; pmid: number; digest: string };

function Edges({ list, incoming }: { list: Edge[]; incoming: boolean }) {
  if (!list.length) return null;
  return (
    <section>
      <h3>{incoming ? "Versions citing this PMID" : "References with PubMed identifiers"}</h3>
      {list.slice(0, 25).map((r) => {
        const v = "PMC" + r.pmc + "." + r.version;
        return (
          <div key={v + "-" + r.ordinal} className="dep-edge">
            <a href={trace("PMC" + r.pmc)}>{v}</a> → <a href={trace("PMID:" + r.pmid)}>PMID {r.pmid}</a> ·{" "}
            <a href={"https://pmc-oa-opendata.s3.amazonaws.com/" + v + "/" + v + ".xml"}>
              XML reference position {r.ordinal}
            </a>
          </div>
        );
      })}
    </section>
  );
}

function paperId(value: string) {
  const pmc =
    /^(?:https?:\/\/pmc\.ncbi\.nlm\.nih\.gov\/articles\/|pmcid[: ]+)?(PMC[1-9]\d{0,9})\/?(?:[?#].*)?$/i.exec(
      value,
    );
  const pmid = /^(?:https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/|pmid[: ]+)?([1-9]\d{0,9})\/?(?:[?#].*)?$/i.exec(
    value,
  );
  return doiKey(value) || pmc?.[1]?.toUpperCase() || (pmid ? "PMID:" + pmid[1] : "");
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const args = Object.fromEntries(
    Object.entries(await searchParams).filter((kv): kv is [string, string] => typeof kv[1] === "string"),
  );
  const query = args.id?.trim().slice(0, 256) || "";
  const identifier = paperId(query);
  const { id, doi, search, page, local, data, graph, pubmed, citations, primary, resolvedBy, trace: verified, sources } = await withCitationTitles(dependencies({
    ...args,
    id: identifier || query,
  }));
  const matches = id && !identifier ? searchScanIndex({ q: id, sort: "relevance", limit: 10, page }) : null;
  const title =
    pubmed?.paper?.title || primary?.title ||
    (identifier && !pubmed?.conflict && (local?.papers.length ?? 0) < 2 && lookupPaperScans(identifier)?.title);
  const selected = data?.selected;
  const more = matches
    ? page < matches.pages
    : id
      ? Math.max(citations?.incoming.count || 0, citations?.outgoing.count || 0, pubmed?.incoming.count || 0, pubmed?.outgoing.count || 0) > page * 25 ||
        Math.max(data?.rows.length || 0, graph?.incoming.length || 0, graph?.outgoing.length || 0) > 25
      : (data?.found || 0) > page * 25;
  const url = (p: number) => "/dependencies?" + new URLSearchParams({ ...args, page: String(p) });
  const writing = selected?.source === "writing";
  const home = !id && !search && !args.series && !args.row && page === 1;
  return (
    <div className="citation-map dep">
      {home ? (
        <h1>What if you left one result out?</h1>
      ) : (
        <a className="dep-back" href="/dependencies">
          ← Back to the worked example
        </a>
      )}
      {home && (
        <p className="dep-intro">
          Try the example or find a paper to trace its results.
        </p>
      )}
      <form className="map-search dep-search" action="/dependencies">
        <input
          name="id"
          type="search"
          defaultValue={query}
          aria-label="Paper title, DOI, PMID or PMCID"
          placeholder="Title, DOI, PMID or PMCID"
          maxLength={256}
          required
        />
        <button>Find paper</button>
        <a href="/dependencies#browse">Browse datasets</a>
      </form>
      {matches && (
        <section>
          <h1>{matches.total ? "Papers matching “" + id + "”" : "No papers found for “" + id + "”"}</h1>
          <p>
            {matches.total
              ? "Choose a paper to check for results and citations."
              : "Try fewer words or paste a DOI, PMID or PMCID."}{" "}
            Title search covers papers PubBug has scanned.
          </p>
          {matches.papers.map((p) => (
            <article key={p.paperKey}>
              <h3>
                <a href={trace(p.doi || p.pmcid || "PMID:" + p.pmid)}>{p.title || p.paperKey}</a>
              </h3>
              <small>{[p.journal, p.year, p.doi || p.pmcid].filter(Boolean).join(" · ")}</small>
            </article>
          ))}
          {!matches.total && (
            <a href={"/dependencies?q=" + encodeURIComponent(id) + "#browse"}>Search datasets for this topic →</a>
          )}
        </section>
      )}
      {id && !matches && (
        <section>
          <h1>{title || doi || id}</h1>
          {title && <p>{doi || id}</p>}
          {resolvedBy && citations?.pmid && <small>{resolvedBy} · PMID {citations.pmid}</small>}
          {local?.papers.map((p) => (
            <p key={p.pmc}>
              {p.journal} · {p.year} ·{" "}
              <a href={"https://pmc.ncbi.nlm.nih.gov/articles/PMC" + p.pmc + "/"}>PMC{p.pmc}</a>{" "}
              {p.pmid && <a href={"https://pubmed.ncbi.nlm.nih.gov/" + p.pmid + "/"}>PMID {p.pmid}</a>}{" "}
              {local.papers.length > 1 && <a href={trace("PMC" + p.pmc)}>Inspect separately</a>}
            </p>
          ))}
          {(local?.papers.length || 0) > 1 && (
            <p>Multiple records found. Showing up to six without combining their identifiers.</p>
          )}
          <p>
            <a href={map(doi || id)}>Open citation map</a>
          </p>
          {verified && (
            <div className="map-evidence">
              <strong>{verified.paper.name} · {verified.paper.where}</strong>
              <p>Four counts from RECOVERY appear in a pooled estimate and two later papers.</p>
              <a href={verified.url}>See what changes without RECOVERY →</a>
            </div>
          )}
          {data && (!verified || data.rows.length > 0) &&
            (data.rows.length ? (
              <>
                <h2>Results you can test</h2>
                <p>
                  These rows match the DOI of a study or a collection. Check the original table before treating a
                  match as proof that the paper supplied a result.
                </p>
              </>
            ) : (
              <div className="map-evidence">
                <strong>
                  {page > 1 ? "No more results on this page." : "No matching results in these datasets."}
                </strong>
                <p>Other studies may still use this paper’s results. A citation alone can’t tell you that.</p>
                <a href={trace("PMC5435166")}>See a paper with results to test →</a>
              </div>
            ))}
          {data?.rows.slice(0, 25).map((r) => (
            <article key={r.id}>
              <small>
                {r.doi === doi ? "Possible source" : "Collection publication"} · {r.id} · {r.locator}
              </small>
              <h3>
                <a href={"/dependencies?row=" + r.id}>
                  {r.study} · {r.detail || r.series}
                </a>
              </h3>
              Estimate {Number(r.b.toPrecision(6))} · Standard error {Number(r.se.toPrecision(6))} ·{" "}
              <a href={"/dependencies?row=" + r.id}>See what changes →</a>
            </article>
          ))}
          {citations && <CitationLinks index={citations} page={page} />}
          {pubmed && (pubmed.paper || pubmed.conflict || pubmed.incoming.count > 0 || !citations?.outgoing.count && !citations?.incoming.count) && <PubmedLinks index={pubmed} page={page} />}
          <details open={page > 1}>
            <summary>References in full-text articles (PMC)</summary>
            <p>
              Partial coverage. These are identifiers printed in reference lists. They may contain errors and do
              not establish numerical reuse.
            </p>
            {!graph?.incoming.length && !graph?.outgoing.length && <p>No indexed PMC references on this page.</p>}
            {graph && (
              <>
                <Edges list={graph.incoming} incoming />
                <Edges list={graph.outgoing} incoming={false} />
              </>
            )}
          </details>
        </section>
      )}
      {!data && <p className="map-warning">Dataset calculations are temporarily unavailable.</p>}
      {data && selected && (
        <section className="dep-example">
          <div className="dep-kicker">
            {home ? "Worked example" : selected.groupName} · {number(selected.size)} results
          </div>
          {home ? <h2>Does writing help students learn?</h2> : <h1>{selected.title}</h1>}
          <p>
            {writing
              ? "Positive numbers mean students who wrote scored higher on average."
              : "Compare the share of estimates at least 1.96 standard errors from zero. Results can overlap, so this share cannot tell us the overall effect."}
          </p>
          <Experiment
            key={data.requested + selected.series}
            inputs={data.inputs}
            requested={data.requested}
            writing={writing}
          />
          <details>
            <summary>How we calculated this · Sources and data</summary>
            {selected.collection && (
              <p>
                <a href={trace(selected.collection)}>Collection DOI</a> ·{" "}
                <a href={map(selected.collection)}>Citation map</a>
              </p>
            )}
            {writing ? (
              <p>
                PubBug refits the{" "}
                <a href="https://wviechtb.github.io/metadat/reference/dat.bangertdrowns2004.html">
                  metadat example
                </a>{" "}
                with a random-effects model (REML). We pool bias-corrected standardized mean differences, assume
                equal group sizes for variance estimates and use a normal confidence interval.
              </p>
            ) : (
              <p>
                We divide each estimate by its standard error and count how many absolute z scores reach 1.96. Rows
                may share participants or papers.
              </p>
            )}
            <p>
              <a href={"/api/dependencies?" + new URLSearchParams({ series: selected.series })}>
                Download inputs and baseline (JSON)
              </a>{" "}
              · <a href={writing ? sources.writing : sources.bear}>Pinned source data</a>
            </p>
          </details>
          <small>
            {writing
              ? "The 2004 review used different inputs. This comparison applies to PubBug’s calculation."
              : "This calculation describes the dataset. It can’t establish a change to the authors’ conclusion."}
          </small>
        </section>
      )}
      {data && !selected && (args.row || args.series) && (
        <p>
          We couldn’t find that result. <a href="/dependencies#browse">Choose a dataset</a>.
        </p>
      )}
      {!id && !search && page === 1 && (
        <div className="dep-examples">
          <strong>Try another example</strong>
          <a href="/dependencies/trace">See how one trial changed a pooled result</a>
          {!home && <a href="/dependencies?row=writing-46">Writing and learning</a>}
          <a href="/dependencies?row=language-326">Trace a result to the original table</a>
          <a href={trace("10.1177/02750740122064992")}>Test several results from one paper</a>
          {pubmed && <a href={trace("PMID:39652367")}>Follow climate assessment citations</a>}
        </div>
      )}
      {!id && data && (
        <section id="browse">
          {selected ? <h2>Browse datasets</h2> : <h1>Browse datasets</h1>}
          <form className="map-search" action="/dependencies#browse">
            <input
              type="search"
              name="q"
              aria-label="Search datasets"
              placeholder="Topic, dataset or collection DOI"
              defaultValue={search}
            />
            <button>Search</button>
          </form>
          {search && (
            <p>
              {number(data.found)} matches · <a href="/dependencies#browse">Clear search</a>
            </p>
          )}
          {data.groups.map((g) => (
            <a className="dep-group" key={g.series} href={"/dependencies?series=" + g.series}>
              <span>
                {g.title}
                <small>
                  {g.groupName} · {number(g.size)} results
                </small>
              </span>
              <span aria-hidden="true">→</span>
            </a>
          ))}
        </section>
      )}
      <div className="map-directions">
        {page > 1 && <a href={url(page - 1) + (id ? "" : "#browse")}>← Previous</a>}
        {more && <a href={url(page + 1) + (id ? "" : "#browse")}>Next →</a>}
      </div>
      <details className="map-sources">
        <summary>Coverage and sources</summary>
        {citations && (
          <p>
            <a href={citations.origin}>NIH iCite Open Citation Collection</a> · {number(citations.coverage.sources)} citing papers and {number(citations.coverage.pairs)} distinct links. November 2026, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. PubBug took citing PMIDs through {citations.coverage.cutoff} and selected examples, removed duplicates and self-links, and indexed both directions. Counts overlap across sources.
          </p>
        )}
        {pubmed && (
          <p>
            {number(pubmed.coverage.papers)} papers with reference lists · {number(pubmed.coverage.positions)}{" "}
            citation positions. {pubmed.attribution}{" "}
            <a href="/api/dependencies?manifest=1&amp;id=39652367">Source files and checksums</a>
          </p>
        )}
        {data && (
          <p>
            {number(data.coverage.inputs)} inputs · {number(data.coverage.linked)} with possible source DOIs ·{" "}
            {number(data.coverage.studies)} distinct source DOIs. Study matches come from BEAR. A dataset can
            change after the associated review appeared.
          </p>
        )}
        {local && (
          <p>
            <a href="https://pmc.ncbi.nlm.nih.gov/tools/ftp/">
              {number(local.catalog.rows)} PMC identifier records
            </a>{" "}
            · {local.catalog.modified}.
          </p>
        )}
        {graph && (
          <p>
            {number(graph.stats.edges)} reference positions from {number(graph.stats.versions)} XML versions. Up to
            2,000 bibliography entries per version.{" "}
            <a href={"/api/dependencies?" + new URLSearchParams({ ...args, id })}>
              Inspect JSON and source hashes
            </a>
          </p>
        )}
        <p>
          Adapted from <a href="https://osf.io/fgdet/">Arel-Bundock et al.</a> and{" "}
          <a href="https://metalab.stanford.edu/datasets.html">MetaLab contributors, 2026.1</a> (
          <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>) via{" "}
          <a href="https://github.com/wwiecek/BEAR">BEAR</a>, and the{" "}
          <a href="https://wviechtb.github.io/metadat/reference/dat.bangertdrowns2004.html">
            Bangert-Drowns et al. dataset prepared by Wolfgang Viechtbauer
          </a>
          . PubBug selects fields, numbers rows and recalculates statistics.
        </p>
      </details>
      <a href="/citations">Explore the citation map →</a>
    </div>
  );
}
