import { counts } from "../../public/standard/0.2/counts.mjs";
import { calculate, methods, type Proof, type ProofResult } from "./proof";
import { runStatCheckSummary, type StatisticReading } from "./forensics/statcheck";
import { checkNumbers } from "./forensics/numbers";
import { runGrimSummary } from "./forensics/grim";
import {
  scanAnovaEta,
  scanAnovaOmega,
  scanRegressionCi,
  type AdvancedFinding,
} from "./forensics/advanced";
import { scanClosureFeasibility } from "./forensics/closure";
import { scanInlineStats } from "./forensics/inline-stats";
import { scanPsychometrics } from "./forensics/psychometrics";
import { scanSemFitIndices } from "./forensics/sem-fit";
import { scanRegressionTables } from "./forensics/stat-table";
import { tableF1, tablePercentages, type SourceTable } from "./studio-tables";
import type { ForensicHit, Paper } from "./studio";

const probabilityTests = new Set(["t", "F", "chi2", "r", "z"]);
const samePrinted = (a: string, b: string) => a.replace(/^(-?)0\./,"$1.") === b.replace(/^(-?)0\./,"$1.");
const normalized = (value: string) => value.replace(/[−‐‑‒–﹣－]/g, "-").replace(/≤/g, "<=").replace(/≥/g, ">=");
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
    const sentence = text.slice(Math.max(0,start-140),start).split(/[.!?]\s+|\n/).at(-1) ?? "";
    if (hasAdjustment.test(context) || /\b(?:continuous|multi[- ]item|(?:mean|average)\s+of\s+(?:\d+|several|multiple)\s+items?|BMI|body mass index|weight|height|temperature|blood pressure|reaction time|kilograms?|kg|cm|mmHg|seconds?|minutes?)\b/i.test(sentence + context.slice(before.length))) {
      return "This measurement may include fractions or weighting. The whole-number mean check cannot establish a discrepancy here.";
    }
  }
  if (probabilityTests.has(method) && hasDifferentTest.test(context)) {
    return "The paper mentions a different test or adjustment. Check the method before comparing p-values.";
  }
  return "";
}

export function statisticProof(s: StatisticReading): Proof | undefined {
  const decimal = s.rawMatch.match(/\bp\s*(?:[<>]=?|=|≤|≥)\s*(0?\.\d+)$/i)?.[1];
  if (s.reportedPlaces < 0 || s.reportedPlaces > 9) return;
  const reported = decimal ?? s.reportedP.toFixed(s.reportedPlaces);
  const inputs = [s.statistic];
  if (s.testType !== "z") inputs.push(s.df1);
  if (s.testType === "F" && s.df2 !== undefined) inputs.push(s.df2);
  return {method:s.testType,inputs,operator:s.reportedOperator,reported};
}

export function calculationLabels(proof: Proof, result: ProofResult = calculate(proof)) {
  const {method, operator, reported} = proof;
  const percent = method === "percent" || method === "frequency" ||
    (["accuracyRange","ppv","npv"].includes(method) && Math.max(...proof.inputs.slice(0, method === "accuracyRange" ? 2 : 3),Number(reported)) > 1);
  const p = probabilityTests.has(method) || method === "fisher2x2";
  const printed = (p ? "p " : "") + (operator !== "=" || p ? operator + " " : "") + reported + (percent ? "%" : "");
  const places = reported.split(".")[1]?.length ?? 0;
  const exact = Number(result.result) === Number(reported);
  const computed = method === "f1Bound" && result.result.startsWith("≤ ")
    ? "≤ " + roundBoundUp(result.result.slice(2), Math.max(4, places + 2))
    : method === "percent" && exact ? Number(result.result).toFixed(places) + "%" :
    p ? "p ≈ " + result.result : percent && !result.result.includes("%")
    ? result.result.replace(/\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi, "$&%") : result.result;
  return {reported:printed, computed, formula:result.formula};
}

function roundBoundUp(value: string, places: number) {
  const [whole,fraction = ""] = value.split(".");
  if (fraction.length <= places) return value;
  const last = Number(whole + fraction.slice(0,places)) + Number(/[1-9]/.test(fraction.slice(places)));
  return String(last / 10 ** places);
}

export function percentageReadings(text: string) {
  return counts(text).filter(row => !/[−+–]/.test(text[row.position-1] ?? "")).map(row => {
    const {position, count, total, reported} = row;
    const excerpt = row.status === "context" ? text.slice(position).match(/^[^)]*\)/)?.[0] ?? row.excerpt : row.excerpt;
    const proof: Proof = {method:"percent", operator:"=",inputs:[count,total],reported};
    const limit = contextLimit(text,position,excerpt.length,"percent") ||
      (row.status === "context" ? "The count is qualified. Check it in context." :
      row.truncated ? "Dropping extra digits gives the printed percentage. Check how the authors rounded it." :
      Number(reported) > 100 ? "Check the scale of this percentage." : "");
    return {excerpt, proof, limit, position};
  });
}

function agrees(a: Proof, b: Proof) {
  return a.method === b.method && a.operator === b.operator && samePrinted(a.reported,b.reported) &&
    a.inputs.length === b.inputs.length && a.inputs.every((v,i)=>v === b.inputs[i]);
}

function tableLimit(proof: Proof) {
  const [count,total] = proof.inputs;
  return percentageReadings(`${count} of ${total} (${proof.reported}%)`)[0]?.limit ?? "";
}

let previousNumbers: {source:string; rows: ReturnType<typeof checkNumbers>} | undefined;
function sourceNumbers(source:string) {
  if (previousNumbers?.source !== source) previousNumbers = {source,rows:checkNumbers(source)};
  return previousNumbers.rows;
}

export function groupEvidence(source:string, excerpt:string, proof:Proof) {
  if (proof.method !== "frequency" || source === excerpt) return "";
  return sourceNumbers(source).find(row =>
    row.groupQuote && row.excerpt === excerpt && agrees(row.proof,proof) && source.includes(row.groupQuote)
  )?.groupQuote ?? "";
}

export function proofProblem(excerpt: string, proof: Proof, source = excerpt, offset = 0) {
  const text = normalized(excerpt);
  if (proof.method === "f1Bound" && (/[\t|;]/.test(excerpt) || (excerpt.includes(",") && !/precision/i.test(excerpt)))) {
    const row = tableF1(source).find(item => item.position === offset && item.excerpt === excerpt && agrees(item.proof,proof));
    return row ? row.limit : "Check the column headings, class and printed precision. Quote the full row with precision, recall and F1.";
  }
  if (proof.method === "percent") {
    if (/[\t|,;]/.test(excerpt)) {
      const row = tablePercentages(source).find(item => item.position >= offset && item.position + item.excerpt.length <= offset + excerpt.length && agrees(item.proof,proof));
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
      Number(pair[1]?.replaceAll(",","")) !== proof.inputs[0] || Number(pair[2]?.replaceAll(",","")) !== proof.inputs[1] ||
      /[.!?;]\s+[A-Za-z]/.test(text.slice(Math.min(pair.index,value.index ?? 0),Math.max(pair.index,value.index ?? 0)))) {
      return "Quote one count, its total and its percentage together, or use a table with explicit column headings.";
    }
    return contextLimit(text,pair.index,pair[0].length,"percent") || tableLimit(proof);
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
      if (agrees(proof, {method: "grim", inputs: [n], reported: mean, operator: "="})) found = true;
    });
    if (found) return "";
  }
  if ((proof.method === "frequency" || proof.method === "grim") && /[.!?;]\s+[A-Z]/.test(text)) return "Quote a single result and the sample size used for it.";
  const numbers = [...text.matchAll(/([<>]=?|=)?\s*([+-]?\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|[+-]?\.\d+)(\s*%)?/g)].flatMap(match => {
    const raw = match[2]?.replace(/[\s,]/g, "");
    if (!raw || /^e[+-]?\d/i.test(text.slice(match.index + match[0].length))) return [];
    if (/\de$/i.test(text.slice(Math.max(0, match.index - 2), match.index))) return [];
    return [{raw,operator:match[1] ?? "=",percent:Boolean(match[3])}];
  });
  const printed = numbers.findIndex(n => samePrinted(n.raw,proof.reported) && n.operator === proof.operator &&
    (!(proof.method === "percent" || proof.method === "frequency") || n.percent));
  if (printed < 0) return "The quote needs the reported value, sign and printed decimal places.";
  numbers.splice(printed,1);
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
  const inputs = precision === undefined ? proof.inputs : proof.inputs.slice(0,2);
  for (const [index,input] of inputs.entries()) {
    const found = numbers.findIndex(n => Number(n.raw) === input && n.operator === "=" &&
      (precision === undefined || (n.raw.split(".")[1]?.length ?? 0) === precision));
    if (found < 0) return "Include the exact " + (methods[proof.method][1+index] ?? "input").toLowerCase() + " (" + input + ") in the source quote.";
    numbers.splice(found,1);
  }
  return "";
}

export type CalculationReading = ForensicHit & {
  kind: "arithmetic" | "statcheck" | "grim";
  outcome: "flagged" | "consistent" | "inconclusive";
  position: number;
  table?: SourceTable | undefined;
};

function locateAdvancedExcerpt(
  text: string,
  excerpt: string,
): { position: number; matched: string } {
  const exact = text.indexOf(excerpt);
  if (exact >= 0) return { position: exact, matched: excerpt };
  const tokens = excerpt.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return { position: -1, matched: excerpt };
  try {
    const pattern = new RegExp(
      tokens
        .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("\\s+"),
    );
    const hit = pattern.exec(text);
    if (hit && hit.index !== undefined) {
      return { position: hit.index, matched: hit[0] };
    }
  } catch {}
  return { position: -1, matched: excerpt };
}

function runDetector(scan: () => AdvancedFinding[]): AdvancedFinding[] {
  try {
    return scan();
  } catch {
    return [];
  }
}

export function readCalculations(paper: Pick<Paper, "text" | "doi">) {
  const { text, doi } = paper;
  const readings: CalculationReading[] = [];
  const seen = new Set<string>();
  function record(
    kind: CalculationReading["kind"],
    position: number,
    excerpt: string,
    proof: Proof,
    assumption: string,
    limit = "",
    stat?: StatisticReading,
    table?: SourceTable,
  ) {
    const key = JSON.stringify([kind, position, excerpt, proof]);
    if (seen.has(key)) return;
    seen.add(key);
    const id = `${kind}-${readings.length}`;
    const label = kind === "statcheck" ? methods[proof.method][0] + " · p-value" :
      kind === "grim" ? "Mean on an integer scale" : methods[proof.method][0];
    const tableLine = table?.rows[table.active]?.line;
    const location = tableLine ? `Table row · line ${tableLine}` : kind === "statcheck" ? "In-text test statistic" :
      kind === "grim" ? "In-text mean (GRIM)" : "In-text calculation";
    const agent = kind === "arithmetic" ? "pubbug-deterministic" : "pubbug-" + kind;
    limit ||= position < 0 ? "Read the source to confirm which numbers belong together." :
      contextLimit(text, position, excerpt.length, proof.method);
    let result: ProofResult;
    try {
      result = calculate(proof);
    } catch {
      readings.push({
        id, kind, position, table, label, excerpt, outcome:"inconclusive", severity:"medium",
        detail:limit || "This format or precision is outside the calculator’s range.",
      });
      return;
    }
    const mismatch = stat ? stat.isError : result.mismatch;
    if (result.inconclusive) limit ||= result.formula;
    if (stat && stat.reportedOperator === "=" && !stat.isError && Math.abs(stat.computedP-stat.reportedP) > 0.5 * 10 ** -stat.reportedPlaces && stat.reportedPlaces >= 7) {
      limit ||= "Rounding or numerical tolerance could change this comparison. Check the unrounded statistic.";
    }
    if (mismatch && !result.mismatch) limit ||= "The independent calculation does not confirm the difference.";
    if (mismatch && !limit && !tableLine) limit = proofProblem(excerpt,proof,text,position);
    const outcome = limit ? "inconclusive" : mismatch ? "flagged" : "consistent";
    const draft = outcome === "flagged" ? {doi, location, excerpt, assumption, agent, proof} : undefined;
    readings.push({
      id, kind, position, table, label, excerpt, outcome, draft, ...calculationLabels(proof,result),
      severity:outcome === "flagged" ? "high" : "medium",
      detail:limit || (stat && !stat.isError && result.mismatch
        ? "The printed statistic could have been rounded. Its rounding interval includes a value compatible with this p-value."
        : assumption),
    });
  }
  for (const {position,excerpt,proof,limit} of percentageReadings(text)) {
    record("arithmetic", position, excerpt, proof, "Check that the count and total refer to the same group, with no weighting or exclusions.", limit);
  }
  for (const row of tablePercentages(text)) {
    const [count,total] = row.proof.inputs;
    record("arithmetic",row.position,row.excerpt,row.proof,
      `The table gives ${count} events out of ${total}. Confirm the column definitions and any exclusions in the footnotes.`,
      row.limit || tableLimit(row.proof),undefined,row.table);
  }
  for (const row of tableF1(text)) {
    const [precision, recall] = row.proof.inputs;
    const above = row.table.rows[row.table.active]?.above;
    record("arithmetic",row.position,row.excerpt,row.proof,
      (above ? `The row above says “${above}”. Confirm that the label carries over. ` : "") +
      `Precision ${precision} and recall ${recall} bound mean F1 only for the same class, runs and weights. Check how the scores were averaged.`,
      row.limit,undefined,row.table);
  }
  for (const {excerpt,proof,assumption} of sourceNumbers(text)) {
    if (proof.method === "percent") continue;
    const position = text.indexOf(excerpt);
    if (position >= 0 && /[−–-]\s*$/.test(text.slice(Math.max(0,position-4),position))) continue;
    record("arithmetic", position, excerpt, proof, assumption);
  }
  runStatCheckSummary(text, (s, position) => {
    const proof = statisticProof(s);
    if (!proof) {
      readings.push({
        id: "p-" + position, kind:"statcheck", position, label:"Reported p-value", excerpt:s.rawMatch,
        severity:"medium", outcome:"inconclusive",
        detail:"This p-value exceeds the calculator’s decimal precision. Check the exponent and printed precision against the original.",
      });
      return;
    }
    const assumption = s.testType === "F" || s.testType === "chi2"
      ? "Assumes an upper-tail test with the printed degrees of freedom and no adjustment."
      : "Assumes a two-sided test with no adjustment. Confirm the test and any correction in the methods.";
    record("statcheck", position, s.rawMatch, proof, assumption, "", s);
  });
  runGrimSummary(text, (excerpt, reported, n, position) => {
    const proof: Proof = {method:"grim",inputs:[n],reported,operator:"="};
    record("grim",position,excerpt,proof,"This check only applies if each participant contributed one whole-number score and nobody was excluded.");
  });
  const advanced = [
    ...runDetector(() => scanSemFitIndices(text)),
    ...runDetector(() => scanClosureFeasibility(text)),
    ...runDetector(() => scanRegressionTables(text).findings),
    ...runDetector(() => scanPsychometrics(text)),
    ...runDetector(() => scanAnovaEta(text)),
    ...runDetector(() => scanAnovaOmega(text)),
    ...runDetector(() => scanRegressionCi(text)),
    ...runDetector(() => scanInlineStats(text)),
  ];
  const coveredExcerpts = new Set(readings.map((row) => row.excerpt.trim()));
  for (const finding of advanced) {
    const rawExcerpt = finding.excerpt.trim();
    if (!rawExcerpt) continue;
    const { position, matched } = locateAdvancedExcerpt(text, rawExcerpt);
    const excerpt = matched.trim();
    if (!excerpt || coveredExcerpts.has(excerpt)) continue;
    if (
      finding.detector !== "closure_feasibility" &&
      position >= 0 &&
      readings.some(
        (row) =>
          row.position >= 0 &&
          Math.abs(row.position - position) <= 4 &&
          (row.excerpt.includes(excerpt) || excerpt.includes(row.excerpt)),
      )
    ) {
      continue;
    }
    coveredExcerpts.add(excerpt);
    if (finding.proof) {
      record(
        "arithmetic",
        position,
        excerpt,
        finding.proof,
        finding.assumption,
      );
      continue;
    }
    readings.push({
      id: "adv-" + readings.length,
      kind: "arithmetic",
      position: position >= 0 ? position : 0,
      label: finding.label,
      excerpt,
      outcome: position >= 0 ? "flagged" : "inconclusive",
      severity:
        finding.severity === "CRITICAL"
          ? "critical"
          : finding.severity === "HIGH"
            ? "high"
            : "medium",
      reported: finding.reported,
      computed: finding.computed,
      formula: finding.detector,
      detail: [finding.explanation, finding.assumption]
        .filter(Boolean)
        .join(" "),
    });
  }
  return readings.toSorted((a,b) => a.position - b.position);
}
