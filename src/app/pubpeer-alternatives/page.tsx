import { JsonLd } from "@/components/JsonLd";
import { QuickPaperLookup } from "@/components/QuickPaperLookup";
import {
  PubPeerAlternativesTable,
  type AlternativePlatform,
} from "@/components/PubPeerAlternativesTable";
import { getCentralIndexSummary } from "@/lib/central-index";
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
  "Compare PubBug, PubPeer, Retraction Watch, scite, PREreview, Peer Community In, OpenReview and Hypothesis. Free MIT open-source paper checks, Zotero and API.";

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

const FAQ_ITEMS = [
  {
    question: "What is the closest open-source alternative to PubPeer?",
    answer:
      "PubBug (pubbug.org) is an MIT-licensed, open-source paper verification ledger and post-publication discussion platform. It pairs reader threads with deterministic math, Excel workbook, image and code checks, local-matching Chrome and Zotero 11 plugins, private pre-submission review, and unauthenticated JSON and MCP APIs.",
  },
  {
    question: "Can I post anonymously on PubBug like on PubPeer?",
    answer:
      "Yes. Pseudonymous PubBug accounts need no email address, and Publish anonymously displays Anonymous publicly while keeping an account link for moderation. Author replies are self-declared and public, and every finding has a private inbox for editor-only evidence.",
  },
  {
    question: "Does PubBug have a Chrome extension and Zotero plugin?",
    answer:
      `Yes. PubBug for Chrome (v${extensionManifest.version}) shows findings inline on Google Scholar, PubMed, PMC, Europe PMC, Semantic Scholar, arXiv, bioRxiv, medRxiv and 35+ publisher sites, matching DOIs locally in Chrome storage with zero browsing history upload. PubBug for Zotero 11 (v${zoteroManifest.version}) matches selected references locally inside Zotero.`,
  },
  {
    question: "Should I use PubBug instead of PubPeer, or both?",
    answer:
      "Use both when checking older papers. PubPeer holds over a decade of crowdsourced comments, especially on biomedical figures. PubBug adds replayable calculation proofs, source-data workbook forensics, calibrated false-positive tests, private draft checks, and open machine-readable APIs, and exports neutral PubPeer drafts.",
  },
  {
    question: "How is PubBug moderation different from PubPeer?",
    answer:
      "New PubBug posts publish immediately as Open · Unverified rather than waiting in a closed queue. Human-reviewed standing requires +2 net votes from reviewers voting blind to prior votes and AI notes, and any post hides at +2 net objections. Every label applies to one checked result, never the whole paper.",
  },
  {
    question: "Can I check an unpublished manuscript without posting publicly?",
    answer:
      "Yes. PubBug’s manuscript review, private notebook, submission preflight and source-data checker run locally in your browser. Drafts are never published unless you deliberately submit a preprint or public comment.",
  },
] as const;

export default function PubPeerAlternativesPage() {
  const scanStats = getScanIndexStats();
  const centralStats = getCentralIndexSummary();
  const caseCount = STATIC_CASES.length;
  const calibratedCount = DETECTOR_CALIBRATIONS.length;
  const localToolCount = calculators.length + researchTools.length;

  const platforms: AlternativePlatform[] = [
    {
      id: "pubbug",
      name: "PubBug",
      domain: "pubbug.org",
      href: "/compare/pubpeer",
      external: false,
      featured: true,
      workflows: ["math", "browser", "drafts", "preprints", "api"],
      checks:
        "Replayable math proofs (GRIM, p-values, 2×2 tables), Excel workbooks, images, ML code, paper discussions and versioned preprints.",
      privacy:
        "Pseudonymous or anonymous posting (no email). Browser-local draft checks never leave your device.",
      integrations: `Chrome v${extensionManifest.version} and Zotero 11 v${zoteroManifest.version} (local index matching); open JSON, OpenAPI 3.1, CLI and MCP.`,
      cost: "Free (MIT open source)",
      bestWhen:
        "Best when you want verifiable calculations, local Zotero/Chrome privacy, private draft screening, or open API/MCP access.",
    },
    {
      id: "pubpeer",
      name: "PubPeer",
      domain: "pubpeer.com",
      href: "https://pubpeer.com/",
      external: true,
      workflows: ["browser"],
      checks:
        "Crowdsourced post-publication comment threads and user-uploaded figure comparisons across published papers.",
      privacy: "Anonymous or named accounts with moderated publication and author email alerts.",
      integrations: "Chrome, Firefox and Edge extensions; Zotero plugin; no public bulk comment dump or MCP server.",
      cost: "Free (nonprofit)",
      bestWhen:
        "Best for checking whether an older published paper already has community comments or image threads.",
    },
    {
      id: "retraction-watch",
      name: "Retraction Watch",
      domain: "retractionwatch.com",
      href: "https://retractionwatch.com/",
      external: true,
      workflows: ["browser", "api"],
      checks: "Formal retractions, expressions of concern, and editorial reason codes worldwide.",
      privacy: "Editorial database; tips accepted privately, not an open comment forum.",
      integrations: "Open database via Crossref; integrated into Zotero and PubBug paper records.",
      cost: "Free (nonprofit)",
      bestWhen: "Best for authoritative formal retraction status and publisher notices.",
    },
    {
      id: "scite",
      name: "scite",
      domain: "scite.ai",
      href: "https://scite.ai/",
      external: true,
      workflows: ["browser"],
      checks: "Smart citation context classifying citing passages as supporting, contrasting or mentioning.",
      privacy: "Automated citation index rather than a user discussion board.",
      integrations: "Browser extension, Zotero plugin and commercial API.",
      cost: "Freemium / paid plans",
      bestWhen: "Best for spotting later papers that contrasted or failed to replicate a study.",
    },
    {
      id: "prereview",
      name: "PREreview",
      domain: "prereview.org",
      href: "https://prereview.org/",
      external: true,
      workflows: ["preprints"],
      checks: "Structured, DOI-assigned open peer reviews and live review clubs for preprints.",
      privacy: "ORCID-linked public or pseudonymous personas.",
      integrations: "Links reviews to bioRxiv, medRxiv and arXiv; CC-BY open reviews.",
      cost: "Free (nonprofit)",
      bestWhen: "Best for constructive qualitative peer review of preprints.",
    },
    {
      id: "pci",
      name: "Peer Community In",
      domain: "peercommunityin.org",
      href: "https://peercommunityin.org/",
      external: true,
      workflows: ["preprints"],
      checks: "Volunteer editorial peer review and signed recommendations of public preprints.",
      privacy: "Open review reports and decision letters; referees may stay anonymous.",
      integrations: "Works over open preprint servers and institutional repositories.",
      cost: "Free (nonprofit)",
      bestWhen: "Best for formal community endorsement of preprints in ecology, biology and related fields.",
    },
    {
      id: "openreview",
      name: "OpenReview",
      domain: "openreview.net",
      href: "https://openreview.net/",
      external: true,
      workflows: ["preprints", "api"],
      checks: "Public peer reviews, scores, author rebuttals and discussion for ML/CS conferences.",
      privacy: "Venue-controlled double-blind review or signed public comments.",
      integrations: "Public REST and Python API (ICLR, NeurIPS, TMLR).",
      cost: "Free for readers",
      bestWhen: "Best for machine learning and computer science conference review history.",
    },
    {
      id: "hypothesis",
      name: "Hypothesis",
      domain: "web.hypothes.is",
      href: "https://web.hypothes.is/",
      external: true,
      workflows: ["api"],
      checks: "Sentence-level margin annotations layered on top of any web article or PDF.",
      privacy: "Named or pseudonymous public and private group notes.",
      integrations: "Chrome extension, bookmarklet and open-source annotation API.",
      cost: "Free for individuals",
      bestWhen: "Best for inline sentence annotations on arbitrary URLs outside DOI indexes.",
    },
  ];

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
                name: "PubBug vs PubPeer comparison",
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
        <h1>PubPeer alternatives for post-publication peer review</h1>
        <p className={s.lead}>
          PubPeer holds the largest archive of crowdsourced paper comments.
          Researchers look for an alternative when they need replayable math and
          workbook checks, local-only Zotero and Chrome privacy, private
          pre-submission screening, or an open API and MCP server.
        </p>

        <QuickPaperLookup idPrefix="alt" />

        <div className={s.ledgerStrip} aria-label="PubBug verification coverage">
          <div className={s.ledgerPrimary}>
            <strong>{centralStats.totals.papers.toLocaleString()}</strong>
            <span>papers across {centralStats.totals.sources} external AI audits</span>
          </div>
          <div className={s.ledgerMeta}>
            <span>{caseCount.toLocaleString()} replayable cases</span>
            <span>{scanStats.totalPapers.toLocaleString()} scanned papers</span>
            <span>{calibratedCount} calibrated detectors</span>
            <span>{localToolCount} local tools</span>
          </div>
        </div>
      </header>

      <section className={s.section} id="comparison-table">
        <h2>Compare 8 post-publication review tools</h2>
        <PubPeerAlternativesTable platforms={platforms} />
      </section>

      <section className={s.section} id="alongside-pubpeer">
        <div className={s.callout}>
          <h2>Using PubBug alongside PubPeer</h2>
          <p>
            Checking a paper does not require choosing one site. PubPeer holds
            over a decade of community discussions, while PubBug verifies
            reported numbers, Excel workbooks, figures and code with measured
            false-positive rates and open machine-readable records.
          </p>
          <p>
            In <a href="/studio">Audit Studio</a> and{" "}
            <a href="/cases">case pages</a>, you can check rounding bounds and
            competing explanations first, search PubPeer by DOI for prior author
            replies, and copy a neutral PubPeer draft from the verified calculation.
            Independent watchdogs such as{" "}
            <a href="https://forbetterscience.com/" target="_blank" rel="noreferrer">
              For Better Science
            </a>{" "}
            and open-review journals like{" "}
            <a href="https://f1000research.com/" target="_blank" rel="noreferrer">
              F1000Research
            </a>{" "}
            and{" "}
            <a href="https://elifesciences.org/" target="_blank" rel="noreferrer">
              eLife
            </a>{" "}
            cover long-form reporting and publish-then-review journals.
          </p>
          <div className={s.actionRow}>
            <a className="cta" href="/compare/pubpeer">
              Compare PubBug vs PubPeer
            </a>
            <a className="run" href="/zotero">
              Get PubBug for Zotero 11
            </a>
            <a className="run" href="/extension">
              Chrome extension
            </a>
            <a className={s.subtleLink} href="/screen">
              Screen up to 100 DOIs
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
        <a href="/author-review">Private manuscript check</a>
        <a href="/methodology">How checks work</a>
        <a href="/privacy">Posting privacy</a>
        <a href="/agents">Open API &amp; MCP</a>
      </nav>
    </div>
  );
}
