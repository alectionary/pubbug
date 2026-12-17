"use client";
import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { calculate, methods, type Proof } from "@/lib/proof";

function verdict(run: ReturnType<typeof calculate>) {
  return run.inconclusive
    ? "Inconclusive"
    : run.mismatch
      ? "Discrepancy reproduced"
      : "Consistent";
}

function verdictState(run?: ReturnType<typeof calculate>) {
  if (!run) return undefined;
  return run.inconclusive
    ? "inconclusive"
    : run.mismatch
      ? "mismatch"
      : "consistent";
}

export function InlineWorkbench({ proof }: { proof: Proof }) {
  const [values, setValues] = useState(() => proof.inputs.map(String));
  const [name, ...labels] = methods[proof.method];
  const editedProof: Proof = {
    ...proof,
    inputs: values.map((v) => (v.trim() ? Number(v) : Number.NaN)),
  };
  let run: ReturnType<typeof calculate> | undefined;
  let error = "";
  try {
    run = calculate(editedProof);
  } catch (e) {
    error = e instanceof Error ? e.message : "Check inputs.";
  }
  const changed = editedProof.inputs.some((n, i) => n !== proof.inputs[i]);

  return (
    <details className="card" style={{ marginTop: 12 }}>
      <summary>
        <b>Test competing assumptions ({name})</b> · Reported {proof.operator}{" "}
        {proof.reported}
      </summary>
      <div className="fields" style={{ marginTop: 12 }}>
        {labels.map((label, i) => (
          <label key={label}>
            {label}
            <input
              type="number"
              step="any"
              value={values[i]}
              onChange={(e) =>
                setValues(values.map((v, j) => (i === j ? e.target.value : v)))
              }
            />
          </label>
        ))}
      </div>
      <div
        className="output"
        data-state={verdictState(run)}
        role="status"
        aria-live="polite"
      >
        {run ? (
          <>
            <b>
              {changed ? "Hypothetical · " : "Published inputs · "}
              {verdict(run)}
            </b>
            <code>{run.formula}</code>
            Reported {proof.operator} {proof.reported} · Computed{" "}
            <strong>{run.result}</strong>
          </>
        ) : (
          <span>{error}</span>
        )}
      </div>
      <div className="actions">
        <button
          type="button"
          className="run"
          disabled={!changed}
          onClick={() => setValues(proof.inputs.map(String))}
        >
          <RotateCcw size={14} /> Reset to published inputs
        </button>
      </div>
    </details>
  );
}
