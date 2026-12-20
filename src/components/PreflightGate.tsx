"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Download, FileCode2, History, Sheet, Upload } from "lucide-react";
import { SupplementCheck } from "@/components/SupplementCheck";
import { PrivacyBadge } from "@/components/SurfaceChrome";
import { compareFlags } from "@/lib/domain/revision-check";
import {
  buildPreflightReceipt,
  PREFLIGHT_SCHEMA,
  screenJatsXml,
  type PreflightFinding,
  type PreflightReceipt,
} from "@/lib/domain/preflight-gate";

const PREFLIGHT_LAST_KEY = "pubbug.preflight.last.v1";

type SavedPreflightFingerprint = {
  source: "local" | "file";
  hashes: string[];
  findingKeys: string[];
  savedAt: string;
  flagged: number;
  consistent: number;
};

function fingerprintFinding(f: PreflightFinding): string {
  const raw = `${f.kind}|${f.ruleId ?? ""}|${f.location}|${f.detail}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

function readSavedFingerprint(): SavedPreflightFingerprint | null {
  try {
    const raw = localStorage.getItem(PREFLIGHT_LAST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPreflightFingerprint>;
    if (
      !parsed ||
      !Array.isArray(parsed.hashes) ||
      !parsed.hashes.every((h) => typeof h === "string") ||
      !Array.isArray(parsed.findingKeys) ||
      !parsed.findingKeys.every((k) => typeof k === "string") ||
      typeof parsed.savedAt !== "string" ||
      typeof parsed.flagged !== "number" ||
      typeof parsed.consistent !== "number"
    ) {
      return null;
    }
    return {
      source: "local",
      hashes: parsed.hashes,
      findingKeys: parsed.findingKeys,
      savedAt: parsed.savedAt,
      flagged: parsed.flagged,
      consistent: parsed.consistent,
    };
  } catch {
    return null;
  }
}

function toFingerprint(receipt: PreflightReceipt, source: "local" | "file"): SavedPreflightFingerprint {
  return {
    source,
    hashes: receipt.files.map((f) => f.sha256),
    findingKeys: receipt.findings.map(fingerprintFinding),
    savedAt: receipt.checkedAtUtc,
    flagged: receipt.flagged,
    consistent: receipt.consistent,
  };
}

function parsePreviousReceipt(raw: string): SavedPreflightFingerprint | null {
  try {
    const parsed = JSON.parse(raw) as Partial<PreflightReceipt>;
    if (
      !parsed ||
      parsed.schema !== PREFLIGHT_SCHEMA ||
      !Array.isArray(parsed.files) ||
      !Array.isArray(parsed.findings) ||
      typeof parsed.checkedAtUtc !== "string"
    ) {
      return null;
    }
    return toFingerprint(parsed as PreflightReceipt, "file");
  } catch {
    return null;
  }
}

function hashesMatch(before: string[], after: string[]): boolean {
  if (before.length !== after.length) return false;
  const a = before.toSorted();
  const b = after.toSorted();
  return a.every((h, idx) => h === b[idx]);
}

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
  const [savedLocal, setSavedLocal] = useState<SavedPreflightFingerprint | null>(null);
  const [uploadedPrev, setUploadedPrev] = useState<SavedPreflightFingerprint | null>(null);
  const [prevError, setPrevError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [prevDragging, setPrevDragging] = useState(false);

  useEffect(() => {
    const saved = readSavedFingerprint();
    if (saved) queueMicrotask(() => setSavedLocal(saved));
  }, []);

  const baseline = uploadedPrev ?? savedLocal;

  const receiptDiff = useMemo(() => {
    if (!baseline || !xmlReceipt) return null;
    const currentKeys = xmlReceipt.findings.map(fingerprintFinding);
    const currentHashes = xmlReceipt.files.map((f) => f.sha256);
    const delta = compareFlags(baseline.findingKeys, currentKeys);
    return {
      ...delta,
      hashChanged: !hashesMatch(baseline.hashes, currentHashes),
      source: baseline.source,
      savedAt: baseline.savedAt,
    };
  }, [baseline, xmlReceipt]);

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

  async function onPreviousReceiptFile(file: File | null) {
    if (!file) return;
    setPrevError(null);
    try {
      const text = await file.text();
      const parsed = parsePreviousReceipt(text);
      if (!parsed) {
        setPrevError("Expected a valid pubbug.preflight.v1 JSON receipt file.");
        return;
      }
      setUploadedPrev(parsed);
    } catch {
      setPrevError("Could not read previous receipt file.");
    }
  }

  function rememberFingerprint() {
    if (!xmlReceipt) return;
    const fp = toFingerprint(xmlReceipt, "local");
    setSavedLocal(fp);
    try {
      localStorage.setItem(
        PREFLIGHT_LAST_KEY,
        JSON.stringify({
          hashes: fp.hashes,
          findingKeys: fp.findingKeys,
          savedAt: fp.savedAt,
          flagged: fp.flagged,
          consistent: fp.consistent,
        }),
      );
      setStorageError(null);
    } catch {
      setStorageError("Could not save fingerprint in this browser.");
    }
  }

  function forgetFingerprint() {
    setSavedLocal(null);
    setStorageError(null);
    try {
      localStorage.removeItem(PREFLIGHT_LAST_KEY);
    } catch {}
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

  const primaryHash = xmlReceipt?.files[0]?.sha256 ?? "";

  return (
    <div className="narrow">
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/tools">Tools</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">Pre-submission check</span>
      </nav>

      <div className="eyebrow-row">
        <PrivacyBadge boundary="isolated-preflight" />
        <span className="pill">Nothing written to the public record</span>
      </div>

      <h1>Pre-submission check</h1>
      <p className="page-lead">
        Check JATS XML, Excel, CSV, and PRNG sequences in your browser before you submit. Nothing is uploaded, and you can download a JSON receipt with SHA-256 file hashes.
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
              <h2 style={{ margin: "0 0 4px" }}>Check a JATS XML / NXML manuscript</h2>
              <p style={{ margin: 0, fontSize: 14 }}>
                Pulls <code>&lt;table-wrap&gt;</code> blocks and statistics from the file, then runs GRIM, Statcheck, and arithmetic checks.
              </p>
            </div>
          </div>

          <label className="dropzone-box">
            <Upload size={20} aria-hidden="true" />
            <span className="dropzone-title">Drop a .xml or .nxml file, or click to pick one</span>
            <span className="dropzone-sub">Stays in this tab · saves a pubbug.preflight.v1 JSON receipt</span>
            <input
              type="file"
              accept=".xml,.nxml,application/xml,text/xml"
              onChange={(e) => void onXmlFile(e.target.files?.[0] || null)}
            />
          </label>

          <div
            style={{ marginTop: 12 }}
            onDragEnter={(e) => {
              e.preventDefault();
              setPrevDragging(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setPrevDragging(true);
            }}
            onDragLeave={() => setPrevDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setPrevDragging(false);
              void onPreviousReceiptFile(e.dataTransfer.files?.[0] || null);
            }}
          >
            <div className="actions" style={{ alignItems: "center", marginTop: 8 }}>
              <label
                className={prevDragging ? "run file-btn drop-active" : "run file-btn"}
                style={{ cursor: "pointer" }}
              >
                <History size={14} aria-hidden="true" /> Compare with previous receipt JSON
                <input
                  type="file"
                  accept=".json,application/json"
                  hidden
                  onChange={(e) => {
                    void onPreviousReceiptFile(e.target.files?.[0] || null);
                    e.target.value = "";
                  }}
                />
              </label>
              {uploadedPrev && (
                <button type="button" className="run" onClick={() => setUploadedPrev(null)}>
                  Clear previous receipt
                </button>
              )}
              {!uploadedPrev && savedLocal && (
                <span style={{ fontSize: 13 }}>
                  Comparing against remembered fingerprint from {savedLocal.savedAt.slice(0, 10)}{" "}
                  <button type="button" className="run" onClick={forgetFingerprint}>
                    Forget saved fingerprint
                  </button>
                </span>
              )}
            </div>
            {prevError && (
              <p className="notice" role="alert" style={{ marginTop: 8 }}>
                {prevError}
              </p>
            )}
          </div>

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
                  <span>{xmlReceipt.isolationGuarantee}</span>
                </div>
                <div className="actions">
                  <button type="button" className="run" onClick={rememberFingerprint}>
                    Remember last receipt fingerprint locally
                  </button>
                  <button type="button" className="run" onClick={downloadReceipt}>
                    <Download size={14} aria-hidden="true" /> Download receipt JSON
                  </button>
                </div>
              </div>

              {storageError && (
                <p className="notice" role="alert" style={{ marginBottom: 12 }}>
                  {storageError}
                </p>
              )}

              <div className="stats-strip" role="list" aria-label="Verification checklist" style={{ marginBottom: 14 }}>
                <div className="stat-box" role="listitem">
                  <strong>{tablesChecked}</strong>
                  <span>Tables parsed</span>
                </div>
                <div className="stat-box stat-ok" role="listitem">
                  <strong>{xmlReceipt.consistent}</strong>
                  <span>Consistent calculations</span>
                </div>
                <div className="stat-box stat-ok" role="listitem">
                  <strong style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <CheckCircle2 size={15} aria-hidden="true" /> Run
                  </strong>
                  <span>Statcheck / GRIM / arithmetic</span>
                </div>
                <div className="stat-box" role="listitem">
                  <strong style={{ fontFamily: "var(--mono)", fontSize: 13 }}>
                    {primaryHash ? `${primaryHash.slice(0, 10)}…` : "Recorded"}
                  </strong>
                  <span>SHA-256 recorded</span>
                </div>
              </div>

              {receiptDiff && (
                <div className="notice" role="status" style={{ marginBottom: 14 }}>
                  <strong>
                    {receiptDiff.missing} resolved · {receiptDiff.repeated} repeated · {receiptDiff.fresh} new
                  </strong>{" "}
                  since {receiptDiff.source === "file" ? "uploaded receipt" : "saved fingerprint"} ({receiptDiff.savedAt.slice(0, 10)}) ·{" "}
                  <span>{receiptDiff.hashChanged ? "File SHA-256 changed" : "File SHA-256 unchanged"}</span>
                </div>
              )}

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
        <span className="tracker-footer-label">More browser-only checks</span>
        <a href="/notebook">Manuscript PDF check</a>
        <a href="/studio?mode=presubmit">Pre-submission Studio</a>
        <a href="/screen">Reference &amp; BibTeX screener</a>
      </div>
    </div>
  );
}
