"use client";
import { useState } from "react";
import { Download, MessageSquare, ShieldAlert, ShieldCheck, X } from "lucide-react";
import {
  buildBundleJson,
  buildEditorEmailDraft,
  buildPubPeerDraft,
  type ProofBundleInput,
} from "@/lib/forensics/proof-bundle";
import type { PreflightResult } from "@/lib/forensics/anti-fp";
import { paperLink, type CommentKind } from "@/lib/community-meta";
import { blank, normalizeIdentifier, type Draft } from "@/lib/proof-meta";
import { Copy } from "@/components/CopyButton";

const PREFILL_COMMENT_KEY = "pubbug_prefill_comment";
const PREFILL_IMAGE_KEY = "pubbug_prefill_image";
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
    pending: boolean;
  } | null>(null);

  const normalizedDoi = doiInput.trim() ? normalizeIdentifier(doiInput) : "";
  const validDoi = isValidTargetId(normalizedDoi);
  const [draftError, setDraftError] = useState("");
  const requestKey = JSON.stringify({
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
  });
  const result = preflightState?.key === requestKey ? preflightState : null;
  const checking = result?.pending;
  const preflight = result?.data;

  async function checkEvidence() {
    setPreflightState({ key: requestKey, data: null, pending: true });
    let data: PreflightResult | null = null;
    try {
      const response = await fetch("/api/preflight", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: requestKey,
        signal: AbortSignal.timeout(30000),
      });
      if (response.ok) data = await response.json() as PreflightResult;
    } catch {
      data = null;
    }
    setPreflightState(current => current?.key === requestKey ? { key: requestKey, data, pending: false } : current);
  }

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
      if (effectiveBundle.previewImageDataUrl) {
        try {
          sessionStorage.setItem(
            PREFILL_IMAGE_KEY,
            JSON.stringify({
              doi: normalizedDoi,
              dataUrl: effectiveBundle.previewImageDataUrl,
              name: effectiveBundle.location.slice(0, 80) || "forensic-lab-comparison",
              transforms: effectiveBundle.previewTransforms,
              caption: effectiveBundle.location.slice(0, 200),
            }),
          );
        } catch {}
      }
    } catch {
      setDraftError("This browser could not save the draft. Copy it here before leaving.");
      return;
    }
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
      } catch {
        setDraftError("This browser could not save the draft. Copy it here before leaving.");
        return;
      }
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
          <span className="pill">Evidence draft</span>
          <h2 style={{ marginTop: 8 }}>
            {bundle.lens} · {bundle.location}
          </h2>
        </div>
        <button type="button" className="run" onClick={onClose}>
          <X size={15} /> Close
        </button>
      </div>

      <label style={{ marginBottom: 12 }}>
        Paper DOI, PMID or arXiv ID (optional)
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
            <span className="pill pill-muted">Checking the evidence…</span>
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
                {preflight.status === "PASS" ? "Evidence checks passed" : preflight.status === "BLOCK_LIKELY_FP" ? "Possible false alarm" : "Check the context"} ({preflight.readinessScore}/100)
              </span>
              <span>
                {preflight.blockers.length} blocker(s) · {preflight.warnings.length}{" "}
                warning(s) · {preflight.passed.length} passed
              </span>
            </>
          ) : (
            <span role="status">{result ? "The check failed. Your draft is still here." : "Evidence check not run"}</span>
          )}
        </div>
        {!checking && !preflight && <>
          <p>Send the ID, observations, excerpts, and supporting text or code to PubBug to check alternative explanations. Nothing posts publicly.</p>
          <button type="button" className="run" onClick={checkEvidence}>{result ? "Retry evidence check" : "Send to PubBug for checks"}</button>
        </>}
        {preflight?.passed.length ? <details>
          <summary>Show the checks that passed</summary>
          <ul>{preflight.passed.map(item => <li key={item.id}><ShieldCheck size={14} aria-hidden="true"/> <strong>{item.label}</strong> {item.detail}</li>)}</ul>
        </details> : null}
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
        Drafted in factual language (observations and reproducible steps only, no
        claims of intent). Verify every digit against the source before posting.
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
      {draftError && <p role="alert">{draftError}</p>}
      <pre className="proof-pre">{activeText}</pre>
      <div className="actions">
        <Copy label="Copy draft" value={activeText} />
        <button type="button" className="run" onClick={downloadJson}>
          <Download size={15} /> Download evidence (.json)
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
            Draft a calculation report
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
