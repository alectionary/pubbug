"use client";
import dynamic from "next/dynamic";
import { ManuscriptStart } from "./ManuscriptStart";
import type { Start } from "@/app/author-review/quick";
import { HomeChecker } from "./HomeChecker";
import { TitleLookup } from "./TitleLookup";
import { publicSource } from "@/lib/domain/audit-desk";
import { Following, Investigation } from "./Investigation";
import type { FindingObservation, FindingTypeId } from "@/lib/domain/finding-types";
import { Findings, type Finding } from "./Findings";
import { AssessmentsExplorer } from "./AssessmentsExplorer";
import type { AssessmentFacets, AssessmentItem } from "@/lib/domain/assessments";
import { count } from "@/lib/participation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Search, X, ChevronRight, ArrowLeft, CheckCircle2, Clock3 } from "lucide-react";
import { searchIdentifier, type PaperRow } from "@/lib/domain/paper-directory";
import { SCAN_SUITE_ORDER, SCAN_SUITES } from "@/lib/domain/scan-registry";
import type { ScanIndexStats, ScannedPaperRecord } from "@/lib/scan-index";
import { paperLink } from "@/lib/community";
import styles from "./Directory.module.css";

const AuditDesk = dynamic(() => import("./AuditDesk").then(m=>m.AuditDesk), {
  ssr:false,
  loading: () => <p role="status">Opening your private review…</p>,
});

const AuthorReview = dynamic(() => import("@/app/author-review/AuthorReview"), {
  loading: () => <p role="status">Opening your private manuscript checker…</p>,
});

const EMPTY_OBSERVATIONS: FindingObservation[] = [];
const EMPTY_ASSESSMENTS: AssessmentItem[] = [];
const EMPTY_ROWS: PaperRow[] = [];

export function PaperDirectory({
  checkClaim,
  browsePapers,
  scanStats,
  coverage,
  weekly,
  following,
  findings,
  observations,
  observationCounts,
  assessments = EMPTY_ASSESSMENTS,
  assessmentFacets,
  assessmentTotal,
  rows,
  initial,
  live,
}: {
  checkClaim: boolean;
  browsePapers: boolean;
  scanStats?: ScanIndexStats | undefined;
  coverage: React.ReactNode;
  weekly: { slug: string; question: string } | null;
  following: boolean;
  findings: Finding[];
  observations?: FindingObservation[] | undefined;
  observationCounts?: Partial<Record<FindingTypeId, number>> | undefined;
  assessments?: AssessmentItem[] | undefined;
  assessmentFacets?: AssessmentFacets | undefined;
  assessmentTotal?: number | undefined;
  rows?: PaperRow[] | undefined;
  initial: string;
  live: boolean;
}) {
  const [start, launch] = useState<Start>();
  const [audit,show] = useState(checkClaim);
  const [query, setQuery] = useState(initial);
  const [blind,hideFindings] = useState(false);
  const [filter, setFilter] = useState("All papers");
  const [limit, setLimit] = useState(12);
  const [browse, setBrowse] = useState(browsePapers || Boolean(initial.trim()));
  const [scanHits, setScanHits] = useState<{ query: string; total: number; elapsedMs: number; papers: ScannedPaperRecord[] } | null>(null);
  const [loadedRows, setLoadedRows] = useState<PaperRow[] | undefined>(rows);
  const loadedRowsRef = useRef<PaperRow[] | undefined>(rows);
  const rowsFetchRef = useRef<Promise<PaperRow[]> | null>(null);
  const [loadedObservations, setLoadedObservations] = useState<FindingObservation[]>(
    observations ?? EMPTY_OBSERVATIONS,
  );
  const obsLoadedRef = useRef(!observationCounts);
  const obsFetchRef = useRef<Promise<void> | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const ensureRows = useCallback((): Promise<PaperRow[]> => {
    if (loadedRowsRef.current) return Promise.resolve(loadedRowsRef.current);
    if (rowsFetchRef.current) return rowsFetchRef.current;
    rowsFetchRef.current = (async () => {
      try {
        const res = await fetch("/api/home-data?part=rows");
        if (!res.ok) return EMPTY_ROWS;
        const data = (await res.json()) as { rows?: PaperRow[] };
        const next = Array.isArray(data.rows) ? data.rows : EMPTY_ROWS;
        loadedRowsRef.current = next;
        setLoadedRows(next);
        return next;
      } catch {
        return EMPTY_ROWS;
      } finally {
        rowsFetchRef.current = null;
      }
    })();
    return rowsFetchRef.current;
  }, []);

  const ensureObservations = useCallback(() => {
    if (obsLoadedRef.current || obsFetchRef.current) return;
    obsFetchRef.current = (async () => {
      try {
        const res = await fetch("/api/home-data?part=observations");
        if (!res.ok) return;
        const data = (await res.json()) as { observations?: FindingObservation[] };
        if (Array.isArray(data.observations)) {
          obsLoadedRef.current = true;
          setLoadedObservations(data.observations);
        }
      } catch {
      } finally {
        obsFetchRef.current = null;
      }
    })();
  }, []);

  useEffect(() => {
    if (!loadedRows) {
      void ensureRows();
    }
  }, [loadedRows, ensureRows]);

  const activeRows = loadedRows ?? EMPTY_ROWS;
  const rowsLoading = !loadedRows && (browse || Boolean(query.trim()));
  useEffect(() => {
    function focusSearch(event:KeyboardEvent) {
      if (audit || start || event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return;
      if (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable]")) return;
      if (event.key === "/" && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    }
    document.addEventListener("keydown",focusSearch);
    return () => document.removeEventListener("keydown",focusSearch);
  },[audit, start]);
  const id = searchIdentifier(query);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const byCase = new Map(findings.map(item=>[item.caseId,item]));
  const matches = (row:PaperRow) => row.caseIds.flatMap(key=>{
    const item = byCase.get(key);
    return item ? [item] : [];
  });
  function filterRows(list: PaperRow[]) {
    return list.filter(row => {
      if (id) return row.identifiers.includes(id.toLowerCase());
      if (filter === "Several cases" && row.questions.length < 2) return false;
      if (filter === "Awaiting review" && !row.open) return false;
      if (filter === "Disputed" && !row.disputed) return false;
      const text = [row.title,row.journal,row.year,...row.identifiers,...row.caseIds,...row.questions,...row.titles,...(row.observations ?? []),...matches(row).map(item=>item.lead)].join(" ").toLowerCase();
      return terms.every(t => text.includes(t));
    });
  }
  const results = filterRows(activeRows);
  const direct = results[0]?.id || id;
  const open = Boolean(id || (query.trim() && results.length === 1));
  function clearSearch() {
    const url = new URL(window.location.href);
    if (url.searchParams.has("q") || url.searchParams.has("papers")) {
      url.searchParams.delete("q");
      url.searchParams.delete("papers");
      history.replaceState(history.state, "", url);
    }
    setQuery("");
    setLimit(12);
  }
  function reset() {
    clearSearch();
    setBrowse(false);
    hideFindings(false);
    setFilter("All papers");
  }
  function returnToFeed() {
    reset();
    input.current?.focus();
  }
  function browseResults() {
    void ensureRows();
    setBrowse(true);
    if (!query.trim()) {
      const url = new URL(window.location.href);
      if (url.searchParams.get("papers") !== "1") {
        url.searchParams.set("papers", "1");
        history.replaceState(history.state, "", url);
      }
    }
    requestAnimationFrame(() => document.getElementById("papers")?.focus());
  }
  const [draft,setDraft] = useState<string | null>(checkClaim ? "" : null);
  const [unsaved,protect] = useState(false);
  function review(value:string) {
    if (unsaved && draft!==value && !window.confirm("Replace your review? You’ll lose your notes. Cancel to resume and download them.")) return;
    void ensureRows();
    setDraft(value);
    show(true);
    requestAnimationFrame(()=>document.getElementById("audit-input")?.focus());
  }
  function back(dirty:boolean){
    const url = new URL(window.location.href);
    if (url.searchParams.has("claim")) {
      url.searchParams.delete("claim");
      history.replaceState(history.state, "", url);
    }
    protect(dirty);
    reset();
    show(false);
    requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('input[type="search"]')?.focus());
  }
  const trimmedQuery = query.trim();
  const isReport = publicSource(query) || (!id && (/^https?:\/\//i.test(trimmedQuery) || /[.!?]\s+[A-Z]/.test(trimmedQuery) || /\d+\s+(?:of|out of)\s+\d+\s*\(/i.test(trimmedQuery) || trimmedQuery.length>180) && !results.length);
  const searching = browse || Boolean(query.trim());
  useEffect(() => {
    if (!trimmedQuery || trimmedQuery.length < 2 || isReport || blind) {
      return;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch(
            "/api/scans?q=" + encodeURIComponent(trimmedQuery) + "&limit=6",
            { signal: ctrl.signal },
          );
          if (!res.ok) return;
          const data = (await res.json()) as {
            total: number;
            elapsedMs: number;
            papers: ScannedPaperRecord[];
          };
          if (!ctrl.signal.aborted) {
            setScanHits({
              query: trimmedQuery,
              total: data.total,
              elapsedMs: data.elapsedMs,
              papers: data.papers,
            });
          }
        } catch {}
      })();
    }, 120);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [trimmedQuery, isReport, blind]);
  const activeScanHits =
    trimmedQuery.length >= 2 && !isReport && !blind && scanHits && scanHits.query === trimmedQuery
      ? scanHits
      : null;
  const matchedRowIds = new Set(results.flatMap((row) => row.identifiers));
  const filteredScanPapers = activeScanHits
    ? activeScanHits.papers.filter((p) => {
        const keys = [p.doi.toLowerCase(), p.pmcid.toLowerCase(), p.pmid ? "pmid:" + p.pmid : ""].filter(Boolean);
        return !keys.some((k) => matchedRowIds.has(k));
      })
    : [];
  const matchedScan = Boolean(activeScanHits && activeScanHits.total > 0);
  const scan = id && !results.some(row => row.observations?.length) && !matchedScan && !browse && !blind && !following && !isReport && !/^PMC/i.test(id);
  const action = scan ? "Check paper" : blind && results.length ? "Show papers" : isReport ? "Check claim" : open ? "Open paper" : query.trim() ? "Show results" : "Check paper";
  return (
    <>
    {start && <AuthorReview start={start} close={() => launch(undefined)}/>}
    <div hidden={!!start} className={styles.directory}>
      {draft !== null && <div hidden={!audit}><AuditDesk key={draft} initial={draft} rows={activeRows} items={findings} close={back}/></div>}
      <div hidden={audit}>
      {!following && !searching && <ManuscriptStart launch={launch}/>}
      <section className={styles.finder}>
        {following || browse ? <h1>{following && !browse ? "Following" : "Find a paper"}</h1> : <h2>Does the result hold up?</h2>}
        {following && !browse && <p>Track new findings, corrections and replies in this browser.</p>}
        {!following && !browse && <p>Find a paper or paste a public X post to check a claim.</p>}
        <form role="search" onSubmit={async event => {
          event.preventDefault();
          if (isReport) {review(query);return;}
          if (!loadedRows && (id || query.trim())) {
            const freshRows = await ensureRows();
            const freshResults = filterRows(freshRows);
            const freshDirect = freshResults[0]?.id || id;
            const freshOpen = Boolean(id || (query.trim() && freshResults.length === 1));
            const freshScan = id && !freshResults.some(row => row.observations?.length) && !matchedScan && !browse && !blind && !following && !isReport && !/^PMC/i.test(id);
            if (query.trim()) count(freshResults.length ? "paper_search" : "no_match");
            if (freshScan) {
              try { sessionStorage.setItem("pubbug-scan-once", id); } catch {}
              window.location.assign("/validate?q="+encodeURIComponent(id));
              return;
            }
            if (freshOpen && freshDirect && !(blind && freshResults.length)) window.location.assign(paperLink(freshDirect));
            else browseResults();
            return;
          }
          if (query.trim()) count(results.length ? "paper_search" : "no_match");
          if (scan) {
            try { sessionStorage.setItem("pubbug-scan-once", id); } catch {}
            window.location.assign("/validate?q="+encodeURIComponent(id));
            return;
          }
          if (open && direct && !(blind && results.length)) window.location.assign(paperLink(direct));
          else browseResults();
        }}>
          <Search size={21} aria-hidden="true"/>
          <input ref={input} aria-keyshortcuts="/" onFocus={() => { void ensureRows(); }} onPaste={e=>{const value=e.clipboardData.getData("text");if (value.length<=100000 && value.trim().includes("\n") && !searchIdentifier(value)) {e.preventDefault();review(value);}}} type="search" aria-label="Find a paper" placeholder="Title, DOI, PubMed ID or X link" autoComplete="off" value={query} onChange={event => { if (event.target.value.trim()) { count("searching"); void ensureRows(); } setQuery(event.target.value); setLimit(12); }} />
          {query && <button type="button" className={styles.clear} aria-label="Clear search" onClick={()=>{clearSearch(); input.current?.focus();}}><X size={17}/></button>}
          <button className={styles.searchAction} type="submit">{action}</button>
        </form>
        {!searching && !following && <div className={styles.tools}>
          <a className={styles.passed} href="/scans">Scan index{scanStats && scanStats.totalPapers > 0 ? ` (${scanStats.totalPapers.toLocaleString("en-US")})` : ""}</a>
          <a href="#evidence-assessments">Evidence assessments{(assessmentTotal ?? assessments.length) > 0 ? ` (${assessmentTotal ?? assessments.length})` : ""}</a>
          <a href="/observations">Statistical observations</a>
          <button type="button" onMouseEnter={() => { void ensureRows(); }} onFocus={() => { void ensureRows(); }} onClick={()=>review(draft || "")}>{draft !== null ? "Resume review" : "Check a claim"}</button>
          <button type="button" onMouseEnter={() => { void ensureRows(); }} onFocus={() => { void ensureRows(); }} onClick={browseResults}>All papers</button>
          <a href="/passed">Abstract checks</a>
          <details>
            <summary>More tools</summary>
            <div>
              <a href="/second-reading">Check PubBug’s work</a>
              <a href="/validate?mode=pdf">Check a PDF</a>
              <a href="/screen">Check references</a>
              <a href="/context">How to read an AI audit</a>
              <a href="/agents">Connect my AI</a>
            </div>
          </details>
        </div>}
      </section>
      {!following && !searching && (
        <AssessmentsExplorer
          items={assessments}
          initialFacets={assessmentFacets}
          totalCount={assessmentTotal}
          lazySource="/api/home-data?part=assessments"
          mode="home"
          live={live}
        />
      )}
      {!following && <div hidden={searching}>
        <section className={styles.author} aria-labelledby="draft-check">
          <h2 id="draft-check">Check a results section</h2>
          <HomeChecker/>
          <div className={styles.draftLinks}>
            <a href="/author-review">Check a full draft</a>
            <a href="/notebook">Private notebook</a>
            <a href="/ci">GitHub Actions</a>
          </div>
        </section>
      </div>}
      {!searching ? following ? <Following items={findings} live={live}/> : <>
        {scanStats && scanStats.totalPapers > 0 && (
          <section className={styles.scanStrip} aria-label="Automated scan index overview">
            <div className={styles.scanStripHead}>
              <div>
                <span className={styles.scanEyebrow}>Green CI · Bunsen Forensics</span>
                <h2>{scanStats.totalPapers.toLocaleString("en-US")} papers passed automated scans</h2>
                <p>
                  Look up any paper — including papers with zero flags — to see which PRNG, image forensics,
                  spreadsheet, PDF, and statistical scanners ran and what ruleset versions they passed.
                </p>
              </div>
              <a className={styles.scanCta} href="/scans">Explore scan index →</a>
            </div>
            <div className={styles.scanSuites}>
              {SCAN_SUITE_ORDER.map((sid) => {
                const spec = SCAN_SUITES[sid];
                const st = scanStats.bySuite[sid];
                if (!st || st.passedCount === 0) return null;
                return (
                  <a key={sid} className={styles.scanSuitePill} href={"/scans?suite=" + encodeURIComponent(sid)}>
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <strong>{spec.shortName}</strong>
                    <span>{st.passedCount.toLocaleString("en-US")}</span>
                    <code>{spec.latestVersion}</code>
                  </a>
                );
              })}
            </div>
          </section>
        )}
        <Findings
          weekly={weekly}
          items={findings}
          observations={loadedObservations}
          observationCounts={observationCounts}
          loadObservations={ensureObservations}
          live={live}
        />
        {coverage}
        <Investigation items={findings} live={live}/>
      </> : <section id="papers" tabIndex={-1} aria-label="Paper records">
        <button className={styles.back} type="button" onClick={returnToFeed}>
          <ArrowLeft size={16} aria-hidden="true"/>{following ? "Back to Following" : "Back to findings"}
        </button>
        {isReport ? <div className={styles.empty}>
          <p>Choose <strong>Check claim</strong> to open a private review. You’ll decide whether to load the public link.</p>
          {!publicSource(query) && !/^https?:\/\//i.test(trimmedQuery) && trimmedQuery.length >= 4 && trimmedQuery.length <= 300 && !/\d+\s+(?:of|out of)\s+\d+\s*\(/i.test(trimmedQuery) && <TitleLookup key={query} query={trimmedQuery}/>}
        </div> : <>
        <div className={styles.bar}>
          <h2 aria-live="polite">{rowsLoading ? "Searching papers…" : !results.length ? id ? "No matching case or discussion" : "No matching papers" : results.length + (results.length === 1 ? " paper" : " papers")}</h2>
          {!id && <div className={styles.filters} role="group" aria-label="Filter papers">
            <a className={styles.passed} href="/scans">Scan index</a>
            {["All papers","Several cases","Awaiting review","Disputed"].map(name =>
              <button key={name} type="button" aria-pressed={name === filter} onClick={() => {setFilter(name); setLimit(12);}}>{name}</button>
            )}
          </div>}
        </div>
        {(blind || results.some(row=>row.questions.length>0)) && <label className={styles.blind}>
          <input type="checkbox" checked={blind} onChange={event=>hideFindings(event.target.checked)}/>
          Hide findings while I check the paper
        </label>}
        {!live && <p role="status">Community reviews are unavailable. Showing saved records only.</p>}
        {results.slice(0,limit).map(row => (
          <article key={row.id} className={styles.paperResult}>
          <a href={blind && row.questions.length > 0 ? "/second-reading?q="+encodeURIComponent(row.id) : paperLink(row.id)} className={styles.row}>
            <span className={styles.journal}>{row.journal || "Paper record"}{row.year > 0 && <small>{row.year}</small>}</span>
            <span>
              <strong>{row.title}</strong>
              {row.observations?.length && !blind ? <span className={styles.question}>{row.observations[0]}</span> : !row.observations && !row.titles.length && <span className={styles.question}>Paper discussion</span>}
            </span>
            <span className={styles.count}>
              {(!row.observations || row.questions.length > 0) && <>{row.questions.length} {row.questions.length === 1 ? "case" : "cases"}</>}
              {row.observations && <small>{row.observations.length} {row.observations.length === 1 ? "observation" : "observations"}</small>}
              {row.comments > 0 && <small>{row.comments} {row.comments === 1 ? "comment" : "comments"}</small>}
            </span>
            <ChevronRight size={18} aria-hidden="true"/>
          </a>
          {[...new Set(matches(row))].map((item,index)=><div key={item.path} className={styles.readChoice}>
            {!blind && <a className={styles.resultLink} href={item.path}>
              <span>{item.status}</span>{item.title}
            </a>}
            {row.id.toLowerCase()===item.doi.toLowerCase() && <a className={styles.worksheet} href={"/second-reading/"+encodeURIComponent(item.caseId)}>
              {row.questions.length>1 ? "Check result "+(index+1)+" privately" : "Check this result privately"} →
            </a>}
            {blind && row.id.toLowerCase()!==item.doi.toLowerCase() && <span>Related paper · <a href={paperLink(item.doi)}>Open the main paper</a></span>}
          </div>)}
          </article>
        ))}
        {activeScanHits && filteredScanPapers.length > 0 && !blind && (
          <div className={styles.scanMatches} aria-label="Passed automated scans">
            <div className={styles.scanMatchesHead}>
              <strong>
                <CheckCircle2 size={16} aria-hidden="true" />
                {activeScanHits.total.toLocaleString("en-US")} {activeScanHits.total === 1 ? "paper" : "papers"} passed automated scans
                <span className={styles.scanMatchesMs}>({activeScanHits.elapsedMs.toFixed(1)} ms)</span>
              </strong>
              <a href={"/scans?q=" + encodeURIComponent(trimmedQuery)}>
                View all in Scan Index →
              </a>
            </div>
            {filteredScanPapers.map((paper) => (
              <div key={paper.paperKey} className={styles.scanMatchRow}>
                <a href={paperLink(paper.paperKey) + "#scans"} className={styles.scanMatchLink}>
                  <span className={styles.scanMatchMeta}>
                    {[paper.journal || "Published article", paper.year > 0 ? String(paper.year) : "", paper.doi || paper.pmcid]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <strong>{paper.title}</strong>
                  <span className={styles.scanMatchPills}>
                    {paper.scans.map((pass) => (
                      <span
                        key={pass.suiteId}
                        className={pass.isLatest ? styles.scanPillOk : styles.scanPillOld}
                      >
                        {pass.isLatest ? (
                          <CheckCircle2 size={12} aria-hidden="true" />
                        ) : (
                          <Clock3 size={12} aria-hidden="true" />
                        )}
                        {SCAN_SUITES[pass.suiteId].shortName} {pass.version}
                      </span>
                    ))}
                  </span>
                </a>
              </div>
            ))}
          </div>
        )}
        {query.trim() && !blind && !isReport && filteredScanPapers.length === 0 && (
          <p><a href={"/scans?q=" + encodeURIComponent(query.trim())}>Search scanned papers index for this paper →</a></p>
        )}
        {rowsLoading ? <p role="status">Loading paper directory…</p> : !results.length && <div className={styles.empty}>
          {id ? <p>PubBug has no case or discussion for <strong>{id}</strong>. <a href={paperLink(id)}>Look up the paper</a> for publisher notices or to start a check.</p>
            : filter !== "All papers" ? <p>Try another filter or <button type="button" onClick={()=>setFilter("All papers")}>search all papers</button>.</p>
            : <>
              <p>Try fewer words, a DOI or a PubMed ID. This search covers cases, observations and discussions.</p>
              {query.trim() && <button type="button" className="run" onClick={()=>review(query)}>Check this text as a claim</button>}
              {query.trim().length >= 4 && <TitleLookup key={query} query={query.trim()}/>}
            </>}
        </div>}
        {results.length > limit && <button className="run" onClick={() => setLimit(limit + 12)}>Show more papers</button>}
        </>}
      </section>}
      </div>
    </div>
    </>
  );
}
