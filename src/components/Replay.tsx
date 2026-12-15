"use client";
import { useState } from "react";
import { Play } from "lucide-react";
import { calculate, type Proof } from "@/lib/proof";

export function Replay({
  proof,
  defaultOpen = false,
}: {
  proof: Proof;
  defaultOpen?: boolean;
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
  return (
    <div className="replay-wrap">
      <button
        type="button"
        aria-expanded={!!run}
        className="run"
        onClick={() => setRun(run ? undefined : calculate(proof))}
      >
        <Play size={14} fill="currentColor" />
        {run ? "Hide proof" : "Run proof"}
      </button>
      {run && (
        <div className="output" data-state={state} role="status">
          <b>
            {run.inconclusive
              ? "Inconclusive"
              : run.mismatch
                ? "Discrepancy reproduced"
                : "Consistent"}
          </b>
          <code>{run.formula}</code>Reported {proof.operator} {proof.reported} ·
          Computed <strong>{run.result}</strong>
          <small>
            Recalculated on this device. Check the source and assumptions
            separately.
          </small>
        </div>
      )}
    </div>
  );
}

