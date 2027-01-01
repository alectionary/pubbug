import { ArrowRight } from "lucide-react";
import { JsonLd } from "@/components/JsonLd";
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
  "Compare PubBug and PubPeer on reproducible math checks, Chrome and Zotero privacy, anonymous posting, moderation, open APIs and pre-submission checks.";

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

function buildComparisonAxes(scannedPaperCount: number) {
  return [
    {
      dimension: "Core record format",
      pubbug:
        "Structured calculation checks, rounding bounds, SHA-256 archived source files, revision histories, and public reader discussions.",
      pubpeer:
        "Chronological free-text comment threads indexed by DOI, PMID or arXiv ID, with inline figures and author notifications.",
    },
    {
      dimension: "Before publication",
      pubbug:
        "Private browser-local manuscript review, submission preflight (.xlsx, .csv, JATS XML), CI workflows, and versioned preprints.",
      pubpeer:
        "Post-publication only; papers need a published identifier (DOI, PMID or preprint ID) before a thread starts.",
    },
    {
      dimension: "Automated checks",
      pubbug:
        `${DETECTOR_CALIBRATIONS.length} calibrated detectors plus browser-local GRIM, statcheck, 2×2 Fisher, source-data workbook, image and ML code checks.`,
      pubpeer:
        "No built-in statistical or workbook calculator; users paste findings from external tools or manual inspection.",
    },
    {
      dimension: "Chrome extension privacy",
      pubbug:
        `Chrome v${extensionManifest.version} syncs the public index every 12 hours and matches DOIs locally in Chrome storage. Zero browsing history or passive ID uploads.`,
      pubpeer:
        "Browser extensions for Chrome, Firefox and Edge query PubPeer for pages you browse to display inline comment banners.",
    },
    {
      dimension: "Zotero integration",
      pubbug:
        `PubBug for Zotero 11 (v${zoteroManifest.version}) refreshes the public index at startup and hourly and matches references inside Zotero.`,
      pubpeer:
        "Official Zotero plugin flags library items that have PubPeer comments or updates.",
    },
    {
      dimension: "Anonymity & posting",
      pubbug:
        "Pseudonymous accounts require no email; Publish anonymously hides your handle publicly while retaining an account link for moderation.",
      pubpeer:
        "Supports both anonymous and named commenting, with moderated publication and author email alerts.",
    },
    {
      dimension: "Moderation & appeals",
      pubbug:
        "Posts publish immediately as Open · Unverified. Human-reviewed standing requires +2 net blind human votes; challenges, appeals and withdrawals are logged publicly.",
      pubpeer:
        "Moderated comment threads reviewed against PubPeer guidelines before or after posting.",
    },
    {
      dimension: "Open source & API",
      pubbug:
        "MIT-licensed codebase and curated numerical dataset, unauthenticated JSON per paper (/paper/<id>.json), OpenAPI 3.1, CLI replay and Streamable HTTP MCP (/api/mcp).",
      pubpeer:
        "Closed platform codebase; web interface, RSS/email alerts and extension endpoints without a public bulk comment dump or MCP server.",
    },
    {
      dimension: "Historical archive size",
      pubbug:
        `Growing open ledger (${STATIC_CASES.length.toLocaleString()} curated cases, ${scannedPaperCount.toLocaleString()} scanned papers, plus 17,546 external AI-audit index leads).`,
      pubpeer:
        "Operating since 2012 with the largest historical archive of post-publication comments across biomedical and scientific journals.",
    },
  ] as const;
}

const FAQ_ITEMS = [
  {
    question: "Can PubBug replace PubPeer completely?",
    answer:
      "Not for historical comments. PubPeer has over a decade of community threads that live only on PubPeer. PubBug replaces the need for manual math checking, closed APIs and post-publication-only workflows, and works best alongside PubPeer when you want to check both prior comments and reproducible calculations.",
  },
  {
    question: "Does PubBug send my browsing history or Zotero library to a server?",
    answer:
      "No. Both the Chrome extension and the Zotero 11 plugin download PubBug’s public index and match DOIs locally on your device. A paper ID is sent only when you deliberately click to open a record, ask about a paper, or run a server-side lookup.",
  },
  {
    question: "Can I copy a PubBug check into a PubPeer comment?",
    answer:
      "Yes. PubBug’s case pages and Audit Studio include a neutral PubPeer draft generator and a direct DOI search link to PubPeer so you can check for existing replies before posting anywhere.",
  },
  {
    question: "Is PubBug free for researchers and AI agents?",
    answer:
      "Yes. Reading records, running browser-local calculators, using the Chrome extension and Zotero plugin, posting comments, and querying the JSON API or MCP server are free with no paywall.",
  },
] as const;

export default function ComparePubPeerPage() {
  const comparisonAxes = buildComparisonAxes(getScanIndexStats().totalPapers);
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
        <div className="eyebrow-row">
          <span className="pill">Head-to-head comparison</span>
        </div>
        <h1>PubBug vs PubPeer</h1>
        <p className={s.lead}>
          PubPeer is built around crowdsourced post-publication comments on
          published papers. PubBug is built around reproducible calculation
          checks, local-first browser and Zotero tools, private pre-submission
          review, and open machine-readable records. Both are free for readers
          and can be used together.
        </p>
        <div className={s.actionRow}>
          <a className="cta" href="/validate">
            Try PubBug on any paper
            <ArrowRight size={15} aria-hidden="true" />
          </a>
          <a className="run" href="/pubpeer-alternatives">
            See all 8 PubPeer alternatives
          </a>
        </div>
      </header>

      <section className={s.section} id="matrix">
        <h2>Feature-by-feature comparison</h2>
        <p className={s.sub}>
          Where PubBug and PubPeer overlap, and where their architecture
          diverges.
        </p>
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
            <span className={s.cardKicker}>Choose PubBug when you want to</span>
            <h3>Verify the numbers, protect draft privacy, or automate checks</h3>
            <ul className={s.cardList}>
              <li>
                Test whether a reported mean, percentage, p-value, 2×2 table or
                Excel workbook fits the sample size and rounding bounds.
              </li>
              <li>
                Screen an unpublished manuscript or supplement locally before
                submitting to a journal (<a href="/author-review">manuscript check</a>,{" "}
                <a href="/preflight">preflight</a>, <a href="/ci">CI for science</a>).
              </li>
              <li>
                Match references in Chrome or Zotero 11 against a locally synced
                index without uploading browsing history.
              </li>
              <li>
                Query paper checks programmatically from Python, CLI, GitHub
                Actions or an AI coding agent via <a href="/agents">MCP</a> and{" "}
                <a href="/openapi.json">OpenAPI</a>.
              </li>
              <li>
                Inspect false-positive calibrations (<a href="/methodology">methodology</a>)
                and public challenge/appeal logs (<a href="/accountability">accountability</a>).
              </li>
            </ul>
          </article>

          <article className={s.card}>
            <span className={s.cardKicker}>Check PubPeer when you want to</span>
            <h3>Search a decade of community comments and image threads</h3>
            <ul className={s.cardList}>
              <li>
                Look up whether a paper published years ago already has
                anonymous reader comments or author replies on PubPeer.
              </li>
              <li>
                Follow established biomedical image-sleuth discussions across
                thousands of journals.
              </li>
              <li>
                Send PubPeer’s automated author notification email on a newly
                commented DOI.
              </li>
            </ul>
            <p>
              PubBug does not try to wall off PubPeer: every verified finding
              in PubBug can link to PubPeer’s DOI search and generate a neutral
              draft you can review before posting.
            </p>
          </article>
        </div>
      </section>

      <section className={s.section} id="try-in-60-seconds">
        <div className={s.callout}>
          <h2>Try PubBug in 60 seconds</h2>
          <p>
            Open a worked case to edit denominators live, screen up to 100
            DOIs from a BibTeX or RIS export, or install the local-matching
            Zotero 11 plugin and Chrome extension.
          </p>
          <div className={s.actionRow}>
            <a className="cta" href="/workbench#PB-003">
              Edit a live calculation (PB-003)
            </a>
            <a className="run" href="/screen">
              Screen a BibTeX or DOI list
            </a>
            <a className="run" href="/zotero">
              PubBug for Zotero 11
            </a>
            <a className="run" href="/extension">
              Chrome extension
            </a>
          </div>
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
