import { ArrowRight, ArrowUpRight } from "lucide-react";
import { JsonLd } from "@/components/JsonLd";
import { DETECTOR_CALIBRATIONS, STATIC_CASES } from "@/lib/ledger";
import { getScanIndexStats } from "@/lib/scan-index";
import { researchTools } from "@/lib/research-tools";
import { calculators } from "@/lib/tools";
import {
  articleJsonLd,
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
  faqPageJsonLd,
} from "@/lib/seo";
import extensionManifest from "../../../extension/manifest.json";
import zoteroManifest from "../../../zotero/manifest.json";
import s from "./alternatives.module.css";

const pageTitle = "PubPeer Alternatives: Post-Publication Review Tools · PubBug";
const pageDescription =
  "Compare PubBug, PubPeer, Retraction Watch, scite, PREreview, Peer Community In, OpenReview and Hypothesis for post-publication peer review.";

export const metadata = buildMetadata({
  title: pageTitle,
  absoluteTitle: true,
  description: pageDescription,
  path: "/pubpeer-alternatives",
  ogImage: {
    url: "/api/og/page-pubpeer-alternatives",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "PubPeer alternatives compared for post-publication peer review",
  },
  keywords: [
    "PubPeer alternatives",
    "PubPeer alternative",
    "sites like PubPeer",
    "post-publication peer review platforms",
    "PubBug vs PubPeer",
    "PubPeer Chrome extension alternative",
    "PubPeer Zotero plugin alternative",
    "open-source post-publication peer review",
  ],
});

type PlatformRow = {
  name: string;
  tagline: string;
  primaryRole: string;
  openChecks: string;
  anonymity: string;
  integrations: string;
  dataAccess: string;
  cost: string;
  featured?: boolean;
};

const PLATFORM_ROWS: readonly PlatformRow[] = [
  {
    name: "PubBug",
    tagline: "pubbug.org",
    primaryRole: "Reproducible math, spreadsheet, image and code checks, paper discussions, and versioned preprints",
    openChecks: "Yes (recomputable proofs, GRIM, p-values, workbooks, image & code checks)",
    anonymity: "Pseudonymous or anonymous posting (no email required)",
    integrations: `Chrome v${extensionManifest.version}, Zotero 11 v${zoteroManifest.version} (local index matching), CLI, MCP`,
    dataAccess: "MIT open source, unauthenticated JSON, OpenAPI 3.1, Streamable HTTP MCP",
    cost: "Free & open source",
    featured: true,
  },
  {
    name: "PubPeer",
    tagline: "pubpeer.com",
    primaryRole: "Crowdsourced post-publication comment threads and author alerts across published papers",
    openChecks: "Free-text comments and user-uploaded figures",
    anonymity: "Anonymous or named accounts",
    integrations: "Chrome, Firefox, Edge extensions; Zotero plugin",
    dataAccess: "Web search and alerts; no open public comment dump or MCP server",
    cost: "Free (nonprofit)",
  },
  {
    name: "Retraction Watch",
    tagline: "retractionwatch.com",
    primaryRole: "Reporting and global database of formal retractions and expressions of concern",
    openChecks: "Formal publisher notices and reason codes",
    anonymity: "Editorial database (tips accepted privately)",
    integrations: "Synced via Crossref and Zotero built-in retraction alerts",
    dataAccess: "Open database download via Crossref",
    cost: "Free (nonprofit)",
  },
  {
    name: "scite",
    tagline: "scite.ai",
    primaryRole: "Smart citation index classifying citing sentences as supporting, contrasting or mentioning",
    openChecks: "Automated citation-context classification",
    anonymity: "Not a comment forum",
    integrations: "Browser extension and Zotero plugin",
    dataAccess: "Commercial API and web dashboard",
    cost: "Freemium / paid plans",
  },
  {
    name: "PREreview",
    tagline: "prereview.org",
    primaryRole: "Structured community peer review and live review clubs for preprints",
    openChecks: "Structured qualitative review templates",
    anonymity: "ORCID-linked public or pseudonymous personas",
    integrations: "DOI-assigned reviews linked to bioRxiv, medRxiv and arXiv",
    dataAccess: "Open CC-BY reviews and API",
    cost: "Free (nonprofit)",
  },
  {
    name: "Peer Community In (PCI)",
    tagline: "peercommunityin.org",
    primaryRole: "Discipline communities that peer-review and formally recommend public preprints",
    openChecks: "Named editorial peer review and public decision letters",
    anonymity: "Open review reports; referees may stay anonymous",
    integrations: "Works over open preprint servers and institutional repositories",
    dataAccess: "Open access reviews and recommendations",
    cost: "Free (nonprofit)",
  },
  {
    name: "OpenReview",
    tagline: "openreview.net",
    primaryRole: "Open peer review, rebuttals and public discussion, mainly for ML and CS conferences",
    openChecks: "Conference review forms, scores and author rebuttals",
    anonymity: "Venue-controlled (blind review or public named comments)",
    integrations: "Python API and venue workflows (ICLR, NeurIPS, TMLR)",
    dataAccess: "Public REST and Python API",
    cost: "Free for readers",
  },
  {
    name: "Hypothesis",
    tagline: "web.hypothes.is",
    primaryRole: "Inline web and PDF margin annotations layered on top of any published article",
    openChecks: "Free-text public or group margin notes",
    anonymity: "Named or pseudonymous accounts",
    integrations: "Chrome extension, bookmarklet and publisher embeds",
    dataAccess: "Open-source client and public annotation API",
    cost: "Free for individual users",
  },
];

const WORKFLOW_PICKS = [
  {
    need: "Verify reported numbers, p-values, percentages or Excel source data",
    recommendation:
      "Use PubBug. Paste an excerpt, load a DOI, or drop a .xlsx workbook to run deterministic checks with rounding bounds and replayable math.",
    href: "/validate",
    linkLabel: "Try the paper checker",
  },
  {
    need: "Screen a Zotero library or BibTeX list with local matching",
    recommendation:
      "Use PubBug for Zotero 11 or the reference screener. The Zotero plugin downloads the public index and matches references on your device without sending your library.",
    href: "/zotero",
    linkLabel: "Get PubBug for Zotero",
  },
  {
    need: "Check an unpublished manuscript privately before submitting",
    recommendation:
      "PubPeer only covers published papers. PubBug’s manuscript checker and private notebook run locally in your browser so drafts never leave your machine unless you opt into AI review.",
    href: "/author-review",
    linkLabel: "Check a draft privately",
  },
  {
    need: "Check whether a paper has older community comments or image threads",
    recommendation:
      "Check PubPeer as well. PubPeer holds over a decade of community comments. PubBug links directly to PubPeer searches and exports neutral PubPeer drafts when you verify a calculation.",
    href: "/compare/pubpeer",
    linkLabel: "Read PubBug vs PubPeer",
  },
  {
    need: "Give an AI coding or research agent live paper integrity checks",
    recommendation:
      "Connect Claude Code, Codex, Cursor or Google Antigravity to PubBug’s unauthenticated Streamable HTTP MCP server or read /paper/<id>.json directly.",
    href: "/agents",
    linkLabel: "Connect an AI agent",
  },
  {
    need: "Track formal retractions, contrasting citations or preprint reviews",
    recommendation:
      "Pair PubBug with Retraction Watch (formal retractions via Crossref), scite (contrasting citations), and PREreview, PCI or OpenReview (qualitative preprint peer review).",
    href: "/screen",
    linkLabel: "Screen up to 100 DOIs",
  },
] as const;

const FAQ_ITEMS = [
  {
    question: "What is the closest open-source alternative to PubPeer?",
    answer:
      "PubBug (pubbug.org) is an MIT-licensed, open-source platform for post-publication discussion, reproducible calculation checks, browser/Zotero alerts and versioned preprints. Unlike comment-only forums, PubBug pairs reader discussions with deterministic statistical, workbook, image and code checks, plus an open JSON API and MCP server.",
  },
  {
    question: "Can I post anonymously on PubBug like on PubPeer?",
    answer:
      "Yes. You can create a pseudonymous PubBug account without an email address and choose Publish anonymously so posts display as Anonymous while keeping an account link for moderation. Author replies are self-declared and public, and every finding page also offers a private inbox for editor-only evidence.",
  },
  {
    question: "Does PubBug have a Chrome extension and Zotero plugin like PubPeer?",
    answer:
      `Yes. PubBug for Chrome (v${extensionManifest.version}) displays findings and discussion counts inline on Google Scholar, PubMed, PMC, Europe PMC, Semantic Scholar, arXiv, bioRxiv, medRxiv and 35+ publisher sites, matching locally in Chrome storage with zero browsing history upload. PubBug for Zotero 11 (v${zoteroManifest.version}) checks selected references locally against the public index.`,
  },
  {
    question: "Should I use PubBug instead of PubPeer, or use both?",
    answer:
      "Most researchers benefit from using both. PubPeer has a much larger historical archive of community comments accumulated since 2012. PubBug adds reproducible math checks, source-data workbook forensics, calibrated false-positive rates, private pre-submission checks, and open machine-readable APIs. PubBug even formats verified findings as neutral PubPeer drafts.",
  },
  {
    question: "How is PubBug moderation different from PubPeer?",
    answer:
      "New PubBug posts publish immediately labelled Open · Unverified rather than waiting in a closed queue. Human-reviewed standing requires +2 net support from reviewers voting blind to prior votes and AI notes, and any post is hidden at +2 net objections. Every label applies to one checked result, never the entire paper, and challenges and appeals are published on the accountability log.",
  },
  {
    question: "Can I check an unpublished draft paper without posting publicly?",
    answer:
      "Yes. PubBug’s manuscript review, private notebook, submission preflight and source-data checker run locally in your browser. Drafts are never published unless you deliberately submit a preprint or public comment.",
  },
] as const;

export default function PubPeerAlternativesPage() {
  const scanStats = getScanIndexStats();
  const caseCount = STATIC_CASES.length;
  const calibratedCount = DETECTOR_CALIBRATIONS.length;
  const localToolCount = calculators.length + researchTools.length;

  return (
    <div className={s.page}>
      <JsonLd
        data={[
          articleJsonLd({
            headline: "PubPeer alternatives for post-publication peer review",
            description: pageDescription,
            path: "/pubpeer-alternatives",
            imageUrl: "/api/og/page-pubpeer-alternatives",
            section: "Comparisons",
            type: "Article",
          }),
          collectionListJsonLd({
            name: "PubPeer alternatives for post-publication peer review",
            description: pageDescription,
            path: "/pubpeer-alternatives",
            items: [
              {
                name: "PubBug — open-source post-publication checks and discussions",
                path: "/compare/pubpeer",
              },
              {
                name: "PubBug Chrome extension (local matching on 35+ journal sites)",
                path: "/extension",
              },
              {
                name: "PubBug for Zotero 11 (local reference screening)",
                path: "/zotero",
              },
              {
                name: "PubBug paper discussions and author replies",
                path: "/discussions",
              },
              {
                name: "PubBug private manuscript check",
                path: "/author-review",
              },
              {
                name: "PubBug MCP server and open JSON API",
                path: "/agents",
              },
            ],
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "PubPeer alternatives", path: "/pubpeer-alternatives" },
          ]),
          faqPageJsonLd({
            path: "/pubpeer-alternatives",
            items: FAQ_ITEMS,
          }),
        ]}
      />

      <nav className={s.breadcrumb} aria-label="Breadcrumb">
        <a href="/">PubBug</a>
        <span aria-hidden="true">/</span>
        <span>PubPeer alternatives</span>
      </nav>

      <header className={s.hero}>
        <div className="eyebrow-row">
          <span className="pill">Post-publication peer review</span>
        </div>
        <h1>PubPeer alternatives for post-publication peer review</h1>
        <p className={s.lead}>
          PubPeer is the largest archive of crowdsourced comments on published
          papers, but researchers looking for a PubPeer alternative usually want
          one of four things it does not offer: reproducible calculation checks,
          open API and MCP access, private pre-submission screening, or an
          open-source codebase. Here is how PubBug and seven other platforms
          compare.
        </p>
        <div className={s.actionRow}>
          <a className="cta" href="/compare/pubpeer">
            PubBug vs PubPeer
            <ArrowRight size={15} aria-hidden="true" />
          </a>
          <a className="run" href="/validate">
            Check a paper now
          </a>
          <a className={s.subtleLink} href="/extension">
            Chrome extension &amp; Zotero plugin
          </a>
        </div>
      </header>

      <nav className={s.jumpNav} aria-label="On this page">
        <a href="#comparison-table">Comparison table</a>
        <a href="#which-tool">Which tool fits</a>
        <a href="#platforms">Platform breakdown</a>
        <a href="#alongside-pubpeer">Using PubBug with PubPeer</a>
        <a href="#faq">FAQ</a>
      </nav>

      <section className={s.stats} aria-label="PubBug live coverage">
        <div className={s.stat}>
          <strong>{caseCount.toLocaleString()}</strong>
          <span>Published investigation cases with replayable evidence</span>
        </div>
        <div className={s.stat}>
          <strong>{scanStats.totalPapers.toLocaleString()}</strong>
          <span>Scanned papers indexed across stats, images and workbooks</span>
        </div>
        <div className={s.stat}>
          <strong>{calibratedCount}</strong>
          <span>Calibrated forensic detectors with measured false-alarm rates</span>
        </div>
        <div className={s.stat}>
          <strong>{localToolCount}</strong>
          <span>Browser-local statistical calculators and research checkers</span>
        </div>
      </section>

      <section className={s.section} id="comparison-table">
        <h2>Side-by-side comparison of PubPeer alternatives</h2>
        <p className={s.sub}>
          No single site replaces every role in post-publication review. Compare
          each platform by what it checks, how you can participate, and whether
          its data is open.
        </p>
        <div className={s.tableWrap}>
          <table className="reading-table">
            <thead>
              <tr>
                <th>Platform</th>
                <th>Primary role</th>
                <th>Executable checks</th>
                <th>Anonymity</th>
                <th>Browser &amp; Zotero</th>
                <th>Open data &amp; API</th>
                <th>Cost</th>
              </tr>
            </thead>
            <tbody>
              {PLATFORM_ROWS.map((row) => (
                <tr
                  key={row.name}
                  className={row.featured ? s.highlightRow : undefined}
                >
                  <td data-label="Platform">
                    <div className={s.toolName}>{row.name}</div>
                    <div className={s.toolSub}>{row.tagline}</div>
                  </td>
                  <td data-label="Primary role">{row.primaryRole}</td>
                  <td data-label="Executable checks">{row.openChecks}</td>
                  <td data-label="Anonymity">{row.anonymity}</td>
                  <td data-label="Browser and Zotero">{row.integrations}</td>
                  <td data-label="Open data and API">{row.dataAccess}</td>
                  <td data-label="Cost">{row.cost}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={s.section} id="which-tool">
        <h2>Which PubPeer alternative fits your workflow?</h2>
        <p className={s.sub}>
          Start from the job you are trying to do rather than looking for one
          drop-in clone.
        </p>
        <div className={s.workflowGrid}>
          {WORKFLOW_PICKS.map((pick) => (
            <article key={pick.need} className={s.workflowCard}>
              <h3>{pick.need}</h3>
              <p>{pick.recommendation}</p>
              <a href={pick.href}>
                {pick.linkLabel} →
              </a>
            </article>
          ))}
        </div>
      </section>

      <section className={s.section} id="platforms">
        <h2>Detailed breakdown of the main PubPeer alternatives</h2>
        <p className={s.sub}>
          Each platform below covers a distinct slice of scientific scrutiny,
          from mathematical verification to formal retraction tracking and open
          preprint peer review.
        </p>
        <div className={s.cardGrid}>
          <article className={`${s.card} ${s.cardFeatured}`}>
            <div className={s.cardMeta}>
              <span className={s.cardKicker}>Open-source verification + discussion</span>
              <span className="pill pill-verified">MIT License</span>
            </div>
            <h3>1. PubBug</h3>
            <p>
              PubBug pairs post-publication paper discussions with deterministic
              checks for reported percentages, means (GRIM), p-values, 2×2
              tables, Excel source data, microscope images and ML code. Every
              finding links to the exact table row or file hash and invites
              alternative explanations.
            </p>
            <ul className={s.cardList}>
              <li>
                <strong>Local-first privacy:</strong> Chrome v{extensionManifest.version} and
                Zotero 11 v{zoteroManifest.version} match DOIs locally without uploading
                your browsing history or library.
              </li>
              <li>
                <strong>Before and after publication:</strong> Screen private
                drafts in the browser before submitting, or publish a versioned
                preprint with open calculation checks.
              </li>
              <li>
                <strong>Open API &amp; MCP:</strong> Read any paper record at{" "}
                <code>/paper/&lt;id&gt;.json</code> or connect agents via{" "}
                <code>/api/mcp</code> without an account.
              </li>
            </ul>
            <div className={s.cardLinks}>
              <a href="/compare/pubpeer">PubBug vs PubPeer →</a>
              <a href="/discussions">Discussions</a>
              <a href="/methodology">Methodology</a>
            </div>
          </article>

          <article className={s.card}>
            <div className={s.cardMeta}>
              <span className={s.cardKicker}>Retraction database</span>
            </div>
            <h3>2. Retraction Watch</h3>
            <p>
              Retraction Watch tracks formal retractions, corrections and
              expressions of concern worldwide. Its database is now open via
              Crossref and integrated directly into Zotero and PubBug paper
              records. Use it when you need official editorial outcomes rather
              than open reader debate.
            </p>
            <div className={s.cardLinks}>
              <a href="https://retractionwatch.com/" target="_blank" rel="noreferrer">
                retractionwatch.com <ArrowUpRight size={13} aria-hidden="true" />
              </a>
              <a href="/outcomes">PubBug outcomes tracker</a>
            </div>
          </article>

          <article className={s.card}>
            <div className={s.cardMeta}>
              <span className={s.cardKicker}>Smart citations</span>
            </div>
            <h3>3. scite</h3>
            <p>
              scite extracts citation statements from full-text papers and tags
              each citation as supporting, contrasting or mentioning. It is not
              a discussion forum, but its browser extension and Zotero plugin
              quickly surface later papers that failed to replicate or
              challenged an earlier claim.
            </p>
            <div className={s.cardLinks}>
              <a href="https://scite.ai/" target="_blank" rel="noreferrer">
                scite.ai <ArrowUpRight size={13} aria-hidden="true" />
              </a>
              <a href="/citations">PubBug citation map</a>
            </div>
          </article>

          <article className={s.card}>
            <div className={s.cardMeta}>
              <span className={s.cardKicker}>Preprint peer review</span>
            </div>
            <h3>4. PREreview</h3>
            <p>
              PREreview hosts structured, DOI-backed open peer reviews and live
              review clubs for preprints on bioRxiv, medRxiv, arXiv and other
              servers. It is built for constructive pre-journal review rather
              than post-publication forensic threads.
            </p>
            <div className={s.cardLinks}>
              <a href="https://prereview.org/" target="_blank" rel="noreferrer">
                prereview.org <ArrowUpRight size={13} aria-hidden="true" />
              </a>
              <a href="/preprints">PubBug preprints</a>
            </div>
          </article>

          <article className={s.card}>
            <div className={s.cardMeta}>
              <span className={s.cardKicker}>Community recommendations</span>
            </div>
            <h3>5. Peer Community In (PCI)</h3>
            <p>
              PCI organizes volunteer editorial communities in ecology,
              evolutionary biology, neuroscience and other fields to peer-review
              public preprints and publish signed recommendations free of charge
              for authors and readers.
            </p>
            <div className={s.cardLinks}>
              <a href="https://peercommunityin.org/" target="_blank" rel="noreferrer">
                peercommunityin.org <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            </div>
          </article>

          <article className={s.card}>
            <div className={s.cardMeta}>
              <span className={s.cardKicker}>Conference open review</span>
            </div>
            <h3>6. OpenReview</h3>
            <p>
              OpenReview powers transparent peer review, reviewer scores and
              author rebuttals for major machine learning venues including ICLR
              and NeurIPS. Coverage outside computer science and AI is limited,
              so it complements rather than replaces cross-disciplinary tools.
            </p>
            <div className={s.cardLinks}>
              <a href="https://openreview.net/" target="_blank" rel="noreferrer">
                openreview.net <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            </div>
          </article>

          <article className={s.card}>
            <div className={s.cardMeta}>
              <span className={s.cardKicker}>Web &amp; PDF annotation</span>
            </div>
            <h3>7. Hypothesis</h3>
            <p>
              Hypothesis lets readers attach public or private group margin
              notes to exact sentences on any web article or PDF. It works on
              any URL across the web, though it does not aggregate DOI-level
              checks, retractions or statistical tests.
            </p>
            <div className={s.cardLinks}>
              <a href="https://web.hypothes.is/" target="_blank" rel="noreferrer">
                web.hypothes.is <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            </div>
          </article>

          <article className={s.card}>
            <div className={s.cardMeta}>
              <span className={s.cardKicker}>Watchdogs &amp; open journals</span>
            </div>
            <h3>8. For Better Science, F1000Research &amp; eLife</h3>
            <p>
              Independent investigative blogs such as For Better Science publish
              long-form reporting on contested biomedical literature. For
              publish-then-review models where named referee reports appear next
              to the article, look at F1000Research and eLife’s reviewed
              preprints.
            </p>
            <div className={s.cardLinks}>
              <a href="/investigations/rechecks">PubBug audit rechecks</a>
            </div>
          </article>
        </div>
      </section>

      <section className={s.section} id="alongside-pubpeer">
        <div className={s.callout}>
          <h2>Using PubBug alongside PubPeer</h2>
          <p>
            Checking a paper does not require choosing one platform. PubPeer
            holds years of community discussions, especially on biomedical
            figures, while PubBug focuses on reproducible calculations, source
            workbooks, calibrated false-positive tests and open machine-readable
            records.
          </p>
          <p>
            In PubBug’s{" "}
            <a href="/studio">Audit Studio</a> and{" "}
            <a href="/cases">case pages</a>, you can test rounding bounds and
            competing explanations first, search PubPeer for prior author
            replies by DOI, and copy a neutral PubPeer-ready note directly from
            the verified calculation.
          </p>
          <div className={s.actionRow}>
            <a className="cta" href="/compare/pubpeer">
              Read the full PubBug vs PubPeer comparison
            </a>
            <a className="run" href="/workbench#PB-003">
              Try a live calculation (PB-003)
            </a>
          </div>
        </div>
      </section>

      <section className={s.section} id="faq">
        <h2>Frequently asked questions</h2>
        <div className={s.faqList}>
          {FAQ_ITEMS.map((item) => (
            <article key={item.question} className={s.faqItem}>
              <h3>{item.question}</h3>
              <p>{item.answer}</p>
            </article>
          ))}
        </div>
      </section>

      <nav className={s.footerLinks} aria-label="Related PubBug pages">
        <a href="/compare/pubpeer">PubBug vs PubPeer</a>
        <a href="/discussions">Paper discussions</a>
        <a href="/extension">Chrome extension</a>
        <a href="/zotero">PubBug for Zotero</a>
        <a href="/screen">Bulk BibTeX &amp; DOI screener</a>
        <a href="/methodology">How checks work</a>
        <a href="/privacy">Posting privacy</a>
        <a href="/moderation">Moderation policy</a>
      </nav>
    </div>
  );
}
