import { calculate, type Proof } from "../proof";
export function scanNumbers(text: string) {
  return checkNumbers(text).filter(lead => lead.mismatch);
}

export function checkNumbers(text: string) {
  const leads: {
    excerpt: string;
    proof: Proof;
    assumption: string;
    result: string;
    mismatch: boolean;
  }[] = [];
  const seen = new Set<string>();
  function add(excerpt: string, proof: Proof, assumption: string) {
    const key = JSON.stringify([excerpt, proof]);
    if (seen.has(key)) return;
    seen.add(key);
    try {
      const { mismatch, result } = calculate(proof);
      leads.push({ excerpt, proof, assumption, result, mismatch });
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

/* ---------- Group sizes: "GA (n = 52)", "Conscious sedation (n = 66)", "66 (56%) CS and 52 (44%) GA" ---------- */

export interface GroupSize {
  n: number;
  source: string; // short quote the size came from
}
export interface GroupTable {
  /** canonical label (abbreviation when one is defined) -> candidate sizes */
  sizes: Map<string, GroupSize[]>;
  /** canonical label -> every spelling that refers to it (abbreviation and full name) */
  names: Map<string, Set<string>>;
}

const LABEL_STOP =
  /^(?:overall|total|all|both|n|characteristic|characteristics|variable|variables|group|groups|patients?|participants?|subjects?|respondents?|sample|cohort|study|mean|median|value|p|p value)$/i;

/** Abbreviation definitions such as "general anesthesia (GA)": the abbreviation must be the initials of the words. */
function abbreviationDefinitions(text: string): Map<string, string> {
  const out = new Map<string, string>(); // abbreviation -> lowercase full name
  for (const m of text.matchAll(/\(([A-Z][A-Za-z]{1,7})\)/g)) {
    const abbr = m[1];
    const words = text
      .slice(Math.max(0, m.index! - 80), m.index!)
      .replace(/[^A-Za-z\s-]/g, " ")
      .split(/[\s-]+/)
      .filter(Boolean);
    if (words.length < abbr.length) continue;
    const tail = words.slice(words.length - abbr.length);
    if (tail.map((w) => w[0].toUpperCase()).join("") === abbr.toUpperCase())
      out.set(abbr, tail.join(" ").toLowerCase());
  }
  return out;
}

function cleanLabel(raw: string): string | undefined {
  let s = raw.replace(/[\s:]+$/g, "").trim();
  // keep only the clause directly before "(n = X)": cut at the last delimiter
  s = s.split(/[\t\n,;:.()[\]]/).pop()!.trim();
  s = s
    .replace(/^(?:(?:in|the|of|for|with|among|and|to|by|between|versus|vs|than|from|under|a|an)\s+)+/i, "")
    .replace(/\s+(?:group|arm|cohort|patients?|participants?|subjects?)$/i, "")
    .trim();
  const words = s.split(/\s+/).slice(-4).join(" ");
  if (!/[A-Za-z]{2}/.test(words) || /\d/.test(words) || LABEL_STOP.test(words) || words.length > 50) return undefined;
  return words;
}

export function extractGroupSizes(text: string): GroupTable {
  const defs = abbreviationDefinitions(text);
  const fullToAbbr = new Map<string, string>();
  for (const [a, f] of defs) fullToAbbr.set(f, a);
  const sizes = new Map<string, GroupSize[]>();
  const names = new Map<string, Set<string>>();
  const canon = (label: string) => {
    const abbr = defs.has(label) ? label : fullToAbbr.get(label.toLowerCase());
    const c = abbr ?? label.toLowerCase();
    if (!names.has(c)) names.set(c, new Set());
    names.get(c)!.add(label);
    if (abbr) {
      names.get(c)!.add(abbr);
      names.get(c)!.add(defs.get(abbr)!);
    }
    return c;
  };
  const put = (label: string | undefined, n: number, source: string) => {
    if (!label || !(n >= 2 && n <= 1e6)) return;
    const c = canon(label);
    const list = sizes.get(c) ?? [];
    if (!list.some((g) => g.n === n)) list.push({ n, source: source.replace(/\s+/g, " ").trim().slice(0, 80) });
    sizes.set(c, list);
  };
  // (1) "Label (n = 52)" in text and in tab-separated table header rows
  for (const m of text.matchAll(/([^\n]{1,80}?)\(\s*[nN]\s*=\s*(\d[\d,]*)\s*\)/g)) {
    const label = cleanLabel(m[1]);
    put(label, Number(m[2].replace(/,/g, "")), label + " (n = " + m[2] + ")");
  }
  // (2) "66 (56%) CS and 52 (44%) GA": a split of the sample whose percentages add up to ~100 (abbreviated labels only)
  for (const sent of text.split(/(?<=[.!?])\s+|\n+/)) {
    const parts = [...sent.matchAll(/(\d[\d,]*)\s*\(\s*(\d{1,3}(?:\.\d+)?)\s*%\s*\)\s+([A-Z]{2,8})\b/g)];
    if (parts.length >= 2) {
      const sum = parts.reduce((a, p) => a + Number(p[2]), 0);
      if (sum >= 99 && sum <= 101)
        for (const p of parts) put(cleanLabel(p[3]), Number(p[1].replace(/,/g, "")), p[0]);
    }
  }
  // (3) "52 patients underwent GA" / "52 patients in the GA group" for labels already known
  const known = [...names.values()].flatMap((s) => [...s]);
  for (const [a, f] of defs) known.push(a, f);
  if (known.length) {
    const alt = [...new Set(known)].sort((x, y) => y.length - x.length).map((k) => k.replace(/[.*+?^$|()[\]\\]/g, "\\$&")).join("|");
    const re = new RegExp("\\b(\\d[\\d,]*)\\s+(?:\\w+\\s+){0,2}?" + PERSON_NOUN + "\\s+(?:underwent|received|had|were\\s+(?:in|assigned\\s+to|randomi[sz]ed\\s+to)|in|under)\\s+(?:the\\s+)?(" + alt + ")\\b", "gi");
    for (const m of text.matchAll(re)) put(m[2], Number(m[1].replace(/,/g, "")), m[0]);
  }
  return { sizes, names };
}

function labelRegex(g: GroupTable): { re: RegExp; canonOf: (s: string) => string | undefined } | undefined {
  const all: [string, string][] = [];
  for (const c of g.sizes.keys()) for (const nm of g.names.get(c) ?? []) all.push([nm, c]);
  if (!all.length) return undefined;
  all.sort((a, b) => b[0].length - a[0].length);
  const esc = (k: string) => k.replace(/[.*+?^$|()[\]\\]/g, "\\$&");
  // abbreviations are case-sensitive; full names are not
  const alt = all.map(([k]) => (/^[A-Z][A-Za-z]{1,7}$/.test(k) && k === k.toUpperCase() ? "(?-i:" + esc(k) + ")" : esc(k))).join("|");
  const lookup = new Map(all.map(([k, c]) => [k.toLowerCase(), c]));
  return { re: new RegExp("\\b(?:" + alt + ")\\b", "gi"), canonOf: (s) => lookup.get(s.toLowerCase()) };
}

/**
 * Assign each percentage in a sentence to a known group.
 *  - "X% in/for/among (the) GA", "X% GA vs Y% CS"  (label right after the percentage)
 *  - "GA: X%", "GA group was X%"                    (label right before)
 *  - "GA versus CS (X% vs. Y%)"                     (same number of labels and percentages: by order)
 */
export function assignPercentsToGroups(
  sentence: string,
  g: GroupTable,
): Map<number, string> {
  const out = new Map<number, string>(); // percent index in the sentence -> group
  const lr = labelRegex(g);
  if (!lr) return out;
  const pcts = [...sentence.matchAll(/(?<![\d.])(\d{1,3}(?:\.\d+)?)\s*%/g)];
  const labs = [...sentence.matchAll(lr.re)].map((m) => ({ c: lr.canonOf(m[0])!, i: m.index!, end: m.index! + m[0].length }));
  if (!pcts.length || !labs.length) return out;
  const distinct: string[] = [];
  for (const l of labs) if (!distinct.includes(l.c)) distinct.push(l.c);
  pcts.forEach((p, idx) => {
    const near = labs.find((l) => l.i >= p.index! + p[0].length && l.i - (p.index! + p[0].length) <= 14 && /^\s*(?:in|for|among|of|with)?\s*(?:the\s+)?$/i.test(sentence.slice(p.index! + p[0].length, l.i)));
    if (near) return void out.set(idx, near.c);
    const prev = [...labs].reverse().find((l) => l.end <= p.index! && p.index! - l.end <= 24 && /^(?:\s+(?:group|arm|cohort|patients?))?\s*(?::|=|was|were|reported|had|of)\s*$/i.test(sentence.slice(l.end, p.index!)));
    if (prev) return void out.set(idx, prev.c);
  });
  // order mapping: "GA versus CS (99.7% vs. 68.5%)"
  if (distinct.length >= 2 && distinct.length === pcts.length && pcts.every((_, i) => !out.has(i)) && labs[0].i < pcts[0].index!)
    pcts.forEach((_, i) => out.set(i, distinct[i]));
  return out;
}

function scanPercentOfN(
  text: string,
  add: (excerpt: string, proof: Proof, assumption: string) => void,
) {
  // Design words only count near the top (title/abstract/methods); a discussion may cite a meta-analysis.
  const paperBlocked = PAPER_BLOCK.test(text.slice(0, 4000));
  const maxN = paperBlocked ? 0 : largestStatedSample(text);
  const groups = paperBlocked ? extractGroupSizes("") : extractGroupSizes(text);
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
    const assign = assignPercentsToGroups(s, groups);
    if (assign.size === 0 && (maxN < 10 || !new RegExp(PERSON_NOUN + "\\b", "i").test(s))) continue; // needs a people-context sentence
    let idx = -1;
    for (const m of s.matchAll(pctRe)) {
      idx++;
      const reported = m[1];
      const p = Number(reported);
      if (!(p > 0 && p < 100)) continue;
      const before = s.slice(Math.max(0, m.index! - 40), m.index!);
      const after = s.slice(m.index! + m[0].length, m.index! + m[0].length + 24);
      if (LOCAL_BLOCK.test(before) || /^\s*(?:CI|confidence|of the (?:variance|data)|power)/i.test(after)) continue;
      if (/\d\s*\(\s*$/.test(before)) continue; // "count (x%)" is the percent method's job
      const group = assign.get(idx);
      if (group) {
        // (b1) percentage assigned to a named group with a stated size
        const cands = groups.sizes.get(group)!;
        if (cands.some((c) => fitsWholeCount(reported, c.n))) continue; // fits (rounded or truncated)
        const big = cands.reduce((x, y) => (y.n > x.n ? y : x));
        if (minDenominatorFor(reported) > big.n) {
          add(
            s.trim().slice(0, 240) + " [" + group + ": n = " + big.n + "]",
            { method: "frequency", inputs: [big.n], operator: "=", reported },
            reported + "% was assigned to group " + group + ", whose size is n = " + big.n + " (from " + big.source + "). It needs a denominator of at least " + minDenominatorFor(reported) + ", so no whole count among " + big.n + " people can give it, with or without missing data. Assumes an unweighted percentage of that group.",
          );
        }
        continue; // group-specific answer: do not fall back to the whole-sample test
      }
      // (b2) no group found: percentage unreachable for any group no larger than the biggest stated sample
      if (maxN < 10) continue;
      if (minDenominatorFor(reported) > maxN) {
        add(
          s.trim().slice(0, 240) + " [largest stated sample: " + maxN + "]",
          { method: "frequency", inputs: [maxN], operator: "=", reported },
          reported + "% needs a denominator of at least " + minDenominatorFor(reported) + ", larger than any sample stated in the paper (" + maxN + "). No group size could be matched to it. Assumes this is a percentage of people in this cohort, not of events, samples or an external study.",
        );
      }
    }
  }
}
