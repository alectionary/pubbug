import type { AdvancedFinding } from "./advanced";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

function parseNum(raw: string): NumVal | null {
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡a-c]+)?$/);
  if (!m?.[1]) return null;
  const numStr = m[1];
  const val = Number(numStr);
  if (!Number.isFinite(val)) return null;
  const dot = numStr.indexOf(".");
  const decimals = dot === -1 ? 0 : numStr.length - dot - 1;
  return {
    val,
    raw: numStr,
    decimals,
    halfUlp: 0.5 * Math.pow(10, -decimals),
    isPercent: Boolean(m[2]),
  };
}

function parseLeadingNum(raw: string): NumVal | null {
  const direct = parseNum(raw);
  if (direct) return direct;
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?\s*[[(]/);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function parseCiPair(raw: string): { lo: NumVal; hi: NumVal } | null {
  const cleaned = raw.trim().replace(/[−–—]/g, "-");
  const m = cleaned.match(
    /[[(]?\s*(-?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:,|;|\s+to\s+|\s*-\s*)\s*(-?(?:\d+(?:\.\d+)?|\.\d+))\s*[\])]?/,
  );
  if (!m?.[1] || !m[2]) return null;
  const lo = parseNum(m[1]);
  const hi = parseNum(m[2]);
  if (!lo || !hi) return null;
  return { lo, hi };
}

function parseInlineEstAndCi(raw: string): { est: NumVal; lo: NumVal; hi: NumVal } | null {
  const cleaned = raw.trim().replace(/[−–—]/g, "-");
  const m = cleaned.match(
    /^(-?(?:\d+(?:\.\d+)?|\.\d+))(?:\s*[*†‡a-c]+)?\s*[[(]\s*(-?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:,|;|\s+to\s+|\s+-\s+)\s*(-?(?:\d+(?:\.\d+)?|\.\d+))\s*[\])]$/,
  );
  if (!m?.[1] || !m[2] || !m[3]) return null;
  const est = parseNum(m[1]);
  const lo = parseNum(m[2]);
  const hi = parseNum(m[3]);
  if (!est || !lo || !hi) return null;
  return { est, lo, hi };
}

const NORM_CHAR_RE = /[\u00a0\u2009\u202f\u2010-\u2014]/;

function normalizeText(text: string): string {
  if (!NORM_CHAR_RE.test(text)) return text;
  return text
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-");
}

const WAVE14_DOC_GUARD_RE =
  /\t|\b(?:cohen|hedges?|eta[-\u2010-\u2014 ]?squared|omega[-\u2010-\u2014 ]?squared)\b|[ηω]|\b[tr]\s*\(|f\s*(?:²|2|\^2)\s*=/i;

interface SharedWave14Context {
  norm: string;
  tables?: ParsedTable[];
}

function getSharedTables(ctx: SharedWave14Context): ParsedTable[] {
  if (!ctx.tables) {
    ctx.tables = ctx.norm.includes("\t") ? extractTabTables(ctx.norm.split(/\r?\n/)) : [];
  }
  return ctx.tables;
}

function logGamma(z: number): number {
  const coeffs = [
    0.9999999999998099,
    676.5203681218851,
    -1259.1392167224028,
    771.3234287776531,
    -176.6150291621406,
    12.507343278686905,
    -0.13857109526572012,
    9.984369578019572e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm1 = z - 1;
  let x = coeffs[0] ?? 1;
  for (let i = 1; i < coeffs.length; i++) {
    const c = coeffs[i];
    if (c !== undefined) x += c / (zm1 + i);
  }
  const t = zm1 + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm1 + 0.5) * Math.log(t) - t + Math.log(x);
}

export function computeHedgesJ(df: number): number {
  if (!Number.isFinite(df) || df < 2) return Number.NaN;
  if (df > 500) return 1 - 3 / (4 * df - 1);
  return Math.exp(logGamma(df / 2) - 0.5 * Math.log(df / 2) - logGamma((df - 1) / 2));
}

export function computeHedgesJApprox(df: number): number {
  if (!Number.isFinite(df) || df < 2) return Number.NaN;
  return 1 - 3 / (4 * df - 1);
}

export function computeHedgesG(d: number, df: number): number {
  const j = computeHedgesJ(df);
  if (!Number.isFinite(d) || !Number.isFinite(j)) return Number.NaN;
  return j * d;
}

export function computeCohenDFromIndepT(t: number, n1: number, n2: number): number {
  if (!Number.isFinite(t) || !Number.isFinite(n1) || !Number.isFinite(n2) || n1 <= 0 || n2 <= 0) {
    return Number.NaN;
  }
  return t * Math.sqrt(1 / n1 + 1 / n2);
}

export function computeCohenDzFromPairedT(t: number, df: number): number {
  if (!Number.isFinite(t) || !Number.isFinite(df) || df <= 0) return Number.NaN;
  return t / Math.sqrt(df + 1);
}

export function computeRFromT(t: number, df: number): number {
  if (!Number.isFinite(t) || !Number.isFinite(df) || df <= 0) return Number.NaN;
  return t / Math.sqrt(t * t + df);
}

export function computeCohenF2FromR2(r2: number): number {
  if (!Number.isFinite(r2) || r2 < 0 || r2 >= 1) return Number.NaN;
  return r2 / (1 - r2);
}

export function computeLocalF2(r2Full: number, r2Reduced: number): number {
  if (
    !Number.isFinite(r2Full) ||
    !Number.isFinite(r2Reduced) ||
    r2Full < 0 ||
    r2Full >= 1 ||
    r2Reduced < 0 ||
    r2Reduced > r2Full
  ) {
    return Number.NaN;
  }
  return (r2Full - r2Reduced) / (1 - r2Full);
}

export function computeEta2FromSS(ssEffect: number, ssTotal: number): number {
  if (!Number.isFinite(ssEffect) || !Number.isFinite(ssTotal) || ssEffect < 0 || ssTotal <= 0) {
    return Number.NaN;
  }
  return ssEffect / ssTotal;
}

interface ParsedTable {
  headerIdx: number;
  dataStartIdx: number;
  headers: string[];
  context: string;
  rows: Array<{ lineIdx: number; line: string; cells: string[] }>;
}

function extractTabTables(lines: string[]): ParsedTable[] {
  const tables: ParsedTable[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) {
      i++;
      continue;
    }
    const rawHdr1 = line.replace(/\r$/, "").split("\t").map((c) => c.trim());
    const nonEmpty1 = rawHdr1.filter(Boolean);
    if (nonEmpty1.length < 2) {
      i++;
      continue;
    }

    let combinedHeaders = rawHdr1;
    let dataStart = i + 1;
    const nextLine = lines[i + 1] ?? "";
    if (nextLine.includes("\t")) {
      const rawHdr2 = nextLine.replace(/\r$/, "").split("\t").map((c) => c.trim());
      const nonEmpty2 = rawHdr2.filter(Boolean);
      const numeric2 = nonEmpty2.filter((c) => parseLeadingNum(c) !== null).length;
      const hasSubHdrCue =
        nonEmpty2.length >= 2 &&
        numeric2 === 0 &&
        /\b(?:cohen|hedges|ci|llci|ulci|lower|upper|df|ss|ms|eta|omega|η|ω|f2|f²|r2|r²|effect|size|t|p|n|se)\b/i.test(
          nonEmpty2.join(" "),
        );
      if (hasSubHdrCue) {
        const isBannerRow1 = nonEmpty1.length <= 2 && nonEmpty2.length >= 3;
        if (isBannerRow1) {
          combinedHeaders = rawHdr2;
        } else {
          const maxLen = Math.max(rawHdr1.length, rawHdr2.length);
          const merged: string[] = [];
          let lastTop = "";
          for (let c = 0; c < maxLen; c++) {
            const top = rawHdr1[c] ?? "";
            const sub = rawHdr2[c] ?? "";
            if (top) lastTop = top;
            if (top && sub) merged.push(`${top} ${sub}`);
            else if (sub) merged.push(lastTop && c > 0 ? `${lastTop} ${sub}` : sub);
            else merged.push(top);
          }
          combinedHeaders = merged;
        }
        dataStart = i + 2;
      }
    }

    const rows: Array<{ lineIdx: number; line: string; cells: string[] }> = [];
    let r = dataStart;
    while (r < Math.min(lines.length, dataStart + 140)) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = rl.replace(/\r$/, "").split("\t").map((c) => c.trim());
      const nonEmpty = cells.filter(Boolean);
      const numericCount = nonEmpty.filter((c) => parseLeadingNum(c) !== null).length;
      if (
        rows.length > 0 &&
        numericCount === 0 &&
        nonEmpty.length >= 3 &&
        (/\b(?:source|variable|predictor|cohen|hedges|sum\s+of\s+squares|eta|omega|η|ω|effect\s+size|p[- ]?value|p\s*holm|p\s*adj|chi[- ]?square)\b/i.test(
          nonEmpty.join(" "),
        ) ||
          (nonEmpty.length >= 4 &&
            /\b(?:n|m|sd|%|χ\s*2|χ²|z|p)\b/i.test(nonEmpty.join(" ")) &&
            nonEmpty.filter((c) => /^(?:n|m|sd|%|z|t|f|p|p\s*holm|p\s*adj|χ\s*2(?:\s*\(df\))?|χ²(?:\s*\(df\))?)$/i.test(c)).length >= 3))
      ) {
        break;
      }
      rows.push({ lineIdx: r, line: rl, cells });
      r++;
    }

    if (rows.length > 0) {
      const ctxLines: string[] = [];
      for (let k = i; k >= Math.max(0, i - 5); k--) {
        const cl = (lines[k] ?? "").trim();
        if (k < i && (!cl || (k < i - 1 && (lines[k] ?? "").includes("\t")))) break;
        ctxLines.unshift(cl);
      }
      tables.push({
        headerIdx: i,
        dataStartIdx: dataStart,
        headers: combinedHeaders,
        context: ctxLines.join(" "),
        rows,
      });
    }
    i = Math.max(i + 1, r);
  }
  return tables;
}

function isCohenDHeader(h: string): boolean {
  const cleaned = h
    .replace(/\s*[[(]\s*(?:9[059]%\s*ci|ci\s*9[059]%|paired|unpaired|independent)\s*[\])]/gi, "")
    .trim();
  if (/hedges/i.test(cleaned)) return false;
  return /^(?:cohen['’]?s?\s*d(?:\s*_?\s*[zavrms]+)?|d\s*\(cohen\)|standardized\s+mean\s+diff(?:erence)?\s*\(?d\)?)$/i.test(
    cleaned,
  );
}

function isHedgesGHeader(h: string): boolean {
  const cleaned = h
    .replace(/\s*[[(]\s*(?:9[059]%\s*ci|ci\s*9[059]%|paired|unpaired|independent)\s*[\])]/gi, "")
    .trim();
  if (/cohen/i.test(cleaned)) return false;
  return /^(?:hedges?['’]?s?\s*g(?:\s*_?\s*[zavrms]+)?|g\s*\(hedges?\)|bias[- ]?corrected\s+g)$/i.test(
    cleaned,
  );
}

function isCiHeader(h: string): boolean {
  return /\b(?:9[059]%\s*ci|ci\s*\(?9[059]%\)?|confidence\s+interval)\b/i.test(h);
}

function isEffectSpecificCiHeader(h: string): boolean {
  return (
    isCiHeader(h) &&
    /\b(?:cohen|hedges|effect\s+size|smd|for\s+[dg]|of\s+[dg]|[dg]\s*9[059]%|9[059]%\s*ci\s*\(?[dg]\)?)\b/i.test(
      h,
    )
  );
}

function isLlciHeader(h: string): boolean {
  return /^(?:llci|ci\s*low(?:er)?|lower\s*(?:9[059]%\s*)?(?:ci|bound|limit)|9[059]%\s*ci\s*(?:low(?:er)?|ll|min))$/i.test(
    h.trim(),
  );
}

function isUlciHeader(h: string): boolean {
  return /^(?:ulci|ci\s*upp(?:er)?|upper\s*(?:9[059]%\s*)?(?:ci|bound|limit)|9[059]%\s*ci\s*(?:upp(?:er)?|ul|max))$/i.test(
    h.trim(),
  );
}

function isDfHeader(h: string): boolean {
  return /^(?:df|d\.f\.|degrees\s+of\s+freedom)$/i.test(h.trim());
}

function isEta2Header(h: string): boolean {
  const c = h.trim();
  if (/partial|η\s*_?\s*p|ηp|η²p|η2p|generalized|η\s*_?\s*g|ηg/i.test(c)) return false;
  return /^(?:η\s*²|η\s*2|η\s*\^\s*2|eta[- ]?(?:squared|square|2)|eta\s*²)$/i.test(c);
}

function isPartialEta2Header(h: string): boolean {
  const c = h.trim();
  return /^(?:partial\s*(?:η\s*²|η\s*2|η\s*\^\s*2|eta[- ]?(?:squared|square|2)|eta\s*²)|η\s*_?\s*p\s*(?:²|2|\^2)|η\s*(?:²|2)\s*_?\s*p|pη\s*²|pη\s*2)$/i.test(
    c,
  );
}

function isOmega2Header(h: string): boolean {
  const c = h.trim();
  if (/partial|ω\s*_?\s*p|ωp|ω²p|ω2p|generalized|ω\s*_?\s*g/i.test(c)) return false;
  return /^(?:ω\s*²|ω\s*2|ω\s*\^\s*2|omega[- ]?(?:squared|square|2)|omega\s*²)$/i.test(c);
}

function isPartialOmega2Header(h: string): boolean {
  const c = h.trim();
  return /^(?:partial\s*(?:ω\s*²|ω\s*2|ω\s*\^\s*2|omega[- ]?(?:squared|square|2)|omega\s*²)|ω\s*_?\s*p\s*(?:²|2|\^2)|ω\s*(?:²|2)\s*_?\s*p|pω\s*²|pω\s*2)$/i.test(
    c,
  );
}

function isSsHeader(h: string): boolean {
  return /^(?:ss|s\.s\.|sum\s+of\s+squares|type\s*(?:i|ii|iii)\s+sum\s+of\s+squares)$/i.test(
    h.trim(),
  );
}

function isFStatHeader(h: string): boolean {
  return /^(?:f|f[- ]?(?:val(?:ue)?|stat(?:istic)?|ratio))$/i.test(h.trim());
}

function isPercentColumn(header: string, rows: Array<{ cells: string[] }>, col: number): boolean {
  if (/%|percent/i.test(header)) return true;
  let pctTagged = 0;
  let gt1 = 0;
  let unitVals = 0;
  for (const r of rows) {
    const n = parseLeadingNum(r.cells[col] ?? "");
    if (!n) continue;
    if (n.isPercent) pctTagged++;
    if (n.val > 1.01 && n.val <= 100) gt1++;
    else if (n.val >= 0 && n.val <= 1) unitVals++;
  }
  return pctTagged > 0 || (gt1 >= 2 && unitVals === 0);
}

function scanEffectDHedgesGImpl(shared: SharedWave14Context): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = shared.norm;
  if (!norm.includes("\t") && !/\b(?:cohen|hedges?)\b/i.test(norm)) return findings;
  const tables = getSharedTables(shared);

  const checkDG = (
    d: NumVal,
    g: NumVal,
    dfVal: number | null,
    rowLabel: string,
    excerpt: string,
  ) => {
    const absD = Math.abs(d.val);
    const absG = Math.abs(g.val);
    const signTol = Math.max(d.halfUlp, g.halfUlp, 0.01);
    if (absD > signTol && absG > signTol && d.val * g.val < 0) {
      const key = `dg-sign:${rowLabel}:${d.raw}:${g.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-dg-${findings.length + 1}`,
          detector: "psych_effect_d_hedges_g",
          label: `Opposite signs between Cohen's d and Hedges' g (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 200),
          reported: `d = ${d.raw}, g = ${g.raw}`,
          computed: `g = J(df)·d must share the sign of d (J(df) > 0)`,
          explanation: `Hedges' g = J(df)·d multiplies Cohen's d by a strictly positive bias-correction factor J(df) ∈ (0, 1), so d (${d.raw}) and g (${g.raw}) cannot have opposite signs.`,
          assumption: "Applies when Cohen's d and Hedges' g summarize the same two-group or paired contrast.",
        });
      }
      return;
    }

    const magSlack = d.halfUlp + g.halfUlp + 0.015;
    if (absG > absD + magSlack) {
      const key = `dg-mag:${rowLabel}:${d.raw}:${g.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-dg-${findings.length + 1}`,
          detector: "psych_effect_d_hedges_g",
          label: `Hedges' |g| exceeds Cohen's |d| (${rowLabel})`,
          severity: absG - absD > 0.08 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 200),
          reported: `d = ${d.raw}, g = ${g.raw}`,
          computed: `|g| = J(df)·|d| ≤ |d| = ${absD.toFixed(Math.max(d.decimals, 2))}`,
          explanation: `Because Hedges' small-sample correction factor J(df) ≈ 1 − 3/(4·df − 1) is strictly less than 1 for all finite df, |g| (${absG.toFixed(Math.max(g.decimals, 2))}) cannot exceed |d| (${absD.toFixed(Math.max(d.decimals, 2))}).`,
          assumption: "Applies when Cohen's d and Hedges' g use the same pooled SD denominator for the same comparison.",
        });
      }
      return;
    }

    if (dfVal !== null && dfVal >= 2 && absD > 0.05) {
      const jExact = computeHedgesJ(dfVal);
      const jApprox = computeHedgesJApprox(dfVal);
      const jLo = Math.min(jExact, jApprox);
      const jHi = Math.max(jExact, jApprox);
      const dLo = d.val - d.halfUlp;
      const dHi = d.val + d.halfUlp;
      const cands = [dLo * jLo, dLo * jHi, dHi * jLo, dHi * jHi];
      const gLo = Math.min(...cands);
      const gHi = Math.max(...cands);
      const gExact = jExact * d.val;
      const tol = Math.max(g.halfUlp, 0.015, 0.01 * absD);
      if (g.val + g.halfUlp < gLo - tol || g.val - g.halfUlp > gHi + tol) {
        const key = `dg-df:${rowLabel}:${d.raw}:${g.raw}:${dfVal}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-dg-${findings.length + 1}`,
            detector: "psych_effect_d_hedges_g",
            label: `Hedges' g contradicts J(df)·d at df = ${dfVal} (${rowLabel})`,
            severity: Math.abs(g.val - gExact) > 0.08 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 200),
            reported: `d = ${d.raw}, g = ${g.raw}, df = ${dfVal}`,
            computed: `J(${dfVal}) = ${jExact.toFixed(4)} ⇒ g = ${gExact.toFixed(Math.max(g.decimals, 3))}`,
            explanation: `With df = ${dfVal}, Hedges' correction factor J(${dfVal}) = ${jExact.toFixed(4)} transforms d = ${d.raw} into g = ${gExact.toFixed(Math.max(g.decimals, 3))}, contradicting reported g = ${g.raw}.`,
            assumption: "Applies to Hedges' (1981) exact and 1 − 3/(4·df − 1) small-sample correction applied to Cohen's d.",
          });
        }
      }
    }
  };

  const checkEstInCi = (
    metricName: string,
    est: NumVal,
    lo: NumVal,
    hi: NumVal,
    explicitWald: boolean,
    rowLabel: string,
    excerpt: string,
  ) => {
    const slack = est.halfUlp + Math.max(lo.halfUlp, hi.halfUlp) + 0.01;
    if (lo.val > hi.val + lo.halfUlp + hi.halfUlp + 0.005) {
      const key = `dci-inv:${rowLabel}:${est.raw}:${lo.raw}:${hi.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-dg-${findings.length + 1}`,
          detector: "psych_effect_d_hedges_g",
          label: `Inverted ${metricName} confidence interval bounds (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 200),
          reported: `${metricName} = ${est.raw}, CI [${lo.raw}, ${hi.raw}]`,
          computed: `Lower bound (${lo.raw}) must be ≤ upper bound (${hi.raw})`,
          explanation: `The printed lower CI bound (${lo.raw}) exceeds the printed upper CI bound (${hi.raw}) for ${metricName} = ${est.raw}.`,
          assumption: "Applies to confidence intervals ordered [lower, upper] for Cohen's d or Hedges' g.",
        });
      }
      return;
    }

    if (est.val < lo.val - slack || est.val > hi.val + slack) {
      const key = `dci-out:${rowLabel}:${est.raw}:${lo.raw}:${hi.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-dg-${findings.length + 1}`,
          detector: "psych_effect_d_hedges_g",
          label: `${metricName} point estimate lies strictly outside its own CI (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 200),
          reported: `${metricName} = ${est.raw}, CI [${lo.raw}, ${hi.raw}]`,
          computed: `Point estimate must satisfy ${lo.raw} ≤ ${metricName} ≤ ${hi.raw}`,
          explanation: `Reported ${metricName} = ${est.raw} falls strictly outside its own confidence interval [${lo.raw}, ${hi.raw}] beyond rounding tolerance.`,
          assumption: "Applies to all valid confidence intervals (Wald, non-central t, bootstrap, or meta-analytic) around Cohen's d or Hedges' g.",
        });
      }
      return;
    }

    if (explicitWald && hi.val > lo.val) {
      const mid = (lo.val + hi.val) / 2;
      const width = hi.val - lo.val;
      const symTol = est.halfUlp + 0.5 * (lo.halfUlp + hi.halfUlp) + Math.max(0.015, 0.03 * width);
      if (Math.abs(est.val - mid) > symTol) {
        const key = `dci-wald:${rowLabel}:${est.raw}:${lo.raw}:${hi.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-dg-${findings.length + 1}`,
            detector: "psych_effect_d_hedges_g",
            label: `Symmetric Wald ${metricName} CI is off-center (${rowLabel})`,
            severity: "HIGH",
            excerpt: excerpt.slice(0, 200),
            reported: `${metricName} = ${est.raw}, Wald CI [${lo.raw}, ${hi.raw}]`,
            computed: `Midpoint (L + U)/2 = ${mid.toFixed(Math.max(est.decimals, 3))}`,
            explanation: `A symmetric Wald confidence interval [${lo.raw}, ${hi.raw}] has midpoint ${mid.toFixed(Math.max(est.decimals, 3))}, contradicting reported ${metricName} = ${est.raw}.`,
            assumption: "Applies only to explicitly symmetric Wald / normal-approximation CIs (non-central t CIs are intentionally skipped).",
          });
        }
      }
    }
  };

  for (const tbl of tables) {
    const dCol = tbl.headers.findIndex((h) => isCohenDHeader(h));
    const gCol = tbl.headers.findIndex((h) => isHedgesGHeader(h));
    const dfCol = tbl.headers.findIndex((h) => isDfHeader(h));
    const hdrCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    const isExplicitWaldTbl = /\b(?:wald|symmetric\s+ci|±\s*1\.96)\b/i.test(hdrCtx);

    if (dCol !== -1 && gCol !== -1 && dCol !== gCol) {
      if (!/\b(?:glass|d_?av|d_?rm|subgroup|sensitivity|pre[- ]?post\s+vs)\b/i.test(hdrCtx)) {
        for (const row of tbl.rows) {
          if (row.cells.length !== tbl.headers.length) continue;
          const rowLabel = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
          const dVal = parseLeadingNum(row.cells[dCol] ?? "");
          const gVal = parseLeadingNum(row.cells[gCol] ?? "");
          if (!dVal || !gVal || dVal.isPercent || gVal.isPercent) continue;
          if (Math.abs(dVal.val) > 25 || Math.abs(gVal.val) > 25) continue;
          const dfNum = dfCol !== -1 ? parseLeadingNum(row.cells[dfCol] ?? "") : null;
          const dfVal = dfNum && dfNum.val >= 2 && dfNum.val <= 1e6 ? dfNum.val : null;
          checkDG(dVal, gVal, dfVal, rowLabel, row.line.replace(/\s+/g, " ").trim());
        }
      }
    }

    const effCols: Array<{ col: number; name: string }> = [];
    if (dCol !== -1) effCols.push({ col: dCol, name: "Cohen's d" });
    if (gCol !== -1) effCols.push({ col: gCol, name: "Hedges' g" });

    for (const { col, name } of effCols) {
      const nextH = tbl.headers[col + 1] ?? "";
      const nextH2 = tbl.headers[col + 2] ?? "";
      const nextIsOtherMetricCi =
        /\b(?:mean\s+diff(?:erence)?|diff(?:erence)?|change|median|mean|slope|odds|hazard|risk|rate)\b/i.test(
          nextH,
        ) && !isEffectSpecificCiHeader(nextH);
      const hasAdjCiCol = isCiHeader(nextH) && !nextIsOtherMetricCi;
      const hasAdjLlUl = isLlciHeader(nextH) && isUlciHeader(nextH2);
      const explicitEffCi = isEffectSpecificCiHeader(nextH);

      const separatePairs: Array<{
        rowLabel: string;
        est: NumVal;
        lo: NumVal;
        hi: NumVal;
        meanDiff: number | null;
        excerpt: string;
      }> = [];
      const inlinePairs: Array<{
        rowLabel: string;
        est: NumVal;
        lo: NumVal;
        hi: NumVal;
        meanDiff: number | null;
        excerpt: string;
      }> = [];

      const extractRowMeanDiff = (cells: string[]): number | null => {
        const means: number[] = [];
        for (let ci = 0; ci < cells.length; ci++) {
          if (ci === col || ci === col + 1 || ci === col + 2) continue;
          const cell = cells[ci] ?? "";
          const m = cell.match(/^([−–—-]?\d+(?:\.\d+)?)\s*(?:±|\(\s*\d+(?:\.\d+)?\s*\))/);
          if (m?.[1]) {
            const v = Number(m[1].replace(/[−–—]/g, "-"));
            if (Number.isFinite(v)) means.push(v);
          }
        }
        if (means.length >= 2 && means[0] !== undefined && means[1] !== undefined) {
          return Math.abs(means[0] - means[1]);
        }
        return null;
      };

      for (const row of tbl.rows) {
        if (row.cells.length !== tbl.headers.length) continue;
        const rowLabel = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
        const cellRaw = row.cells[col] ?? "";
        const meanDiff = extractRowMeanDiff(row.cells);
        const inline = parseInlineEstAndCi(cellRaw);
        if (inline && Math.abs(inline.est.val) <= 25) {
          inlinePairs.push({
            rowLabel,
            est: inline.est,
            lo: inline.lo,
            hi: inline.hi,
            meanDiff,
            excerpt: row.line.replace(/\s+/g, " ").trim(),
          });
          continue;
        }
        const est = parseLeadingNum(cellRaw);
        if (!est || est.isPercent || Math.abs(est.val) > 25) continue;
        if (hasAdjCiCol) {
          const adjCell = row.cells[col + 1] ?? "";
          if (parseInlineEstAndCi(adjCell) !== null) continue;
          const ci = parseCiPair(adjCell);
          if (ci) {
            separatePairs.push({
              rowLabel,
              est,
              lo: ci.lo,
              hi: ci.hi,
              meanDiff,
              excerpt: row.line.replace(/\s+/g, " ").trim(),
            });
          }
        } else if (hasAdjLlUl) {
          const lo = parseLeadingNum(row.cells[col + 1] ?? "");
          const hi = parseLeadingNum(row.cells[col + 2] ?? "");
          if (lo && hi) {
            separatePairs.push({
              rowLabel,
              est,
              lo,
              hi,
              meanDiff,
              excerpt: row.line.replace(/\s+/g, " ").trim(),
            });
          }
        }
      }

      if (inlinePairs.length > 0) {
        const wideRawUnitRows = inlinePairs.filter((p) => p.hi.val - p.lo.val > 10).length;
        const rawDiffCenteredRows = inlinePairs.filter(
          (p) =>
            p.meanDiff !== null &&
            p.meanDiff > 0.5 &&
            Math.abs(Math.abs((p.lo.val + p.hi.val) / 2) - p.meanDiff) <
              Math.max(0.25, 0.1 * p.meanDiff) &&
            Math.abs(Math.abs((p.lo.val + p.hi.val) / 2) - Math.abs(p.est.val)) > 0.5,
        ).length;
        if (wideRawUnitRows < 2 && rawDiffCenteredRows < 2) {
          for (const p of inlinePairs) {
            checkEstInCi(name, p.est, p.lo, p.hi, isExplicitWaldTbl, p.rowLabel, p.excerpt);
          }
        }
      }

      if (separatePairs.length > 0) {
        const insideCount = separatePairs.filter(
          (p) => p.lo.val <= p.hi.val && p.est.val >= p.lo.val - 0.02 && p.est.val <= p.hi.val + 0.02,
        ).length;
        const rawDiffMatches = separatePairs.filter(
          (p) =>
            p.meanDiff !== null &&
            Math.abs(Math.abs((p.lo.val + p.hi.val) / 2) - p.meanDiff) <= 0.15,
        ).length;
        const isMeanDiffCi =
          !explicitEffCi &&
          separatePairs.length >= 2 &&
          rawDiffMatches >= Math.ceil(separatePairs.length * 0.5);
        const ciBelongsToEffect =
          !isMeanDiffCi &&
          (explicitEffCi ||
            (separatePairs.length >= 2 && insideCount >= Math.ceil(separatePairs.length * 0.5)));
        if (ciBelongsToEffect) {
          for (const p of separatePairs) {
            checkEstInCi(name, p.est, p.lo, p.hi, isExplicitWaldTbl, p.rowLabel, p.excerpt);
          }
        }
      }
    }
  }

  const proseDgRe =
    /\bCohen['’]?s?\s*d\s*=\s*([−–—-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[,;(]\s*(?:and\s+)?Hedges?['’]?s?\s*g\s*=\s*([−–—-]?(?:\d+(?:\.\d+)?|\.\d+))/gi;
  for (const m of norm.matchAll(proseDgRe)) {
    const d = parseNum(m[1] ?? "");
    const g = parseNum(m[2] ?? "");
    if (!d || !g || Math.abs(d.val) > 25 || Math.abs(g.val) > 25) continue;
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 120), Math.min(norm.length, idx + m[0].length + 120));
    if (/\b(?:vs\.?|versus|compared\s+to|whereas|respectively|group\s+[12AB]|study\s+[12]|glass)\b/i.test(ctx)) {
      continue;
    }
    const dfM = ctx.match(/\bdf\s*=\s*(\d{1,5})\b/i);
    const dfVal = dfM?.[1] ? Number(dfM[1]) : null;
    checkDG(d, g, dfVal && dfVal >= 2 ? dfVal : null, "inline prose", m[0]);
  }

  const proseCiRe =
    /\b(Cohen['’]?s?\s*d(?:\s*_?\s*[zavrms]+)?|Hedges?['’]?s?\s*g(?:\s*_?\s*[zavrms]+)?)\s*(?:=|:)\s*([−–—-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:,\s*(?:9[059]%\s*(?:CI|confidence\s+interval)\s*[:=]?\s*[[(]\s*)|\s*\(\s*(?:9[059]%\s*(?:CI|confidence\s+interval)\s*[:=]?\s*)?[[(]?\s*)([−–—-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:,|;|\s+to\s+|\s+-\s+)\s*([−–—-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[\])]/gi;
  for (const m of norm.matchAll(proseCiRe)) {
    const labelRaw = m[1] ?? "Cohen's d";
    const est = parseNum(m[2] ?? "");
    const lo = parseNum(m[3] ?? "");
    const hi = parseNum(m[4] ?? "");
    if (!est || !lo || !hi) continue;
    if (Math.abs(est.val) > 25 || Math.abs(lo.val) > 50 || Math.abs(hi.val) > 50) continue;
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 100), Math.min(norm.length, idx + m[0].length + 100));
    const isWald = /\b(?:wald\s+(?:9[059]%?\s*)?ci|symmetric\s+(?:9[059]%?\s*)?ci)\b/i.test(ctx);
    const metricName = /hedges/i.test(labelRaw) ? "Hedges' g" : "Cohen's d";
    checkEstInCi(metricName, est, lo, hi, isWald, "inline prose", m[0]);
  }

  return findings;
}

function lineWindowAt(text: string, idx: number, len: number, beforeMax: number, afterMax: number): string {
  const prevNl = text.lastIndexOf("\n", Math.max(0, idx - 1));
  const nextNl = text.indexOf("\n", idx + len);
  const start = Math.max(prevNl === -1 ? 0 : prevNl + 1, idx - beforeMax);
  const end = Math.min(nextNl === -1 ? text.length : nextNl, idx + len + afterMax);
  return text.slice(start, end);
}

function scanEffectTToDRImpl(shared: SharedWave14Context): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = shared.norm;
  if (!norm.includes("\t") && !/\b[tr]\s*\(/i.test(norm)) return findings;

  const dzPattern =
    /\bt\s*\(\s*(\d{1,5})\s*\)\s*=\s*([−–—-]?\d+(?:\.\d+)?)(?:(?:\.\d|[^.;\n]){0,85}?)\b(?:Cohen['’]?s?\s*)?d\s*_?\s*z\s*=\s*([−–—-]?(?:\d+(?:\.\d+)?|\.\d+))/gi;

  for (const m of norm.matchAll(dzPattern)) {
    const df = Number(m[1]);
    const t = parseNum(m[2] ?? "");
    const dz = parseNum(m[3] ?? "");
    if (!Number.isInteger(df) || df < 2 || df > 100000 || !t || !dz) continue;
    if (Math.abs(dz.val) > 25) continue;
    const idx = m.index ?? 0;
    const ctx = lineWindowAt(norm, idx, m[0].length, 140, 100);
    if (/\b(?:welch|mixed|lmm|multilevel|ancova|adjusted|bootstrap|wilcoxon|robust)\b/i.test(ctx)) {
      continue;
    }

    const n = df + 1;
    const tAbsLo = Math.max(0, Math.abs(t.val) - t.halfUlp);
    const tAbsHi = Math.abs(t.val) + t.halfUlp;
    const dzLo = tAbsLo / Math.sqrt(n);
    const dzHi = tAbsHi / Math.sqrt(n);
    const dzExact = Math.abs(t.val) / Math.sqrt(n);
    const absRep = Math.abs(dz.val);
    const tol = dz.halfUlp + Math.max(0.025, 0.03 * dzExact);

    if (absRep + dz.halfUlp < dzLo - tol || absRep - dz.halfUlp > dzHi + tol) {
      const key = `t-dz:${df}:${t.raw}:${dz.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-tdr-${findings.length + 1}`,
          detector: "psych_effect_t_to_d_r",
          label: `Paired Cohen's dz contradicts t(df) / √(df + 1)`,
          severity: Math.abs(absRep - dzExact) > 0.12 ? "CRITICAL" : "HIGH",
          excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 200),
          reported: `t(${df}) = ${t.raw}, dz = ${dz.raw}`,
          computed: `|dz| = |t| / √(df + 1) = ${dzExact.toFixed(3)} (n = ${n})`,
          explanation: `For a paired-samples t-test with df = ${df} (n = ${n}), Lakens' Cohen's dz satisfies |dz| = |t| / √n = ${dzExact.toFixed(3)}, contradicting reported dz = ${dz.raw}.`,
          assumption: "Applies to standard paired-samples t-tests reporting Lakens' Cohen's dz = t / √n.",
        });
      }
    }
  }

  const indepPattern =
    /\bt\s*\(\s*(\d{1,5})\s*\)\s*=\s*([−–—-]?\d+(?:\.\d+)?)(?:(?:\.\d|[^.;\n]){0,95}?)(?:\bCohen['’]?s?\s*d|\bd)\s*=\s*([−–—-]?(?:\d+(?:\.\d+)?|\.\d+))/gi;

  for (const m of norm.matchAll(indepPattern)) {
    const df = Number(m[1]);
    const t = parseNum(m[2] ?? "");
    const d = parseNum(m[3] ?? "");
    if (!Number.isInteger(df) || df < 4 || df > 100000 || !t || !d) continue;
    if (Math.abs(d.val) > 25) continue;
    const idx = m.index ?? 0;
    const ctx = lineWindowAt(norm, idx, m[0].length, 260, 140);
    if (
      /\b(?:paired|within[- ]?subject|repeated[- ]?measures|pre[- ]?post|pretest|baseline\s+to|one[- ]?sample|single[- ]?sample|welch|satterthwaite|glass|d_?z|d_?av|d_?rm|ancova|covariate|adjusted|mixed[- ]?effect|lmm|multilevel|bootstrap|non[- ]?parametric|mann[- ]?whitney|wilcoxon|unequal\s+variance|rank[- ]?based|robust\s+anova)\b/i.test(
        ctx,
      )
    ) {
      continue;
    }

    const nPairM = ctx.match(
      /\bn\s*_?\s*1\s*=\s*(\d{1,5})(?:\s*[,;&]\s*(?:and\s+)?|\s+and\s+)n\s*_?\s*2\s*=\s*(\d{1,5})\b/i,
    );
    if (nPairM?.[1] && nPairM[2]) {
      const n1 = Number(nPairM[1]);
      const n2 = Number(nPairM[2]);
      if (n1 >= 2 && n2 >= 2 && n1 + n2 - 2 === df) {
        const factor = Math.sqrt(1 / n1 + 1 / n2);
        const tAbsLo = Math.max(0, Math.abs(t.val) - t.halfUlp);
        const tAbsHi = Math.abs(t.val) + t.halfUlp;
        const j = computeHedgesJ(df);
        const dLo = Math.min(tAbsLo * factor, tAbsLo * factor * j);
        const dHi = tAbsHi * factor;
        const dExact = Math.abs(t.val) * factor;
        const absRep = Math.abs(d.val);
        const tol = d.halfUlp + Math.max(0.03, 0.035 * dExact);
        if (absRep + d.halfUlp < dLo - tol || absRep - d.halfUlp > dHi + tol) {
          const explicitStudentPooled =
            /\b(?:student['’]?s?\s+t|pooled\s+(?:sd|standard\s+deviation|variance)|equal\s+variances?\s+assumed)\b/i.test(
              ctx,
            );
          if (n1 !== n2 && !explicitStudentPooled) {
            const w1 = (n1 - 1) / df;
            const w2 = (n2 - 1) / df;
            const invSum = 1 / n1 + 1 / n2;
            const sePairs: Array<[number, number]> = [
              [w1 * invSum, w2 * invSum],
              [1 / n1, 1 / n2],
            ];
            const sdPairs: Array<[number, number]> = [
              [w1, w2],
              [0.5, 0.5],
            ];
            let fMin = Number.POSITIVE_INFINITY;
            let fMax = 0;
            for (const [a1, a2] of sePairs) {
              for (const [b1, b2] of sdPairs) {
                for (const ratioSq of [a1 / b1, a2 / b2]) {
                  if (Number.isFinite(ratioSq) && ratioSq >= 0) {
                    const r = Math.sqrt(ratioSq);
                    if (r < fMin) fMin = r;
                    if (r > fMax) fMax = r;
                  }
                }
              }
            }
            const envLo = tAbsLo * fMin * j;
            const envHi = tAbsHi * fMax;
            if (absRep + d.halfUlp >= envLo - tol && absRep - d.halfUlp <= envHi + tol) {
              continue;
            }
          }
          const key = `t-d-n1n2:${df}:${n1}:${n2}:${t.raw}:${d.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-tdr-${findings.length + 1}`,
              detector: "psych_effect_t_to_d_r",
              label: `Independent Cohen's d contradicts t(df) and group sizes (n₁=${n1}, n₂=${n2})`,
              severity: Math.abs(absRep - dExact) > 0.12 ? "CRITICAL" : "HIGH",
              excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 200),
              reported: `t(${df}) = ${t.raw}, d = ${d.raw} (n₁ = ${n1}, n₂ = ${n2})`,
              computed: `|d| = |t|·√(1/${n1} + 1/${n2}) = ${dExact.toFixed(3)} (Hedges' g = ${(dExact * j).toFixed(3)})`,
              explanation: `For an independent-samples Student's t-test with n₁ = ${n1}, n₂ = ${n2} (df = ${df}), Cohen's d = t·√(1/n₁ + 1/n₂) = ${dExact.toFixed(3)} (and Hedges' g = ${(dExact * j).toFixed(3)}), contradicting reported d = ${d.raw}.`,
              assumption: "Applies to equal-variance independent-samples Student's t-tests where df = n₁ + n₂ − 2.",
            });
          }
        }
      }
    } else {
      const wideCtx = lineWindowAt(norm, idx, m[0].length, 600, 200);
      const explicitIndepCue =
        /\b(?:independent[- ]?samples?\s+t|between[- ]?(?:group|subject)s?\s+t|two[- ]?(?:sample|group)\s+t|student['’]?s?\s+t)\b/i.test(
          wideCtx,
        );
      if (!explicitIndepCue) {
        continue;
      }
      if (
        /\b(?:levene|homogeneity|violat(?:ed|ion)|equal\s+variances?\s+not\s+assumed|welch|satterthwaite|paired|within[- ]?subject|repeated[- ]?measures|one[- ]?sample|anova|post[- ]?hoc|tukey|scheff[eé]|bonferroni|planned\s+contrast|simple\s+effect|interaction|factorial|2\s*[×x]\s*2|three[- ]?way|two[- ]?way|regression|slope|beta|β)\b/i.test(
          wideCtx,
        )
      ) {
        continue;
      }
      // Guard against unlabeled one-sample or paired-samples t-tests where d = t / sqrt(df + 1)
      const oneSampleD = Math.abs(t.val) / Math.sqrt(df + 1);
      const absRep = Math.abs(d.val);
      if (Math.abs(absRep - oneSampleD) <= Math.max(0.08, 0.12 * oneSampleD)) {
        continue;
      }
      // Imbalance-proof Cauchy-Schwarz / AM-GM lower bound:
      // For ANY two-group equal-variance Student t-test with n1 + n2 - 2 = df,
      // sqrt(1/n1 + 1/n2) >= 2 / sqrt(df + 2) (equality at balanced n1 = n2),
      // so |d| >= 2|t| / sqrt(df + 2) and Hedges' |g| >= J(df) * 2|t| / sqrt(df + 2).
      const tAbsLo = Math.max(0, Math.abs(t.val) - t.halfUlp);
      const j = computeHedgesJ(df);
      const dFloor = (2 * tAbsLo) / Math.sqrt(df + 2);
      const gFloor = dFloor * j;
      const tol = d.halfUlp + Math.max(0.035, 0.04 * gFloor);
      if (tAbsLo >= 1.5 && absRep + d.halfUlp < gFloor - tol) {
        const key = `t-d-floor:${df}:${t.raw}:${d.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-tdr-${findings.length + 1}`,
            detector: "psych_effect_t_to_d_r",
            label: `Independent Cohen's d falls below imbalance-proof lower bound for t(${df})`,
            severity: gFloor - absRep > 0.15 ? "CRITICAL" : "HIGH",
            excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 200),
            reported: `t(${df}) = ${t.raw}, d = ${d.raw}`,
            computed: `|d| ≥ 2|t|/√(df + 2) = ${dFloor.toFixed(3)} (Hedges' g floor ${gFloor.toFixed(3)})`,
            explanation: `For any equal-variance two-group Student's t-test with df = ${df} (N = ${df + 2}), √(1/n₁ + 1/n₂) ≥ 2/√(df + 2), so |d| must be at least ${dFloor.toFixed(3)} (Hedges' g ≥ ${gFloor.toFixed(3)}) regardless of group imbalance — contradicting reported d = ${d.raw}.`,
            assumption:
              "Applies to standard equal-variance two-group Student's t-tests (df = n₁ + n₂ − 2); verify whether t was copy-pasted or computed under a paired/Welch/ANCOVA model.",
          });
        }
      }
    }
  }

  const rFromTPattern =
    /\bt\s*\(\s*(\d{1,5})\s*\)\s*=\s*([−–—-]?\d+(?:\.\d+)?)(?:(?:\.\d|[^.;\n]){0,85}?)\b(?:effect\s+size\s+r|r\s*_?\s*es)\s*=\s*([−–—-]?(?:\d+(?:\.\d+)?|\.\d+))|\br\s*\(\s*(\d{1,5})\s*\)\s*=\s*([−–—-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[,;]\s*t\s*(?:\(\s*(\d{1,5})\s*\))?\s*=\s*([−–—-]?\d+(?:\.\d+)?)/gi;

  for (const m of norm.matchAll(rFromTPattern)) {
    const isCorrForm = m[4] !== undefined;
    const df = isCorrForm ? Number(m[6] ?? m[4]) : Number(m[1]);
    const t = parseNum(isCorrForm ? (m[7] ?? "") : (m[2] ?? ""));
    const r = parseNum(isCorrForm ? (m[5] ?? "") : (m[3] ?? ""));
    if (!Number.isInteger(df) || df < 2 || df > 100000 || !t || !r) continue;
    if (isCorrForm && m[6] && Number(m[6]) !== Number(m[4])) continue;
    const idx = m.index ?? 0;
    const ctx = lineWindowAt(norm, idx, m[0].length, 160, 120);
    if (
      /\b(?:partial\s+r|semipartial|spearman|kendall|mann[- ]?whitney|wilcoxon|welch|regression|multiple|hierarchical|mixed|multilevel|z\s*=|rosenthal\s+z)\b/i.test(
        ctx,
      )
    ) {
      continue;
    }

    if (Math.abs(r.val) > 1 + r.halfUlp + 0.005) {
      const key = `t-r-bound:${df}:${t.raw}:${r.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-tdr-${findings.length + 1}`,
          detector: "psych_effect_t_to_d_r",
          label: `Effect-size correlation |r| exceeds 1.0`,
          severity: "CRITICAL",
          excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 200),
          reported: `t(${df}) = ${t.raw}, r = ${r.raw}`,
          computed: `|r| = |t| / √(t² + df) = ${Math.abs(computeRFromT(t.val, df)).toFixed(3)} ≤ 1`,
          explanation: `Effect-size correlation r = t / √(t² + df) is strictly bounded in [−1, 1]; reported r = ${r.raw} is impossible.`,
          assumption: "Applies to bivariate correlation / t-to-r conversions.",
        });
      }
      continue;
    }

    const tAbsLo = Math.max(0, Math.abs(t.val) - t.halfUlp);
    const tAbsHi = Math.abs(t.val) + t.halfUlp;
    const rLo = tAbsLo / Math.sqrt(tAbsLo * tAbsLo + df);
    const rHi = tAbsHi / Math.sqrt(tAbsHi * tAbsHi + df);
    const rExact = Math.abs(computeRFromT(t.val, df));
    const r2Exact = (t.val * t.val) / (t.val * t.val + df);
    const absRep = Math.abs(r.val);
    const tol = r.halfUlp + 0.03;

    const matchesR = absRep + r.halfUlp >= rLo - tol && absRep - r.halfUlp <= rHi + tol;
    const matchesR2 = !isCorrForm && Math.abs(absRep - r2Exact) <= tol;
    if (!matchesR && !matchesR2) {
      const key = `t-r:${df}:${t.raw}:${r.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-tdr-${findings.length + 1}`,
          detector: "psych_effect_t_to_d_r",
          label: `Effect size r contradicts t(df) / √(t² + df)`,
          severity: Math.abs(absRep - rExact) > 0.12 ? "CRITICAL" : "HIGH",
          excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 200),
          reported: `t(${df}) = ${t.raw}, r = ${r.raw}`,
          computed: `|r| = |t| / √(t² + df) = ${rExact.toFixed(3)}`,
          explanation: `From t(${df}) = ${t.raw}, the exact conversion |r| = |t| / √(t² + df) yields ${rExact.toFixed(3)}, contradicting reported r = ${r.raw}.`,
          assumption: "Applies to bivariate Pearson correlation t-tests and Rosenthal/Field t-to-r conversions.",
        });
      }
    }
  }

  const tables = getSharedTables(shared);
  for (const tbl of tables) {
    const tCol = tbl.headers.findIndex((h) => /^t(?:\s*-?\s*(?:stat|val(?:ue)?)?)?$/i.test(h));
    const dfCol = tbl.headers.findIndex((h) => isDfHeader(h));
    const dzCol = tbl.headers.findIndex((h) =>
      /^(?:cohen['’]?s?\s*)?d\s*_?\s*z(?:\s*[[(][^)\]]*[\])])?$/i.test(h),
    );
    const dCol = tbl.headers.findIndex((h) => isCohenDHeader(h));
    const fullCtx = `${tbl.context} ${tbl.headers.join(" ")}`;

    if (tCol !== -1 && dfCol !== -1 && dzCol !== -1) {
      if (!/\b(?:welch|mixed|lmm|ancova|adjusted|wilcoxon|robust)\b/i.test(fullCtx)) {
        for (const row of tbl.rows) {
          if (row.cells.length !== tbl.headers.length) continue;
          const rowLabel = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
          const t = parseLeadingNum(row.cells[tCol] ?? "");
          const df = parseLeadingNum(row.cells[dfCol] ?? "");
          const dz = parseLeadingNum(row.cells[dzCol] ?? "");
          if (!t || !df || !dz || !Number.isInteger(df.val) || df.val < 2 || Math.abs(dz.val) > 25) {
            continue;
          }
          const n = df.val + 1;
          const dzExact = Math.abs(t.val) / Math.sqrt(n);
          const dzLo = Math.max(0, Math.abs(t.val) - t.halfUlp) / Math.sqrt(n);
          const dzHi = (Math.abs(t.val) + t.halfUlp) / Math.sqrt(n);
          const absRep = Math.abs(dz.val);
          const tol = dz.halfUlp + Math.max(0.025, 0.03 * dzExact);
          if (absRep + dz.halfUlp < dzLo - tol || absRep - dz.halfUlp > dzHi + tol) {
            const key = `tbl-t-dz:${rowLabel}:${df.val}:${t.raw}:${dz.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-tdr-${findings.length + 1}`,
                detector: "psych_effect_t_to_d_r",
                label: `Tabular paired Cohen's dz contradicts t / √(df + 1) (${rowLabel})`,
                severity: Math.abs(absRep - dzExact) > 0.12 ? "CRITICAL" : "HIGH",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 200),
                reported: `t = ${t.raw}, df = ${df.val}, dz = ${dz.raw}`,
                computed: `|dz| = |t| / √(df + 1) = ${dzExact.toFixed(3)}`,
                explanation: `On row "${rowLabel}", t(${df.val}) = ${t.raw} gives |dz| = |t| / √${n} = ${dzExact.toFixed(3)}, contradicting reported dz = ${dz.raw}.`,
                assumption: "Applies to paired-samples t-test tables reporting Cohen's dz.",
              });
            }
          }
        }
      }
    }

    if (
      tCol !== -1 &&
      dfCol !== -1 &&
      dCol !== -1 &&
      /\bindependent(?:[- ]samples)?\s+t[- ]?test\b/i.test(fullCtx) &&
      !/\b(?:paired|within|repeated|welch|satterthwaite|glass|ancova|adjusted|mixed|lmm|d_?av|d_?rm)\b/i.test(
        fullCtx,
      )
    ) {
      for (const row of tbl.rows) {
        if (row.cells.length !== tbl.headers.length) continue;
        const rowLabel = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
        const t = parseLeadingNum(row.cells[tCol] ?? "");
        const df = parseLeadingNum(row.cells[dfCol] ?? "");
        const d = parseLeadingNum(row.cells[dCol] ?? "");
        if (!t || !df || !d || !Number.isInteger(df.val) || df.val < 4 || Math.abs(d.val) > 25) {
          continue;
        }
        const j = computeHedgesJ(df.val);
        const minIndepD = (2 * Math.max(0, Math.abs(t.val) - t.halfUlp)) / Math.sqrt(df.val + 2);
        const lowerBound = minIndepD * j;
        const absRep = Math.abs(d.val);
        const tol = d.halfUlp + Math.max(0.03, 0.03 * lowerBound);
        if (absRep + d.halfUlp < lowerBound - tol) {
          const key = `tbl-indep-d-lb:${rowLabel}:${df.val}:${t.raw}:${d.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-tdr-${findings.length + 1}`,
              detector: "psych_effect_t_to_d_r",
              label: `Independent Cohen's |d| falls below mathematical minimum 2|t|/√(df + 2) (${rowLabel})`,
              severity: lowerBound - absRep > 0.12 ? "CRITICAL" : "HIGH",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 200),
              reported: `t(${df.val}) = ${t.raw}, Cohen's d = ${d.raw}`,
              computed: `|d| ≥ 2|t| / √(df + 2) = ${minIndepD.toFixed(3)} (even with Hedges' J: ≥ ${lowerBound.toFixed(3)})`,
              explanation: `For any independent-samples Student's t-test with n₁ + n₂ = df + 2 = ${df.val + 2}, AM-GM guarantees √(1/n₁ + 1/n₂) ≥ 2/√(df + 2), so |d| cannot be smaller than ${minIndepD.toFixed(3)} (reported ${d.raw}).`,
              assumption: "Applies to equal-variance independent-samples Student's t-tests (df = n₁ + n₂ − 2).",
            });
          }
        }
      }
    }
  }

  return findings;
}

const PLS_CONTEXT_RE =
  /\b(?:pls[- ]?sem|smartpls|warppls|partial\s+least\s+squares|structural\s+model\s+path|inner\s+model|q\s*²|q2|htmt|fornell[- ]?larcker)\b/i;

const EFA_CONTEXT_RE =
  /\b(?:factor\s+loadings?|factor\s+structure|exploratory\s+factor|\befa\b|\bcfa\b|principal\s+component|eigenvalue|oblimin|varimax|promax|communalit)/i;

function scanEffectF2R2Impl(shared: SharedWave14Context): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = shared.norm;
  if (!norm.includes("\t") && !/f\s*(?:²|2|\^2)\s*=/i.test(norm)) return findings;
  const docIsPls = PLS_CONTEXT_RE.test(norm);

  const negF2Re = /\bCohen['’]?s?\s*f\s*(?:²|2|\^2)\s*=\s*(-\s*(?:\d+(?:\.\d+)?|\.\d+))/gi;
  for (const m of norm.matchAll(negF2Re)) {
    const f2 = parseNum((m[1] ?? "").replace(/\s+/g, ""));
    if (!f2 || f2.val >= -0.005) continue;
    const key = `f2-neg:${f2.raw}`;
    if (!seen.has(key)) {
      seen.add(key);
      findings.push({
        id: `psych-f2-${findings.length + 1}`,
        detector: "psych_effect_f2_r2",
        label: `Negative Cohen's f² effect size`,
        severity: "CRITICAL",
        excerpt: m[0].slice(0, 180),
        reported: `f² = ${f2.raw}`,
        computed: `f² = R² / (1 − R²) ≥ 0`,
        explanation: `Cohen's f² is a ratio of non-negative variance proportions and cannot be negative; reported f² = ${f2.raw}.`,
        assumption: "Applies to Cohen's f² effect size in regression or ANOVA.",
      });
    }
  }

  const proseR2F2Re =
    /\bR\s*(?:²|2|\^2)\s*=\s*(\.?\d+(?:\.\d+)?)(?:\s*%)?\s*[,;(]\s*(?:[^.;\n]{0,45}?)?(?:Cohen['’]?s?\s*)?f\s*(?:²|2|\^2)\s*=\s*([−–—-]?(?:\d+(?:\.\d+)?|\.\d+))|\bCohen['’]?s?\s*f\s*(?:²|2|\^2)\s*=\s*([−–—-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[,;(]\s*(?:[^.;\n]{0,45}?)?\bR\s*(?:²|2|\^2)\s*=\s*(\.?\d+(?:\.\d+)?)(?:\s*%)?/gi;

  for (const m of norm.matchAll(proseR2F2Re)) {
    const idx = m.index ?? 0;
    const before6 = norm.slice(Math.max(0, idx - 6), idx);
    if (/[Δ∆]|delta\s*$/i.test(before6)) continue;
    const r2First = m[1] !== undefined;
    if (!r2First && /[Δ∆]\s*R\s*(?:²|2|\^2)/i.test(m[0])) continue;
    const r2 = parseNum(r2First ? (m[1] ?? "") : (m[4] ?? ""));
    const f2 = parseNum(r2First ? (m[2] ?? "") : (m[3] ?? ""));
    if (!r2 || !f2) continue;
    const ctx = lineWindowAt(norm, idx, m[0].length, 220, 180);
    if (docIsPls || PLS_CONTEXT_RE.test(ctx)) continue;
    if (
      /\b(?:adjusted\s+r|adj\.?\s*r|delta\s*r|r\s*(?:²|2)\s*change|change\s+in\s+r|incremental|local\s+f|partial\s+f|step\s*[2-9]|block\s*[2-9]|model\s*[2-9]|small|medium|large|benchmark|convention|threshold|cutoff|cut-off|rule\s+of\s+thumb|respectively|versus|vs\.?|range|ranging|adding)\b/i.test(
        ctx,
      ) ||
      /[Δ∆]\s*R/i.test(ctx)
    ) {
      continue;
    }

    const r2Val = r2.val > 1 && r2.val < 100 && /%/.test(m[0]) ? r2.val / 100 : r2.val;
    const r2Half = r2.val > 1 && r2.val < 100 && /%/.test(m[0]) ? r2.halfUlp / 100 : r2.halfUlp;
    if (r2Val <= 0 || r2Val >= 0.99 || f2.val < 0) continue;

    const r2Lo = Math.max(0, r2Val - r2Half);
    const r2Hi = Math.min(0.999, r2Val + r2Half);
    const f2Lo = computeCohenF2FromR2(r2Lo);
    const f2Hi = computeCohenF2FromR2(r2Hi);
    const f2Exact = computeCohenF2FromR2(r2Val);
    const tol = Math.max(f2.halfUlp, 0.025, 0.03 * f2Exact);

    if (f2.val + f2.halfUlp < f2Lo - tol || f2.val - f2.halfUlp > f2Hi + tol) {
      const key = `prose-r2-f2:${r2.raw}:${f2.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-f2-${findings.length + 1}`,
          detector: "psych_effect_f2_r2",
          label: `Cohen's f² contradicts R² / (1 − R²)`,
          severity: Math.abs(f2.val - f2Exact) > 0.1 ? "CRITICAL" : "HIGH",
          excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 200),
          reported: `R² = ${r2.raw}, f² = ${f2.raw}`,
          computed: `f² = R² / (1 − R²) = ${f2Exact.toFixed(3)}`,
          explanation: `For overall model variance explained R² = ${r2Val.toFixed(Math.max(r2.decimals, 3))}, Cohen's f² = R² / (1 − R²) = ${f2Exact.toFixed(3)}, contradicting reported f² = ${f2.raw}.`,
          assumption: "Applies to overall regression / ANOVA Cohen's f² = R² / (1 − R²) (single-predictor local PLS-SEM f² and incremental Δf² are handled separately).",
        });
      }
    }
  }

  const tables = getSharedTables(shared);

  for (const tbl of tables) {
    const fullCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    if (docIsPls || PLS_CONTEXT_RE.test(fullCtx) || EFA_CONTEXT_RE.test(fullCtx)) continue;
    if (tbl.headers.some((h) => /^F\s*1$|^F\s*3$/i.test(h))) continue;

    const r2Col = tbl.headers.findIndex((h) => /^(?:r\s*²|r\s*2|r\s*\^\s*2|r\s*square)$/i.test(h));
    const dr2Col = tbl.headers.findIndex((h) =>
      /^(?:[Δ∆]\s*r\s*²|[Δ∆]\s*r\s*2|delta\s*r\s*²|delta\s*r\s*2|r\s*²\s*change|r\s*2\s*change)$/i.test(
        h,
      ),
    );
    const f2Col = tbl.headers.findIndex(
      (h) =>
        /^(?:cohen['’]?s?\s*f\s*(?:²|2|\^2)|[Δ∆]\s*f\s*(?:²|2|\^2)|f\s*square)$/i.test(h) ||
        /^(?:f\s*²|f\s*2|f\s*\^\s*2)$/.test(h),
    );
    if (f2Col === -1) continue;

    const hasPathArrowRow = tbl.rows.some((r) => /->|→/.test(r.cells[0] ?? ""));
    if (hasPathArrowRow) continue;

    const r2IsPct = r2Col !== -1 ? isPercentColumn(tbl.headers[r2Col] ?? "", tbl.rows, r2Col) : false;
    const dr2IsPct = dr2Col !== -1 ? isPercentColumn(tbl.headers[dr2Col] ?? "", tbl.rows, dr2Col) : false;
    const hasPredictorHeader = tbl.headers.some((h) =>
      /^(?:predictor|variable|path|relationship|hypothesis|β|beta|t|b)$/i.test(h),
    );

    for (const row of tbl.rows) {
      if (row.cells.length !== tbl.headers.length) continue;
      const rowLabel = row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`;
      const f2 = parseLeadingNum(row.cells[f2Col] ?? "");
      if (!f2 || f2.isPercent) continue;

      if (f2.val < -0.005) {
        const key = `tbl-f2-neg:${rowLabel}:${f2.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-f2-${findings.length + 1}`,
            detector: "psych_effect_f2_r2",
            label: `Negative Cohen's f² in table (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 200),
            reported: `f² = ${f2.raw}`,
            computed: `f² ≥ 0`,
            explanation: `Cohen's f² cannot be negative; reported f² = ${f2.raw} on row "${rowLabel}".`,
            assumption: "Applies to Cohen's f² columns in regression tables.",
          });
        }
        continue;
      }

      if (r2Col !== -1 && dr2Col !== -1) {
        const r2Raw = parseLeadingNum(row.cells[r2Col] ?? "");
        const dr2Raw = parseLeadingNum(row.cells[dr2Col] ?? "");
        if (!r2Raw || !dr2Raw) continue;
        const r2Scale = r2IsPct || r2Raw.isPercent ? 100 : 1;
        const dr2Scale = dr2IsPct || dr2Raw.isPercent ? 100 : 1;
        const r2 = r2Raw.val / r2Scale;
        const dr2 = dr2Raw.val / dr2Scale;
        const hr2 = r2Raw.halfUlp / r2Scale;
        const hdr2 = dr2Raw.halfUlp / dr2Scale;
        if (r2 <= 0 || r2 >= 0.99 || dr2 < 0 || dr2 > r2 + 0.01) continue;

        const r2Lo = Math.max(0, r2 - hr2);
        const r2Hi = Math.min(0.999, r2 + hr2);
        const dr2Lo = Math.max(0, dr2 - hdr2);
        const dr2Hi = Math.min(r2Hi, dr2 + hdr2);

        const localLo = dr2Lo / (1 - r2Lo);
        const localHi = dr2Hi / (1 - r2Hi);
        const localMid = dr2 / (1 - r2);
        const globalLo = computeCohenF2FromR2(r2Lo);
        const globalHi = computeCohenF2FromR2(r2Hi);
        const globalMid = computeCohenF2FromR2(r2);

        const localTol = Math.max(f2.halfUlp, 0.02, 0.03 * localMid);
        const globalTol = Math.max(f2.halfUlp, 0.02, 0.03 * globalMid);
        const matchesLocal = f2.val + f2.halfUlp >= localLo - localTol && f2.val - f2.halfUlp <= localHi + localTol;
        const matchesGlobal = f2.val + f2.halfUlp >= globalLo - globalTol && f2.val - f2.halfUlp <= globalHi + globalTol;

        if (!matchesLocal && !matchesGlobal) {
          const key = `tbl-hier-f2:${rowLabel}:${r2Raw.raw}:${dr2Raw.raw}:${f2.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-f2-${findings.length + 1}`,
              detector: "psych_effect_f2_r2",
              label: `Hierarchical Cohen's f² contradicts ΔR² / (1 − R²) (${rowLabel})`,
              severity: Math.abs(f2.val - localMid) > 0.08 ? "CRITICAL" : "HIGH",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 200),
              reported: `R² = ${r2Raw.raw}, ΔR² = ${dr2Raw.raw}, f² = ${f2.raw}`,
              computed: `Local Δf² = ΔR²/(1 − R²) = ${localMid.toFixed(3)} (overall f² = ${globalMid.toFixed(3)})`,
              explanation: `From full-model R² = ${r2.toFixed(3)} and ΔR² = ${dr2.toFixed(3)}, hierarchical Cohen's f² = ΔR²/(1 − R²) = ${localMid.toFixed(3)} (and overall f² = ${globalMid.toFixed(3)}), contradicting reported f² = ${f2.raw}.`,
              assumption: "Applies to hierarchical multiple regression tables reporting R², ΔR², and Cohen's f².",
            });
          }
        }
      } else if (r2Col !== -1 && !hasPredictorHeader) {
        const r2Raw = parseLeadingNum(row.cells[r2Col] ?? "");
        if (!r2Raw) continue;
        const r2Scale = r2IsPct || r2Raw.isPercent ? 100 : 1;
        const r2 = r2Raw.val / r2Scale;
        const hr2 = r2Raw.halfUlp / r2Scale;
        if (r2 <= 0 || r2 >= 0.99) continue;
        const f2Lo = computeCohenF2FromR2(Math.max(0, r2 - hr2));
        const f2Hi = computeCohenF2FromR2(Math.min(0.999, r2 + hr2));
        const f2Exact = computeCohenF2FromR2(r2);
        const tol = Math.max(f2.halfUlp, 0.025, 0.03 * f2Exact);
        if (f2.val + f2.halfUlp < f2Lo - tol || f2.val - f2.halfUlp > f2Hi + tol) {
          const key = `tbl-r2-f2:${rowLabel}:${r2Raw.raw}:${f2.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-f2-${findings.length + 1}`,
              detector: "psych_effect_f2_r2",
              label: `Model Cohen's f² contradicts R² / (1 − R²) (${rowLabel})`,
              severity: Math.abs(f2.val - f2Exact) > 0.1 ? "CRITICAL" : "HIGH",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 200),
              reported: `R² = ${r2Raw.raw}, f² = ${f2.raw}`,
              computed: `f² = R² / (1 − R²) = ${f2Exact.toFixed(3)}`,
              explanation: `For model R² = ${r2.toFixed(3)}, Cohen's f² = R² / (1 − R²) = ${f2Exact.toFixed(3)}, contradicting reported f² = ${f2.raw}.`,
              assumption: "Applies to model-level regression summary tables reporting overall R² and Cohen's f².",
            });
          }
        }
      }
    }
  }

  return findings;
}

function scanAnovaEffectOrderImpl(shared: SharedWave14Context): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = shared.norm;
  if (!norm.includes("\t") && !/\b(?:eta[-\u2010-\u2014 ]?squared|omega[-\u2010-\u2014 ]?squared)\b|[ηω]/i.test(norm)) {
    return findings;
  }

  const inlineBoundRe =
    /(?<![A-Za-z0-9_])(partial\s*(?:η\s*²|η\s*2|eta[- ]?squared)|η\s*_?\s*p\s*(?:²|2|\^2)|η\s*(?:²|2)\s*_?\s*p|η\s*²|eta[- ]?squared|partial\s*(?:ω\s*²|ω\s*2|omega[- ]?squared)|ω\s*_?\s*p\s*(?:²|2|\^2)|ω\s*²|omega[- ]?squared)\s*=\s*([−–—-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?/gi;

  for (const m of norm.matchAll(inlineBoundRe)) {
    if (m[3]) continue;
    const sym = m[1] ?? "η²";
    const num = parseNum(m[2] ?? "");
    if (!num) continue;
    const isOmega = /ω|omega/i.test(sym);
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 80), Math.min(norm.length, idx + m[0].length + 80));
    if (/\b(?:percent|%)\b/i.test(ctx)) continue;

    if (num.val > 1 + num.halfUlp + 0.005 || (!isOmega && num.val < -num.halfUlp - 0.005)) {
      const key = `anova-inline-bound:${sym}:${num.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-anova-${findings.length + 1}`,
          detector: "psych_anova_effect_order",
          label: `Impossible ANOVA effect size ${sym} outside [0, 1]`,
          severity: "CRITICAL",
          excerpt: m[0].slice(0, 180),
          reported: `${sym} = ${num.raw}`,
          computed: isOmega ? `${sym} ≤ 1.0` : `${sym} ∈ [0, 1]`,
          explanation: `ANOVA variance-accounted-for effect size ${sym} cannot ${num.val > 1 ? "exceed 1.0" : "be negative"}; reported ${sym} = ${num.raw}.`,
          assumption: "Applies to proportion-scale (non-percentage) η², partial ηp², and ω².",
        });
      }
    }
  }

  const inlinePairRe =
    /(?<![A-Za-z0-9_])(?:η\s*²|η\s*2|eta[- ]?squared)\s*=\s*(\.?\d+(?:\.\d+)?)\s*[,;(]\s*(?:partial\s*(?:η\s*²|η\s*2|eta[- ]?squared)|η\s*_?\s*p\s*(?:²|2|\^2)|η\s*(?:²|2)\s*_?\s*p)\s*=\s*(\.?\d+(?:\.\d+)?)|(?<![A-Za-z0-9_])(?:partial\s*(?:η\s*²|η\s*2|eta[- ]?squared)|η\s*_?\s*p\s*(?:²|2|\^2)|η\s*(?:²|2)\s*_?\s*p)\s*=\s*(\.?\d+(?:\.\d+)?)\s*[,;(]\s*(?:η\s*²|η\s*2|eta[- ]?squared)\s*=\s*(\.?\d+(?:\.\d+)?)/gi;

  for (const m of norm.matchAll(inlinePairRe)) {
    const eta = parseNum(m[1] ?? m[4] ?? "");
    const peta = parseNum(m[2] ?? m[3] ?? "");
    if (!eta || !peta) continue;
    if (eta.val > 1 || peta.val > 1 || eta.val < 0 || peta.val < 0) continue;
    const tol = eta.halfUlp + peta.halfUlp + 0.015;
    if (eta.val > peta.val + tol) {
      const key = `anova-inline-order:${eta.raw}:${peta.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-anova-${findings.length + 1}`,
          detector: "psych_anova_effect_order",
          label: `ANOVA η² exceeds partial ηp² for the same effect`,
          severity: eta.val - peta.val > 0.05 ? "CRITICAL" : "HIGH",
          excerpt: m[0].slice(0, 180),
          reported: `η² = ${eta.raw}, ηp² = ${peta.raw}`,
          computed: `η² = SS_effect / SS_total ≤ SS_effect / (SS_effect + SS_error) = ηp²`,
          explanation: `For any ANOVA effect, classical η² cannot exceed partial ηp² (${peta.raw}); reported η² = ${eta.raw} violates η² ≤ ηp².`,
          assumption: "Applies when η² and partial ηp² refer to the same ANOVA effect.",
        });
      }
    }
  }

  const tables = getSharedTables(shared);

  for (const tbl of tables) {
    const etaCol = tbl.headers.findIndex((h) => isEta2Header(h));
    const pEtaCol = tbl.headers.findIndex((h) => isPartialEta2Header(h));
    const omCol = tbl.headers.findIndex((h) => isOmega2Header(h));
    const pOmCol = tbl.headers.findIndex((h) => isPartialOmega2Header(h));
    const ssCol = tbl.headers.findIndex((h) => isSsHeader(h));
    const fCol = tbl.headers.findIndex((h) => isFStatHeader(h));

    if (etaCol === -1 && pEtaCol === -1 && omCol === -1 && pOmCol === -1) continue;

    const etaIsPct = etaCol !== -1 ? isPercentColumn(tbl.headers[etaCol] ?? "", tbl.rows, etaCol) : false;
    const pEtaIsPct = pEtaCol !== -1 ? isPercentColumn(tbl.headers[pEtaCol] ?? "", tbl.rows, pEtaCol) : false;
    const omIsPct = omCol !== -1 ? isPercentColumn(tbl.headers[omCol] ?? "", tbl.rows, omCol) : false;
    const pOmIsPct = pOmCol !== -1 ? isPercentColumn(tbl.headers[pOmCol] ?? "", tbl.rows, pOmCol) : false;

    const readProp = (cell: string, isPctCol: boolean): NumVal | null => {
      const n = parseLeadingNum(cell);
      if (!n) return null;
      if (isPctCol || n.isPercent) {
        return {
          val: n.val / 100,
          raw: n.raw,
          decimals: n.decimals + 2,
          halfUlp: n.halfUlp / 100,
          isPercent: true,
        };
      }
      return n;
    };

    const parsedRows = tbl.rows
      .filter((r) => r.cells.length === tbl.headers.length)
      .map((r) => {
        const label = r.cells[0] || r.cells[1] || `Row ${r.lineIdx - tbl.headerIdx}`;
        const sourceText = `${r.cells[0] ?? ""} ${r.cells[1] ?? ""}`.trim();
        const ss = ssCol !== -1 ? parseLeadingNum(r.cells[ssCol] ?? "") : null;
        const f = fCol !== -1 ? parseLeadingNum(r.cells[fCol] ?? "") : null;
        const eta = etaCol !== -1 ? readProp(r.cells[etaCol] ?? "", etaIsPct) : null;
        const pEta = pEtaCol !== -1 ? readProp(r.cells[pEtaCol] ?? "", pEtaIsPct) : null;
        const om = omCol !== -1 ? readProp(r.cells[omCol] ?? "", omIsPct) : null;
        const pOm = pOmCol !== -1 ? readProp(r.cells[pOmCol] ?? "", pOmIsPct) : null;
        const isTotal = /\b(?:corrected\s+)?total\b/i.test(sourceText);
        const isError = /\b(?:error|residual|within(?:[- ]?groups?)?)\b/i.test(sourceText);
        const isModelOrIntercept = /\b(?:corrected\s+model|model|intercept|constant)\b/i.test(sourceText);
        return { r, label, ss, f, eta, pEta, om, pOm, isTotal, isError, isModelOrIntercept };
      });

    for (const row of parsedRows) {
      const checks: Array<{ name: string; num: NumVal | null; allowNeg: boolean }> = [
        { name: "η²", num: row.eta, allowNeg: false },
        { name: "ηp²", num: row.pEta, allowNeg: false },
        { name: "ω²", num: row.om, allowNeg: true },
        { name: "ωp²", num: row.pOm, allowNeg: true },
      ];
      for (const c of checks) {
        if (!c.num) continue;
        if (c.num.val > 1 + c.num.halfUlp + 0.005 || (!c.allowNeg && c.num.val < -c.num.halfUlp - 0.005)) {
          const key = `tbl-anova-bound:${row.label}:${c.name}:${c.num.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-anova-${findings.length + 1}`,
              detector: "psych_anova_effect_order",
              label: `Impossible tabular ANOVA ${c.name} outside [0, 1] (${row.label})`,
              severity: "CRITICAL",
              excerpt: row.r.line.replace(/\s+/g, " ").trim().slice(0, 200),
              reported: `${c.name} = ${c.num.raw}${c.num.isPercent ? "%" : ""}`,
              computed: c.allowNeg ? `${c.name} ≤ 1` : `${c.name} ∈ [0, 1]`,
              explanation: `ANOVA effect size ${c.name} cannot ${c.num.val > 1 ? "exceed 1.0 (100%)" : "be negative"}; reported ${c.num.raw} on row "${row.label}".`,
              assumption: "Applies to ANOVA variance-accounted-for effect size columns.",
            });
          }
        }
      }

      if (row.eta && row.pEta && row.eta.val <= 1 && row.pEta.val <= 1) {
        const tol = row.eta.halfUlp + row.pEta.halfUlp + 0.015;
        if (row.eta.val > row.pEta.val + tol) {
          const key = `tbl-eta-peta:${row.label}:${row.eta.raw}:${row.pEta.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-anova-${findings.length + 1}`,
              detector: "psych_anova_effect_order",
              label: `Tabular ANOVA η² exceeds partial ηp² (${row.label})`,
              severity: row.eta.val - row.pEta.val > 0.05 ? "CRITICAL" : "HIGH",
              excerpt: row.r.line.replace(/\s+/g, " ").trim().slice(0, 200),
              reported: `η² = ${row.eta.raw}, ηp² = ${row.pEta.raw}`,
              computed: `η² ≤ ηp² always for the same ANOVA effect`,
              explanation: `On row "${row.label}", reported η² (${row.eta.raw}) strictly exceeds partial ηp² (${row.pEta.raw}), violating the algebraic bound η² ≤ ηp².`,
              assumption: "Applies when η² and partial ηp² summarize the same ANOVA effect.",
            });
          }
        }
      }

      if (row.om && row.eta && row.om.val <= 1 && row.eta.val <= 1 && (!row.f || row.f.val >= 1)) {
        const tol = row.om.halfUlp + row.eta.halfUlp + 0.015;
        if (row.om.val > row.eta.val + tol) {
          const key = `tbl-om-eta:${row.label}:${row.om.raw}:${row.eta.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-anova-${findings.length + 1}`,
              detector: "psych_anova_effect_order",
              label: `Tabular ANOVA ω² exceeds η² (${row.label})`,
              severity: row.om.val - row.eta.val > 0.05 ? "CRITICAL" : "HIGH",
              excerpt: row.r.line.replace(/\s+/g, " ").trim().slice(0, 200),
              reported: `ω² = ${row.om.raw}, η² = ${row.eta.raw}`,
              computed: `ω² ≤ η² always`,
              explanation: `Because omega-squared subtracts error variance (df_effect·MS_error) from the numerator and adds MS_error to the denominator, ω² (${row.om.raw}) cannot exceed η² (${row.eta.raw}) on row "${row.label}".`,
              assumption: "Applies when ω² and η² summarize the same ANOVA effect.",
            });
          }
        }
      }

      if (row.om && row.pEta && row.om.val <= 1 && row.pEta.val <= 1 && (!row.f || row.f.val >= 1)) {
        const tol = row.om.halfUlp + row.pEta.halfUlp + 0.015;
        if (row.om.val > row.pEta.val + tol) {
          const key = `tbl-om-peta:${row.label}:${row.om.raw}:${row.pEta.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-anova-${findings.length + 1}`,
              detector: "psych_anova_effect_order",
              label: `Tabular ANOVA ω² exceeds partial ηp² (${row.label})`,
              severity: row.om.val - row.pEta.val > 0.05 ? "CRITICAL" : "HIGH",
              excerpt: row.r.line.replace(/\s+/g, " ").trim().slice(0, 200),
              reported: `ω² = ${row.om.raw}, ηp² = ${row.pEta.raw}`,
              computed: `ω² ≤ η² ≤ ηp² always`,
              explanation: `For any ANOVA effect with F ≥ 1, ω² ≤ η² ≤ ηp²; reported ω² (${row.om.raw}) strictly exceeds partial ηp² (${row.pEta.raw}) on row "${row.label}".`,
              assumption: "Applies when ω² and partial ηp² summarize the same ANOVA effect.",
            });
          }
        }
      }

      if (row.pOm && row.pEta && row.pOm.val <= 1 && row.pEta.val <= 1) {
        const tol = row.pOm.halfUlp + row.pEta.halfUlp + 0.015;
        if (row.pOm.val > row.pEta.val + tol) {
          const key = `tbl-pom-peta:${row.label}:${row.pOm.raw}:${row.pEta.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-anova-${findings.length + 1}`,
              detector: "psych_anova_effect_order",
              label: `Tabular ANOVA partial ωp² exceeds partial ηp² (${row.label})`,
              severity: row.pOm.val - row.pEta.val > 0.05 ? "CRITICAL" : "HIGH",
              excerpt: row.r.line.replace(/\s+/g, " ").trim().slice(0, 200),
              reported: `ωp² = ${row.pOm.raw}, ηp² = ${row.pEta.raw}`,
              computed: `ωp² ≤ ηp² always`,
              explanation: `Partial omega-squared ωp² (${row.pOm.raw}) is a bias-corrected lower bound on partial eta-squared ηp² (${row.pEta.raw}) and cannot exceed it on row "${row.label}".`,
              assumption: "Applies when partial ωp² and partial ηp² summarize the same ANOVA effect.",
            });
          }
        }
      }
    }

    const totalRows = parsedRows.filter((r) => r.isTotal && r.ss && r.ss.val > 0);
    const errorRows = parsedRows.filter((r) => r.isError && r.ss && r.ss.val > 0);
    const totalSs = totalRows.length === 1 ? totalRows[0]?.ss ?? null : null;
    const errorSs = errorRows.length === 1 ? errorRows[0]?.ss ?? null : null;
    const tblCtxLower = `${tbl.context} ${tbl.headers.join(" ")}`;
    const hasMultiDvHeader =
      tbl.headers.some((h) => /\b(?:dependent\s+variable|outcome|parameter)\b/i.test(h)) ||
      (tbl.headers[0] === "" && /\bsource\b/i.test(tbl.headers[1] ?? ""));
    const isRepeatedAnova =
      /\b(?:repeated[- ]?measures|within[- ]?subject|sphericity|greenhouse[- ]?geisser|huynh[- ]?feldt)\b/i.test(
        tblCtxLower,
      );

    if (ssCol !== -1 && pEtaCol !== -1 && errorSs && !hasMultiDvHeader && !isRepeatedAnova) {
      const effectRows = parsedRows.filter(
        (r) =>
          !r.isTotal &&
          !r.isError &&
          !r.isModelOrIntercept &&
          !/\b(?:contrast|linear|quadratic|cubic|trend)\b/i.test(r.label) &&
          r.ss &&
          r.ss.val > 2 * r.ss.halfUlp &&
          r.pEta &&
          r.pEta.val >= 0 &&
          r.pEta.val <= 1,
      );
      for (const row of effectRows) {
        if (!row.ss || !row.pEta) continue;
        const exactPartial = row.ss.val / (row.ss.val + errorSs.val);
        const exactTotal = totalSs ? computeEta2FromSS(row.ss.val, totalSs.val) : Number.NaN;
        const tol = row.pEta.halfUlp + 0.025;
        const matchesPartial = Math.abs(row.pEta.val - exactPartial) <= tol;
        const matchesTotal = Number.isFinite(exactTotal) && Math.abs(row.pEta.val - exactTotal) <= tol;
        if (!matchesPartial && !matchesTotal) {
          const key = `tbl-ss-peta:${row.label}:${row.ss.raw}:${errorSs.raw}:${row.pEta.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-anova-${findings.length + 1}`,
              detector: "psych_anova_effect_order",
              label: `Tabular ANOVA partial ηp² contradicts SS_effect / (SS_effect + SS_error) (${row.label})`,
              severity: Math.abs(row.pEta.val - exactPartial) > 0.08 ? "CRITICAL" : "HIGH",
              excerpt: row.r.line.replace(/\s+/g, " ").trim().slice(0, 200),
              reported: `SS_effect = ${row.ss.raw}, SS_error = ${errorSs.raw}, ηp² = ${row.pEta.raw}`,
              computed: `ηp² = SS_effect / (SS_effect + SS_error) = ${exactPartial.toFixed(3)}`,
              explanation: `From SS_effect = ${row.ss.raw} and SS_error = ${errorSs.raw}, partial ηp² = ${exactPartial.toFixed(3)}, contradicting reported ηp² = ${row.pEta.raw}.`,
              assumption: "Applies to fixed-effects ANOVA tables with a single Error/Residual Sum of Squares row.",
            });
          }
        }
      }
    }

    if (ssCol !== -1 && etaCol !== -1 && totalSs) {
      const effectRows = parsedRows.filter(
        (r) => !r.isTotal && !r.isError && !r.isModelOrIntercept && r.ss && r.eta && r.eta.val >= 0 && r.eta.val <= 1,
      );
      const allMatchPartial =
        errorSs !== null &&
        effectRows.length >= 2 &&
        effectRows.every((r) => {
          const pe = (r.ss?.val ?? 0) / ((r.ss?.val ?? 0) + errorSs.val);
          return Math.abs((r.eta?.val ?? 0) - pe) <= 0.025;
        });

      if (!allMatchPartial) {
        for (const row of effectRows) {
          if (!row.ss || !row.eta || row.ss.val < 0) continue;
          const exactEta = computeEta2FromSS(row.ss.val, totalSs.val);
          const exactPartial = errorSs ? row.ss.val / (row.ss.val + errorSs.val) : Number.NaN;
          const tol = row.eta.halfUlp + 0.025;
          const matchesTotal = Math.abs(row.eta.val - exactEta) <= tol;
          const matchesPartial = Number.isFinite(exactPartial) && Math.abs(row.eta.val - exactPartial) <= tol;
          if (!matchesTotal && !matchesPartial) {
            const key = `tbl-ss-eta:${row.label}:${row.ss.raw}:${totalSs.raw}:${row.eta.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-anova-${findings.length + 1}`,
                detector: "psych_anova_effect_order",
                label: `Tabular ANOVA η² contradicts SS_effect / SS_total (${row.label})`,
                severity: Math.abs(row.eta.val - exactEta) > 0.08 ? "CRITICAL" : "HIGH",
                excerpt: row.r.line.replace(/\s+/g, " ").trim().slice(0, 200),
                reported: `SS = ${row.ss.raw}, SS_total = ${totalSs.raw}, η² = ${row.eta.raw}`,
                computed: `η² = SS / SS_total = ${exactEta.toFixed(3)}${Number.isFinite(exactPartial) ? ` (partial ηp² = ${exactPartial.toFixed(3)})` : ""}`,
                explanation: `Dividing SS_effect (${row.ss.raw}) by SS_total (${totalSs.raw}) gives η² = ${exactEta.toFixed(3)}${Number.isFinite(exactPartial) ? ` (and partial ηp² = ${exactPartial.toFixed(3)})` : ""}, contradicting reported η² = ${row.eta.raw}.`,
                assumption: "Applies to ANOVA tables reporting Sum of Squares (SS), Total SS, and η².",
              });
            }
          }
        }
      }
    }

    if (
      etaCol !== -1 &&
      pEtaCol === -1 &&
      !/\b(?:type\s*iii|unbalanced|ancova|covariate|repeated|within[- ]?subject|mixed)\b/i.test(
        `${tbl.context} ${tbl.headers.join(" ")}`,
      )
    ) {
      const effectRows = parsedRows.filter(
        (r) => !r.isTotal && !r.isError && !r.isModelOrIntercept && r.eta && r.eta.val >= 0 && r.eta.val <= 1,
      );
      const ssConsistent =
        totalSs !== null &&
        effectRows.length >= 2 &&
        effectRows.every((r) => r.ss !== null) &&
        Math.abs(
          effectRows.reduce((s, r) => s + (r.ss?.val ?? 0), 0) + (errorSs?.val ?? 0) - totalSs.val,
        ) <=
          0.02 * totalSs.val;

      if (ssConsistent) {
        const sumEta = effectRows.reduce((s, r) => s + (r.eta?.val ?? 0), 0);
        const sumSlack = effectRows.reduce((s, r) => s + (r.eta?.halfUlp ?? 0), 0) + 0.03;
        if (sumEta > 1 + sumSlack) {
          const key = `tbl-sum-eta:${tbl.headerIdx}:${sumEta.toFixed(3)}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-anova-${findings.length + 1}`,
              detector: "psych_anova_effect_order",
              label: `Orthogonal ANOVA η² column sums above 1.0 (${sumEta.toFixed(3)})`,
              severity: "HIGH",
              excerpt: tbl.rows[0]?.line.replace(/\s+/g, " ").trim().slice(0, 200) ?? "",
              reported: `Ση² = ${sumEta.toFixed(3)} across ${effectRows.length} orthogonal effects`,
              computed: `Ση² ≤ 1.0 when ΣSS_effect + SS_error = SS_total`,
              explanation: `Because the printed sums of squares partition SS_total (${totalSs?.raw}), the classical η² values across those ${effectRows.length} effects cannot sum to ${sumEta.toFixed(3)} > 1.0.`,
              assumption: "Applies to orthogonal ANOVA tables whose effect SS plus error SS equals SS_total.",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanEffectDHedgesG(text: string): AdvancedFinding[] {
  return scanEffectDHedgesGImpl({ norm: normalizeText(text) });
}

export function scanEffectTToDR(text: string): AdvancedFinding[] {
  return scanEffectTToDRImpl({ norm: normalizeText(text) });
}

export function scanEffectF2R2(text: string): AdvancedFinding[] {
  return scanEffectF2R2Impl({ norm: normalizeText(text) });
}

export function scanAnovaEffectOrder(text: string): AdvancedFinding[] {
  return scanAnovaEffectOrderImpl({ norm: normalizeText(text) });
}

export function scanPsychometricsWave14Effects(text: string): AdvancedFinding[] {
  if (!text || text.length < 20 || !WAVE14_DOC_GUARD_RE.test(text)) return [];
  const shared: SharedWave14Context = { norm: normalizeText(text) };
  return [
    ...scanEffectDHedgesGImpl(shared),
    ...scanEffectTToDRImpl(shared),
    ...scanEffectF2R2Impl(shared),
    ...scanAnovaEffectOrderImpl(shared),
  ];
}
