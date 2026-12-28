"use client";
import { useState } from "react";
import { calculationLabels } from "@/lib/proof-labels";
import { PROVIDER_SHORT } from "@/lib/studio-constants";
import { ensureThreads, draftEvidence, getReviewDrafts, type Review, type Session } from "@/lib/studio";

export function CompareReports({session, jump, open}: {
  session: Session;
  jump: (quote: string, position?: number) => void;
  open: (review: Review) => void;
}) {
  const [expanded, expand] = useState(false);
  const [pair, choose] = useState<[number, number]>();
  const reports = session.reviews;
  const last = reports.length - 1;
  const threads = ensureThreads(session);
  const indexes: [number, number] =
    pair && reports[pair[0]] && reports[pair[1]] ? pair : [last - 1, last];
  const label = (r: Review, i: number) => [
    "#" + (i + 1), r.imported ? "Imported" : PROVIDER_SHORT[r.provider],
    r.model, r.mode, threads.find(t => t.id === r.threadId)?.title,
  ].filter(Boolean).join(" · ");
  return <details className="compare-reports" onToggle={e => expand(e.currentTarget.open)}>
    <summary>Compare reports ({reports.length})</summary>
    {expanded && <>
      <small>Compare passages, calculations, and assumptions. Agreeing reports can share a flawed assumption.</small>
      <div className="report-columns">
        {(["first", "second"] as const).map((slot) => {
          const side = slot === "first" ? 0 : 1;
          const index = indexes[side];
          const otherIndex = side === 0 ? indexes[1] : indexes[0];
          const report = reports[index];
          if (!report) return null;
          const other = reports[otherIndex];
          return <article key={slot}>
            <select aria-label={side ? "Second report" : "First report"} value={index} onChange={e => {
              const val = Number(e.target.value);
              const next: [number, number] = side === 0 ? [val, indexes[1]] : [indexes[0], val];
              choose(next);
            }}>
              {reports.map((r, i) => (
                <option
                  key={r.id || `${r.provider}-${r.time}-${r.mode}-${r.summary.slice(0, 24)}`}
                  value={i}
                  disabled={i === otherIndex}
                >
                  {label(r, i)}
                </option>
              ))}
            </select>
            {report.question && <p><b>Request</b> {report.question}</p>}
            <p>{report.summary}</p>
            <p><b>Evidence</b> {report.evidence}</p>
            {getReviewDrafts(report).map((draft) => {
              const {span,problem} = draftEvidence(session.text,draft);
              const labels = problem ? null : calculationLabels(draft.proof);
              const same = other
                ? getReviewDrafts(other).some(d => {
                    const {span:match,problem:otherProblem} = draftEvidence(session.text,d);
                    return !problem && !otherProblem && span && match && span.start === match.start && span.end === match.end &&
                      d.proof.method === draft.proof.method && d.proof.reported === draft.proof.reported &&
                      d.proof.operator === draft.proof.operator && JSON.stringify(d.proof.inputs) === JSON.stringify(draft.proof.inputs);
                  })
                : false;
              return <section key={`${draft.location}|${draft.excerpt}|${draft.proof.method}|${draft.proof.inputs.join(",")}|${draft.proof.reported}`}>
                <strong>{draft.location}</strong>
                <blockquote>{draft.excerpt}</blockquote>
                {labels && <code>{labels.formula} → {labels.computed} (reported {labels.reported})</code>}
                <p>{draft.assumption}</p>
                <small>{problem ? problem : same ? "Same passage and calculation in both" : "No exact match in the other report"}</small>
                {span && <button className="chip-btn" onClick={() => jump(draft.excerpt,span.start)}>Show passage</button>}
              </section>;
            })}
            <p><b>Limitations</b> {report.limitations || "None supplied"}</p>
            <button className="run" onClick={() => open(report)}>Open thread</button>
          </article>;
        })}
      </div>
    </>}
  </details>;
}
