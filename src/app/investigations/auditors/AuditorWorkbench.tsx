"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { ArrowUpRight, Download } from "lucide-react";
import type {
  AuditFeedValidationResult,
  CentralIndexBatchLookupResponse,
  CentralIndexLookupItem,
  CentralIndexStatusSummary,
} from "@/lib/central-index";
import styles from "./auditors.module.css";

const numberFormatter = new Intl.NumberFormat("en");
const formatNumber = (value: number) => numberFormatter.format(value);

const SAMPLE_IDENTIFIERS = [
  "10.1038/s41467-024-55782-x",
  "10.1371/journal.pone.0337523",
  "10.1038/s41467-024-48851-8",
  "PMC11385702",
  "10.1000/unindexed-control-example",
].join("\n");

const SAMPLE_FEED = JSON.stringify(
  {
    schema: "pubbug.audit-feed.v1",
    source: "Example Lab Auditor",
    homepage: "https://example.org/audit-reports",
    license: "CC-BY-4.0",
    generated_at: "2026-12-31T00:00:00Z",
    items: [
      {
        doi: "10.1038/s41467-024-55782-x",
        topic: "rng",
        detail: "Seeded RNG check on supplementary workbook",
        url: "https://example.org/audit-reports/s41467-024-55782-x",
      },
      {
        doi: "10.1371/journal.pone.0337523",
        topic: "numbers",
        detail: "Table carrier count cross-check",
        url: "https://example.org/audit-reports/pone-0337523",
      },
      {
        doi: "10.1000/novel-screening-lead-001",
        topic: "repeated",
        detail: "Duplicated rows in Table S2",
        url: "https://example.org/audit-reports/novel-001",
      },
    ],
  },
  null,
  2,
);

const workbenchTabs = ["lookup", "validate"] as const;
type WorkbenchTab = (typeof workbenchTabs)[number];

function parseIdentifiers(raw: string): string[] {
  return raw
    .split(/[\r\n,;\t]+/)
    .flatMap((part) => part.trim().split(/\s+/))
    .map((entry) => entry.trim())
    .filter((entry) => entry.length >= 4);
}

function escapeCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const value = raw === null || raw === undefined ? "" : String(raw);
  const safe = /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
  if (/[",\r\n]/.test(safe)) {
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  return safe;
}

function buildLookupNdjson(items: CentralIndexLookupItem[]): string {
  return (
    items.map((item) => JSON.stringify(item)).join("\n") +
    (items.length > 0 ? "\n" : "")
  );
}

function buildLookupCsv(items: CentralIndexLookupItem[]): string {
  const header = [
    "query",
    "normalized_id",
    "indexed",
    "status_summary",
    "doi",
    "pmid",
    "pmcid",
    "title",
    "journal",
    "year",
    "source_count",
    "other_source_count",
    "sources",
    "topics",
    "pubbug_recheck_url",
    "pubbug_case_ids",
    "paper_url",
    "note",
  ].join(",");
  const rows = items.map((item) =>
    [
      item.query,
      item.normalizedId,
      item.indexed,
      item.statusSummary,
      item.doi ?? "",
      item.pmid ?? "",
      item.pmcid ?? "",
      item.title ?? "",
      item.journal ?? "",
      item.year ?? "",
      item.sourceCount,
      item.otherSourceCount,
      item.sources.join("; "),
      item.topics.join("; "),
      item.pubbugRecheck?.url ?? "",
      item.pubbugCases.map((entry) => entry.caseId).join("; "),
      item.paperUrl ?? "",
      item.note,
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return [header, ...rows].join("\n") + "\n";
}

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

function statusMeta(status: CentralIndexStatusSummary): {
  label: string;
  className: string;
} {
  switch (status) {
    case "pubbug_case":
      return { label: "PubBug case", className: styles.badgeCase ?? "" };
    case "pubbug_rechecked":
      return { label: "PubBug rechecked", className: styles.badgeRecheck ?? "" };
    case "external_consensus":
      return {
        label: "Multi-source lead",
        className: styles.badgeConsensus ?? "",
      };
    case "external_single_lead":
      return {
        label: "Single-source lead",
        className: styles.badgeSingle ?? "",
      };
    case "scan_passed":
      return { label: "Scan passed", className: styles.badgePassed ?? "" };
    case "not_indexed":
      return { label: "Not indexed", className: styles.badgeNone ?? "" };
  }
}

export function AuditorWorkbench({
  sources,
  totalPapers,
}: {
  sources: string[];
  totalPapers: number;
}) {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>("lookup");
  const tabRefs = useRef<Record<WorkbenchTab, HTMLButtonElement | null>>({
    lookup: null,
    validate: null,
  });

  const [lookupInput, setLookupInput] = useState("");
  const [excludeSource, setExcludeSource] = useState("");
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [lookupResult, setLookupResult] =
    useState<CentralIndexBatchLookupResponse | null>(null);

  const [feedInput, setFeedInput] = useState("");
  const [feedBusy, setFeedBusy] = useState(false);
  const [feedError, setFeedError] = useState("");
  const [feedResult, setFeedResult] =
    useState<AuditFeedValidationResult | null>(null);

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex = -1;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % workbenchTabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + workbenchTabs.length) % workbenchTabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = workbenchTabs.length - 1;
    }
    if (nextIndex === -1) return;
    event.preventDefault();
    const nextTab = workbenchTabs[nextIndex];
    if (!nextTab) return;
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  }

  async function runLookup() {
    const identifiers = parseIdentifiers(lookupInput);
    if (identifiers.length === 0) {
      setLookupError(
        "Paste at least one DOI, PMID, PMCID, or article URL first.",
      );
      return;
    }
    setLookupBusy(true);
    setLookupError("");
    try {
      const payload: { identifiers: string[]; excludeSource?: string } = {
        identifiers,
      };
      if (excludeSource) payload.excludeSource = excludeSource;
      const response = await fetch("/api/v1/index/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as
        | CentralIndexBatchLookupResponse
        | { error?: string };
      if (!response.ok || !("results" in data)) {
        setLookupError(
          ("error" in data && data.error) ||
            "Lookup failed with HTTP " + response.status + ".",
        );
        return;
      }
      setLookupResult(data);
    } catch {
      setLookupError("Could not reach /api/v1/index/lookup. Try again.");
    } finally {
      setLookupBusy(false);
    }
  }

  async function runFeedValidation() {
    const trimmed = feedInput.trim();
    if (!trimmed) {
      setFeedError("Paste a JSON or NDJSON feed to validate.");
      return;
    }
    setFeedBusy(true);
    setFeedError("");
    try {
      let contentType = "application/x-ndjson";
      try {
        JSON.parse(trimmed);
        contentType = "application/json";
      } catch {
        contentType = "application/x-ndjson";
      }
      const response = await fetch("/api/v1/index/validate-feed", {
        method: "POST",
        headers: { "content-type": contentType },
        body: trimmed,
      });
      const data = (await response.json()) as
        | AuditFeedValidationResult
        | { error?: string };
      if (!response.ok || !("summary" in data)) {
        setFeedError(
          ("error" in data && data.error) ||
            "Validation failed with HTTP " + response.status + ".",
        );
        return;
      }
      setFeedResult(data);
    } catch {
      setFeedError("Could not reach /api/v1/index/validate-feed. Try again.");
    } finally {
      setFeedBusy(false);
    }
  }

  return (
    <section
      className={styles.workbench}
      aria-label="Interactive AI auditor workbench"
    >
      <div
        className={styles.tabs}
        role="tablist"
        aria-label="Workbench tools"
      >
        <button
          ref={(el) => {
            tabRefs.current.lookup = el;
          }}
          id="workbench-tab-lookup"
          type="button"
          role="tab"
          className={styles.tabBtn}
          aria-selected={activeTab === "lookup"}
          aria-controls="workbench-panel-lookup"
          tabIndex={activeTab === "lookup" ? 0 : -1}
          onClick={() => setActiveTab("lookup")}
          onKeyDown={(event) => handleTabKeyDown(event, 0)}
        >
          Batch DOI / PMID / PMCID checker
        </button>
        <button
          ref={(el) => {
            tabRefs.current.validate = el;
          }}
          id="workbench-tab-validate"
          type="button"
          role="tab"
          className={styles.tabBtn}
          aria-selected={activeTab === "validate"}
          aria-controls="workbench-panel-validate"
          tabIndex={activeTab === "validate" ? 0 : -1}
          onClick={() => setActiveTab("validate")}
          onKeyDown={(event) => handleTabKeyDown(event, 1)}
        >
          Feed validator &amp; overlap benchmark
        </button>
      </div>

      <div
        id="workbench-panel-lookup"
        role="tabpanel"
        aria-labelledby="workbench-tab-lookup"
        hidden={activeTab !== "lookup"}
        className={styles.panel}
      >
        <div className={styles.panelHead}>
          <div>
            <h2>Check up to 1,000 identifiers at once</h2>
            <p>
              Paste DOIs, PMIDs, PMCIDs, or article URLs to check all{" "}
              {formatNumber(totalPapers)} indexed papers, PubBug rechecks, and
              ledger cases without signing in.
            </p>
          </div>
          <button
            type="button"
            className={styles.sampleBtn}
            onClick={() => {
              setLookupInput(SAMPLE_IDENTIFIERS);
              setLookupError("");
            }}
          >
            Load 5 sample papers
          </button>
        </div>

        <form
          className={styles.panel}
          onSubmit={(event) => {
            event.preventDefault();
            void runLookup();
          }}
        >
          <div className={styles.fieldGroup}>
            <label htmlFor="batch-ids-input" className={styles.fieldLabel}>
              Identifiers (one per line or comma-separated)
            </label>
            <textarea
              id="batch-ids-input"
              className={styles.textarea}
              rows={6}
              placeholder={
                "10.1038/s41467-024-55782-x\nPMC11385702\nhttps://doi.org/10.1371/journal.pone.0337523"
              }
              value={lookupInput}
              onChange={(event) => setLookupInput(event.target.value)}
            />
          </div>

          <div className={styles.formRow}>
            <div className={styles.selectField}>
              <label
                htmlFor="exclude-source-select"
                className={styles.fieldLabel}
              >
                Exclude my auditor source (optional)
              </label>
              <select
                id="exclude-source-select"
                className={styles.selectInput}
                value={excludeSource}
                onChange={(event) => setExcludeSource(event.target.value)}
              >
                <option value="">None (show all sources)</option>
                {sources.map((sourceName) => (
                  <option key={sourceName} value={sourceName}>
                    {sourceName}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              className={styles.submitBtn}
              disabled={lookupBusy}
            >
              {lookupBusy ? "Checking…" : "Check against central index"}
            </button>
          </div>
        </form>

        {lookupError && (
          <div className={styles.errorBox} role="alert">
            {lookupError}
          </div>
        )}

        {lookupResult && (
          <div className={styles.resultSection} aria-live="polite">
            <div className={styles.statPills}>
              <div className={styles.statPill}>
                <span className={styles.statPillLabel}>Indexed</span>
                <strong className={styles.statPillValue}>
                  {formatNumber(lookupResult.counts.indexedInCentralIndex)} /{" "}
                  {formatNumber(lookupResult.queried)}
                </strong>
              </div>
              <div className={styles.statPill}>
                <span className={styles.statPillLabel}>Other auditors</span>
                <strong className={styles.statPillValue}>
                  {formatNumber(lookupResult.counts.withOtherAuditors)}
                </strong>
                {lookupResult.excludeSource && (
                  <span className={styles.statPillSub}>
                    Excluding {lookupResult.excludeSource}
                  </span>
                )}
              </div>
              <div className={styles.statPill}>
                <span className={styles.statPillLabel}>Multi-source</span>
                <strong className={styles.statPillValue}>
                  {formatNumber(lookupResult.counts.multiSourceConsensus)}
                </strong>
              </div>
              <div className={styles.statPill}>
                <span className={styles.statPillLabel}>PubBug rechecked</span>
                <strong className={styles.statPillValue}>
                  {formatNumber(lookupResult.counts.pubbugRechecked)}
                </strong>
              </div>
              <div className={styles.statPill}>
                <span className={styles.statPillLabel}>PubBug cases</span>
                <strong className={styles.statPillValue}>
                  {formatNumber(lookupResult.counts.withPubbugCases)}
                </strong>
              </div>
              <div className={styles.statPill}>
                <span className={styles.statPillLabel}>Not indexed</span>
                <strong className={styles.statPillValue}>
                  {formatNumber(lookupResult.counts.notIndexed)}
                </strong>
              </div>
            </div>

            <div className={styles.downloadRow}>
              <p className={styles.scopeSmall}>{lookupResult.scopeNote}</p>
              <div className={styles.downloadBtns}>
                <button
                  type="button"
                  className={styles.downloadBtn}
                  onClick={() =>
                    triggerDownload(
                      JSON.stringify(lookupResult, null, 2) + "\n",
                      "pubbug-index-lookup.json",
                      "application/json",
                    )
                  }
                >
                  <Download size={14} aria-hidden="true" /> JSON
                </button>
                <button
                  type="button"
                  className={styles.downloadBtn}
                  onClick={() =>
                    triggerDownload(
                      buildLookupNdjson(lookupResult.results),
                      "pubbug-index-lookup.ndjson",
                      "application/x-ndjson",
                    )
                  }
                >
                  <Download size={14} aria-hidden="true" /> NDJSON
                </button>
                <button
                  type="button"
                  className={styles.downloadBtn}
                  onClick={() =>
                    triggerDownload(
                      buildLookupCsv(lookupResult.results),
                      "pubbug-index-lookup.csv",
                      "text/csv;charset=utf-8",
                    )
                  }
                >
                  <Download size={14} aria-hidden="true" /> CSV
                </button>
              </div>
            </div>

            <ul className={styles.resultsList}>
              {lookupResult.results.map((item) => {
                const badge = statusMeta(item.statusSummary);
                const citation = [
                  item.journal ?? "",
                  item.year ? String(item.year) : "",
                  item.doi ? item.doi : "",
                  item.pmcid ? item.pmcid : "",
                ]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <li key={item.normalizedId} className={styles.resultCard}>
                    <div className={styles.resultTop}>
                      <span className={styles.resultQuery}>{item.query}</span>
                      <span className={`${styles.badge} ${badge.className}`}>
                        {badge.label}
                      </span>
                    </div>

                    {item.title && (
                      <h3 className={styles.resultTitle}>
                        {item.paperUrl ? (
                          <a href={item.paperUrl}>{item.title}</a>
                        ) : (
                          item.title
                        )}
                      </h3>
                    )}

                    {citation && (
                      <div className={styles.resultMeta}>{citation}</div>
                    )}

                    {item.sources.length > 0 && (
                      <div className={styles.pillRow}>
                        {item.sources.map((src) => {
                          const isExcluded =
                            lookupResult.excludeSource === src;
                          return (
                            <span
                              key={src}
                              className={
                                isExcluded
                                  ? `${styles.sourcePill} ${styles.sourcePillExcluded}`
                                  : styles.sourcePill
                              }
                            >
                              {src}
                              {isExcluded ? " (excluded)" : ""}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    <p className={styles.resultNote}>{item.note}</p>

                    {(item.paperUrl ||
                      item.pubbugRecheck ||
                      item.pubbugCases.length > 0 ||
                      item.links.length > 0) && (
                      <div className={styles.resultLinks}>
                        {item.paperUrl && (
                          <a href={item.paperUrl}>PubBug paper record</a>
                        )}
                        {item.pubbugRecheck && (
                          <a href={item.pubbugRecheck.url}>
                            PubBug recheck: {item.pubbugRecheck.title}
                          </a>
                        )}
                        {item.pubbugCases.map((entry) => (
                          <a key={entry.caseId} href={entry.url}>
                            Case {entry.caseId}
                          </a>
                        ))}
                        {item.links.slice(0, 3).map((link) => (
                          <a key={link.url + link.source} href={link.url}>
                            {link.source}{" "}
                            <ArrowUpRight size={13} aria-hidden="true" />
                          </a>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      <div
        id="workbench-panel-validate"
        role="tabpanel"
        aria-labelledby="workbench-tab-validate"
        hidden={activeTab !== "validate"}
        className={styles.panel}
      >
        <div className={styles.panelHead}>
          <div>
            <h2>Validate &amp; benchmark an audit feed</h2>
            <p>
              Dry-run a <code>pubbug.audit-feed.v1</code> JSON or NDJSON link
              feed against the central index. Nothing is stored on PubBug.
            </p>
          </div>
          <button
            type="button"
            className={styles.sampleBtn}
            onClick={() => {
              setFeedInput(SAMPLE_FEED);
              setFeedError("");
            }}
          >
            Load sample feed
          </button>
        </div>

        <form
          className={styles.panel}
          onSubmit={(event) => {
            event.preventDefault();
            void runFeedValidation();
          }}
        >
          <div className={styles.fieldGroup}>
            <label htmlFor="audit-feed-input" className={styles.fieldLabel}>
              Audit feed payload (JSON object, JSON array, or NDJSON lines)
            </label>
            <textarea
              id="audit-feed-input"
              className={styles.textarea}
              rows={9}
              placeholder='{"schema":"pubbug.audit-feed.v1","source":"My Auditor","items":[{"doi":"10.1038/s41467-024-55782-x","topic":"rng","url":"https://example.org/report/1"}]}'
              value={feedInput}
              onChange={(event) => setFeedInput(event.target.value)}
            />
          </div>

          <div className={styles.formRow}>
            <button
              type="submit"
              className={styles.submitBtn}
              disabled={feedBusy}
            >
              {feedBusy ? "Validating…" : "Validate & benchmark feed"}
            </button>
          </div>
        </form>

        {feedError && (
          <div className={styles.errorBox} role="alert">
            {feedError}
          </div>
        )}

        {feedResult && (
          <div className={styles.resultSection} aria-live="polite">
            <div
              className={`${styles.statusBanner} ${
                feedResult.valid
                  ? styles.statusBannerValid
                  : styles.statusBannerInvalid
              }`}
            >
              <strong>
                {feedResult.valid
                  ? "Valid pubbug.audit-feed.v1 feed"
                  : "Feed has validation issues"}
              </strong>
              <span>
                {[
                  feedResult.source ?? "Unnamed source",
                  feedResult.license ?? "",
                  feedResult.generatedAt ?? "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>

            <div className={styles.statPills}>
              <div className={styles.statPill}>
                <span className={styles.statPillLabel}>Novelty rate</span>
                <strong className={styles.statPillValue}>
                  {feedResult.summary.noveltyPct.toFixed(1)}%
                </strong>
                <span className={styles.statPillSub}>
                  {formatNumber(feedResult.summary.newPapersNotInIndex)} new ·{" "}
                  {formatNumber(feedResult.summary.overlappingPapersInIndex)}{" "}
                  already indexed
                </span>
              </div>
              <div className={styles.statPill}>
                <span className={styles.statPillLabel}>Valid items</span>
                <strong className={styles.statPillValue}>
                  {formatNumber(feedResult.summary.validItems)} /{" "}
                  {formatNumber(feedResult.summary.totalItems)}
                </strong>
                <span className={styles.statPillSub}>
                  {formatNumber(feedResult.summary.duplicateItems)} duplicate ·{" "}
                  {formatNumber(feedResult.summary.invalidItems)} invalid
                </span>
              </div>
              <div className={styles.statPill}>
                <span className={styles.statPillLabel}>Unique papers</span>
                <strong className={styles.statPillValue}>
                  {formatNumber(feedResult.summary.uniquePapers)}
                </strong>
                <span className={styles.statPillSub}>
                  {formatNumber(feedResult.summary.pubbugRecheckedOverlap)}{" "}
                  PubBug rechecked ·{" "}
                  {formatNumber(feedResult.summary.pubbugCaseOverlap)} cases
                </span>
              </div>
            </div>

            {feedResult.issues.length > 0 && (
              <div className={styles.subBlock}>
                <h3>Validation issues ({feedResult.issues.length})</h3>
                <ul className={styles.issueList}>
                  {feedResult.issues.map((issue, idx) => (
                    <li
                      key={String(issue.index) + issue.field + String(idx)}
                      className={styles.issueRow}
                    >
                      <span className={styles.issueLoc}>
                        {issue.index >= 0
                          ? "Item #" + (issue.index + 1)
                          : "Payload"}{" "}
                        · {issue.field}
                      </span>
                      <span>{issue.message}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {feedResult.overlapByExistingSource.length > 0 && (
              <div className={styles.subBlock}>
                <h3>Overlap with existing indexed auditors</h3>
                <ul className={styles.overlapList}>
                  {feedResult.overlapByExistingSource.map((entry) => (
                    <li key={entry.source} className={styles.overlapRow}>
                      <span>{entry.source}</span>
                      <strong>
                        {formatNumber(entry.sharedPapers)} shared{" "}
                        {entry.sharedPapers === 1 ? "paper" : "papers"}
                      </strong>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {feedResult.sampleNormalizedLinks.length > 0 && (
              <div className={styles.subBlock}>
                <h3>Normalized link preview</h3>
                <ul className={styles.resultsList}>
                  {feedResult.sampleNormalizedLinks.map((item) => (
                    <li
                      key={item.identifier + item.url}
                      className={styles.resultCard}
                    >
                      <div className={styles.resultTop}>
                        <span className={styles.resultQuery}>
                          {item.identifier}
                        </span>
                        <span
                          className={`${styles.badge} ${
                            item.alreadyInCentralIndex
                              ? styles.badgeConsensus
                              : styles.badgeRecheck
                          }`}
                        >
                          {item.alreadyInCentralIndex
                            ? "Already in central index"
                            : "New to central index"}
                        </span>
                      </div>
                      <div className={styles.resultMeta}>
                        {item.source} · topic: {item.topic} · {item.detail}
                      </div>
                      {item.existingSources.length > 0 && (
                        <div className={styles.pillRow}>
                          {item.existingSources.map((src) => (
                            <span key={src} className={styles.sourcePill}>
                              {src}
                            </span>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className={styles.scopeSmall}>{feedResult.submissionNote}</p>
          </div>
        )}
      </div>
    </section>
  );
}
