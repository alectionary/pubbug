import { calculate, type Proof } from "../proof";
export function scanNumbers(text: string) {
  const leads: {
    excerpt: string;
    proof: Proof;
    assumption: string;
    result: string;
  }[] = [];
  const seen = new Set<string>();
  function add(excerpt: string, proof: Proof, assumption: string) {
    const key = JSON.stringify(proof);
    if (seen.has(key)) return;
    seen.add(key);
    try {
      const { mismatch, result } = calculate(proof);
      if (mismatch) leads.push({ excerpt, proof, assumption, result });
    } catch {}
  }
  for (const m of text.matchAll(
    /\b(\d{1,7})\s*(?:\/|out of|of)\s*(\d{1,7})\s*\(\s*(\d{1,3}(?:\.\d+)?)\s*%\s*\)/gi,
  )) {
    add(
      m[0],
      {
        method: "percent",
        inputs: [Number(m[1]), Number(m[2])],
        operator: "=",
        reported: m[3],
      },
      "Assumes the printed count and denominator describe the same unweighted percentage.",
    );
  }
  for (const m of text.matchAll(
    /\b(\d{1,3}(?:\.\d+)?)\s*%\s+of\s+(?:the\s+)?(\d{1,7})\s+(?:patients|participants|people|subjects|respondents|students|cases)\b/gi,
  )) {
    add(
      m[0],
      {
        method: "frequency",
        inputs: [Number(m[2])],
        operator: "=",
        reported: m[1],
      },
      "Assumes a whole count with one unweighted response per person and the stated denominator.",
    );
  }
  for (const m of text.matchAll(
    /(?<![\d.,-])(\d{1,12}(?:\.\d+)?)\s*[×*]\s*(\d{1,12}(?:\.\d+)?)\s*=\s*(\d{1,12}(?:\.\d+)?)(?![\d,eE])/g,
  )) {
    add(
      m[0],
      {
        method: "product",
        inputs: [Number(m[1]), Number(m[2])],
        operator: "=",
        reported: m[3],
      },
      "Assumes exact input factors, matching units and no omitted power of ten.",
    );
  }
  for (const m of text.matchAll(
    /\b(?:OR|aOR|HR|aHR|RR|aRR|IRR|PR)\s*(?:=|:)?\s*(-?\d+(?:\.\d+)?)\s*\(\s*(?:95%\s*CI\s*[:=]?\s*)?(-?\d+(?:\.\d+)?)\s*(?:to|–|—|-|,)\s*(-?\d+(?:\.\d+)?)\s*\)/gi,
  )) {
    const lo = Number(m[2]);
    const hi = Number(m[3]);
    if (lo <= hi) {
      add(
        m[0],
        {
          method: "ciBound",
          inputs: [lo, hi],
          operator: "=",
          reported: m[1],
        },
        "A point estimate must lie inside its own confidence interval.",
      );
    }
  }
  scanPercentOfN(text, add);
  return leads;
}

/* ---------- Whole-person percentage (frequency) extractor ---------- */

const PERSON_NOUN =
  "(?:patients?|participants?|subjects?|respondents?|individuals?|people|persons?|adults?|children|women|men|students?|volunteers?|cases|controls|enrollees|survey\\s+responders?)";
const UNWEIGHTED_BLOCK =
  /\bpower(?:ed)?\b|sample[- ]size|significance level|dropout|attrition|weighted|adjusted|standardi[sz]ed|extrapolat|projected|imputed|bootstrap|kaplan|cumulative incidence|meta-?analy|pooled|per\s+100|empirical rule|standard deviations?|three[- ]sigma|68\W{1,6}95/i;
const LOCAL_BLOCK =
  /(?:increase|decrease|rose|rise|fell|dropp?|grew|jump\w*|surge\w*|reduc\w*|improv\w*|declin\w*|chang\w*|growth|gain|loss|relative|absolute|difference|risk|odds|sensitivity|specificity|accuracy|precision|recall|agreement|kappa|power|confidence|CI|variance|probability|survival|error|top|≥|≤|>|<|~|≈|up to|at least|over|under|approximately|about|nearly|almost|around|and|of)\W*$/i;
const COHORT_CUE =
  /\b(?:vs\.?|versus|compared (?:with|to)|between|whereas|while|we|our|this study|cohort|groups?|arms?|respondents?|participants?)\b/i;
const LITERATURE_BLOCK =
  /\b(?:published|previous\w*|prior|literature|reviews?|series|reported (?:in|by)|other studies|studies|incidence|prevalence|complications?|occurs?|occurred|mortality|known|typically|usually|generally)\b/i;
const PAPER_BLOCK =
  /meta-?analys|systematic review|pooled analysis|registry|database|claims data|population-based|national survey|simulat/i;

/** Smallest denominator N for which some k/N rounds (or truncates) to the reported percent. */
export function minDenominatorFor(reported: string, cap = 5000): number {
  const p = Number(reported);
  const d = reported.split(".")[1]?.length ?? 0;
  const half = 0.5 * 10 ** -d;
  const lo = p - half - 1e-9; // rounding lower bound
  const hi = p + 2 * half - 1e-9; // truncation upper bound (union of both conventions)
  for (let n = 1; n <= cap; n++) {
    const k = Math.ceil((n * lo) / 100 - 1e-12);
    if (k >= 0 && k <= n && (k / n) * 100 < hi) return n;
  }
  return Infinity;
}

/** True if some whole count k out of n prints as the reported percentage under rounding OR truncation. */
export function fitsWholeCount(reported: string, n: number): boolean {
  const p = Number(reported);
  const d = reported.split(".")[1]?.length ?? 0;
  const f = 10 ** d;
  const k0 = Math.round((p * n) / 100);
  for (let k = Math.max(0, k0 - 1); k <= Math.min(n, k0 + 1); k++) {
    const v = (100 * k) / n;
    if (Math.round(v * f + 1e-9) / f === p || Math.floor(v * f + 1e-9) / f === p) return true;
  }
  return false;
}

/** Largest explicit sample size stated anywhere in the text (n = X, "X patients", "total of X"). */
export function largestStatedSample(text: string): number {
  let max = 0;
  const num = (s: string) => Number(s.replace(/,/g, ""));
  const pats = [
    /\b[nN]\s*=\s*(\d[\d,]*)/g,
    new RegExp("\\b(\\d[\\d,]{1,8})\\s+(?:\\w+\\s+){0,2}?" + PERSON_NOUN + "\\b", "gi"),
  ];
  for (const re of pats)
    for (const m of text.matchAll(re)) {
      const v = num(m[1]);
      if (v >= 10 && v <= 1e7 && !(v >= 1900 && v <= 2100 && !m[1].includes(","))) max = Math.max(max, v);
    }
  return max;
}

function scanPercentOfN(
  text: string,
  add: (excerpt: string, proof: Proof, assumption: string) => void,
) {
  // Design words only count near the top (title/abstract/methods); a discussion may cite a meta-analysis.
  const paperBlocked = PAPER_BLOCK.test(text.slice(0, 4000));
  const maxN = paperBlocked ? 0 : largestStatedSample(text);
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z(])|\n+/);
  const pctRe = /(?<![\d.])(\d{1,3}(?:\.\d+)?)\s*%/g;
  for (const s of sentences) {
    if (s.length > 600 || UNWEIGHTED_BLOCK.test(s)) continue;
    // (a) explicit denominator linked to the percentage: "X% of the N patients" / "Of the N patients, X%"
    const linked: { pct: string; n: number; excerpt: string }[] = [];
    for (const m of s.matchAll(
      new RegExp("(\\d{1,3}(?:\\.\\d+)?)\\s*%\\s+(?:of|among)\\s+(?:the\\s+|all\\s+)?(\\d[\\d,]*)\\s+(?:\\w+\\s+){0,2}?" + PERSON_NOUN + "\\b", "gi"),
    ))
      linked.push({ pct: m[1], n: Number(m[2].replace(/,/g, "")), excerpt: m[0] });
    for (const m of s.matchAll(
      new RegExp("\\b(?:of|among)\\s+(?:the\\s+|all\\s+)?(\\d[\\d,]*)\\s+(?:\\w+\\s+){0,2}?" + PERSON_NOUN + "\\b([^.;]{0,80}?)(?<![\\d.])(\\d{1,3}(?:\\.\\d+)?)\\s*%", "gi"),
    )) {
      // another "<number> <person noun>" between them means the denominator is ambiguous
      if (new RegExp("\\d[\\d,]*\\s+(?:\\w+\\s+){0,2}?" + PERSON_NOUN, "i").test(m[2])) continue;
      // "10 participants (9.1%)": the number is a count, not a denominator (the percent checker handles these)
      if (/^\s*[([]\s*$/.test(m[2])) continue;
      // "Of the 52 patients, 98.0% of the 50 respondents": the percentage has its own denominator
      if (/^\s*(?:of|among)\s+(?:the\s+|all\s+)?\d/i.test(s.slice(m.index! + m[0].length))) continue;
      linked.push({ pct: m[3], n: Number(m[1].replace(/,/g, "")), excerpt: m[0] });
    }
    for (const l of linked) {
      const p = Number(l.pct);
      if (!(p > 0 && p < 100) || l.n < 2) continue;
      const robust = minDenominatorFor(l.pct) > l.n;
      if (!robust && fitsWholeCount(l.pct, l.n)) continue; // fits under rounding or truncation
      add(
        l.excerpt,
        { method: "frequency", inputs: [l.n], operator: "=", reported: l.pct },
        robust
          ? "No whole-number count can give " + l.pct + "% for ANY denominator up to " + l.n + ", so missing data does not rescue it. Assumes an unweighted percentage of people."
          : "Impossible only if the denominator is exactly " + l.n + "; if some responses are missing the percentage may be fine. Confirm the denominator in the paper.",
      );
    }
    // (b) denominator-free: percentage unreachable for any group no larger than the biggest stated sample
    if (!COHORT_CUE.test(s) || LITERATURE_BLOCK.test(s)) continue; // skip intro/discussion-style literature rates
    if (maxN < 10 || !new RegExp(PERSON_NOUN + "\\b", "i").test(s)) continue; // needs a people-context sentence
    for (const m of s.matchAll(pctRe)) {
      const reported = m[1];
      const p = Number(reported);
      if (!(p > 0 && p < 100)) continue;
      const before = s.slice(Math.max(0, m.index! - 40), m.index!);
      const after = s.slice(m.index! + m[0].length, m.index! + m[0].length + 24);
      if (LOCAL_BLOCK.test(before) || /^\s*(?:CI|confidence|of the (?:variance|data)|power)/i.test(after)) continue;
      if (/\d\s*\(\s*$/.test(before)) continue; // "count (x%)" is the percent method's job
      if (minDenominatorFor(reported) > maxN) {
        add(
          s.trim().slice(0, 240) + " [largest stated sample: " + maxN + "]",
          { method: "frequency", inputs: [maxN], operator: "=", reported },
          reported + "% needs a denominator of at least " + minDenominatorFor(reported) + ", larger than any sample stated in the paper (" + maxN + "). Assumes this is a percentage of people in this cohort, not of events, samples or an external study.",
        );
      }
    }
  }
}
