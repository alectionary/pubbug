import styles from "../reading.module.css";
import { paperLink } from "@/lib/community-meta";
import { ReportLinks } from "@/components/ExternalReports";
import {
  reportDirectory,
  reportSources,
  scanTotals,
  snapshot,
} from "@/lib/external-reports";
import { rechecks } from "@/lib/rechecks";
import { cache } from "react";
import { searchReports, type ReportResults } from "@/lib/report-search";
import { JsonLd } from "@/components/JsonLd";
import { Directory } from "./Directory";
import directory from "./directory.module.css";
import { buildMetadata, absoluteUrl, breadcrumbJsonLd } from "@/lib/seo";

const path = "/investigations/rechecks";
const title = "Research paper audit search";
const seoTitle = "Great AI Audit Paper List & Search";
const description =
  "Search the full Great AI Audit list of 17,546 flagged papers by DOI, title or author. Compare reports across 11 audits with independent PubBug rechecks.";
export const dynamic = "force-dynamic";
type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const resultsFor = cache(async (params: Props["searchParams"]) =>
  searchReports(await params),
);

function canonical(results: ReportResults) {
  const {
    q,
    source,
    excludeSource,
    topic,
    period,
    journal,
    sort,
    multiple,
    minSources,
    rechecked,
    unrechecked,
  } = results.filters;
  const filtered = !!(
    q ||
    source ||
    excludeSource ||
    topic ||
    period ||
    journal ||
    multiple ||
    minSources ||
    rechecked ||
    unrechecked ||
    sort !== "best"
  );
  const suffix = !filtered && results.page > 1 ? "?page=" + results.page : "";
  return { filtered, url: path + suffix };
}

export async function generateMetadata({ searchParams }: Props) {
  const results = await resultsFor(searchParams);
  const { filtered, url } = canonical(results);
  return buildMetadata({
    title:
      url !== path ? `${seoTitle} · Page ${results.page}` : seoTitle,
    description,
    path: url,
    robots: filtered ? { index: false, follow: true } : undefined,
  });
}

export default async function Rechecks({ searchParams }: Props) {
  const results = await resultsFor(searchParams);
  const { filtered, url: listingUrl } = canonical(results);
  const { papers, xml, tested, matched, pairs } = scanTotals;
  const version = process.env.PUBBUG_SHA || "dev";
  return (
    <>
      <link rel="preload" as="fetch" href={"/report-index?v=" + encodeURIComponent(version)} crossOrigin="anonymous" fetchPriority="low" />
      {!filtered && (
        <JsonLd
          data={[
            breadcrumbJsonLd([
              { name: "PubBug", path: "/" },
              { name: "Investigations", path: "/investigations" },
              { name: title, path },
            ]),
            {
              "@type": "CollectionPage",
              name: title,
              description,
              url: absoluteUrl(listingUrl),
              mainEntity: {
                "@type": "ItemList",
                numberOfItems: results.total,
                itemListElement: results.items.map((item, i) => ({
                  "@type": "ListItem",
                  position: results.start + i + 1,
                  name: item.title || item.id,
                  url: absoluteUrl(item.href.replace(/#.*$/, "")),
                })),
              },
            },
          ]}
        />
      )}
      <div id="directory" className={directory.intro}>
        <div className={directory.trail}>
          <a href="/investigations">Investigations</a>
          <span>/</span> Audit directory
        </div>
        <h1>{title}</h1>
        <p>
          Search {reportDirectory.length.toLocaleString("en")} papers across{" "}
          {reportSources.length} sources. A report alone doesn’t establish an
          error. <a href="/great-ai-audit">What did the Great AI Audit find?</a>{" "}
          ·{" "}
          <a href="/investigations/auditors">
            API, batch lookup &amp; feed spec
          </a>{" "}
          · <a href="#rechecks">See what PubBug checked ↓</a>
        </p>
        <Directory initial={results} version={version} />
        <details>
          <summary>What’s in the directory?</summary>
          <p>
            Compare published reports from Audit Science, Promontory Labs,
            Blacklight, the Metascience Observatory and other sources. Several
            reports can describe the same evidence. Only a linked PubBug recheck
            describes a calculation we reviewed.
          </p>
          <p>
            We include{" "}
            <a href={snapshot}>Evidence Guide’s December 25 snapshot</a>, a
            December 26{" "}
            <a href="https://scienceaudit.ai/paper/paper-1600b6bc59622f80">
              report on student grades
            </a>{" "}
            and selected{" "}
            <a href="https://scienceaudit.ai/paper/paper-36a224f2c009ae54">
              X discussions
            </a>
            . Check the original for updates.
          </p>
          <p>
            Publication dates, authors and titles come from the source lists,{" "}
            <a href="https://europepmc.org/">Europe PMC</a>,{" "}
            <a href="https://www.crossref.org/">Crossref</a> and{" "}
            <a href="https://datacite.org/">DataCite</a> where available. Search
            by DOI or PubMed ID for papers with incomplete citations. The year
            filter uses the paper’s publication year.
          </p>
        </details>
      </div>
      <div
        className={styles.page}
        id="rechecks"
        style={{ scrollMarginTop: 90 }}
      >
        <a href="/investigations">Investigations</a> · 27 December 2026
        <h2>What holds up when we check the files?</h2>
        <p>
          We went back to the original spreadsheets and tables. In one study,
          twelve readings repeat but the median stays put. In another, a check
          of the percentages turned up a separate error.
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
            We found eligible number sequences in Excel files for {tested}{" "}
            papers. In {matched}, at least twelve consecutive cells fit a scaled
            and shifted sequence from one of seven seeds. We tried normal and
            uniform draws in two NumPy generators. We checked up to six
            workbooks per paper, the first 20 sheets by filename and up to 32
            start positions per numeric run. We skipped large files. This misses
            rounded, rearranged and many other sequences. It did not compare
            images. We reopened the {matched} workbooks with a second
            spreadsheet reader. All {matched} sequences matched again. In 31,
            the match continued beyond the first twelve cells. Moving the
            sequence by one draw left no matches in those initial cells.
            Simulation and plotting are legitimate uses of random draws. Each of
            the {matched} sequences overlaps a published report on the same
            variable. A match alone cannot tell us whether the supplied file was
            used for the analysis.
          </p>
          <p>
            The examples below, including a later report on X, were chosen for
            accessible data and specific comparisons. They cannot estimate the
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
              {r.script && (
                <a href={r.script} download>Repeat eight checks with Python, openpyxl and SciPy</a>
              )}
              {r.id === "cardiomyopathy" && (
                <a href="/cardiomyopathy-correlations.csv" download>All 96 correlations (CSV)</a>
              )}
              {r.id === "bmi" && (
                <a href="https://doi.org/10.1371/journal.pone.0344597">Journal correction</a>
              )}
              {r.id === "shoulder" && (
                <>
                  <a href="https://journals.plos.org/plosone/article/figure/image?size=large&id=10.1371/journal.pone.0357765.g001">
                    Figure 1
                  </a>
                  <a href="/shoulder-correlations.csv" download>
                    All 15 correlations (CSV)
                  </a>
                  <a href="/recheck-shoulder.py" download>
                    Repeat with Python, NumPy, openpyxl and SciPy
                  </a>
                </>
              )}
              {r.sources.map((url, i) => (
                <a key={url} href={url}>
                  {url.endsWith(".xml")
                    ? "Article XML"
                    : url.endsWith("si_003.xlsx")
                      ? "Table S3"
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
        <a href="#directory">Back to audit search ↑</a>
      </div>
    </>
  );
}
