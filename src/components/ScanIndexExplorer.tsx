"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Search, X } from "lucide-react";
import { paperLink } from "@/lib/community-meta";
import { searchIdentifier } from "@/lib/domain/paper-id-search";
import {
  SCAN_SUITE_ORDER,
  SCAN_SUITES,
  type ScanSuiteId,
} from "@/lib/domain/scan-registry";
import type {
  ScanCurrencyFilter,
  ScanIndexStats,
  ScanRunRecord,
  ScanSearchResult,
  ScanSortMode,
  ScannedPaperRecord,
} from "@/lib/scan-index";
import { checkNames } from "@/lib/domain/scan-check-names";
import { ScanHeading } from "./ScanHeading";
import s from "./ScanIndexExplorer.module.css";

type ApiPaper = ScannedPaperRecord & { paperPath?: string };
type ApiResponse = {
  corrections?: string[];
  total: number;
  page: number;
  pages: number;
  limit: number;
  elapsedMs: number;
  papers: ApiPaper[];
};

const fmt = (n: number) => n.toLocaleString("en-US");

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
  const [fetchError, setFetchError] = useState("");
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
      setFetchError("");
      const params = new URLSearchParams();
      if (nextQ.trim()) params.set("q", nextQ.trim());
      if (nextSuite) params.set("suite", nextSuite);
      if (nextCurrency !== "all") params.set("currency", nextCurrency);
      if (nextSort !== "relevance") params.set("sort", nextSort);
      if (nextPage > 1) params.set("page", String(nextPage));
      params.set("limit", "20");

      const urlParams = new URLSearchParams(params);
      urlParams.delete("limit");
      const nextUrl = "/scans" + (urlParams.toString() ? "?" + urlParams.toString() : "");
      window.history.replaceState(window.history.state, "", nextUrl);

      try {
        const res = await fetch("/api/scans?" + params.toString(), { signal: ctrl.signal });
        if (!res.ok) {
          setFetchError("Could not update scan results. Try again.");
          return;
        }
        const data = (await res.json()) as ApiResponse;
        if (ctrl.signal.aborted) return;
        setResult({
          corrections: data.corrections ?? [],
          total: data.total,
          page: data.page,
          pages: data.pages,
          limit: data.limit,
          elapsedMs: data.elapsedMs,
          papers: data.papers,
        });
      } catch {
        if (!ctrl.signal.aborted) {
          setFetchError("Could not reach PubBug to update scan results. Check your connection and try again.");
        }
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

  const directId = query.trim() ? searchIdentifier(query.trim()) : "";
  const hasFilters = Boolean(query.trim() || suite || currency !== "all" || sort !== "relevance");

  function clearAll() {
    setQuery("");
    setSuite("");
    setCurrency("all");
    setSort("relevance");
    setPage(1);
    inputRef.current?.focus();
  }

  return (
    <div className={s.page}>
      <ScanHeading query={query} />
      <div className={s.searchShell}>
        <form
          role="search"
          className={s.searchBar}
          onSubmit={(e) => {
            e.preventDefault();
            if (directId && result.papers.length === 1 && result.papers[0] &&
                [result.papers[0].doi, result.papers[0].pmcid, "PMID:" + result.papers[0].pmid]
                  .some(key => key.toLowerCase() === directId.toLowerCase())) {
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
            placeholder="Search by title, journal, DOI, PMID, or PMCID"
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
          <label className={s.sortWrap}>
            <span>Check</span>
            <select value={suite} onChange={e => {
              setSuite(e.target.value as ScanSuiteId | "");
              setPage(1);
            }}>
              <option value="">All checks</option>
              {SCAN_SUITE_ORDER.map(sid => (
                <option key={sid} value={sid}>{checkNames[sid]} · {fmt(stats.bySuite[sid].passedCount)} papers passed</option>
              ))}
            </select>
          </label>
          <label className={s.sortWrap}>
            <span>Show</span>
            <select value={currency} onChange={e => {
              setCurrency(e.target.value as ScanCurrencyFilter);
              setPage(1);
            }}>
              <option value="all">All papers</option>
              <option value="multi">Passed 2+ checks</option>
              <option value="latest">Only current checks</option>
              <option value="outdated">Checks updated since scan</option>
            </select>
          </label>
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
              <option value="relevance">{query.trim() ? "Best match" : "Default"}</option>
              <option value="checks">Most checks passed</option>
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
          {query.trim() ? ` matching “${query.trim()}”` : ""}
          {" "}passed {suite ? `the ${checkNames[suite]} check` : "at least one check"}
        </span>
        <span className={s.statusLinks}>
          {hasFilters && result.papers.length > 0 && (
            <button type="button" className={s.resetLink} onClick={clearAll}>
              Clear filters
            </button>
          )}
          <a href="#rulesets">How the checks work</a>
          <a href="/passed">Abstract checks</a>
        </span>
      </div>

      {!!result.corrections?.length && !busy && <p role="status">Close matches for <strong>{result.corrections.join(", ")}</strong></p>}
      {fetchError && (
        <div className="notice" role="alert" style={{ marginBottom: 14 }}>
          <span>{fetchError}</span>{" "}
          <button
            type="button"
            className="run"
            onClick={() => void runFetch(query, suite, currency, sort, page)}
          >
            Retry
          </button>
        </div>
      )}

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
                  <strong><CheckCircle2 size={16} aria-hidden="true" /> No flags in these checks</strong>
                  <span>{paper.scans.map((pass) => checkNames[pass.suiteId]).join(" · ")}</span>
                </div>

                <div className={s.paperFoot}>
                  <a href={href + "#scans"}>See what we checked</a>
                  <a href={"/validate?q=" + encodeURIComponent(paper.paperKey)}>Check this paper</a>
                  <span className={s.paperFootDate}>Scanned {paper.lastScannedAt}</span>
                </div>
              </article>
            );
          })
        ) : (
          <div className={s.empty}>
            <p>
              No recorded passes match these filters; absence here does not mean the paper failed.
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
                  Clear filters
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
            Previous
          </button>
          <span>
            Page {fmt(result.page)} of {fmt(result.pages)}
          </span>
          <button
            type="button"
            disabled={result.page >= result.pages || busy}
            onClick={() => setPage((p) => Math.min(result.pages, p + 1))}
          >
            Next
          </button>
        </nav>
      )}

      <section id="rulesets" className={s.rulesets}>
        <h2>How the checks work</h2>
        <p className={s.rulesetsLead}>
          Bunsen Forensics updates its rules over time. Open a paper to see which version ran; newer versions may catch issues earlier ones missed.
        </p>
        <div className={s.tableWrap}>
          <table className={s.table + " reading-table"}>
            <thead>
              <tr>
                <th scope="col">Check</th>
                <th scope="col">Latest version</th>
                <th scope="col">Papers passed</th>
                <th scope="col">What it checks</th>
                <th scope="col">What it can miss</th>
              </tr>
            </thead>
            <tbody>
              {SCAN_SUITE_ORDER.map((sid) => {
                const spec = SCAN_SUITES[sid];
                const st = stats.bySuite[sid];
                return (
                  <tr key={sid}>
                    <td data-label="Check">
                      <strong>{spec.name}</strong>
                    </td>
                    <td data-label="Latest version">
                      <code>{spec.latestVersion}</code>
                    </td>
                    <td data-label="Papers passed">
                      {fmt(st.passedCount)}
                    </td>
                    <td data-label="What it checks">{spec.whatItChecks}</td>
                    <td data-label="What it can miss">{spec.whatItDoesNotCover}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {runs.length > 0 && (
          <details className={s.runsDetails}>
            <summary>
              View scan history
            </summary>
            <div className={s.tableWrap}>
              <table className={s.table + " reading-table"}>
                <thead>
                  <tr>
                    <th scope="col">Run</th>
                    <th scope="col">Check</th>
                    <th scope="col">Version</th>
                    <th scope="col">Date</th>
                    <th scope="col">Papers passed</th>
                    <th scope="col">Code / Digest</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((run) => (
                    <tr key={run.runId}>
                      <td data-label="Run">{run.sourceLabel}</td>
                      <td data-label="Check">{SCAN_SUITES[run.suiteId].shortName}</td>
                      <td data-label="Version">
                        <code>{run.scannerVersion}</code>
                      </td>
                      <td data-label="Date">{run.scannedAt}</td>
                      <td data-label="Papers passed">{fmt(run.papersPassed)}</td>
                      <td data-label="Code / Digest">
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
