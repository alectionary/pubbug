import { Download } from "lucide-react";
import { JsonLd } from "@/components/JsonLd";
import { getCentralIndexSummary } from "@/lib/central-index";
import { buildGreatAiAuditData } from "@/lib/great-ai-audit";
import type { RecheckDossier } from "@/lib/great-ai-audit-types";
import {
  articleJsonLd,
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
  datasetJsonLd,
} from "@/lib/seo";
import {
  AuditLandscape,
  RecheckLedger,
  VisualProofPanel,
} from "./AuditVisuals";
import { AuditShowcase } from "./AuditShowcase";
import { CopyCommand } from "./CopyCommand";
import { HeroSearch } from "./HeroSearch";
import { ScriptShowcase } from "./ScriptShowcase";
import { SwarmPulse } from "./SwarmPulse";
import styles from "./audit.module.css";

const path = "/great-ai-audit";
const directory = "/investigations/rechecks";
const title = "The Great AI Audit of Science";
const format = (count: number) => count.toLocaleString("en");

function buildPageSeo(data: ReturnType<typeof buildGreatAiAuditData>) {
  const { summary } = data;
  return {
    seoTitle:
      title + " · Search " + format(summary.totalPapers) + " Papers",
    description:
      "Search the Great AI Audit list of " +
      format(summary.totalPapers) +
      " flagged papers across " +
      summary.totalSources +
      " audits by title, author, journal or DOI, plus " +
      summary.recheckedCount +
      " PubBug source-file rechecks and live Swarm status.",
  };
}

function buildPageMetadata() {
  const { seoTitle, description } = buildPageSeo(buildGreatAiAuditData());
  return buildMetadata({
    title: seoTitle,
    description,
    path,
    ogImage: "/api/og/great-ai-audit",
  });
}

export const metadata = buildPageMetadata();

function outcomeToneClass(kind: RecheckDossier["outcomeKind"]): string {
  switch (kind) {
    case "rng":
      return styles.badgeRng ?? "";
    case "mismatch":
      return styles.badgeMismatch ?? "";
    case "both":
      return styles.badgeBoth ?? "";
    case "nuanced":
      return styles.badgeNuanced ?? "";
  }
}

const readingRules = [
  {
    heading: "A listing is a lead",
    body: "Every entry links to a published external report. A flag marks a pattern to check against the source file, never proof of error or intent.",
  },
  {
    heading: "Random draws have legitimate uses",
    body: "Simulations, synthetic benchmarks, plotting noise, and anonymization can all produce seeded sequences or repeated rows. The source file alone cannot show how numbers entered an analysis.",
  },
  {
    heading: "What a PubBug recheck adds",
    body: "Each recheck replays one calculation against the primary workbook or article XML and runs a shifted control. It also names the exact record that could settle open questions.",
  },
  {
    heading: "Corrections live at the journal",
    body: "Check the journal version of record for errata, expressions of concern, or retractions. Authors and readers can post primary files, calculations, or replies on any paper record.",
  },
];

const timelineEvents = [
  {
    date: "Dec 10, 2026",
    title: "Blacklight RNG screen & multi-project wave",
    body: "Blacklight Science published 500 papers whose supplementary tables match standard pseudorandom number generators, alongside large-scale automated screens from Metascience Observatory, Promontory Labs, and Audit Science.",
  },
  {
    date: "Dec 12–14, 2026",
    title: "High-profile author response & manual remeasurement",
    body: "After Blacklight and Metascience Observatory flagged a May 2026 Nature protein-cage study co-authored by David Baker, the lab publicly responded, released 67 remeasured micrographs, and started an internal review of prior papers.",
    href: "/paper/10.1038/s41586-026-10464-0#external-reports",
    linkLabel: "Inspect 10.1038/s41586-026-10464-0 dossier",
  },
  {
    date: "Dec 21–31, 2026",
    title: "Press debate & repository outages clarified",
    body: "STAT News highlighted how unverified flags were fueling broad skepticism. Harvard Dataverse went offline Dec 22 for winter-break security precautions (returning read-only Dec 31) and Springer Nature reported a Dec 24 cyber incident; archive checks did not substantiate claims of mass record deletion.",
  },
  {
    date: "Dec 28, 2026 – Jan 1, 2027",
    title: "NIH referral stakes & verified source-file triage",
    body: "NIH Director Jay Bhattacharya pointed to an avalanche of data-integrity leads for ORI referral, raising the stakes of separating raw flags from reproducible math. PubBug expanded its open-script ledger to 300 cases and launched its blind cross-model Swarm.",
    href: "/swarm",
    linkLabel: "View live Swarm queue",
  },
];

const audienceGuides = [
  {
    role: "If your paper is listed",
    title: "Inspect the source link & post a primary-file reply",
    body: "Search your DOI or name above to see which external project listed the paper and what exact column, table, or panel it pointed to. Open the paper dossier to attach raw exports, analysis scripts, or journal correction notices.",
    href: "#audit-query",
    cta: "Look up a paper or author",
  },
  {
    role: "Pre-check a draft privately",
    title: "Screen manuscripts & workbooks in your browser",
    body: "Run deterministic table, p-value, percentage, and RNG workbook checks locally before submission or during a lab self-audit. Files stay on your machine with zero upload to PubBug and zero write path into the public ledger.",
    href: "/author-review",
    cta: "Open browser-local manuscript check",
    secondaryHref: "/tools/source-data-checker",
    secondaryCta: "Check a workbook locally",
  },
  {
    role: "Editors, reviewers & journalists",
    title: "Separate automated leads from verified math",
    body: "Before quoting totals or opening an inquiry, check whether a paper has multi-source overlap, a reproducible PubBug source-file check, or a logged correction on our outcomes page — and account for open-data journal bias.",
    href: "/outcomes",
    cta: "See corrections & replies",
    secondaryHref: "/cases",
    secondaryCta: "Browse 300 open-script cases",
  },
];

function formatFunnelPct(count: number, total: number): string {
  const pct = (count / Math.max(1, total)) * 100;
  if (pct >= 10 || pct === 0) return Math.round(pct) + "%";
  return pct.toFixed(1) + "%";
}

export default function GreatAiAudit() {
  const data = buildGreatAiAuditData();
  const { description } = buildPageSeo(data);
  const indexSummary = getCentralIndexSummary();
  const { summary, ledger, funnel, topics, sources, journals, years, overlaps, rechecks } = data;
  const featured = rechecks.filter((item) => item.featured);
  const version = process.env.PUBBUG_SHA || "dev";
  const topJournal = journals.top[0];

  const headlineRealityCards = [
    {
      claim: "Headlines equate 17,546 flags with proven errors",
      record:
        "Every entry in this index is an external lead, not a journal verdict. Formal retractions and corrections remain a small fraction of total flags, and rechecks range from exact RNG reproductions to copied rows that leave a plotted median unchanged.",
      href: "#three-outcomes",
      linkLabel: "Compare three recheck outcomes",
    },
    {
      claim: "Open-access journals appear most often in viral lists",
      record:
        (topJournal
          ? topJournal.name +
            " alone accounts for " +
            format(topJournal.papers) +
            " listings (" +
            topJournal.sharePct.toFixed(1) +
            "%), and the top 10 journals make up " +
            journals.topTenSharePct.toFixed(1) +
            "% of the index. "
          : "") +
        "Automated tools scan journals that require downloadable XML and figure spreadsheets; paywalled papers without public workbooks are rarely screened.",
      href: "#audit-landscape",
      linkLabel: "Inspect the journal breakdown",
    },
    {
      claim: "Repository outages sparked record-deletion rumors",
      record:
        "Harvard Dataverse went offline Dec 22 for winter-break cybersecurity hardening and returned read-only Dec 31; Springer Nature reported a Dec 24 cyber incident. External archive checks did not substantiate claims of mass record scrubbing.",
      href: "#for-authors",
      linkLabel: "How to verify a paper's status",
    },
    {
      claim: "Scripts flag thousands faster than humans can verify",
      record:
        "That verification bottleneck is why automated dumps overwhelm editors and authors. PubBug pairs " +
        format(summary.recheckedCount) +
        " direct source-file rechecks and " +
        format(ledger.totalCases) +
        " open-script ledger cases with a blind cross-model Swarm triaging the " +
        format(indexSummary.totals.unrecheckedMultiSourcePapers) +
        " un-rechecked multi-source leads.",
      href: "/swarm",
      linkLabel: "Explore the Swarm Backbone",
    },
  ];

  const auditorCards = [
    {
      title: "Batch-check up to 1,000 DOIs",
      body: "Send a batch of DOIs, PMIDs, or PMCIDs and pass excludeSource to skip papers your own scanner already flagged.",
      command:
        'curl -sX POST https://pubbug.org/api/v1/index/lookup -H "content-type: application/json" -d \'{"identifiers":["10.1038/s41467-024-55782-x"],"excludeSource":"Audit Science"}\'',
    },
    {
      title: "Pull un-rechecked consensus leads",
      body:
        "Stream " +
        format(indexSummary.totals.unrecheckedMultiSourcePapers) +
        " un-rechecked multi-source leads ordered by auditor overlap before reading secondary summaries.",
      command:
        "curl -s 'https://pubbug.org/api/v1/index/queue?minSources=2&format=ndjson'",
    },
    {
      title: "Connect over MCP or CLI",
      body: "Point an agent at https://pubbug.org/api/mcp for search_audit_index and audit_index_lookup, or query locally from the CLI.",
      command:
        'node bin/pubbug.mjs index lookup 10.1038/s41467-024-55782-x --exclude-source "Audit Science"',
    },
    {
      title: "Validate & benchmark your own audit feed",
      body:
        "Dry-run a pubbug.audit-feed.v1 link feed against all " +
        format(indexSummary.totals.papers) +
        " indexed papers to measure novelty and source overlap.",
      command:
        'curl -sX POST https://pubbug.org/api/v1/index/validate-feed -H "content-type: application/json" --data-binary @audit-feed.json',
    },
  ];

  const funnelSteps = [
    {
      label: "Combined audit cohort",
      count: funnel.papers,
      pctLabel: "100%",
      barPct: 100,
      note: "Already-flagged papers grouped by DOI across Blacklight, Metascience Observatory, and synthetic-data reports.",
    },
    {
      label: "Open article XML retrieved",
      count: funnel.xml,
      pctLabel: formatFunnelPct(funnel.xml, funnel.papers),
      barPct: Math.round((funnel.xml / Math.max(1, funnel.papers)) * 100),
      note: format(funnel.pairs) + " printed count and percentage pairs screened for whole-number denominators.",
    },
    {
      label: "Eligible Excel workbooks screened",
      count: funnel.tested,
      pctLabel: formatFunnelPct(funnel.tested, funnel.papers),
      barPct: Math.round((funnel.tested / Math.max(1, funnel.papers)) * 100),
      note: "Up to six workbooks and 20 sheets per paper tested against seven starter NumPy seeds.",
    },
    {
      label: "Matched ≥12 consecutive RNG cells",
      count: funnel.matched,
      pctLabel: formatFunnelPct(funnel.matched, funnel.papers),
      barPct: Math.max(2, Math.round((funnel.matched / Math.max(1, funnel.papers)) * 100)),
      note:
        format(funnel.verifiedSecondReader) +
        " of " +
        format(funnel.matched) +
        " held on a second spreadsheet reader; " +
        format(funnel.extendedBeyond12) +
        " continued past 12 cells; shifting by one draw left " +
        format(funnel.shiftedMatches) +
        " matches.",
    },
  ];

  return (
    <div className={styles.page}>
      <JsonLd
        data={[
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Investigations", path: "/investigations" },
            { name: title, path },
          ]),
          collectionListJsonLd({
            name: title,
            description,
            path,
            totalItems: summary.totalPapers,
            items: featured.map((item) => ({
              name: item.title,
              path: item.paperUrl.replace(/#.*$/, ""),
            })),
          }),
          articleJsonLd({
            headline: title,
            description,
            path,
            imageUrl: "/api/og/great-ai-audit",
            datePublished: summary.asOf,
            dateModified: summary.briefUpdated,
            section: "Investigations",
          }),
          datasetJsonLd({
            name: "The Great AI Audit Flagged Papers Index",
            alternateName: [
              "Great AI Audit",
              "Great AI Audit List",
              "The Great AI Audit of Science",
            ],
            description,
            path,
            dateModified: summary.asOf,
            distributions: [
              {
                contentUrl: "/report-index",
                encodingFormat: "application/gzip",
              },
              {
                contentUrl: "/api/v1/index",
                encodingFormat: "application/json",
              },
            ],
          }),
        ]}
      />

      <header className={styles.hero}>
        <div className={styles.eyebrow}>
          <a href="/investigations">Investigations</a>
          <span className={styles.eyebrowDate}>
            Index snapshot {summary.asOf} · Brief updated {summary.briefUpdated}
          </span>
        </div>

        <div className={styles.heroGrid}>
          <div className={styles.heroIntro}>
            <h1 className={styles.heroTitle}>{title}</h1>
            <p className={styles.heroLead}>
              Since December 2026, {summary.totalSources} independent projects
              used AI tools and statistical screens to flag{" "}
              {format(summary.totalPapers)} published papers — sparking media
              debate, author remeasurements, and NIH scrutiny. PubBug links
              those reports by DOI and verifies the original spreadsheets,
              tables, and formulas.
            </p>
            <p className={styles.heroScope}>
              A listing is a lead, never a verdict. Counts reflect open-data
              scan visibility rather than field-wide error rates; only linked
              PubBug rechecks and open-script cases are verified against primary
              files.
            </p>
          </div>

          <div className={styles.heroStage}>
            <AuditShowcase />
          </div>

          <div className={styles.heroSearchArea}>
            <HeroSearch
              totalPapers={summary.totalPapers}
              totalSources={summary.totalSources}
              recheckedCount={summary.recheckedCount}
              multiSourceCount={summary.multiSourceCount}
              version={version}
            />
          </div>
        </div>

        <div className={styles.metricsStrip} aria-label="Audit overview numbers">
          <a
            className={`${styles.metricCard} ${styles.metricCardPrimary}`}
            href={directory}
          >
            <strong className={styles.metricValuePrimary}>
              {format(summary.totalPapers)}
            </strong>
            <span className={styles.metricLabel}>
              Flagged papers indexed across {summary.totalSources} sources
            </span>
            <span className={styles.metricSub}>
              {format(summary.totalLinks)} linked reports
            </span>
          </a>
          <a className={styles.metricCard} href={directory + "?multiple=1"}>
            <strong className={styles.metricValue}>
              {format(summary.multiSourceCount)}
            </strong>
            <span className={styles.metricLabel}>
              Flagged by two or more independent audits
            </span>
            <span className={styles.metricSub}>
              {format(summary.fourSourceCount)} papers in all four major scans
            </span>
          </a>
          <a className={styles.metricCard} href="#recheck-ledger">
            <strong className={styles.metricValue}>
              {format(summary.recheckedCount)}
            </strong>
            <span className={styles.metricLabel}>
              Independent PubBug source-file rechecks
            </span>
            <span className={styles.metricSub}>
              Reproducible Python scripts and hashes
            </span>
          </a>
          <a className={styles.metricCard} href="#screening-funnel">
            <strong className={styles.metricValue}>
              {format(funnel.matched)} / {format(funnel.tested)}
            </strong>
            <span className={styles.metricLabel}>
              Screened workbooks matching 7 starter RNG seeds
            </span>
            <span className={styles.metricSub}>
              {format(funnel.shiftedMatches)} matches after a 1-draw shift
            </span>
          </a>
        </div>

        <nav className={styles.jumpNav} aria-label="On this page">
          <a href="#what-is-happening">Where it stands</a>
          <a href="#three-outcomes">Three outcomes</a>
          <a href="#visual-proof">Visual proof</a>
          <a href="#recheck-ledger">All {summary.recheckedCount} rechecks</a>
          <a href="#screening-funnel">Screening funnel</a>
          <a href="#audit-landscape">
            Explore {format(summary.totalPapers)} papers
          </a>
          <a href="#for-authors">Authors &amp; press</a>
          <a href="#for-auditors">For AI auditors</a>
          <a href="#reproduce">Scripts and tools</a>
        </nav>
      </header>

      <section id="what-is-happening" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>Where the audit stands: headlines vs. primary record</h2>
          <p className={styles.sectionLead}>
            Coverage in STAT, BMJ, The Scientist, and social media has moved
            fast since December 10, 2026. Here is the dated timeline alongside
            what the underlying files and institutional statements actually
            show as of {summary.briefUpdated}.
          </p>
        </div>

        <div className={styles.briefGrid}>
          <div className={styles.timelineCard}>
            <h3 className={styles.subHeading}>Key milestones</h3>
            <ol className={styles.timelineList}>
              {timelineEvents.map((event) => (
                <li key={event.date} className={styles.timelineItem}>
                  <span className={styles.timelineDate}>{event.date}</span>
                  <div className={styles.timelineBody}>
                    <strong>{event.title}</strong>
                    <p>{event.body}</p>
                    {event.href && event.linkLabel && (
                      <a className={styles.cardLink} href={event.href}>
                        {event.linkLabel}
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className={styles.claimsGrid}>
            {headlineRealityCards.map((item) => (
              <article key={item.claim} className={styles.claimCard}>
                <span className={styles.claimKicker}>What the record shows</span>
                <h3 className={styles.claimTitle}>{item.claim}</h3>
                <p className={styles.claimText}>{item.record}</p>
                <a className={styles.cardLink} href={item.href}>
                  {item.linkLabel}
                </a>
              </article>
            ))}
          </div>
        </div>

        <SwarmPulse
          unrecheckedConsensus={indexSummary.totals.unrecheckedMultiSourcePapers}
          ledgerCases={ledger.totalCases}
          correctedCases={ledger.correctedCases}
          retractedCases={ledger.retractedCases}
        />
      </section>

      <section id="three-outcomes" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>Three recheck outcomes</h2>
        </div>

        <div className={styles.featuredGrid}>
          {featured.map((item) => {
            const badgeClasses = [
              styles.badge,
              outcomeToneClass(item.outcomeKind),
            ]
              .filter(Boolean)
              .join(" ");
            return (
              <article
                key={item.id}
                id={item.anchorId ?? item.id}
                className={styles.featuredCard}
              >
                <div className={styles.featuredTop}>
                  <span className={styles.ledgerDomain}>{item.domain}</span>
                  <span className={badgeClasses}>{item.outcomeLabel}</span>
                </div>
                <div className={styles.ledgerJournal}>
                  {item.journal} · {item.year}
                </div>
                <h3 className={styles.featuredTitle}>
                  <a href={item.recheckUrl}>{item.title}</a>
                </h3>

                <div className={styles.compareBox}>
                  <div className={styles.compareCol}>
                    <span className={styles.compareLabel}>
                      {item.reportedLabel}
                    </span>
                    <strong className={styles.compareValue}>
                      {item.reportedValue}
                    </strong>
                  </div>
                  <div className={styles.compareCol}>
                    <span className={styles.compareLabel}>
                      {item.calculatedLabel}
                    </span>
                    <strong className={styles.compareValueCalc}>
                      {item.calculatedValue}
                    </strong>
                  </div>
                </div>

                <p className={styles.featuredText}>{item.summary}</p>
                <p className={styles.ledgerOpenQuestion}>
                  <strong>What could settle it:</strong> {item.openQuestion}
                </p>

                <div className={styles.cardLinks}>
                  <a className={styles.cardLink} href={item.recheckUrl}>
                    See the calculation and files
                  </a>
                  <a className={styles.cardLink} href={item.paperUrl}>
                    Reports and discussion
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section id="visual-proof" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>Correlations and seed controls</h2>
        </div>

        <VisualProofPanel
          correlations={data.shoulderCorrelations}
          seedControls={data.seedControls}
        />
      </section>

      <section id="recheck-ledger" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>All {summary.recheckedCount} PubBug rechecks</h2>
          <p className={styles.sectionLead}>
            14 detailed rechecks, 3 pre-registered Blacklight replays, and 8
            source-workbook observations.
          </p>
        </div>

        <RecheckLedger rechecks={rechecks} />

        <div className={styles.sectionFootLink}>
          <a href={directory + "#rechecks"}>
            Read the full technical walkthroughs on the rechecks page
          </a>
          <a href="/investigations/blacklight">
            Read the three pre-registered Blacklight replays
          </a>
        </div>
      </section>

      <section id="screening-funnel" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>Seven-seed workbook screen</h2>
        </div>

        <div className={styles.funnelCard}>
          <ol className={styles.funnelList}>
            {funnelSteps.map((step, index) => (
              <li key={step.label} className={styles.funnelStep}>
                <div className={styles.funnelStepHead}>
                  <span className={styles.funnelIndex}>{index + 1}</span>
                  <div className={styles.funnelStepTitleWrap}>
                    <strong className={styles.funnelStepTitle}>
                      {step.label}
                    </strong>
                    <p className={styles.funnelStepNote}>{step.note}</p>
                  </div>
                  <div className={styles.funnelStepCount}>
                    <strong>{format(step.count)}</strong>
                    <span>{step.pctLabel}</span>
                  </div>
                </div>
                <div className={styles.funnelBarTrack} aria-hidden="true">
                  <div
                    className={styles.funnelBarFill}
                    style={{ width: step.barPct + "%" }}
                  />
                </div>
              </li>
            ))}
          </ol>

          <div className={styles.funnelCaveats}>
            <p>
              <strong>Why this cannot estimate error rates across science:</strong>{" "}
              Every paper in the {format(funnel.papers)}-paper cohort was
              already flagged by external auditors, and our narrow seven-seed
              check skips large files, rounded sequences, and image checks.
            </p>
            <p>
              <strong>Simulations and exceptions:</strong> Researchers also use
              random numbers for legitimate simulations. In{" "}
              <a href="/investigations/blacklight">
                three pre-registered Blacklight replays
              </a>
              , two matched every value we checked and the third missed 11 of
              59,744 offsets. Original instrument logs and analysis code remain
              necessary to tell simulations apart from experimental readouts.
            </p>
          </div>
        </div>
      </section>

      <section id="audit-landscape" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>The {format(summary.totalPapers)}-paper directory</h2>
          <p className={styles.sectionLead}>
            &quot;Great AI Audit&quot; is a{" "}
            <a href="https://www.statnews.com/2026/12/21/great-ai-audit-science-skeptics-exploit-findings-fuel-skepticism/">
              press name
            </a>{" "}
            for several independent projects. This directory combines{" "}
            <a href={summary.snapshotUrl}>
              Evidence Guide&apos;s December 25, 2026 snapshot
            </a>{" "}
            with{" "}
            <a href={directory + "#directory"}>additional published reports</a>.
          </p>
        </div>

        <AuditLandscape
          topics={topics}
          sources={sources}
          journals={journals}
          years={years}
          overlaps={overlaps}
          totalPapers={summary.totalPapers}
          singleSourceCount={summary.singleSourceCount}
          twoSourceCount={summary.twoSourceCount}
          threeSourceCount={summary.threeSourceCount}
          fourSourceCount={summary.fourSourceCount}
          multiSourceCount={summary.multiSourceCount}
          sourceComplementarity={indexSummary.sources}
          pairwiseOverlaps={indexSummary.pairwiseOverlaps.slice(0, 8)}
        />
      </section>

      <section id="for-authors" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>For authors, editors, and journalists</h2>
          <p className={styles.sectionLead}>
            Whether you are checking your own paper, pre-screening a draft
            before submission, or reporting on the audit, start from the
            primary file and keep private drafts local.
          </p>
        </div>

        <div className={styles.audienceGrid}>
          {audienceGuides.map((guide) => (
            <article key={guide.role} className={styles.audienceCard}>
              <span className={styles.ledgerDomain}>{guide.role}</span>
              <h3 className={styles.audienceTitle}>{guide.title}</h3>
              <p className={styles.audienceBody}>{guide.body}</p>
              <div className={styles.cardLinks}>
                <a className={styles.cardLink} href={guide.href}>
                  {guide.cta}
                </a>
                {guide.secondaryHref && guide.secondaryCta && (
                  <a className={styles.cardLink} href={guide.secondaryHref}>
                    {guide.secondaryCta}
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>

        <div id="how-to-read" className={styles.rulesGrid}>
          {readingRules.map((rule) => (
            <div key={rule.heading} className={styles.ruleCard}>
              <h3>{rule.heading}</h3>
              <p>{rule.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="for-auditors" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>Use this index in your AI auditor</h2>
          <p className={styles.sectionLead}>
            Deduplicate papers across {indexSummary.totals.sources} external
            projects, pull un-rechecked consensus leads, or measure how much of
            your feed is new. Every external listing is a lead to inspect
            against primary files, not a verdict.
          </p>
        </div>

        <div className={styles.auditorGrid}>
          {auditorCards.map((card) => (
            <div key={card.title} className={styles.auditorCard}>
              <h3>{card.title}</h3>
              <p>{card.body}</p>
              <div className={styles.auditorCmd}>
                <code>{card.command}</code>
                <CopyCommand command={card.command} />
              </div>
            </div>
          ))}
        </div>

        <div className={styles.auditorActions}>
          <a className={styles.primaryCta} href="/swarm">
            Open the Great AI Audit Swarm Backbone
          </a>
          <a className={styles.secondaryCta} href="/investigations/auditors">
            AI Auditor Workbench &amp; API guide
          </a>
          <a
            className={styles.secondaryCta}
            href="/report-index"
            download="pubbug-central-index.json.gz"
          >
            <Download size={15} aria-hidden="true" /> Download gzipped full
            snapshot
          </a>
        </div>
      </section>

      <section id="reproduce" className={styles.section}>
        <div className={styles.reproduceSplit}>
          <div className={styles.reproduceIntro}>
            <h2>Scripts and tools</h2>
            <p className={styles.sectionLead}>
              Each Python script fetches the publisher&apos;s file, checks its
              SHA-256 hash, and prints both the match and shifted control. The
              browser tools below run locally without uploading your files.
            </p>
            <div className={styles.reproduceCmd}>
              <code>python3 recheck-reports.py</code>
              <div className={styles.reproduceCmdActions}>
                <CopyCommand command="python3 recheck-reports.py" />
                <a href="/recheck-reports.py" download>
                  <Download size={14} aria-hidden="true" /> Download script
                </a>
              </div>
            </div>
          </div>
          <ScriptShowcase />
        </div>

        <div className={styles.artifactGrid}>
          {data.artifacts.map((artifact) => (
            <a
              key={artifact.href}
              href={artifact.href}
              download={artifact.download ? true : undefined}
              className={styles.artifactCard}
            >
              <div className={styles.artifactHead}>
                <strong>{artifact.title}</strong>
                {artifact.download && (
                  <Download
                    size={15}
                    aria-hidden="true"
                    className={styles.artifactAction}
                  />
                )}
              </div>
              <p>{artifact.detail}</p>
            </a>
          ))}
        </div>
      </section>

      <section
        className={styles.closing}
        aria-labelledby="closing-heading"
      >
        <div>
          <h2 id="closing-heading">Did the paper change?</h2>
          <p>
            Check the journal&apos;s version of record for errata or retraction
            notices. PubBug tracks{" "}
            <a href="/outcomes">corrections, retractions, and author replies</a>{" "}
            across its own cases, and {format(summary.ledgerOverlapCount)}{" "}
            papers in this directory also appear in PubBug&apos;s{" "}
            <a href="/cases">verification ledger</a>. To share an explanation,
            raw export, or newer file, open any paper record and join its
            discussion.
          </p>
        </div>
        <div className={styles.closingActions}>
          <a className={styles.primaryCta} href={directory}>
            Search all {format(summary.totalPapers)} papers
          </a>
          <a className={styles.secondaryCta} href="/tools/source-data-checker">
            Check a workbook locally
          </a>
          <a className={styles.secondaryCta} href="/outcomes">
            Corrections and replies
          </a>
        </div>
      </section>
    </div>
  );
}
