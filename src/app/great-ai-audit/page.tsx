import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Download,
  FileCode2,
  FileSpreadsheet,
  FlaskConical,
  Scale,
} from "lucide-react";
import { JsonLd } from "@/components/JsonLd";
import { buildGreatAiAuditData } from "@/lib/great-ai-audit";
import type { AuditArtifact, RecheckDossier } from "@/lib/great-ai-audit-types";
import {
  articleJsonLd,
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";
import {
  AuditLandscape,
  RecheckLedger,
  VisualProofPanel,
} from "./AuditVisuals";
import { AuditShowcase } from "./AuditShowcase";
import { HeroSearch } from "./HeroSearch";
import { ScriptShowcase } from "./ScriptShowcase";
import styles from "./audit.module.css";

const path = "/great-ai-audit";
const directory = "/investigations/rechecks";
const title = "The Great AI Audit of Science";
const description =
  "Search 17,546 flagged papers across 11 audits by title, author or DOI, and inspect 25 independent PubBug checks of spreadsheets, tables and math.";

export const metadata = buildMetadata({
  title: title + " · Findings by paper",
  description,
  path,
  ogImage: "/api/og/great-ai-audit",
});

const format = (count: number) => count.toLocaleString("en");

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

function artifactIcon(kind: AuditArtifact["kind"]) {
  switch (kind) {
    case "script":
      return <FileCode2 size={17} aria-hidden="true" />;
    case "data":
      return <FileSpreadsheet size={17} aria-hidden="true" />;
    case "protocol":
      return <BookOpen size={17} aria-hidden="true" />;
    case "tool":
      return <FlaskConical size={17} aria-hidden="true" />;
  }
}

const readingRules = [
  {
    heading: "A listing is a lead, not a verdict",
    body: "Every entry links to a published external report. A flag means someone noted a pattern or discrepancy worth checking; it does not establish an error or misconduct.",
  },
  {
    heading: "Random draws have legitimate uses",
    body: "Simulations, synthetic benchmarks, plotting noise, and anonymization can all produce seeded random sequences or repeated rows. The source file alone cannot show how numbers entered an analysis.",
  },
  {
    heading: "What a PubBug recheck adds",
    body: "Each PubBug recheck replays one specific calculation against the primary workbook or article XML, runs a shifted or alternative control, and names the exact record that could settle what remains open.",
  },
  {
    heading: "Corrections live at the journal",
    body: "Check the journal version of record for errata, expressions of concern, or retractions. Authors and readers can post primary files, calculations, or responses directly on any paper record.",
  },
];

export default function GreatAiAudit() {
  const data = buildGreatAiAuditData();
  const { summary, funnel, topics, sources, years, overlaps, rechecks } = data;
  const featured = rechecks.filter((item) => item.featured);
  const version = process.env.PUBBUG_SHA || "dev";

  const funnelSteps = [
    {
      label: "Combined audit cohort",
      count: funnel.papers,
      pct: 100,
      note: "Papers grouped by DOI across Blacklight, Metascience Observatory, and synthetic-data reports.",
    },
    {
      label: "Open article XML retrieved",
      count: funnel.xml,
      pct: Math.round((funnel.xml / Math.max(1, funnel.papers)) * 100),
      note: format(funnel.pairs) + " printed count and percentage pairs screened for whole-number denominators.",
    },
    {
      label: "Eligible Excel workbooks screened",
      count: funnel.tested,
      pct: Math.round((funnel.tested / Math.max(1, funnel.papers)) * 100),
      note: "Up to six workbooks and 20 sheets per paper tested against seven starter NumPy seeds.",
    },
    {
      label: "Matched ≥12 consecutive RNG cells",
      count: funnel.matched,
      pct: Math.max(3, Math.round((funnel.matched / Math.max(1, funnel.papers)) * 100)),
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
            section: "Investigations",
          }),
        ]}
      />

      <header className={styles.hero}>
        <div className={styles.eyebrow}>
          <a href="/investigations">Investigations</a>
          <span aria-hidden="true">/</span>
          <span>Independent guide by PubBug</span>
          <span className={styles.eyebrowDate}>Snapshot {summary.asOf}</span>
        </div>

        <div className={styles.heroGrid}>
          <div className={styles.heroIntro}>
            <h1 className={styles.heroTitle}>{title}</h1>
            <p className={styles.heroLead}>
              In December 2026, independent groups used AI tools and statistical
              screens to flag {format(summary.totalPapers)} published papers
              across {summary.totalSources} projects. PubBug links their reports
              by paper identifier and checks original spreadsheets, tables, and
              formulas one calculation at a time.
            </p>
            <p className={styles.heroScope}>
              <Scale size={15} aria-hidden="true" />
              <span>
                A listing is a lead, not a verdict. Only linked PubBug rechecks
                describe calculations verified against source files.
              </span>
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
          <a className={styles.metricCard} href={directory}>
            <strong className={styles.metricValue}>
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
              With reproducible Python scripts &amp; hashes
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
          <a href="#three-outcomes">Three outcomes</a>
          <a href="#visual-proof">Visual proof</a>
          <a href="#recheck-ledger">All {summary.recheckedCount} rechecks</a>
          <a href="#screening-funnel">Screening funnel</a>
          <a href="#audit-landscape">
            Explore {format(summary.totalPapers)} papers
          </a>
          <a href="#reproduce">Scripts &amp; tools</a>
        </nav>
      </header>

      <section id="three-outcomes" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>What happens when we go back to the files?</h2>
          <p className={styles.sectionLead}>
            Automated flags group very different things together. Returning to
            the primary spreadsheets and tables turns up three distinct
            outcomes: exact generator matches, confirmed repeats that leave the
            headline untouched, and separate math discrepancies in the paper
            itself.
          </p>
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
                data-tone={item.outcomeKind}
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
                    See the calculation and files{" "}
                    <ArrowRight size={14} aria-hidden="true" />
                  </a>
                  <a className={styles.cardLink} href={item.paperUrl}>
                    Reports and discussion{" "}
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section id="visual-proof" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>See the gap in the primary numbers</h2>
          <p className={styles.sectionLead}>
            Two concrete comparisons from our source-file rechecks: every
            printed correlation in a shoulder-surgery figure compared against
            its 110-patient workbook, and four random-seed matches tested
            against shifted or neighboring controls.
          </p>
        </div>

        <VisualProofPanel
          correlations={data.shoulderCorrelations}
          seedControls={data.seedControls}
        />
      </section>

      <section id="recheck-ledger" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>All {summary.recheckedCount} independent PubBug rechecks</h2>
          <p className={styles.sectionLead}>
            Fourteen detailed rechecks, three pre-registered Blacklight replays,
            and eight source-workbook observations. Filter by what PubBug found
            or search by field, journal, or DOI.
          </p>
        </div>

        <RecheckLedger rechecks={rechecks} />

        <div className={styles.sectionFootLink}>
          <a href={directory + "#rechecks"}>
            Read the full technical walkthroughs on the rechecks page{" "}
            <ArrowRight size={15} aria-hidden="true" />
          </a>
          <a href="/investigations/blacklight">
            Read the three pre-registered Blacklight replays{" "}
            <ArrowRight size={15} aria-hidden="true" />
          </a>
        </div>
      </section>

      <section id="screening-funnel" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>How often did the numbers match our screen?</h2>
          <p className={styles.sectionLead}>
            PubBug ran a narrow, reproducible check across a combined cohort of{" "}
            {format(funnel.papers)} already-flagged papers. We tested only
            seven starter NumPy seeds on eligible Excel sheets and verified
            every hit with a second reader and a one-draw shift control.
          </p>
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
                    <span>{step.pct}%</span>
                  </div>
                </div>
                <div className={styles.funnelBarTrack} aria-hidden="true">
                  <div
                    className={styles.funnelBarFill}
                    style={{ width: step.pct + "%" }}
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
          <h2>Inside the {format(summary.totalPapers)}-paper directory</h2>
          <p className={styles.sectionLead}>
            “Great AI Audit” is a{" "}
            <a href="https://www.statnews.com/2026/12/21/great-ai-audit-science-skeptics-exploit-findings-fuel-skepticism/">
              name used in press coverage
            </a>{" "}
            for several independent projects. PubBug brings together{" "}
            <a href={summary.snapshotUrl}>
              Evidence Guide’s December 25, 2026 snapshot
            </a>{" "}
            and{" "}
            <a href={directory + "#directory"}>additional published reports</a>{" "}
            so you can inspect issue types, compare all {summary.totalSources}{" "}
            sources, and see where audits overlap.
          </p>
        </div>

        <AuditLandscape
          topics={topics}
          sources={sources}
          years={years}
          overlaps={overlaps}
          totalPapers={summary.totalPapers}
          singleSourceCount={summary.singleSourceCount}
          twoSourceCount={summary.twoSourceCount}
          threeSourceCount={summary.threeSourceCount}
          fourSourceCount={summary.fourSourceCount}
          multiSourceCount={summary.multiSourceCount}
        />
      </section>

      <section id="how-to-read" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>How to read an audit flag</h2>
          <p className={styles.sectionLead}>
            Most disagreement around mass AI audits comes from treating an
            automated flag as a final verdict. Keep four rules in view whenever
            you look up a paper.
          </p>
        </div>

        <div className={styles.rulesGrid}>
          {readingRules.map((rule) => (
            <div key={rule.heading} className={styles.ruleCard}>
              <h3>{rule.heading}</h3>
              <p>{rule.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="reproduce" className={styles.section}>
        <div className={styles.reproduceSplit}>
          <div className={styles.reproduceIntro}>
            <h2>Reproduce the checks or test your own files</h2>
            <p className={styles.sectionLead}>
              Every Python script below downloads the publisher’s original file,
              verifies its SHA-256 hash, and prints both the match and shifted
              control. You can also screen your own manuscript or Excel workbook
              privately in this browser without uploading it.
            </p>
            <div className={styles.reproduceCmd}>
              <code>python3 recheck-reports.py</code>
              <a href="/recheck-reports.py" download>
                <Download size={14} aria-hidden="true" /> Download script
              </a>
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
                <span className={styles.artifactIcon}>
                  {artifactIcon(artifact.kind)}
                </span>
                <strong>{artifact.title}</strong>
                {artifact.download ? (
                  <Download
                    size={15}
                    aria-hidden="true"
                    className={styles.artifactAction}
                  />
                ) : (
                  <ArrowRight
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

      <footer className={styles.closing}>
        <div>
          <h2>Did the paper change?</h2>
          <p>
            Check the journal’s version of record for errata or retraction
            notices. PubBug tracks{" "}
            <a href="/outcomes">corrections, retractions, and author replies</a>{" "}
            across its own cases ({format(summary.ledgerOverlapCount)} papers in
            this directory also appear in PubBug’s{" "}
            <a href="/cases">verification ledger</a>). To share an explanation,
            raw export, or newer file, open any paper record and join its
            discussion.
          </p>
        </div>
        <div className={styles.closingActions}>
          <a className={styles.primaryCta} href={directory}>
            Search all {format(summary.totalPapers)} papers{" "}
            <ArrowRight size={16} aria-hidden="true" />
          </a>
          <a className={styles.secondaryCta} href="/tools/source-data-checker">
            Check a workbook locally
          </a>
          <a className={styles.secondaryCta} href="/outcomes">
            Corrections &amp; replies
          </a>
        </div>
      </footer>
    </div>
  );
}
