"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Code2,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Search,
  ShieldAlert,
  Upload,
  XCircle,
} from "lucide-react";
import checksData from "../../data/checks.json";
import type { PaperAuditReport } from "@/lib/forensics/audit";
import {
  analyzeCsvText,
  analyzeXlsxBuffer,
  type SpreadsheetReport,
} from "@/lib/forensics/xray-sheet";
import {
  parseCsvCurves,
  type SpectrumCurve,
} from "@/lib/forensics/spectra";
import {
  unpackPdfFile,
  type ExtractedPdfPage,
} from "@/lib/forensics/pdf-extract";
import {
  sha256Hex,
  type ProofBundleInput,
} from "@/lib/forensics/proof-bundle";
import { ImageLens, type LabImageAsset } from "./lenses/ImageLens";
import { SpectraLens } from "./lenses/SpectraLens";
import { SpreadsheetLens } from "./lenses/SpreadsheetLens";
import { MathCodeLens } from "./lenses/MathCodeLens";
import { ProofBundleModal } from "./lenses/ProofBundleModal";

type CheckQueueItem = (typeof checksData)[number];
type Verdict = "confirmed" | "second_eyes" | "benign";
type LensTab = "overview" | "images" | "spectra" | "sheet" | "math";

interface QueuedFile {
  id: string;
  name: string;
  kind: "pdf" | "xlsx" | "csv" | "image" | "other";
  source: "local_folder" | "google_drive";
  file?: File;
  driveUrl?: string;
}

const VERDICT_STORAGE_KEY = "pubbug-lab-verdicts-v1";

function classifyFileName(name: string): QueuedFile["kind"] {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".xlsx")) return "xlsx";
  if (lower.endsWith(".csv") || lower.endsWith(".tsv") || lower.endsWith(".txt"))
    return "csv";
  if (/\.(png|jpe?g|webp|gif|bmp)$/.test(lower)) return "image";
  return "other";
}

function isDriveLink(raw: string): boolean {
  return /drive\.google\.com|docs\.google\.com\/spreadsheets/i.test(raw.trim());
}

const LENS_TABS: readonly LensTab[] = ["overview", "images", "spectra", "sheet", "math"];

function parseInitialLens(raw?: string): LensTab {
  if (raw && (LENS_TABS as readonly string[]).includes(raw)) return raw as LensTab;
  return "overview";
}

export function ForensicLab({
  initialQuery = "",
  initialLens,
}: {
  initialQuery?: string | undefined;
  initialLens?: string | undefined;
}) {
  const [queueSource, setQueueSource] = useState<"staged" | "drive">("staged");
  const [track, setTrack] = useState<"All" | "Figures" | "Data" | "Statistics" | "Methods">("All");
  const [queueSearch, setQueueSearch] = useState("");
  const [activeCheckIdx, setActiveCheckIdx] = useState(0);
  const [driveQueue, setDriveQueue] = useState<QueuedFile[]>([]);
  const [activeDriveId, setActiveDriveId] = useState<string>("");
  const [pendingRepoUrl, setPendingRepoUrl] = useState<string>("");

  const [verdicts, setVerdicts] = useState<Record<string, Verdict>>({});
  const [intakeInput, setIntakeInput] = useState(initialQuery);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [activeTab, setActiveTab] = useState<LensTab>(() => parseInitialLens(initialLens));
  const [auditReport, setAuditReport] = useState<PaperAuditReport | null>(null);
  const [pdfPages, setPdfPages] = useState<ExtractedPdfPage[]>([]);
  const [images, setImages] = useState<LabImageAsset[]>([]);
  const [curves, setCurves] = useState<SpectrumCurve[]>([]);
  const [sheetReport, setSheetReport] = useState<SpreadsheetReport | null>(null);
  const [sourceMeta, setSourceMeta] = useState<{
    name: string;
    hash: string;
  } | null>(null);
  const [proofBundle, setProofBundle] = useState<ProofBundleInput | null>(null);

  const folderInputRef = useRef<HTMLInputElement>(null);
  const ranInitial = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = localStorage.getItem(VERDICT_STORAGE_KEY);
        if (saved) setVerdicts(JSON.parse(saved) as Record<string, Verdict>);
      } catch {}
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const setVerdict = useCallback((key: string, v: Verdict) => {
    setVerdicts((prev) => {
      const next = { ...prev, [key]: v };
      try {
        localStorage.setItem(VERDICT_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const filteredChecks: CheckQueueItem[] = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    return checksData.filter((c) => {
      if (track !== "All" && c.group !== track) return false;
      if (!q) return true;
      return [c.question, c.title, c.journal, c.doi, c.location, c.group]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [track, queueSearch]);

  const currentCheck = filteredChecks[activeCheckIdx] || filteredChecks[0];
  const activeKey =
    queueSource === "drive" && activeDriveId
      ? `drive:${activeDriveId}`
      : currentCheck
        ? `check:${currentCheck.slug}`
        : auditReport?.paper.doi || "session";

  const activeVerdict = verdicts[activeKey];

  const scanIdentifierOrText = useCallback(async (rawInput: string, extraText = "") => {
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("Fetching metadata, full text, Crossref notices, and running forensic detectors…");
    try {
      const res = await fetch("/api/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: rawInput.trim(), extraText }),
      });
      const data = (await res.json()) as PaperAuditReport & { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not audit paper.");
      setAuditReport(data);
      const digest = await sha256Hex(data.paper.fullTextExcerpt || rawInput);
      setSourceMeta({ name: data.paper.doi || "paper-text", hash: digest });
      setStatusMsg(
        `Scanned ${data.scannedCharCount.toLocaleString()} chars · ${data.totalFlags} automated lead(s) found.`,
      );
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Scan failed.");
      setStatusMsg("");
    } finally {
      setBusy(false);
    }
  }, []);

  const ingestFileBytes = useCallback(async (
    buffer: ArrayBuffer,
    filename: string,
    mime = "",
  ) => {
    const kind = classifyFileName(filename);
    const digest = await sha256Hex(buffer);
    setSourceMeta({ name: filename, hash: digest });

    if (kind === "pdf" || mime.includes("pdf")) {
      setStatusMsg(`Unpacking ${filename}: extracting text, figure pages, and vector curves…`);
      const unpacked = await unpackPdfFile(buffer, filename);
      setPdfPages(unpacked.pages);
      if (unpacked.curves.length) {
        setCurves((prev) => [...unpacked.curves, ...prev.slice(0, 12)]);
      }
      if (unpacked.text.trim().length > 20) {
        await scanIdentifierOrText(unpacked.text.slice(0, 79000));
      }
      setStatusMsg(
        `Unpacked ${filename}: ${unpacked.pageCount} pages (${unpacked.pages.length} rendered for Image Lens, ${unpacked.curves.length} vector curves extracted).`,
      );
      return;
    }

    if (kind === "xlsx") {
      setStatusMsg(`Running Source Data X-Ray on ${filename}…`);
      const report = await analyzeXlsxBuffer(buffer, filename);
      setSheetReport(report);
      setActiveTab("sheet");
      const firstSheet = report.sheets[0];
      if (firstSheet && firstSheet.colCount >= 3 && firstSheet.rowCount >= 8) {
        const csvLines = firstSheet.rows
          .slice(0, 500)
          .map((r) => r.map((c) => c.value).join(","))
          .join("\n");
        const parsedCurves = parseCsvCurves(csvLines, filename);
        if (parsedCurves.length >= 2) {
          setCurves((prev) => [...parsedCurves, ...prev.slice(0, 12)]);
        }
      }
      setStatusMsg(
        `Scanned ${filename}: ${report.summary.sheetCount} sheets, ${report.summary.anomalyCount} anomalies flagged.`,
      );
      return;
    }

    if (kind === "csv") {
      const text = new TextDecoder("utf-8").decode(buffer);
      const report = analyzeCsvText(text, filename);
      setSheetReport(report);
      const parsedCurves = parseCsvCurves(text, filename);
      if (parsedCurves.length >= 2) {
        setCurves((prev) => [...parsedCurves, ...prev.slice(0, 12)]);
      }
      setActiveTab(report.anomalies.length > 0 ? "sheet" : "spectra");
      setStatusMsg(
        `Scanned ${filename}: ${report.summary.anomalyCount} spreadsheet anomalies, ${parsedCurves.length} numeric curves.`,
      );
      return;
    }

    if (kind === "image" || mime.startsWith("image/")) {
      const blob = new Blob([buffer], { type: mime || "image/png" });
      const url = URL.createObjectURL(blob);
      setImages((prev) => [
        { id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: filename, url, source: "Loaded into Lab" },
        ...prev,
      ]);
      setActiveTab("images");
      setStatusMsg(`Loaded ${filename} into Images & Blots microscope.`);
    }
  }, [scanIdentifierOrText]);

  async function handleDroppedFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (!files.length) return;
    setBusy(true);
    setErrorMsg("");
    try {
      const queued: QueuedFile[] = files
        .filter((f) => classifyFileName(f.name) !== "other")
        .map((f, idx) => ({
          id: `local-${Date.now()}-${idx}-${f.name}`,
          name: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name,
          kind: classifyFileName(f.name),
          source: "local_folder",
          file: f,
        }));

      const firstQueued = queued[0];
      if (queued.length > 1 && firstQueued && firstQueued.file) {
        setDriveQueue((prev) => [...queued, ...prev]);
        setQueueSource("drive");
        setActiveDriveId(firstQueued.id);
        setStatusMsg(
          `Lined up ${queued.length} files in your Folder Queue. Opening ${firstQueued.name}…`,
        );
        await ingestFileBytes(
          await firstQueued.file.arrayBuffer(),
          firstQueued.file.name,
          firstQueued.file.type,
        );
      } else {
        const f = files[0];
        if (f) {
          await ingestFileBytes(await f.arrayBuffer(), f.name, f.type);
        }
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Could not process file.");
    } finally {
      setBusy(false);
    }
  }

  const pullGoogleDrive = useCallback(async (rawUrl: string) => {
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("Pulling from Google Drive…");
    try {
      const res = await fetch(
        `/api/drive?url=${encodeURIComponent(rawUrl.trim())}`,
      );
      const ct = res.headers.get("content-type") || "";
      if (ct.includes("application/json")) {
        const json = (await res.json()) as {
          kind?: string;
          items?: Array<{ id: string; name: string; kind: QueuedFile["kind"]; url: string }>;
          hint?: string;
          error?: string;
        };
        if (!res.ok) throw new Error(json.error || "Google Drive pull failed.");
        if (json.kind === "folder") {
          const items: QueuedFile[] = (json.items || []).map((item) => ({
            id: `gdrive-${item.id}`,
            name: item.name,
            kind: item.kind,
            source: "google_drive",
            driveUrl: item.url,
          }));
          if (items.length === 0) {
            setErrorMsg(
              json.hint ||
                "No public files found in that folder. Try the Local Drive Folder picker for synced folders.",
            );
            setStatusMsg("");
          } else {
            setDriveQueue(items);
            setQueueSource("drive");
            setStatusMsg(
              `Lined up ${items.length} file(s) from Google Drive. Click any item to pull & scan.`,
            );
          }
          return;
        }
      }

      if (!res.ok) throw new Error("Could not download file from Google Drive.");
      const rawFilename =
        res.headers.get("x-pubbug-filename") || "google-drive-file";
      let filename = rawFilename;
      if (res.headers.get("x-pubbug-filename-encoding") === "uri") {
        try {
          filename = decodeURIComponent(rawFilename);
        } catch {
          filename = rawFilename;
        }
      }
      const buf = await res.arrayBuffer();
      await ingestFileBytes(buf, filename, ct);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Google Drive pull failed.");
      setStatusMsg("");
    } finally {
      setBusy(false);
    }
  }, [ingestFileBytes]);

  async function openQueuedDriveFile(item: QueuedFile) {
    setActiveDriveId(item.id);
    setBusy(true);
    setErrorMsg("");
    try {
      if (item.file) {
        await ingestFileBytes(
          await item.file.arrayBuffer(),
          item.file.name,
          item.file.type,
        );
      } else if (item.driveUrl) {
        await pullGoogleDrive(item.driveUrl);
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Could not open file.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUniversalSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = intakeInput.trim();
    if (!q) return;
    if (isDriveLink(q)) {
      await pullGoogleDrive(q);
      return;
    }
    if (/^https?:\/\/github\.com\//i.test(q)) {
      setPendingRepoUrl(q);
      setActiveTab("math");
      setStatusMsg("Scanning linked GitHub repository in Math & ML Code lens…");
      return;
    }
    await scanIdentifierOrText(q);
  }

  useEffect(() => {
    if (!initialQuery) return;
    const timer = setTimeout(() => {
      if (ranInitial.current) return;
      ranInitial.current = true;
      if (isDriveLink(initialQuery)) void pullGoogleDrive(initialQuery);
      else void scanIdentifierOrText(initialQuery);
    }, 0);
    return () => clearTimeout(timer);
  }, [initialQuery, pullGoogleDrive, scanIdentifierOrText]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "j" || e.key === "J") {
        if (queueSource === "staged") {
          setActiveCheckIdx((i) => Math.min(filteredChecks.length - 1, i + 1));
        }
      } else if (e.key === "k" || e.key === "K") {
        if (queueSource === "staged") {
          setActiveCheckIdx((i) => Math.max(0, i - 1));
        }
      } else if (e.key === "1") {
        setVerdict(activeKey, "confirmed");
      } else if (e.key === "2") {
        setVerdict(activeKey, "second_eyes");
      } else if (e.key === "3") {
        setVerdict(activeKey, "benign");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [queueSource, filteredChecks.length, activeKey, setVerdict]);

  const triagedCount = Object.keys(verdicts).length;
  const mathFlagCount = auditReport
    ? auditReport.numberChecks.length +
      auditReport.statChecks.length +
      auditReport.grimChecks.length +
      (auditReport.advancedChecks?.length || 0)
    : 0;
  const sheetFlagCount = sheetReport?.summary.anomalyCount || 0;
  const imageCount = images.length + pdfPages.length;

  function openProof(
    partial: Omit<ProofBundleInput, "doi" | "paperTitle" | "journal" | "year">,
  ) {
    setProofBundle({
      ...partial,
      doi: auditReport?.paper.source !== "raw" ? auditReport?.paper.doi : currentCheck?.doi,
      paperTitle: auditReport?.paper.title || currentCheck?.title,
      journal: auditReport?.paper.journal || currentCheck?.journal,
      year: auditReport?.paper.publishedYear || currentCheck?.year,
      sourceName: partial.sourceName || sourceMeta?.name,
      sourceHash: partial.sourceHash || sourceMeta?.hash,
      paperText: partial.paperText || auditReport?.paper.fullTextExcerpt,
    });
  }

  return (
    <div
      className={"lab-root" + (dragging ? " lab-dragging" : "")}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void handleDroppedFiles(e.dataTransfer.files);
      }}
    >
      <div className="lab-topbar">
        <div className="lab-topbar-left">
          <h1>Forensic Lab</h1>
          <span className="lab-topbar-sub">Compare figures, spectra, spreadsheets, and code locally.</span>
        </div>
        <span className="pill pill-muted">
          {triagedCount} triaged · J/K · 1/2/3
        </span>
      </div>

      <section className="card lab-intake">
        <div className="lab-intake-row">
          <form onSubmit={(e) => void handleUniversalSubmit(e)} className="search">
            <Search size={16} />
            <input
              type="text"
              value={intakeInput}
              onChange={(e) => setIntakeInput(e.target.value)}
              placeholder="DOI, PMID, arXiv ID, GitHub repo, or public Drive URL"
              aria-label="Paper identifier or Google Drive URL"
            />
            <button type="submit" disabled={busy || !intakeInput.trim()}>
              {busy ? "Loading…" : "Pull & scan"}
            </button>
          </form>

          <label className="run">
            <Upload size={14} />
            Files
            <input
              type="file"
              multiple
              accept=".pdf,.xlsx,.csv,.tsv,.txt,image/*"
              hidden
              onChange={(e) => {
                if (e.target.files) void handleDroppedFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
          <button
            type="button"
            className="run"
            onClick={() => folderInputRef.current?.click()}
          >
            <FolderOpen size={14} />
            Folder
          </button>
          <input
            ref={folderInputRef}
            type="file"
            hidden
            multiple
            {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            onChange={(e) => {
              if (e.target.files) void handleDroppedFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className="run"
            onClick={() => {
              const demo =
                "Table 2 reports Sensitivity = 88.1%, Specificity = 91.0%, Accuracy = 95.4%. Also Precision = 0.41, Recall = 0.87, F1 = 0.65. ANOVA showed F(1, 58) = 11.36, p < .001, partial eta-squared = 0.42. OR = 1.85 (95% CI 1.10 to 5.40).";
              setIntakeInput(demo);
              void scanIdentifierOrText(demo);
              setActiveTab("math");
            }}
          >
            Math demo
          </button>
        </div>

        {statusMsg && <p className="lab-status" role="status">{statusMsg}</p>}
        {errorMsg && <p role="alert">{errorMsg}</p>}
      </section>

      <div className="lab-layout">
        <aside className="card lab-sidebar" aria-label="Paper queue">
          <div className="lab-segmented" role="tablist" aria-label="Queue source">
            <button
              type="button"
              role="tab"
              aria-selected={queueSource === "staged"}
              className={queueSource === "staged" ? "active" : ""}
              onClick={() => setQueueSource("staged")}
            >
              Ready ({checksData.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={queueSource === "drive"}
              className={queueSource === "drive" ? "active" : ""}
              onClick={() => setQueueSource("drive")}
            >
              Folder ({driveQueue.length})
            </button>
          </div>

          {queueSource === "staged" ? (
            <>
              <input
                type="search"
                aria-label="Filter ready queue"
                placeholder="Filter journal, DOI, or topic…"
                value={queueSearch}
                onChange={(e) => {
                  setQueueSearch(e.target.value);
                  setActiveCheckIdx(0);
                }}
                style={{ marginBottom: 8 }}
              />
              <div className="filter-pills" style={{ marginBottom: 10, gap: 4 }}>
                {(["All", "Figures", "Data", "Statistics", "Methods"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={track === t ? "pill" : "pill pill-muted"}
                    style={{ border: "none", cursor: "pointer", padding: "3px 7px" }}
                    onClick={() => {
                      setTrack(t);
                      setActiveCheckIdx(0);
                    }}
                  >
                    {t === "Statistics" ? "Stats" : t}
                  </button>
                ))}
              </div>
              <div className="lab-queue-list">
                {filteredChecks.map((item, idx) => {
                  const v = verdicts[`check:${item.slug}`];
                  const active = idx === activeCheckIdx;
                  return (
                    <button
                      key={item.slug}
                      type="button"
                      className={"lab-queue-item" + (active ? " active" : "")}
                      onClick={() => {
                        setActiveCheckIdx(idx);
                        setIntakeInput(item.doi);
                      }}
                    >
                      <div className="lab-queue-top">
                        <span className="pill pill-muted">{item.group}</span>
                        {v && (
                          <span
                            className={
                              v === "confirmed"
                                ? "pill pill-retracted"
                                : v === "second_eyes"
                                  ? "pill pill-challenge"
                                  : "pill pill-verified"
                            }
                          >
                            {v === "confirmed"
                              ? "Confirmed"
                              : v === "second_eyes"
                                ? "2nd eyes"
                                : "Benign"}
                          </span>
                        )}
                      </div>
                      <strong>{item.question}</strong>
                      <small>
                        {item.journal} · {item.year}
                      </small>
                    </button>
                  );
                })}
              </div>
            </>
          ) : driveQueue.length === 0 ? (
            <div className="lens-empty">
              <p>
                No folder loaded yet. Click <strong>Folder</strong> above to pick a local directory, or paste a public{" "}
                <code>drive.google.com/drive/folders/…</code> link.
              </p>
            </div>
          ) : (
            <div className="lab-queue-list">
              {driveQueue.map((item) => {
                const active = item.id === activeDriveId;
                const v = verdicts[`drive:${item.id}`];
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={"lab-queue-item" + (active ? " active" : "")}
                    onClick={() => void openQueuedDriveFile(item)}
                  >
                    <div className="lab-queue-top">
                      <span className="pill">{item.kind.toUpperCase()}</span>
                      {v && <span className="pill pill-muted">{v}</span>}
                    </div>
                    <strong>{item.name}</strong>
                    <small>
                      {item.source === "google_drive"
                        ? "Google Drive · click to pull"
                        : "Local synced folder"}
                    </small>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        <div className="lab-main">
          {queueSource === "staged" && currentCheck && (
            <section className="card lab-active-paper">
              <div className="meta" style={{ justifyContent: "space-between" }}>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px 10px" }}>
                  <span className="pill">{currentCheck.group}</span>
                  <span>{currentCheck.location}</span>
                  <span>
                    {currentCheck.journal} · {currentCheck.year}
                  </span>
                  <a
                    href={"https://doi.org/" + currentCheck.doi}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {currentCheck.doi} ↗
                  </a>
                </div>
                <div style={{ display: "inline-flex", gap: 6 }}>
                  <button
                    type="button"
                    className="run compact-btn"
                    disabled={activeCheckIdx <= 0}
                    onClick={() => setActiveCheckIdx((i) => Math.max(0, i - 1))}
                  >
                    <ChevronLeft size={13} /> K
                  </button>
                  <button
                    type="button"
                    className="run compact-btn"
                    disabled={activeCheckIdx >= filteredChecks.length - 1}
                    onClick={() =>
                      setActiveCheckIdx((i) =>
                        Math.min(filteredChecks.length - 1, i + 1),
                      )
                    }
                  >
                    J <ChevronRight size={13} />
                  </button>
                </div>
              </div>
              <h2 style={{ marginTop: 4 }}>{currentCheck.question}</h2>
              <p style={{ marginBottom: 8 }}>{currentCheck.title}</p>
              <p className="lab-guided">
                <strong>Guided check:</strong> {currentCheck.steps}
              </p>
              <div className="actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setIntakeInput(currentCheck.doi);
                    void scanIdentifierOrText(currentCheck.doi);
                  }}
                >
                  Pull &amp; scan
                </button>
                <a
                  className="run"
                  href={"/cases/" + currentCheck.slug}
                >
                  Case discussion →
                </a>
                <a
                  className="run"
                  href={"/studio?q=" + encodeURIComponent(currentCheck.doi) + "#load"}
                >
                  Audit Studio →
                </a>
                <a
                  className="run"
                  href={
                    "https://pubpeer.com/search?q=" +
                    encodeURIComponent(currentCheck.doi)
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  PubPeer ↗
                </a>
              </div>
            </section>
          )}

          <div className="card lab-verdict-bar">
            <span className="lab-verdict-label">Triage:</span>
            <button
              type="button"
              className={activeVerdict === "confirmed" ? "cta compact-btn" : "run compact-btn"}
              onClick={() => setVerdict(activeKey, "confirmed")}
            >
              <CheckCircle2 size={13} /> 1 · Confirmed
            </button>
            <button
              type="button"
              className={activeVerdict === "second_eyes" ? "cta compact-btn" : "run compact-btn"}
              onClick={() => setVerdict(activeKey, "second_eyes")}
            >
              <Eye size={13} /> 2 · Second eyes
            </button>
            <button
              type="button"
              className={activeVerdict === "benign" ? "cta compact-btn" : "run compact-btn"}
              onClick={() => setVerdict(activeKey, "benign")}
            >
              <XCircle size={13} /> 3 · Benign
            </button>
            <button
              type="button"
              className="run compact-btn"
              style={{ marginLeft: "auto" }}
              onClick={() =>
                openProof({
                  lens:
                    activeTab === "images"
                      ? "Image / Blot"
                      : activeTab === "spectra"
                        ? "Spectra / Vector"
                        : activeTab === "sheet"
                          ? "Spreadsheet / Source Data"
                          : "Math / Tables",
                  location: currentCheck?.location || sourceMeta?.name || "Active paper",
                  summary:
                    currentCheck?.question ||
                    `Triage report (${mathFlagCount} math/stat leads, ${sheetFlagCount} spreadsheet anomalies).`,
                  observations: [
                    ...(auditReport?.advancedChecks || []).map(
                      (a) => `${a.label}: ${a.reported} vs ${a.computed}`,
                    ),
                    ...(sheetReport?.anomalies || [])
                      .slice(0, 5)
                      .map((a) => `${a.location}: ${a.title}`),
                  ].filter(Boolean),
                  caveats: (auditReport?.contextGuardrails || []).map(
                    (c) => `${c.label}: ${c.advice}`,
                  ),
                  contextChecks: (auditReport?.contextGuardrails || []).map(
                    (c) => c.label,
                  ),
                })
              }
            >
              <FileCheck2 size={14} /> Package proof
            </button>
          </div>

          {proofBundle && (
            <ProofBundleModal
              bundle={proofBundle}
              onClose={() => setProofBundle(null)}
            />
          )}

          <div className="lab-tabs" role="tablist" aria-label="Forensic lenses">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "overview"}
              className={activeTab === "overview" ? "active" : ""}
              onClick={() => setActiveTab("overview")}
            >
              <Layers size={14} /> Overview
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "images"}
              className={activeTab === "images" ? "active" : ""}
              onClick={() => setActiveTab("images")}
            >
              <ImageIcon size={14} /> Images
              {imageCount > 0 && <span className="tab-count">{imageCount}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "spectra"}
              className={activeTab === "spectra" ? "active" : ""}
              onClick={() => setActiveTab("spectra")}
            >
              <Activity size={14} /> Spectra
              {curves.length > 0 && <span className="tab-count">{curves.length}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "sheet"}
              className={activeTab === "sheet" ? "active" : ""}
              onClick={() => setActiveTab("sheet")}
            >
              <FileSpreadsheet size={14} /> Source Data
              {sheetFlagCount > 0 && <span className="tab-count">{sheetFlagCount}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "math"}
              className={activeTab === "math" ? "active" : ""}
              onClick={() => setActiveTab("math")}
            >
              <Code2 size={14} /> Math &amp; Code
              {mathFlagCount > 0 && <span className="tab-count">{mathFlagCount}</span>}
            </button>
          </div>

          {activeTab === "overview" && (
            <section className="card">
              <h2>Auto-Triage Summary &amp; False-Positive Guardrails</h2>
              {auditReport ? (
                <>
                  <p>
                    <strong>{auditReport.paper.title}</strong> ·{" "}
                    {auditReport.paper.fullTextSource} ·{" "}
                    {auditReport.scannedCharCount.toLocaleString()} chars ·{" "}
                    {auditReport.coverage?.tablesParsed ?? 0} table(s) parsed ·{" "}
                    {auditReport.paper.totalReferencesChecked} refs checked
                  </p>
                  {auditReport.coverage && auditReport.coverage.scope !== "full_text" && auditReport.coverage.scope !== "pasted_text" && (
                    <div className="notice" style={{ marginBottom: 12 }}>
                      <strong>Partial scan coverage ({auditReport.coverage.scope.replace("_", " ")}):</strong>{" "}
                      {auditReport.paper.fullTextFallbackReason ||
                        "Full article XML/tables were not available. Drop the PDF or paste tables in Math & Code for full table coverage."}
                    </div>
                  )}
                  {auditReport.coverage && auditReport.coverage.detectorErrors.length > 0 && (
                    <div className="notice" style={{ marginBottom: 12 }}>
                      <strong>Isolated detector skip:</strong>{" "}
                      {auditReport.coverage.detectorErrors.join(", ")} skipped on malformed input; remaining{" "}
                      {auditReport.coverage.detectorsRun - auditReport.coverage.detectorErrors.length} detectors completed cleanly.
                    </div>
                  )}
                  <div className="stats-strip">
                    <div
                      className={
                        auditReport.totalFlags > 0
                          ? "stat-box stat-danger"
                          : "stat-box stat-ok"
                      }
                    >
                      <strong>{auditReport.totalFlags}</strong>
                      <span>Text / math leads</span>
                    </div>
                    <div className="stat-box">
                      <strong>{imageCount}</strong>
                      <span>Figure pages / images</span>
                    </div>
                    <div className="stat-box">
                      <strong>{curves.length}</strong>
                      <span>Vector / CSV curves</span>
                    </div>
                    <div
                      className={
                        sheetFlagCount > 0 ? "stat-box stat-danger" : "stat-box"
                      }
                    >
                      <strong>{sheetFlagCount}</strong>
                      <span>Workbook anomalies</span>
                    </div>
                  </div>

                  {auditReport.paper.isRetracted && (
                    <div className="alert-retracted" role="alert" style={{ marginTop: 14 }}>
                      <div>
                        <strong>Paper marked retracted in OpenAlex / Crossref</strong>
                        <p>Verify the publisher notice before filing duplicate reports.</p>
                      </div>
                    </div>
                  )}

                  {auditReport.existingFindings.length > 0 && (
                    <div className="notice" style={{ marginTop: 14 }}>
                      <strong>Already on PubBug:</strong>{" "}
                      {auditReport.existingFindings.map((f) => (
                        <a key={f.id} href={"/pcve/" + f.id} style={{ marginRight: 10 }}>
                          {f.id} · {f.title}
                        </a>
                      ))}
                    </div>
                  )}

                  {(auditReport.contextGuardrails || []).length > 0 && (
                    <div className="lens-hits" style={{ marginTop: 14 }}>
                      <h3>
                        <ShieldAlert size={16} /> Benign-explanation context detected
                      </h3>
                      {auditReport.contextGuardrails.map((g) => (
                        <div key={g.id} className="notice">
                          <strong>{g.label}</strong>
                          <p style={{ margin: "4px 0" }}>{g.advice}</p>
                          <small>“{g.snippet}”</small>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="lens-empty" style={{ textAlign: "left", padding: "18px 20px" }}>
                  <p style={{ margin: "0 0 10px", color: "var(--ink)", fontWeight: 550 }}>
                    Ready to inspect {currentCheck ? currentCheck.journal : "a paper"} locally
                  </p>
                  <p style={{ margin: "0 0 14px", fontSize: 13.5 }}>
                    Pull the paper’s open full text, figures, and source files into this browser, or drop local PDFs, images, and <code>.xlsx</code> workbooks anywhere on this panel.
                  </p>
                  {currentCheck && (
                    <div className="actions">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setIntakeInput(currentCheck.doi);
                          void scanIdentifierOrText(currentCheck.doi);
                        }}
                      >
                        Pull &amp; scan {currentCheck.doi}
                      </button>
                      <button
                        type="button"
                        className="run"
                        onClick={() => setActiveTab("sheet")}
                      >
                        Open Source Data lens
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {activeTab === "images" && (
            <ImageLens
              images={images}
              pdfPages={pdfPages}
              onAddImages={(added) =>
                setImages((prev) => {
                  const ids = new Set(added.map((a) => a.id));
                  return [...added, ...prev.filter((p) => !ids.has(p.id))];
                })
              }
              onPackageProof={openProof}
            />
          )}

          {activeTab === "spectra" && (
            <SpectraLens
              curves={curves}
              onAddCurves={(added) =>
                setCurves((prev) => {
                  const ids = new Set(added.map((a) => a.id));
                  return [...added, ...prev.filter((p) => !ids.has(p.id))];
                })
              }
              onPackageProof={openProof}
            />
          )}

          {activeTab === "sheet" && (
            <SpreadsheetLens
              report={sheetReport}
              onReport={setSheetReport}
              onPackageProof={openProof}
            />
          )}

          {activeTab === "math" && (
            <MathCodeLens
              auditReport={auditReport}
              initialRepoUrl={pendingRepoUrl}
              onPackageProof={openProof}
            />
          )}
        </div>
      </div>
    </div>
  );
}
