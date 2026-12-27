"use client";
import { count } from "@/lib/participation";
import { useEffect, useState, useRef } from "react";
import { compareFlags } from "@/lib/domain/revision-check";
import {
  analyzeSheets,
  buildDemoWorkbook,
  parseDelimited,
  parseXlsx,
  type SpreadsheetReport,
} from "@/lib/forensics/spreadsheet";
import { FileSpreadsheet, Upload } from "lucide-react";
import { Copy } from "@/components/CopyButton";
import { paperLink } from "@/lib/community-meta";
import { paperIdentifier } from "@/lib/domain/paper-id-search";
import s from "./SourceDataChecker.module.css";

const SOURCE_DATA_BASELINE_KEY = "pubbug.sourcedata.baseline.v1";

type SavedSourceDataBaseline = {
  keys: string[];
  sheetCount: number;
  findingCount: number;
  savedAt: string;
};

function fingerprint(value: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

function reportFindingKeys(report: SpreadsheetReport): string[] {
  return report.findings.map((f) =>
    fingerprint(
      [
        f.sheet,
        f.colA,
        f.colB,
        f.kind,
        f.startRow,
        f.endRow,
        f.sheetB ?? "",
        f.startRowB ?? "",
        f.endRowB ?? "",
      ].join("|"),
    ),
  );
}

function readSourceDataBaseline(): SavedSourceDataBaseline | undefined {
  try {
    const raw = localStorage.getItem(SOURCE_DATA_BASELINE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<SavedSourceDataBaseline>;
    if (
      !parsed ||
      !Array.isArray(parsed.keys) ||
      !parsed.keys.every((k) => typeof k === "string" && k.length === 16) ||
      typeof parsed.sheetCount !== "number" ||
      typeof parsed.findingCount !== "number" ||
      typeof parsed.savedAt !== "string"
    ) {
      return undefined;
    }
    return {
      keys: parsed.keys,
      sheetCount: parsed.sheetCount,
      findingCount: parsed.findingCount,
      savedAt: parsed.savedAt,
    };
  } catch {
    return undefined;
  }
}

const KIND_LABELS = {
  exact_duplicate: "Exact duplicate",
  constant_offset: "Constant offset",
  affine_scaling: "Rescaled curve",
  partial_splice: "Partial or cross-sheet splice",
  joule_violation: "Power density mismatch",
} as const;

export function SourceDataChecker({
  initialDoi = "",
}: {
  initialDoi?: string | undefined;
}) {
  const [report, setReport] = useState<SpreadsheetReport | null>(null);
  const [baseline, setBaseline] = useState<SavedSourceDataBaseline>();
  const [baselineError, setBaselineError] = useState("");
  const [paperDoi, setPaperDoi] = useState(initialDoi);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const delta = baseline && report ? compareFlags(baseline.keys, reportFindingKeys(report)) : undefined;
  const initialPaperId = initialDoi.trim() ? paperIdentifier(initialDoi) : "";

  useEffect(() => {
    const timer = setTimeout(() => {
      const saved = readSourceDataBaseline();
      if (saved) setBaseline(saved);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  function saveBaseline(current: SpreadsheetReport) {
    const next: SavedSourceDataBaseline = {
      keys: reportFindingKeys(current),
      sheetCount: current.sheetCount,
      findingCount: current.findings.length,
      savedAt: new Date().toISOString(),
    };
    setBaseline(next);
    try {
      localStorage.setItem(SOURCE_DATA_BASELINE_KEY, JSON.stringify(next));
      setBaselineError("");
    } catch {
      setBaselineError("Could not save baseline to browser storage. Comparison remains active in this tab.");
    }
  }

  function forgetBaseline() {
    setBaseline(undefined);
    setBaselineError("");
    try {
      localStorage.removeItem(SOURCE_DATA_BASELINE_KEY);
    } catch {}
  }

  const normDoi = paperDoi.trim() ? paperIdentifier(paperDoi) : "";
  const validDoi = normDoi !== "";

  function postFindingToDossier(f: SpreadsheetReport["findings"][number]) {
    if (!validDoi || !report) return;
    try {
      sessionStorage.setItem(
        "pubbug_prefill_comment",
        JSON.stringify({
          doi: normDoi,
          kind: "data",
          location: `${report.fileName} · ${f.sheet} (rows ${f.startRow} to ${f.endRow})`.slice(0, 120),
          excerpt: `${f.summary} (Excel check: ${f.excelFormula})`.slice(0, 480),
          body: f.draft.slice(0, 1950),
          agent: "PubBug Source Data Checker",
        }),
      );
    } catch {}
    window.location.href = paperLink(normDoi) + "#compose-comment";
  }

  async function handleFile(file: File) {
    setBusy(true);
    setError("");
    try {
      const lower = file.name.toLowerCase();
      let sheets;
      if (lower.endsWith(".xlsx")) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        sheets = await parseXlsx(bytes);
      } else if (
        lower.endsWith(".csv") ||
        lower.endsWith(".tsv") ||
        lower.endsWith(".txt")
      ) {
        sheets = parseDelimited(await file.text(), file.name);
      } else {
        throw new Error(
          "Unsupported format. Drop a .xlsx, .csv, or .tsv Source Data file.",
        );
      }
      if (!sheets.length) {
        throw new Error("No readable sheets found in this file.");
      }
      setReport(analyzeSheets(sheets, file.name));
      count("workbook");
    } catch (e) {
      setError((e as Error).message || "Could not read this file.");
      setReport(null);
    } finally {
      setBusy(false);
    }
  }

  function runDemo(kind: "xps" | "cv") {
    setError("");
    const name =
      kind === "xps"
        ? "demo_xps_constant_offset.xlsx"
        : "demo_cv_scaling_and_clone.xlsx";
    setReport(analyzeSheets(buildDemoWorkbook(kind), name));
  }

  return (
    <section>
      {initialPaperId && (
        <p className={s.notice}>
          Checking paper <a href={paperLink(initialPaperId)}>{initialPaperId}</a>
        </p>
      )}
      <div className={s.card}>
        <div className={s.cardBody}>
          <div
            role="button"
            tabIndex={0}
            className={`${s.dropzone}${dragging ? ` ${s.dropActive}` : ""}${busy ? ` ${s.dropBusy}` : ""}`}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFile(f);
            }}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.csv,.tsv,.txt"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
                e.target.value = "";
              }}
            />
            <span className={s.iconTile} aria-hidden="true">
              {busy ? <FileSpreadsheet size={22} /> : <Upload size={22} />}
            </span>
            <span className={s.dropTitle}>
              {busy
                ? "Scanning in your browser…"
                : "Drop a .xlsx, .csv, or .tsv file, or click to select"}
            </span>
            <span className={s.dropSub}>
              Runs in this browser · never uploaded
            </span>
          </div>
        </div>
        <div className={s.demoRow}>
          <span className={s.demoLabel}>Sample files:</span>
          <button type="button" className={s.demoBtn} onClick={() => runDemo("xps")}>
            Try XPS offset demo
          </button>
          <button type="button" className={s.demoBtn} onClick={() => runDemo("cv")}>
            Try 1.05× scaling + clone demo
          </button>
        </div>
      </div>

      {baseline && (
        <div className={s.notice} role="status">
          <strong>
            Comparing against baseline saved {baseline.savedAt.slice(0, 10)} · {baseline.sheetCount}{" "}
            {baseline.sheetCount === 1 ? "sheet" : "sheets"} · {baseline.findingCount}{" "}
            {baseline.findingCount === 1 ? "flag" : "flags"}
          </strong>
          <p>Stores 16-char finding fingerprints and counts only. No cell values or filenames are saved.</p>
          <div className={s.actions}>
            <button type="button" className="run" onClick={forgetBaseline}>
              Forget baseline
            </button>
          </div>
        </div>
      )}
      {baselineError && <p className={s.errorBox} role="alert">{baselineError}</p>}

      {error && <p className={s.errorBox} role="alert">{error}</p>}

      {report && (
        <div className={s.report} aria-live="polite">
          <div className={s.reportHeader}>
            <strong className={s.reportFile}>{report.fileName}</strong>
            <div className={s.actions}>
              <button type="button" className="run" onClick={() => saveBaseline(report)}>
                {baseline ? "Update baseline for next draft" : "Save baseline for next draft"}
              </button>
              {baseline && (
                <button type="button" className="run" onClick={forgetBaseline}>
                  Forget baseline
                </button>
              )}
            </div>
          </div>

          <div className={s.statsStrip}>
            <div className={s.statCell}>
              <strong>{report.sheetCount}</strong>
              <span>{report.sheetCount === 1 ? "Sheet" : "Sheets"}</span>
            </div>
            <div className={s.statCell}>
              <strong>{report.columnsScanned}</strong>
              <span>Numeric columns</span>
            </div>
            <div className={`${s.statCell} ${report.findings.length > 0 ? s.statWarn : s.statOk}`}>
              <strong>{report.findings.length}</strong>
              <span>{report.findings.length === 1 ? "Flag shown" : "Flags shown"}</span>
            </div>
          </div>

          {delta && baseline && (
            <div className={s.deltaBanner} role="status">
              <strong>
                {delta.fresh} new · {delta.repeated} repeated · {delta.missing} resolved
              </strong>
              <p>
                Verify changed columns and row ranges before treating a missing flag as fixed.
              </p>
            </div>
          )}

          {report.findings.length > 0 && (
            <div className={s.handoffCard}>
              <label>
                Paper DOI, PMID, PMCID, or arXiv ID (to open a comment draft on this paper)
                <input
                  type="text"
                  value={paperDoi}
                  onChange={(e) => setPaperDoi(e.target.value)}
                  placeholder="e.g. 10.1038/s41467-024-49308-8, PMID:12345678, PMC11000001, or arXiv:2401.12345"
                />
              </label>
              {paperDoi.trim() && !validDoi && (
                <small role="status" className={s.noteText}>
                  Enter a valid DOI, PMID, PMCID, or arXiv ID to enable “Draft a comment”.
                </small>
              )}
            </div>
          )}

          {report.findings.map((f, index) => (
            <article
              key={`${f.sheet}-${f.colA}-${f.colB}-${f.kind}-${f.startRow}-${f.endRow}-${f.excelFormula}`}
              className={s.findingCard}
            >
              <div className={s.findingMeta}>
                <span className="pill pill-challenge">{KIND_LABELS[f.kind]}</span>
                {delta && (
                  <span className="pill">
                    {delta.added[index] ? "New" : "Repeated"}
                  </span>
                )}
                <span>
                  Sheet &ldquo;{f.sheet}&rdquo;
                  {f.sheetB && f.sheetB !== f.sheet ? ` and "${f.sheetB}"` : ""} · Rows{" "}
                  {f.startRow} to {f.endRow}
                  {f.startRowB !== undefined && f.startRowB !== f.startRow
                    ? ` and ${f.startRowB} to ${f.endRowB}`
                    : ""}{" "}
                  (n = {f.n})
                  {(f.beforeDisagrees || f.afterDisagrees) && " · boundary disagrees"}
                </span>
              </div>
              <p className={s.findingSummary}>{f.summary}</p>
              <div className={s.formulaBox}>
                <span>Excel check: <code>{f.excelFormula}</code></span>
              </div>
              <div className={s.actions}>
                <Copy label="Copy draft question" value={f.draft} />
                <button
                  type="button"
                  className="run"
                  disabled={!validDoi}
                  onClick={() => postFindingToDossier(f)}
                >
                  {validDoi ? "Draft a comment" : "Enter a paper ID to draft a comment"}
                </button>
              </div>
            </article>
          ))}

          <div className={s.actions}>
            <a className="run" href="/lab?lens=sheet">
              Inspect formulas &amp; PRNGs in Forensic Lab
            </a>
            <a className="run" href="/author-review">
              Review manuscript in Author Review
            </a>
            <a className="run" href="/screen">
              Screen references
            </a>
          </div>

          {report.notes.map((n) => (
            <p key={n} className={s.noteText}>
              {n}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
