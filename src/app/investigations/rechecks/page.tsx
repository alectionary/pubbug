import styles from "../reading.module.css";
import { paperLink } from "@/lib/community";
import { ReportLinks } from "@/components/ExternalReports";
import {
  reportDirectory,
  reportSources,
  scanTotals,
  snapshot,
} from "@/lib/external-reports";
import { rechecks, replayFor } from "@/lib/rechecks";
import { buildMetadata } from "@/lib/seo";

const path = "/investigations/rechecks";
export const metadata = buildMetadata({
  title: "Independent rechecks of published audits",
  description:
    "Compare the original reports with PubBug’s calculations on the source files.",
  path,
});
export const dynamic = "force-dynamic";

export default async function Rechecks({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; source?: string; page?: string }>;
}) {
  const params = await searchParams;
  const q = String(params.q || "")
    .trim()
    .slice(0, 200)
    .toLowerCase()
    .replace(/^https?:\/\/doi.org\//, "");
  const source = reportSources.find((s) => s === params.source) || "";
  const matches = reportDirectory.filter(
    (p) =>
      (!source || p.links.some((l) => l.source === source)) &&
      (!q ||
        [
          p.doi,
          p.pmcid,
          p.pmid,
          p.title,
          ...p.links.flatMap((l) => [l.source, l.detail, l.url]),
        ]
          .join(" ")
          .toLowerCase()
          .includes(q)),
  );
  const pages = Math.max(1, Math.ceil(matches.length / 15));
  const page = Math.max(
    1,
    Math.min(pages, Math.trunc(Number(params.page)) || 1),
  );
  const href = (n: number) =>
    path +
    "?" +
    new URLSearchParams({ q, source, page: String(n) }) +
    "#directory";
  const { papers, xml, tested, matched, pairs } = scanTotals;
  return (
    <div className={styles.page}>
      <a href="/investigations">Investigations</a> · 27 December 2026
      <h1>What holds up when we check the files?</h1>
      <p>
        We went back to the original spreadsheets and tables. In one study,
        twelve readings repeat but the median stays put. In another, a check of
        the percentages turned up a separate error.
      </p>
      <div className={styles.index}>
        {rechecks.map((r) => (
          <a href={"#" + r.id} key={r.id}>
            {r.title}
          </a>
        ))}
        <a href="/investigations/blacklight">
          Three earlier Blacklight replays
        </a>
        <a href="#directory">
          Search all published reports{" "}
          <span>{reportDirectory.length.toLocaleString("en")} papers</span>
        </a>
      </div>
      <details>
        <summary>What we screened and what we could verify</summary>
        <p>
          We combined{" "}
          <a href="https://blacklight.science/posts/papers-report-rng-data/">
            Blacklight’s list
          </a>{" "}
          with the{" "}
          <a href="https://metascienceobservatory.org/scaling-forensic-metascience/findings/">
            Metascience Observatory’s
          </a>{" "}
          generator, spreadsheet and image lists, then added Audit Science and
          Promontory Labs reports classified as synthetic data or generator
          matches. We grouped papers by DOI. Of {papers} papers, {xml} had a
          matching open article file. We checked {pairs.toLocaleString("en")}{" "}
          printed count and percentage pairs for possible whole denominators.
        </p>
        <p>
          We found eligible number sequences in Excel files for {tested} papers.
          In {matched}, at least twelve consecutive cells fit a scaled and
          shifted sequence from one of seven seeds. We tried normal and uniform
          draws in two NumPy generators. We checked up to six workbooks per
          paper, the first 20 sheets by filename and up to 32 start positions
          per numeric run. We skipped large files. This misses rounded,
          rearranged and many other sequences. It did not compare images. We
          reopened the {matched} workbooks with a second spreadsheet reader. All{" "}
          {matched} sequences matched again. In 31, the match continued beyond
          the first twelve cells. Moving the sequence by one draw left no
          matches in those initial cells. Simulation and plotting are legitimate
          uses of random draws. Each of the {matched} sequences overlaps a
          published report on the same variable. A match alone cannot tell us
          whether the supplied file was used for the analysis.
        </p>
        <p>
          The examples below, including a later report on X, were chosen
          for accessible data and specific comparisons. They cannot estimate the
          accuracy of any auditor.{" "}
          <a href="/recheck-reports.py" download>
            Download the five earlier Python rechecks
          </a>{" "}
          and run with NumPy and openpyxl. The script downloads the files,
          checks their SHA-256 hashes and prints the comparisons.
        </p>
      </details>
      {rechecks.map((r) => (
        <article key={r.id} id={r.id}>
          <a href={paperLink(r.doi)}>{r.doi}</a>
          <h2>{r.title}</h2>
          {r.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
          <div className="actions">
            <a href={"https://doi.org/" + r.doi}>Read the paper</a>
            {r.id === "shoulder" && (
              <>
                <a href="https://journals.plos.org/plosone/article/figure/image?size=large&id=10.1371/journal.pone.0357765.g001">Figure 1</a>
                <a href="/shoulder-correlations.csv" download>All 15 correlations (CSV)</a>
                <a href="/recheck-shoulder.py" download>Repeat with Python, NumPy, openpyxl and SciPy</a>
              </>
            )}
            {r.sources.map((url, i) => (
              <a key={url} href={url}>
                {url.endsWith(".xml")
                  ? "Article XML"
                  : url.includes("MOESM3")
                    ? "Supplement 3"
                    : url.includes("MOESM2")
                      ? "Supplement 2"
                      : "Workbook " + (i + 1)}
              </a>
            ))}
          </div>
          <ReportLinks id={r.doi} />
        </article>
      ))}
      <section id="directory">
        <h2>Published reports</h2>
        <p>
          Search by identifier or auditor. Titles are available for most papers
          in the screening group. Other links include a December 26{" "}
          <a href="https://scienceaudit.ai/paper/paper-1600b6bc59622f80">
            report on student grades
          </a>
          , <a href={snapshot}>Evidence Guide’s December 25 snapshot</a> and
          selected{" "}
          <a href="https://scienceaudit.ai/paper/paper-36a224f2c009ae54">
            X discussions
          </a>
          . A listing means someone published a report. It does not establish an
          error. The source may have since changed.
        </p>
        <form className={styles.filters} action={path + "#directory"}>
          <label>
            Paper or report
            <input
              name="q"
              defaultValue={q}
              type="search"
              maxLength={200}
              placeholder="DOI, title or report number"
            />
          </label>
          <label>
            Auditor
            <select name="source" defaultValue={source}>
              <option value="">All sources</option>
              {reportSources.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <button type="submit">Search</button>
        </form>
        <p>
          {matches.length.toLocaleString("en")} papers ·{" "}
          <a href={path + "#directory"}>Clear search</a>
        </p>
        {matches.slice((page - 1) * 15, page * 15).map((p) => {
          const id = p.doi && !p.doi.includes("<") ? p.doi : "PMID:" + p.pmid;
          const replay = replayFor(p.doi);
          return (
            <div key={id} className={styles.workbook}>
              <a href={paperLink(id) + "#external-reports"}>
                <strong>{p.title || id}</strong>
              </a>
              {p.title && <p>{p.doi}</p>}
              {replay && (
                <a href={replay.url}>PubBug recheck · {replay.title}</a>
              )}
              <ReportLinks id={id} />
            </div>
          );
        })}
        <nav className="actions" aria-label="Report pages">
          {page > 1 && <a href={href(page - 1)}>Previous</a>} Page {page} of{" "}
          {pages} {page < pages && <a href={href(page + 1)}>Next</a>}
        </nav>
      </section>
    </div>
  );
}
