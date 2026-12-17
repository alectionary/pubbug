"use client";
import { useState } from "react";
import { Calculator } from "lucide-react";
import { calculate, type Proof } from "@/lib/proof";

export function Replay({
  proof,
  defaultOpen = false,
  onRun,
}: {
  proof: Proof;
  defaultOpen?: boolean;
  onRun?: () => void;
}) {
  const [run, setRun] = useState<ReturnType<typeof calculate> | undefined>(() =>
    defaultOpen ? calculate(proof) : undefined,
  );
  const state = run
    ? run.inconclusive
      ? "inconclusive"
      : run.mismatch
        ? "mismatch"
        : "consistent"
    : undefined;
  const heading = run
    ? run.inconclusive
      ? "Inconclusive"
      : run.mismatch
        ? "Discrepancy reproduced"
        : "Consistent"
    : "";
  return (
    <div className="replay-wrap">
      {!defaultOpen && (
        <button
          type="button"
          aria-expanded={!!run}
          className="run"
          onClick={() => { setRun(run ? undefined : calculate(proof)); if (!run) onRun?.(); }}
        >
          <Calculator size={14} />
          {run ? "Hide calculation" : "Check math"}
        </button>
      )}
      {run && (
        <div className="output math-check" data-state={state} role="status">
          <div className="math-check-head">
            <b>{heading}</b>
            <span>Browser recomputation</span>
          </div>
          <div className="math-check-grid">
            <div className="math-check-cell">
              <span>Paper reports</span>
              <div className="math-check-val">
                {proof.operator} {proof.reported}
              </div>
            </div>
            <div className="math-check-cell">
              <span>Math gives</span>
              <div className="math-check-val math-check-computed">
                <strong>{run.result}</strong>
              </div>
            </div>
          </div>
          <code>{run.formula}</code>
          <small>
            Recalculated on this device. Check the source and assumptions
            separately.
          </small>
        </div>
      )}
    </div>
  );
}
