import {
  calculate,
  type Proof,
  type ProofMethod,
  type ProofOperator,
} from "../proof";

export function normalizeReportedDecimal(raw: string): string | null {
  let s = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/%+$/, "")
    .replace(/,/g, "")
    .trim();
  if (!s) return null;
  if (s.startsWith("+")) s = s.slice(1);
  if (/^-?(?:\d{1,13}(?:\.\d{1,9})?|\.\d{1,9})$/.test(s)) return s;
  const n = Number(s);
  if (!Number.isFinite(n) || Math.abs(n) > 1e12) return null;
  const fixed = Number(n.toPrecision(8)).toString();
  if (/^-?(?:\d{1,13}(?:\.\d{1,9})?|\.\d{1,9})$/.test(fixed)) return fixed;
  return null;
}

export function buildVerifiedProof(
  method: ProofMethod,
  inputs: readonly number[],
  reported: string | number,
  operator: ProofOperator = "=",
): Proof | undefined {
  if (!inputs.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e12)) {
    return undefined;
  }
  const repStr =
    typeof reported === "number"
      ? normalizeReportedDecimal(String(reported))
      : normalizeReportedDecimal(reported);
  if (!repStr) return undefined;
  const proof: Proof = {
    method,
    inputs: [...inputs],
    reported: repStr,
    operator,
  };
  try {
    const run = calculate(proof);
    if (run.mismatch && !run.inconclusive) return proof;
  } catch {
    return undefined;
  }
  return undefined;
}
