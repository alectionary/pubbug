"use client";
import { checkNames } from "@/lib/domain/scan-check-names";
import dynamic from "next/dynamic";
import { ManuscriptStart } from "./ManuscriptStart";
import type { Start } from "@/app/author-review/quick";
import { HomeChecker } from "./HomeChecker";
import { FollowNavigation } from "./FollowNavigation";
import { TitleLookup } from "./TitleLookup";
import { publicSource } from "@/lib/domain/audit-desk";
import { Following, Investigation } from "./Investigation";
import type { FindingObservation, FindingTypeId } from "@/lib/domain/finding-types";
import { Findings, type Finding } from "./Findings";
import { reviewSummary } from "@/lib/domain/result-check";
import { count } from "@/lib/participation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Search, X, ChevronRight, ArrowLeft, CheckCircle2 } from "lucide-react";
import { directPaper, sameTitle, searchIdentifier, type PaperRow } from "@/lib/domain/paper-directory";
import { SCAN_SUITE_ORDER } from "@/lib/domain/scan-registry";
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
  rows?: PaperRow[] | undefined;
  initial: string;
  live: boolean;
}) {
  const [paragraph, setParagraph] = useState(false);
  const [start, launch] = useState<Start>();
  const [audit,show] = useState(checkClaim);
  const [query, setQuery] = useState(initial);
  const [blind,hideFindings] = useState(false);
  const [filter, setFilter] = useState("All papers");
  const [limit, setLimit] = useState(12);
  const [browse, setBrowse] = useState(browsePapers || Boolean(initial.trim()));
  const [scanHits, setScanHits] = useState<{ query: string; total: number; elapsedMs: number; papers: ScannedPaperRecord[] } | null>(null);
  const [loadedRows, setLoadedRows] = useState<PaperRow[] | undefined>(rows);
  const [rowsError, setRowsError] = useState(false);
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
    setRowsError(false);
    rowsFetchRef.current = (async () => {
      try {
        const res = await fetch("/api/home-data?part=rows");
        if (!res.ok) {
          setRowsError(true);
          return EMPTY_ROWS;
        }
        const data = (await res.json()) as { rows?: PaperRow[] };
        const next = Array.isArray(data.rows) ? data.rows : EMPTY_ROWS;
        loadedRowsRef.current = next;
        setLoadedRows(next);
        setRowsError(false);
        return next;
      } catch {
        setRowsError(true);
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
    if (!loadedRows && !rowsError && (browse || audit || Boolean(query.trim()))) {
      void ensureRows();
    }
  }, [loadedRows, rowsError, browse, audit, query, ensureRows]);

  useEffect(() => {
    if (audit || start) return;
    const url = new URL(window.location.href);
    const trimmed = query.trim();
    if (trimmed) url.searchParams.set("q", trimmed);
    else url.searchParams.delete("q");
    if (url.href !== window.location.href) {
      window.history.replaceState(window.history.state, "", url);
    }
  }, [query, audit, start]);

  const activeRows = loadedRows ?? EMPTY_ROWS;
  const rowsLoading = !loadedRows && !rowsError && (browse || Boolean(query.trim()));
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
      const text = [row.title,row.citations?.join(" "),row.journal,row.year,...row.identifiers,...row.caseIds,...row.questions,...row.titles,...(row.observations ?? []),...matches(row).map(item=>item.lead)].join(" ").toLowerCase();
      return terms.every(t => text.includes(t)) || sameTitle(row.title, query);
    });
  }
  const results = filterRows(activeRows);
  const direct = directPaper(query, results, id);
  function clearSearch() {
    const url = new URL(window.location.href);
    if (url.searchParams.has("q") || url.searchParams.has("papers")) {
      url.searchParams.delete("q");
      url.searchParams.delete("papers");
      window.history.replaceState(window.history.state, "", url);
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
  function browseResults(skipFetch = false) {
    if (!skipFetch) void ensureRows();
    setBrowse(true);
    if (!query.trim()) {
      const url = new URL(window.location.href);
      if (url.searchParams.get("papers") !== "1") {
        url.searchParams.set("papers", "1");
        window.history.replaceState(window.history.state, "", url);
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
      window.history.replaceState(window.history.state, "", url);
    }
    protect(dirty);
    reset();
    show(false);
    requestAnimationFrame(()=>input.current?.focus());
  }
  const trimmedQuery = query.trim();
  const isReport = publicSource(query) || (!id && (/^https?:\/\//i.test(trimmedQuery) || /[.!?]\s+[A-Z]/.test(trimmedQuery) || /\d+\s+(?:of|out of)\s+\d+\s*\(/i.test(trimmedQuery) || trimmedQuery.length>180) && !results.length);
  const searching = browse || Boolean(query.trim());
  const knownPaper = Boolean(direct && results.length);
  useEffect(() => {
    if (!trimmedQuery || trimmedQuery.length < 2 || isReport || blind || knownPaper) {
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
  }, [trimmedQuery, isReport, blind, knownPaper]);
  const activeScanHits =
    trimmedQuery.length >= 2 && !isReport && !blind && !knownPaper && scanHits && scanHits.query === trimmedQuery
      ? scanHits
      : null;
  const matchedRowIds = new Set(results.flatMap((row) => row.identifiers));
  const filteredScanPapers = activeScanHits
    ? activeScanHits.papers.filter((p) => {
        const keys = [p.doi.toLowerCase(), p.pmcid.toLowerCase(), p.pmid ? "pmid:" + p.pmid : ""].filter(Boolean);
        return !keys.some((k) => matchedRowIds.has(k));
      })
    : [];
  const action = blind && results.length ? "Show papers" : isReport ? "Check claim" : direct ? "Open paper" : query.trim() ? "Show results" : "Search";
  return (
    <>
    {start && <AuthorReview start={start} close={() => launch(undefined)}/>}
    <div hidden={!!start} className={styles.directory}>
      {draft !== null && <div hidden={!audit}><AuditDesk key={draft} initial={draft} rows={activeRows} items={findings} close={back}/></div>}
      <div hidden={audit}>
      <div className={styles.introGrid} data-home={!searching && !following}>
      <section className={styles.finder}>
        {following || browse ? <h1>{following && !browse ? "Following" : "Find a paper"}</h1> : <h1>What do you make of this paper?</h1>}
        {following && !browse && <p>See new findings and corrections for the topics you follow in this browser.</p>}
        {!following && !browse && <p>Look up a paper to see checked calculations, figure comparisons, discussions and journal corrections — or check your own draft privately.</p>}
        <form role="search" onSubmit={async event => {
          event.preventDefault();
          if (isReport) {review(query);return;}
          const term = query.trim();
          const current = !loadedRows && term ? filterRows(await ensureRows()) : results;
          if (term !== input.current?.value.trim()) return;
          const destination = directPaper(term, current, id);
          if (term) count(current.length ? "paper_search" : "no_match");
          if (destination && !(blind && current.length)) window.location.assign(paperLink(destination));
          else browseResults(Boolean(!loadedRows && term));
        }}>
          <Search size={21} aria-hidden="true"/>
          <input ref={input} aria-keyshortcuts="/" onFocus={() => { void ensureRows(); }} onPaste={e=>{const value=e.clipboardData.getData("text");if (value.length<=100000 && value.trim().includes("\n") && !searchIdentifier(value)) {e.preventDefault();review(value);}}} type="search" aria-label="Find a paper" placeholder="Title, DOI or PubMed ID" autoComplete="off" value={query} onChange={event => { if (event.target.value.trim()) { count("searching"); void ensureRows(); } setQuery(event.target.value); setLimit(12); }} />
          {query && <button type="button" className={styles.clear} aria-label="Clear search" onClick={()=>{clearSearch(); input.current?.focus();}}><X size={17}/></button>}
          <button className={styles.searchAction} type="submit">{action}</button>
        </form>
        {id && !isReport && !blind && <div className={styles.tools}>
          <a className={styles.talk} href={paperLink(id)+"?ask=1#compose-comment"}>Ask about this paper →</a>
        </div>}
        {!searching && !following && <div className={styles.tools}>
          <a href="/discussions" className={styles.talk}>Join a discussion</a>
          <button type="button" onMouseEnter={() => { void ensureRows(); }} onFocus={() => { void ensureRows(); }} onClick={()=>review(draft || "")}>{draft !== null ? "Resume review" : "Check a claim"}</button>
          <button type="button" onMouseEnter={() => { void ensureRows(); }} onFocus={() => { void ensureRows(); }} onClick={() => browseResults()}>All papers</button>
          <a href="/tools">More tools</a>
        </div>}
      </section>
      {!following && !searching && <ManuscriptStart launch={launch} openParagraph={() => {
        setParagraph(true);
        requestAnimationFrame(() => document.getElementById("draft-check")?.focus());
      }}/>}
      </div>
      {!following && paragraph && <div hidden={searching}>
        <section className={styles.author} aria-labelledby="draft-check">
          <h2 id="draft-check" tabIndex={-1}>Check a results section</h2>
          <HomeChecker/>
          <div className={styles.draftLinks}>
            <a href="/author-review">Check a full draft</a>
            <a href="/notebook">Private notebook</a>
            <a href="/ci">GitHub Actions</a>
          </div>
        </section>
      </div>}
      {!searching ? following ? <><FollowNavigation active="topics"/><Following items={findings} live={live}/></> : <>
        <Findings
          weekly={weekly}
          items={findings}
          observations={loadedObservations}
          observationCounts={observationCounts}
          loadObservations={ensureObservations}
          live={live}
        />
        {scanStats && scanStats.totalPapers > 0 && (
          <section className={styles.scanStrip} aria-label="Automated scan index overview">
            <div className={styles.scanStripHead}>
              <div>
                <span className={styles.scanEyebrow}>Automated scan index</span>
                <h2>{scanStats.totalPapers.toLocaleString("en-US")} papers passed automated checks</h2>
                <p>
                  Papers whose open tables, spreadsheets or figures raised no flags in specific checks. Passing one check does not guarantee a study is error-free.
                </p>
              </div>
              <a className={styles.scanCta} href="/scans">Browse scanned papers</a>
            </div>
            <div className={styles.scanSuites}>
              {SCAN_SUITE_ORDER.map((sid) => {
                const st = scanStats.bySuite[sid];
                if (!st || st.passedCount === 0) return null;
                return (
                  <a key={sid} className={styles.scanSuitePill} href={"/scans?suite=" + encodeURIComponent(sid)}>
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <strong>{checkNames[sid]}</strong>
                    <span>{st.passedCount.toLocaleString("en-US")}</span>
                  </a>
                );
              })}
            </div>
          </section>
        )}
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
          <h2 aria-live="polite">{rowsLoading ? "Searching papers…" : rowsError ? "Could not load papers" : !results.length ? id ? "No matching case or discussion" : "No matching papers" : results.length + (results.length === 1 ? " paper" : " papers")}</h2>
          {!id && <div className={styles.filters} role="group" aria-label="Filter papers">
            <a className={styles.passed} href="/scans">Scan index</a>
            {["All papers","Several cases","Awaiting review","Disputed"].map(name =>
              <button key={name} type="button" aria-pressed={name === filter} onClick={() => {setFilter(name); setLimit(12);}}>{name}</button>
            )}
          </div>}
        </div>
        {!blind && trimmedQuery && <div className={styles.tools}>
          <a href={"/discussions/search?q=" + encodeURIComponent(trimmedQuery.slice(0,240))}>Search discussion text →</a>
          {id && !/^PMC/i.test(id) && <button type="button" onClick={()=>{
            try { sessionStorage.setItem("pubbug-scan-once",id); } catch {}
            window.location.assign("/validate?q="+encodeURIComponent(id));
          }}>Run checks</button>}
        </div>}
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
          {!blind && !id && <a className={styles.worksheet} href={paperLink(row.id)+"?ask=1#compose-comment"}>Ask about this paper →</a>}
          {[...new Set(matches(row))].map((item,index)=><div key={item.path} className={styles.readChoice}>
            {!blind && <a className={styles.resultLink} href={item.path}>
              <span>{item.match ? reviewSummary(item.standing ?? null, true) : item.status}</span>{item.title}
            </a>}
            {row.id.toLowerCase()===item.doi.toLowerCase() && <a className={styles.worksheet} href={"/second-reading/"+encodeURIComponent(item.caseId)}>
              {row.questions.length>1 ? "Check result "+(index+1)+" privately" : "Check this result privately"} →
            </a>}
            {blind && row.id.toLowerCase()!==item.doi.toLowerCase() && <span>Related paper · <a href={paperLink(item.doi)}>Open the main paper</a></span>}
          </div>)}
          </article>
        ))}
        {activeScanHits && filteredScanPapers.length > 0 && !blind && (
          <section className={styles.scanMatches} aria-label="Passed automated scans">
            <div className={styles.scanMatchesHead}>
              <strong>
                <CheckCircle2 size={16} aria-hidden="true" />
                {activeScanHits.total.toLocaleString("en-US")} {activeScanHits.total === 1 ? "paper" : "papers"} passed automated scans
              </strong>
              <a href={"/scans?q=" + encodeURIComponent(trimmedQuery)}>
                See all results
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
                        className={styles.scanPillOk}
                      >
                        <CheckCircle2 size={12} aria-hidden="true" />
                        {checkNames[pass.suiteId]}
                      </span>
                    ))}
                  </span>
                </a>
              </div>
            ))}
          </section>
        )}
        {query.trim() && !blind && !isReport && filteredScanPapers.length === 0 && (
          <p><a href={"/scans?q=" + encodeURIComponent(query.trim())}>Search scanned papers</a></p>
        )}
        {rowsLoading ? <p role="status">Loading paper directory…</p> : rowsError ? <div role="alert" className={styles.empty}>
          <p>Could not load the paper directory. <button type="button" onClick={() => { void ensureRows(); }}>Retry</button></p>
        </div> : !results.length && <div className={styles.empty}>
          {id ? <p>PubBug has no case or discussion for <strong>{id}</strong>. <a href={paperLink(id)}>Look up the paper</a> for publisher notices or to start a check.</p>
            : filter !== "All papers" ? <p>Try another filter or <button type="button" onClick={()=>setFilter("All papers")}>search all papers</button>.</p>
            : <>
              <p>Try fewer words, a DOI or a PubMed ID. This search covers cases, observations and discussions.</p>
              {query.trim() && <button type="button" className="run" onClick={()=>review(query)}>Check this text as a claim</button>}

            </>}
        </div>}
        {!id && !blind && trimmedQuery.length >= 4 && trimmedQuery.length <= 300 && <div className={styles.empty}>
          <TitleLookup key={query} query={trimmedQuery}/>
        </div>}
        {results.length > limit && <button className="run" onClick={() => setLimit(limit + 12)}>Show more papers</button>}
        </>}
      </section>}
      </div>
    </div>
    </>
  );
}
