import {
  ArrowRight,
  Calculator,
  Copy,
  Database,
  Dices,
  FileSearch,
  FileSpreadsheet,
  FlaskConical,
  Image as ImageIcon,
  Layers,
  Search,
} from "lucide-react";
import { JsonLd } from "@/components/JsonLd";
import { paperLink } from "@/lib/community-meta";
import { scanTotals, snapshot } from "@/lib/external-reports";
import { rechecks } from "@/lib/rechecks";
import { searchReports } from "@/lib/report-search";
import { breadcrumbJsonLd, buildMetadata, collectionListJsonLd } from "@/lib/seo";
import { AuditShowcase } from "./AuditShowcase";
import styles from "./audit.module.css";

const path = "/great-ai-audit";
const directory = "/investigations/rechecks";
const title = "The Great AI Audit of Science";
const description =
  "Search scientific papers by title, author or DOI. Compare original audit reports with PubBug’s independent checks of spreadsheets, figures and statistics.";

export const metadata = buildMetadata({
  title: title + " · Findings by paper",
  description,
  path,
  ogImage: "/api/og/great-ai-audit",
});

const examples = [
  {
    id: "wood",
    topic: "Random numbers · Wood strength",
    heading: "How did 40 random numbers match 80 measurements?",
    text: "Three columns in the Figure 6 workbook follow the same 20 numbers, each on a different scale. The next 20 reproduce a fourth column. PubBug repeated the calculation from seed 834 and matched all 80 values to eight decimal places. The testing machine’s records could show which measurements went into the figure.",
    metrics: [
      { label: "Seed 834 match", value: "80 / 80 cells", tone: "match" as const },
      { label: "Shifted +1 row", value: "0 matches", tone: "neutral" as const },
    ],
  },
  {
    id: "flies",
    topic: "Repeated data · Fruit flies",
    heading: "Twelve readings appear twice. Does the middle value move?",
    text: "The Metascience Observatory spotted a repeated block in a study of insulin-producing cells. Rows 18–29 and 30–41 match in order. When we removed one copy, the median stayed at 102.033597. We would need the analysis file to know which rows the researchers used in their test.",
    metrics: [
      { label: "Median with repeat", value: "102.033597", tone: "neutral" as const },
      { label: "Without repeat", value: "102.033597", tone: "match" as const },
    ],
  },
  {
    id: "engineering",
    topic: "Survey results · Engineering students",
    heading: "The spreadsheet gives 3.64. The paper reports 4.17.",
    text: "We reproduced the pattern Audit Science reported in all 1,538 grades and 4,056 survey answers using a random number generator with seed 42. A separate question remains. The first four questions average 3.64 in the file. Different weights for respondents or a different survey export could explain the gap with Table 3.",
    metrics: [
      { label: "File average (Q1–Q4)", value: "3.64", tone: "warn" as const },
      { label: "Table 3 printed", value: "4.17", tone: "neutral" as const },
    ],
  },
].map(({ id, topic, heading, text, metrics }) => {
  const check = rechecks.find((entry) => entry.id === id);
  if (!check) throw new Error("Missing audit example " + id);
  return { id, topic, heading, text, metrics, paper: paperLink(check.doi) };
});

const quickExamples = [
  { label: "PMC11718251", hint: "Wood strength", q: "PMC11718251" },
  { label: "10.1038/s41467-024-48851-8", hint: "Fruit flies", q: "10.1038/s41467-024-48851-8" },
  { label: "PMC13385652", hint: "Student grades", q: "PMC13385652" },
];

const topicIcons: Record<string, typeof Calculator> = {
  numbers: Calculator,
  images: ImageIcon,
  repeated: Copy,
  rng: Dices,
  records: Database,
  materials: FlaskConical,
  other: Layers,
};

const format = (count: number) => count.toLocaleString("en");

export default function GreatAiAudit() {
  const { total, sources, counts, topics } = searchReports({});
  const topicEntries = Object.entries(topics).filter(([key]) => counts[key]);
  const maxTopic = Math.max(1, ...topicEntries.map(([key]) => counts[key] ?? 0));
  const sortedSources = sources.toSorted((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0));
  const funnelSteps = [
    {
      label: "Flagged papers in screened cohort",
      count: scanTotals.papers,
      pct: 100,
      tone: "base" as const,
    },
    {
      label: "Papers with eligible numeric spreadsheets",
      count: scanTotals.tested,
      pct: Math.round((scanTotals.tested / Math.max(1, scanTotals.papers)) * 100),
      tone: "mid" as const,
    },
    {
      label: "Matched ≥12 consecutive generator cells (7 seeds)",
      count: scanTotals.matched,
      pct: Math.max(4, Math.round((scanTotals.matched / Math.max(1, scanTotals.papers)) * 100)),
      tone: "match" as const,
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
            items: examples.map((item) => ({ name: item.heading, path: item.paper })),
          }),
        ]}
      />

      <section className={styles.hero}>
        <div className={styles.heroCopy}>
          <div className={styles.eyebrow}>
            <a href="/investigations">Investigations</a>
            <span>Independent guide by PubBug</span>
          </div>
          <h1>{title}</h1>
          <p className={styles.lead}>
            Several groups used AI and statistical tests to look for errors in published research.
            In one spreadsheet, a random number generator reproduced 80 values. In another,
            removing 12 repeated readings left the median unchanged.
          </p>

          <form className={styles.search} action={directory} role="search">
            <label htmlFor="audit-query">Find a paper in the audit reports</label>
            <div className={styles.searchRow}>
              <div className={styles.inputWrap}>
                <Search size={16} aria-hidden="true" className={styles.searchIcon} />
                <input
                  id="audit-query"
                  type="search"
                  name="q"
                  placeholder="Title, author, DOI or PMID"
                  maxLength={300}
                />
              </div>
              <button type="submit">Search</button>
            </div>
            <div className={styles.searchLinks}>
              <a href={directory}>Browse {format(total)} papers</a>
              <span>across {sources.length} sources</span>
              <span aria-hidden="true">·</span>
              <a href={directory + "?rechecked=1"}>{counts.rechecked} with PubBug rechecks</a>
            </div>
            <div className={styles.tryRow}>
              <span className={styles.tryLabel}>Try:</span>
              {quickExamples.map((ex) => (
                <a
                  key={ex.q}
                  className={styles.tryChip}
                  href={directory + "?q=" + encodeURIComponent(ex.q)}
                >
                  <span>{ex.hint}</span>
                </a>
              ))}
            </div>
          </form>

          <p className={styles.scopeNote}>
            A listing means someone published a report about a paper. It doesn’t establish an error
            or misconduct. A PubBug recheck covers a specific comparison and can raise a different
            question from the original report.
          </p>
        </div>

        <AuditShowcase />
      </section>

      <section className={styles.statStrip} aria-label="Audit directory summary">
        <a className={styles.statCard} href={directory}>
          <strong>{format(total)}</strong>
          <span>Flagged papers indexed</span>
          <small>Across {sources.length} public sources</small>
        </a>
        <a className={styles.statCard} href={directory + "?rechecked=1"}>
          <strong>{format(counts.rechecked ?? 0)}</strong>
          <span>Independent PubBug rechecks</span>
          <small>Direct file and table replays</small>
        </a>
        <a className={styles.statCard} href="#screening">
          <strong>{format(scanTotals.tested)}</strong>
          <span>Spreadsheets screened</span>
          <small>From {format(scanTotals.papers)} flagged papers</small>
        </a>
        <a className={styles.statCard} href="#screening">
          <strong>{format(scanTotals.matched)}</strong>
          <span>Generator matches verified</span>
          <small>≥12 consecutive cells, 7 seeds</small>
        </a>
      </section>

      <section className={styles.section} aria-labelledby="findings-heading">
        <div className={styles.sectionHead}>
          <div>
            <h2 id="findings-heading">What did the audits find?</h2>
            <p className={styles.sectionLead}>
              Three papers where PubBug reopened the original workbooks to check both the external
              report and what survives removal or recomputation.
            </p>
          </div>
          <a className={styles.sectionAction} href={directory + "#rechecks"}>
            Read the other independent rechecks
            <ArrowRight size={15} aria-hidden="true" />
          </a>
        </div>

        <div className={styles.caseGrid}>
          {examples.map((item) => (
            <article key={item.id} id={item.id} className={styles.caseCard}>
              <small className={styles.caseTopic}>{item.topic}</small>
              <h3>
                <a href={directory + "#" + item.id}>{item.heading}</a>
              </h3>
              <div className={styles.metricPair}>
                {item.metrics.map((metric) => (
                  <div key={metric.label} className={styles.metricBox} data-tone={metric.tone}>
                    <span>{metric.label}</span>
                    <strong>{metric.value}</strong>
                  </div>
                ))}
              </div>
              <p>{item.text}</p>
              <div className={styles.links}>
                <a href={directory + "#" + item.id}>See the calculation and files</a>
                <a href={item.paper + "#external-reports"}>Reports and discussion</a>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section id="screening" className={styles.section} aria-labelledby="screening-heading">
        <div className={styles.splitBand}>
          <div className={styles.proseCol}>
            <h2 id="screening-heading">How often did the numbers match?</h2>
            <p>
              PubBug screened spreadsheets from {format(scanTotals.tested)} papers with suitable
              data in a group of {format(scanTotals.papers)} papers already flagged by auditors. In{" "}
              {scanTotals.matched}, at least 12 consecutive cells matched a sequence from a random
              number generator after scaling and shifting. We tried seven starting numbers, or
              seeds. This selected sample can’t tell us how often that happens across science.
            </p>
            <p>
              Researchers use random numbers for simulations too. In{" "}
              <a href="/investigations/blacklight">three rechecks of Blacklight reports</a>, AI
              wrote the scripts to repeat the published formulas. Two matched every value we
              checked. The third missed 11. The original measurements and analysis files could
              explain how the numbers were used.
            </p>
          </div>

          <div className={styles.funnelCard}>
            <div className={styles.funnelTitle}>
              <FileSpreadsheet size={16} aria-hidden="true" />
              <span>Spreadsheet generator screen</span>
            </div>
            <div className={styles.funnelList}>
              {funnelSteps.map((step) => (
                <div key={step.label} className={styles.funnelRow}>
                  <div className={styles.funnelMeta}>
                    <span>{step.label}</span>
                    <strong>{format(step.count)}</strong>
                  </div>
                  <div className={styles.funnelTrack} aria-hidden="true">
                    <div
                      className={styles.funnelBar}
                      data-tone={step.tone}
                      style={{ width: step.pct + "%" }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className={styles.funnelFoot}>
              <FileSearch size={15} aria-hidden="true" />
              <span>
                Also replayed:{" "}
                <a href="/investigations/blacklight">3 Blacklight scripts</a> (2 full matches, 1
                with 11 misses).
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="topics-heading">
        <div className={styles.sectionHead}>
          <div>
            <h2 id="topics-heading">Browse by topic</h2>
            <p className={styles.sectionLead}>
              Filter the {format(total)}-paper directory by the type of evidence flagged. Papers
              with multiple reports can appear under more than one topic.
            </p>
          </div>
        </div>
        <div className={styles.topicGrid}>
          {topicEntries.map(([key, label]) => {
            const count = counts[key] ?? 0;
            const share = Math.max(4, Math.round((count / maxTopic) * 100));
            const Icon = topicIcons[key] ?? Layers;
            return (
              <a
                key={key}
                className={styles.topicCard}
                href={directory + "?topic=" + key}
                aria-label={`${label}: ${format(count)} papers`}
              >
                <div className={styles.topicTop}>
                  <span className={styles.topicIcon}>
                    <Icon size={16} aria-hidden="true" />
                  </span>
                  <span className={styles.topicName}>{label}</span>
                  <span className={styles.topicCount}>
                    {format(count)} papers <span aria-hidden="true">→</span>
                  </span>
                </div>
                <div className={styles.topicTrack} aria-hidden="true">
                  <div className={styles.topicFill} style={{ width: share + "%" }} />
                </div>
              </a>
            );
          })}
        </div>
      </section>

      <section className={styles.section} aria-labelledby="sources-heading">
        <div className={styles.sectionHead}>
          <div>
            <h2 id="sources-heading">Who reported the findings?</h2>
            <p className={styles.sectionLead}>
              “Great AI Audit” is a{" "}
              <a href="https://www.statnews.com/2026/12/21/great-ai-audit-science-skeptics-exploit-findings-fuel-skepticism/">
                name used in press coverage
              </a>{" "}
              for several projects. PubBug brings their reports together using paper identifiers.
              The directory includes{" "}
              <a href={snapshot}>Evidence Guide’s December 25, 2026 snapshot</a> and{" "}
              <a href={directory + "#directory"}>additional reports</a>. Sources and topics overlap.
              Check each original for later replies and revisions.
            </p>
          </div>
        </div>
        <div className={styles.sourceGrid}>
          {sortedSources.map((source) => (
            <a
              key={source}
              className={styles.sourceCard}
              href={directory + "?source=" + encodeURIComponent(source)}
            >
              <span className={styles.sourceName}>{source}</span>
              <span className={styles.sourceCount}>
                {format(counts[source] ?? 0)} papers <span aria-hidden="true">→</span>
              </span>
            </a>
          ))}
        </div>
      </section>

      <section className={styles.closingBand} aria-labelledby="changes-heading">
        <div>
          <h2 id="changes-heading">Did the paper change?</h2>
          <p>
            Check the journal’s version of the paper for notices. PubBug also tracks{" "}
            <a href="/outcomes">corrections, retractions and replies</a> across its own cases. To
            share an explanation or a newer file, open the paper and join its discussion.
          </p>
        </div>
        <div className={styles.closingActions}>
          <a className={styles.closingPrimary} href="/outcomes">
            View corrections and replies
          </a>
          <a className={styles.closingSecondary} href={directory}>
            Search all {format(total)} papers
          </a>
        </div>
      </section>
    </div>
  );
}
