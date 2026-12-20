"use client";
import { useEffect, useState } from "react";
import { Download, MessageSquare, ShieldAlert, ShieldCheck, X } from "lucide-react";
import {
  buildBundleJson,
  buildEditorEmailDraft,
  buildPubPeerDraft,
  type ProofBundleInput,
} from "@/lib/forensics/proof-bundle";
import type { PreflightResult } from "@/lib/forensics/anti-fp";
import { paperLink, type CommentKind } from "@/lib/community";
import { blank, normalizeIdentifier, type Draft } from "@/lib/proof";
import { Copy } from "../Submit";

const PREFILL_COMMENT_KEY = "pubbug_prefill_comment";
const RESUBMIT_DRAFT_KEY = "pubbug_resubmit_draft";

function lensToCommentKind(lens: ProofBundleInput["lens"]): CommentKind {
  if (lens === "Image / Blot" || lens === "Spectra / Vector") return "figure";
  if (lens === "Spreadsheet / Source Data") return "data";
  if (lens === "ML Code") return "methodology";
  return "statistical";
}

function isValidTargetId(raw: string): boolean {
  const norm = normalizeIdentifier(raw);
  return (
    /^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(norm) ||
    /^PMID:\d{5,9}$/i.test(norm)
  );
}

export function ProofBundleModal({
  bundle,
  onClose,
}: {
  bundle: ProofBundleInput;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"pubpeer" | "editor" | "json">("pubpeer");
  const [doiInput, setDoiInput] = useState(bundle.doi || "");
  const [preflightState, setPreflightState] = useState<{
    key: string;
    data: PreflightResult | null;
  } | null>(null);

  const normalizedDoi = doiInput.trim() ? normalizeIdentifier(doiInput) : "";
  const validDoi = isValidTargetId(normalizedDoi);
  const requestKey = `${validDoi ? normalizedDoi : ""}|${bundle.lens}|${bundle.location}|${bundle.summary}|${bundle.observations.length}`;
  const checking = preflightState?.key !== requestKey;
  const preflight =
    preflightState?.key === requestKey ? preflightState.data : null;

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const r = await fetch("/api/preflight", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              doi: validDoi ? normalizedDoi : undefined,
              lens: bundle.lens,
              location: bundle.location,
              summary: bundle.summary,
              excerpt: bundle.observations.join(" ").slice(0, 3900),
              paperText: bundle.paperText
                ? bundle.paperText.slice(0, 58000)
                : undefined,
              competingExplanationsTested: bundle.caveats,
              secondDiffR: bundle.secondDiffR,
              controlSecondDiffR: bundle.controlSecondDiffR,
              relResidual: bundle.relResidual,
              controlRelResidual: bundle.controlRelResidual,
              pixelChallenge: bundle.pixelChallenge,
              spreadsheetEvidence: bundle.spreadsheetEvidence,
              sourceSha256:
                bundle.sourceHash && /^[a-f0-9]{64}$/i.test(bundle.sourceHash)
                  ? bundle.sourceHash
                  : undefined,
              proof: bundle.proof
                ? { ...bundle.proof, claim: "arithmetic_mismatch" }
                : undefined,
            }),
          });
          const data = r.ok ? ((await r.json()) as PreflightResult) : null;
          if (!cancelled) setPreflightState({ key: requestKey, data });
        } catch {
          if (!cancelled) setPreflightState({ key: requestKey, data: null });
        }
      })();
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [bundle, normalizedDoi, validDoi, requestKey]);

  const nextDoi = validDoi ? normalizedDoi : bundle.doi;
  const effectiveBundle: ProofBundleInput = {
    ...bundle,
    ...(nextDoi !== undefined ? { doi: nextDoi } : {}),
    summary: preflight?.sanitizedSummary || bundle.summary,
  };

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
    a.download = `pubbug-evidence-${(effectiveBundle.doi || "report").replace(/[^a-z0-9]+/gi, "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function openPaperDossierPost() {
    if (!validDoi) return;
    const obsText = effectiveBundle.observations
      .slice(0, 6)
      .map((o) => `- ${o}`)
      .join("\n");
    const caveatText = effectiveBundle.caveats.length
      ? `\n\nContext / alternative explanations checked:\n${effectiveBundle.caveats
          .slice(0, 4)
          .map((c) => `- ${c}`)
          .join("\n")}`
      : "";
    const bodyText = `${effectiveBundle.summary}${obsText ? "\n\nObservations:\n" + obsText : ""}${caveatText}`.slice(
      0,
      1950,
    );
    try {
      sessionStorage.setItem(
        PREFILL_COMMENT_KEY,
        JSON.stringify({
          doi: normalizedDoi,
          kind: lensToCommentKind(effectiveBundle.lens),
          location: effectiveBundle.location.slice(0, 120),
          excerpt: (effectiveBundle.observations[0] || "").slice(0, 480),
          body: bodyText,
          agent: "PubBug Forensic Lab",
        }),
      );
    } catch {}
    window.location.href = paperLink(normalizedDoi) + "#compose-comment";
  }

  function openMathProofSubmit() {
    if (effectiveBundle.proof) {
      const draft: Draft = {
        ...blank,
        doi: validDoi ? normalizedDoi : "",
        location: effectiveBundle.location.slice(0, 120),
        excerpt: (effectiveBundle.observations[0] || effectiveBundle.summary).slice(0, 380),
        assumption: (
          effectiveBundle.caveats[0] ||
          "Verify rounding precision, sample exclusions, and original table notes."
        ).slice(0, 300),
        agent: "PubBug Forensic Lab",
        proof: effectiveBundle.proof,
      };
      try {
        sessionStorage.setItem(RESUBMIT_DRAFT_KEY, JSON.stringify(draft));
      } catch {}
      window.location.href = "/contribute";
      return;
    }
    window.location.href = validDoi
      ? "/contribute?doi=" + encodeURIComponent(normalizedDoi)
      : "/contribute";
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

      <label style={{ marginBottom: 12 }}>
        Paper DOI, PMID, or arXiv ID (for preflight errata check &amp; PubBug submission)
        <input
          type="text"
          value={doiInput}
          onChange={(e) => setDoiInput(e.target.value)}
          placeholder="e.g. 10.1038/s41467-024-49308-8 or PMID:42344379"
        />
      </label>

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
            <strong>Blocker ({b.label}):</strong> {b.detail}
          </div>
        ))}
        {preflight?.warnings.map((w) => (
          <div key={w.id} style={{ color: "var(--amber)", marginTop: 4 }}>
            <strong>Check ({w.label}):</strong> {w.detail}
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
        <button
          type="button"
          className="cta"
          disabled={!validDoi}
          onClick={openPaperDossierPost}
        >
          <MessageSquare size={15} />
          {validDoi
            ? "Draft a comment"
            : "Enter a DOI to draft a comment"}
        </button>
        {(effectiveBundle.proof || effectiveBundle.lens === "Math / Tables") && (
          <button
            type="button"
            className="run"
            onClick={openMathProofSubmit}
          >
            Submit executable math proof
          </button>
        )}
        {validDoi && (
          <a
            className="run"
            href={
              "https://pubpeer.com/search?q=" + encodeURIComponent(normalizedDoi)
            }
            target="_blank"
            rel="noreferrer"
          >
            Check PubPeer ↗
          </a>
        )}
        <a className="run" href="/author-review">
          Checking your own draft? Open Author Review
        </a>
      </div>
    </section>
  );
}
