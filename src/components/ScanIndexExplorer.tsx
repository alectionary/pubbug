"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock3, Search, X } from "lucide-react";
import { paperLink } from "@/lib/community";
import { searchIdentifier } from "@/lib/domain/paper-directory";
import {
  SCAN_SUITE_ORDER,
  SCAN_SUITES,
  type ScanSuiteId,
} from "@/lib/domain/scan-registry";
import type {
  PaperScanPass,
  ScanCurrencyFilter,
  ScanIndexStats,
  ScanRunRecord,
  ScanSearchResult,
  ScanSortMode,
  ScannedPaperRecord,
} from "@/lib/scan-index";
import s from "./ScanIndexExplorer.module.css";

type ApiPaper = ScannedPaperRecord & { paperPath?: string };
type ApiResponse = {
  total: number;
  page: number;
  pages: number;
  limit: number;
  elapsedMs: number;
  papers: ApiPaper[];
};

const fmt = (n: number) => n.toLocaleString("en-US");

function shortItems(pass: PaperScanPass): string {
  if (pass.suiteId === "prng") return `${fmt(pass.itemsChecked)} series`;
  if (pass.suiteId === "image-forensics") {
    const panels = Number(pass.details.panels ?? 0);
    return panels > 0 ? `${pass.itemsChecked} figs · ${panels} panels` : `${pass.itemsChecked} figs`;
  }
  if (pass.suiteId === "stat-consistency") {
    return `${fmt(pass.itemsChecked)} ${pass.itemsUnit}`;
  }
  if (pass.suiteId === "abstract-math") {
    return `${pass.itemsChecked} ${pass.itemsChecked === 1 ? "calc" : "calcs"}`;
  }
  return pass.itemsUnit;
}

export function ScanIndexExplorer({
  stats,
  runs,
  initialResult,
  initialQuery,
  initialSuite,
  initialCurrency,
  initialSort,
}: {
  stats: ScanIndexStats;
  runs: ScanRunRecord[];
  initialResult: ScanSearchResult;
  initialQuery: string;
  initialSuite: ScanSuiteId | "";
  initialCurrency: ScanCurrencyFilter;
  initialSort: ScanSortMode;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [suite, setSuite] = useState<ScanSuiteId | "">(initialSuite);
  const [currency, setCurrency] = useState<ScanCurrencyFilter>(initialCurrency);
  const [sort, setSort] = useState<ScanSortMode>(initialSort);
  const [page, setPage] = useState(initialResult.page);
  const [result, setResult] = useState<ScanSearchResult>(initialResult);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(false);

  const runFetch = useCallback(
    async (
      nextQ: string,
      nextSuite: ScanSuiteId | "",
      nextCurrency: ScanCurrencyFilter,
      nextSort: ScanSortMode,
      nextPage: number,
    ) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setBusy(true);
      const params = new URLSearchParams();
      if (nextQ.trim()) params.set("q", nextQ.trim());
      if (nextSuite) params.set("suite", nextSuite);
      if (nextCurrency !== "all") params.set("currency", nextCurrency);
      if (nextSort !== "checks") params.set("sort", nextSort);
      if (nextPage > 1) params.set("page", String(nextPage));
      params.set("limit", "20");

      const urlParams = new URLSearchParams(params);
      urlParams.delete("limit");
      const nextUrl = "/scans" + (urlParams.toString() ? "?" + urlParams.toString() : "");
      window.history.replaceState(window.history.state, "", nextUrl);

      try {
        const res = await fetch("/api/scans?" + params.toString(), { signal: ctrl.signal });
        if (!res.ok) return;
        const data = (await res.json()) as ApiResponse;
        setResult({
          total: data.total,
          page: data.page,
          pages: data.pages,
          limit: data.limit,
          elapsedMs: data.elapsedMs,
          papers: data.papers,
        });
      } catch {
      } finally {
        if (!ctrl.signal.aborted) setBusy(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      void runFetch(query, suite, currency, sort, page);
    }, query ? 120 : 0);
    return () => window.clearTimeout(timer);
  }, [query, suite, currency, sort, page, runFetch]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
        return;
      }
      if (e.target instanceof Element && e.target.closest("input,textarea,select,[contenteditable]")) {
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const latestPct =
    stats.totalPapers > 0 ? Math.round((stats.allLatestPapers / stats.totalPapers) * 100) : 0;
  const directId = query.trim() ? searchIdentifier(query.trim()) : "";
  const hasFilters = Boolean(query.trim() || suite || currency !== "all" || sort !== "checks");

  function clearAll() {
    setQuery("");
    setSuite("");
    setCurrency("all");
    setSort("checks");
    setPage(1);
    inputRef.current?.focus();
  }

  return (
    <div className={s.page}>
      <section className={s.hero}>
        <div className={s.eyebrow}>
          <span className={s.dot} aria-hidden="true" />
          Bunsen Forensics × PubBug · Green CI for published science
        </div>
        <h1>Scanned papers index</h1>
        <p className={s.lead}>
          Every paper here passed one or more automated Bunsen Forensics checks with zero flags.
          Look up any paper to see which scanners ran, what ruleset version it passed, and whether
          newer scanners are now available.
        </p>

        <div className={s.kpis} aria-label="Index totals">
          <div className={`${s.kpi} ${s.kpiGreen}`}>
            <span className={s.kpiVal}>{fmt(stats.totalPapers)}</span>
            <span className={s.kpiLabel}>Papers with clean passes</span>
          </div>
          <div className={s.kpi}>
            <span className={s.kpiVal}>{fmt(stats.totalSuitePasses)}</span>
            <span className={s.kpiLabel}>Scanner suite checks passed</span>
          </div>
          <div className={s.kpi}>
            <span className={s.kpiVal}>{latestPct}%</span>
            <span className={s.kpiLabel}>
              On latest rulesets ({fmt(stats.allLatestPapers)})
            </span>
          </div>
          <div className={s.kpi}>
            <span className={s.kpiVal}>{fmt(stats.multiSuitePapers)}</span>
            <span className={s.kpiLabel}>Passed 2+ independent suites</span>
          </div>
        </div>

        <div className={s.suitesGrid} role="group" aria-label="Filter by scanner suite">
          {SCAN_SUITE_ORDER.map((sid) => {
            const spec = SCAN_SUITES[sid];
            const st = stats.bySuite[sid];
            const active = suite === sid;
            const pct = st.passedCount > 0 ? Math.round((st.latestCount / st.passedCount) * 100) : 0;
            return (
              <button
                key={sid}
                type="button"
                className={s.suiteCard}
                aria-pressed={active}
                onClick={() => {
                  setSuite(active ? "" : sid);
                  setPage(1);
                }}
              >
                <span className={s.suiteTop}>
                  <span className={s.suiteTitle}>{spec.name}</span>
                  <span className={s.suiteVer}>{spec.latestVersion}</span>
                </span>
                <span className={s.suiteCount}>
                  {fmt(st.passedCount)}
                  <small>{st.passedCount === 1 ? "paper" : "papers"}</small>
                </span>
                <span className={s.suiteBarTrack} aria-hidden="true">
                  <span className={s.suiteBarFill} style={{ width: `${pct}%` }} />
                </span>
                <span className={s.suiteFoot}>
                  {st.passedCount > 0
                    ? `${pct}% on latest · ${fmt(st.itemsChecked)} checked`
                    : "No passes imported yet"}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div className={s.searchShell}>
        <form
          role="search"
          className={s.searchBar}
          onSubmit={(e) => {
            e.preventDefault();
            if (directId && result.papers.length === 1 && result.papers[0]) {
              window.location.assign(paperLink(result.papers[0].paperKey) + "#scans");
              return;
            }
            void runFetch(query, suite, currency, sort, 1);
          }}
        >
          <Search size={19} aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            aria-label="Search scanned papers"
            placeholder="Instant lookup by title, journal, DOI, PMID, or PMCID"
            autoComplete="off"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
          />
          {query ? (
            <button
              type="button"
              className={s.clearBtn}
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                setPage(1);
                inputRef.current?.focus();
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          ) : (
            <kbd className={s.kbd} aria-hidden="true">
              /
            </kbd>
          )}
        </form>

        <div className={s.controls}>
          <div className={s.chips} role="group" aria-label="Filter by scanner currency">
            {(
              [
                ["all", "All scanned"],
                ["latest", "Latest rulesets"],
                ["outdated", "Newer scanner available"],
                ["multi", "2+ suites passed"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={s.chip}
                aria-pressed={currency === key}
                onClick={() => {
                  setCurrency(key);
                  setPage(1);
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <label className={s.sortWrap}>
            <span>Sort</span>
            <select
              aria-label="Sort scanned papers"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as ScanSortMode);
                setPage(1);
              }}
            >
              <option value="checks">Most suites passed</option>
              <option value="citations">Most cited</option>
              <option value="recent">Recently scanned</option>
              <option value="year">Publication year</option>
            </select>
          </label>
        </div>
      </div>

      <div className={s.statusBar} aria-live="polite">
        <span>
          <strong>{fmt(result.total)}</strong> {result.total === 1 ? "paper" : "papers"}
          {suite ? ` · ${SCAN_SUITES[suite].name}` : ""}
          {query.trim() ? ` matching “${query.trim()}”` : ""}{" "}
          <span className={s.latency}>({result.elapsedMs.toFixed(1)} ms)</span>
        </span>
        <span>
          {hasFilters && (
            <>
              <button type="button" className={s.resetLink} onClick={clearAll}>
                Clear filters
              </button>{" "}
              ·{" "}
            </>
          )}
          <a href="#rulesets">Scanner versions</a> · <a href="/passed">Abstract checks</a>
        </span>
      </div>

      <div className={s.results} data-busy={busy}>
        {result.papers.length > 0 ? (
          result.papers.map((paper) => {
            const href = paperLink(paper.paperKey);
            return (
              <article key={paper.paperKey} className={s.paper}>
                <div className={s.paperTop}>
                  <span>
                    {[
                      paper.journal || "Published article",
                      paper.year > 0 ? String(paper.year) : "",
                      paper.citations > 0 ? `${fmt(paper.citations)} citations` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <span className={s.paperId}>
                    {[paper.doi, paper.pmcid, paper.pmid ? "PMID:" + paper.pmid : ""]
                      .filter(Boolean)
                      .slice(0, 2)
                      .join(" · ")}
                  </span>
                </div>

                <h2>
                  <a href={href + "#scans"}>{paper.title}</a>
                </h2>

                <div className={s.checksRow}>
                  {paper.scans.map((pass) => {
                    const spec = SCAN_SUITES[pass.suiteId];
                    return (
                      <span
                        key={pass.suiteId}
                        className={pass.isLatest ? s.pillLatest : s.pillOlder}
                        title={
                          pass.isLatest
                            ? `${spec.name} passed on latest ruleset (${pass.version})`
                            : `${spec.name} passed ${pass.version}; newer ${spec.latestVersion} available`
                        }
                      >
                        {pass.isLatest ? (
                          <CheckCircle2 size={14} aria-hidden="true" />
                        ) : (
                          <Clock3 size={14} aria-hidden="true" />
                        )}
                        <span>{spec.shortName}</span>
                        <span className={s.pillVer}>
                          {pass.version}
                          {pass.isLatest ? "" : ` → ${spec.latestVersion}`}
                        </span>
                        <span className={s.pillItems}>· {shortItems(pass)}</span>
                      </span>
                    );
                  })}
                </div>

                <div className={s.paperFoot}>
                  <a href={href + "#scans"}>Full check matrix →</a>
                  <a href={"/validate?q=" + encodeURIComponent(paper.paperKey)}>Run live check</a>
                  <a
                    href={"/api/badge?doi=" + encodeURIComponent(paper.paperKey)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    CI badge (SVG)
                  </a>
                  <span className={s.paperFootDate}>Scanned {paper.lastScannedAt}</span>
                </div>
              </article>
            );
          })
        ) : (
          <div className={s.empty}>
            <p>
              No scanned papers match this filter yet.
              {directId
                ? ` ${directId} has not been added to the automated pass index yet — it may not have been swept yet, or it may have an open PubBug record.`
                : " Try fewer terms, a journal name, or a DOI/PMCID."}
            </p>
            <div className={s.emptyActions}>
              {directId && (
                <>
                  <a className="run" href={paperLink(directId)}>
                    Open paper record
                  </a>
                  <a href={"/validate?q=" + encodeURIComponent(directId)}>
                    Run a check on {directId}
                  </a>
                </>
              )}
              {hasFilters && (
                <button type="button" className="run" onClick={clearAll}>
                  Reset filters
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {result.pages > 1 && (
        <nav className={s.paging} aria-label="Scan index pagination">
          <button
            type="button"
            disabled={result.page <= 1 || busy}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            ← Previous
          </button>
          <span>
            Page {fmt(result.page)} of {fmt(result.pages)}
          </span>
          <button
            type="button"
            disabled={result.page >= result.pages || busy}
            onClick={() => setPage((p) => Math.min(result.pages, p + 1))}
          >
            Next →
          </button>
        </nav>
      )}

      <section id="rulesets" className={s.rulesets}>
        <h2>Scanner suites and ruleset versions</h2>
        <p className={s.rulesetsLead}>
          As Bunsen Forensics adds new detectors and tighter rulesets, papers scanned under earlier
          versions stay visible with an indicator showing a newer scanner exists. Unverified raw
          leads stay private and are never shown here as accusations.
        </p>
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                <th scope="col">Suite</th>
                <th scope="col">Latest version</th>
                <th scope="col">Papers passed</th>
                <th scope="col">What it checks</th>
                <th scope="col">Outside automated scope</th>
              </tr>
            </thead>
            <tbody>
              {SCAN_SUITE_ORDER.map((sid) => {
                const spec = SCAN_SUITES[sid];
                const st = stats.bySuite[sid];
                return (
                  <tr key={sid}>
                    <td>
                      <strong>{spec.name}</strong>
                    </td>
                    <td>
                      <code>{spec.latestVersion}</code>
                    </td>
                    <td>
                      {fmt(st.passedCount)} ({fmt(st.latestCount)} latest)
                    </td>
                    <td>{spec.whatItChecks}</td>
                    <td>{spec.whatItDoesNotCover}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {runs.length > 0 && (
          <details className={s.runsDetails}>
            <summary>
              Inspect {runs.length} recorded scan {runs.length === 1 ? "run" : "runs"} (JSON API:{" "}
              <code>/api/scans?runs=1</code>)
            </summary>
            <div className={s.tableWrap}>
              <table className={s.table}>
                <thead>
                  <tr>
                    <th scope="col">Run</th>
                    <th scope="col">Suite</th>
                    <th scope="col">Version</th>
                    <th scope="col">Date</th>
                    <th scope="col">Papers passed</th>
                    <th scope="col">Code / Digest</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((run) => (
                    <tr key={run.runId}>
                      <td>{run.sourceLabel}</td>
                      <td>{SCAN_SUITES[run.suiteId].shortName}</td>
                      <td>
                        <code>{run.scannerVersion}</code>
                      </td>
                      <td>{run.scannedAt}</td>
                      <td>{fmt(run.papersPassed)}</td>
                      <td>
                        <code>{run.codeHash || run.digest}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </section>
    </div>
  );
}
