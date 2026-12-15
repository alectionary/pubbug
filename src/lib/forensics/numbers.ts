import { calculate, type Proof } from "../proof";
export function scanNumbers(text: string) {
  return checkNumbers(text).filter((lead) => lead.mismatch);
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
  scanPercentOfN(text, add);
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
  return leads;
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
  source: string;
}
interface GroupTable {
  sizes: Map<string, GroupSize[]>;
  names: Map<string, Set<string>>;
}

const LABEL_STOP =
  /^(?:overall|total|all|both|n|characteristic|characteristics|variable|variables|group|groups|patients?|participants?|subjects?|respondents?|sample|cohort|study|mean|median|value|p|p value)$/i;

function abbreviationDefinitions(text: string): Map<string, string> {
  const out = new Map<string, string>();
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
  s = s
    .split(/[\t\n,;:.()[\]]/)
    .pop()!
    .trim();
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
    if (!list.some((g) => g.n === n))
      list.push({ n, source: source.replace(/\s+/g, " ").trim().slice(0, 80) });
    sizes.set(c, list);
  };
  for (const m of text.matchAll(
    /([^\n]{1,80}?)\(\s*[nN]\s*=\s*(\d{1,3}(?:,\d{3}){1,2}|\d{1,7})\s*\)/g,
  )) {
    const label = cleanLabel(m[1]);
    put(label, Number(m[2].replace(/,/g, "")), label + " (n = " + m[2] + ")");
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
        for (const p of parts)
          put(cleanLabel(p[3]), Number(p[1].replace(/,/g, "")), p[0]);
    }
  }
  const known = [...names.values()].flatMap((s) => [...s]);
  for (const [a, f] of defs) known.push(a, f);
  if (known.length && known.length <= 256) {
    const alt = [...new Set(known)]
      .sort((x, y) => y.length - x.length)
      .map((k) => k.replace(/[.*+?^$|()[\]\\]/g, "\\$&"))
      .join("|");
    const re = new RegExp(
      "\\b(\\d{1,3}(?:,\\d{3}){1,2}|\\d{1,7})\\s+(?:\\w+\\s+){0,2}?" +
        PERSON_NOUN +
        "\\s+(?:underwent|received|had|were\\s+(?:in|assigned\\s+to|randomi[sz]ed\\s+to)|in|under)\\s+(?:the\\s+)?(" +
        alt +
        ")\\b",
      "gi",
    );
    for (const m of text.matchAll(re))
      put(m[2], Number(m[1].replace(/,/g, "")), m[0]);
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
  all.sort((a, b) => b[0].length - a[0].length);
  const esc = (k: string) => k.replace(/[.*+?^$|()[\]\\]/g, "\\$&");
  const alt = all.map(([k]) => esc(k)).join("|");
  const lookup = new Map(
    all.map(([k, c]) => [/^[A-Z]+$/.test(k) ? k : k.toLowerCase(), c]),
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
  const labs = [...sentence.matchAll(lr.re)]
    .map((m) => ({
      c: lr.canonOf(m[0]),
      i: m.index!,
      end: m.index! + m[0].length,
    }))
    .filter((l): l is typeof l & { c: string } => !!l.c);
  if (!pcts.length || !labs.length) return out;
  const distinct: string[] = [];
  for (const l of labs) if (!distinct.includes(l.c)) distinct.push(l.c);
  pcts.forEach((p, idx) => {
    const near = labs.find(
      (l) =>
        l.i >= p.index! + p[0].length &&
        l.i - (p.index! + p[0].length) <= 14 &&
        /^\s*(?:in|for|among|of|with)?\s*(?:the\s+)?$/i.test(
          sentence.slice(p.index! + p[0].length, l.i),
        ),
    );
    if (near) return void out.set(idx, near.c);
    const prev = [...labs]
      .reverse()
      .find(
        (l) =>
          l.end <= p.index! &&
          p.index! - l.end <= 24 &&
          /^(?:\s+(?:group|arm|cohort|patients?))?\s*(?::|=|was|were|reported|had|of)\s*$/i.test(
            sentence.slice(l.end, p.index!),
          ),
      );
    if (prev) return void out.set(idx, prev.c);
  });
  if (
    labs.length === 2 &&
    distinct.length === 2 &&
    /\b(?:versus|vs\.?)\s/i.test(sentence.slice(labs[0].end, labs[1].i)) &&
    labs[1].end < pcts[0].index! &&
    /\b(?:versus|vs\.?)\s/i.test(sentence.slice(pcts[0].index!)) &&
    distinct.length === pcts.length &&
    pcts.every((_, i) => !out.has(i)) &&
    labs[0].i < pcts[0].index!
  )
    pcts.forEach((_, i) => out.set(i, distinct[i]));
  return out;
}

function scanPercentOfN(
  text: string,
  add: (excerpt: string, proof: Proof, assumption: string) => void,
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
      if (+reported > 100) continue;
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
        /^\s*(?:CI\b|confidence|power|[-–—])/i.test(after)
      )
        continue;
      const right = direct.exec(after);
      const left = inverse.exec(before);
      const group = assignments?.get(index);
      const candidates = group && groups.sizes.get(group);
      const named =
        candidates && candidates.length === 1 ? candidates[0] : undefined;
      const explicit = right ?? left;
      if (!explicit && (!named || /\d\s*\(\s*$/.test(before))) continue;
      const n = explicit ? Number(explicit[1].replace(/,/g, "")) : named!.n;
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
        const excerpt = right ? match[0] + right[0] : left![0] + match[0];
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
            "Assumes an unweighted percentage of the group identified by “" +
              named.source +
              "”. No whole count fits any denominator up to " +
              n +
              " under rounding or truncation.",
          );
      }
    }
  }
}
