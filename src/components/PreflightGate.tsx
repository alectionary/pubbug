"use client";

import { useState } from "react";
import { Download, FileCode2, Sheet, Upload } from "lucide-react";
import { SupplementCheck } from "@/components/SupplementCheck";
import { PrivacyBadge } from "@/components/SurfaceChrome";
import {
  buildPreflightReceipt,
  screenJatsXml,
  type PreflightReceipt,
} from "@/lib/domain/preflight-gate";

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function PreflightGate() {
  const [tab, setTab] = useState<"xml" | "spreadsheet">("xml");
  const [xmlReceipt, setXmlReceipt] = useState<PreflightReceipt | null>(null);
  const [xmlError, setXmlError] = useState<string | null>(null);
  const [tablesChecked, setTablesChecked] = useState(0);

  async function onXmlFile(file: File | null) {
    if (!file) return;
    setXmlError(null);
    try {
      const buf = await file.arrayBuffer();
      const hash = await sha256Hex(buf);
      const text = new TextDecoder("utf-8").decode(buf);
      const res = screenJatsXml(text, file.name);
      setTablesChecked(res.tablesExtracted);
      setXmlReceipt(
        buildPreflightReceipt({
          targetPath: file.name,
          files: [{ file: file.name, sha256: hash, bytes: buf.byteLength }],
          findings: res.findings,
          consistent: res.consistent,
          privacyMode: "local-browser",
        }),
      );
    } catch (err) {
      setXmlError(err instanceof Error ? err.message : "Could not parse XML file");
    }
  }

  function downloadReceipt() {
    if (!xmlReceipt) return;
    const blob = new Blob([JSON.stringify(xmlReceipt, null, 2) + "\n"], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "pubbug-preflight-receipt.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="narrow">
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/tools">Tools</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">Pre-Publication Gate</span>
      </nav>

      <div className="eyebrow-row">
        <PrivacyBadge boundary="isolated-preflight" />
        <span className="pill">No public ledger writes</span>
      </div>

      <h1>Pre-publication gate</h1>
      <p className="page-lead">
        Run deterministic JATS XML, Excel, CSV, and PRNG checks privately in your browser before peer review or acceptance. Emits a signed local receipt with zero server uploads.
      </p>

      <div className="segmented-tabs" role="tablist" aria-label="Preflight mode" style={{ marginBottom: 18 }}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "xml"}
          onClick={() => setTab("xml")}
        >
          <FileCode2 size={14} aria-hidden="true" /> JATS XML / NXML tables
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "spreadsheet"}
          onClick={() => setTab("spreadsheet")}
        >
          <Sheet size={14} aria-hidden="true" /> Source spreadsheets &amp; PRNG
        </button>
      </div>

      {tab === "xml" ? (
        <div className="card">
          <div className="page-head" style={{ marginBottom: 12 }}>
            <div>
              <h2 style={{ margin: "0 0 4px" }}>JATS XML / NXML manuscript screener</h2>
              <p style={{ margin: 0, fontSize: 14 }}>
                Extracts <code>&lt;table-wrap&gt;</code> blocks and body statistics locally and runs GRIM, Statcheck, and arithmetic consistency checks.
              </p>
            </div>
          </div>

          <label className="dropzone-box">
            <Upload size={20} aria-hidden="true" />
            <span className="dropzone-title">Drop a .xml or .nxml manuscript, or click to select</span>
            <span className="dropzone-sub">Runs 100% in this tab · produces pubbug.preflight.v1 JSON receipt</span>
            <input
              type="file"
              accept=".xml,.nxml,application/xml,text/xml"
              onChange={(e) => void onXmlFile(e.target.files?.[0] || null)}
            />
          </label>

          {xmlError && (
            <p className="notice" role="alert" style={{ marginTop: 14 }}>
              {xmlError}
            </p>
          )}

          {xmlReceipt && (
            <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid var(--line)" }}>
              <div className="page-head" style={{ marginBottom: 12 }}>
                <div className="meta" style={{ marginBottom: 0 }}>
                  <span className={xmlReceipt.status === "clean" ? "pill pill-verified" : "pill pill-challenge"}>
                    {xmlReceipt.status === "clean"
                      ? "Clean · 0 flags"
                      : `${xmlReceipt.flagged} flag${xmlReceipt.flagged === 1 ? "" : "s"} to review`}
                  </span>
                  <span>Tables parsed: {tablesChecked}</span>
                  <span>· Consistent: {xmlReceipt.consistent}</span>
                  <span>· {xmlReceipt.isolationGuarantee}</span>
                </div>
                <button type="button" className="run" onClick={downloadReceipt}>
                  <Download size={14} aria-hidden="true" /> Download receipt JSON
                </button>
              </div>
              {xmlReceipt.findings.length > 0 && (
                <div className="tracker-box">
                  <div className="tracker-list">
                    {xmlReceipt.findings.map((f) => (
                      <div
                        key={`${f.file}:${f.kind}:${f.location}:${f.detail}`}
                        className="tracker-row"
                        style={{ cursor: "default" }}
                      >
                        <span className="tracker-dot dot-challenge" aria-hidden="true" />
                        <div className="tracker-main">
                          <h3>{f.location}</h3>
                          <p style={{ margin: "2px 0 0", fontSize: 13.5 }}>{f.detail}</p>
                        </div>
                        <span className="pill pill-challenge">{f.severity}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <SupplementCheck embedded />
      )}

      <div className="tracker-footer-tools">
        <span className="tracker-footer-label">Also private &amp; local</span>
        <a href="/notebook">Manuscript PDF check</a>
        <a href="/studio?mode=presubmit">Pre-submission Studio</a>
        <a href="/screen">Reference &amp; BibTeX screener</a>
      </div>
    </div>
  );
}
