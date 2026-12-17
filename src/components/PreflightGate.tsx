"use client";

import { useState } from "react";
import { SupplementCheck } from "@/components/SupplementCheck";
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
    <div className="space-y-10">
      <section className="mx-auto max-w-4xl px-4 pt-8">
        <p className="text-xs font-semibold uppercase tracking-widest text-neutral-500">
          Pre-Publication Gate · Zero-Retention Local Copyediting
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Deterministic Excel &amp; JATS XML Preflight Before Acceptance
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-neutral-600">
          Run deterministic spreadsheet, PRNG, and JATS XML table-arithmetic checks privately in
          your browser before peer review or publication. Nothing is uploaded, logged, or written to
          the public clearinghouse.
        </p>

        <div className="mt-6 rounded-xl border border-neutral-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold">JATS XML / NXML Manuscript Screener</h2>
              <p className="mt-1 text-xs text-neutral-600">
                Extracts <code>&lt;table-wrap&gt;</code> blocks and body statistics locally and runs
                GRIM, Statcheck, and arithmetic consistency checks.
              </p>
            </div>
            <label className="cursor-pointer rounded-lg bg-neutral-900 px-4 py-2 text-xs font-medium text-white hover:bg-neutral-800">
              Select .xml / .nxml
              <input
                type="file"
                accept=".xml,.nxml,application/xml,text/xml"
                className="sr-only"
                onChange={(e) => void onXmlFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          {xmlError && (
            <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{xmlError}</p>
          )}

          {xmlReceipt && (
            <div className="mt-4 space-y-3 border-t border-neutral-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap gap-3">
                  <span className="font-semibold">
                    Status:{" "}
                    {xmlReceipt.status === "clean"
                      ? "Clean (0 deterministic flags)"
                      : `${xmlReceipt.flagged} flag(s) to review`}
                  </span>
                  <span>Tables parsed: {tablesChecked}</span>
                  <span>Consistent checks: {xmlReceipt.consistent}</span>
                  <span>Isolation: {xmlReceipt.isolationGuarantee}</span>
                </div>
                <button
                  type="button"
                  onClick={downloadReceipt}
                  className="rounded-md border border-neutral-300 px-3 py-1 font-medium hover:bg-neutral-50"
                >
                  Download PreflightReceipt JSON
                </button>
              </div>
              {xmlReceipt.findings.length > 0 && (
                <ul className="space-y-2 text-xs">
                  {xmlReceipt.findings.map((f) => (
                    <li
                      key={`${f.file}:${f.kind}:${f.location}:${f.detail}`}
                      className="rounded-md border border-amber-200 bg-amber-50 p-3"
                    >
                      <div className="font-semibold text-amber-950">
                        [{f.severity}] {f.location}
                      </div>
                      <div className="mt-1 text-amber-900">{f.detail}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </section>

      <SupplementCheck />
    </div>
  );
}
