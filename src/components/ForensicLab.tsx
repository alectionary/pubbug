"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Bot,
  Check,
  Code2,
  Copy,
  FileSpreadsheet,
  FolderOpen,
  Image as ImageIcon,
  Search,
  Upload,
  X,
} from "lucide-react";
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

type LensTab = "images" | "spectra" | "sheet" | "math";

interface QueuedFile {
  id: string;
  name: string;
  kind: "pdf" | "xlsx" | "csv" | "image" | "other";
  source: "local_folder" | "google_drive";
  file?: File;
  driveUrl?: string;
}

const SAMPLE_MATH_TEXT =
  "Table 2 reports Sensitivity = 88.1%, Specificity = 91.0%, Accuracy = 95.4%. Also Precision = 0.41, Recall = 0.87, F1 = 0.65. ANOVA showed F(1, 58) = 11.36, p < .001, partial eta-squared = 0.42. OR = 1.85 (95% CI 1.10 to 5.40).";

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

const LENS_TABS: readonly LensTab[] = ["images", "spectra", "sheet", "math"];

function parseInitialLens(raw?: string, initialQuery?: string): LensTab {
  if (raw && (LENS_TABS as readonly string[]).includes(raw)) return raw as LensTab;
  if (initialQuery && !isDriveLink(initialQuery)) return "math";
  return "images";
}

export function ForensicLab({
  initialQuery = "",
  initialLens,
}: {
  initialQuery?: string | undefined;
  initialLens?: string | undefined;
}) {
  const [fileQueue, setFileQueue] = useState<QueuedFile[]>([]);
  const [activeFileId, setActiveFileId] = useState<string>("");
  const [pendingRepoUrl, setPendingRepoUrl] = useState<string>("");

  const [intakeInput, setIntakeInput] = useState(initialQuery);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [activeTab, setActiveTab] = useState<LensTab>(() =>
    parseInitialLens(initialLens, initialQuery),
  );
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
  const [showAgentPanel, setShowAgentPanel] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const folderInputRef = useRef<HTMLInputElement>(null);
  const ranInitial = useRef(false);

  const scanIdentifierOrText = useCallback(async (rawInput: string, extraText = "") => {
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("Scanning paper metadata, full text, and statistical checks…");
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
        `Scanned ${data.scannedCharCount.toLocaleString()} chars · ${data.totalFlags} automated lead(s).`,
      );
      return data;
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Scan failed.");
      setStatusMsg("");
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  const ingestFileBytes = useCallback(
    async (buffer: ArrayBuffer, filename: string, mime = "") => {
      const kind = classifyFileName(filename);
      const digest = await sha256Hex(buffer);
      setSourceMeta({ name: filename, hash: digest });

      if (kind === "pdf" || mime.includes("pdf")) {
        setStatusMsg(`Unpacking ${filename}: extracting pages, vector curves, and text…`);
        const unpacked = await unpackPdfFile(buffer, filename);
        setPdfPages(unpacked.pages);
        if (unpacked.curves.length) {
          setCurves((prev) => [...unpacked.curves, ...prev.slice(0, 12)]);
        }
        let report: PaperAuditReport | null = null;
        if (unpacked.text.trim().length > 20) {
          report = await scanIdentifierOrText(unpacked.text.slice(0, 79000));
        }
        if (unpacked.pages.length > 0) {
          setActiveTab("images");
        } else if (unpacked.curves.length >= 2) {
          setActiveTab("spectra");
        } else if (report) {
          setActiveTab("math");
        }
        setStatusMsg(
          `Unpacked ${filename}: ${unpacked.pages.length} figure page(s), ${unpacked.curves.length} vector curve(s)${report ? `, ${report.totalFlags} text/math lead(s)` : ""}.`,
        );
        return;
      }

      if (kind === "xlsx") {
        setStatusMsg(`Scanning ${filename} locally…`);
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
          `Scanned ${filename}: ${report.summary.sheetCount} sheet(s), ${report.summary.anomalyCount} anomaly(ies).`,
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
          `Scanned ${filename}: ${report.summary.anomalyCount} spreadsheet anomaly(ies), ${parsedCurves.length} numeric curve(s).`,
        );
        return;
      }

      if (kind === "image" || mime.startsWith("image/")) {
        const blob = new Blob([buffer], { type: mime || "image/png" });
        const url = URL.createObjectURL(blob);
        setImages((prev) => [
          {
            id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: filename,
            url,
            source: "Loaded into Lab",
          },
          ...prev,
        ]);
        setActiveTab("images");
        setStatusMsg(`Loaded ${filename} into Images & Blots.`);
      }
    },
    [scanIdentifierOrText],
  );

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

      const allImages = queued.length > 1 && queued.every((q) => q.kind === "image");
      if (allImages) {
        const added: LabImageAsset[] = [];
        for (const item of queued) {
          if (!item.file) continue;
          const url = URL.createObjectURL(item.file);
          added.push({
            id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: item.file.name,
            url,
            source: "Loaded into Lab",
          });
        }
        if (added.length) {
          setImages((prev) => [...added, ...prev]);
          setActiveTab("images");
          setStatusMsg(`Loaded ${added.length} figure images into Images & Blots.`);
        }
        return;
      }

      const firstQueued = queued[0];
      if (queued.length > 1 && firstQueued && firstQueued.file) {
        setFileQueue((prev) => [...queued, ...prev]);
        setActiveFileId(firstQueued.id);
        setStatusMsg(`Loaded ${queued.length} files. Opening ${firstQueued.name}…`);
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

  const pullGoogleDrive = useCallback(
    async (rawUrl: string) => {
      setBusy(true);
      setErrorMsg("");
      setStatusMsg("Pulling from Google Drive…");
      try {
        const res = await fetch(`/api/drive?url=${encodeURIComponent(rawUrl.trim())}`);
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
                  "No public files found in that folder. Use Open folder for a local synced directory.",
              );
              setStatusMsg("");
            } else {
              setFileQueue(items);
              setStatusMsg(
                `Loaded ${items.length} file(s) from Google Drive. Select any file to inspect.`,
              );
            }
            return;
          }
        }

        if (!res.ok) throw new Error("Could not download file from Google Drive.");
        const rawFilename = res.headers.get("x-pubbug-filename") || "google-drive-file";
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
    },
    [ingestFileBytes],
  );

  const openQueuedFile = useCallback(
    async (item: QueuedFile) => {
      setActiveFileId(item.id);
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
    },
    [ingestFileBytes, pullGoogleDrive],
  );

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
      setStatusMsg("Scanning linked GitHub repository in Math & Code…");
      return;
    }
    setActiveTab("math");
    await scanIdentifierOrText(q);
  }

  useEffect(() => {
    if (!initialQuery) return;
    const timer = setTimeout(() => {
      if (ranInitial.current) return;
      ranInitial.current = true;
      if (isDriveLink(initialQuery)) {
        void pullGoogleDrive(initialQuery);
      } else if (/^https?:\/\/github\.com\//i.test(initialQuery)) {
        setPendingRepoUrl(initialQuery);
        setActiveTab("math");
      } else {
        setActiveTab("math");
        void scanIdentifierOrText(initialQuery);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [initialQuery, pullGoogleDrive, scanIdentifierOrText]);

  useEffect(() => {
    if (fileQueue.length === 0) return;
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
      const idx = fileQueue.findIndex((f) => f.id === activeFileId);
      if (e.key === "j" || e.key === "J") {
        const next = fileQueue[Math.min(fileQueue.length - 1, idx + 1)];
        if (next && next.id !== activeFileId) void openQueuedFile(next);
      } else if (e.key === "k" || e.key === "K") {
        const prev = fileQueue[Math.max(0, idx - 1)];
        if (prev && prev.id !== activeFileId) void openQueuedFile(prev);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fileQueue, activeFileId, openQueuedFile]);

  const mathFlagCount = auditReport
    ? auditReport.numberChecks.length +
      auditReport.statChecks.length +
      auditReport.grimChecks.length +
      (auditReport.advancedChecks?.length || 0)
    : 0;
  const sheetFlagCount = sheetReport?.summary.anomalyCount || 0;
  const imageCount = images.length + pdfPages.length;
  const hasFolderTray = fileQueue.length > 0;

  function openProof(
    partial: Omit<ProofBundleInput, "doi" | "paperTitle" | "journal" | "year">,
  ) {
    setProofBundle({
      ...partial,
      doi: auditReport?.paper.source !== "raw" ? auditReport?.paper.doi : undefined,
      paperTitle: auditReport?.paper.title,
      journal: auditReport?.paper.journal,
      year: auditReport?.paper.publishedYear,
      sourceName: partial.sourceName || sourceMeta?.name,
      sourceHash: partial.sourceHash || sourceMeta?.hash,
      paperText: partial.paperText || auditReport?.paper.fullTextExcerpt,
    });
  }

  const agentPrompt = (() => {
    const target = intakeInput.trim() || sourceMeta?.name || "";
    if (activeTab === "images") {
      return target
        ? `Connect to PubBug MCP (https://pubbug.org/api/mcp or local npx -y https://pubbug.org/mcp.tgz) and run scan_image / scan_local_image on "${target}" to detect duplicated bands or flipped panels with 16-shift displaced controls, then verify any hit with preflight_anti_fp.`
        : `Connect to PubBug MCP (https://pubbug.org/api/mcp or local npx -y https://pubbug.org/mcp.tgz) and run scan_local_image (or audit_local_dossier on my paper folder) to scan all figures for copy-move duplication with 16-shift displaced controls.`;
    }
    if (activeTab === "spectra") {
      return target
        ? `Connect to PubBug MCP and run compare_spectra / compare_local_spectra (sweepAllPairs: true) on "${target}" to check second-difference noise correlation r2 against sibling controls, then run preflight_anti_fp on any outlier.`
        : `Connect to PubBug MCP and run compare_local_spectra on my CSV/XLSX spectra files to sweep all curve pairs for cloned detector noise calibrated against sibling controls.`;
    }
    if (activeTab === "sheet") {
      return target
        ? `Connect to PubBug MCP and call xray_spreadsheet (url or local xray_local_file) on "${target}" to scan every sheet for hidden tabs, RAND/scaled formulas, cloned columns, cross-sheet splices, PRNG seeds, and cloned spectra.`
        : `Connect to PubBug MCP and call xray_spreadsheet on the paper's Source Data .xlsx URL (or xray_local_file on disk) to automatically check all sheets for formulas, cloned columns, splices, and PRNG seeds.`;
    }
    return target
      ? `Connect to PubBug MCP (https://pubbug.org/api/mcp) and audit "${target}" with audit_paper, scan_tables, and audit_code; check any linked Source Data .xlsx with xray_spreadsheet and verify findings via preflight_anti_fp.`
      : `Connect to PubBug MCP (https://pubbug.org/api/mcp or local npx -y https://pubbug.org/mcp.tgz) and run audit_local_dossier on my paper folder (or audit_paper + scan_tables + audit_code on a DOI/GitHub repo), then verify any lead with preflight_anti_fp.`;
  })();

  async function copyAgentPrompt() {
    try {
      await navigator.clipboard.writeText(agentPrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
    }
  }

  return (
    <div
      className={"lab-root" + (dragging ? " lab-dragging" : "")}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void handleDroppedFiles(e.dataTransfer.files);
      }}
    >
      <div className="lab-header">
        <div className="lab-header-copy">
          <h1>Forensic Lab</h1>
          <p className="lab-header-sub">
            Visual microscope for spot-checking raw evidence — or let your AI agent run these same detectors automatically via MCP.
          </p>
        </div>
        <button
          type="button"
          className={showAgentPanel ? "cta lab-agent-toggle" : "run lab-agent-toggle"}
          aria-expanded={showAgentPanel}
          onClick={() => setShowAgentPanel((v) => !v)}
        >
          <Bot size={14} aria-hidden="true" />
          Run with AI agent
        </button>
      </div>

      {showAgentPanel && (
        <section className="card lab-agent-panel" aria-label="AI agent forensic MCP tools">
          <div className="lab-agent-panel-head">
            <div>
              <strong>Automate this analysis with your AI agent</strong>
              <p>
                Every detector here is exposed as a deterministic MCP tool so Claude Code, Codex, Cursor, Gemini CLI, or Antigravity can scan whole papers and folders in seconds.
              </p>
            </div>
            <a className="run" href="/agents">
              MCP setup →
            </a>
          </div>
          <div className="lab-agent-tools">
            <code>audit_paper</code>
            <code>xray_spreadsheet</code>
            <code>compare_spectra</code>
            <code>scan_image</code>
            <code>scan_tables</code>
            <code>audit_code</code>
            <code>audit_local_dossier</code>
            <code>preflight_anti_fp</code>
          </div>
          <pre className="lab-agent-prompt">{agentPrompt}</pre>
          <div className="lab-agent-actions">
            <button type="button" className="run" onClick={() => void copyAgentPrompt()}>
              {copiedPrompt ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              {copiedPrompt ? "Copied prompt" : "Copy agent prompt"}
            </button>
            <small>
              Remote MCP: <code>https://pubbug.org/api/mcp</code> · Offline local MCP: <code>npx -y https://pubbug.org/mcp.tgz</code>
            </small>
          </div>
        </section>
      )}

      <div className="lab-intake-bar">
        <form onSubmit={(e) => void handleUniversalSubmit(e)} className="search">
          <Search size={15} aria-hidden="true" />
          <input
            type="text"
            value={intakeInput}
            onChange={(e) => setIntakeInput(e.target.value)}
            placeholder="Paste a DOI, arXiv ID, GitHub repo, or public Drive link…"
            aria-label="Paper identifier, GitHub repository, or Google Drive URL"
          />
          <button type="submit" disabled={busy || !intakeInput.trim()}>
            {busy ? "Loading…" : "Scan"}
          </button>
        </form>

        <div className="lab-intake-buttons">
          <label className="run">
            <Upload size={14} aria-hidden="true" />
            Open files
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
            <FolderOpen size={14} aria-hidden="true" />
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
        </div>
      </div>

      {statusMsg && (
        <p className="lab-status" role="status">
          {statusMsg}
        </p>
      )}
      {errorMsg && (
        <p className="lab-error" role="alert">
          {errorMsg}
        </p>
      )}

      <div className="lab-tabs" role="tablist" aria-label="Forensic lenses">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "images"}
          className={activeTab === "images" ? "active" : ""}
          onClick={() => setActiveTab("images")}
        >
          <ImageIcon size={15} aria-hidden="true" />
          Images &amp; Blots
          {imageCount > 0 && <span className="tab-count">{imageCount}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "spectra"}
          className={activeTab === "spectra" ? "active" : ""}
          onClick={() => setActiveTab("spectra")}
        >
          <Activity size={15} aria-hidden="true" />
          Spectra
          {curves.length > 0 && <span className="tab-count">{curves.length}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "sheet"}
          className={activeTab === "sheet" ? "active" : ""}
          onClick={() => setActiveTab("sheet")}
        >
          <FileSpreadsheet size={15} aria-hidden="true" />
          Source Data
          {sheetFlagCount > 0 && <span className="tab-count">{sheetFlagCount}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "math"}
          className={activeTab === "math" ? "active" : ""}
          onClick={() => setActiveTab("math")}
        >
          <Code2 size={15} aria-hidden="true" />
          Math &amp; Code
          {mathFlagCount > 0 && <span className="tab-count">{mathFlagCount}</span>}
        </button>
      </div>

      {proofBundle && (
        <ProofBundleModal
          bundle={proofBundle}
          onClose={() => setProofBundle(null)}
        />
      )}

      <div className={"lab-workspace" + (hasFolderTray ? " has-folder" : "")}>
        {hasFolderTray && (
          <aside className="card lab-folder-tray" aria-label="Loaded folder">
            <div className="lab-folder-head">
              <strong>Folder ({fileQueue.length})</strong>
              <button
                type="button"
                className="lab-folder-close"
                aria-label="Clear loaded folder"
                onClick={() => {
                  setFileQueue([]);
                  setActiveFileId("");
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <small className="lab-folder-hint">Use J / K to step through files</small>
            <div className="lab-queue-list">
              {fileQueue.map((item) => {
                const active = item.id === activeFileId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={"lab-queue-item" + (active ? " active" : "")}
                    onClick={() => void openQueuedFile(item)}
                  >
                    <span className="pill pill-muted">{item.kind.toUpperCase()}</span>
                    <strong>{item.name}</strong>
                  </button>
                );
              })}
            </div>
          </aside>
        )}

        <div className="lab-stage">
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
              onRunSampleText={() => {
                setIntakeInput(SAMPLE_MATH_TEXT);
                void scanIdentifierOrText(SAMPLE_MATH_TEXT);
              }}
              onPackageProof={openProof}
            />
          )}
        </div>
      </div>
    </div>
  );
}
