"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  FolderOpen,
  ShieldCheck,
  FileCheck2,
  AlertTriangle,
  ExternalLink,
  RefreshCw,
  Terminal,
  Trash2,
} from "lucide-react";
import type { Source } from "@/lib/author-review";
import { renderDossierMarkdown, DEFAULT_DOSSIER_FILENAME } from "@/lib/dissertation-workspace/dossier-core";
import {
  generateCodecheckCertificateHtml,
  generateCodecheckYaml,
  generateSsdeReadmeMarkdown,
} from "@/lib/dissertation-workspace/exporters-core";
import {
  FsAccessWorkspaceStore,
  isFsAccessSupported,
  pickLocalDirectoryHandle,
} from "@/lib/dissertation-workspace/fs-access-store";
import { evaluateTwoHypothesisRubric, scanOutboundEgress } from "@/lib/dissertation-workspace/gates-core";
import { evaluateChapterStalenessFromStore } from "@/lib/dissertation-workspace/hash-graph-core";
import { IndexedDbWorkspaceStore } from "@/lib/dissertation-workspace/indexeddb-store";
import {
  isSupportedScript,
  scanProjectPreflightFromStore,
} from "@/lib/dissertation-workspace/preflight-core";
import {
  buildCoverageWarning,
  computeChapterBindingCoverage,
} from "@/lib/dissertation-workspace/provenance";
import {
  buildPubBugHandoff,
  buildPubBugScreenHandoff,
  extractProjectReferenceIdentifiersFromStore,
  isValidPubBugDoi,
  normalizeDoi,
} from "@/lib/dissertation-workspace/pubbug-handoff";
import {
  MANIFEST_FILENAME,
  type ChapterEntry,
  type ChapterStaleness,
  type DisagreementEntry,
  type ExhibitBinding,
  type ProjectPreflightReport,
  type ThesisManifest,
  type WorkspaceStatus,
  type WorkspaceStore,
} from "@/lib/dissertation-workspace/types";
import { stringifyYaml } from "@/lib/dissertation-workspace/yaml";
import s from "./review.module.css";
import ws from "./dissertation-workspace.module.css";

interface Props {
  sources: Source[];
  onClose?: () => void;
}

const OUTPUT_FILE_RE = /\.(?:csv|tsv|json|png|svg|pdf|xlsx|txt|rds|rdata)$/i;

function triggerDownload(filename: string, content: string, mime = "text/plain"): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function sanitizeRelName(raw: string): string {
  return String(raw || "file.txt")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/\.\.+/g, "_")
    .trim();
}

export default function DissertationWorkspacePanel({ sources, onClose }: Props) {
  const [idbStore] = useState(() => new IndexedDbWorkspaceStore("author-review-default"));
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fsStore, setFsStore] = useState<FsAccessWorkspaceStore | null>(null);
  const [storageTier, setStorageTier] = useState<"indexeddb" | "fs-access">("indexeddb");
  const [fsSupported] = useState(() => isFsAccessSupported());
  const [lastCheckedAt, setLastCheckedAt] = useState("");

  const [title, setTitle] = useState("Untitled Dissertation Draft");
  const [author, setAuthor] = useState("");
  const [doi, setDoi] = useState("");
  const [mode, setMode] = useState<"author_draft" | "external_replication">("author_draft");

  const [storedFiles, setStoredFiles] = useState<string[]>([]);
  const [pinnedHashes, setPinnedHashes] = useState<Record<string, string>>({});
  const [staleness, setStaleness] = useState<ChapterStaleness | null>(null);
  const [preflight, setPreflight] = useState<ProjectPreflightReport | null>(null);
  const [extractedRefs, setExtractedRefs] = useState<{
    identifiers: string[];
    totalFound: number;
    sources: Array<{ path: string; count: number }>;
  }>({ identifiers: [], totalFound: 0, sources: [] });

  const [totalPages, setTotalPages] = useState(0);
  const [skippedPages, setSkippedPages] = useState(0);

  const [disagreements, setDisagreements] = useState<DisagreementEntry[]>([]);
  const [newExhibit, setNewExhibit] = useState("Table 1.1");
  const [newReported, setNewReported] = useState("");
  const [newComputed, setNewComputed] = useState("");
  const [newH1, setNewH1] = useState("");
  const [newH2, setNewH2] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const activeStore: WorkspaceStore = useMemo(() => {
    if (storageTier === "fs-access" && fsStore) return fsStore;
    return idbStore;
  }, [storageTier, fsStore, idbStore]);

  const computeSnapshot = useCallback(
    async (store: WorkspaceStore) => {
      const files = store.listFiles ? await store.listFiles() : [];
      const outFiles = files.filter((f) => OUTPUT_FILE_RE.test(f) && !isSupportedScript(f));
      const nextBindings: ExhibitBinding[] = outFiles.map((file, idx) => ({
        exhibit: `Exhibit ${idx + 1} (${file})`,
        output_files: [file],
        pinned_output_sha256: pinnedHashes[file] ?? "",
      }));
      const docFiles = files.filter((f) => !isSupportedScript(f) && !OUTPUT_FILE_RE.test(f));
      const scriptFiles = files.filter((f) => isSupportedScript(f));
      const ch: ChapterEntry = {
        id: "ch-1",
        title: title || "Main Draft",
        status: "drafting",
        sources: docFiles.length > 0 ? docFiles : files.slice(0, 1),
        supplements: scriptFiles,
        bindings: nextBindings,
      };
      const [staleRes, preflightRes, refRes] = await Promise.all([
        evaluateChapterStalenessFromStore(store, ch),
        scanProjectPreflightFromStore(store, scriptFiles),
        extractProjectReferenceIdentifiersFromStore(store, {
          candidatePaths: files,
          excludeDoi: doi ? normalizeDoi(doi) : "",
        }),
      ]);
      return {
        files,
        staleRes,
        preflightRes,
        refs: {
          identifiers: refRes.identifiers,
          totalFound: refRes.totalFound,
          sources: refRes.sources,
        },
        checkedAt: new Date().toISOString(),
      };
    },
    [pinnedHashes, title, doi],
  );

  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    void (async () => {
      const snap = await computeSnapshot(activeStore);
      if (cancelled) return;
      setStoredFiles(snap.files);
      setStaleness(snap.staleRes);
      setPreflight(snap.preflightRes);
      setExtractedRefs(snap.refs);
      setLastCheckedAt(snap.checkedAt);
    })().catch(() => {
      if (!cancelled) setStatusMessage("Could not read the workspace. Check access and try again.");
    }).finally(() => {
      if (!cancelled) setBusy(false);
    });
    return () => {
      cancelled = true;
    };
  }, [revision, activeStore, computeSnapshot]);

  const bindings: ExhibitBinding[] = useMemo(() => {
    const outFiles = storedFiles.filter((f) => OUTPUT_FILE_RE.test(f) && !isSupportedScript(f));
    return outFiles.map((file, idx) => ({
      exhibit: `Exhibit ${idx + 1} (${file})`,
      output_files: [file],
      pinned_output_sha256: pinnedHashes[file] ?? "",
    }));
  }, [storedFiles, pinnedHashes]);

  const activeChapter: ChapterEntry = useMemo(() => {
    const docFiles = storedFiles.filter((f) => !isSupportedScript(f) && !OUTPUT_FILE_RE.test(f));
    const scriptFiles = storedFiles.filter((f) => isSupportedScript(f));
    return {
      id: "ch-1",
      title: title || "Main Draft",
      status: staleness?.isStale ? "stale" : Object.keys(pinnedHashes).length > 0 ? "verified" : "drafting",
      sources: docFiles.length > 0 ? docFiles : storedFiles.slice(0, 1),
      supplements: scriptFiles,
      checks: ["inventory", "audit", "preflight"],
      bindings,
      lean_dirs: [],
    };
  }, [storedFiles, title, staleness, pinnedHashes, bindings]);

  function refreshAnalysis() {
    setRevision((value) => value + 1);
  }

  const coverageWarning = useMemo(() => {
    if (totalPages <= 0) return null;
    const clampedSkipped = Math.min(skippedPages, totalPages);
    const ratio = clampedSkipped / totalPages;
    return buildCoverageWarning({
      totalPages,
      skippedPages: clampedSkipped,
      auditedPages: totalPages - clampedSkipped,
      skippedRatio: ratio,
      skippedPct: Math.round(ratio * 1000) / 10,
      skippedSections: [],
    });
  }, [totalPages, skippedPages]);

  const manifest: ThesisManifest = useMemo(
    () => ({
      schema_version: 1,
      title,
      author,
      ...(doi && isValidPubBugDoi(normalizeDoi(doi)) ? { doi: normalizeDoi(doi) } : {}),
      mode,
      root_document: activeChapter.sources[0] || "",
      engine: {
        pubbug_bin: "auto",
        allow_network: false,
      },
      chapters: [activeChapter],
      jobs: [],
      invariants: {
        expected_samples: [],
        allow_partial_chapters: mode !== "external_replication",
      },
      disagreements,
      blockers: [],
    }),
    [title, author, doi, mode, activeChapter, disagreements],
  );

  const workspaceStatus: WorkspaceStatus = useMemo(() => {
    const fallbackStaleness: ChapterStaleness = staleness ?? {
      chapterId: activeChapter.id,
      sourcesCombinedSha256: "",
      supplementsCombinedSha256: "",
      missingSources: [],
      missingSupplements: [],
      bindings: [],
      staleCount: 0,
      missingOutputCount: 0,
      unpinnedCount: 0,
      isStale: false,
    };
    const openDis = disagreements.filter((d) => d.status === "open").length;
    const bindingCov = computeChapterBindingCoverage(activeChapter, null);
    return {
      manifest,
      chapters: [
        {
          ...activeChapter,
          staleness: fallbackStaleness,
          bindingCoverage: bindingCov,
          openDisagreements: openDis,
        },
      ],
      lastCheck: preflight
        ? {
            ...(lastCheckedAt ? { checkedAt: lastCheckedAt } : {}),
            preflight,
            coverage_warning: coverageWarning,
            rollup: {
              totalFlags: preflight.summary.defects,
              totalStaleBindings: fallbackStaleness.staleCount,
              coverage_warning: coverageWarning,
            },
          }
        : null,
      validation: { valid: true, errors: [] },
      coverage_warning: coverageWarning,
      summary: {
        totalChapters: 1,
        verified: activeChapter.status === "verified" ? 1 : 0,
        stale: fallbackStaleness.isStale ? 1 : 0,
        drafting: activeChapter.status === "drafting" ? 1 : 0,
        ready: 0,
        planned: 0,
        openDisagreements: openDis,
        totalBlockers: 0,
      },
    };
  }, [manifest, activeChapter, staleness, disagreements, preflight, coverageWarning, lastCheckedAt]);

  const screenHandoff = useMemo(
    () =>
      buildPubBugScreenHandoff({
        identifiers: extractedRefs.identifiers,
        origin: typeof window !== "undefined" ? window.location.origin : "https://pubbug.org",
      }),
    [extractedRefs.identifiers],
  );

  const studioHandoff = useMemo(() => {
    const norm = normalizeDoi(doi);
    if (!isValidPubBugDoi(norm)) return null;
    return buildPubBugHandoff({
      doi: norm,
      title,
      disagreement: disagreements[0] ?? null,
      origin: typeof window !== "undefined" ? window.location.origin : "https://pubbug.org",
    });
  }, [doi, title, disagreements]);

  async function handleAddFiles(files: File[]) {
    if (!files.length) return;
    setBusy(true);
    try {
      for (const file of files) {
        const rel = sanitizeRelName(file.webkitRelativePath || file.name);
        await idbStore.writeBytes(rel, new Uint8Array(await file.arrayBuffer()));
      }
      setStatusMessage("Added files to this browser. Reset the workspace to remove them.");
    } catch {
      setStatusMessage("Could not save all files. Check the available browser storage.");
    } finally {
      refreshAnalysis();
    }
  }

  async function handleLinkFolder() {
    const handle = await pickLocalDirectoryHandle();
    if (!handle) {
      setStatusMessage("No folder selected.");
      return;
    }
    const nextStore = new FsAccessWorkspaceStore(handle);
    setFsStore(nextStore);
    setStorageTier("fs-access");
    setStatusMessage(`Linked local folder "${handle.name}" (read-only live browser access).`);
  }

  function handlePinCurrentHashes() {
    if (!staleness) return;
    const next: Record<string, string> = { ...pinnedHashes };
    let count = 0;
    for (const b of staleness.bindings) {
      const firstFile = b.output_files[0];
      if (firstFile && b.current_output_sha256) {
        next[firstFile] = b.current_output_sha256;
        count++;
      }
    }
    setPinnedHashes(next);
    setStatusMessage(
      count > 0
        ? `Pinned SHA-256 hashes for ${count} output file(s). Future edits will trigger stale-exhibit alerts.`
        : "Add output files (.csv, .json, .png, etc.) to pin exhibit hashes.",
    );
  }

  function handleAddDisagreement() {
    if (!newReported.trim() && !newComputed.trim()) return;
    const egress = scanOutboundEgress(`${newReported}\n${newComputed}\n${newH1}\n${newH2}`);
    const entry: DisagreementEntry = {
      id: `dis-${disagreements.length + 1}`,
      chapter: "ch-1",
      exhibit: newExhibit.trim() || "Table 1.1",
      reported: newReported.trim(),
      computed: newComputed.trim(),
      source_detector: "author-workspace",
      status: "open",
      hypotheses: [
        ...(newH1.trim()
          ? [{ side: "ours", statement: newH1.trim(), tested: true, outcome: "Tested first" }]
          : []),
        ...(newH2.trim()
          ? [{ side: "draft", statement: newH2.trim(), tested: false, outcome: "Pending check" }]
          : []),
      ],
      resolution: "",
    };
    const rubric = evaluateTwoHypothesisRubric(entry, { strict: false });
    setDisagreements((prev) => [...prev, entry]);
    setNewReported("");
    setNewComputed("");
    setNewH1("");
    setNewH2("");
    setStatusMessage(
      egress.clean
        ? `Added ${entry.id} (${rubric.passed ? "Two-Hypothesis rubric satisfied" : "H1/H2 incomplete — kept open"}).`
        : `Added ${entry.id} locally. Note: ${egress.findings.length} potential path/PII pattern(s) flagged by local egress scanner.`,
    );
  }

  async function handleClearWorkspace() {
    if (storageTier === "indexeddb") {
      try {
        await idbStore.clearProject();
      } catch {
        setStatusMessage("Could not clear the saved files. Check browser storage and try again.");
        return;
      }
    }
    setFsStore(null);
    setStorageTier("indexeddb");
    setPinnedHashes({});
    setDisagreements([]);
    setStoredFiles([]);
    setTitle("Untitled Dissertation Draft");
    setAuthor("");
    setDoi("");
    setTotalPages(0);
    setSkippedPages(0);
    setNewReported("");
    setNewComputed("");
    setNewH1("");
    setNewH2("");
    setNewExhibit("Table 1.1");
    setMode("author_draft");
    setStatusMessage(fsStore ? "Folder disconnected. Local files are unchanged." : "Cleared browser dissertation workspace.");
    refreshAnalysis();
  }

  const scriptCount = storedFiles.filter((f) => isSupportedScript(f)).length;
  const defectCount = preflight?.summary.defects ?? 0;
  const staleCount = staleness?.staleCount ?? 0;

  return (
    <section className={ws.panel} aria-label="Dissertation Workspace">
      <div className={ws.header}>
        <div>
          <h2>Dissertation workspace</h2>
          <small>
            Check your draft without uploading it. Files you add here stay in this browser until you reset the workspace. Clearing the manuscript review leaves saved files here.
          </small>
        </div>
        <div className={ws.badgeRow}>
          <span className={`${ws.badge} ${ws.badgeGood}`}>
            <ShieldCheck size={14} />
            {storageTier === "fs-access" && fsStore
              ? `Linked folder (${fsStore.rootName})`
              : "Browser storage"}
          </span>
          {onClose && (
            <button type="button" className={s.soft} onClick={onClose}>
              Hide workspace
            </button>
          )}
        </div>
      </div>

      <div className={ws.toolbar}>
        <button
          type="button"
          disabled={busy || !!fsStore}
          onClick={() => fileInputRef.current?.click()}
        >
          <FolderOpen size={16} /> Add draft, scripts &amp; outputs
        </button>
        {!fsStore && sources.some((src) => src.text.trim()) && (
          <button type="button" className={s.soft} disabled={busy}
            onClick={() => void handleAddFiles(sources.filter((src) => src.text.trim()).map(
              (src) => new File([src.text], src.name || "manuscript.txt"),
            ))}>
            Save review text in this browser
          </button>
        )}
        <input
          ref={fileInputRef}
          hidden
          type="file"
          multiple
          aria-label="Add dissertation workspace files"
          onChange={(e) => {
            void handleAddFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        {fsSupported && !fsStore && (
          <button type="button" className={s.soft} disabled={busy} onClick={() => void handleLinkFolder()}>
            Link local folder (Chrome/Edge)
          </button>

        )}
        <button type="button" className={s.soft} onClick={refreshAnalysis} disabled={busy}>
          <RefreshCw size={15} /> {busy ? "Scanning…" : "Re-scan hashes & scripts"}
        </button>
        <button type="button" className={s.soft} onClick={handlePinCurrentHashes}>
          <FileCheck2 size={15} /> Pin exhibit SHA-256 hashes
        </button>
        {(storedFiles.length > 0 || fsStore) && (
          <button type="button" className={s.soft} disabled={busy} onClick={() => void handleClearWorkspace()}>
            <Trash2 size={15} /> {fsStore ? "Disconnect folder" : "Reset workspace"}
          </button>
        )}
      </div>

      {statusMessage && <small role="status">{statusMessage}</small>}

      <div className={ws.gridForm}>
        <label>
          Dissertation / Draft title
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          Author (optional)
          <input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Your name" />
        </label>
        <label>
          Workflow mode
          <select
            value={mode}
            onChange={(e) =>
              setMode(
                e.target.value === "external_replication"
                  ? "external_replication"
                  : "author_draft",
              )
            }
          >
            <option value="author_draft">Author draft (private, no DOI)</option>
            <option value="external_replication">External replication (published work)</option>
          </select>
        </label>
        <label>
          Published DOI (optional — only if already published)
          <input
            value={doi}
            onChange={(e) => setDoi(e.target.value)}
            placeholder="Leave blank for unpublished drafts"
          />
        </label>
      </div>

      <div className={ws.metrics}>
        <div className={ws.metric}>
          <span className={ws.metricLabel}>Tracked local files</span>
          <span className={ws.metricValue}>{storedFiles.length}</span>
        </div>
        <div className={ws.metric}>
          <span className={ws.metricLabel}>Analysis scripts</span>
          <span className={ws.metricValue}>{scriptCount}</span>
        </div>
        <div className={ws.metric}>
          <span className={ws.metricLabel}>Portability defects</span>
          <span className={ws.metricValue}>{defectCount}</span>
        </div>
        <div className={ws.metric}>
          <span className={ws.metricLabel}>Stale exhibits</span>
          <span className={ws.metricValue}>{staleCount}</span>
        </div>
        <div className={ws.metric}>
          <span className={ws.metricLabel}>Cited IDs found</span>
          <span className={ws.metricValue}>{extractedRefs.totalFound}</span>
        </div>
      </div>

      {coverageWarning && (
        <div className={ws.alertBox} role="alert">
          <AlertTriangle size={15} /> <strong>Incomplete scan coverage:</strong>{" "}
          {coverageWarning.message}
        </div>
      )}

      <div className={ws.section}>
        <h3>1. 7-Rule Script Portability Preflight</h3>
        {!preflight || preflight.scannedFiles.length === 0 ? (
          <small>
            Add R (<code>.R</code>), Python (<code>.py</code>), Stata (<code>.do</code>), Julia (
            <code>.jl</code>), or Mplus (<code>.inp</code>) scripts above to check for hardcoded
            paths, missing seeds, network downloads, or absolute working directories.
          </small>
        ) : preflight.findings.length === 0 ? (
          <p>
            <span className={`${ws.badge} ${ws.badgeGood}`}>
              Clean · {preflight.scannedFiles.length} script(s) passed all 7 portability checks
            </span>
          </p>
        ) : (
          <div className={ws.tableWrap}>
            <table className={ws.table}>
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Script</th>
                  <th>Rule</th>
                  <th>Detail &amp; Lossless Fix</th>
                </tr>
              </thead>
              <tbody>
                {preflight.findings.map((f) => (
                  <tr key={`${f.file}:${f.line}:${f.rule}:${f.message}`}>
                    <td>
                      <span
                        className={`${ws.badge} ${
                          f.severity === "P0" || f.severity === "P1" ? ws.badgeAlert : ws.badgeWarn
                        }`}
                      >
                        {f.severity}
                      </span>
                    </td>
                    <td className={ws.mono}>
                      {f.file}:{f.line}
                    </td>
                    <td className={ws.mono}>{f.rule}</td>
                    <td>
                      {f.message}
                      <br />
                      <small>{f.losslessFixHint}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className={ws.section}>
        <h3>2. SHA-256 Exhibit Freshness &amp; Output Bindings</h3>
        {!staleness || staleness.bindings.length === 0 ? (
          <small>
            Drop output tables or figures (<code>.csv</code>, <code>.json</code>, <code>.png</code>,{" "}
            <code>.svg</code>) to bind them to chapter exhibits and detect stale numbers whenever an
            analysis output changes.
          </small>
        ) : (
          <div className={ws.tableWrap}>
            <table className={ws.table}>
              <thead>
                <tr>
                  <th>Exhibit</th>
                  <th>Status</th>
                  <th>Output File</th>
                  <th>Current SHA-256</th>
                </tr>
              </thead>
              <tbody>
                {staleness.bindings.map((b) => (
                  <tr key={b.exhibit}>
                    <td>{b.exhibit}</td>
                    <td>
                      <span
                        className={`${ws.badge} ${
                          b.state === "in_sync"
                            ? ws.badgeGood
                            : b.state === "stale" || b.state === "missing_output"
                              ? ws.badgeAlert
                              : ws.badgeWarn
                        }`}
                      >
                        {b.state}
                      </span>
                    </td>
                    <td className={ws.mono}>{b.output_files.join(", ")}</td>
                    <td className={ws.mono}>
                      {b.current_output_sha256 ? b.current_output_sha256.slice(0, 12) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className={ws.section}>
        <h3>3. Two-Hypothesis Disagreement Ledger (H1: Ours before H2: Draft)</h3>
        <div className={ws.gridForm}>
          <label>
            Exhibit / Table
            <input value={newExhibit} onChange={(e) => setNewExhibit(e.target.value)} />
          </label>
          <label>
            Printed value in draft
            <input
              value={newReported}
              onChange={(e) => setNewReported(e.target.value)}
              placeholder="e.g. t(38) = 4.20, p = 0.45"
            />
          </label>
          <label>
            Recomputed value
            <input
              value={newComputed}
              onChange={(e) => setNewComputed(e.target.value)}
              placeholder="e.g. p = 0.00015"
            />
          </label>
          <label>
            H1 (check our script/formula first)
            <input
              value={newH1}
              onChange={(e) => setNewH1(e.target.value)}
              placeholder="Checked two-tailed vs one-tailed & df"
            />
          </label>
          <label>
            H2 (manuscript discrepancy)
            <input
              value={newH2}
              onChange={(e) => setNewH2(e.target.value)}
              placeholder="Possible transcription error in prose"
            />
          </label>
        </div>
        <button type="button" className={s.soft} onClick={handleAddDisagreement}>
          Record disagreement locally
        </button>
        {disagreements.length > 0 && (
          <div className={ws.tableWrap}>
            <table className={ws.table}>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Exhibit</th>
                  <th>Printed vs. Computed</th>
                  <th>Rubric</th>
                </tr>
              </thead>
              <tbody>
                {disagreements.map((d) => {
                  const rubric = evaluateTwoHypothesisRubric(d, { strict: false });
                  return (
                    <tr key={d.id}>
                      <td className={ws.mono}>{d.id}</td>
                      <td>{d.exhibit}</td>
                      <td>
                        {d.reported} → <strong>{d.computed}</strong>
                      </td>
                      <td>
                        <span className={`${ws.badge} ${rubric.passed ? ws.badgeGood : ws.badgeWarn}`}>
                          {rubric.passed ? "H1+H2 logged" : "Needs H1+H2"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className={ws.section}>
        <h3>4. Downloads &amp; Committee Artifacts (100% Local)</h3>
        <div className={ws.toolbar}>
          <button
            type="button"
            className={s.soft}
            onClick={() =>
              triggerDownload(
                DEFAULT_DOSSIER_FILENAME,
                renderDossierMarkdown(workspaceStatus),
                "text/markdown",
              )
            }
          >
            <Download size={15} /> Committee Appendix (.md)
          </button>
          <button
            type="button"
            className={s.soft}
            onClick={() =>
              triggerDownload("codecheck.yml", generateCodecheckYaml(workspaceStatus), "text/yaml")
            }
          >
            <Download size={15} /> CODECHECK (.yml)
          </button>
          <button
            type="button"
            className={s.soft}
            onClick={() =>
              triggerDownload(
                "VERIFICATION-CERTIFICATE.html",
                generateCodecheckCertificateHtml(workspaceStatus),
                "text/html",
              )
            }
          >
            <Download size={15} /> CODECHECK Certificate (.html)
          </button>
          <button
            type="button"
            className={s.soft}
            onClick={() =>
              triggerDownload(
                "REPLICATION-README.md",
                generateSsdeReadmeMarkdown(workspaceStatus),
                "text/markdown",
              )
            }
          >
            <Download size={15} /> SSDE Replication README (.md)
          </button>
          <button
            type="button"
            className={s.soft}
            onClick={() =>
              triggerDownload(MANIFEST_FILENAME, stringifyYaml(manifest), "text/yaml")
            }
          >
            <Download size={15} /> Export thesis.yaml
          </button>
        </div>
      </div>

      <div className={ws.section}>
        <h3>5. Opt-In Published Bridges (Never Automatic)</h3>
        <div className={ws.toolbar}>
          {screenHandoff.eligible ? (
            <a
              href={screenHandoff.url}
              target="_blank"
              rel="noreferrer"
              className={ws.badge}
            >
              <ExternalLink size={14} /> Screen {screenHandoff.count} cited reference(s) on /screen
            </a>
          ) : (
            <small>
              Add a <code>.bib</code>, <code>.ris</code>, or reference section with DOIs/PMIDs/arXiv
              IDs to enable one-click retraction screening (sends ONLY public IDs, never draft
              prose).
            </small>
          )}
          {studioHandoff && studioHandoff.eligible && (
            <a
              href={studioHandoff.url}
              target="_blank"
              rel="noreferrer"
              className={`${ws.badge} ${ws.badgeGood}`}
            >
              <ExternalLink size={14} /> Open published DOI in PubBug Studio
            </a>
          )}
        </div>
        <details>
          <summary>Check PDF page-coverage guardrail (&gt;40% skipped-pages alert)</summary>
          <div className={ws.gridForm}>
            <label>
              Total PDF pages
              <input
                type="number"
                min={0}
                value={totalPages}
                onChange={(e) => setTotalPages(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
            <label>
              Skipped / unscanned pages
              <input
                type="number"
                min={0}
                value={skippedPages}
                onChange={(e) => setSkippedPages(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
          </div>
        </details>
      </div>

      <div className={ws.section}>
        <h3>
          <Terminal size={15} /> Tier 3 Local CLI (Deterministic 2× Rehearsal &amp; Full PDF UI)
        </h3>
        <small>
          For clean-environment 2× determinism rehearsals, multi-hundred-page PDF rendering, or
          local shell execution, run the unified CLI directly on your machine:
        </small>
        <div className={ws.codeBlock}>
          {[
            "# Instant ad hoc no-DOI check (zero config files created):",
            "pubbug dissertation check ./chapter-1.pdf",
            "",
            "# Or launch the local offline visual workbench (127.0.0.1 only):",
            "pubbug dissertation app --open",
            "",
            "# Run 2x clean-env determinism rehearsal on a declared compute job:",
            "pubbug dissertation rehearse <job-id> --approve",
          ].join("\n")}
        </div>
      </div>
    </section>
  );
}
