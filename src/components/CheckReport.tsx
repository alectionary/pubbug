"use client";

import { PassedChecks } from "./PassedChecks";
import type { CalculationReview } from "@/lib/domain/calculation-review";
import { useState } from "react";
import type { SpreadsheetReport } from "@/lib/forensics/xray-sheet";
import type { CodeAuditReport } from "@/lib/forensics/code-audit";

export const SCREEN_HANDOFF_KEY = "pubbug_screen_handoff";

export interface DraftFiles {
  filesProcessed: string[];
  sheets: SpreadsheetReport[];
  xmlChecks: {
    file: string;
    tables: number;
    consistent: number;
    review: CalculationReview;
    limit: string | undefined;
    findings: { location: string; detail: string; severity: string }[];
  }[];
  bibliography: string[] | null;
}

export function CheckReport({
  draftResult,
  activeCode,
  children,
  clear,
  textFlags,
  tablesParsed,
  readinessSlot,
}: {
  draftResult: DraftFiles | null;
  activeCode: CodeAuditReport | null;
  children: React.ReactNode;
  clear: () => void;
  textFlags?: number | undefined;
  tablesParsed?: number | undefined;
  readinessSlot?: React.ReactNode;
}) {
  const [handoffError, setHandoffError] = useState("");

  function openReferenceScreener(ids: string[]) {
    try {
      sessionStorage.setItem(SCREEN_HANDOFF_KEY, ids.join("\n"));
      setHandoffError("");
      location.assign("/screen");
    } catch {
      setHandoffError("Could not transfer references in this tab. Open /screen and paste or upload your bibliography file.");
    }
  }

  const sheetTables = draftResult
    ? draftResult.sheets.reduce((n, s) => n + s.summary.sheetCount, 0)
    : 0;
  const xmlTables = draftResult
    ? draftResult.xmlChecks.reduce((n, x) => n + x.tables, 0)
    : 0;
  const totalTablesChecked = sheetTables + xmlTables + (tablesParsed ?? 0);
  const codeFlagCount = activeCode ? activeCode.findings.length : null;
  const refCount = draftResult?.bibliography ? draftResult.bibliography.length : null;

  return (
    <div className="card sv-report-card">
      {children || (
        <div className="sv-report-head">
          <div>
            <h2>File checks</h2>
            <p>{draftResult?.filesProcessed.join(", ")}</p>
          </div>
          <button type="button" className="run" onClick={clear}>Clear results</button>
        </div>
      )}
      {draftResult && (
        <div className="sv-group" aria-label="Draft readiness summary">
          <div className="stats-strip">
            <div className={textFlags ? "stat-box stat-warn" : "stat-box stat-ok"}>
              <strong>{textFlags ?? "—"}</strong>
              <span>Text flags</span>
            </div>
            <div className="stat-box">
              <strong>{totalTablesChecked}</strong>
              <span>Tables checked</span>
            </div>
            <div className={codeFlagCount ? "stat-box stat-warn" : "stat-box"}>
              <strong>{codeFlagCount ?? "—"}</strong>
              <span>Code flags</span>
            </div>
            <div className="stat-box">
              <strong>{refCount ?? "—"}</strong>
              <span>References ready</span>
            </div>
          </div>
          {readinessSlot}
          <div className="actions" style={{ marginTop: 10 }}>
            <a href="/author-review">Continue to Author Review</a>
            <a href="/ci">Check every GitHub push automatically</a>
          </div>
        </div>
      )}
      {draftResult && draftResult.sheets.length > 0 && (
        <div className="sv-group">
          <h3>
            Spreadsheet flags (
            {draftResult.sheets.reduce((n, s) => n + s.anomalies.length, 0)})
          </h3>
          <div className="sv-list">
            {draftResult.sheets.flatMap((sheet) =>
              sheet.anomalies.length > 0 ? (
                sheet.anomalies.map((an) => (
                  <article key={`${sheet.filename}:${an.id}`} className="sv-finding-card">
                    <div className="meta">
                      <span className="pill pill-challenge">{an.severity}</span>
                      <span>
                        {sheet.filename} · {an.sheet} · {an.location}
                      </span>
                    </div>
                    <strong>{an.title}</strong>
                    <p>{an.detail}</p>
                  </article>
                ))
              ) : (
                <article key={sheet.filename} className="sv-finding-card">
                  <div className="meta">
                    <span className="pill pill-verified">No spreadsheet flags</span>
                    <span>{sheet.filename}</span>
                  </div>
                  <small>
                    {sheet.summary.sheetCount} {sheet.summary.sheetCount === 1 ? "sheet" : "sheets"}, {sheet.summary.numericCellCount}{" "}
                    numeric cells checked, 0 automated anomalies.
                  </small>
                </article>
              ),
            )}
          </div>
        </div>
      )}

      {activeCode && (
        <div className="sv-group">
          <h3>
            Code checks ({activeCode.findings.length}{" "}
            {activeCode.findings.length === 1 ? "flag" : "flags"} in {activeCode.filesScanned} file{activeCode.filesScanned === 1 ? "" : "s"})
          </h3>
          <div className="sv-list">
            {activeCode.findings.length > 0 ? (
              activeCode.findings.map((f) => (
                <article key={f.id} className="sv-finding-card">
                  <div className="meta">
                    <span className="pill pill-challenge">{f.severity}</span>
                    <span>
                      {f.file}:{f.line}
                    </span>
                  </div>
                  <strong>{f.title}</strong>
                  <pre className="sv-code-line">{f.snippet}</pre>
                  <p>{f.explanation}</p>
                </article>
              ))
            ) : (
              <article className="sv-finding-card">
                <span className="pill pill-verified">No data leakage patterns flagged</span>
              </article>
            )}
          </div>
        </div>
      )}

      {draftResult?.xmlChecks.map((xml) => (
        <div className="sv-group" key={xml.file}>
          <h3>JATS XML checks for {xml.file}</h3>
          <p>Found {xml.tables} {xml.tables === 1 ? "table" : "tables"}. {xml.findings.length} flagged for review.</p>
          <PassedChecks review={xml.review} flags={xml.findings.length} limit={xml.limit} />
          {xml.findings.map((x) => (
            <article key={x.location + x.detail} className="sv-finding-card">
              <span className="pill pill-challenge">{x.severity}</span>{" "}<strong>{x.location}</strong>
              <p>{x.detail}</p>
            </article>
          ))}
        </div>
      ))}
      {draftResult?.bibliography && (
        <div className="sv-group">
          <h3>References</h3>
          {draftResult.bibliography.length ? (
            <>
              <p>
                Found {draftResult.bibliography.length} distinct paper {draftResult.bibliography.length === 1 ? "ID" : "IDs"}. Transfer them to the reference screener in this tab before any OpenAlex lookup runs.
              </p>
              <div className="actions" style={{ marginBottom: 12 }}>
                <button
                  type="button"
                  onClick={() => openReferenceScreener(draftResult.bibliography ?? [])}
                >
                  Screen {draftResult.bibliography.length} {draftResult.bibliography.length === 1 ? "reference" : "references"} for retractions
                </button>
              </div>
              {handoffError && <p role="alert">{handoffError}</p>}
              <ul>{draftResult.bibliography.map((id) => <li key={id}>{id}</li>)}</ul>
            </>
          ) : (
            <p>No DOI, PubMed ID or arXiv ID found. Check the original bibliography for missing identifiers.</p>
          )}
        </div>
      )}
    </div>
  );
}
