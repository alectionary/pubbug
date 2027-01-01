import { JsonLd } from "@/components/JsonLd";
import { QuickPaperLookup } from "@/components/QuickPaperLookup";
import { getCentralIndexSummary } from "@/lib/central-index";
import { DETECTOR_CALIBRATIONS, STATIC_CASES } from "@/lib/ledger";
import { getScanIndexStats } from "@/lib/scan-index";
import {
  articleJsonLd,
  breadcrumbJsonLd,
  buildMetadata,
  faqPageJsonLd,
} from "@/lib/seo";
import extensionManifest from "../../../../extension/manifest.json";
import zoteroManifest from "../../../../zotero/manifest.json";
import s from "../../pubpeer-alternatives/alternatives.module.css";

const pageTitle = "PubBug vs PubPeer: Post-Publication Review Compared";
const pageDescription =
  "Compare PubBug and PubPeer on reproducible math checks, free MIT open source, Chrome and Zotero privacy, anonymous posting, moderation, APIs and draft checks.";

export const metadata = buildMetadata({
  title: pageTitle,
  absoluteTitle: true,
  description: pageDescription,
  path: "/compare/pubpeer",
  ogImage: {
    url: "/api/og/page-compare-pubpeer",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "PubBug vs PubPeer side-by-side comparison",
  },
  keywords: [
    "PubBug vs PubPeer",
    "PubPeer vs PubBug",
    "PubPeer alternative",
    "PubPeer Chrome extension alternative",
    "PubPeer Zotero alternative",
    "PubPeer API alternative",
    "open-source PubPeer alternative",
  ],
});

const FAQ_ITEMS = [
  {
    question: "Can PubBug replace PubPeer completely?",
    answer:
      "Not for historical comments. PubPeer holds over a decade of community threads that live only on PubPeer. PubBug replaces manual math checking, closed APIs and post-publication-only workflows, and works alongside PubPeer when you want both prior comments and reproducible calculations.",
  },
  {
    question: "Does PubBug send my browsing history or Zotero library to a server?",
    answer:
      "No. Both the Chrome extension and the Zotero 11 plugin download PubBug’s public index and match DOIs locally on your device. A paper ID is sent only when you click to open a record, ask about a paper, or run a server-side lookup.",
  },
  {
    question: "Can I copy a PubBug check into a PubPeer comment?",
    answer:
      "Yes. PubBug’s case pages and Audit Studio include a neutral PubPeer draft generator and a direct DOI search link to PubPeer so you can check for existing replies before posting anywhere.",
  },
  {
    question: "Is PubBug free for researchers and AI agents?",
    answer:
      "Yes. Reading records, running browser-local calculators, using the Chrome extension and Zotero plugin, posting comments, and querying the JSON API or MCP server are free under the MIT license with no paywall.",
  },
] as const;

export default function ComparePubPeerPage() {
  const scannedPaperCount = getScanIndexStats().totalPapers;
  const centralPapers = getCentralIndexSummary().totals.papers;

  const comparisonAxes = [
    {
      dimension: "Record format & figures",
      pubbug: (
        <>
          Executive standing summary on every paper, replayable math cards
          embedded directly in comments (15 statistical checks), in-browser
          annotated figures with numbered boxes, contrast/invert controls,
          EXIF stripping, and SHA-256 hashes, plus{" "}
          <a href="/discussions">structured public discussions</a>.
        </>
      ),
      pubpeer:
        "Chronological free-text comment threads indexed by DOI, PMID or arXiv ID, with image uploads and automated author email notifications.",
    },
    {
      dimension: "Before publication",
      pubbug: (
        <>
          Browser-local <a href="/author-review">manuscript check</a>,{" "}
          <a href="/preflight">submission preflight</a> (.xlsx, .csv, JATS XML),{" "}
          <a href="/ci">CI workflows</a>, and versioned preprints.
        </>
      ),
      pubpeer:
        "Post-publication only; papers need a published DOI, PMID or preprint ID before a thread starts.",
    },
    {
      dimension: "Automated checks",
      pubbug: (
        <>
          {DETECTOR_CALIBRATIONS.length}{" "}
          <a href="/methodology">calibrated detectors</a> plus browser-local
          GRIM, statcheck, 2×2 Fisher, source-data workbook, image and ML code
          checks.
        </>
      ),
      pubpeer:
        "No built-in statistical or workbook calculator; users paste findings from external tools or manual inspection.",
    },
    {
      dimension: "Browser extensions & privacy",
      pubbug: (
        <>
          <a href="/extension">Chrome &amp; Firefox v{extensionManifest.version}</a>{" "}
          sync the public index locally every 12 hours (zero browsing-history
          upload), badge Google Scholar, PubMed, Europe PMC, and bioRxiv/medRxiv,
          and run an on-demand live paper check only when you click.
        </>
      ),
      pubpeer:
        "Browser extensions for Chrome, Firefox and Edge query PubPeer for pages you browse to show inline comment banners.",
    },
    {
      dimension: "Zotero integration",
      pubbug: (
        <>
          <a href="/zotero">PubBug for Zotero 11</a> (v{zoteroManifest.version})
          refreshes the public index at startup and hourly and matches references
          inside Zotero.
        </>
      ),
      pubpeer:
        "Official Zotero plugin flags library items that have PubPeer comments or updates.",
    },
    {
      dimension: "Author replies & anonymity",
      pubbug: (
        <>
          No email needed for pseudonymous accounts;{" "}
          <a href="/privacy">Publish anonymously</a> hides your handle publicly.
          One-click corresponding-author lookup prepares an invitation email
          linking straight into author-response mode with Crossref + ORCID
          verification. Blind human votes set review standing (
          <a href="/moderation">moderation</a>,{" "}
          <a href="/accountability">appeals</a>).
        </>
      ),
      pubpeer:
        "Supports anonymous and named commenting, with moderated publication and server-sent author notification emails.",
    },
    {
      dimension: "Open source, API & cost",
      pubbug: (
        <>
          Free and MIT open source. Unauthenticated JSON per paper (
          <code>/paper/&lt;id&gt;.json</code>),{" "}
          <a href="/openapi.json">OpenAPI 3.1</a>, CLI replay, and{" "}
          <a href="/agents">Streamable HTTP MCP</a>.
        </>
      ),
      pubpeer:
        "Free nonprofit web service; closed codebase with RSS/email alerts and extension endpoints, no public bulk comment dump or MCP server.",
    },
    {
      dimension: "Archive coverage",
      pubbug: (
        <>
          {STATIC_CASES.length.toLocaleString()} replayable cases,{" "}
          {scannedPaperCount.toLocaleString()} scanned papers, and{" "}
          <a href="/great-ai-audit">{centralPapers.toLocaleString()} papers</a>{" "}
          indexed across 11 external AI audits.
        </>
      ),
      pubpeer:
        "Operating since 2012 with the largest historical archive of post-publication comments across scientific journals.",
    },
  ];

  return (
    <div className={s.page}>
      <JsonLd
        data={[
          articleJsonLd({
            headline: pageTitle,
            description: pageDescription,
            path: "/compare/pubpeer",
            imageUrl: "/api/og/page-compare-pubpeer",
            section: "Comparisons",
            type: "Article",
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "PubPeer alternatives", path: "/pubpeer-alternatives" },
            { name: "PubBug vs PubPeer", path: "/compare/pubpeer" },
          ]),
          faqPageJsonLd({
            path: "/compare/pubpeer",
            items: FAQ_ITEMS,
          }),
        ]}
      />

      <nav className={s.breadcrumb} aria-label="Breadcrumb">
        <a href="/">PubBug</a>
        <span aria-hidden="true">/</span>
        <a href="/pubpeer-alternatives">PubPeer alternatives</a>
        <span aria-hidden="true">/</span>
        <span>PubBug vs PubPeer</span>
      </nav>

      <header className={s.hero}>
        <h1>PubBug vs PubPeer</h1>
        <p className={s.lead}>
          PubPeer is a crowdsourced forum for post-publication comments on
          published papers. PubBug is a free, MIT open-source paper verification
          ledger with replayable math checks, local-matching Zotero and Chrome
          tools, private draft checks, and open JSON and MCP APIs.
        </p>

        <QuickPaperLookup idPrefix="cmp" />

        <div className={s.actionRow}>
          <a className="run" href="/zotero">
            PubBug for Zotero 11
          </a>
          <a className="run" href="/extension">
            Chrome extension
          </a>
          <a className="run" href="/screen">
            Screen up to 100 DOIs
          </a>
          <a className={s.subtleLink} href="/pubpeer-alternatives">
            Compare all 8 PubPeer alternatives
          </a>
        </div>
      </header>

      <section className={s.section} id="matrix">
        <h2>Feature-by-feature comparison</h2>
        <div className={s.tableWrap}>
          <table className="reading-table">
            <thead>
              <tr>
                <th>Dimension</th>
                <th>PubBug</th>
                <th>PubPeer</th>
              </tr>
            </thead>
            <tbody>
              {comparisonAxes.map((row) => (
                <tr key={row.dimension}>
                  <td data-label="Dimension">
                    <div className={s.toolName}>{row.dimension}</div>
                  </td>
                  <td data-label="PubBug">{row.pubbug}</td>
                  <td data-label="PubPeer">{row.pubpeer}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={s.section} id="when-to-choose">
        <h2>When to use each platform</h2>
        <div className={s.splitGrid}>
          <article className={`${s.card} ${s.cardFeatured}`}>
            <h3>Use PubBug for</h3>
            <ul className={s.cardList}>
              <li>
                Testing whether reported means, percentages, p-values, 2×2
                tables or Excel workbooks fit the sample size and rounding
                bounds.
              </li>
              <li>
                Checking an unpublished draft or supplement locally before
                submission (<a href="/author-review">manuscript check</a>,{" "}
                <a href="/preflight">preflight</a>, <a href="/ci">CI</a>).
              </li>
              <li>
                Screening Chrome pages or Zotero 11 libraries locally without
                uploading browsing history.
              </li>
              <li>
                Connecting Python scripts, CLI tools or AI agents through{" "}
                <a href="/agents">MCP</a> and{" "}
                <a href="/openapi.json">OpenAPI</a>.
              </li>
            </ul>
            <div className={s.cardLinks}>
              <a href="/workbench#PB-003">Try a live calculation (PB-003)</a>
              <a href="/methodology">Detector calibrations</a>
            </div>
          </article>

          <article className={s.card}>
            <h3>Check PubPeer for</h3>
            <ul className={s.cardList}>
              <li>
                Historical community comments and author replies accumulated
                since 2012.
              </li>
              <li>
                Biomedical image-sleuth comment threads across older journals.
              </li>
              <li>
                PubPeer’s automated author notification email on a newly
                commented DOI.
              </li>
            </ul>
            <p>
              PubBug links directly to PubPeer’s DOI search and formats verified
              findings as neutral PubPeer drafts so both tools work together.
            </p>
          </article>
        </div>
      </section>

      <section className={s.section} id="faq">
        <h2>Common questions</h2>
        <div className={s.faqList}>
          {FAQ_ITEMS.map((item) => (
            <article key={item.question} className={s.faqItem}>
              <h3>{item.question}</h3>
              <p>{item.answer}</p>
            </article>
          ))}
        </div>
      </section>

      <nav className={s.footerLinks} aria-label="Related links">
        <a href="/pubpeer-alternatives">All PubPeer alternatives</a>
        <a href="/discussions">Paper discussions</a>
        <a href="/cases">Browse findings</a>
        <a href="/methodology">Methodology &amp; calibrations</a>
        <a href="/privacy">Posting privacy</a>
        <a href="/moderation">Moderation policy</a>
        <a href="/agents">Open API &amp; MCP</a>
      </nav>
    </div>
  );
}
