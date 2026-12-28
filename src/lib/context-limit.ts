import type { Proof } from "./proof";

const probabilityTests = new Set(["t", "F", "chi2", "r", "z"]);
const hasAdjustment = /\b(?:weighted|adjusted|standardised|standardized|imputed|model[- ]based|kaplan[- ]meier)\b/i;
const hasDifferentTest = /\b(?:one[- ](?:sided|tailed)|adjusted|corrected|permutation|bootstrap|bonferroni|fdr)\b/i;

export function contextLimit(text: string, start: number, length: number, method: Proof["method"]) {
  const before = text.slice(Math.max(0, start - 100), start).split(/[.!?;]\s+|\n/).at(-1) ?? "";
  const after = text.slice(start + length, start + length + 100).split(/[.!?;]\s+|\n/)[0] ?? "";
  const context = before + text.slice(start, start + length) + after;
  if (method === "percent" || method === "frequency") {
    if (hasAdjustment.test(context)) return "The wording suggests weighting or adjustment. A simple count may use a different denominator.";
    if (/(?:\b(?:more than|less than|fewer than|at least|at most|up to|about|approximately|roughly|nearly|almost|around|over|under|some|estimated|approx\.?|circa)|[<>≤≥~≈])\s*$/i.test(before)) {
      return "This count is a bound or estimate. Check the exact count before comparing percentages.";
    }
  }
  if (method === "grim") {
    const sentence = text.slice(Math.max(0, start - 140), start).split(/[.!?]\s+|\n/).at(-1) ?? "";
    if (hasAdjustment.test(context) || /\b(?:continuous|multi[- ]item|(?:mean|average)\s+of\s+(?:\d+|several|multiple)\s+items?|BMI|body mass index|weight|height|temperature|blood pressure|reaction time|kilograms?|kg|cm|mmHg|seconds?|minutes?)\b/i.test(sentence + context.slice(before.length))) {
      return "This measurement may include fractions or weighting. The whole-number mean check cannot establish a discrepancy here.";
    }
  }
  if (probabilityTests.has(method) && hasDifferentTest.test(context)) {
    return "The paper mentions a different test or adjustment. Check the method before comparing p-values.";
  }
  return "";
}
