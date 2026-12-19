import { calculate } from "../proof";
import { pFromChi2, pFromF, pFromR, pFromT, pFromZ, runStatCheckSummary } from "../forensics/statcheck";
import { checkPercentage, percentagePattern, sampleResult } from "./home-percentage";

export const sampleParagraph = "At follow-up, 3 of 8 (75.0%) participants in the first group responded, compared with 6 of 10 (60%) in the second.";

export const examples = [
  ["Paragraph", sampleParagraph],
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

const arithmeticPattern = /(?<![\w.,+−×*/÷=-])(-?\d{1,9}(?:\.\d{1,6})?)\s*([+−×*x÷/-])\s*(-?\d{1,9}(?:\.\d{1,6})?)\s*=\s*(-?\d{1,13}(?:\.\d{1,9})?)(?![\w%]|[.,]\d|[ \t]*[+−×*/÷=%-])/gi;

function arithmetic(match: RegExpExecArray): Check {
  const line = match[0];
  const [, left, sign, right, reported] = match;
  if (!sign || !reported) return unknown("Check the format of this result.");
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

const confidenceIntervalPattern = /\b(?:a?OR|a?HR|a?RR|IRR|PR)\s*[:=]?\s*(\d{1,9}(?:\.\d{1,9})?)\s*([,([])\s*(95\s*%\s*CI\s*[:=]?\s*)?(\d+(?:\.\d+)?)\s*(?:to|–|—|-|,)\s*(\d+(?:\.\d+)?)(?:\s*([)\]]))?(?![\w%]|[.,]\d)/gi;

function confidenceInterval(match: RegExpExecArray): Check {
  if (!match[1]) return unknown("Check the format of this result.");
  const closing = match[2] === "(" ? ")" : match[2] === "[" ? "]" : undefined;
  if ((closing && closing !== match[6]) || (match[2] === "," && !match[3])) return unknown("Try OR = 1.8 (95% CI 1.1–1.5).");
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

const probabilityPattern = /(?<!\w)(t|F|r|z|χ²|χ2|chi2|chi-square)\s*(?:\(\s*(\d{1,6}(?:\.\d{1,6})?)\s*(?:,\s*(\d{1,6}(?:\.\d{1,6})?)\s*)?\))?\s*=\s*([-−]?\d{0,6}\.?\d{1,8})\s*[,;]\s*p\s*(<=|>=|[=<>≤≥])\s*(\d*\.?\d+)(?![\w%]|[.,]\d)/gi;

function probability(match: RegExpExecArray): Check {
  const text = match[0].replace(/−/g,"-");
  if (!match[1]) return unknown("Check the format of this result.");
  const test = match[1].toLowerCase();
  const df = Number(match[2]);
  const second = Number(match[3]);
  const stat = Number(match[4]?.replace("−","-"));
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

const cohortPattern = /\b(?:of|among)\s+(?:the\s+)?(\d{1,7})\s+(?:participants|patients|respondents|subjects|cases|children|adults|people|studies|samples|trials)\s*,\s*(\d{1,7})\s*\(\s*(\d{1,3}(?:\.\d{1,6})?)\s*%\s*\)/gi;

function percentage(match: RegExpExecArray): Check {
  const countText = /^(?:of|among)/i.test(match[0]) ? match[2] + " of " + match[1] + " (" + match[3] + "%)" : match[0];
  const {calculation, message} = checkPercentage(countText, match.input.slice(Math.max(0,match.index-80),match.index));
  if (!calculation) return unknown(message);
  return {
    state:calculation.mismatch ? "flag" : "match",
    message,
    detail:calculation.formula + " " + calculation.display + "% · Reported " + calculation.reported + "%. Assumes an unweighted count.",
    edit:calculation.mismatch ? {suggestion:calculation.suggestion + "%", corrected:match[0].replace(/\d+(?:\.\d+)?(?=\s*%)/,calculation.suggestion)} : undefined,
  };
}

const detectors = [
  [percentagePattern, percentage],
  [cohortPattern, percentage],
  [arithmeticPattern, arithmetic],
  [confidenceIntervalPattern, confidenceInterval],
  [probabilityPattern, probability],
] as const;

type Finding = Check & {start:number; excerpt:string; line:number};

const notice = (message:string) => [{...unknown(message), start:0, excerpt:"", line:1}];

export function checkResults(text: string): Finding[] {
  if (text.length > 2000) return notice("Use up to 2,000 characters, or open the private draft checker.");
  if (!text.trim()) return notice("Paste a paragraph or choose an example.");
  const found: Finding[] = [];
  for (const [pattern, check] of detectors) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index;
      const excerpt = match[0];
      const before = text.slice(0,start);
      if (pattern === cohortPattern && /\b(?:out|more than|less than|at least|at most)\s*$/i.test(before)) continue;
      if (pattern === arithmeticPattern && /[+−×*/÷=-][ \t]*$/.test(before)) continue;
      if (found.length === 12) return notice("Found more than 12 results. Try a shorter passage or open the private draft checker.");
      const result = check(match);
      if (result.edit) result.edit.corrected = before + result.edit.corrected + text.slice(start + excerpt.length);
      found.push({...result, start, excerpt, line:before.split("\n").length});
    }
  }
  if (!found.length) return notice("No check recognized. Try an example or use whole counts like 3 of 8 (75%).");
  return found.toSorted((a,b) => a.start-b.start);
}
