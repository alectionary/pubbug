import { counts } from "../../public/standard/0.2/counts.mjs";
import { methods, type Proof } from "./proof-meta";
import { runStatCheckSummary } from "./forensics/statcheck";
import { checkNumbers } from "./forensics/numbers";
import { runGrimSummary } from "./forensics/grim";
import { tableF1, tablePercentages, type SourceTable } from "./studio-tables";
import type { ForensicHit } from "./studio";

import { contextLimit } from "./context-limit";
import { calculationLabels, statisticProof } from "./proof-labels";
export { calculationLabels, contextLimit, statisticProof };

const probabilityTests = new Set(["t", "F", "chi2", "r", "z"]);
const samePrinted = (a: string, b: string) => a.replace(/^(-?)0\./, "$1.") === b.replace(/^(-?)0\./, "$1.");
const normalized = (value: string) => value.replace(/[−‐‑‒–﹣－]/g, "-").replace(/≤/g, "<=").replace(/≥/g, ">=");

export type CalculationReading = ForensicHit & {
  kind: "arithmetic" | "statcheck" | "grim";
  outcome: "flagged" | "consistent" | "inconclusive";
  position: number;
  table?: SourceTable | undefined;
};

export function percentageReadings(text: string) {
  return counts(text).filter(row => !/[−+–]/.test(text[row.position - 1] ?? "")).map(row => {
    const { position, count, total, reported } = row;
    const excerpt = row.status === "context" ? text.slice(position).match(/^[^)]*\)/)?.[0] ?? row.excerpt : row.excerpt;
    const proof: Proof = { method: "percent", operator: "=", inputs: [count, total], reported };
    const limit = contextLimit(text, position, excerpt.length, "percent") ||
      (row.status === "context" ? "The count is qualified. Check it in context." :
      row.truncated ? "Dropping extra digits gives the printed percentage. Check how the authors rounded it." :
      Number(reported) > 100 ? "Check the scale of this percentage." : "");
    return { excerpt, proof, limit, position };
  });
}

function agrees(a: Proof, b: Proof) {
  return a.method === b.method && a.operator === b.operator && samePrinted(a.reported, b.reported) &&
    a.inputs.length === b.inputs.length && a.inputs.every((v, i) => v === b.inputs[i]);
}

export function tableLimit(proof: Proof) {
  const [count, total] = proof.inputs;
  return percentageReadings(`${count} of ${total} (${proof.reported}%)`)[0]?.limit ?? "";
}

let previousNumbers: { source: string; rows: ReturnType<typeof checkNumbers> } | undefined;
export function sourceNumbers(source: string) {
  if (previousNumbers?.source !== source) previousNumbers = { source, rows: checkNumbers(source) };
  return previousNumbers.rows;
}

export function groupEvidence(source: string, excerpt: string, proof: Proof) {
  if (proof.method !== "frequency" || source === excerpt) return "";
  return sourceNumbers(source).find(row =>
    row.groupQuote && row.excerpt === excerpt && agrees(row.proof, proof) && source.includes(row.groupQuote)
  )?.groupQuote ?? "";
}

export function proofProblem(excerpt: string, proof: Proof, source = excerpt, offset = 0) {
  const text = normalized(excerpt);
  if (proof.method === "f1Bound" && (/[\t|;]/.test(excerpt) || (excerpt.includes(",") && !/precision/i.test(excerpt)))) {
    const row = tableF1(source).find(item => item.position === offset && item.excerpt === excerpt && agrees(item.proof, proof));
    return row ? row.limit : "Check the column headings, class and printed precision. Quote the full row with precision, recall and F1.";
  }
  if (proof.method === "percent") {
    if (/[\t|,;]/.test(excerpt)) {
      const row = tablePercentages(source).find(item => item.position >= offset && item.position + item.excerpt.length <= offset + excerpt.length && agrees(item.proof, proof));
      if (row) return row.limit || tableLimit(proof);
    }
    const rows = percentageReadings(text);
    if (rows.length) {
      const row = rows.find(item => agrees(item.proof, proof));
      return row ? row.limit : "The count, total or printed percentage differs from the quoted result.";
    }
    const pairs = [...text.matchAll(/(?<![\d.,/+-])(\d+(?:,\d{3})*)\s*(?:\/|\b(?:out\s+)?of\b)\s*(\d+(?:,\d{3})*)(?!\d|[.,]\d)/gi)];
    const pair = pairs[0];
    const value = text.match(/(\d+(?:\.\d+)?)\s*%/);
    if (!pair || pairs.length > 1 || !value || text.split("%").length !== 2 ||
      proof.operator !== "=" || !samePrinted(value[1] ?? "", proof.reported) ||
      Number(pair[1]?.replaceAll(",", "")) !== proof.inputs[0] || Number(pair[2]?.replaceAll(",", "")) !== proof.inputs[1] ||
      /[.!?;]\s+[A-Za-z]/.test(text.slice(Math.min(pair.index, value.index ?? 0), Math.max(pair.index, value.index ?? 0)))) {
      return "Quote one count, its total and its percentage together, or use a table with explicit column headings.";
    }
    return contextLimit(text, pair.index, pair[0].length, "percent") || tableLimit(proof);
  }
  if (probabilityTests.has(proof.method)) {
    const matches = runStatCheckSummary(text).findings.some(stat => {
      const candidate = statisticProof(stat);
      return candidate && agrees(candidate, proof);
    });
    return matches ? "" : "The quote does not reproduce this test and p-value after allowing for rounding. Include the statistic, degrees of freedom and printed p-value together.";
  }
  if (groupEvidence(source, excerpt, proof)) return "";
  if (proof.method === "frequency" && text.split("%").length > 2) return "Locate the matching group size for this percentage. Multiple groups are present.";
  if (proof.method === "ciBound" || proof.method === "frequency" || proof.method === "product") {
    const rows = checkNumbers(text).filter(row => row.proof.method === proof.method);
    if (rows.length) return rows.some(row => agrees(row.proof, proof)) ? "" : "The reported value and inputs do not belong to the same comparison.";
  }
  if (proof.method === "grim") {
    let found = false;
    runGrimSummary(text, (_quote, mean, n) => {
      if (agrees(proof, { method: "grim", inputs: [n], reported: mean, operator: "=" })) found = true;
    });
    if (found) return "";
  }
  if ((proof.method === "frequency" || proof.method === "grim") && /[.!?;]\s+[A-Z]/.test(text)) return "Quote a single result and the sample size used for it.";
  const numbers = [...text.matchAll(/([<>]=?|=)?\s*([+-]?\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|[+-]?\.\d+)(\s*%)?/g)].flatMap(match => {
    const raw = match[2]?.replace(/[\s,]/g, "");
    if (!raw || /^e[+-]?\d/i.test(text.slice(match.index + match[0].length))) return [];
    if (/\de$/i.test(text.slice(Math.max(0, match.index - 2), match.index))) return [];
    return [{ raw, operator: match[1] ?? "=", percent: Boolean(match[3]) }];
  });
  const printed = numbers.findIndex(n => samePrinted(n.raw, proof.reported) && n.operator === proof.operator &&
    (!(proof.method === "percent" || proof.method === "frequency") || n.percent));
  if (printed < 0) return "The quote needs the reported value, sign and printed decimal places.";
  numbers.splice(printed, 1);
  if (proof.method === "closureFeasibility") {
    const [meanVal, meanDecimals, nVal, minVal, maxVal] = proof.inputs;
    const meanFound = numbers.findIndex(
      (n) =>
        Number(n.raw) === meanVal &&
        n.operator === "=" &&
        (n.raw.split(".")[1]?.length ?? 0) === meanDecimals,
    );
    if (meanFound < 0)
      return "Include the exact reported mean (" + meanVal + ") in the source quote.";
    numbers.splice(meanFound, 1);
    for (const [label, expected] of [
      ["sample size", nVal],
      ["scale minimum", minVal],
      ["scale maximum", maxVal],
    ] as const) {
      const idx = numbers.findIndex(
        (n) => Number(n.raw) === expected && n.operator === "=",
      );
      if (idx < 0)
        return "Include the exact " + label + " (" + expected + ") in the source quote.";
      numbers.splice(idx, 1);
    }
    return "";
  }
  const precision = proof.method === "accuracyRange" || proof.method === "f1Bound" ? proof.inputs[2] : undefined;
  const inputs = precision === undefined ? proof.inputs : proof.inputs.slice(0, 2);
  for (const [index, input] of inputs.entries()) {
    const found = numbers.findIndex(n => Number(n.raw) === input && n.operator === "=" &&
      (precision === undefined || (n.raw.split(".")[1]?.length ?? 0) === precision));
    if (found < 0) return "Include the exact " + (methods[proof.method][1 + index] ?? "input").toLowerCase() + " (" + input + ") in the source quote.";
    numbers.splice(found, 1);
  }
  return "";
}
