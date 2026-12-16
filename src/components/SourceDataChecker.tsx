"use client";
import { useState, useRef } from "react";
import {
  analyzeSheets,
  buildDemoWorkbook,
  parseDelimited,
  parseXlsx,
  type SpreadsheetReport,
} from "@/lib/forensics/spreadsheet";
import { Copy } from "./Submit";
import { paperLink } from "@/lib/community";
import { normalizeIdentifier } from "@/lib/proof";

const KIND_LABELS = {
  exact_duplicate: "Exact duplicate",
  constant_offset: "Approximate offset",
  affine_scaling: "Affine scaling",
  partial_splice: "Partial / cross-sheet splice",
  joule_violation: "Power density mismatch",
} as const;

export function SourceDataChecker() {
  const [report, setReport] = useState<SpreadsheetReport | null>(null);
  const [paperDoi, setPaperDoi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const normDoi = paperDoi.trim() ? normalizeIdentifier(paperDoi) : "";
  const validDoi =
    /^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(normDoi) ||
    /^PMID:\d{5,9}$/i.test(normDoi);

  function postFindingToDossier(f: SpreadsheetReport["findings"][number]) {
    if (!validDoi || !report) return;
    try {
      sessionStorage.setItem(
        "pubbug_prefill_comment",
        JSON.stringify({
          doi: normDoi,
          kind: "data",
          location: `${report.fileName} · ${f.sheet} (rows ${f.startRow}–${f.endRow})`.slice(0, 120),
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
      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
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
          border: dragging
            ? "2px dashed var(--accent, #006553)"
            : "1.5px dashed currentColor",
          borderRadius: 10,
          padding: "1.6rem 1.2rem",
          textAlign: "center",
          cursor: "pointer",
          marginBottom: "1rem",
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
        <strong>
          {busy
            ? "Scanning workbook in your browser…"
            : "Drop a Source Data workbook (.xlsx, .csv, .tsv) or click to pick one"}
        </strong>
        <p style={{ margin: "0.45rem 0 0", fontSize: "0.92rem", opacity: 0.8 }}>
          100% local in your browser. Files never leave your device.
        </p>
      </div>

      <div className="actions" style={{ marginBottom: "1rem" }}>
        <button type="button" onClick={() => runDemo("xps")}>
          Try XPS offset demo
        </button>
        <button type="button" onClick={() => runDemo("cv")}>
          Try 1.05× scaling + clone demo
        </button>
      </div>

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

          {report.findings.length > 0 && (
            <label style={{ marginTop: "0.75rem" }}>
              Paper DOI or PMID (to post a finding directly to its PubBug dossier)
              <input
                type="text"
                value={paperDoi}
                onChange={(e) => setPaperDoi(e.target.value)}
                placeholder="e.g. 10.1038/s41467-024-49308-8"
              />
            </label>
          )}

          {report.findings.map((f) => (
            <article
              key={`${f.sheet}-${f.colA}-${f.colB}-${f.kind}-${f.startRow}-${f.endRow}-${f.excelFormula}`}
              style={{ marginTop: "1rem" }}
            >
              <small>
                {KIND_LABELS[f.kind]} · Sheet “{f.sheet}”
                {f.sheetB && f.sheetB !== f.sheet ? ` ↔ “${f.sheetB}”` : ""} · Rows{" "}
                {f.startRow}–{f.endRow}
                {f.startRowB !== undefined && f.startRowB !== f.startRow
                  ? ` ↔ ${f.startRowB}–${f.endRowB}`
                  : ""}{" "}
                (n = {f.n})
                {(f.beforeDisagrees || f.afterDisagrees) && " · boundary disagrees"}
              </small>
              <p style={{ margin: "0.35rem 0" }}>{f.summary}</p>
              <p style={{ margin: "0.35rem 0", fontSize: "0.9rem" }}>
                Excel check: <code>{f.excelFormula}</code>
              </p>
              <div className="actions">
                <Copy label="Copy neutral inquiry" value={f.draft} />
                <button
                  type="button"
                  className="cta"
                  disabled={!validDoi}
                  onClick={() => postFindingToDossier(f)}
                >
                  {validDoi ? "Post to Paper Dossier →" : "Enter DOI above to post"}
                </button>
              </div>
            </article>
          ))}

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
