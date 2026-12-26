"use client";

import { FollowNavigation } from "./FollowNavigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ReferenceMonitor } from "./ReferenceMonitor";
import { Download, FileUp, ListChecks, ShieldAlert } from "lucide-react";
import { paperLink } from "@/lib/community";
import { compareWatch, readWatch, snapshot, watchKey, type ReferenceWatch } from "@/lib/domain/reference-watch";
import { referenceIds as extractIdentifiers } from "@/lib/domain/reference-input";
import { PrivacyBadge } from "./SurfaceChrome";
import s from "./Screener.module.css";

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

function complete(row: LookupRow) {
  return row.communityChecked && (row.retractionChecked || row.retracted);
}

function flagged(row: LookupRow) {
  return row.findingsCount > 0 || row.commentsCount > 0 || row.retracted;
}

function startDiscussion(doi: string) {
  return paperLink(doi) + "?ask=1#compose-comment";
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

function listenForChanges(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener(watchKey, refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener(watchKey, refresh);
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
  const [preview, setPreview] = useState(false);
  const [discussionId, setDiscussionId] = useState("");
  const [dragging, setDragging] = useState(false);
  const ranInitial = useRef(false);
  const watch = readWatch(useSyncExternalStore(listenForChanges, readSavedList, () => null));
  const [storageError, storageFailed] = useState(false);
  const delta = watch && data ? compareWatch(watch, data.results) : null;

  function remember(next: ReferenceWatch | null) {
    try {
      if (next) localStorage.setItem(watchKey, JSON.stringify(next));
      else localStorage.removeItem(watchKey);
      window.dispatchEvent(new Event(watchKey));
      storageFailed(false);
    } catch {
      storageFailed(true);
    }
  }

  const detectedIds = mode === "list" ? extractIdentifiers(text) : [];
  const discussionPaper = detectedIds.includes(discussionId) ? discussionId : detectedIds[0];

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
      setDiscussionId("");
      setError("");
      setPreview(true);
    });
    reader.readAsText(file);
  }

  const allRows = data?.results || [];
  const incomplete = allRows.filter((row) => !complete(row));
  const clear = allRows.filter((row) => complete(row) && !flagged(row));
  const rows = allRows.filter((row) => {
    if (filter === "flagged") return flagged(row);
    if (filter === "retracted") return row.retracted;
    if (filter === "clean") return complete(row) && !flagged(row);
    if (filter === "incomplete") return !complete(row);
    return true;
  });

  function recheck() {
    if (!watch) return;
    const savedIds = watch.rows.map((r) => r.query);
    const listText = savedIds.join("\n");
    setMode("list");
    setText(listText);
    void executeScreen({ activeMode: "list", refDoi: "", listText, savedIds });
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
    <div className={s.page}>
      <nav className={s.breadcrumb} aria-label="Breadcrumb">
        <a href="/tools">Tools</a>
        <span aria-hidden="true">/</span>
        <span className={s.breadcrumbCurrent}>Reference screener</span>
      </nav>

      <div className={s.header}>
        <div className={s.eyebrowRow}>
          <PrivacyBadge boundary="identifier-lookup" />
          <span className={s.metaPill}>Up to 100 papers at a time</span>
        </div>
        <h1 className={s.title}>Screen a reference list</h1>
        <FollowNavigation active="references"/>
        <p className={s.lead}>
          Paste citations or drop a Zotero export. Your browser extracts the IDs. Choose one paper to discuss, or select <b>Screen papers</b> to send the IDs to PubBug and check OpenAlex for retractions. You can also <a href="/extension#zotero">ask from Zotero</a>.
        </p>
      </div>

      {storageError && (
        <p className={s.alert} role="alert">
          This browser could not access the saved list. You can still screen references and export a copy.
        </p>
      )}

      {watch && (
        <section className={s.savedCard}>
          <h2>Saved references</h2>
          <p>
            {watch.rows.length} saved here on {watch.date.slice(0, 10)}. Recheck before you submit or cite. This local copy is separate from daily account checks.
          </p>
          <div className={s.actionRow}>
            <button type="button" className={s.primaryBtn} disabled={busy} onClick={recheck}>
              Recheck saved list
            </button>
            <button type="button" className="run" disabled={busy} onClick={() => remember(null)}>
              Forget saved list
            </button>
          </div>
        </section>
      )}

      {watch && !data && <ReferenceMonitor ids={watch.rows.map((r) => r.query)} />}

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
          className={dragging ? `${s.commandCard} ${s.dropActive}` : s.commandCard}
          onSubmit={(e) => {
            e.preventDefault();
            void runScreen();
          }}
        >
          <div className={s.commandBar}>
            <div className={s.modeSwitch} role="tablist" aria-label="Screening mode">
              <button
                type="button"
                role="tab"
                className={s.modeBtn}
                aria-selected={mode === "list"}
                disabled={busy}
                onClick={() => {
                  setMode("list");
                  setData(null);
                  setError("");
                }}
              >
                <ListChecks size={14} aria-hidden="true" /> Paste DOIs / Upload BibTeX or RIS
              </button>
              <button
                type="button"
                role="tab"
                className={s.modeBtn}
                aria-selected={mode === "references"}
                disabled={busy}
                onClick={() => {
                  setMode("references");
                  setData(null);
                  setError("");
                }}
              >
                Screen a paper&apos;s references
              </button>
            </div>
          </div>

          {mode === "list" ? (
            <>
              <div className={s.commandBody}>
                <div className={s.fieldLabelRow}>
                  <label htmlFor="screener-list-input" className={s.fieldLabel}>
                    DOIs, PMIDs, arXiv IDs, or drop a .bib / .ris file (up to 100)
                  </label>
                  {text.trim() && (
                    <span
                      className={
                        detectedIds.length > 100
                          ? `${s.countPill} ${s.countPillOver}`
                          : s.countPill
                      }
                    >
                      {detectedIds.length === 0
                        ? "0 IDs detected"
                        : detectedIds.length > 100
                          ? `${detectedIds.length} / 100 max`
                          : `${detectedIds.length} ready`}
                    </span>
                  )}
                </div>
                <textarea
                  id="screener-list-input"
                  className={s.textarea}
                  rows={6}
                  value={text}
                  disabled={busy}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !busy && text.trim()) {
                      e.preventDefault();
                      void runScreen();
                    }
                  }}
                  onChange={(e) => {
                    setText(e.target.value);
                    setData(null);
                    setError("");
                  }}
                  placeholder={"10.1055/a-2870-7457\n10.1038/s41591-020-1124-9\nPMID:32972554"}
                />
                {preview && (
                  <p className={s.previewNotice} role="status">
                    Review the identifiers above. Nothing has been sent. Remove any you want to keep private.
                  </p>
                )}
                {!busy && !data && discussionPaper && detectedIds.length <= 100 && (
                  <div className={s.actionRow} style={{ minWidth: 0 }}>
                    {detectedIds.length > 1 && (
                      <select
                        className={s.input}
                        aria-label="Choose one paper to discuss"
                        value={discussionPaper}
                        onChange={(e) => setDiscussionId(e.target.value)}
                      >
                        {detectedIds.map((id) => <option key={id} value={id}>{id}</option>)}
                      </select>
                    )}
                    <a className="run" href={startDiscussion(discussionPaper)} target="_blank" rel="noreferrer">
                      Start discussion ↗
                    </a>
                    <span className={s.footerHint}>This opens a draft and sends only the chosen ID.</span>
                  </div>
                )}
              </div>

              <div className={s.commandFooter}>
                <div className={s.footerLeft}>
                  <button
                    type="submit"
                    className={s.primaryBtn}
                    disabled={busy || !text.trim()}
                  >
                    {busy ? "Screening…" : "Screen papers"}
                  </button>
                  <label className={s.uploadBtn}>
                    <FileUp size={14} aria-hidden="true" /> Upload .bib / .ris / .txt
                    <input
                      type="file"
                      accept=".bib,.ris,.txt,.csv"
                      hidden
                      disabled={busy}
                      onChange={(e) => {
                        handleFile(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
                <button
                  type="button"
                  className={s.sampleBtn}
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
              <div className={s.commandBody}>
                <label htmlFor="screener-source-doi" className={s.fieldLabel}>
                  Paper DOI or PMID to check its references
                </label>
                <input
                  id="screener-source-doi"
                  className={s.input}
                  value={sourceDoi}
                  disabled={busy}
                  onChange={(e) => {
                    setSourceDoi(e.target.value);
                    setData(null);
                    setError("");
                  }}
                  placeholder="e.g. 10.1038/s41591-020-1124-9"
                />
              </div>

              <div className={s.commandFooter}>
                <div className={s.footerLeft}>
                  <button
                    type="submit"
                    className={s.primaryBtn}
                    disabled={busy || !sourceDoi.trim()}
                  >
                    {busy ? "Fetching references…" : "Screen reference list"}
                  </button>
                </div>
                <span className={s.footerHint}>Checks up to the first 100 indexed references</span>
              </div>
            </>
          )}
        </form>
      </div>

      {busy && (
        <div className={s.loadingCard} role="status" aria-live="polite">
          <span className="pulse-dot" aria-hidden="true" />
          <span>Checking PubBug and OpenAlex for retractions…</span>
        </div>
      )}

      {error && (
        <p role="alert" className={s.alert}>
          {error}
        </p>
      )}

      {data && (
        <section className={s.resultsSection}>
          {data.sourcePaper && (
            <p className={s.sourceNote}>
              References cited by{" "}
              <a href={paperLink(data.sourcePaper.doi)}>
                <b>{data.sourcePaper.title}</b>
              </a>
            </p>
          )}
          {data.sourcePaper && data.sourcePaper.total > data.count && (
            <p className="notice">
              Found {data.count} IDs out of {data.sourcePaper.total} indexed references. Only the first 100 are checked.
            </p>
          )}
          <h2 className={s.resultsHeading}>Screening results</h2>
          <p className={s.coverageLine} role="status">
            {data.count - incomplete.length} of {data.count} papers have both community and retraction results. No alerts means neither source returned a record or warning. Other issues may still exist.
          </p>

          {incomplete.length > 0 && (
            <div className={s.incompleteBanner}>
              <p>
                {incomplete.length} {incomplete.length === 1 ? "paper needs" : "papers need"} another check. Alerts can still appear when one source is unavailable.
              </p>
              <div className={s.actionRow}>
                <button type="button" className="run" onClick={() => setFilter("incomplete")}>
                  Show missing checks
                </button>
                <button
                  type="button"
                  className="run"
                  onClick={() =>
                    void executeScreen({
                      activeMode: "list",
                      listText: "",
                      refDoi: "",
                      savedIds: allRows.map((row) => row.query),
                    })
                  }
                >
                  Retry this list
                </button>
              </div>
            </div>
          )}

          {data.results.some((r) => !r.communityChecked) && (
            <p className="notice">Community records are missing for some papers.</p>
          )}

          <div className={s.statsStrip}>
            <div className={s.statCell}>
              <strong>{data.count}</strong>
              <span>Papers screened</span>
            </div>
            <div className={`${s.statCell} ${s.statWarn}`}>
              <strong>{data.flaggedCount}</strong>
              <span>With records or alerts</span>
            </div>
            <div className={`${s.statCell} ${s.statDanger}`}>
              <strong>{data.retractedCount}</strong>
              <span>Marked retracted</span>
            </div>
            <div className={`${s.statCell} ${s.statOk}`}>
              <strong>{clear.length}</strong>
              <span>No alerts returned</span>
            </div>
          </div>

          <div className={s.toolbar}>
            <div className={s.filterPills}>
              <button
                type="button"
                aria-pressed={filter === "all"}
                className={filter === "all" ? "pill-btn active" : "pill-btn"}
                onClick={() => setFilter("all")}
              >
                All ({data.count})
              </button>
              <button
                type="button"
                aria-pressed={filter === "flagged"}
                className={filter === "flagged" ? "pill-btn active" : "pill-btn"}
                onClick={() => setFilter("flagged")}
              >
                Flagged ({data.flaggedCount})
              </button>
              <button
                type="button"
                aria-pressed={filter === "retracted"}
                className={filter === "retracted" ? "pill-btn active" : "pill-btn"}
                onClick={() => setFilter("retracted")}
              >
                Retracted ({data.retractedCount})
              </button>
              <button
                type="button"
                className={filter === "incomplete" ? "pill-btn active" : "pill-btn"}
                aria-pressed={filter === "incomplete"}
                onClick={() => setFilter("incomplete")}
              >
                Incomplete ({incomplete.length})
              </button>
              <button
                type="button"
                aria-pressed={filter === "clean"}
                className={filter === "clean" ? "pill-btn active" : "pill-btn"}
                onClick={() => setFilter("clean")}
              >
                No alerts ({clear.length})
              </button>
            </div>
            <div className={s.exportActions}>
              <button type="button" className="run" onClick={exportCsv}>
                <Download size={14} aria-hidden="true" /> Export CSV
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
                <Download size={14} aria-hidden="true" /> JSON
              </button>
            </div>
          </div>

          <p className={s.showingNote} role="status">
            Showing {rows.length} of {data.count} papers. Both downloads include the full list.
          </p>

          {!rows.length && (
            <p className={s.showingNote} role="status">
              No papers match this filter.{" "}
              <button type="button" className="run" onClick={() => setFilter("all")}>
                Show all papers
              </button>
            </p>
          )}

          <div className={s.resultList}>
            {rows.map((r) => (
              <article
                key={r.doi + r.query}
                className={
                  r.retracted
                    ? `screen-row ${s.rowCard} ${s.rowRetracted}`
                    : r.findingsCount > 0 || r.commentsCount > 0
                      ? `screen-row ${s.rowCard} ${s.rowFlagged}`
                      : `screen-row ${s.rowCard}`
                }
              >
                <div className={s.rowMeta}>
                  {r.retracted && (
                    <b className="pill pill-retracted">
                      <ShieldAlert size={13} aria-hidden="true" /> Retracted
                    </b>
                  )}
                  {!r.communityChecked && (
                    <span className="pill pill-challenge">Community records unavailable</span>
                  )}
                  {!r.retractionChecked && !r.retracted && (
                    <span className="pill pill-challenge">Retraction status unknown</span>
                  )}
                  {r.openCheckCount > 0 && (
                    <span className="pill">
                      {r.openCheckCount} open question{r.openCheckCount === 1 ? "" : "s"}
                    </span>
                  )}
                  {r.findingsCount > r.openCheckCount && (
                    <b className="pill pill-challenge">
                      {r.findingsCount - r.openCheckCount} finding
                      {r.findingsCount - r.openCheckCount === 1 ? "" : "s"}
                    </b>
                  )}
                  {r.commentsCount > 0 && (
                    <b className="pill">
                      {r.commentsCount} comment{r.commentsCount === 1 ? "" : "s"}
                    </b>
                  )}
                  {r.corrected && <b className="pill pill-corrected">Corrected</b>}
                  {r.communityChecked &&
                    !r.retracted &&
                    r.findingsCount === 0 &&
                    r.commentsCount === 0 && (
                      <span className="pill pill-muted">No PubBug reports</span>
                    )}
                  {r.journal && <span>{r.journal}</span>}
                  {r.year && <span>{r.year}</span>}
                </div>
                <h3 className={s.rowTitle}>
                  <a href={paperLink(r.doi)}>{r.title}</a>
                </h3>
                <small className={s.rowDoi}>{r.doi}</small>
                {r.findings.length > 0 && (
                  <ul className={s.findingList}>
                    {r.findings.map((f) => (
                      <li key={f.id}>
                        <a href={f.url.replace("https://pubbug.org", "")}>
                          <b>{f.id.startsWith("CHK-") ? "Finding" : f.id}</b> · {f.title}
                        </a>
                        {["withdrawn", "overturned", "retracted"].includes(f.status) && (
                          <strong> · {f.status}</strong>
                        )}
                        {f.explanation && <p>{f.explanation}</p>}
                      </li>
                    ))}
                  </ul>
                )}
                <div className={s.rowActions}>
                  <a href={startDiscussion(r.doi)} target="_blank" rel="noreferrer" aria-label={"Start discussion about " + r.title}>Start discussion ↗</a>
                  <a href={paperLink(r.doi)}>Open paper record</a>
                  <a href={"/audit?q=" + encodeURIComponent(r.doi)}>Scan this paper</a>
                </div>
              </article>
            ))}
          </div>

          {data.count > 0 && (
            <section className={s.watchCard}>
              {delta && watch && (
                <>
                  <h2>Since {watch.date.slice(0, 10)}</h2>
                  <p role="status">
                    {delta.changes.size
                      ? "Updates found for " + delta.changes.size + " of " + data.count + "."
                      : "No changes found in the records we could compare."}
                  </p>
                  {delta.incomplete && (
                    <p>Some checks were unavailable. Recheck later to compare the missing records.</p>
                  )}
                  {data.results
                    .filter((r) => delta.changes.has(r.query))
                    .map((r) => (
                      <p key={r.query}>
                        <a href={paperLink(r.doi)}>{r.title}</a> ·{" "}
                        {delta.changes.get(r.query)?.join(" · ")}
                      </p>
                    ))}
                </>
              )}
              {!watch && <h2>Check again before you cite</h2>}
              <p>
                Save one list of identifiers and result summaries in this browser. The original file stays private. Saving locally won’t start daily checks.
              </p>
              {!watch || delta ? (
                <div className={s.actionRow}>
                  <button
                    className="run"
                    type="button"
                    disabled={Boolean(delta?.incomplete)}
                    onClick={() => remember(snapshot(data.results, new Date().toISOString()))}
                  >
                    {watch ? "Use these results for future comparisons" : "Save reference list"}
                  </button>
                </div>
              ) : (
                <p>Forget your saved list first to store a different set of references.</p>
              )}
            </section>
          )}

          {data.count > 0 && <ReferenceMonitor ids={data.results.map((r) => r.query)} />}
        </section>
      )}

      <details className={s.disclosure}>
        <summary>Batch API for Zotero, publishers &amp; CI</summary>
        <div className={s.disclosureBody}>
          <p>
            Check up to 100 DOIs, PMIDs, or arXiv IDs in one CORS request. No API key needed:
          </p>
          <pre className={s.codeBlock}>{`curl -X POST https://pubbug.org/api/lookup \\
  -H 'Content-Type: application/json' \\
  -d '{"identifiers":["10.1055/a-2870-7457","10.1161/CIR.0000000000001193"],"checkRetractions":true}'`}</pre>
        </div>
      </details>
    </div>
  );
}
