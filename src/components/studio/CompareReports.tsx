"use client";
import { useState } from "react";
import { calculate } from "@/lib/proof";
import { ensureThreads, findQuoteSpan, getReviewDrafts, type Review, type Session } from "@/lib/studio";

export function CompareReports({session, jump, open}: {
  session: Session;
  jump: (quote: string) => void;
  open: (review: Review) => void;
}) {
  const [expanded, expand] = useState(false);
  const [pair, choose] = useState<number[]>();
  const reports = session.reviews;
  const last = reports.length - 1;
  const threads = ensureThreads(session);
  const indexes = pair?.every(i => reports[i]) ? pair : [last - 1, last];
  const label = (r: Review, i: number) => [
    "#" + (i + 1), r.imported ? "Imported" : r.provider === "codex" ? "Codex" : "Claude",
    r.model, r.mode, threads.find(t => t.id === r.threadId)?.title,
  ].filter(Boolean).join(" · ");
  return <details className="compare-reports" onToggle={e => expand(e.currentTarget.open)}>
    <summary>Compare reports ({reports.length})</summary>
    {expanded && <>
      <small>Compare the quoted passages, calculations and assumptions. Matching calculations can share the same mistaken assumption.</small>
      <div className="report-columns">
        {indexes.map((index, side) => {
          const report = reports[index];
          const other = reports[indexes[1-side]];
          return <article key={side}>
            <select aria-label={side ? "Second report" : "First report"} value={index} onChange={e => {
              const next = [...indexes];
              next[side] = Number(e.target.value);
              choose(next);
            }}>
              {reports.map((r,i) => <option key={i} value={i} disabled={i === indexes[1-side]}>{label(r,i)}</option>)}
            </select>
            {report.question && <p><b>Request</b> {report.question}</p>}
            <p>{report.summary}</p>
            <p><b>Evidence</b> {report.evidence}</p>
            {getReviewDrafts(report).map((draft,i) => {
              const span = findQuoteSpan(session.text,draft.excerpt);
              const same = getReviewDrafts(other).some(d => {
                const match = findQuoteSpan(session.text,d.excerpt);
                return span && match && span.start === match.start && span.end === match.end &&
                  d.proof.method === draft.proof.method && d.proof.reported === draft.proof.reported &&
                  d.proof.operator === draft.proof.operator && JSON.stringify(d.proof.inputs) === JSON.stringify(draft.proof.inputs);
              });
              return <section key={i}>
                <strong>{draft.location}</strong>
                <blockquote>{draft.excerpt}</blockquote>
                <code>{draft.proof.method}({draft.proof.inputs.join(", ")}) → {calculate(draft.proof).result}</code>
                <p>Reported {draft.proof.operator} {draft.proof.reported} · {draft.assumption}</p>
                <small>{!span ? "Quote missing from source" : same ? "Same passage and calculation in both" : "No exact match in the other report"}</small>
                {span && <button className="chip-btn" onClick={() => jump(draft.excerpt)}>Show passage</button>}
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
