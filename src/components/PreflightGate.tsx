"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileCode2, History, Sheet, Upload } from "lucide-react";
import { PassedChecks } from "./PassedChecks";
import { SupplementCheck } from "@/components/SupplementCheck";
import { PrivacyBadge } from "@/components/SurfaceChrome";
import { compareFlags } from "@/lib/domain/revision-check";
import type {
  screenJatsXml,
  PreflightFinding,
  PreflightReceipt,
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

function parsePreviousReceipt(raw: string, expectedSchema: string): SavedPreflightFingerprint | null {
  try {
    const parsed = JSON.parse(raw) as Partial<PreflightReceipt>;
    if (
      !parsed ||
      parsed.schema !== expectedSchema ||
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
  const [result, setResult] = useState<{receipt: PreflightReceipt; scan: ReturnType<typeof screenJatsXml>} | null>(null);
  const xmlReceipt = result?.receipt;
  const xmlRun = useRef(0);
  const priorRun = useRef(0);
  const [busy, setBusy] = useState(false);
  const [xmlError, setXmlError] = useState<string | null>(null);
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
    const run = ++xmlRun.current;
    setResult(null);
    setBusy(true);
    setXmlError(null);
    try {
      const buf = await file.arrayBuffer();
      const hash = await sha256Hex(buf);
      if (run !== xmlRun.current) return;
      const text = new TextDecoder("utf-8").decode(buf);
      const doc = new DOMParser().parseFromString(text, "application/xml");
      if (doc.querySelector("parsererror") || doc.documentElement.localName !== "article") {
        throw new Error("Choose a JATS XML article with a valid <article> root element.");
      }
      const { buildPreflightReceipt, screenJatsXml } = await import("@/lib/domain/preflight-gate");
      if (run !== xmlRun.current) return;
      const res = screenJatsXml(text, file.name);
      setResult({
        scan: res,
        receipt: buildPreflightReceipt({
          targetPath: file.name,
          files: [{ file: file.name, sha256: hash, bytes: buf.byteLength }],
          findings: res.findings,
          consistent: res.consistent,
          inconclusive: res.review.inconclusive,
          privacyMode: "local-browser",
        }),
      });
    } catch (err) {
      if (run !== xmlRun.current) return;
      setXmlError(err instanceof Error ? err.message : "Could not parse XML file");
    } finally {
      if (run === xmlRun.current) setBusy(false);
    }
  }

  async function onPreviousReceiptFile(file: File | null) {
    if (!file) return;
    const run = ++priorRun.current;
    setUploadedPrev(null);
    setPrevError(null);
    try {
      const text = await file.text();
      if (run !== priorRun.current) return;
      const { PREFLIGHT_SCHEMA } = await import("@/lib/domain/preflight-gate");
      if (run !== priorRun.current) return;
      const parsed = parsePreviousReceipt(text, PREFLIGHT_SCHEMA);
      if (!parsed) {
        setPrevError("Expected a valid pubbug.preflight.v1 JSON receipt file.");
        return;
      }
      setUploadedPrev(parsed);
    } catch {
      if (run !== priorRun.current) return;
      setPrevError("Could not read previous receipt file.");
    }
  }

  function rememberFingerprint() {
    if (!xmlReceipt) return;
    const fp = toFingerprint(xmlReceipt, "local");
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
      setSavedLocal(fp);
      setStorageError(null);
    } catch {
      setStorageError("Could not save fingerprint in this browser.");
    }
  }

  function forgetFingerprint() {
    try {
      localStorage.removeItem(PREFLIGHT_LAST_KEY);
      setSavedLocal(null);
      setStorageError(null);
    } catch {
      setStorageError("Could not clear the saved fingerprint. Try again or clear site data.");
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
        Check manuscript XML (JATS/NXML), Excel, and CSV files for arithmetic errors and random-number (PRNG) patterns before submitting. Files stay on this device. Download a JSON receipt or save a local fingerprint to compare revisions.
      </p>

      <div className="segmented-tabs" role="tablist" aria-label="Preflight mode" style={{ marginBottom: 18 }}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "xml"}
          onClick={() => setTab("xml")}
        >
          <FileCode2 size={14} aria-hidden="true" /> Manuscript XML (JATS/NXML)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "spreadsheet"}
          onClick={() => setTab("spreadsheet")}
        >
          <Sheet size={14} aria-hidden="true" /> Spreadsheets &amp; random-number checks
        </button>
      </div>

      {tab === "xml" ? (
        <div className="card">
          <div className="page-head" style={{ marginBottom: 12 }}>
            <div>
              <h2 style={{ margin: "0 0 4px" }}>Check a manuscript XML file (JATS/NXML)</h2>
              <p style={{ margin: 0, fontSize: 14 }}>
                Extracts <code>&lt;table-wrap&gt;</code> blocks and statistics, then checks whole-number averages (GRIM), recalculated p-values (Statcheck), and arithmetic.
              </p>
            </div>
          </div>

          <label className="dropzone-box">
            <Upload size={20} aria-hidden="true" />
            <span className="dropzone-title">Drop a .xml or .nxml file, or click to select</span>
            <span className="dropzone-sub">Runs in your browser</span>
            <input
              type="file"
              accept=".xml,.nxml,application/xml,text/xml"
              onChange={(e) => { void onXmlFile(e.target.files?.[0] || null); e.target.value = ""; }}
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
                  className="overlay-file-input"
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
                  Fingerprint saved in this browser on {savedLocal.savedAt.slice(0, 10)}{" "}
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

          {busy && <p role="status">Reading the manuscript…</p>}
          {storageError && <p role="alert">{storageError}</p>}
          {xmlError && (
            <p className="notice" role="alert" style={{ marginTop: 14 }}>
              {xmlError}
            </p>
          )}

          {xmlReceipt && result && (
            <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid var(--line)" }}>
              <div className="page-head" style={{ marginBottom: 12 }}>
                <div className="meta" style={{ marginBottom: 0 }}>
                  <strong>{xmlReceipt.targetPath}</strong>
                  {xmlReceipt.flagged > 0 && <span className="pill pill-challenge">{xmlReceipt.flagged} {xmlReceipt.flagged === 1 ? "flag" : "flags"} to review</span>}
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

              <p>{result.scan.tablesExtracted} {result.scan.tablesExtracted === 1 ? "table" : "tables"} parsed · File SHA-256 {primaryHash.slice(0, 10)}…</p>
              <PassedChecks review={result.scan.review} flags={xmlReceipt.flagged} limit={result.scan.limit} />
              {receiptDiff && (
                <div className="notice" role="status" style={{ marginBottom: 14 }}>
                  <strong>
                    {receiptDiff.missing} no longer detected · {receiptDiff.repeated} repeated · {receiptDiff.fresh} new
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
        <span className="tracker-footer-label">Other ways to check a paper</span>
        <a href="/notebook">Manuscript PDF check</a>
        <a href="/studio?mode=presubmit">Pre-submission Studio</a>
        <a href="/screen">Reference &amp; BibTeX screener</a>
      </div>
    </div>
  );
}
