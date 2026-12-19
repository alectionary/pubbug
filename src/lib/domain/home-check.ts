import { calculate } from "../proof";
import { pFromChi2, pFromF, pFromR, pFromT, pFromZ, runStatCheckSummary } from "../forensics/statcheck";
import { checkPercentage, sampleResult } from "./home-percentage";

export const examples = [
  ["Percentage", sampleResult],
  ["Arithmetic", "24 + 18 = 40"],
  ["Ratio", "45 / 12 = 3.25"],
  ["Confidence interval", "OR = 1.8 (95% CI 1.1–1.5)"],
  ["p-value", "t(28) = 1.20, p = .004"],
] as const;

type Check = {
  state: "empty" | "flag" | "match";
  message: string;
  detail?: string;
  edit?: { suggestion: string; corrected: string } | undefined;
};

const unknown = (message: string): Check => ({state:"empty", message});
const operators = { "+":"sum", "-":"difference", "−":"difference", "×":"product", "*":"product", "x":"product", "/":"ratio", "÷":"ratio" } as const;

function arithmetic(line: string): Check | undefined {
  const match = /^\s*(-?\d{1,9}(?:\.\d{1,6})?)\s*([+−×*x÷/-])\s*(-?\d{1,9}(?:\.\d{1,6})?)\s*=\s*(-?\d{1,13}(?:\.\d{1,9})?)\s*\.?\s*$/i.exec(line);
  if (!match) return;
  const [, left, sign, right, reported] = match;
  if (!sign || !reported) return;
  const method = operators[sign.toLowerCase() as keyof typeof operators];
  if (method === "ratio" && Number(right) === 0) return unknown("You can’t divide by zero.");
  try {
    const proof = {method, inputs:[Number(left), Number(right)], operator:"=" as const, reported};
    const result = calculate(proof);
    const suggestion = result.result;
    const start = line.lastIndexOf(reported);
    const edit = result.mismatch && /^-?\d{1,13}(?:\.\d{1,9})?$/.test(suggestion) && !calculate({...proof, reported:suggestion}).mismatch
      ? {suggestion, corrected:line.slice(0,start) + suggestion + line.slice(start + reported.length)}
      : undefined;
    return {
      state:result.mismatch ? "flag" : "match",
      message:result.mismatch ? "Check the arithmetic" : "The arithmetic matches",
      detail:result.formula + " gives " + result.result + " · Reported " + reported,
      edit,
    };
  } catch {
    return unknown("These numbers are outside the calculator’s range.");
  }
}

function confidenceInterval(line: string): Check | undefined {
  const match = /^(?:a?OR|a?HR|a?RR|IRR|PR)\s*[:=]?\s*(\d{1,9}(?:\.\d{1,9})?)\s*([,([])\s*(95\s*%\s*CI\s*[:=]?\s*)?(\d+(?:\.\d+)?)\s*(?:to|–|—|-|,)\s*(\d+(?:\.\d+)?)\s*([)\]])?\.?$/i.exec(line.trim());
  if (!match?.[1]) return;
  const closing = match[2] === "(" ? ")" : match[2] === "[" ? "]" : undefined;
  if (closing !== match[6] || (match[2] === "," && !match[3])) return unknown("Try OR = 1.8 (95% CI 1.1–1.5).");
  const low = Number(match[4]);
  const high = Number(match[5]);
  if (low > high || high > 1e12 || low <= 0 || !Number(match[1])) return unknown("Use a positive ratio and positive interval limits in ascending order.");
  const { mismatch } = calculate({method:"ciBound", inputs:[low,high], operator:"=", reported:match[1]});
  return {
    state:mismatch ? "flag" : "match",
    message:mismatch ? "The estimate falls outside the interval" : "The estimate fits the interval",
    detail:match[1] + " compared with " + low + " to " + high + ", allowing for rounding. Check that both refer to the same analysis.",
  };
}

function probability(line: string): Check | undefined {
  const text = line.trim().replace(/−/g,"-");
  const match = /^(t|F|r|z|χ²|χ2|chi2|chi-square)\s*(?:\(\s*(\d{1,6}(?:\.\d{1,6})?)\s*(?:,\s*(\d{1,6}(?:\.\d{1,6})?)\s*)?\))?\s*=\s*(-?\d{0,6}\.?\d{1,8})\s*[,;]\s*p\s*(<=|>=|[=<>≤≥])\s*(\d*\.?\d+)\.?$/i.exec(text);
  if (!match?.[1]) return;
  const test = match[1].toLowerCase();
  const df = Number(match[2]);
  const second = Number(match[3]);
  const stat = Number(match[4]);
  const reported = Number(match[6]);
  if (reported > 1 || reported < 0) return unknown("A p-value must be between 0 and 1.");
  if ((test === "z") !== !match[2] || (test === "f") !== Boolean(match[3])) return unknown("Check the degrees of freedom for this test.");
  const computed = test === "t" ? pFromT(stat,df) : test === "f" ? pFromF(stat,df,second) :
    test === "r" ? pFromR(stat,df) : test === "z" ? pFromZ(stat) : pFromChi2(stat,df);
  if (!Number.isFinite(computed) || computed <= 0 || computed > 1.000001) return unknown("Check the statistic and degrees of freedom. This value may be outside the supported range.");
  if ((test === "r" && Math.abs(stat) >= 1) || (test !== "z" && df <= 0)) return unknown("Check the statistic and degrees of freedom.");
  const summary = runStatCheckSummary(text);
  if (summary.checked !== 1) return unknown("Check the test format and decimal places.");
  const flagged = Boolean(summary.findings.length);
  const tails = ["t","r","z"].includes(test) ? "Two-sided" : "Upper-tail";
  return {
    state:flagged ? "flag" : "match",
    message:flagged ? "Review the reported p-value" : "The p-value is compatible with rounding",
    detail:tails + " p ≈ " + Number(Math.min(1,computed).toPrecision(5)) + " · Reported p " + match[5] + " " + match[6] + ". Check for adjustments or a different test.",
  };
}

function checkLine(line: string): Check {
  const parsed = arithmetic(line) ?? confidenceInterval(line) ?? probability(line);
  if (parsed) return parsed;
  const {calculation, message} = checkPercentage(line);
  if (!calculation) return unknown(line.includes("%") ? message : "No check recognized. Try an example or use whole counts like 3 of 8 (75%).");
  return {
    state:calculation.mismatch ? "flag" : "match",
    message,
    detail:calculation.formula + " " + calculation.display + "% · Reported " + calculation.reported + "%. Assumes an unweighted count.",
    edit:calculation.mismatch ? {suggestion:calculation.suggestion + "%", corrected:calculation.corrected} : undefined,
  };
}

export function checkResults(text: string) {
  const lines = text.length > 2000 ? [] : text.split("\n");
  const indexes = lines.flatMap((line,index) => line.trim() ? [index] : []);
  if (text.length > 2000 || indexes.length > 12 || !indexes.length) {
    return [{...unknown(!text.trim() ? "Paste a result or choose an example." : "Use up to 12 results and 2,000 characters, or open the private draft checker."), line:1}];
  }
  return indexes.map(index => {
    const result = checkLine(lines[index] ?? "");
    const edit = result.edit;
    if (edit) edit.corrected = lines.map((value,i) => i === index ? edit.corrected : value).join("\n");
    return Object.assign(result, {line:index+1});
  });
}
