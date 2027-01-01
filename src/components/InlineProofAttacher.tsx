"use client";

import { useMemo, useState } from "react";
import { Calculator, CheckCircle2, AlertTriangle, HelpCircle } from "lucide-react";
import {
  calculate,
  methods,
  type Proof,
  type ProofMethod,
  type ProofOperator,
} from "@/lib/proof";
import { formatEmbeddedProof } from "@/lib/domain/comment-format";
import s from "./InlineProofAttacher.module.css";

const DEFAULT_METHOD: {
  id: ProofMethod;
  shortLabel: string;
  reportedLabel: string;
  defaultInputs: string[];
  defaultOperator: ProofOperator;
  defaultReported: string;
} = {
  id: "percent",
  shortLabel: "Count / %",
  reportedLabel: "Reported %",
  defaultInputs: ["3", "8"],
  defaultOperator: "=",
  defaultReported: "75.0",
};

const QUICK_METHODS = [
  DEFAULT_METHOD,
  {
    id: "t" as ProofMethod,
    shortLabel: "t-test → p",
    reportedLabel: "Reported p",
    defaultInputs: ["1.20", "28"],
    defaultOperator: "=" as ProofOperator,
    defaultReported: "0.004",
  },
  {
    id: "F" as ProofMethod,
    shortLabel: "F-test → p",
    reportedLabel: "Reported p",
    defaultInputs: ["11.36", "1", "58"],
    defaultOperator: "<" as ProofOperator,
    defaultReported: "0.001",
  },
  {
    id: "chi2" as ProofMethod,
    shortLabel: "χ² → p",
    reportedLabel: "Reported p",
    defaultInputs: ["3.84", "1"],
    defaultOperator: "=" as ProofOperator,
    defaultReported: "0.05",
  },
  {
    id: "ciBound" as ProofMethod,
    shortLabel: "Estimate in CI",
    reportedLabel: "Point estimate",
    defaultInputs: ["1.1", "1.5"],
    defaultOperator: "=" as ProofOperator,
    defaultReported: "1.8",
  },
] as const;

export function InlineProofAttacher({
  disabled,
  onInsert,
  onClose,
}: {
  disabled?: boolean;
  onInsert: (text: string) => void;
  onClose: () => void;
}) {
  const [methodId, setMethodId] = useState<ProofMethod>("percent");
  const spec = QUICK_METHODS.find((m) => m.id === methodId) ?? DEFAULT_METHOD;
  const [inputs, setInputs] = useState<string[]>([...spec.defaultInputs]);
  const [operator, setOperator] = useState<ProofOperator>(spec.defaultOperator);
  const [reported, setReported] = useState<string>(spec.defaultReported);

  const inputLabels = methods[methodId].slice(1);

  function switchMethod(nextId: ProofMethod) {
    const next = QUICK_METHODS.find((m) => m.id === nextId);
    if (!next) return;
    setMethodId(nextId);
    setInputs([...next.defaultInputs]);
    setOperator(next.defaultOperator);
    setReported(next.defaultReported);
  }

  const evaluation = useMemo(() => {
    const parsed = inputs.map((v) => Number(v.trim()));
    if (inputs.some((v) => !v.trim()) || parsed.some((n) => !Number.isFinite(n))) {
      return { error: "Enter valid numbers for all inputs." } as const;
    }
    const proof: Proof = {
      method: methodId,
      inputs: parsed,
      operator,
      reported: reported.trim(),
    };
    try {
      const result = calculate(proof);
      return { proof, result } as const;
    } catch (err) {
      return {
        error: err instanceof Error ? err.message : "Could not calculate check.",
      } as const;
    }
  }, [methodId, inputs, operator, reported]);

  function handleInsert() {
    if ("error" in evaluation) return;
    const { proof, result } = evaluation;
    const marker = formatEmbeddedProof(proof);
    const verdict = result.inconclusive
      ? "is at a rounding boundary"
      : result.mismatch
        ? "differs from the printed value"
        : "matches the printed value";
    const summary = `${methods[methodId][0]} (${result.formula} = ${result.result}, reported ${proof.operator} ${proof.reported}) ${verdict}.`;
    onInsert(`${marker}\n${summary}`);
    onClose();
  }

  return (
    <div className={s.panel} role="region" aria-label="Attach verified calculation">
      <div className={s.head}>
        <strong>
          <Calculator size={15} aria-hidden="true" /> Verify &amp; attach a calculation
        </strong>
        <button type="button" className={s.close} onClick={onClose}>
          Close
        </button>
      </div>
      <p className={s.hint}>
        Runs locally in your browser. Readers see a live, independently recomputed verdict inside your comment.
      </p>
      <div className={s.methods} role="group" aria-label="Calculation type">
        {QUICK_METHODS.map((m) => (
          <button
            key={m.id}
            type="button"
            disabled={disabled}
            aria-pressed={m.id === methodId}
            onClick={() => switchMethod(m.id)}
          >
            {m.shortLabel}
          </button>
        ))}
      </div>
      <div className={s.fields}>
        {inputLabels.map((label, idx) => (
          <label key={methodId + "-" + label}>
            <span>{label}</span>
            <input
              type="text"
              inputMode="decimal"
              disabled={disabled}
              value={inputs[idx] ?? ""}
              onChange={(e) => {
                const next = [...inputs];
                next[idx] = e.target.value;
                setInputs(next);
              }}
            />
          </label>
        ))}
        {methodId !== "ciBound" && (
          <label className={s.opField}>
            <span>Operator</span>
            <select
              disabled={disabled}
              value={operator}
              onChange={(e) => setOperator(e.target.value as ProofOperator)}
            >
              <option value="=">=</option>
              <option value="<">&lt;</option>
              <option value="<=">≤</option>
              <option value=">">&gt;</option>
              <option value=">=">≥</option>
            </select>
          </label>
        )}
        <label>
          <span>{spec.reportedLabel}</span>
          <input
            type="text"
            inputMode="decimal"
            disabled={disabled}
            value={reported}
            onChange={(e) => setReported(e.target.value)}
          />
        </label>
      </div>
      {"error" in evaluation ? (
        <p className={s.error} role="status">
          {evaluation.error}
        </p>
      ) : (
        <div
          className={s.preview}
          data-state={
            evaluation.result.inconclusive
              ? "boundary"
              : evaluation.result.mismatch
                ? "mismatch"
                : "match"
          }
          role="status"
        >
          <div className={s.verdict}>
            {evaluation.result.inconclusive ? (
              <HelpCircle size={15} aria-hidden="true" />
            ) : evaluation.result.mismatch ? (
              <AlertTriangle size={15} aria-hidden="true" />
            ) : (
              <CheckCircle2 size={15} aria-hidden="true" />
            )}
            <strong>
              {evaluation.result.inconclusive
                ? "Boundary / rounding edge"
                : evaluation.result.mismatch
                  ? "Discrepancy beyond rounding"
                  : "Matches printed value"}
            </strong>
          </div>
          <div className={s.formula}>
            {evaluation.result.formula} → <code>{evaluation.result.result}</code> (reported{" "}
            <code>
              {evaluation.proof.operator} {evaluation.proof.reported}
            </code>
            )
          </div>
          <button
            type="button"
            className="run compact-btn"
            disabled={disabled}
            onClick={handleInsert}
          >
            Insert verified check into comment
          </button>
        </div>
      )}
    </div>
  );
}
