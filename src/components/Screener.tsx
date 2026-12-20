"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ReferenceMonitor } from "./ReferenceMonitor";
import { Download, FileUp, ListChecks, ShieldAlert } from "lucide-react";
import { paperLink } from "@/lib/community";
import { compareWatch, readWatch, snapshot, watchKey, type ReferenceWatch } from "@/lib/domain/reference-watch";
import { referenceIds as extractIdentifiers } from "@/lib/domain/reference-input";
import { PrivacyBadge } from "./SurfaceChrome";

type LookupFinding = {
  id: string;
  title: string;
  category: string;
  status: string;
  revision: string | null;
  explanation: string;
  update: string;
  corrected: boolean;
  challenged: boolean;
  url: string;
};

type LookupRow = {
  query: string;
  doi: string;
  title: string;
  journal: string;
  year?: number;
  paperUrl: string;
  findingsCount: number;
  commentsCount: number;
  authorResponsesCount: number;
  corrected: boolean;
  challenged: boolean;
  retracted: boolean;
  retractionChecked: boolean;
  communityChecked: boolean;
  openCheckCount: number;
  findings: LookupFinding[];
};

type LookupResponse = {
  sourcePaper?: { title: string; doi: string; total: number };
  count: number;
  flaggedCount: number;
  retractedCount: number;
  results: LookupRow[];
  error?: string;
};

const SAMPLE_LIST = [
  "10.1055/a-2870-7457",
  "10.1161/CIR.0000000000001193",
  "10.1038/s41591-020-1124-9",
  "10.1016/j.chemosphere.2024.143319",
  "10.1016/s0140-6736(07)60669-2",
  "10.1038/nature12373",
].join("\n");

function complete(row:LookupRow) {
  return row.communityChecked && (row.retractionChecked || row.retracted);
}

function flagged(row:LookupRow) {
  return row.findingsCount>0 || row.commentsCount>0 || row.retracted;
}

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function escCsv(v: unknown) {
  return '"' + String(v ?? "").replaceAll('"', '""') + '"';
}

function readSavedList() {
  try {
    return localStorage.getItem(watchKey);
  } catch {
    return null;
  }
}

function listenForChanges(refresh:()=>void) {
  window.addEventListener("storage",refresh);
  window.addEventListener(watchKey,refresh);
  return ()=>{
    window.removeEventListener("storage",refresh);
    window.removeEventListener(watchKey,refresh);
  };
}

export function Screener({
  initialSource = "",
  initialIds = "",
}: {
  initialSource?: string | undefined;
  initialIds?: string | undefined;
}) {
  const [mode, setMode] = useState<"list" | "references">(
    initialSource ? "references" : "list",
  );
  const [text, setText] = useState(initialIds);
  const [sourceDoi, setSourceDoi] = useState(initialSource);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<LookupResponse | null>(null);
  const [filter, setFilter] = useState<"all" | "flagged" | "retracted" | "clean" | "incomplete">(
    "all",
  );
  const [preview,setPreview] = useState(false);
  const [dragging, setDragging] = useState(false);
  const ranInitial = useRef(false);
  const watch = readWatch(useSyncExternalStore(listenForChanges, readSavedList, ()=>null));
  const [storageError,storageFailed] = useState(false);
  const delta = watch && data ? compareWatch(watch,data.results) : null;

  function remember(next: ReferenceWatch | null) {
    try {
      if (next) localStorage.setItem(watchKey,JSON.stringify(next));
      else localStorage.removeItem(watchKey);
      window.dispatchEvent(new Event(watchKey));
      storageFailed(false);
    } catch {
      storageFailed(true);
    }
  }
  const detectedIds = mode === "list" ? extractIdentifiers(text) : [];

  const executeScreen = useCallback(
    async ({
      activeMode,
      refDoi,
      listText,
      savedIds,
    }: {
      activeMode: "list" | "references";
      refDoi: string;
      listText: string;
      savedIds?: string[];
    }) => {
      setData(null);
      setPreview(false);
      setFilter("all");
      setBusy(true);
      setError("");
      try {
        let body: Record<string, unknown>;
        if (activeMode === "references") {
          const id = refDoi.trim();
          if (!id) throw Error("Enter a paper DOI or PMID to screen its references.");
          body = { sourceDoi: id, checkRetractions: true };
        } else {
          const ids = savedIds ?? extractIdentifiers(listText);
          if (!ids.length)
            throw Error(
              "No DOIs, PMIDs or arXiv IDs found. Paste one per line or upload a .bib / .ris file.",
            );
          if (ids.length > 100)
            throw Error(
              `Found ${ids.length} distinct identifiers. Split the list into groups of 100 or fewer. Nothing was sent.`,
            );
          body = { identifiers: ids, checkRetractions: true };
        }
        const res = await fetch("/api/lookup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const json = (await res.json()) as LookupResponse;
        if (!res.ok || json.error) throw Error(json.error || "Screening failed.");
        setData(json);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  function runScreen(opts?: { listText?: string; refDoi?: string; nextMode?: "list" | "references" }) {
    return executeScreen({
      activeMode: opts?.nextMode || mode,
      refDoi: opts?.refDoi ?? sourceDoi,
      listText: opts?.listText ?? text,
    });
  }

  useEffect(() => {
    try {
      const handoff = sessionStorage.getItem("pubbug_screen_handoff");
      if (!handoff) return;
      sessionStorage.removeItem("pubbug_screen_handoff");
      let rawText = handoff;
      if (handoff.trim().startsWith("[")) {
        const parsed: unknown = JSON.parse(handoff);
        if (Array.isArray(parsed)) {
          rawText = parsed.filter((x): x is string => typeof x === "string").join("\n");
        }
      }
      const ids = extractIdentifiers(rawText);
      if (!ids.length) return;
      queueMicrotask(() => {
        setMode("list");
        setText(ids.join("\n"));
        setError("");
        setData(null);
        setPreview(true);
      });
    } catch {}
  }, []);

  useEffect(() => {
    if (!initialSource) return;
    const timer = setTimeout(() => {
      if (ranInitial.current) return;
      ranInitial.current = true;
      void executeScreen({
        activeMode: "references",
        refDoi: initialSource,
        listText: "",
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [initialSource, executeScreen]);

  function handleFile(file: File | undefined) {
    if (!file || busy) return;
    setPreview(false);
    setData(null);
    if (file.size > 5000000) {
      setError("Choose a reference file smaller than 5 MB.");
      return;
    }
    setBusy(true);
    const reader = new FileReader();
    reader.addEventListener("error", () => {
      setBusy(false);
      setError("Could not read the file. Paste the identifiers instead.");
    });
    reader.addEventListener("load", () => {
      setBusy(false);
      const content = String(reader.result || "");
      const ids = extractIdentifiers(content);
      if (!ids.length) {
        setError("No DOIs, PMIDs or arXiv IDs found in " + file.name + ".");
        return;
      }
      setMode("list");
      setText(ids.join("\n"));
      setError("");
      setPreview(true);
    });
    reader.readAsText(file);
  }

  const allRows = data?.results || [];
  const incomplete = allRows.filter(row=>!complete(row));
  const clear = allRows.filter(row=>complete(row) && !flagged(row));
  const rows = allRows.filter(row => {
    if (filter === "flagged") return flagged(row);
    if (filter === "retracted") return row.retracted;
    if (filter === "clean") return complete(row) && !flagged(row);
    if (filter === "incomplete") return !complete(row);
    return true;
  });

  function recheck() {
    if (!watch) return;
    const savedIds = watch.rows.map(r=>r.query);
    const listText = savedIds.join("\n");
    setMode("list");
    setText(listText);
    void executeScreen({activeMode:"list",refDoi:"",listText,savedIds});
  }

  function exportCsv() {
    if (!data) return;
    const header = [
      "query",
      "complete",
      "doi",
      "title",
      "journal",
      "year",
      "retracted",
      "findings_count",
      "open_questions",
      "community_checked",
      "comments_count",
      "corrected",
      "paper_url",
    ];
    const lines = [
      header.join(","),
      ...data.results.map((r) =>
        [
          r.query,
          complete(r),
          r.doi,
          r.title,
          r.journal,
          r.year || "",
          r.retractionChecked || r.retracted ? r.retracted : "unknown",
          r.findingsCount - r.openCheckCount,
          r.openCheckCount,
          r.communityChecked,
          r.commentsCount,
          r.corrected,
          r.paperUrl,
        ]
          .map(escCsv)
          .join(","),
      ),
    ];
    downloadBlob(lines.join("\n"), "pubbug-screening.csv", "text/csv;charset=utf-8");
  }

  return (
    <div className="narrow">
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/tools">Tools</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">Reference screener</span>
      </nav>
      <div className="intro-compact">
        <div className="eyebrow-row">
          <PrivacyBadge boundary="identifier-lookup" />
          <span className="pill">Up to 100 papers at a time</span>
        </div>
        <h1>Screen a reference list</h1>
        <p className="page-lead">
          Paste citations or drop a reference file. Your browser extracts the identifiers. When you select Screen papers, PubBug receives the IDs and checks OpenAlex for retractions.
        </p>
      </div>

      {storageError && <p role="alert">This browser could not access the saved list. You can still screen references and export a copy.</p>}
      {watch && <section className="card">
        <h2>Saved references</h2>
        <p>{watch.rows.length} saved here on {watch.date.slice(0,10)}. Recheck before you submit or cite. This local copy is separate from daily account checks.</p>
        <div className="actions">
          <button type="button" className="cta" disabled={busy} onClick={recheck}>Recheck saved list</button>
          <button type="button" className="run" disabled={busy} onClick={()=>remember(null)}>Forget saved list</button>
        </div>
      </section>}

      {watch && !data && <ReferenceMonitor ids={watch.rows.map(r=>r.query)}/>}
      <div className="segmented-tabs" role="tablist" aria-label="Screening mode" style={{ marginBottom: 16 }}>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "list"}
          disabled={busy}
          onClick={() => {setMode("list"); setData(null); setError("");}}
        >
          <ListChecks size={14} aria-hidden="true" /> Paste DOIs / Upload BibTeX or RIS
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "references"}
          disabled={busy}
          onClick={() => {setMode("references"); setData(null); setError("");}}
        >
          Screen a paper's references
        </button>
      </div>

      <div
        onDragEnter={(e) => {
          e.preventDefault();
          if (mode === "list" && !busy) setDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (mode === "list" && !busy) setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (mode === "list" && !busy) handleFile(e.dataTransfer.files?.[0]);
        }}
      >
        <form
          className={dragging ? "card screen-form drop-active" : "card screen-form"}
          onSubmit={(e) => {
            e.preventDefault();
            void runScreen();
          }}
        >
        {mode === "list" ? (
          <>
            <label>
              DOIs, PMIDs, arXiv IDs, or drop a .bib / .ris file (up to 100)
              <textarea
                rows={6}
                value={text}
                disabled={busy}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !busy && text.trim()) {
                    e.preventDefault();
                    void runScreen();
                  }
                }}
                onChange={(e) => {setText(e.target.value); setData(null); setError("");}}
                placeholder={"10.1055/a-2870-7457\n10.1038/s41591-020-1124-9\nPMID:32972554"}
              />
            </label>
            {preview && <p className="notice" role="status">Review the identifiers above. Nothing has been sent. Remove any you want to keep private.</p>}
            {text.trim() && (
              <small>
                {detectedIds.length === 0
                  ? "No DOIs, PMIDs or arXiv IDs detected yet."
                  : detectedIds.length > 100
                    ? `${detectedIds.length} distinct identifiers detected · split into groups of 100 or fewer.`
                    : `${detectedIds.length} identifier${detectedIds.length === 1 ? "" : "s"} ready to screen.`}
              </small>
            )}
            <div className="actions">
              <button disabled={busy || !text.trim()}>
                {busy ? "Screening…" : "Screen papers"}
              </button>
              <label className="run file-btn">
                <FileUp size={15} /> Upload .bib / .ris / .txt
                <input
                  type="file"
                  accept=".bib,.ris,.txt,.csv"
                  hidden
                  disabled={busy}
                  onChange={(e) => {handleFile(e.target.files?.[0]); e.target.value = "";}}
                />
              </label>
              <button
                type="button"
                className="run"
                disabled={busy}
                onClick={() => {
                  setText(SAMPLE_LIST);
                  void runScreen({ listText: SAMPLE_LIST, nextMode: "list" });
                }}
              >
                Try sample library
              </button>
            </div>
          </>
        ) : (
          <>
            <label>
              Paper DOI or PMID to check its references
              <input
                value={sourceDoi}
                disabled={busy}
                onChange={(e) => {setSourceDoi(e.target.value); setData(null); setError("");}}
                placeholder="e.g. 10.1038/s41591-020-1124-9"
              />
            </label>
            <div className="actions">
              <button disabled={busy || !sourceDoi.trim()}>
                {busy ? "Fetching references…" : "Screen reference list"}
              </button>
            </div>
          </>
        )}
        </form>
      </div>

      {busy && (
        <div className="loading-card" role="status" aria-live="polite">
          <span className="pulse-dot" aria-hidden="true" />
          <span>Checking PubBug and OpenAlex for retractions…</span>
        </div>
      )}

      {error && <p role="alert" className="alert-text">{error}</p>}

      {data && (
        <section className="section-block">
          {data.sourcePaper && (
            <p>
              References cited by{" "}
              <a href={paperLink(data.sourcePaper.doi)}>
                <b>{data.sourcePaper.title}</b>
              </a>
            </p>
          )}
          {data.sourcePaper && data.sourcePaper.total > data.count && <p className="notice">Found {data.count} IDs out of {data.sourcePaper.total} indexed references. Only the first 100 are checked.</p>}
          <h2>Screening results</h2>
          <p role="status">{data.count-incomplete.length} of {data.count} papers have both community and retraction results. No alerts means neither source returned a record or warning. Other issues may still exist.</p>
          {incomplete.length>0 && <div className="notice">
            <p>{incomplete.length} {incomplete.length===1 ? "paper needs" : "papers need"} another check. Alerts can still appear when one source is unavailable.</p>
            <button type="button" className="run" onClick={()=>setFilter("incomplete")}>Show missing checks</button>{" "}
            <button type="button" className="run" onClick={()=>void executeScreen({activeMode:"list",listText:"",refDoi:"",savedIds:allRows.map(row=>row.query)})}>Retry this list</button>
          </div>}
          {data.results.some(r => !r.communityChecked) && <p className="notice">Community records are missing for some papers.</p>}
          <div className="stats-strip">
            <div className="stat-box">
              <strong>{data.count}</strong>
              <span>Papers screened</span>
            </div>
            <div className="stat-box stat-warn">
              <strong>{data.flaggedCount}</strong>
              <span>With records or alerts</span>
            </div>
            <div className="stat-box stat-danger">
              <strong>{data.retractedCount}</strong>
              <span>Marked retracted</span>
            </div>
            <div className="stat-box stat-ok">
              <strong>{clear.length}</strong>
              <span>No alerts returned</span>
            </div>
          </div>

          <div className="section-head">
            <div className="filter-pills">
              <button
                type="button"
                aria-pressed={filter==="all"}
                className={filter === "all" ? "pill-btn active" : "pill-btn"}
                onClick={() => setFilter("all")}
              >
                All ({data.count})
              </button>
              <button
                type="button"
                aria-pressed={filter==="flagged"}
                className={filter === "flagged" ? "pill-btn active" : "pill-btn"}
                onClick={() => setFilter("flagged")}
              >
                Flagged ({data.flaggedCount})
              </button>
              <button
                type="button"
                aria-pressed={filter==="retracted"}
                className={filter === "retracted" ? "pill-btn active" : "pill-btn"}
                onClick={() => setFilter("retracted")}
              >
                Retracted ({data.retractedCount})
              </button>
              <button type="button" className={filter==="incomplete" ? "pill-btn active" : "pill-btn"} aria-pressed={filter==="incomplete"} onClick={()=>setFilter("incomplete")}>
                Incomplete ({incomplete.length})
              </button>
              <button
                type="button"
                aria-pressed={filter==="clean"}
                className={filter === "clean" ? "pill-btn active" : "pill-btn"}
                onClick={() => setFilter("clean")}
              >
                No alerts ({clear.length})
              </button>
            </div>
            <div className="actions">
              <button type="button" className="run" onClick={exportCsv}>
                <Download size={14} /> Export CSV
              </button>
              <button
                type="button"
                className="run"
                onClick={() =>
                  downloadBlob(
                    JSON.stringify(data, null, 2),
                    "pubbug-screening.json",
                    "application/json",
                  )
                }
              >
                <Download size={14} /> JSON
              </button>
            </div>
          </div>

          <p role="status">Showing {rows.length} of {data.count} papers. Both downloads include the full list.</p>
          {!rows.length && <p role="status">No papers match this filter. <button className="run" onClick={() => setFilter("all")}>Show all papers</button></p>}
          {rows.map((r) => (
            <article
              key={r.doi + r.query}
              className={
                r.retracted
                  ? "card screen-row row-retracted"
                  : r.findingsCount > 0 || r.commentsCount > 0
                    ? "card screen-row row-flagged"
                    : "card screen-row"
              }
            >
              <div className="meta">
                {r.retracted && (
                  <b className="pill pill-retracted">
                    <ShieldAlert size={13} /> Retracted
                  </b>
                )}
                {!r.communityChecked && <span className="pill pill-challenge">Community records unavailable</span>}
                {!r.retractionChecked && !r.retracted && <span className="pill pill-challenge">Retraction status unknown</span>}
                {r.openCheckCount > 0 && <span className="pill">{r.openCheckCount} open question{r.openCheckCount === 1 ? "" : "s"}</span>}
                {r.findingsCount > r.openCheckCount && (
                  <b className="pill pill-challenge">
                    {r.findingsCount - r.openCheckCount} finding{r.findingsCount - r.openCheckCount === 1 ? "" : "s"}
                  </b>
                )}
                {r.commentsCount > 0 && (
                  <b className="pill">
                    {r.commentsCount} comment{r.commentsCount === 1 ? "" : "s"}
                  </b>
                )}
                {r.corrected && <b className="pill pill-corrected">Corrected</b>}
                {r.communityChecked && !r.retracted && r.findingsCount === 0 && r.commentsCount === 0 && (
                  <span className="pill pill-muted">No PubBug reports</span>
                )}
                {r.journal && <span>{r.journal}</span>}
                {r.year && <span>{r.year}</span>}
              </div>
              <h3>
                <a href={paperLink(r.doi)}>{r.title}</a>
              </h3>
              <small>{r.doi}</small>
              {r.findings.length > 0 && (
                <ul className="finding-mini-list">
                  {r.findings.map((f) => (
                    <li key={f.id}>
                      <a href={f.url.replace("https://pubbug.org", "")}>
                        <b>{f.id.startsWith("CHK-") ? "Finding" : f.id}</b> · {f.title}
                      </a>
                      {["withdrawn","overturned","retracted"].includes(f.status) && <strong> · {f.status}</strong>}
                      {f.explanation && <p>{f.explanation}</p>}
                    </li>
                  ))}
                </ul>
              )}
              <div className="actions">
                <a href={paperLink(r.doi)}>Open paper record</a>
                <a href={"/audit?q=" + encodeURIComponent(r.doi)}>
                  Scan this paper
                </a>
              </div>
            </article>
          ))}
          {data.count>0 && <section className="card">
            {delta && watch && <>
              <h2>Since {watch.date.slice(0,10)}</h2>
              <p role="status">{delta.changes.size ? "Updates found for " + delta.changes.size + " of " + data.count + "." : "No changes found in the records we could compare."}</p>
              {delta.incomplete && <p>Some checks were unavailable. Recheck later to compare the missing records.</p>}
              {data.results.filter(r=>delta.changes.has(r.query)).map(r=><p key={r.query}>
                <a href={paperLink(r.doi)}>{r.title}</a> · {delta.changes.get(r.query)?.join(" · ")}
              </p>)}
            </>}
            {!watch && <h2>Check again before you cite</h2>}
            <p>Save one list of identifiers and result summaries in this browser. The original file stays private. Saving locally won’t start daily checks.</p>
            {!watch || delta ? <button className="run" type="button" disabled={Boolean(delta?.incomplete)}
              onClick={()=>remember(snapshot(data.results,new Date().toISOString()))}>
              {watch ? "Use these results for future comparisons" : "Save reference list"}
            </button> : <p>Forget your saved list first to store a different set of references.</p>}
          </section>}
          {data.count>0 && <ReferenceMonitor ids={data.results.map(r=>r.query)}/>}
        </section>
      )}

      <details className="disclosure-clean">
        <summary>Batch API for Zotero, publishers &amp; CI</summary>
        <div className="disclosure-clean-body" style={{ paddingTop: 12 }}>
          <p>
            Check up to 100 DOIs, PMIDs, or arXiv IDs in one CORS request. No API key needed:
          </p>
        <pre>{`curl -X POST https://pubbug.org/api/lookup \\
  -H 'Content-Type: application/json' \\
  -d '{"identifiers":["10.1055/a-2870-7457","10.1161/CIR.0000000000001193"],"checkRetractions":true}'`}</pre>
        </div>
      </details>
    </div>
  );
}
