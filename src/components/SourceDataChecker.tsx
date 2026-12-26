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
import { Copy } from "@/components/CopyButton";
import { paperLink } from "@/lib/community";
import { paperIdentifier } from "@/lib/domain/paper-directory";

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
    <section className="calculator">
      {initialPaperId && (
        <p className="notice" style={{ marginBottom: "1rem" }}>
          Checking paper <a href={paperLink(initialPaperId)}>{initialPaperId}</a>
        </p>
      )}
      <div
        role="button"
        tabIndex={0}
        className="dropzone-box"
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
        style={{
          marginBottom: "1rem",
          borderColor: dragging ? "var(--green)" : undefined,
          opacity: busy ? 0.6 : 1,
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.csv,.tsv,.txt"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
            e.target.value = "";
          }}
        />
        <span className="dropzone-title">
          {busy
            ? "Scanning in your browser…"
            : "Drop a .xlsx, .csv, or .tsv file, or click to select"}
        </span>
        <span className="dropzone-sub">
          Runs in this browser · never uploaded
        </span>
      </div>

      <div className="actions" style={{ marginBottom: "1rem" }}>
        <button type="button" className="run" onClick={() => runDemo("xps")}>
          Try XPS offset demo
        </button>
        <button type="button" className="run" onClick={() => runDemo("cv")}>
          Try 1.05× scaling + clone demo
        </button>
      </div>

      {baseline && (
        <div className="notice" role="status" style={{ marginBottom: "1rem" }}>
          <strong>
            Comparing against baseline saved {baseline.savedAt.slice(0, 10)} · {baseline.sheetCount}{" "}
            {baseline.sheetCount === 1 ? "sheet" : "sheets"} · {baseline.findingCount}{" "}
            {baseline.findingCount === 1 ? "flag" : "flags"}
          </strong>
          <p>Stores 16-char finding fingerprints and counts only. No cell values or filenames are saved.</p>
          <div className="actions">
            <button type="button" className="run" onClick={forgetBaseline}>
              Forget baseline
            </button>
          </div>
        </div>
      )}
      {baselineError && <p role="alert">{baselineError}</p>}

      {error && <p role="alert">{error}</p>}

      {report && (
        <div className="output">
          <p>
            <strong>{report.fileName}</strong> · {report.sheetCount} sheet
            {report.sheetCount === 1 ? "" : "s"} · {report.columnsScanned}{" "}
            eligible numeric column{report.columnsScanned === 1 ? "" : "s"} ·{" "}
            <strong>
              {report.findings.length} flag
              {report.findings.length === 1 ? "" : "s"} shown
            </strong>
          </p>

          {delta && baseline && (
            <div className="notice" role="status" style={{ marginTop: "0.75rem" }}>
              <strong>
                {delta.fresh} new · {delta.repeated} repeated · {delta.missing} resolved
              </strong>
              <p>
                Verify changed columns and row ranges before treating a missing flag as fixed.
              </p>
            </div>
          )}

          <div className="actions" style={{ marginTop: "0.75rem" }}>
            <button type="button" className="run" onClick={() => saveBaseline(report)}>
              {baseline ? "Update baseline for next draft" : "Save baseline for next draft"}
            </button>
            {baseline && (
              <button type="button" className="run" onClick={forgetBaseline}>
                Forget baseline
              </button>
            )}
          </div>

          {report.findings.length > 0 && (
            <div style={{ marginTop: "0.75rem" }}>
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
                <small role="status">
                  Enter a valid DOI, PMID, PMCID, or arXiv ID to enable “Draft a comment”.
                </small>
              )}
            </div>
          )}

          {report.findings.map((f, index) => (
            <article
              key={`${f.sheet}-${f.colA}-${f.colB}-${f.kind}-${f.startRow}-${f.endRow}-${f.excelFormula}`}
              style={{ marginTop: "1rem" }}
            >
              <small>
                {KIND_LABELS[f.kind]}
                {delta && (delta.added[index] ? " · New" : " · Repeated")} · Sheet "{f.sheet}"
                {f.sheetB && f.sheetB !== f.sheet ? ` and "${f.sheetB}"` : ""} · Rows{" "}
                {f.startRow} to {f.endRow}
                {f.startRowB !== undefined && f.startRowB !== f.startRow
                  ? ` and ${f.startRowB} to ${f.endRowB}`
                  : ""}{" "}
                (n = {f.n})
                {(f.beforeDisagrees || f.afterDisagrees) && " · boundary disagrees"}
              </small>
              <p style={{ margin: "0.35rem 0" }}>{f.summary}</p>
              <p style={{ margin: "0.35rem 0", fontSize: "0.9rem" }}>
                Excel check: <code>{f.excelFormula}</code>
              </p>
              <div className="actions">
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

          <div className="actions" style={{ marginTop: "1rem" }}>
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
            <p key={n} style={{ marginTop: "0.9rem", fontSize: "0.92rem" }}>
              {n}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
