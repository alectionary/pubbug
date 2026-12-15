"use client";
import { useEffect, useState } from "react";
import { Download, ShieldAlert, ShieldCheck, X } from "lucide-react";
import {
  buildBundleJson,
  buildEditorEmailDraft,
  buildPubPeerDraft,
  type ProofBundleInput,
} from "@/lib/forensics/proof-bundle";
import type { PreflightResult } from "@/lib/forensics/anti-fp";
import { Copy } from "../Submit";

export function ProofBundleModal({
  bundle,
  onClose,
}: {
  bundle: ProofBundleInput;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"pubpeer" | "editor" | "json">("pubpeer");
  const [preflight, setPreflight] = useState<PreflightResult | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setChecking(true);
    fetch("/api/preflight", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        doi: bundle.doi,
        lens: bundle.lens,
        location: bundle.location,
        summary: bundle.summary,
        excerpt: bundle.observations.join(" "),
        competingExplanationsTested: bundle.caveats,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: PreflightResult | null) => {
        if (!cancelled) setPreflight(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bundle]);

  const effectiveBundle: ProofBundleInput = preflight?.sanitizedSummary
    ? { ...bundle, summary: preflight.sanitizedSummary }
    : bundle;

  const pubpeerText = buildPubPeerDraft(effectiveBundle);
  const editorText = buildEditorEmailDraft(effectiveBundle);
  const jsonText = buildBundleJson(effectiveBundle);

  const activeText =
    tab === "pubpeer" ? pubpeerText : tab === "editor" ? editorText : jsonText;

  function downloadJson() {
    const blob = new Blob([jsonText], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pubbug-evidence-${(bundle.doi || "report").replace(/[^a-z0-9]+/gi, "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="card proof-drawer" aria-label="Evidence proof bundle">
      <div className="page-head">
        <div>
          <span className="pill pill-verified">Reproducible Proof Bundle</span>
          <h2 style={{ marginTop: 8 }}>
            {bundle.lens} · {bundle.location}
          </h2>
        </div>
        <button type="button" className="run" onClick={onClose}>
          <X size={15} /> Close
        </button>
      </div>

      <div className="notice" style={{ marginBottom: 12 }}>
        <div className="meta" style={{ marginBottom: 6 }}>
          {checking ? (
            <span className="pill pill-muted">Running anti-false-flag preflight…</span>
          ) : preflight ? (
            <>
              <span
                className={
                  preflight.status === "BLOCK_LIKELY_FP"
                    ? "pill pill-retracted"
                    : preflight.status === "WARN_CHECK_CONTEXT"
                      ? "pill pill-challenge"
                      : "pill pill-verified"
                }
              >
                {preflight.status === "PASS" ? (
                  <ShieldCheck size={13} />
                ) : (
                  <ShieldAlert size={13} />
                )}
                Preflight: {preflight.status} ({preflight.readinessScore}/100)
              </span>
              <span>
                {preflight.blockers.length} blocker(s) · {preflight.warnings.length}{" "}
                warning(s) · {preflight.passed.length} passed
              </span>
            </>
          ) : (
            <span className="pill pill-muted">Preflight check offline</span>
          )}
        </div>
        {preflight?.blockers.map((b) => (
          <div key={b.id} style={{ color: "var(--red)", marginTop: 4 }}>
            <strong>Blocker — {b.label}:</strong> {b.detail}
          </div>
        ))}
        {preflight?.warnings.map((w) => (
          <div key={w.id} style={{ color: "var(--amber)", marginTop: 4 }}>
            <strong>Check — {w.label}:</strong> {w.detail}
          </div>
        ))}
      </div>

      <p>
        Drafted in neutral, strictly factual language (observations and
        reproducible steps only, no claims about intent). Verify every digit and
        check the original source before posting.
      </p>
      {bundle.sourceHash && (
        <small>
          Source digest ({bundle.sourceName}): <code>{bundle.sourceHash}</code>
        </small>
      )}
      <div className="filter-pills" style={{ marginTop: 12 }}>
        <button
          type="button"
          className={tab === "pubpeer" ? "cta" : "run"}
          onClick={() => setTab("pubpeer")}
        >
          PubPeer draft
        </button>
        <button
          type="button"
          className={tab === "editor" ? "cta" : "run"}
          onClick={() => setTab("editor")}
        >
          Journal editor email
        </button>
        <button
          type="button"
          className={tab === "json" ? "cta" : "run"}
          onClick={() => setTab("json")}
        >
          Evidence JSON
        </button>
      </div>
      <pre className="proof-pre">{activeText}</pre>
      <div className="actions">
        <Copy label="Copy draft" value={activeText} />
        <button type="button" className="run" onClick={downloadJson}>
          <Download size={15} /> Download bundle (.json)
        </button>
        <a
          className="run"
          href={
            bundle.doi
              ? "/contribute?doi=" + encodeURIComponent(bundle.doi)
              : "/contribute"
          }
        >
          Submit to PubBug community →
        </a>
        {bundle.doi && (
          <a
            className="run"
            href={
              "https://pubpeer.com/search?q=" + encodeURIComponent(bundle.doi)
            }
            target="_blank"
            rel="noreferrer"
          >
            Check PubPeer ↗
          </a>
        )}
      </div>
    </section>
  );
}
