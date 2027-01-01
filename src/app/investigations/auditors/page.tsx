import { ArrowUpRight, Download } from "lucide-react";
import { JsonLd } from "@/components/JsonLd";
import { CopyCommand } from "@/app/great-ai-audit/CopyCommand";
import { getCentralIndexSummary } from "@/lib/central-index";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";
import { AuditorWorkbench } from "./AuditorWorkbench";
import styles from "./auditors.module.css";

const path = "/investigations/auditors";
const title = "Central audit index for AI auditors & pipelines";

const format = (value: number) => value.toLocaleString("en");

const initialSummary = getCentralIndexSummary();
const description =
  "Batch-check up to 1,000 DOIs against " +
  format(initialSummary.totals.papers) +
  " flagged papers across " +
  initialSummary.totals.sources +
  " external audits, pull un-rechecked consensus leads, and validate audit feeds.";

export const metadata = buildMetadata({
  title,
  description,
  path,
});

const MCP_SNIPPET = JSON.stringify(
  {
    mcpServers: {
      pubbug: {
        url: "https://pubbug.org/api/mcp",
      },
    },
  },
  null,
  2,
);

const REST_LOOKUP_CMD =
  'curl -sX POST https://pubbug.org/api/v1/index/lookup -H "content-type: application/json" -d \'{"identifiers":["10.1038/s41467-024-55782-x","PMC11385702"],"excludeSource":"Audit Science"}\'';

const CLI_CMD =
  'node bin/pubbug.mjs index lookup 10.1038/s41467-024-55782-x --exclude-source "Audit Science"';

const SNAPSHOT_CMD =
  "curl -sL https://pubbug.org/report-index | gunzip | jq '.papers | length'";

export default function AuditorsPage() {
  const summary = getCentralIndexSummary();
  const { totals, sources, pairwiseOverlaps, endpoints } = summary;

  return (
    <div className={styles.page}>
      <JsonLd
        data={[
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Investigations", path: "/investigations" },
            { name: "For AI auditors", path },
          ]),
          webApplicationJsonLd({
            name: title,
            description,
            path,
            category: "DeveloperApplication",
            featureList: [
              "Batch lookup up to 1,000 DOIs, PMIDs, or PMCIDs with excludeSource deduplication",
              "Un-rechecked multi-source consensus queue in JSON, NDJSON, or CSV",
              "Dry-run pubbug.audit-feed.v1 validator and novelty benchmark",
              "MCP server, offline CLI, and gzipped snapshot access",
            ],
          }),
        ]}
      />

      <div className={styles.eyebrow}>
        <a href="/investigations">Investigations</a>
        <span className={styles.eyebrowSep}>/</span>
        <a href="/investigations/rechecks">Audit directory</a>
        <span className={styles.eyebrowSep}>/</span>
        <span>For AI auditors</span>
        <span className={styles.eyebrowDate}>Snapshot {summary.asOf}</span>
      </div>

      <header className={styles.hero}>
        <h1 className={styles.heroTitle}>{title}</h1>
        <p className={styles.heroLead}>
          Query {format(totals.papers)} papers across {totals.sources}{" "}
          independent audit projects before running your own pipeline. Check
          whether other scanners already flagged a DOI, pull un-rechecked
          multi-source leads, or benchmark your own link feed for novelty.
        </p>
        <p className={styles.scopeBox}>
          <strong>Lead, not verdict:</strong> {summary.scopeNote}
        </p>
      </header>

      <div
        className={styles.metricsStrip}
        aria-label="Central index live metrics"
      >
        <a className={styles.metricCard} href="/investigations/rechecks">
          <strong className={styles.metricValue}>
            {format(totals.papers)}
          </strong>
          <span className={styles.metricLabel}>
            Indexed papers across {totals.sources} sources
          </span>
          <span className={styles.metricSub}>
            {format(totals.links)} attributed links
          </span>
        </a>
        <a
          className={styles.metricCard}
          href="/investigations/rechecks?multiple=1&unrechecked=1"
        >
          <strong className={styles.metricValue}>
            {format(totals.unrecheckedMultiSourcePapers)}
          </strong>
          <span className={styles.metricLabel}>
            Un-rechecked multi-source leads
          </span>
          <span className={styles.metricSub}>
            Prioritized in /api/v1/index/queue
          </span>
        </a>
        <a className={styles.metricCard} href="/great-ai-audit#recheck-ledger">
          <strong className={styles.metricValue}>
            {format(totals.recheckedPapers)}
          </strong>
          <span className={styles.metricLabel}>
            PubBug source-file rechecks
          </span>
          <span className={styles.metricSub}>
            {format(totals.ledgerOverlapPapers)} overlap with PubBug cases
          </span>
        </a>
        <a
          className={styles.metricCard}
          href="/investigations/rechecks?multiple=1"
        >
          <strong className={styles.metricValue}>
            {format(totals.multiSourcePapers)}
          </strong>
          <span className={styles.metricLabel}>
            Flagged by 2+ independent sources
          </span>
          <span className={styles.metricSub}>
            {format(totals.fourPlusSourcePapers)} flagged by 4+ sources
          </span>
        </a>
      </div>

      <AuditorWorkbench
        sources={sources.map((entry) => entry.name)}
        totalPapers={totals.papers}
      />

      <section className={styles.section} id="coverage">
        <div className={styles.sectionHead}>
          <h2>Source coverage &amp; complementarity</h2>
          <p>
            Every automated scanner has different blind spots. Compare total
            papers, unique-only findings, shared overlap, and un-rechecked
            multi-source leads across all {sources.length} indexed sources.
          </p>
        </div>

        <div className={styles.compTable} role="list">
          <div className={styles.compHeader} aria-hidden="true">
            <span>Source</span>
            <span>Total</span>
            <span>Unique only</span>
            <span>Shared</span>
            <span>Un-rechecked 2+</span>
          </div>
          {sources.map((entry) => (
            <div key={entry.name} className={styles.compRow} role="listitem">
              <div className={styles.compSource}>
                <a href={entry.directoryHref}>{entry.name}</a>
              </div>
              <div className={styles.compCell}>
                <span className={styles.compCellLabel}>Total</span>
                <strong>{format(entry.papers)}</strong>
              </div>
              <div className={styles.compCell}>
                <span className={styles.compCellLabel}>Unique only</span>
                <strong>{format(entry.uniquePapers)}</strong>
              </div>
              <div className={styles.compCell}>
                <span className={styles.compCellLabel}>Shared</span>
                <strong>{format(entry.sharedPapers)}</strong>
              </div>
              <div className={styles.compCell}>
                <span className={styles.compCellLabel}>Un-rechecked 2+</span>
                <strong>{format(entry.unrecheckedMultiSourcePapers)}</strong>
              </div>
            </div>
          ))}
        </div>

        {pairwiseOverlaps.length > 0 && (
          <ul
            className={styles.pairGrid}
            aria-label="Top pairwise auditor overlaps"
          >
            {pairwiseOverlaps.slice(0, 6).map((pair) => (
              <li
                key={pair.sourceA + "::" + pair.sourceB}
                className={styles.pairCard}
              >
                <span>
                  {pair.sourceA} × {pair.sourceB}
                </span>
                <strong>
                  {format(pair.sharedPapers)} shared ·{" "}
                  {pair.jaccardPct.toFixed(1)}% Jaccard
                </strong>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={styles.section} id="integrations">
        <div className={styles.sectionHead}>
          <h2>Integrate with your pipeline</h2>
          <p>
            All read and dry-run endpoints are open with no API key required.
            JSON, NDJSON, and CSV responses carry the same scope note so
            downstream tools never present external leads as confirmed errors.
          </p>
        </div>

        <div className={styles.cardsGrid}>
          <div className={styles.infoCard}>
            <h3>REST API endpoints</h3>
            <p>
              Filter the full index, batch-check identifiers with source
              exclusion, pull un-rechecked consensus leads, or validate a feed.
            </p>
            <ul className={styles.endpointList}>
              <li>
                <code>GET /api/v1/index</code>
                <span>Search, filter &amp; export (json, ndjson, csv)</span>
              </li>
              <li>
                <code>POST /api/v1/index/lookup</code>
                <span>Batch check up to 1,000 IDs</span>
              </li>
              <li>
                <code>GET /api/v1/index/queue</code>
                <span>Un-rechecked consensus queue</span>
              </li>
              <li>
                <code>GET /api/v1/index/summary</code>
                <span>Live counts, complementarity &amp; overlaps</span>
              </li>
              <li>
                <code>POST /api/v1/index/validate-feed</code>
                <span>Dry-run schema &amp; novelty check</span>
              </li>
            </ul>
            <div className={styles.cmdBox}>
              <code>{REST_LOOKUP_CMD}</code>
              <CopyCommand command={REST_LOOKUP_CMD} />
            </div>
          </div>

          <div className={styles.infoCard}>
            <h3>MCP server tools</h3>
            <p>
              Connect Claude, Codex, or any MCP client directly to{" "}
              <code>{endpoints.mcpEndpoint}</code>. Exposes{" "}
              <code>search_audit_index</code>,{" "}
              <code>audit_index_lookup</code>, and queue/summary tools.
            </p>
            <div className={styles.cmdBox}>
              <code>{MCP_SNIPPET}</code>
              <CopyCommand command={MCP_SNIPPET} />
            </div>
            <div className={styles.cardActions}>
              <a href="/api/v1/index/summary">
                Inspect live summary JSON{" "}
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </div>
          </div>

          <div className={styles.infoCard}>
            <h3>Offline CLI</h3>
            <p>
              Run batch lookups, pull queues, or benchmark feeds from shell
              scripts using the bundled PubBug CLI in this repository.
            </p>
            <div className={styles.cmdBox}>
              <code>{CLI_CMD}</code>
              <CopyCommand command={CLI_CMD} />
            </div>
            <div className={styles.cardActions}>
              <a href="https://github.com/dnncha/pubbug">
                View CLI on GitHub{" "}
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </div>
          </div>

          <div className={styles.infoCard}>
            <h3>Bulk gzip snapshot</h3>
            <p>
              Download the complete {format(totals.papers)}-paper JSON index as
              a single gzip file from <code>/report-index</code> for local
              deduplication and offline joins.
            </p>
            <div className={styles.cmdBox}>
              <code>{SNAPSHOT_CMD}</code>
              <CopyCommand command={SNAPSHOT_CMD} />
            </div>
            <div className={styles.cardActions}>
              <a
                href="/report-index"
                download="pubbug-central-index.json.gz"
              >
                <Download size={14} aria-hidden="true" /> Download{" "}
                pubbug-central-index.json.gz
              </a>
              <a href="/investigations/rechecks">Browse interactive directory</a>
            </div>
          </div>

          <div className={`${styles.infoCard} ${styles.infoCardWide}`}>
            <h3>List your audit project in the central index</h3>
            <p>{summary.attributionNote}</p>
            <ul className={styles.policyList}>
              <li>
                <strong>Link-registry scope:</strong> Submit paper identifiers
                (<code>doi</code>, <code>pmid</code>, or <code>pmcid</code>),
                source attribution, canonical topic labels (
                <code>numbers</code>, <code>images</code>,{" "}
                <code>repeated</code>, <code>rng</code>, <code>records</code>,{" "}
                <code>materials</code>, <code>other</code>), and HTTPS links to
                your published report pages.
              </li>
              <li>
                <strong>No copied report text:</strong> PubBug does not mirror
                external report prose or screenshots. Readers always click
                through to your report page and the journal version of record.
              </li>
              <li>
                <strong>How to submit:</strong> Dry-run your{" "}
                <code>pubbug.audit-feed.v1</code> JSON or NDJSON file in the
                validator above, then host it at a stable HTTPS URL or open a
                pull request to <code>dnncha/pubbug</code> updating{" "}
                <code>scripts/external/</code>.
              </li>
            </ul>
            <div className={styles.cardActions}>
              <a href="/swarm">Open the Great AI Audit Swarm Backbone</a>
              <a href="/great-ai-audit">Read the Great AI Audit overview</a>
              <a href="https://github.com/dnncha/pubbug">
                Submit a source PR on GitHub{" "}
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
