import { calculate, type Proof } from "../proof";
export function scanNumbers(text: string) {
  return checkNumbers(text).filter((lead) => lead.mismatch);
}

export function checkNumbers(text: string) {
  const leads: {
    excerpt: string;
    proof: Proof;
    assumption: string;
    groupQuote?: string;
    result: string;
    mismatch: boolean;
  }[] = [];
  const seen = new Set<string>();
  function add(excerpt: string, proof: Proof, assumption: string, groupQuote?: string) {
    const key = JSON.stringify([excerpt, proof]);
    if (seen.has(key)) return;
    seen.add(key);
    try {
      const { mismatch, result } = calculate(proof);
      leads.push({ excerpt, proof, assumption, result, mismatch, ...(groupQuote ? {groupQuote} : {}) });
    } catch {}
  }
  for (const m of text.matchAll(
    /(?<![\d,])(\d{1,3}(?:,\d{3})+|\d{1,7})\s*(?:\/|out of|of)\s*(\d{1,3}(?:,\d{3})+|\d{1,7})\s*\(\s*(\d{1,3}(?:\.\d+)?)\s*%\s*\)/gi,
  )) {
    const numRaw = m[1];
    const denRaw = m[2];
    const reported = m[3];
    if (numRaw === undefined || denRaw === undefined || reported === undefined) continue;
    const numClean = numRaw.replace(/,/g, "");
    const denClean = denRaw.replace(/,/g, "");
    if (/^0\d/.test(numClean) || /^0\d/.test(denClean)) continue;
    add(
      m[0],
      {
        method: "percent",
        inputs: [Number(numClean), Number(denClean)],
        operator: "=",
        reported,
      },
      "Assumes the printed count and denominator describe the same unweighted percentage.",
    );
  }
  scanReversedPercent(text, add);
  scanTableHeaderPercentFractions(text, add);
  scanPercentOfN(text, add);
  for (const m of text.matchAll(
    /(?<![\d.,×*-])(\d{1,12}(?:\.\d+)?(?:\s*[×*]\s*\d{1,12}(?:\.\d+)?)+)\s*=\s*(\d{1,12}(?:\.\d+)?)(?![\d,eE])/g,
  )) {
    const expr = m[1];
    const reported = m[2];
    if (expr === undefined || reported === undefined) continue;
    const factors = expr.split(/\s*[×*]\s*/).map(Number);
    const [f0, f1, f2] = factors;
    if (f0 === undefined || f1 === undefined || factors.some((n) => !Number.isFinite(n))) {
      continue;
    }
    let proof: Proof;
    if (factors.length === 2) {
      proof = {
        method: "product",
        inputs: [f0, f1],
        operator: "=",
        reported,
      };
    } else if (factors.length === 3 && f2 !== undefined) {
      proof = {
        method: "product3",
        inputs: [f0, f1, f2],
        operator: "=",
        reported,
      };
    } else {
      const lastFactor = factors[factors.length - 1];
      const headProd = Number(
        factors
          .slice(0, -1)
          .reduce((acc, v) => acc * v, 1)
          .toPrecision(12),
      );
      if (lastFactor === undefined || !Number.isFinite(headProd)) continue;
      proof = {
        method: "product",
        inputs: [headProd, lastFactor],
        operator: "=",
        reported,
      };
    }
    add(
      m[0],
      proof,
      "Assumes exact input factors, matching units and no omitted power of ten.",
    );
  }
  for (const m of text.matchAll(
    /\b(?:OR|aOR|HR|aHR|RR|aRR|IRR|PR)\s*(?:=|:)?\s*(-?\d+(?:\.\d+)?)\s*\(\s*(?:95%\s*CI\s*[:=]?\s*)?(-?\d+(?:\.\d+)?)\s*(?:to|–|—|-|,)\s*(-?\d+(?:\.\d+)?)\s*\)/gi,
  )) {
    const reported = m[1];
    if (reported === undefined) continue;
    const lo = Number(m[2]);
    const hi = Number(m[3]);
    if (lo <= hi) {
      add(
        m[0],
        {
          method: "ciBound",
          inputs: [lo, hi],
          operator: "=",
          reported,
        },
        "A point estimate must lie inside its own confidence interval.",
      );
    }
  }
  return leads;
}

const REVERSED_PCT_APPROX_PREFIX =
  /(?:\b(?:less\s+than|more\s+than|greater\s+than|fewer\s+than|at\s+least|at\s+most|over|under|above|below|nearly|almost|about|around|approximately|approx\.?|roughly|up\s+to|between(?:\s+\d+(?:\.\d+)?\s*%?\s*(?:and|to|[-–—]))?|exceeding|exceeds|weighted|adjusted|standardi[sz]ed|cumulative|estimated|predicted|projected|extrapolated|pooled|mean|average|median|change|increase|decrease|reduction|decline|growth|gain|loss|difference|margin|ci|confidence|error|bias|uncertainty)|[~≈<>≤≥±]|\+\/-|\d\s*[-–—]\s*|\bto)\s*$/i;

function scanReversedPercent(
  text: string,
  add: (excerpt: string, proof: Proof, assumption: string, groupQuote?: string) => void,
) {
  if (!text.includes("%")) return;
  for (const m of text.matchAll(
    /(?<![\d.,±+-])\b(\d{1,3}(?:\.\d{1,4})?)\s*%\s*\(\s*(?:n\s*=\s*)?(\d{1,7})\s*(?:\/|out\s+of|of)\s*(\d{1,7})\s*\)/gi,
  )) {
    const reported = m[1];
    const numRaw = m[2];
    const denRaw = m[3];
    if (reported === undefined || numRaw === undefined || denRaw === undefined) {
      continue;
    }
    if (/^0\d/.test(numRaw) || /^0\d/.test(denRaw)) continue;
    const pVal = Number(reported);
    const n = Number(numRaw);
    const denom = Number(denRaw);
    if (
      !Number.isInteger(n) ||
      !Number.isInteger(denom) ||
      n < 1 ||
      denom < 5 ||
      n > denom ||
      !Number.isFinite(pVal) ||
      pVal <= 0 ||
      pVal > 100
    ) {
      continue;
    }
    if (denom >= 1900 && denom <= 2100 && n <= 12 && !/\bof\b/i.test(m[0])) {
      continue;
    }
    const idx = m.index ?? 0;
    const prefix = text.slice(Math.max(0, idx - 36), idx);
    if (REVERSED_PCT_APPROX_PREFIX.test(prefix)) continue;

    const exact = (100 * n) / denom;
    const places = reported.split(".")[1]?.length ?? 0;
    const halfUlp = 0.5 * 10 ** -places;
    const diff = Math.abs(exact - pVal);
    const proof: Proof = {
      method: "percent",
      inputs: [n, denom],
      operator: "=",
      reported,
    };
    const isConsistent = diff <= halfUlp + 1e-9;
    const isClearMismatch = diff >= Math.max(1.0 - 1e-9, halfUlp + 1e-9);
    if (!isConsistent && !isClearMismatch) continue;
    add(
      m[0],
      proof,
      "Assumes the printed percentage and parenthetical count/denominator describe the same unweighted proportion.",
    );
  }
}

const TABLE_PCT_HDR_RE = /\(\s*%\s*\)|\bpercent(?:age)?\b/i;

function scanTableHeaderPercentFractions(
  text: string,
  add: (excerpt: string, proof: Proof, assumption: string, groupQuote?: string) => void,
) {
  if (!text.includes("\t") || !TABLE_PCT_HDR_RE.test(text)) return;
  const lines = text.split("\n");
  const cellRe =
    /(?<![\d.,±+-])\b(\d{1,3}(?:\.\d{1,2})?)\s+\(\s*(\d{1,7})\s*\/\s*(\d{1,7})\s*\)/g;

  interface ParsedRowCell {
    raw: string;
    reported: string;
    n: number;
    denom: number;
    pVal: number;
    diff: number;
    halfUlp: number;
    consistent: boolean;
    clearMismatch: boolean;
  }

  const parsedByLine = new Map<number, ParsedRowCell[]>();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t") || !line.includes("/") || !line.includes("(")) continue;
    const cells: ParsedRowCell[] = [];
    for (const m of line.matchAll(cellRe)) {
      const reported = m[1];
      const numRaw = m[2];
      const denRaw = m[3];
      if (!reported || !numRaw || !denRaw) continue;
      if (/^0\d/.test(numRaw) || /^0\d/.test(denRaw)) continue;
      const pVal = Number(reported);
      const n = Number(numRaw);
      const denom = Number(denRaw);
      if (
        !Number.isInteger(n) ||
        !Number.isInteger(denom) ||
        n < 1 ||
        denom < 10 ||
        n > denom ||
        !Number.isFinite(pVal) ||
        pVal <= 0 ||
        pVal > 100
      ) {
        continue;
      }
      if (denom >= 1900 && denom <= 2100 && n <= 12) continue;
      const exact = (100 * n) / denom;
      const places = reported.split(".")[1]?.length ?? 0;
      const halfUlp = 0.5 * 10 ** -places;
      const diff = Math.abs(exact - pVal);
      cells.push({
        raw: m[0],
        reported,
        n,
        denom,
        pVal,
        diff,
        halfUlp,
        consistent: diff <= halfUlp + 0.15,
        clearMismatch: diff >= Math.max(1.0 - 1e-9, halfUlp + 1e-9),
      });
    }
    if (cells.length > 0) parsedByLine.set(i, cells);
  }

  for (const [lineIdx, cells] of parsedByLine) {
    let hasPctHeader = false;
    for (let j = Math.max(0, lineIdx - 8); j < lineIdx; j++) {
      if (TABLE_PCT_HDR_RE.test(lines[j] ?? "")) {
        hasPctHeader = true;
        break;
      }
    }
    if (!hasPctHeader) continue;

    let siblingConsistent = 0;
    for (let j = Math.max(0, lineIdx - 2); j <= Math.min(lines.length - 1, lineIdx + 2); j++) {
      for (const c of parsedByLine.get(j) ?? []) {
        if (c.consistent) siblingConsistent++;
      }
    }
    if (siblingConsistent < 1) continue;

    for (const c of cells) {
      if (!c.clearMismatch) continue;
      add(
        c.raw,
        {
          method: "percent",
          inputs: [c.n, c.denom],
          operator: "=",
          reported: c.reported,
        },
        "Assumes the table percentage cell (under a (%) header) and parenthetical count/denominator describe the same unweighted proportion.",
      );
    }
  }
}

const PERSON_NOUN =
  "(?:patients?|participants?|subjects?|respondents?|individuals?|people|persons?|adults?|children|women|men|students?|volunteers?|cases|controls|enrollees|survey\\s+responders?)";
const UNWEIGHTED_BLOCK =
  /\bpower(?:ed)?\b|sample[- ]size|significance level|dropout|attrition|\bweighted|\badjusted|standardi[sz]ed|extrapolat|projected|imputed|bootstrap|kaplan|cumulative incidence|meta-?analy|pooled|per\s+100|empirical rule|standard deviations?|three[- ]sigma|68\W{1,6}95/i;
const LOCAL_BLOCK =
  /(?:\b(?:increase|decrease|rose|rise|fell|dropp?|grew|jump\w*|surge\w*|reduc\w*|improv\w*|declin\w*|chang\w*|growth|gain|loss|relative|absolute|difference|risk|odds|sensitivity|specificity|accuracy|precision|recall|agreement|kappa|power|confidence|CI|variance|probability|survival|error|top|≥|≤|>|<|~|≈|up to|at least|over|under|approximately|about|nearly|almost|around|and|of)|[≥≤><~≈–—-])\W*$/i;
const PAPER_BLOCK =
  /meta-?analys|systematic review|pooled analysis|registry|database|claims data|population-based|national survey|simulat/i;

interface GroupSize {
  n: number;
  quote: string;
  source: string;
}
interface GroupTable {
  sizes: Map<string, GroupSize[]>;
  names: Map<string, Set<string>>;
}

const LABEL_STOP =
  /^(?:overall|total|all|both|n|characteristic|characteristics|variable|variables|group|groups|patients?|participants?|subjects?|respondents?|sample|cohort|study|mean|median|value|p|p value)$/i;

function escapeRegex(k: string): string {
  return k.replace(/[.*+?^$|()[\]\\]/g, "\\$&");
}

function abbreviationDefinitions(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of text.matchAll(/\(([A-Z][A-Za-z]{1,7})\)/g)) {
    const abbr = m[1];
    if (!abbr) continue;
    const words = text
      .slice(Math.max(0, m.index - 80), m.index)
      .replace(/[^A-Za-z\s-]/g, " ")
      .split(/[\s-]+/)
      .filter(Boolean);
    if (words.length < abbr.length) continue;
    const tail = words.slice(words.length - abbr.length);
    if (
      tail.map((w) => (w[0] ?? "").toUpperCase()).join("") === abbr.toUpperCase()
    )
      out.set(abbr, tail.join(" ").toLowerCase());
  }
  return out;
}

function cleanLabel(raw: string): string | undefined {
  let s = raw.replace(/[\s:]+$/g, "").trim();
  s = (s.split(/[\t\n,;:.()[\]]/).pop() ?? "").trim();
  s = s
    .replace(
      /^(?:(?:in|the|of|for|with|among|and|to|by|between|versus|vs|than|from|under|a|an)\s+)+/i,
      "",
    )
    .replace(/\s+(?:group|arm|cohort|patients?|participants?|subjects?)$/i, "")
    .trim();
  const words = s.split(/\s+/).slice(-4).join(" ");
  if (
    !/[A-Za-z]{2}/.test(words) ||
    /\d/.test(words) ||
    LABEL_STOP.test(words) ||
    words.length > 50
  )
    return undefined;
  return words;
}

function extractGroupSizes(text: string): GroupTable {
  const defs = abbreviationDefinitions(text);
  const fullToAbbr = new Map<string, string>();
  for (const [a, f] of defs) fullToAbbr.set(f, a);
  const sizes = new Map<string, GroupSize[]>();
  const names = new Map<string, Set<string>>();
  const canon = (label: string) => {
    const abbr = defs.has(label) ? label : fullToAbbr.get(label.toLowerCase());
    const c = abbr ?? label.toLowerCase();
    let set = names.get(c);
    if (!set) {
      set = new Set();
      names.set(c, set);
    }
    set.add(label);
    if (abbr) {
      set.add(abbr);
      const full = defs.get(abbr);
      if (full !== undefined) set.add(full);
    }
    return c;
  };
  const put = (label: string | undefined, n: number, source: string, quote = source) => {
    if (!label || !(n >= 2 && n <= 1e6)) return;
    const c = canon(label);
    const list = sizes.get(c) ?? [];
    if (!list.some((g) => g.n === n))
      list.push({ n, quote:quote.trim(), source: source.replace(/\s+/g, " ").trim().slice(0, 80) });
    sizes.set(c, list);
  };
  for (const m of text.matchAll(
    /([^\n]{1,80}?)\(\s*[nN]\s*=\s*(\d{1,3}(?:,\d{3}){1,2}|\d{1,7})\s*\)/g,
  )) {
    const rawLabel = m[1];
    const rawCount = m[2];
    if (rawLabel === undefined || rawCount === undefined) continue;
    const label = cleanLabel(rawLabel);
    put(
      label,
      Number(rawCount.replace(/,/g, "")),
      label + " (n = " + rawCount + ")",
      m[0].slice(Math.max(0,rawLabel.lastIndexOf(label ?? ""))),
    );
  }
  for (const sent of text.split(/(?<=[.!?])\s+|\n+/)) {
    const parts = [
      ...sent.matchAll(
        /\b(\d{1,3}(?:,\d{3}){1,2}|\d{1,7})\s*\(\s*(\d{1,3}(?:\.\d+)?)\s*%\s*\)\s+([A-Z]{2,8})\b/g,
      ),
    ];
    if (parts.length >= 2) {
      const sum = parts.reduce((a, p) => a + Number(p[2]), 0);
      if (sum >= 99 && sum <= 101)
        for (const p of parts) {
          const rawN = p[1];
          const rawLbl = p[3];
          if (rawN === undefined || rawLbl === undefined) continue;
          put(cleanLabel(rawLbl), Number(rawN.replace(/,/g, "")), p[0]);
        }
    }
  }
  const known: string[] = [];
  for (const s of names.values()) {
    for (const v of s) known.push(v);
  }
  for (const [a, f] of defs) known.push(a, f);
  if (known.length && known.length <= 256) {
    const alt = [...new Set(known)]
      .toSorted((x, y) => y.length - x.length)
      .map(escapeRegex)
      .join("|");
    const re = new RegExp(
      "\\b(\\d{1,3}(?:,\\d{3}){1,2}|\\d{1,7})\\s+(?:\\w+\\s+){0,2}?" +
        PERSON_NOUN +
        "\\s+(?:underwent|received|had|were\\s+(?:in|assigned\\s+to|randomi[sz]ed\\s+to)|in|under)\\s+(?:the\\s+)?(" +
        alt +
        ")\\b",
      "gi",
    );
    for (const m of text.matchAll(re)) {
      const rawCount = m[1];
      if (rawCount === undefined) continue;
      put(m[2], Number(rawCount.replace(/,/g, "")), m[0]);
    }
  }
  return { sizes, names };
}

function labelRegex(
  g: GroupTable,
): { re: RegExp; canonOf: (s: string) => string | undefined } | undefined {
  const all: [string, string][] = [];
  for (const c of g.sizes.keys())
    for (const nm of g.names.get(c) ?? []) all.push([nm, c]);
  if (!all.length || all.length > 256) return undefined;
  const sortedAll = all.toSorted((a, b) => b[0].length - a[0].length);
  const alt = sortedAll.map(([k]) => escapeRegex(k)).join("|");
  const lookup = new Map(
    sortedAll.map(([k, c]) => [/^[A-Z]+$/.test(k) ? k : k.toLowerCase(), c]),
  );
  return {
    re: new RegExp("\\b(?:" + alt + ")\\b", "gi"),
    canonOf: (s) => lookup.get(s) ?? lookup.get(s.toLowerCase()),
  };
}

function assignPercentsToGroups(
  sentence: string,
  lr: NonNullable<ReturnType<typeof labelRegex>>,
): Map<number, string> {
  const out = new Map<number, string>();
  const pcts = [
    ...sentence.matchAll(/(?<![\d.,])(\d{1,3}(?:\.\d{1,6})?)\s*%/g),
  ];
  const labs: { c: string; i: number; end: number }[] = [];
  for (const m of sentence.matchAll(lr.re)) {
    const c = lr.canonOf(m[0]);
    if (c) {
      labs.push({ c, i: m.index, end: m.index + m[0].length });
    }
  }
  if (!pcts.length || !labs.length) return out;
  const distinct: string[] = [];
  for (const l of labs) if (!distinct.includes(l.c)) distinct.push(l.c);
  const reversedLabs = labs.toReversed();
  pcts.forEach((p, idx) => {
    const pEnd = p.index + p[0].length;
    const near = labs.find(
      (l) =>
        l.i >= pEnd &&
        l.i - pEnd <= 14 &&
        /^\s*(?:in|for|among|of|with)?\s*(?:the\s+)?$/i.test(
          sentence.slice(pEnd, l.i),
        ),
    );
    if (near) {
      out.set(idx, near.c);
      return;
    }
    const prev = reversedLabs.find(
      (l) =>
        l.end <= p.index &&
        p.index - l.end <= 24 &&
        /^(?:\s+(?:group|arm|cohort|patients?))?\s*(?::|=|was|were|reported|had|of)\s*$/i.test(
          sentence.slice(l.end, p.index),
        ),
    );
    if (prev) {
      out.set(idx, prev.c);
    }
  });
  const lab0 = labs[0];
  const lab1 = labs[1];
  const pct0 = pcts[0];
  if (
    labs.length === 2 &&
    lab0 &&
    lab1 &&
    pct0 &&
    distinct.length === 2 &&
    /\b(?:versus|vs\.?)\s/i.test(sentence.slice(lab0.end, lab1.i)) &&
    lab1.end < pct0.index &&
    /\b(?:versus|vs\.?)\s/i.test(sentence.slice(pct0.index)) &&
    distinct.length === pcts.length &&
    pcts.every((_, i) => !out.has(i)) &&
    lab0.i < pct0.index
  ) {
    pcts.forEach((_, i) => {
      const d = distinct[i];
      if (d !== undefined) out.set(i, d);
    });
  }
  return out;
}

function scanPercentOfN(
  text: string,
  add: (excerpt: string, proof: Proof, assumption: string, groupQuote?: string) => void,
) {
  if (!text.includes("%")) return;
  const groups = extractGroupSizes(
    PAPER_BLOCK.test(text.slice(0, 4000)) ? "" : text,
  );
  const labels = labelRegex(groups);
  const people =
    "(\\d{1,3}(?:,\\d{3})+|\\d{1,7})\\s+(?:[a-z]+\\s+){0,2}?" +
    PERSON_NOUN +
    "\\b";
  const direct = new RegExp(
    "^\\s+(?:of|among)\\s+(?:(?:the|all)\\s+)?" + people,
    "i",
  );
  const inverse = new RegExp(
    "\\b(?:of|among)\\s+(?:(?:the|all)\\s+)?" + people + "\\s*[,]?\\s*$",
    "i",
  );
  for (const sentence of text.split(/(?<=[.!?])\s+(?=[A-Z(])|\n+/)) {
    if (!sentence.includes("%") || UNWEIGHTED_BLOCK.test(sentence)) continue;
    const assignments =
      labels && sentence.length <= 600
        ? assignPercentsToGroups(sentence, labels)
        : undefined;
    let index = -1;
    for (const match of sentence.matchAll(
      /(?<![\d.,])(\d{1,3}(?:\.\d{1,6})?)\s*%/g,
    )) {
      index++;
      const reported = match[1];
      if (reported === undefined || +reported > 100) continue;
      const before = sentence.slice(
        Math.max(0, match.index - 100),
        match.index,
      );
      const after = sentence.slice(
        match.index + match[0].length,
        match.index + match[0].length + 100,
      );
      if (
        LOCAL_BLOCK.test(before) ||
        /^\s*(?:CI\b|confidence|power|[-–—])/i.test(after) ||
        /^\s*(?:\[[^\]]{1,24}\]\s*)?(?:±|\+\/-)\s*\d/.test(after) ||
        /\b(?:hba1c|a1c|spo2|sao2|lvef|fev1|fvc|hematocrit|hct|mmol\/mol)\b/i.test(
          before.slice(-45) + " " + after.slice(0, 35),
        )
      )
        continue;
      const right = direct.exec(after);
      const left = inverse.exec(before);
      const group = assignments?.get(index);
      const candidates = group && groups.sizes.get(group);
      const named =
        candidates && candidates.length === 1 ? candidates[0] : undefined;
      const explicit = right ?? left;
      const explicitCount = explicit?.[1];
      if (!explicitCount && (!named || /\d\s*\(\s*$/.test(before))) continue;
      const n = explicitCount
        ? Number(explicitCount.replace(/,/g, ""))
        : (named?.n ?? 0);
      if (n < 2 || n > 1e7) continue;
      const scale = 10 ** (reported.split(".")[1]?.length ?? 0);
      const units = Math.round(+reported * scale);
      const fits = (size: number) => {
        const count = Math.ceil(((2 * units - 1) * size) / (200 * scale));
        return count * 100 * scale < (units + 1) * size;
      };
      const proof: Proof = {
        method: "frequency",
        inputs: [n],
        operator: "=",
        reported,
      };
      if (explicit) {
        const excerpt = right
          ? match[0] + right[0]
          : left
            ? left[0] + match[0]
            : match[0];
        if (fits(n) && calculate(proof).mismatch) continue;
        add(
          excerpt,
          proof,
          "Assumes one unweighted response per person and the stated denominator. Check for missing responses.",
        );
      } else if (named && n <= 5000) {
        let size = n;
        while (size && !fits(size)) size--;
        if (!size)
          add(
            sentence.trim(),
            proof,
            "Assumes an unweighted percentage of the group identified by \"" +
              named.source +
              "\". No whole count fits any denominator up to " +
              n +
              " under rounding or truncation.",
            named.quote,
          );
      }
    }
  }
}
