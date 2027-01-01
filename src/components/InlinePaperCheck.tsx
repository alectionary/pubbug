"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Play, ShieldAlert } from "lucide-react";
import { paperLink } from "@/lib/community-meta";
import s from "./InlinePaperCheck.module.css";

type StatCheckItem = {
  raw: string;
  reportedP: string;
  computedP: number;
  isDiscrepancy: boolean;
  isDecisionError: boolean;
  consequence?: string;
};

type AdvancedCheckItem = {
  detector?: string;
  title?: string;
  explanation?: string;
  excerpt?: string;
  reported?: string;
  computed?: string;
  nextCheck?: string;
};

type RetractedRef = {
  doi?: string;
  title: string;
  year?: number;
};

type AuditResponse = {
  paper?: {
    fullTextSource?: string;
    fullTextFallbackReason?: string;
    retractedReferences?: RetractedRef[];
    totalReferencesChecked?: number;
  };
  statChecks?: StatCheckItem[];
  advancedChecks?: AdvancedCheckItem[];
  error?: string;
};

function sendToComposer(
  body: string,
  excerpt: string,
  kind: "statistical" | "citation" = "statistical",
) {
  window.dispatchEvent(
    new CustomEvent("pubbug-draft-comment", {
      detail: { body, excerpt, kind },
    }),
  );
  window.location.hash = "compose-comment";
}

export function InlinePaperCheck({
  doi,
  hasFindings,
}: {
  doi: string;
  hasFindings: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<AuditResponse | null>(null);

  async function runCheck() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: doi }),
      });
      const data = (await res.json()) as AuditResponse;
      if (!res.ok) {
        setError(data.error || "Could not run live check.");
        return;
      }
      setReport(data);
    } catch {
      setError("Network error while checking this paper.");
    } finally {
      setBusy(false);
    }
  }

  const statDiscrepancies = (report?.statChecks ?? []).filter((item) => item.isDiscrepancy);
  const advancedFlags = report?.advancedChecks ?? [];
  const retractedRefs = report?.paper?.retractedReferences ?? [];
  const totalFlags = statDiscrepancies.length + advancedFlags.length + retractedRefs.length;

  return (
    <section id="instant-check" className={s.box} aria-label="On-demand automated paper check">
      <div className={s.head}>
        <div>
          <h2 className={s.title}>
            {hasFindings ? "Run an on-demand check" : "Check this paper right now"}
          </h2>
          <p className={s.sub}>
            Screens available open-access text for statistical mismatches, arithmetic inconsistencies, and retracted references. Nothing is posted automatically.
          </p>
        </div>
        <button
          type="button"
          className={report ? "run" : "cta"}
          disabled={busy}
          onClick={() => void runCheck()}
        >
          <Play size={14} aria-hidden="true" />
          {busy ? "Checking paper…" : report ? "Run again" : "Run instant check"}
        </button>
      </div>

      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}

      {report && (
        <div className={s.results} aria-live="polite">
          <div className={s.coverage}>
            <span>
              <strong>Scanned:</strong> {report.paper?.fullTextSource || "Available metadata"}
            </span>
            {typeof report.paper?.totalReferencesChecked === "number" &&
              report.paper.totalReferencesChecked > 0 && (
                <span>
                  · Checked {report.paper.totalReferencesChecked} references for retractions
                </span>
              )}
          </div>
          {report.paper?.fullTextFallbackReason && (
            <p className={s.fallback}>{report.paper.fullTextFallbackReason}</p>
          )}

          {totalFlags === 0 ? (
            <div className={s.clean}>
              <CheckCircle2 size={18} aria-hidden="true" />
              <div>
                <strong>No automated flags in the scanned text</strong>
                <p>
                  {report.statChecks?.length
                    ? `${report.statChecks.length} reported test ${report.statChecks.length === 1 ? "statistic" : "statistics"} matched recomputed p-values. `
                    : "No recognized statistical or arithmetic mismatches were found in the scanned excerpt. "}
                  Automated checks cannot verify paywalled tables, raw data, or figures —{" "}
                  <a href={"/validate?q=" + encodeURIComponent(doi)}>paste tables or full text</a> for a deeper check.
                </p>
              </div>
            </div>
          ) : (
            <div className={s.flagList}>
              <p className={s.flagLead}>
                <AlertTriangle size={16} aria-hidden="true" />
                <span>
                  Found {totalFlags} automated {totalFlags === 1 ? "lead" : "leads"} to verify against the original paper.
                </span>
              </p>

              {retractedRefs.map((ref) => (
                <article key={ref.doi || `${ref.title}:${ref.year ?? ""}`} className={s.flagItem}>
                  <div className={s.flagMeta}>
                    <ShieldAlert size={14} aria-hidden="true" />
                    <strong>Retracted reference cited</strong>
                    {ref.year ? <span>{ref.year}</span> : null}
                  </div>
                  <p className={s.flagText}>
                    {ref.doi ? (
                      <a href={paperLink(ref.doi)}>{ref.title}</a>
                    ) : (
                      ref.title
                    )}
                  </p>
                  <div className={s.flagActions}>
                    <button
                      type="button"
                      className="run compact-btn"
                      onClick={() =>
                        sendToComposer(
                          `This paper cites a retracted reference: "${ref.title}"${ref.doi ? ` (${ref.doi})` : ""}. Does any headline claim rely on it?`,
                          ref.doi ? `Cited retracted work: ${ref.doi}` : ref.title,
                          "citation",
                        )
                      }
                    >
                      Draft comment about this reference
                    </button>
                  </div>
                </article>
              ))}

              {statDiscrepancies.map((item) => {
                const computedText =
                  item.computedP < 0.0001
                    ? "< 0.0001"
                    : item.computedP.toFixed(4);
                return (
                  <article key={`${item.raw}:${item.reportedP}:${item.computedP}`} className={s.flagItem}>
                    <div className={s.flagMeta}>
                      <strong>
                        {item.isDecisionError
                          ? "Decision-threshold p-value mismatch"
                          : "Test statistic / p-value mismatch"}
                      </strong>
                    </div>
                    <p className={s.flagMono}>
                      Reported: {item.raw} · Recomputed two-sided p = {computedText}
                    </p>
                    {item.consequence && <p className={s.flagText}>{item.consequence}</p>}
                    <div className={s.flagActions}>
                      <button
                        type="button"
                        className="run compact-btn"
                        onClick={() =>
                          sendToComposer(
                            `Recomputing "${item.raw}" gives a two-sided p-value of ${computedText}. Could one-tailed testing, adjustment, or a typographical error in the test statistic or degrees of freedom explain the difference?`,
                            item.raw,
                            "statistical",
                          )
                        }
                      >
                        Draft comment with this check
                      </button>
                    </div>
                  </article>
                );
              })}

              {advancedFlags.slice(0, 6).map((item) => (
                <article
                  key={`${item.detector ?? ""}:${item.title ?? ""}:${item.excerpt ?? ""}:${item.reported ?? ""}`}
                  className={s.flagItem}
                >
                  <div className={s.flagMeta}>
                    <strong>{item.title || item.detector || "Numerical check"}</strong>
                  </div>
                  {item.explanation && <p className={s.flagText}>{item.explanation}</p>}
                  {item.excerpt && <blockquote className={s.flagQuote}>{item.excerpt}</blockquote>}
                  <div className={s.flagActions}>
                    <button
                      type="button"
                      className="run compact-btn"
                      onClick={() =>
                        sendToComposer(
                          `${item.title || "Numerical check"}: ${item.explanation || ""} Could rounding, exclusions, or another denominator explain the printed value?`.trim(),
                          (item.excerpt || "").slice(0, 480),
                          "statistical",
                        )
                      }
                    >
                      Draft comment with this check
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          <div className={s.footerLinks}>
            <a href={"/validate?q=" + encodeURIComponent(doi)}>
              Open full deterministic report →
            </a>
            <a href={"/studio?q=" + encodeURIComponent(doi)}>
              Inspect PDF or source data in Studio →
            </a>
          </div>
        </div>
      )}
    </section>
  );
}
