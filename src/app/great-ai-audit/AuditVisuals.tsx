"use client";

import {
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Download, SlidersHorizontal, X } from "lucide-react";
import type {
  PairwiseOverlapEntry,
  SourceComplementarityEntry,
} from "@/lib/central-index";
import type {
  GreatAiAuditData,
  RecheckDossier,
  RecheckOutcomeKind,
  SeedControlCase,
  ShoulderCorrelationRow,
  SourceSummary,
  TopicSummary,
} from "@/lib/great-ai-audit-types";
import styles from "./audit.module.css";

const numberFormatter = new Intl.NumberFormat("en");
const formatNumber = (value: number) => numberFormatter.format(value);

function formatSigned(value: number): string {
  const fixed = Math.abs(value).toFixed(2);
  return value < 0 ? "\u2212" + fixed : "+" + fixed;
}

function formatDelta(value: number): string {
  return Math.abs(value).toFixed(2);
}

function clampPct(value: number, min = 0): number {
  return Math.max(min, Math.min(100, value));
}

function corrToPct(value: number): number {
  const clamped = Math.max(-1, Math.min(1, value));
  return ((clamped + 1) / 2) * 100;
}

function badgeToneClass(kind: RecheckOutcomeKind): string {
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

const SEED_SEGMENTS = 24;

function SeedMatchStrip({
  count,
  total,
  tone,
}: {
  count: number;
  total: number;
  tone: "match" | "control";
}) {
  const ratio = total > 0 ? Math.max(0, Math.min(1, count / total)) : 0;
  const filledFull =
    count === total
      ? SEED_SEGMENTS
      : count <= 0
        ? 0
        : Math.floor(ratio * SEED_SEGMENTS);
  const hasEdgeMiss =
    tone === "match" && count > 0 && count < total && filledFull >= SEED_SEGMENTS - 1;
  const tracePx =
    tone === "control" && count > 0 && filledFull === 0
      ? Math.max(2, Math.min(7.5, Math.round(ratio * SEED_SEGMENTS * 7.5 * 10) / 10))
      : 0;

  return (
    <svg
      className={styles.seedStripSvg}
      viewBox="0 0 240 10"
      width="240"
      height="10"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {Array.from({ length: SEED_SEGMENTS }, (_, idx) => {
        const x = idx * 10 + 0.5;
        if (tone === "match") {
          if (hasEdgeMiss && idx === SEED_SEGMENTS - 1) {
            return (
              <g key={idx}>
                <rect
                  x={x}
                  y={0.5}
                  width={5.6}
                  height={9}
                  rx={1.5}
                  className={styles.seedCellMatch}
                />
                <rect
                  x={x + 6}
                  y={0.5}
                  width={1.6}
                  height={9}
                  rx={0.8}
                  className={styles.seedCellMiss}
                />
              </g>
            );
          }
          const matched = idx < filledFull || (count > 0 && filledFull === 0 && idx === 0);
          return (
            <rect
              key={idx}
              x={x}
              y={0.5}
              width={7.6}
              height={9}
              rx={1.6}
              className={matched ? styles.seedCellMatch : styles.seedCellEmpty}
            />
          );
        }

        if (idx < filledFull) {
          return (
            <rect
              key={idx}
              x={x}
              y={0.5}
              width={7.6}
              height={9}
              rx={1.6}
              className={styles.seedCellControl}
            />
          );
        }

        if (idx === 0 && tracePx > 0) {
          return (
            <g key={idx}>
              <rect
                x={x}
                y={0.5}
                width={7.6}
                height={9}
                rx={1.6}
                className={styles.seedCellEmpty}
              />
              <rect
                x={x}
                y={0.5}
                width={tracePx}
                height={9}
                rx={1.1}
                className={styles.seedCellControl}
              />
            </g>
          );
        }

        return (
          <rect
            key={idx}
            x={x}
            y={0.5}
            width={7.6}
            height={9}
            rx={1.6}
            className={styles.seedCellEmpty}
          />
        );
      })}
    </svg>
  );
}

export type VisualProofPanelProps = {
  correlations: ShoulderCorrelationRow[];
  seedControls: SeedControlCase[];
};

const proofModes = ["correlations", "seeds"] as const;
type ProofMode = (typeof proofModes)[number];
type SeedViewMode = "compare" | "control";

export function VisualProofPanel({
  correlations,
  seedControls,
}: VisualProofPanelProps) {
  const [mode, setMode] = useState<ProofMode>("correlations");
  const [sortBy, setSortBy] = useState<"gap" | "order">("gap");
  const [seedView, setSeedView] = useState<SeedViewMode>("compare");
  const [selectedId, setSelectedId] = useState<string>(
    correlations[0]?.id ?? "",
  );
  const tabRefs = useRef<Record<ProofMode, HTMLButtonElement | null>>({
    correlations: null,
    seeds: null,
  });

  const seedTotals = useMemo(() => {
    let matched = 0;
    let control = 0;
    let total = 0;
    for (const item of seedControls) {
      matched += item.matchedCount;
      control += item.controlCount;
      total += item.totalCount;
    }
    return { matched, control, total };
  }, [seedControls]);

  const sortedCorrelations = useMemo(() => {
    if (sortBy === "order") return correlations;
    return correlations.toSorted(
      (a, b) => Math.abs(b.gap) - Math.abs(a.gap),
    );
  }, [correlations, sortBy]);

  const activeRow =
    sortedCorrelations.find((row) => row.id === selectedId) ??
    sortedCorrelations[0];

  const handleModeKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let nextIndex = -1;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % proofModes.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + proofModes.length) % proofModes.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = proofModes.length - 1;
    }
    if (nextIndex === -1) return;
    event.preventDefault();
    const nextMode = proofModes[nextIndex];
    if (!nextMode) return;
    setMode(nextMode);
    tabRefs.current[nextMode]?.focus();
  };

  const sameSign =
    activeRow !== undefined &&
    ((activeRow.reported >= 0 && activeRow.workbook >= 0) ||
      (activeRow.reported <= 0 && activeRow.workbook <= 0));

  return (
    <div className={styles.proofWrap}>
      <div
        className={styles.segTabs}
        role="tablist"
        aria-label="Visual proof examples"
      >
        <button
          ref={(el) => {
            tabRefs.current.correlations = el;
          }}
          id="proof-tab-correlations"
          type="button"
          role="tab"
          className={styles.segTab}
          aria-selected={mode === "correlations"}
          aria-controls="proof-panel-correlations"
          tabIndex={mode === "correlations" ? 0 : -1}
          onClick={() => setMode("correlations")}
          onKeyDown={(event) => handleModeKeyDown(event, 0)}
        >
          Reported vs. raw correlations ({correlations.length} pairs)
        </button>
        <button
          ref={(el) => {
            tabRefs.current.seeds = el;
          }}
          id="proof-tab-seeds"
          type="button"
          role="tab"
          className={styles.segTab}
          aria-selected={mode === "seeds"}
          aria-controls="proof-panel-seeds"
          tabIndex={mode === "seeds" ? 0 : -1}
          onClick={() => setMode("seeds")}
          onKeyDown={(event) => handleModeKeyDown(event, 1)}
        >
          Random seed vs. shifted control ({seedControls.length} papers)
        </button>
      </div>

      <div
        id="proof-panel-correlations"
        role="tabpanel"
        aria-labelledby="proof-tab-correlations"
        hidden={mode !== "correlations"}
        className={styles.proofPanel}
      >
        <div className={styles.proofToolbar}>
          <div className={styles.proofLegend}>
            <span className={styles.legendItem}>
              <span className={styles.legendDotAmber} aria-hidden="true" />
              Published Figure 1
            </span>
            <span className={styles.legendItem}>
              <span className={styles.legendDotGreen} aria-hidden="true" />
              Raw workbook (110 rows)
            </span>
          </div>

          <div
            className={styles.miniToggle}
            role="group"
            aria-label="Sort correlation pairs"
          >
            <button
              type="button"
              className={styles.miniToggleBtn}
              aria-pressed={sortBy === "gap"}
              onClick={() => setSortBy("gap")}
            >
              Largest gap first
            </button>
            <button
              type="button"
              className={styles.miniToggleBtn}
              aria-pressed={sortBy === "order"}
              onClick={() => setSortBy("order")}
            >
              Paper figure order
            </button>
          </div>
        </div>

        {activeRow !== undefined && (
          <div className={styles.proofReadout} aria-live="polite">
            <strong className={styles.readoutTitle}>{activeRow.pair}</strong>
            <dl className={styles.readoutStats}>
              <div className={styles.readoutStat}>
                <dt>Figure 1 r</dt>
                <dd>{formatSigned(activeRow.reported)}</dd>
              </div>
              <div className={styles.readoutStat}>
                <dt>Raw workbook r</dt>
                <dd>{formatSigned(activeRow.workbook)}</dd>
              </div>
              <div className={styles.readoutStat}>
                <dt>Rounded-integer r</dt>
                <dd>{formatSigned(activeRow.rounded)}</dd>
              </div>
              <div className={styles.readoutStat}>
                <dt>Gap &amp; direction</dt>
                <dd>
                  {"\u0394"} {formatDelta(activeRow.gap)} ·{" "}
                  {sameSign ? "Same sign" : "Sign changes"}
                </dd>
              </div>
            </dl>
          </div>
        )}

        <div className={styles.dumbbellAxis} aria-hidden="true">
          <span className={styles.dumbbellAxisLabel}>Pair</span>
          <span className={styles.dumbbellAxisScale}>
            <span>{"\u2212"}1.0</span>
            <span>0</span>
            <span>+1.0</span>
          </span>
          <span className={styles.dumbbellAxisValues}>
            Published {"\u2192"} Raw · {"\u0394"}
          </span>
        </div>

        <ul className={styles.dumbbellList}>
          {sortedCorrelations.map((row) => {
            const pRep = corrToPct(row.reported);
            const pWork = corrToPct(row.workbook);
            const spanStart = Math.min(pRep, pWork);
            const spanWidth = Math.abs(pRep - pWork);
            const isSelected = activeRow?.id === row.id;

            return (
              <li key={row.id}>
              <button
                type="button"
                className={styles.dumbbellRow}
                data-selected={isSelected ? "true" : undefined}
                aria-pressed={isSelected}
                onClick={() => setSelectedId(row.id)}
              >
                <span className={styles.dumbbellLabel}>{row.pair}</span>
                <span className={styles.dumbbellPlot} aria-hidden="true">
                  <span className={styles.dumbbellInner}>
                    <span className={styles.dumbbellTrackLine} />
                    <span className={styles.dumbbellZeroLine} />
                    <span
                      className={styles.dumbbellSpanLine}
                      style={{
                        left: spanStart.toFixed(2) + "%",
                        width: spanWidth.toFixed(2) + "%",
                      }}
                    />
                    <span
                      className={styles.dumbbellDotAmber}
                      style={{ left: pRep.toFixed(2) + "%" }}
                    />
                    <span
                      className={styles.dumbbellDotGreen}
                      style={{ left: pWork.toFixed(2) + "%" }}
                    />
                  </span>
                </span>
                <span className={styles.dumbbellValues}>
                  {formatSigned(row.reported)} {"\u2192"}{" "}
                  {formatSigned(row.workbook)} · {"\u0394"}{" "}
                  {formatDelta(row.gap)}
                </span>
              </button>
              </li>
            );
          })}
        </ul>

        <div className={styles.proofFooter}>
          <p className={styles.proofCaption}>
            All {correlations.length} correlations in Figure 1 shift when
            recomputed from the 110-row supplementary workbook, though every
            pair keeps the same sign.
          </p>
          <div className={styles.proofLinks}>
            <a
              className={styles.proofLink}
              href="/investigations/rechecks#shoulder"
            >
              Full rotator cuff recheck
            </a>
            <a
              className={styles.proofLink}
              href="/shoulder-correlations.csv"
              download
            >
              <Download size={14} aria-hidden="true" /> Download CSV
            </a>
            <a
              className={styles.proofLink}
              href="/recheck-shoulder.py"
              download
            >
              <Download size={14} aria-hidden="true" /> Python script
            </a>
          </div>
        </div>
      </div>

      <div
        id="proof-panel-seeds"
        role="tabpanel"
        aria-labelledby="proof-tab-seeds"
        hidden={mode !== "seeds"}
        className={styles.proofPanel}
        data-seed-view={seedView}
      >
        <div className={styles.proofToolbar}>
          <div className={styles.proofLegend}>
            <span className={styles.legendItem}>
              <span className={styles.legendDotGreen} aria-hidden="true" />
              Reported seed ({formatNumber(seedTotals.matched)} /{" "}
              {formatNumber(seedTotals.total)})
            </span>
            <span className={styles.legendItem}>
              <span className={styles.legendDotAmber} aria-hidden="true" />
              Control shift ({formatNumber(seedTotals.control)} /{" "}
              {formatNumber(seedTotals.total)})
            </span>
          </div>

          <div
            className={styles.miniToggle}
            role="group"
            aria-label="Seed comparison view"
          >
            <button
              type="button"
              className={styles.miniToggleBtn}
              aria-pressed={seedView === "compare"}
              onClick={() => setSeedView("compare")}
            >
              Compare both
            </button>
            <button
              type="button"
              className={styles.miniToggleBtn}
              aria-pressed={seedView === "control"}
              onClick={() => setSeedView("control")}
            >
              Highlight control drop
            </button>
          </div>
        </div>

        <div className={styles.seedGrid}>
          {seedControls.map((item) => {
            const isBlacklightLive =
              item.id === "PMC13166171" ||
              item.label.includes("PMC13166171") ||
              item.paper.includes("PMC13166171") ||
              item.doi.includes("PMC13166171") ||
              item.recheckUrl.includes("PMC13166171");

            return (
              <article
                key={item.id}
                className={styles.seedCard}
                data-focus-control={seedView === "control" ? "true" : undefined}
              >
                <div className={styles.seedHeader}>
                  <span className={styles.seedCitation}>{item.paper}</span>
                  <span className={styles.seedDoi}>{item.doi}</span>
                </div>

                <h3 className={styles.seedTitle}>{item.label}</h3>

                <div className={styles.seedScoreboard}>
                  <div className={styles.seedScoreCol} data-kind="match">
                    <span className={styles.seedScoreRole}>Reported seed</span>
                    <strong className={styles.seedScoreNumMatch}>
                      {formatNumber(item.matchedCount)} /{" "}
                      {formatNumber(item.totalCount)}
                    </strong>
                    <span className={styles.seedScoreSub}>
                      {item.matchedLabel}
                    </span>
                  </div>

                  <div className={styles.seedScoreCol} data-kind="control">
                    <span className={styles.seedScoreRole}>Control</span>
                    <strong className={styles.seedScoreNumControl}>
                      {formatNumber(item.controlCount)} /{" "}
                      {formatNumber(item.totalCount)}
                    </strong>
                    <span className={styles.seedScoreSub}>
                      {item.controlLabel}
                    </span>
                  </div>
                </div>

                <div className={styles.seedStrips}>
                  <div className={styles.seedStripRow}>
                    <span className={styles.seedStripLabel}>Seed</span>
                    <SeedMatchStrip
                      count={item.matchedCount}
                      total={item.totalCount}
                      tone="match"
                    />
                  </div>
                  <div className={styles.seedStripRow}>
                    <span className={styles.seedStripLabel}>Control</span>
                    <SeedMatchStrip
                      count={item.controlCount}
                      total={item.totalCount}
                      tone="control"
                    />
                  </div>
                </div>

                <dl className={styles.seedSpec}>
                  <div className={styles.seedSpecRow}>
                    <dt>Generator</dt>
                    <dd>
                      <code>{item.generator}</code>
                    </dd>
                  </div>
                  <div className={styles.seedSpecRow}>
                    <dt>Tolerance</dt>
                    <dd>{item.tolerance}</dd>
                  </div>
                </dl>

                <p className={styles.seedNote}>{item.note}</p>

                <div className={styles.cardLinks}>
                  <a className={styles.cardLink} href={item.recheckUrl}>
                    Read recheck
                  </a>
                  <a
                    className={styles.cardLink}
                    href={item.scriptUrl}
                    download
                  >
                    <Download size={14} aria-hidden="true" /> Python script
                  </a>
                  {isBlacklightLive && (
                    <a
                      className={styles.cardLink}
                      href="/investigations/blacklight#PMC13166171"
                    >
                      Browser check
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        <div className={styles.proofFooter}>
          <p className={styles.proofCaption}>
            Each check tests the reported seed against a shifted row or
            neighboring seed at the same tolerance. Control matches drop near
            zero in all four papers, though original instrument logs remain
            necessary to establish provenance.
          </p>
          <div className={styles.proofLinks}>
            <a className={styles.proofLink} href="/investigations/rechecks">
              All recheck walkthroughs
            </a>
            <a className={styles.proofLink} href="/recheck-reports.py" download>
              <Download size={14} aria-hidden="true" /> recheck-reports.py
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

export type RecheckLedgerProps = {
  rechecks: RecheckDossier[];
};

type RecheckFilter = "all" | "rng" | "mismatch" | "nuanced";

export function RecheckLedger({ rechecks }: RecheckLedgerProps) {
  const [filter, setFilter] = useState<RecheckFilter>("all");
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const filterInputRef = useRef<HTMLInputElement | null>(null);

  const counts = useMemo(() => {
    let rng = 0;
    let mismatch = 0;
    let nuanced = 0;
    for (const item of rechecks) {
      if (item.outcomeKind === "rng" || item.outcomeKind === "both") rng += 1;
      if (item.outcomeKind === "mismatch" || item.outcomeKind === "both")
        mismatch += 1;
      if (item.outcomeKind === "nuanced") nuanced += 1;
    }
    return { all: rechecks.length, rng, mismatch, nuanced };
  }, [rechecks]);

  const normalizedQuery = query.trim().toLowerCase();
  const isFiltered = filter !== "all" || normalizedQuery.length > 0;

  const visibleRechecks = useMemo(() => {
    const filtered = rechecks.filter((item) => {
      if (
        filter === "rng" &&
        item.outcomeKind !== "rng" &&
        item.outcomeKind !== "both"
      ) {
        return false;
      }
      if (
        filter === "mismatch" &&
        item.outcomeKind !== "mismatch" &&
        item.outcomeKind !== "both"
      ) {
        return false;
      }
      if (filter === "nuanced" && item.outcomeKind !== "nuanced") {
        return false;
      }
      if (!normalizedQuery) return true;
      const haystack = [
        item.title,
        item.domain,
        item.journal,
        String(item.year),
        item.doi,
        item.id,
        item.outcomeLabel,
        item.summary,
        item.openQuestion,
        ...item.sourceAuditors,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
    if (isFiltered) return filtered;
    return filtered.toSorted(
      (a, b) => Number(Boolean(a.featured)) - Number(Boolean(b.featured)),
    );
  }, [filter, isFiltered, normalizedQuery, rechecks]);

  const filterButtons: ReadonlyArray<{
    id: RecheckFilter;
    label: string;
    count: number;
  }> = [
    { id: "all", label: "All", count: counts.all },
    { id: "rng", label: "Generator reproduced", count: counts.rng },
    { id: "mismatch", label: "Table or math gap", count: counts.mismatch },
    { id: "nuanced", label: "Mixed result", count: counts.nuanced },
  ];

  const displayedWhenCollapsed =
    !showAll && !isFiltered && visibleRechecks.length > 6
      ? 6
      : visibleRechecks.length;

  return (
    <div className={styles.ledgerWrap}>
      <div className={styles.ledgerControls}>
        <div
          className={styles.filterPills}
          role="group"
          aria-label="Filter rechecks by outcome"
        >
          {filterButtons.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={styles.filterPill}
              aria-pressed={filter === opt.id}
              onClick={() => setFilter(opt.id)}
            >
              {opt.label} ({opt.count})
            </button>
          ))}
        </div>

        <div className={styles.ledgerSearch}>
          <SlidersHorizontal
            size={16}
            aria-hidden="true"
            className={styles.ledgerSearchIcon}
          />
          <input
            ref={filterInputRef}
            type="search"
            className={styles.ledgerSearchInput}
            aria-label={"Filter the " + rechecks.length + " rechecks"}
            placeholder="Filter by topic, journal or DOI"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
          {query.length > 0 && (
            <button
              type="button"
              className={styles.clearInputBtn}
              aria-label="Clear filter"
              onClick={() => {
                setQuery("");
                filterInputRef.current?.focus();
              }}
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className={styles.ledgerMeta} role="status" aria-live="polite">
        {displayedWhenCollapsed < visibleRechecks.length ? (
          <>
            <span className={styles.jsOnly}>
              Showing {displayedWhenCollapsed} of {rechecks.length} rechecks
            </span>
            <span className={styles.noJsOnly}>
              Showing {visibleRechecks.length} of {rechecks.length} rechecks
            </span>
          </>
        ) : (
          <>
            Showing {visibleRechecks.length} of {rechecks.length} rechecks
          </>
        )}
      </div>

      {visibleRechecks.length === 0 ? (
        <div className={styles.ledgerEmpty}>
          <p>No independent rechecks matched your filter.</p>
          <button
            type="button"
            className={styles.resetFilterBtn}
            onClick={() => {
              setFilter("all");
              setQuery("");
            }}
          >
            Reset filters
          </button>
        </div>
      ) : (
        <>
          <div className={styles.ledgerGrid}>
            {visibleRechecks.map((item, index) => {
              const collapsed = !showAll && !isFiltered && index >= 6;
              const badgeClasses = [
                styles.badge,
                badgeToneClass(item.outcomeKind),
              ]
                .filter(Boolean)
                .join(" ");
              const publication = [
                item.journal,
                item.year ? String(item.year) : "",
              ]
                .filter(Boolean)
                .join(" · ");

              return (
                <article
                  key={item.id}
                  id={"recheck-" + item.id}
                  className={styles.ledgerCard}
                  data-collapsed={collapsed ? "true" : undefined}
                >
                  <div className={styles.ledgerCardHead}>
                    <span className={styles.ledgerDomain}>{item.domain}</span>
                    <span className={badgeClasses}>{item.outcomeLabel}</span>
                  </div>
                  {publication && (
                    <div className={styles.ledgerJournal}>{publication}</div>
                  )}
                  <h3 className={styles.ledgerTitle}>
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

                  <details className={styles.ledgerDetails}>
                    <summary>Calculation notes</summary>
                    <p className={styles.ledgerSummary}>{item.summary}</p>
                    <p className={styles.ledgerOpenQuestion}>
                      <strong>What could settle it:</strong> {item.openQuestion}
                    </p>
                  </details>

                  <div className={styles.cardLinks}>
                    <a className={styles.cardLink} href={item.recheckUrl}>
                      Read recheck
                    </a>
                    <a className={styles.cardLink} href={item.paperUrl}>
                      Paper and reports
                    </a>
                    {item.scriptUrl && (
                      <a
                        className={styles.cardLink}
                        href={item.scriptUrl}
                        download
                      >
                        <Download size={14} aria-hidden="true" /> Python script
                      </a>
                    )}
                    {item.csvUrl && (
                      <a
                        className={styles.cardLink}
                        href={item.csvUrl}
                        download
                      >
                        <Download size={14} aria-hidden="true" /> CSV
                      </a>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {!isFiltered && visibleRechecks.length > 6 && (
            <div className={styles.showMoreWrap}>
              <button
                type="button"
                className={styles.showMoreBtn}
                aria-expanded={showAll}
                onClick={() => setShowAll((prev) => !prev)}
              >
                {showAll
                  ? "Show fewer rechecks"
                  : "Show all " + visibleRechecks.length + " rechecks"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export type AuditLandscapeProps = {
  topics: TopicSummary[];
  sources: SourceSummary[];
  journals: GreatAiAuditData["journals"];
  years: GreatAiAuditData["years"];
  overlaps: GreatAiAuditData["overlaps"];
  totalPapers: number;
  singleSourceCount?: number;
  twoSourceCount?: number;
  threeSourceCount?: number;
  fourSourceCount?: number;
  multiSourceCount?: number;
  sourceComplementarity?: SourceComplementarityEntry[] | undefined;
  pairwiseOverlaps?: PairwiseOverlapEntry[] | undefined;
};

const landscapeTabs = ["topics", "sources", "journals", "years", "overlaps"] as const;
type LandscapeTab = (typeof landscapeTabs)[number];

export function AuditLandscape({
  topics,
  sources,
  journals,
  years,
  overlaps,
  totalPapers,
  singleSourceCount,
  twoSourceCount,
  threeSourceCount,
  fourSourceCount,
  multiSourceCount,
  sourceComplementarity,
  pairwiseOverlaps,
}: AuditLandscapeProps) {
  const [activeTab, setActiveTab] = useState<LandscapeTab>("topics");
  const [focusedYear, setFocusedYear] = useState<number>(years.peakYear);
  const tabRefs = useRef<Record<LandscapeTab, HTMLButtonElement | null>>({
    topics: null,
    sources: null,
    journals: null,
    years: null,
    overlaps: null,
  });

  const chronologicalYears = useMemo(
    () => years.recent.toSorted((a, b) => a.year - b.year),
    [years.recent],
  );
  const activeYearBucket =
    chronologicalYears.find((bucket) => bucket.year === focusedYear) ??
    chronologicalYears.find((bucket) => bucket.year === years.peakYear) ??
    chronologicalYears[chronologicalYears.length - 1];

  const firstYear = chronologicalYears[0]?.year ?? 2010;
  const lastYear =
    chronologicalYears[chronologicalYears.length - 1]?.year ?? 2026;
  const yearRangeLabel = String(firstYear) + "\u2013" + String(lastYear);

  const maxTopic = Math.max(1, ...topics.map((topic) => topic.papers));
  const maxSource = Math.max(1, ...sources.map((source) => source.papers));
  const maxJournal = Math.max(1, ...journals.top.map((journal) => journal.papers));

  const fourCount = fourSourceCount ?? overlaps.fourSourcePapers.length;
  const threeCount = threeSourceCount ?? 0;
  const twoCount = twoSourceCount ?? 0;
  const multiCount = multiSourceCount ?? twoCount + threeCount + fourCount;
  const singleCount = singleSourceCount ?? Math.max(0, totalPapers - multiCount);

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let nextIndex = -1;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % landscapeTabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + landscapeTabs.length) % landscapeTabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = landscapeTabs.length - 1;
    }
    if (nextIndex === -1) return;
    event.preventDefault();
    const nextTab = landscapeTabs[nextIndex];
    if (!nextTab) return;
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  const tabMeta: ReadonlyArray<{
    id: LandscapeTab;
    label: string;
    detail: string;
  }> = [
    { id: "topics", label: "Issue types", detail: String(topics.length) },
    { id: "sources", label: "Audit sources", detail: String(sources.length) },
    {
      id: "journals",
      label: "By journal",
      detail: "Top " + String(journals.top.length),
    },
    { id: "years", label: "By year", detail: yearRangeLabel },
    {
      id: "overlaps",
      label: "Multi-source overlap",
      detail: overlaps.fourSourcePapers.length + " four-source",
    },
  ];

  const overlapSteps = [
    {
      label: "1 source",
      count: singleCount,
      share:
        totalPapers > 0
          ? ((singleCount / totalPapers) * 100).toFixed(1) + "%"
          : "0.0%",
    },
    {
      label: "2 sources",
      count: twoCount,
      share:
        totalPapers > 0
          ? ((twoCount / totalPapers) * 100).toFixed(1) + "%"
          : "0.0%",
    },
    {
      label: "3 sources",
      count: threeCount,
      share:
        totalPapers > 0
          ? ((threeCount / totalPapers) * 100).toFixed(1) + "%"
          : "0.0%",
    },
    {
      label: "4 sources",
      count: fourCount,
      share:
        totalPapers > 0
          ? ((fourCount / totalPapers) * 100).toFixed(2) + "%"
          : "0.00%",
    },
  ];

  return (
    <div className={styles.landscapeWrap}>
      <div
        className={styles.segTabs}
        role="tablist"
        aria-label="Explore the audit directory"
      >
        {tabMeta.map((tab, index) => (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[tab.id] = el;
            }}
            id={"landscape-tab-" + tab.id}
            type="button"
            role="tab"
            className={styles.segTab}
            aria-selected={activeTab === tab.id}
            aria-controls={"landscape-panel-" + tab.id}
            tabIndex={activeTab === tab.id ? 0 : -1}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
          >
            <span>{tab.label}</span>
            <span className={styles.tabCount}>{tab.detail}</span>
          </button>
        ))}
      </div>

      <div
        id="landscape-panel-topics"
        role="tabpanel"
        aria-labelledby="landscape-tab-topics"
        hidden={activeTab !== "topics"}
        className={styles.landscapePanel}
      >
        <ul className={styles.barList}>
          {topics.map((topic) => {
            const widthPct = clampPct((topic.papers / maxTopic) * 100, 2);
            return (
              <li key={topic.key} className={styles.barItem}>
                <a
                  className={styles.barRow}
                  href={topic.href}
                  aria-label={
                    topic.label +
                    ": " +
                    formatNumber(topic.papers) +
                    " papers (" +
                    topic.sharePct.toFixed(1) +
                    "%)"
                  }
                >
                  <div className={styles.barHead}>
                    <div className={styles.barTitleWrap}>
                      <span className={styles.barTitle}>{topic.label}</span>
                      <span className={styles.barBlurb}>{topic.blurb}</span>
                    </div>
                    <div className={styles.barMeta}>
                      <strong className={styles.barCount}>
                        {formatNumber(topic.papers)}
                      </strong>
                      <span className={styles.barShare}>
                        {topic.sharePct.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                  <div className={styles.barTrack} aria-hidden="true">
                    <div
                      className={styles.barFill}
                      style={{ width: widthPct.toFixed(1) + "%" }}
                    />
                  </div>
                </a>
              </li>
            );
          })}
        </ul>
        <p className={styles.landscapeNote}>
          A paper can appear under more than one issue type when external
          reports raise distinct concerns on the same article.
        </p>
      </div>

      <div
        id="landscape-panel-sources"
        role="tabpanel"
        aria-labelledby="landscape-tab-sources"
        hidden={activeTab !== "sources"}
        className={styles.landscapePanel}
      >
        <ul className={styles.barList}>
          {sources.map((source) => {
            const widthPct = clampPct((source.papers / maxSource) * 100, 2);
            return (
              <li key={source.name} className={styles.barItem}>
                <a
                  className={styles.barRow}
                  href={source.href}
                  aria-label={
                    source.name +
                    ": " +
                    formatNumber(source.papers) +
                    " papers, " +
                    formatNumber(source.links) +
                    " report links"
                  }
                >
                  <div className={styles.barHead}>
                    <div className={styles.barTitleWrap}>
                      <span className={styles.barTitle}>{source.name}</span>
                      <span className={styles.barBlurb}>{source.focus}</span>
                    </div>
                    <div className={styles.barMeta}>
                      <strong className={styles.barCount}>
                        {formatNumber(source.papers)} papers
                      </strong>
                      <span className={styles.barShare}>
                        {source.links !== source.papers
                          ? formatNumber(source.links) + " report links"
                          : source.sharePct.toFixed(1) + "%"}
                      </span>
                    </div>
                  </div>
                  <div className={styles.barTrack} aria-hidden="true">
                    <div
                      className={styles.barFill}
                      style={{ width: widthPct.toFixed(1) + "%" }}
                    />
                  </div>
                </a>
              </li>
            );
          })}
        </ul>
      </div>

      <div
        id="landscape-panel-journals"
        role="tabpanel"
        aria-labelledby="landscape-tab-journals"
        hidden={activeTab !== "journals"}
        className={styles.landscapePanel}
      >
        <div className={styles.journalCallout}>
          <strong>Why open-data journals lead the list:</strong> The top{" "}
          {journals.top.length} journals account for{" "}
          <strong>{journals.topTenSharePct.toFixed(1)}%</strong> of all{" "}
          {formatNumber(totalPapers)} indexed papers (out of{" "}
          {formatNumber(journals.totalUnique)} unique journals). High counts
          reflect <em>scan visibility</em>, not comparative error rates:
          open-access journals that deposit XML and figure source spreadsheets
          can be inspected automatically, whereas paywalled journals without
          public workbooks rarely enter automated scans.
        </div>
        <ul className={styles.barList}>
          {journals.top.map((journal) => {
            const widthPct = clampPct((journal.papers / maxJournal) * 100, 2);
            return (
              <li key={journal.name} className={styles.barItem}>
                <a
                  className={styles.barRow}
                  href={journal.href}
                  aria-label={
                    journal.name +
                    ": " +
                    formatNumber(journal.papers) +
                    " papers (" +
                    journal.sharePct.toFixed(1) +
                    "%)"
                  }
                >
                  <div className={styles.barHead}>
                    <div className={styles.barTitleWrap}>
                      <span className={styles.barTitle}>{journal.name}</span>
                      <span className={styles.barBlurb}>
                        {journal.openDataNote}
                      </span>
                    </div>
                    <div className={styles.barMeta}>
                      <strong className={styles.barCount}>
                        {formatNumber(journal.papers)} papers
                      </strong>
                      <span className={styles.barShare}>
                        {journal.sharePct.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                  <div className={styles.barTrack} aria-hidden="true">
                    <div
                      className={styles.barFill}
                      style={{ width: widthPct.toFixed(1) + "%" }}
                    />
                  </div>
                </a>
              </li>
            );
          })}
        </ul>
      </div>

      <div
        id="landscape-panel-years"
        role="tabpanel"
        aria-labelledby="landscape-tab-years"
        hidden={activeTab !== "years"}
        className={styles.landscapePanel}
      >
        <div className={styles.yearChartWrap}>
          <ul
            className={styles.yearChart}
            aria-label="Flagged papers by publication year"
          >
            {chronologicalYears.map((bucket) => {
              const heightPct = Math.max(
                4,
                Math.round(
                  (bucket.papers / Math.max(1, years.peakPapers)) * 100,
                ),
              );
              const isPeak = bucket.year === years.peakYear;
              const isSelected = activeYearBucket?.year === bucket.year;
              const shortYear = "'" + String(bucket.year).slice(-2);
              return (
                <li key={bucket.year} className={styles.yearCol}>
                  <a
                    className={styles.yearBarLink}
                    href={bucket.href}
                    data-peak={isPeak ? "true" : undefined}
                    data-selected={isSelected ? "true" : undefined}
                    onMouseEnter={() => setFocusedYear(bucket.year)}
                    onFocus={() => setFocusedYear(bucket.year)}
                    aria-label={
                      String(bucket.year) +
                      ": " +
                      formatNumber(bucket.papers) +
                      " flagged papers"
                    }
                  >
                    <span
                      className={styles.yearCount}
                      data-peak={isPeak || isSelected ? "true" : undefined}
                    >
                      {formatNumber(bucket.papers)}
                    </span>
                    <span className={styles.yearTrack} aria-hidden="true">
                      <span
                        className={styles.yearBar}
                        style={{ height: heightPct + "%" }}
                      />
                    </span>
                    <span className={styles.yearTick}>{shortYear}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </div>

        {activeYearBucket && (
          <div className={styles.yearReadout} role="status" aria-live="polite">
            <span>
              <strong>{activeYearBucket.year}</strong>:{" "}
              <strong>{formatNumber(activeYearBucket.papers)}</strong> flagged
              papers
            </span>
            <a href={activeYearBucket.href}>
              Browse {activeYearBucket.year} in directory
            </a>
          </div>
        )}

        <p className={styles.yearSummary}>
          Before {firstYear}: <strong>{formatNumber(years.earlierCount)}</strong>{" "}
          papers. Year unavailable:{" "}
          <strong>{formatNumber(years.unknownCount)}</strong>.
        </p>

        <p className={styles.landscapeNote}>
          Recent open-access papers include XML and Excel supplements that
          automated scans parse directly. Yearly totals reflect scan coverage
          instead of error rates over time.
        </p>
      </div>

      <div
        id="landscape-panel-overlaps"
        role="tabpanel"
        aria-labelledby="landscape-tab-overlaps"
        hidden={activeTab !== "overlaps"}
        className={styles.landscapePanel}
      >
        <div className={styles.overlapHeader}>
          <div className={styles.overlapStrip}>
            {overlapSteps.map((step) => (
              <div key={step.label} className={styles.overlapStep}>
                <span className={styles.overlapStepLabel}>{step.label}</span>
                <strong className={styles.overlapStepCount}>
                  {formatNumber(step.count)}
                </strong>
                <span className={styles.overlapStepShare}>{step.share}</span>
              </div>
            ))}
          </div>

          <a
            className={styles.overlapBrowseLink}
            href="/investigations/rechecks?multiple=1"
          >
            Browse all {formatNumber(multiCount)} multi-source papers
          </a>
        </div>

        <div className={styles.pairSection}>
          <h3 className={styles.subHeading}>
            Top overlapping source combinations
          </h3>
          {pairwiseOverlaps && pairwiseOverlaps.length > 0 ? (
            <ul className={styles.pairList}>
              {pairwiseOverlaps.map((item) => (
                <li
                  key={item.sourceA + "::" + item.sourceB}
                  className={styles.pairRow}
                >
                  <span className={styles.pairName}>
                    {item.sourceA} × {item.sourceB}
                  </span>
                  <strong
                    className={styles.pairCount}
                    aria-label={
                      formatNumber(item.sharedPapers) +
                      " shared papers (" +
                      item.jaccardPct.toFixed(1) +
                      "% Jaccard)"
                    }
                  >
                    {formatNumber(item.sharedPapers)} shared ·{" "}
                    {item.jaccardPct.toFixed(1)}%
                  </strong>
                </li>
              ))}
            </ul>
          ) : (
            <ul className={styles.pairList}>
              {overlaps.topPairs.map((item) => (
                <li key={item.pair} className={styles.pairRow}>
                  <span className={styles.pairName}>{item.pair}</span>
                  <strong
                    className={styles.pairCount}
                    aria-label={formatNumber(item.papers) + " shared papers"}
                  >
                    {formatNumber(item.papers)} papers
                  </strong>
                </li>
              ))}
            </ul>
          )}
        </div>

        {sourceComplementarity && sourceComplementarity.length > 0 && (
          <div className={styles.complementaritySection}>
            <h3 className={styles.subHeading}>
              Source uniqueness &amp; complementarity
            </h3>
            <p className={styles.compNote}>
              Each automated scanner surfaces papers other scanners miss. Use{" "}
              <code>excludeSource</code> in the API to hide papers your own
              pipeline already flagged.
            </p>
            <div className={styles.compTable} role="list">
              <div className={styles.compHeader} aria-hidden="true">
                <span>Source</span>
                <span>Total</span>
                <span>Unique only</span>
                <span>Shared</span>
                <span>Un-rechecked 2+</span>
              </div>
              {sourceComplementarity.slice(0, 6).map((entry) => (
                <div
                  key={entry.name}
                  className={styles.compRow}
                  role="listitem"
                >
                  <div className={styles.compSource}>
                    <a href={entry.directoryHref}>{entry.name}</a>
                  </div>
                  <div className={styles.compCell}>
                    <span className={styles.compCellLabel}>Total</span>
                    <strong>{formatNumber(entry.papers)}</strong>
                  </div>
                  <div className={styles.compCell}>
                    <span className={styles.compCellLabel}>Unique only</span>
                    <strong>{formatNumber(entry.uniquePapers)}</strong>
                  </div>
                  <div className={styles.compCell}>
                    <span className={styles.compCellLabel}>Shared</span>
                    <strong>{formatNumber(entry.sharedPapers)}</strong>
                  </div>
                  <div className={styles.compCell}>
                    <span className={styles.compCellLabel}>
                      Un-rechecked 2+
                    </span>
                    <strong>
                      {formatNumber(entry.unrecheckedMultiSourcePapers)}
                    </strong>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className={styles.consensusSection}>
          <h3 className={styles.subHeading}>
            Papers flagged by all four major automated audits
          </h3>
          <ul className={styles.consensusList}>
            {overlaps.fourSourcePapers.map((paper) => {
              const citation = [
                paper.journal,
                paper.year ? String(paper.year) : "",
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <li key={paper.doi} className={styles.consensusItem}>
                  <div className={styles.consensusMain}>
                    {citation && (
                      <div className={styles.consensusMeta}>{citation}</div>
                    )}
                    <a className={styles.consensusTitle} href={paper.paperUrl}>
                      {paper.title}
                    </a>
                    <div className={styles.consensusDoi}>
                      {paper.doi} · {formatNumber(paper.linkCount)} report links
                    </div>
                    <div className={styles.consensusSources}>
                      {paper.sources.map((src) => (
                        <span key={src} className={styles.sourcePill}>
                          {src}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className={styles.consensusActions}>
                    <a className={styles.cardLink} href={paper.paperUrl}>
                      PubBug dossier
                    </a>
                    {paper.recheckUrl && (
                      <a className={styles.cardLink} href={paper.recheckUrl}>
                        Read recheck
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
