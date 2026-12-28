"use client";
import { useState } from "react";
import { FileCheck2, FileSpreadsheet } from "lucide-react";
import {
  analyzeCsvText,
  analyzeXlsxBuffer,
  createSampleSourceDataCsv,
  type SpreadsheetReport,
} from "@/lib/forensics/xray-sheet";
import {
  analyzeColumns,
  parseDelimitedText,
  parseXlsxBuffer,
} from "@/lib/forensics/supplement";
import {
  mergePrngHits,
  scanDelimitedMatlabPrng,
  scanXlsxMatlabPrng,
  type AnyPrngHit,
} from "@/lib/forensics/matlab-ziggurat-prng";
import type { ProofBundleInput } from "@/lib/forensics/proof-bundle";

export function SpreadsheetLens({
  report,
  onReport,
  onPackageProof,
}: {
  report: SpreadsheetReport | null;
  onReport: (next: SpreadsheetReport) => void;
  onPackageProof: (bundle: Omit<ProofBundleInput, "doi" | "paperTitle" | "journal" | "year">) => void;
}) {
  const [sheetIdx, setSheetIdx] = useState(0);
  const [selectedRef, setSelectedRef] = useState<string>("");
  const [prngHits, setPrngHits] = useState<AnyPrngHit[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith(".xlsx")) {
        const ab = await file.arrayBuffer();
        const parsed = await analyzeXlsxBuffer(ab, file.name);
        onReport(parsed);
        const supParsed = await parseXlsxBuffer(ab).catch(() => null);
        const baseHits = supParsed
          ? analyzeColumns(supParsed.columns, {
              fileName: file.name,
              sheetCount: supParsed.sheetCount,
            }).prngHits
          : [];
        const matlabHits = await scanXlsxMatlabPrng(
          ab,
          supParsed ? supParsed.columns : [],
        ).catch(() => []);
        setPrngHits(mergePrngHits(baseHits, matlabHits));
        setSheetIdx(0);
      } else {
        const txt = await file.text();
        const parsed = analyzeCsvText(txt, file.name);
        onReport(parsed);
        const parsedCols = parseDelimitedText(txt, file.name);
        const baseHits = analyzeColumns(parsedCols, {
          fileName: file.name,
          sheetCount: 1,
        }).prngHits;
        const matlabHits = scanDelimitedMatlabPrng(txt, file.name, parsedCols);
        setPrngHits(mergePrngHits(baseHits, matlabHits));
        setSheetIdx(0);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not parse spreadsheet.");
    } finally {
      setBusy(false);
    }
  }

  function loadSample() {
    const csv = createSampleSourceDataCsv();
    const parsed = analyzeCsvText(csv, "Sample_Source_Data_Fig2c.csv");
    onReport(parsed);
    setPrngHits([]);
    setSheetIdx(0);
    setError("");
  }

  const activeSheet = report?.sheets[sheetIdx] || report?.sheets[0];
  const selectedCell = activeSheet?.rows
    .flat()
    .find((c) => c.ref === selectedRef);
  const visibleHeaders = activeSheet
    ? activeSheet.headers.slice(0, 18).map((label, colIndex) => ({
        colId: `col-${colIndex}`,
        label,
      }))
    : [];
  const visibleRows = activeSheet
    ? activeSheet.rows.slice(0, 60).map((cells, rowIndex) => ({
        rowNum: rowIndex + 1,
        rowId: cells[0]?.ref ?? `row-${rowIndex + 1}`,
        cells: cells.slice(0, 18),
      }))
    : [];

  return (
    <div className="lens-panel">
      {error && <p role="alert">{error}</p>}

      {!report ? (
        <section className="card lens-empty-stage">
          <div className="lens-empty-icon">
            <FileSpreadsheet size={22} aria-hidden="true" />
          </div>
          <h2>Inspect Excel and CSV source data</h2>
          <p>
            Check locally for hidden sheets, live <code>=RAND()</code> or scaled formulas, duplicate columns, and matching ranges across sheets.
          </p>
          <div className="lens-empty-actions">
            <label className="file-btn">
              <FileSpreadsheet size={15} aria-hidden="true" />
              {busy ? "Scanning…" : "Open .xlsx or .csv"}
              <input
                type="file"
                accept=".xlsx,.csv,.tsv,.txt"
                hidden
                onChange={(e) => {
                  void handleFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            <button type="button" className="run" onClick={loadSample}>
              Try sample workbook
            </button>
          </div>
          <small>
            Runs in your browser. Unpublished spreadsheets stay on your device.
          </small>
        </section>
      ) : (
        <>
          <div className="lens-toolbar">
            <label className="file-btn">
              <FileSpreadsheet size={15} aria-hidden="true" />
              {busy ? "Scanning…" : "Open another workbook"}
              <input
                type="file"
                accept=".xlsx,.csv,.tsv,.txt"
                hidden
                onChange={(e) => {
                  void handleFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            {(report.anomalies.length > 0 || prngHits.length > 0) && (
              <button
                type="button"
                className="run"
                onClick={() => {
                  const firstPartial = report.partialMatches?.[0];
                  onPackageProof({
                    lens: "Spreadsheet / Source Data",
                    location: `${report.filename} (${report.anomalies[0]?.location || prngHits[0]?.sheet || "Source Data"})`,
                    summary: `Automated workbook X-ray of ${report.filename} identified ${report.anomalies.length} structural/numeric anomalies (${report.summary.partialReuseCount || 0} partial/cross-sheet splice(s)) and ${prngHits.length} PRNG sequence match(es) across ${report.summary.sheetCount} worksheet(s).`,
                    observations: [
                      ...prngHits.map(
                        (h) =>
                          `${h.sheet} · ${h.column}: matches ${h.familyLabel} seed=${h.seed} (${h.count} rows, r=${h.r.toFixed(6)}, replay: ${h.reproCommand})`,
                      ),
                      ...report.anomalies
                        .slice(0, 8)
                        .map((a) => `${a.location}: ${a.title} - ${a.detail}`),
                    ],
                    caveats: [
                      "Verify whether identical columns, partial matches, or seeded draws represent a disclosed simulation, shared coordinate axis, or standard reference curve in the Methods.",
                      "Inspect original supplementary archive directly from the publisher page.",
                    ],
                    contextChecks: [],
                    sourceName: report.filename,
                    spreadsheetEvidence: firstPartial
                      ? {
                          hasFormulaCells: false,
                          possibleAxis: firstPartial.possibleAxis,
                          beforeDisagrees: firstPartial.beforeDisagrees,
                          afterDisagrees: firstPartial.afterDisagrees,
                          literalCellCount: firstPartial.n,
                        }
                      : undefined,
                  });
                }}
              >
                <FileCheck2 size={15} aria-hidden="true" />
                Package proof
              </button>
            )}
          </div>
          <div className="stats-strip">
            <div className="stat-box">
              <strong>{report.summary.sheetCount}</strong>
              <span>Worksheets</span>
            </div>
            <div
              className={
                report.summary.hiddenSheetCount > 0
                  ? "stat-box stat-danger"
                  : "stat-box"
              }
            >
              <strong>{report.summary.hiddenSheetCount}</strong>
              <span>Hidden sheets</span>
            </div>
            <div className="stat-box">
              <strong>{report.summary.formulaCount}</strong>
              <span>Formulas found</span>
            </div>
            <div
              className={
                report.summary.anomalyCount > 0
                  ? "stat-box stat-danger"
                  : "stat-box stat-ok"
              }
            >
              <strong>{report.summary.anomalyCount}</strong>
              <span>Anomalies flagged</span>
            </div>
          </div>

          {prngHits.length > 0 && (
            <div className="lens-hits">
              <h3>PRNG seed matches ({prngHits.length})</h3>
              {prngHits.map((h) => (
                <article
                  key={`${h.sheet}-${h.column}-${h.seed}-${h.family}`}
                  className="card compact-card"
                >
                  <div className="meta">
                    <span className="pill pill-retracted">PRNG MATCH</span>
                    <code>
                      {h.sheet} · {h.column}
                    </code>
                  </div>
                  <strong>
                    {h.familyLabel} · seed={h.seed} (r={h.r.toFixed(6)}, {h.count} rows)
                  </strong>
                  <code>{h.reproCommand}</code>
                </article>
              ))}
            </div>
          )}

          {report.anomalies.length > 0 ? (
            <div className="lens-hits">
              <h3>Flagged workbook anomalies ({report.anomalies.length})</h3>
              {report.anomalies.map((a) => (
                <article key={a.id} className="card compact-card">
                  <div className="meta">
                    <span
                      className={
                        a.severity === "CRITICAL"
                          ? "pill pill-retracted"
                          : "pill pill-challenge"
                      }
                    >
                      {a.severity}
                    </span>
                    <code>{a.location}</code>
                    {a.meta?.crossSheet && (
                      <span className="pill pill-muted">Cross-sheet</span>
                    )}
                    {a.meta?.rowShifted && (
                      <span className="pill pill-muted">Row-shifted</span>
                    )}
                    {(a.meta?.beforeDisagrees || a.meta?.afterDisagrees) && (
                      <span className="pill pill-challenge">Boundary disagrees</span>
                    )}
                    {a.meta?.literalOnly && (
                      <span className="pill pill-verified">Literal cells</span>
                    )}
                    {a.meta?.possibleAxis && (
                      <span className="pill pill-muted">Possible axis</span>
                    )}
                  </div>
                  <strong>{a.title}</strong>
                  <p>{a.detail}</p>
                  <button
                    type="button"
                    className="run"
                    onClick={() => {
                      const idx = report.sheets.findIndex(
                        (s) => s.name === a.sheet,
                      );
                      if (idx >= 0) setSheetIdx(idx);
                      if (a.cells[0]) setSelectedRef(a.cells[0]);
                    }}
                  >
                    Jump to cells
                  </button>
                </article>
              ))}
            </div>
          ) : (
            <p className="notice">
              No hidden sheets, random formulas, tweaked averages, or duplicate
              or shifted columns found in {report.filename}.
            </p>
          )}

          <div className="filter-pills">
            {report.sheets.map((s, idx) => (
              <button
                key={`${s.name}-${s.state}-${s.rowCount}-${s.colCount}`}
                type="button"
                className={idx === sheetIdx ? "cta" : "run"}
                onClick={() => {
                  setSheetIdx(idx);
                  setSelectedRef("");
                }}
              >
                {s.name}
                {s.state !== "visible" && ` (${s.state.toUpperCase()})`}
              </button>
            ))}
          </div>

          {selectedCell && (
            <div className="notice">
              <strong>{selectedCell.ref}</strong>:{" "}
              <code>
                {selectedCell.formula
                  ? `=${selectedCell.formula}`
                  : selectedCell.value || "(empty)"}
              </code>
              {selectedCell.comment && (
                <span> · Comment: "{selectedCell.comment}"</span>
              )}
            </div>
          )}

          {activeSheet && (
            <div className="sheet-scroll">
              <table className="sheet-table">
                <thead>
                  <tr>
                    <th>#</th>
                    {visibleHeaders.map((h) => (
                      <th key={h.colId}>{h.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => (
                    <tr key={row.rowId}>
                      <td className="row-idx">{row.rowNum}</td>
                      {row.cells.map((cell) => {
                        const flagged = cell.flags.length > 0;
                        const active = selectedRef === cell.ref;
                        return (
                          <td
                            key={cell.ref}
                            className={
                              (flagged ? "cell-flagged " : "") +
                              (active ? "cell-selected" : "")
                            }
                            onClick={() => setSelectedRef(cell.ref)}
                            title={
                              cell.formula
                                ? `=${cell.formula}`
                                : cell.comment || cell.ref
                            }
                          >
                            {cell.formula ? (
                              <span className="cell-formula">
                                ={cell.formula.slice(0, 26)}
                              </span>
                            ) : (
                              cell.value.slice(0, 28)
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
