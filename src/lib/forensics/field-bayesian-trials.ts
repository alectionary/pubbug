import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
  isSci: boolean;
}

interface IntervalVal {
  lo: NumVal;
  hi: NumVal;
}

interface CountPctVal {
  count: NumVal | null;
  pct: NumVal | null;
}

interface ParsedTable {
  headerIdx: number;
  dataStartIdx: number;
  headers: string[];
  rawHeaders: string[];
  context: string;
  rows: Array<{ lineIdx: number; line: string; cells: string[] }>;
}

const SUPERSCRIPT_MAP: Record<string, string> = {
  "⁰": "0",
  "¹": "1",
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
  "⁻": "-",
  "⁺": "+",
};

function normalizeSuperscripts(raw: string): string {
  return raw.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]/g, (ch) => SUPERSCRIPT_MAP[ch] ?? ch);
}

function normalizeText(text: string): string {
  return text
    .replace(/[\u00a0\u2009\u202f\u2007]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-")
    .replace(/[\u2010\u2011]/g, "-");
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function cleanHdr(raw: string): string {
  return raw
    .replace(/\u2013|\u2014|\u2212/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function normalizeThousands(raw: string): string {
  return raw.replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
}

function parseNum(raw: string): NumVal | null {
  const trimmed = normalizeThousands(
    raw
      .trim()
      .replace(/[−–—]/g, "-")
      .replace(/^-\s+(?=\d|\.\d)/, "-")
      .replace(/\u00b7/g, "."),
  );
  if (!trimmed || /^[<>≤≥~≈]/.test(trimmed)) return null;

  const sciMulM = trimmed.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:×|x|\*)\s*10\s*\^?\s*([+-]?[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺\d]+)(?:\s*[*†‡a-c]+)?$/i,
  );
  if (sciMulM?.[1] && sciMulM[2]) {
    const mantStr = sciMulM[1].replace(/^\+/, "");
    const expStr = normalizeSuperscripts(sciMulM[2]);
    const mant = Number(mantStr);
    const exp = Number(expStr);
    if (Number.isFinite(mant) && Number.isInteger(exp) && Math.abs(exp) <= 300) {
      const val = mant * Math.pow(10, exp);
      if (!Number.isFinite(val)) return null;
      const dot = mantStr.indexOf(".");
      const decimals = dot === -1 ? 0 : mantStr.length - dot - 1;
      return {
        val,
        raw: `${mantStr}e${exp}`,
        decimals,
        halfUlp: 0.5 * Math.pow(10, exp - decimals),
        isPercent: false,
        isSci: true,
      };
    }
  }

  const sciEM = trimmed.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))e([+-]?\d+)(?:\s*[*†‡a-c]+)?$/i,
  );
  if (sciEM?.[1] && sciEM[2]) {
    const mantStr = sciEM[1].replace(/^\+/, "");
    const exp = Number(sciEM[2]);
    const mant = Number(mantStr);
    if (Number.isFinite(mant) && Number.isInteger(exp) && Math.abs(exp) <= 300) {
      const val = mant * Math.pow(10, exp);
      if (!Number.isFinite(val)) return null;
      const dot = mantStr.indexOf(".");
      const decimals = dot === -1 ? 0 : mantStr.length - dot - 1;
      return {
        val,
        raw: `${mantStr}e${exp}`,
        decimals,
        halfUlp: 0.5 * Math.pow(10, exp - decimals),
        isPercent: false,
        isSci: true,
      };
    }
  }

  const m = trimmed.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡a-c]+)?$/);
  if (!m?.[1]) return null;
  const numStr = m[1].replace(/^\+/, "");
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
    isSci: false,
  };
}

function parseLeadingNum(raw: string): NumVal | null {
  const direct = parseNum(raw);
  if (direct) return direct;
  const trimmed = normalizeThousands(
    raw
      .trim()
      .replace(/[−–—]/g, "-")
      .replace(/^-\s+(?=\d|\.\d)/, "-")
      .replace(/\u00b7/g, "."),
  );
  if (!trimmed || /^[<>≤≥~≈]/.test(trimmed)) return null;
  const sciLead = trimmed.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+|\s*(?:×|x|\*)\s*10\s*\^?\s*[+-]?[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺\d]+))(?:\s*[*†‡]+)?\s*(?:±|\+\/-|[[(,;])/i,
  );
  if (sciLead?.[1]) {
    const n = parseNum(sciLead[1]);
    if (n) return n;
  }
  const m = trimmed.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡]+)?\s*(?:±|\+\/-|[[(,;])/,
  );
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function parseNumAllowUnitSuffix(raw: string): NumVal | null {
  const direct = parseLeadingNum(raw);
  if (direct) return direct;
  const cleaned = normalizeThousands(
    raw
      .trim()
      .replace(/[−–—]/g, "-")
      .replace(/^-\s+(?=\d|\.\d)/, "-")
      .replace(/\u00b7/g, "."),
  );
  if (!cleaned || /^[<>≤≥~≈]/.test(cleaned)) return null;
  const m = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:months?|mos?|mo\b|weeks?|wks?|wk\b|days?|years?|yrs?|yr\b|mg\s*\/\s*d[lL]|mmol\s*\/\s*[lL]|mEq\s*\/\s*[lL]|mm\s*Hg|kcal|kJ|cal|g\b|kg\b|lbs?\b|cm\b|m\b|in\b|kg\s*\/\s*m[²2])(?:\s|$|[[(,;])/i,
  );
  if (!m?.[1]) return null;
  return parseNum(m[1]);
}

function parseEstAndSe(raw: string): { est: NumVal; se: NumVal } | null {
  const cleaned = normalizeThousands(
    raw
      .trim()
      .replace(/[−–—]/g, "-")
      .replace(/\u00b7/g, "."),
  );
  const pmM = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:±|\+\/-)\s*(\d+(?:\.\d+)?|\.\d+)$/,
  );
  if (pmM?.[1] && pmM[2]) {
    const est = parseNum(pmM[1]);
    const se = parseNum(pmM[2]);
    if (est && se) return { est, se };
  }
  const parenM = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*\(\s*(\d+(?:\.\d+)?|\.\d+)\s*\)$/,
  );
  if (parenM?.[1] && parenM[2]) {
    const est = parseNum(parenM[1]);
    const se = parseNum(parenM[2]);
    if (est && se) return { est, se };
  }
  return null;
}

function parseInterval(raw: string): IntervalVal | null {
  const cleaned = normalizeThousands(
    raw
      .trim()
      .replace(/\u00b7/g, ".")
      .replace(/([−–—-])\s+(?=\d|\.\d)/g, "-"),
  );
  if (/(?:∞|\binf\b|\bnr\b|\bna\b|\bne\b|not\s+reached|not\s+estimable|[<>≤≥])/i.test(cleaned)) {
    return null;
  }
  const bracketed = cleaned.match(
    /[[(]\s*(?:\d{2,3}\s*%\s*(?:cr[iI]|hdi|hpd|ci|eti|ui|credible\s+interval)\s*[:=]?\s*)?([+-]?[−–—-]?(?:\d+(?:\.\d+)?|\.\d+))\s*%?\s*(?:,|;|\s+to\s+|\s*[–—]\s*|(?<=\d)\s*-\s*(?=[+-]?[−–—-]?(?:\d|\.\d)))\s*([+-]?[−–—-]?(?:\d+(?:\.\d+)?|\.\d+))\s*%?\s*[\])]/i,
  );
  if (bracketed?.[1] && bracketed[2]) {
    const lo = parseNum(bracketed[1]);
    const hi = parseNum(bracketed[2]);
    if (lo && hi) return { lo, hi };
  }
  const bare = cleaned.match(
    /^([+-]?[−–—-]?(?:\d+(?:\.\d+)?|\.\d+))\s*%?\s*(?:,|;|\s+to\s+|\s*[–—]\s*|(?<=\d)\s*-\s*(?=[+-]?[−–—-]?(?:\d|\.\d)))\s*([+-]?[−–—-]?(?:\d+(?:\.\d+)?|\.\d+))\s*%?$/i,
  );
  if (bare?.[1] && bare[2]) {
    const lo = parseNum(bare[1]);
    const hi = parseNum(bare[2]);
    if (lo && hi) return { lo, hi };
  }
  return null;
}

function parseCountPct(raw: string, headerIsPct: boolean, headerIsCountOnly: boolean): CountPctVal {
  const trimmed = raw.trim();
  if (!trimmed || /^[-–—.]+$/.test(trimmed) || /^(?:na|n\/a|nr|ne)$/i.test(trimmed)) {
    return { count: null, pct: null };
  }
  const nParenPct = trimmed.match(
    /^(\d+(?:,\d{3})*)\s*\(\s*(\d+(?:\.\d+)?|\.\d+)\s*%?\s*\)(?:\s*[*†‡a-c]+)?$/,
  );
  if (nParenPct?.[1] && nParenPct[2]) {
    const count = parseNum(nParenPct[1]);
    const pct = parseNum(`${nParenPct[2]}%`);
    if (count && pct && pct.val <= 105) {
      return { count, pct };
    }
  }
  const pctParenN = trimmed.match(
    /^(\d+(?:\.\d+)?|\.\d+)\s*%\s*\(\s*(?:n\s*=\s*)?(\d+(?:,\d{3})*)(?:\s*\/\s*\d+(?:,\d{3})*)?\s*\)$/i,
  );
  if (pctParenN?.[1] && pctParenN[2]) {
    const pct = parseNum(`${pctParenN[1]}%`);
    const count = parseNum(pctParenN[2]);
    if (count && pct && pct.val <= 105) {
      return { count, pct };
    }
  }
  const slashN = trimmed.match(
    /^(\d+(?:,\d{3})*)\s*\/\s*\d+(?:,\d{3})*(?:\s*\(\s*(?:(\d+(?:\.\d+)?)\s*%?|[-–—−]+)\s*\))?(?:\s*[*†‡a-c,]+)?$/,
  );
  if (slashN?.[1]) {
    const count = parseNum(slashN[1]);
    const pct = slashN[2] ? parseNum(`${slashN[2]}%`) : null;
    return { count, pct };
  }
  const single = parseLeadingNum(trimmed);
  if (!single || single.val < 0) return { count: null, pct: null };
  if (single.isPercent || (headerIsPct && !headerIsCountOnly)) {
    return { count: null, pct: { ...single, isPercent: true } };
  }
  if (headerIsCountOnly || (Number.isInteger(single.val) && !headerIsPct)) {
    return { count: single, pct: null };
  }
  return { count: null, pct: single };
}

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 60);
  const end = Math.min(text.length, idx + len + 90);
  return text.slice(start, end).replace(/\s+/g, " ").trim().slice(0, 220);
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
    const rawHdr1 = stripTrailingEmpty(line.replace(/\r$/, "").split("\t").map((c) => c.trim()));
    const nonEmpty1 = rawHdr1.filter(Boolean);
    if (nonEmpty1.length < 2) {
      i++;
      continue;
    }

    let combinedHeaders = rawHdr1;
    let dataStart = i + 1;
    const nextLine = lines[i + 1] ?? "";
    if (nextLine.includes("\t")) {
      const rawHdr2 = stripTrailingEmpty(nextLine.replace(/\r$/, "").split("\t").map((c) => c.trim()));
      const nonEmpty2 = rawHdr2.filter(Boolean);
      const numeric2 = nonEmpty2.filter((c) => parseLeadingNum(c) !== null).length;
      const hasSubHdrCue =
        nonEmpty2.length >= 2 &&
        numeric2 === 0 &&
        /\b(?:bf10|bf01|bf|ln|log|odds|prob|pmp|rhat|r-hat|ess|mcse|sd|se|mean|median|cri|hdi|hpd|lower|upper|waic|looic|elpd|dic|pd|cr|pr|sd|pd|orr|dcr|cbr|pfs|os|any\s+grade|all\s+grade|grade\s*[≥>=]?3|grade\s*3|total|tc|ldl|hdl|tg|sbp|dbp|map|na|cl|hco3|ag|kcal|carb|protein|fat|bmi|weight|height|estimate)\b/i.test(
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
    while (r < Math.min(lines.length, dataStart + 200)) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = stripTrailingEmpty(rl.replace(/\r$/, "").split("\t").map((c) => c.trim()));
      if (cells.some(Boolean)) {
        rows.push({ lineIdx: r, line: rl, cells });
      }
      r++;
    }

    if (rows.length > 0 && combinedHeaders.length >= 2) {
      const ctxLines: string[] = [];
      for (let k = i; k >= Math.max(0, i - 5); k--) {
        const cl = (lines[k] ?? "").trim();
        if (k < i && (!cl || (k < i - 1 && (lines[k] ?? "").includes("\t")))) break;
        ctxLines.unshift(cl);
      }
      tables.push({
        headerIdx: i,
        dataStartIdx: dataStart,
        headers: combinedHeaders.map(cleanHdr),
        rawHeaders: combinedHeaders,
        context: ctxLines.join(" "),
        rows,
      });
    }
    i = Math.max(i + 1, r);
  }
  return tables;
}

export function computeBfReciprocal(bf: number): number {
  if (!Number.isFinite(bf) || bf <= 0) return Number.NaN;
  return 1 / bf;
}

export function computeLogBf(bf: number, mode: "ln" | "log10" | "2ln"): number {
  if (!Number.isFinite(bf) || bf <= 0) return Number.NaN;
  if (mode === "ln") return Math.log(bf);
  if (mode === "log10") return Math.log10(bf);
  return 2 * Math.log(bf);
}

export function computePosteriorOdds(priorOdds: number, bf: number): number {
  if (!Number.isFinite(priorOdds) || !Number.isFinite(bf) || priorOdds < 0 || bf < 0) {
    return Number.NaN;
  }
  return priorOdds * bf;
}

export function computePosteriorProbFromOdds(odds: number): number {
  if (!Number.isFinite(odds) || odds < 0) return Number.NaN;
  return odds / (1 + odds);
}

export function computeOddsFromProb(prob: number): number {
  if (!Number.isFinite(prob) || prob < 0 || prob >= 1) return Number.NaN;
  return prob / (1 - prob);
}

export function computeMcse(sd: number, ess: number): number {
  if (!Number.isFinite(sd) || !Number.isFinite(ess) || sd < 0 || ess <= 0) return Number.NaN;
  return sd / Math.sqrt(ess);
}

export function computeIcFromElpd(elpd: number): number {
  if (!Number.isFinite(elpd)) return Number.NaN;
  return -2 * elpd;
}

export function computeIcSeFromElpdSe(elpdSe: number): number {
  if (!Number.isFinite(elpdSe) || elpdSe < 0) return Number.NaN;
  return 2 * elpdSe;
}

export function computeDic(dBar: number, pD: number): number {
  if (!Number.isFinite(dBar) || !Number.isFinite(pD)) return Number.NaN;
  return dBar + pD;
}

export function computeRecistOrr(cr: number, pr: number): number {
  if (!Number.isFinite(cr) || !Number.isFinite(pr) || cr < 0 || pr < 0) return Number.NaN;
  return cr + pr;
}

export function computeRecistDcr(cr: number, pr: number, sd: number): number {
  if (!Number.isFinite(cr) || !Number.isFinite(pr) || !Number.isFinite(sd) || cr < 0 || pr < 0 || sd < 0) {
    return Number.NaN;
  }
  return cr + pr + sd;
}

export function computeFriedewaldLdlMgDl(tc: number, hdl: number, tg: number): number {
  if (
    !Number.isFinite(tc) ||
    !Number.isFinite(hdl) ||
    !Number.isFinite(tg) ||
    tc <= 0 ||
    hdl < 0 ||
    tg < 0 ||
    tg >= 400
  ) {
    return Number.NaN;
  }
  return tc - hdl - tg / 5;
}

export function computeFriedewaldLdlMmolL(tc: number, hdl: number, tg: number): number {
  if (
    !Number.isFinite(tc) ||
    !Number.isFinite(hdl) ||
    !Number.isFinite(tg) ||
    tc <= 0 ||
    hdl < 0 ||
    tg < 0 ||
    tg >= 4.52
  ) {
    return Number.NaN;
  }
  return tc - hdl - tg / 2.2;
}

export function computeMap(sbp: number, dbp: number): number {
  if (!Number.isFinite(sbp) || !Number.isFinite(dbp) || sbp <= 0 || dbp <= 0 || sbp < dbp) {
    return Number.NaN;
  }
  return dbp + (sbp - dbp) / 3;
}

export function computeAnionGap(na: number, cl: number, hco3: number): number {
  if (!Number.isFinite(na) || !Number.isFinite(cl) || !Number.isFinite(hco3)) return Number.NaN;
  return na - (cl + hco3);
}

export function computeAtwaterKcal(carbG: number, proteinG: number, fatG: number, alcoholG = 0): number {
  if (
    !Number.isFinite(carbG) ||
    !Number.isFinite(proteinG) ||
    !Number.isFinite(fatG) ||
    !Number.isFinite(alcoholG) ||
    carbG < 0 ||
    proteinG < 0 ||
    fatG < 0 ||
    alcoholG < 0
  ) {
    return Number.NaN;
  }
  return 4 * carbG + 4 * proteinG + 9 * fatG + 7 * alcoholG;
}

export function computeBmi(weightKg: number, heightM: number): number {
  if (!Number.isFinite(weightKg) || !Number.isFinite(heightM) || weightKg <= 0 || heightM <= 0) {
    return Number.NaN;
  }
  return weightKg / (heightM * heightM);
}

function intervalsOverlap(aLo: number, aHi: number, bLo: number, bHi: number, eps = 0): boolean {
  return aHi + eps >= bLo && bHi + eps >= aLo;
}

export function scanBayesFactorOdds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:bf\s*_?\s*(?:10|01|m)|bf₁₀|bf₀₁|bayes\s+factor|posterior\s+odds|prior\s+odds|posterior\s+model\s+prob|\bpmp\b|p\s*\(\s*m\s*\||p\s*\(\s*h[01]\s*\|)/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const checkReciprocity = (bf10: NumVal, bf01: NumVal, rowLabel: string, excerpt: string) => {
    if (bf10.val < 0 || bf01.val < 0) return;
    const lo1 = Math.max(0, bf10.val - bf10.halfUlp);
    const hi1 = bf10.val + bf10.halfUlp;
    const lo2 = Math.max(0, bf01.val - bf01.halfUlp);
    const hi2 = bf01.val + bf01.halfUlp;
    const prodLo = lo1 * lo2;
    const prodHi = hi1 * hi2;
    const relSlack = 0.025;
    if (1 < prodLo * (1 - relSlack) - 1e-6 || 1 > prodHi * (1 + relSlack) + 1e-6) {
      const prod = bf10.val * bf01.val;
      const expected01 = bf10.val > 0 ? computeBfReciprocal(bf10.val) : Number.NaN;
      const ratio = prod > 0 ? Math.max(prod, 1 / prod) : Infinity;
      const key = `bf-recip:${rowLabel}:${bf10.raw}:${bf01.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `bayes-bf-${findings.length + 1}`,
          detector: "bayes_factor_odds",
          label: `Bayes factor reciprocity violated: BF10 × BF01 ≠ 1 (${rowLabel})`,
          severity: ratio >= 1.35 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 200),
          reported: `BF10 = ${bf10.raw}, BF01 = ${bf01.raw} (product = ${prod.toFixed(4)})`,
          computed: Number.isFinite(expected01)
            ? `BF01 = 1 / BF10 = ${expected01.toPrecision(4)} (rounding product interval [${prodLo.toFixed(4)}, ${prodHi.toFixed(4)}])`
            : "BF10 × BF01 = 1 always",
          explanation: `By definition BF01 = 1 / BF10 so BF10 × BF01 must equal 1; even across ±0.5 ULP rounding intervals, the product lies in [${prodLo.toFixed(4)}, ${prodHi.toFixed(4)}], excluding 1.`,
          assumption: "Applies when BF10 and BF01 compare the same pair of hypotheses/models on the linear (non-log) Bayes factor scale.",
          proof: buildVerifiedProof("reciprocal", [bf10.val], bf01.raw),
        });
      }
    }
  };

  const checkLogBf = (
    bf: NumVal,
    logVal: NumVal,
    mode: "ln" | "log10" | "2ln" | "ambig",
    bfTag: string,
    logTag: string,
    rowLabel: string,
    excerpt: string,
  ) => {
    if (bf.val <= 0) return;
    const bfLo = Math.max(1e-15, bf.val - bf.halfUlp);
    const bfHi = bf.val + bf.halfUlp;
    const repLo = logVal.val - logVal.halfUlp;
    const repHi = logVal.val + logVal.halfUlp;

    const testMode = (m: "ln" | "log10" | "2ln"): { ok: boolean; exp: number; lo: number; hi: number } => {
      const exp = computeLogBf(bf.val, m);
      const lo = computeLogBf(bfLo, m);
      const hi = computeLogBf(bfHi, m);
      const slack = 0.025 + 0.015 * Math.abs(exp);
      return { ok: intervalsOverlap(lo, hi, repLo, repHi, slack), exp, lo, hi };
    };

    if (mode === "ambig") {
      const rLn = testMode("ln");
      const r10 = testMode("log10");
      const r2Ln = testMode("2ln");
      const rNegLn = intervalsOverlap(-rLn.hi, -rLn.lo, repLo, repHi, 0.025 + 0.015 * Math.abs(rLn.exp));
      const rNeg10 = intervalsOverlap(-r10.hi, -r10.lo, repLo, repHi, 0.025 + 0.015 * Math.abs(r10.exp));
      if (rLn.ok || r10.ok || r2Ln.ok || rNegLn || rNeg10) return;
      const key = `bf-log-ambig:${rowLabel}:${bf.raw}:${logVal.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `bayes-bf-${findings.length + 1}`,
          detector: "bayes_factor_odds",
          label: `Log Bayes factor contradicts ${bfTag} under both ln and log10 (${rowLabel})`,
          severity: "HIGH",
          excerpt: excerpt.slice(0, 200),
          reported: `${bfTag} = ${bf.raw}, ${logTag} = ${logVal.raw}`,
          computed: `ln(${bfTag}) = ${rLn.exp.toFixed(3)}, log10(${bfTag}) = ${r10.exp.toFixed(3)}, 2·ln(${bfTag}) = ${r2Ln.exp.toFixed(3)}`,
          explanation: `Reported ${logTag} = ${logVal.raw} disagrees with ${bfTag} = ${bf.raw} under natural log (${rLn.exp.toFixed(3)}), base-10 log (${r10.exp.toFixed(3)}), and 2·ln (${r2Ln.exp.toFixed(3)}).`,
          assumption: "Applies when linear BF and log-BF summarize the same model comparison.",
        });
      }
      return;
    }

    const res = testMode(mode);
    if (!res.ok) {
      const diff = Math.abs(logVal.val - res.exp);
      const key = `bf-log:${mode}:${rowLabel}:${bf.raw}:${logVal.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        const fnLabel = mode === "ln" ? "ln" : mode === "log10" ? "log10" : "2·ln";
        findings.push({
          id: `bayes-bf-${findings.length + 1}`,
          detector: "bayes_factor_odds",
          label: `${fnLabel}(${bfTag}) contradicts ${bfTag} (${rowLabel})`,
          severity: diff > 0.5 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 200),
          reported: `${bfTag} = ${bf.raw}, ${logTag} = ${logVal.raw}`,
          computed: `${fnLabel}(${bfTag}) = ${res.exp.toFixed(3)} (rounding interval [${res.lo.toFixed(3)}, ${res.hi.toFixed(3)}])`,
          explanation: `From ${bfTag} = ${bf.raw}, ${fnLabel}(${bfTag}) = ${res.exp.toFixed(3)} (interval [${res.lo.toFixed(3)}, ${res.hi.toFixed(3)}]), contradicting reported ${logVal.raw}.`,
          assumption: "Applies when linear BF and log-transformed BF refer to the same hypothesis direction.",
        });
      }
    }
  };

  const checkOddsUpdate = (
    priorOdds: NumVal,
    bf: NumVal,
    postOdds: NumVal,
    bfLabel: string,
    rowLabel: string,
    excerpt: string,
  ) => {
    if (priorOdds.val < 0 || bf.val < 0 || postOdds.val < 0) return;
    const pLo = Math.max(0, priorOdds.val - priorOdds.halfUlp);
    const pHi = priorOdds.val + priorOdds.halfUlp;
    const bLo = Math.max(0, bf.val - bf.halfUlp);
    const bHi = bf.val + bf.halfUlp;
    const expLo = pLo * bLo;
    const expHi = pHi * bHi;
    const expMid = computePosteriorOdds(priorOdds.val, bf.val);
    const repLo = Math.max(0, postOdds.val - postOdds.halfUlp);
    const repHi = postOdds.val + postOdds.halfUlp;
    const slack = Math.max(0.015, 0.025 * expMid);
    if (!intervalsOverlap(expLo, expHi, repLo, repHi, slack)) {
      const ratio = expMid > 0 && postOdds.val > 0 ? Math.max(postOdds.val / expMid, expMid / postOdds.val) : Infinity;
      const key = `bf-odds:${rowLabel}:${priorOdds.raw}:${bf.raw}:${postOdds.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `bayes-bf-${findings.length + 1}`,
          detector: "bayes_factor_odds",
          label: `Posterior odds contradicts prior odds × ${bfLabel} (${rowLabel})`,
          severity: ratio >= 1.35 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 200),
          reported: `Prior odds = ${priorOdds.raw}, ${bfLabel} = ${bf.raw}, Posterior odds = ${postOdds.raw}`,
          computed: `Prior odds × ${bfLabel} = ${expMid.toPrecision(4)} (rounding interval [${expLo.toPrecision(4)}, ${expHi.toPrecision(4)}])`,
          explanation: `By Bayes' theorem in odds form, posterior odds = prior odds × BF = ${priorOdds.raw} × ${bf.raw} = ${expMid.toPrecision(4)}, contradicting reported ${postOdds.raw}.`,
          assumption: "Applies when prior odds, Bayes factor, and posterior odds refer to the same binary hypothesis contrast (or model odds using BF_M).",
        });
      }
    }
  };

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (let ti = 0; ti < tables.length; ti++) {
    const tbl = tables[ti];
    if (!tbl) continue;
    const tblCtx = `${tbl.context} ${tbl.headers.join(" ")}`;

    const bf10Col = tbl.headers.findIndex(
      (h) =>
        /^(?:bf\s*_?\s*(?:10|₁₀|\+0|-0)|bayes\s+factor(?:\s*\(?\s*bf\s*_?\s*10\s*\)?)?)(?:\s*\([^)]*\))?$/i.test(h) &&
        !/\b(?:log|ln|2\s*ln|01|m|incl|error|se|ci|diff)\b/i.test(h),
    );
    const bf01Col = tbl.headers.findIndex(
      (h) =>
        /^(?:bf\s*_?\s*(?:01|₀₁))(?:\s*\([^)]*\))?$/i.test(h) &&
        !/\b(?:log|ln|2\s*ln|10|error|se|ci|diff)\b/i.test(h),
    );
    const bfMCol = tbl.headers.findIndex((h) => /^(?:bf\s*_?\s*m|bfm)(?:\s*\([^)]*\))?$/i.test(h));

    const logBfCols: Array<{ col: number; mode: "ln" | "log10" | "2ln" | "ambig"; dir: "10" | "01" | "ambig" }> = [];
    for (let c = 0; c < tbl.headers.length; c++) {
      const h = tbl.headers[c] ?? "";
      if (/^2\s*[·*×]?\s*(?:ln|log_?e?)\s*\(?\s*bf\s*_?\s*(10|₁₀|01|₀₁)?\s*\)?$/i.test(h)) {
        logBfCols.push({ col: c, mode: "2ln", dir: /01|₀₁/.test(h) ? "01" : /10|₁₀/.test(h) ? "10" : "ambig" });
      } else if (/^(?:ln|log_?e)\s*\(?\s*bf\s*_?\s*(10|₁₀|01|₀₁)?\s*\)?$/i.test(h)) {
        logBfCols.push({ col: c, mode: "ln", dir: /01|₀₁/.test(h) ? "01" : /10|₁₀/.test(h) ? "10" : "ambig" });
      } else if (/^log\s*_?\s*10\s*\(?\s*bf\s*_?\s*(10|₁₀|01|₀₁)?\s*\)?$/i.test(h)) {
        logBfCols.push({ col: c, mode: "log10", dir: /01|₀₁/.test(h) ? "01" : /10|₁₀/.test(h) ? "10" : "ambig" });
      } else if (/^log\s*\(?\s*bf\s*_?\s*(10|₁₀|01|₀₁)?\s*\)?$/i.test(h)) {
        logBfCols.push({ col: c, mode: "ambig", dir: /01|₀₁/.test(h) ? "01" : /10|₁₀/.test(h) ? "10" : "ambig" });
      }
    }

    const priorOddsCol = tbl.headers.findIndex((h) => /^prior\s+odds?(?:\s*\([^)]*\))?$/i.test(h));
    const postOddsCol = tbl.headers.findIndex((h) => /^(?:posterior|post\.?)\s+odds?(?:\s*\([^)]*\))?$/i.test(h));
    const priorProbCol = tbl.headers.findIndex(
      (h) =>
        /^(?:p\s*\(\s*m\s*\)|prior\s+(?:model\s+)?prob(?:ability)?|p\s*\(\s*h[01]\s*\))(?:\s*(?:\(%?\)|%))?$/i.test(h) &&
        !/\b(?:incl|pip|inclusion)\b/i.test(h),
    );
    const postProbCol = tbl.headers.findIndex(
      (h) =>
        /^(?:p\s*\(\s*m\s*\|\s*(?:y|d|data)\s*\)|pmp|posterior\s+(?:model\s+)?prob(?:ability)?|post\.?\s+(?:model\s+)?prob(?:ability)?|p\s*\(\s*h[01]\s*\|\s*(?:y|d|data)\s*\))(?:\s*(?:\(%?\)|%))?$/i.test(
          h,
        ) && !/\b(?:incl|pip|inclusion|direction|superior|pd)\b/i.test(h),
    );

    const hasAnyCol =
      bf10Col !== -1 ||
      bf01Col !== -1 ||
      bfMCol !== -1 ||
      logBfCols.length > 0 ||
      priorOddsCol !== -1 ||
      postOddsCol !== -1 ||
      postProbCol !== -1;
    if (!hasAnyCol) continue;

    const pmpRows: Array<{ label: string; num: NumVal; line: string }> = [];
    const priorProbRows: Array<{ num: NumVal }> = [];
    let pmpTotalRow: { num: NumVal; line: string } | null = null;
    const isPmpPercentHdr = postProbCol !== -1 && /%|percent/i.test(tbl.rawHeaders[postProbCol] ?? "");
    const isPriorPercentHdr = priorProbCol !== -1 && /%|percent/i.test(tbl.rawHeaders[priorProbCol] ?? "");

    for (const row of tbl.rows) {
      if (row.cells.length < 2) continue;
      const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 60);
      const excerpt = row.line.replace(/\s+/g, " ").trim();
      const isTotalRow = /^(?:total|sum)\b/i.test(cleanHdr(rowLabel));

      const bf10 = bf10Col !== -1 ? parseLeadingNum(row.cells[bf10Col] ?? "") : null;
      const bf01 = bf01Col !== -1 ? parseLeadingNum(row.cells[bf01Col] ?? "") : null;
      const bfM = bfMCol !== -1 ? parseLeadingNum(row.cells[bfMCol] ?? "") : null;
      const priorOdds = priorOddsCol !== -1 ? parseLeadingNum(row.cells[priorOddsCol] ?? "") : null;
      const postOdds = postOddsCol !== -1 ? parseLeadingNum(row.cells[postOddsCol] ?? "") : null;
      const priorProb = priorProbCol !== -1 ? parseLeadingNum(row.cells[priorProbCol] ?? "") : null;
      const postProb = postProbCol !== -1 ? parseLeadingNum(row.cells[postProbCol] ?? "") : null;

      if (!isTotalRow) {
        if (bf10 && bf10.val < -bf10.halfUlp - 1e-6) {
          const key = `bf-neg:${ti}:${rowLabel}:10:${bf10.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `bayes-bf-${findings.length + 1}`,
              detector: "bayes_factor_odds",
              label: `Impossible negative Bayes factor BF10 (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: excerpt.slice(0, 200),
              reported: `BF10 = ${bf10.raw}`,
              computed: "BF10 = p(y|M1) / p(y|M0) > 0 always",
              explanation: `A Bayes factor is a ratio of non-negative marginal likelihoods and cannot be negative; reported BF10 = ${bf10.raw} is impossible on the linear scale.`,
              assumption: "Applies to linear (non-log) Bayes factors.",
            });
          }
        }
        if (bf01 && bf01.val < -bf01.halfUlp - 1e-6) {
          const key = `bf-neg:${ti}:${rowLabel}:01:${bf01.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `bayes-bf-${findings.length + 1}`,
              detector: "bayes_factor_odds",
              label: `Impossible negative Bayes factor BF01 (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: excerpt.slice(0, 200),
              reported: `BF01 = ${bf01.raw}`,
              computed: "BF01 = p(y|M0) / p(y|M1) > 0 always",
              explanation: `A Bayes factor is a ratio of non-negative marginal likelihoods and cannot be negative; reported BF01 = ${bf01.raw} is impossible on the linear scale.`,
              assumption: "Applies to linear (non-log) Bayes factors.",
            });
          }
        }

        if (bf10 && bf01 && bf10.val >= 0 && bf01.val >= 0) {
          checkReciprocity(bf10, bf01, rowLabel, excerpt);
        }

        for (const lc of logBfCols) {
          const logBf = parseLeadingNum(row.cells[lc.col] ?? "");
          if (!logBf) continue;
          if ((lc.dir === "10" || lc.dir === "ambig") && bf10 && bf10.val > 0) {
            checkLogBf(
              bf10,
              logBf,
              lc.mode,
              "BF10",
              tbl.rawHeaders[lc.col] ?? "log BF",
              rowLabel,
              excerpt,
            );
          } else if (lc.dir === "01" && bf01 && bf01.val > 0) {
            checkLogBf(
              bf01,
              logBf,
              lc.mode,
              "BF01",
              tbl.rawHeaders[lc.col] ?? "log BF01",
              rowLabel,
              excerpt,
            );
          }
        }

        if (priorOdds && postOdds) {
          const multiModelTable = tbl.rows.length > 2 && priorProbCol !== -1 && bfMCol !== -1;
          const bfForOdds = bfM ?? (!multiModelTable ? bf10 : null);
          const bfLbl = bfM ? "BF_M" : "BF10";
          if (bfForOdds && bfForOdds.val >= 0) {
            checkOddsUpdate(priorOdds, bfForOdds, postOdds, bfLbl, rowLabel, excerpt);
          }
        }

        if (priorProb && postProb && bfM && bfM.val >= 0) {
          const p0Scale = priorProb.isPercent || isPriorPercentHdr || priorProb.val > 1.005 ? 100 : 1;
          const p1Scale = postProb.isPercent || isPmpPercentHdr || postProb.val > 1.005 ? 100 : 1;
          const p0 = priorProb.val / p0Scale;
          const p1 = postProb.val / p1Scale;
          const h0 = priorProb.halfUlp / p0Scale;
          const h1 = postProb.halfUlp / p1Scale;
          if (p0 > 0.005 && p0 < 0.995 && p1 > 0.005 && p1 < 0.995) {
            const prOddsLo = Math.max(0, p0 - h0) / Math.min(1, 1 - Math.max(0, p0 - h0));
            const prOddsHi = Math.min(0.9999, p0 + h0) / Math.max(1e-4, 1 - Math.min(0.9999, p0 + h0));
            const poOddsLo = Math.max(0, p1 - h1) / Math.min(1, 1 - Math.max(0, p1 - h1));
            const poOddsHi = Math.min(0.9999, p1 + h1) / Math.max(1e-4, 1 - Math.min(0.9999, p1 + h1));
            const bLo = Math.max(0, bfM.val - bfM.halfUlp);
            const bHi = bfM.val + bfM.halfUlp;
            const expPoLo = prOddsLo * bLo;
            const expPoHi = prOddsHi * bHi;
            const expMid = computePosteriorOdds(computeOddsFromProb(p0), bfM.val);
            const slack = Math.max(0.02, 0.03 * expMid);
            if (!intervalsOverlap(expPoLo, expPoHi, poOddsLo, poOddsHi, slack)) {
              const expProb = computePosteriorProbFromOdds(expMid);
              const key = `bfm-prob:${ti}:${rowLabel}:${priorProb.raw}:${bfM.raw}:${postProb.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `bayes-bf-${findings.length + 1}`,
                  detector: "bayes_factor_odds",
                  label: `Posterior model probability contradicts P(M) and BF_M (${rowLabel})`,
                  severity: Math.abs(p1 - expProb) >= 0.08 ? "CRITICAL" : "HIGH",
                  excerpt: excerpt.slice(0, 200),
                  reported: `P(M) = ${priorProb.raw}, BF_M = ${bfM.raw}, P(M|y) = ${postProb.raw}`,
                  computed: `Implied P(M|y) = ${expProb.toFixed(4)} (posterior odds = ${expMid.toPrecision(4)})`,
                  explanation: `From prior model probability ${p0.toFixed(4)} and model Bayes factor BF_M = ${bfM.raw}, Bayes' rule implies posterior probability ${expProb.toFixed(4)}, contradicting reported ${p1.toFixed(4)}.`,
                  assumption: "Applies to model-level BF_M updating prior model odds P(M)/(1−P(M)) to posterior model odds P(M|y)/(1−P(M|y)).",
                });
              }
            }
          }
        }
      }

      if (postProb) {
        const isPct = postProb.isPercent || isPmpPercentHdr;
        const maxBound = isPct ? 100 : 1;
        if (postProb.val < -postProb.halfUlp - 0.005 || postProb.val > maxBound + postProb.halfUlp + (isPct ? 0.5 : 0.005)) {
          const key = `pmp-oob:${ti}:${rowLabel}:${postProb.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `bayes-bf-${findings.length + 1}`,
              detector: "bayes_factor_odds",
              label: `Posterior model probability outside [0, ${maxBound}${isPct ? "%" : ""}] (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: excerpt.slice(0, 200),
              reported: `P(M|y) = ${postProb.raw}${isPct ? "%" : ""}`,
              computed: `Probability must lie in [0, ${maxBound}${isPct ? "%" : ""}]`,
              explanation: `Reported posterior model probability ${postProb.raw}${isPct ? "%" : ""} lies strictly outside valid probability bounds.`,
              assumption: "Applies to posterior model probabilities P(M|y).",
            });
          }
        } else if (isTotalRow) {
          pmpTotalRow = { num: postProb, line: excerpt };
        } else {
          pmpRows.push({ label: rowLabel, num: postProb, line: excerpt });
        }
      }

      if (priorProb && !isTotalRow) {
        priorProbRows.push({ num: priorProb });
      }
    }

    if (pmpRows.length >= 2) {
      const anyPct = isPmpPercentHdr || pmpRows.some((r) => r.num.isPercent || r.num.val > 1.005);
      const scale = anyPct ? 100 : 1;
      let sum = 0;
      let halfSum = 0;
      for (const r of pmpRows) {
        const v = r.num.isPercent || anyPct ? r.num.val / scale : r.num.val;
        const h = r.num.isPercent || anyPct ? r.num.halfUlp / scale : r.num.halfUlp;
        sum += v;
        halfSum += h;
      }

      const isTruncated =
        /\b(?:top\s+\d+|best\s+\d+|leading\s+\d+|subset|truncated|showing|only\s+models|p\s*\(\s*m\s*\|\s*y\s*\)\s*>\s*0\.|remaining|etc\.?|selected\s+models)\b/i.test(
          tblCtx,
        ) || pmpRows.some((r) => /^(?:\.\.\.|…|other|others|remaining)/i.test(r.label));

      let priorSumsToOne = false;
      if (priorProbRows.length === pmpRows.length && priorProbRows.length >= 2) {
        const pScale = isPriorPercentHdr || priorProbRows.some((r) => r.num.isPercent || r.num.val > 1.005) ? 100 : 1;
        const pSum = priorProbRows.reduce((s, r) => s + r.num.val / pScale, 0);
        const pHalf = priorProbRows.reduce((s, r) => s + r.num.halfUlp / pScale, 0);
        if (Math.abs(pSum - 1) <= pHalf + 0.02) priorSumsToOne = true;
      }

      const hasExhaustiveCue =
        priorSumsToOne ||
        pmpTotalRow !== null ||
        /\b(?:all\s+(?:candidate\s+)?models|complete\s+model\s+space|exhaustive|two\s+models|null\s+and\s+alternative)\b/i.test(
          tblCtx,
        );

      const exceedsOne = sum - halfSum > 1 + 0.025;
      const belowOne = !isTruncated && hasExhaustiveCue && sum + halfSum < 1 - 0.03;

      if (exceedsOne || belowOne) {
        const key = `pmp-sum:${ti}:${sum.toFixed(3)}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `bayes-bf-${findings.length + 1}`,
            detector: "bayes_factor_odds",
            label: exceedsOne
              ? `Posterior model probabilities sum to ${(sum * scale).toFixed(anyPct ? 1 : 3)}${anyPct ? "%" : ""} (> ${scale}${anyPct ? "%" : ""})`
              : `Exhaustive posterior model probabilities sum to ${(sum * scale).toFixed(anyPct ? 1 : 3)}${anyPct ? "%" : ""} (≠ ${scale}${anyPct ? "%" : ""})`,
            severity: Math.abs(sum - 1) >= 0.08 ? "CRITICAL" : "HIGH",
            excerpt: pmpRows
              .slice(0, 4)
              .map((r) => `${r.label}: ${r.num.raw}`)
              .join(" | ")
              .slice(0, 200),
            reported: `Σ P(M_k | y) = ${(sum * scale).toFixed(anyPct ? 1 : 3)}${anyPct ? "%" : ""} across ${pmpRows.length} models`,
            computed: exceedsOne
              ? `Σ P(M_k | y) ≤ ${scale}${anyPct ? "%" : ""} always (rounding tolerance ±${(halfSum * scale).toFixed(3)})`
              : `Σ P(M_k | y) = ${scale}${anyPct ? "%" : ""} for exhaustive model sets (rounding tolerance ±${(halfSum * scale).toFixed(3)})`,
            explanation: exceedsOne
              ? `Mutually exclusive posterior model probabilities across ${pmpRows.length} models sum to ${(sum * scale).toFixed(anyPct ? 1 : 3)}${anyPct ? "%" : ""}, exceeding ${scale}${anyPct ? "%" : ""} beyond ±0.5 ULP rounding slack.`
              : `Across the exhaustive model set (${pmpRows.length} models), posterior model probabilities sum to ${(sum * scale).toFixed(anyPct ? 1 : 3)}${anyPct ? "%" : ""} rather than ${scale}${anyPct ? "%" : ""}.`,
            assumption: "Applies to mutually exclusive candidate model probabilities P(M_k|y), not predictor inclusion probabilities (PIP).",
          });
        }
      }
    }
  }

  const proseBfRecipRe =
    /\bBF\s*_?\s*(10|₁₀|01|₀₁)\s*(?:=|was|of|:)\s*([+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?)(?:\.\d|[^.;\n]){0,55}?\bBF\s*_?\s*(10|₁₀|01|₀₁)\s*(?:=|was|of|:)\s*([+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/gi;
  for (const m of norm.matchAll(proseBfRecipRe)) {
    const dir1 = /10|₁₀/.test(m[1] ?? "") ? "10" : "01";
    const dir2 = /10|₁₀/.test(m[3] ?? "") ? "10" : "01";
    if (dir1 === dir2) continue;
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 60), Math.min(norm.length, idx + m[0].length + 60));
    if (/\b(?:vs\.?|versus|compared|respectively|model\s+[ab2]|group\s+[ab2]|condition)\b/i.test(ctx)) continue;
    const n1 = parseNum(m[2] ?? "");
    const n2 = parseNum(m[4] ?? "");
    if (!n1 || !n2) continue;
    if (dir1 === "10") checkReciprocity(n1, n2, "inline prose", snippetAt(norm, idx, m[0].length));
    else checkReciprocity(n2, n1, "inline prose", snippetAt(norm, idx, m[0].length));
  }

  const proseLogBfRe =
    /\bBF\s*_?\s*(10|₁₀)\s*(?:=|was|of|:)\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?)(?:\.\d|[^.;\n]){0,65}?(2\s*[·*×]?\s*ln|ln|log_?10)\s*\(?\s*BF\s*_?\s*(?:10|₁₀)?\s*\)?\s*(?:=|was|of|:)\s*([+-]?\d+(?:\.\d+)?)/gi;
  for (const m of norm.matchAll(proseLogBfRe)) {
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 50), Math.min(norm.length, idx + m[0].length + 50));
    if (/\b(?:vs\.?|versus|compared|respectively)\b/i.test(ctx)) continue;
    const bf = parseNum(m[2] ?? "");
    const lv = parseNum(m[4] ?? "");
    if (!bf || !lv) continue;
    const rawOp = (m[3] ?? "").toLowerCase();
    const mode: "ln" | "log10" | "2ln" = rawOp.startsWith("2")
      ? "2ln"
      : rawOp.includes("10")
        ? "log10"
        : "ln";
    checkLogBf(bf, lv, mode, "BF10", m[3] ?? "ln BF10", "inline prose", snippetAt(norm, idx, m[0].length));
  }

  const proseOddsRe =
    /\bprior\s+odds?\s*(?:of|was|=|:)\s*(\d+(?:\.\d+)?)(?:[^.;\n]{0,75}?)\b(?:BF\s*_?\s*(?:10|₁₀|M)?|Bayes\s+factor)\s*(?:of|was|=|:)\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?)(?:[^.;\n]{0,75}?)\bposterior\s+odds?\s*(?:of|was|=|:)\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?)/gi;
  for (const m of norm.matchAll(proseOddsRe)) {
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 50), Math.min(norm.length, idx + m[0].length + 50));
    if (/\b(?:vs\.?|versus|respectively|compared)\b/i.test(ctx)) continue;
    const pr = parseNum(m[1] ?? "");
    const bf = parseNum(m[2] ?? "");
    const po = parseNum(m[3] ?? "");
    if (!pr || !bf || !po) continue;
    checkOddsUpdate(pr, bf, po, "BF", "inline prose", snippetAt(norm, idx, m[0].length));
  }

  const prosePmpOobRe =
    /\b(?:P\s*\(\s*M\s*_?\s*\d*\s*\|\s*(?:y|D|data)\s*\)|P\s*\(\s*H\s*_?\s*1\s*\|\s*(?:y|D|data)\s*\)|posterior\s+model\s+probability)\s*(?:=|was|of|:)\s*([+-]?\d+(?:\.\d+)?)\s*(%?)/gi;
  for (const m of norm.matchAll(prosePmpOobRe)) {
    const num = parseNum(`${m[1] ?? ""}${m[2] ?? ""}`);
    if (!num) continue;
    const maxB = num.isPercent ? 100 : 1;
    if (num.val < -num.halfUlp - 0.005 || num.val > maxB + num.halfUlp + (num.isPercent ? 0.5 : 0.005)) {
      const idx = m.index ?? 0;
      const key = `prose-pmp-oob:${num.raw}:${num.isPercent}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `bayes-bf-${findings.length + 1}`,
          detector: "bayes_factor_odds",
          label: `Posterior model probability outside [0, ${maxB}${num.isPercent ? "%" : ""}] (inline prose)`,
          severity: "CRITICAL",
          excerpt: snippetAt(norm, idx, m[0].length),
          reported: m[0].trim(),
          computed: `Probability must lie in [0, ${maxB}${num.isPercent ? "%" : ""}]`,
          explanation: `Reported posterior model probability ${num.raw}${num.isPercent ? "%" : ""} lies outside valid probability bounds.`,
          assumption: "Applies to posterior model probabilities P(M|y).",
        });
      }
    }
  }

  return findings;
}

const SKEWED_POSITIVE_PARAM_RE =
  /(?:^|[\s_(])(?:sd|sigma|σ|tau|τ|var(?:iance)?|precision|kappa|κ|shape|rate|scale|lambda|λ|gamma|pareto|cauchy|log[- ]?normal|odds\s+ratio|hazard\s+ratio|risk\s+ratio|or|hr|rr|bf|bayes\s+factor|overdispersion|phi|φ|nu|ν)(?:$|[\s_.)])/i;

const SKEWED_CTX_RE =
  /\b(?:skew(?:ed|ness)?|heavy[- ]?tail|pareto|cauchy|log[- ]?normal|zero[- ]?inflat|variance\s+parameter|right[- ]?skew)\b/i;

export function scanBayesMcmcDiagnostics(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:r\s*[-_ ]?hat|r̂|psrf|gelman[- ]?rubin|mcse|se_mean|n_eff|neff|bulk_ess|ess_bulk|ess_mean|\bess\b|credible\s+interval|hdi|hpd|\bcri\b|posterior\s+(?:mean|median|sd)|mcmc|brms|rstan|cmdstan|stan|jags|arviz)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const checkRhat = (rhat: NumVal, rowLabel: string, excerpt: string) => {
    if (rhat.val + rhat.halfUlp < 0.99) {
      const key = `mcmc-rhat:${rowLabel}:${rhat.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `bayes-mcmc-${findings.length + 1}`,
          detector: "bayes_mcmc_diagnostics",
          label: `Impossible Gelman–Rubin R-hat below 0.99 (${rowLabel})`,
          severity: rhat.val < 0.95 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 200),
          reported: `R-hat = ${rhat.raw}`,
          computed: "Split/classic Gelman–Rubin R-hat ≥ √((n−1)/n) ≈ 0.999 for converged MCMC chains (never < 0.99)",
          explanation: `The potential scale reduction factor R-hat = √(Var⁺/W) cannot fall substantially below 1.00 (and never below 0.99 or negative); reported R-hat = ${rhat.raw} is impossible.`,
          assumption: "Applies to Gelman–Rubin / split-R-hat convergence diagnostics (not ΔR-hat or R²).",
        });
      }
    }
  };

  const checkMcse = (
    sd: NumVal,
    ess: NumVal,
    mcse: NumVal,
    isBulkEss: boolean,
    rowLabel: string,
    excerpt: string,
  ) => {
    if (sd.val <= 0) return;
    if (ess.val <= 0) {
      const key = `mcmc-ess-neg:${rowLabel}:${ess.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `bayes-mcmc-${findings.length + 1}`,
          detector: "bayes_mcmc_diagnostics",
          label: `Impossible non-positive ESS (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 200),
          reported: `ESS = ${ess.raw}`,
          computed: "Effective sample size ESS > 0 always",
          explanation: `Reported MCMC effective sample size (${ess.raw}) is non-positive, which is impossible.`,
          assumption: "Applies to MCMC effective sample size (ESS / n_eff).",
        });
      }
      return;
    }
    if (mcse.val < -mcse.halfUlp - 1e-6) {
      const key = `mcmc-mcse-neg:${rowLabel}:${mcse.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `bayes-mcmc-${findings.length + 1}`,
          detector: "bayes_mcmc_diagnostics",
          label: `Impossible negative MCSE (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 200),
          reported: `MCSE = ${mcse.raw}`,
          computed: "MCSE = SD / √ESS ≥ 0 always",
          explanation: `Monte Carlo standard error cannot be negative; reported MCSE = ${mcse.raw} is impossible.`,
          assumption: "Applies to Monte Carlo standard error (MCSE / se_mean).",
        });
      }
      return;
    }
    const sdLo = Math.max(0, sd.val - sd.halfUlp);
    const sdHi = sd.val + sd.halfUlp;
    const essLo = Math.max(1e-6, ess.val - ess.halfUlp);
    const essHi = ess.val + ess.halfUlp;
    const expLo = computeMcse(sdLo, essHi);
    const expHi = computeMcse(sdHi, essLo);
    const expMid = computeMcse(sd.val, ess.val);
    const repLo = Math.max(0, mcse.val - mcse.halfUlp);
    const repHi = mcse.val + mcse.halfUlp;

    const relTol = isBulkEss ? 0.55 : 0.12;
    const minFactor = isBulkEss ? 2.2 : 1.2;
    const slack = Math.max(0.002, relTol * expMid);
    const ratio =
      mcse.val > 0 && expMid > 0 ? Math.max(mcse.val / expMid, expMid / mcse.val) : Infinity;

    if (!intervalsOverlap(expLo, expHi, repLo, repHi, slack) && ratio >= minFactor) {
      const key = `mcmc-mcse:${rowLabel}:${sd.raw}:${ess.raw}:${mcse.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `bayes-mcmc-${findings.length + 1}`,
          detector: "bayes_mcmc_diagnostics",
          label: `MCSE contradicts SD / √ESS (${rowLabel})`,
          severity: ratio >= 2.0 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 200),
          reported: `SD = ${sd.raw}, ESS = ${ess.raw}, MCSE = ${mcse.raw}`,
          computed: `SD / √ESS = ${expMid.toPrecision(4)} (rounding interval [${expLo.toPrecision(4)}, ${expHi.toPrecision(4)}])`,
          explanation: `From posterior SD = ${sd.raw} and ESS = ${ess.raw}, Monte Carlo SE = SD / √ESS = ${expMid.toPrecision(4)}, contradicting reported MCSE = ${mcse.raw} (${ratio.toFixed(2)}× discrepancy).`,
          assumption: "Applies to MCSE of the posterior mean (MCSE_mean = SD / √ESS_mean; wider tolerance applied when only Bulk_ESS is reported).",
        });
      }
    }
  };

  const checkCredibleInterval = (
    est: NumVal | null,
    estKind: "mean" | "median" | "unknown",
    lo: NumVal,
    hi: NumVal,
    ivKind: "cri" | "hdi",
    levelPct: number | null,
    rowLabel: string,
    ctxText: string,
    excerpt: string,
  ) => {
    const invTol = lo.halfUlp + hi.halfUlp;
    if (lo.val - hi.val > invTol + 1e-6) {
      const key = `mcmc-inv:${rowLabel}:${lo.raw}:${hi.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `bayes-mcmc-${findings.length + 1}`,
          detector: "bayes_mcmc_diagnostics",
          label: `Inverted Bayesian credible interval: lower bound exceeds upper bound (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 200),
          reported: `[${lo.raw}, ${hi.raw}]`,
          computed: `Lower bound (${lo.raw}) must be ≤ upper bound (${hi.raw})`,
          explanation: `The reported credible interval [${lo.raw}, ${hi.raw}] has lower bound strictly greater than upper bound.`,
          assumption: "Applies to ordered Bayesian credible intervals (CrI / ETI / HDI / HPD).",
        });
      }
      return;
    }

    if (!est) return;
    const width = hi.val - lo.val;
    if (width <= 0) return;
    const tol = est.halfUlp + Math.max(lo.halfUlp, hi.halfUlp);

    if (estKind === "median" && ivKind === "cri") {
      if (est.val < lo.val - tol - 1e-6 || est.val > hi.val + tol + 1e-6) {
        const key = `mcmc-med-cri:${rowLabel}:${est.raw}:${lo.raw}:${hi.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `bayes-mcmc-${findings.length + 1}`,
            detector: "bayes_mcmc_diagnostics",
            label: `Posterior median lies outside its own equal-tailed CrI (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: excerpt.slice(0, 200),
            reported: `Median = ${est.raw}, CrI [${lo.raw}, ${hi.raw}]`,
            computed: `By quantile monotonicity, q_(α/2) (${lo.raw}) ≤ q_0.50 ≤ q_(1−α/2) (${hi.raw}) always`,
            explanation: `For any equal-tailed credible interval regardless of posterior skewness, the 50th percentile (median) must lie inside [${lo.raw}, ${hi.raw}]; reported ${est.raw} is impossible.`,
            assumption: "Applies to equal-tailed credible intervals (ETI / CrI).",
          });
        }
      }
      return;
    }

    if (levelPct !== null && levelPct < 90) return;
    const isSkewedOrPosBounded =
      SKEWED_POSITIVE_PARAM_RE.test(rowLabel) ||
      SKEWED_CTX_RE.test(ctxText) ||
      (lo.val >= 0 && hi.val > 0 && lo.val <= (ivKind === "hdi" ? 0.15 : 0.02) * hi.val && est.val > hi.val);

    if (ivKind === "hdi" && estKind !== "median") {
      if (isSkewedOrPosBounded) return;
      const hdiSlack = tol + Math.max(0.02, 0.1 * width);
      if (est.val < lo.val - hdiSlack || est.val > hi.val + hdiSlack) {
        const key = `mcmc-mean-hdi:${rowLabel}:${est.raw}:${lo.raw}:${hi.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `bayes-mcmc-${findings.length + 1}`,
            detector: "bayes_mcmc_diagnostics",
            label: `Posterior estimate lies well outside its own HDI (${rowLabel})`,
            severity: "HIGH",
            excerpt: excerpt.slice(0, 200),
            reported: `Estimate = ${est.raw}, HDI [${lo.raw}, ${hi.raw}]`,
            computed: `Expected inside [${lo.raw}, ${hi.raw}] for unconstrained non-skewed parameters`,
            explanation: `Reported posterior estimate (${est.raw}) falls strictly outside its own high-density interval [${lo.raw}, ${hi.raw}] on an unconstrained parameter without heavy-tail cues.`,
            assumption: "Applies to high-coverage (≥90%) HDIs on non-heavily-skewed parameters; right-skewed positive/variance parameters are excluded.",
          });
        }
      }
      return;
    }

    if (isSkewedOrPosBounded) return;
    const meanSlack = tol + Math.max(0.005, 0.02 * width);
    if (est.val < lo.val - meanSlack || est.val > hi.val + meanSlack) {
      const key = `mcmc-est-cri:${rowLabel}:${est.raw}:${lo.raw}:${hi.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `bayes-mcmc-${findings.length + 1}`,
          detector: "bayes_mcmc_diagnostics",
          label: `Posterior ${estKind === "mean" ? "mean" : "estimate"} lies outside its own credible interval (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 200),
          reported: `${estKind === "mean" ? "Mean" : "Estimate"} = ${est.raw}, CrI [${lo.raw}, ${hi.raw}]`,
          computed: `Point estimate expected inside [${lo.raw}, ${hi.raw}]`,
          explanation: `Reported posterior ${estKind === "mean" ? "mean" : "estimate"} (${est.raw}) lies strictly outside its own credible interval [${lo.raw}, ${hi.raw}] beyond ±0.5 ULP rounding slack.`,
          assumption: "Applies to ≥90% credible intervals on non-extreme-tail parameters (positive-bounded / skewed variance and ratio parameters are excluded).",
        });
      }
    }
  };

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (let ti = 0; ti < tables.length; ti++) {
    const tbl = tables[ti];
    if (!tbl) continue;
    const tblCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    const isBayesianTable =
      /\b(?:bayesian|mcmc|stan|brms|jags|r\s*[-_ ]?hat|r̂|psrf|ess|n_eff|neff|mcse|se_mean|posterior|credible|\bcri\b|\bhdi\b|\bhpd\b)\b/i.test(
        tblCtx,
      );

    const rhatCol = tbl.headers.findIndex(
      (h) =>
        /^(?:r\s*[-_ ]?hat|r̂|\^r|psrf|gelman[- ]?rubin(?:\s+r\s*[-_ ]?hat)?|split[- ]?r\s*[-_ ]?hat|max(?:imum)?\s+r\s*[-_ ]?hat)(?:\s*\([^)]*\))?$/i.test(
          h,
        ) && !/\b(?:diff|delta|Δ|r2|r²|r-squared)\b/i.test(h),
    );
    const sdCol = tbl.headers.findIndex((h) =>
      /^(?:sd|s\.d\.|post\.?\s*sd|posterior\s+sd|est\.?\s*error|std\.?\s*dev\.?)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const essMeanCol = tbl.headers.findIndex((h) =>
      /^(?:ess|n\s*_?\s*eff|neff|effective\s+sample\s+size|ess\s*_?\s*mean)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const essBulkCol = tbl.headers.findIndex((h) =>
      /^(?:bulk\s*_?\s*ess|ess\s*_?\s*bulk)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const essCol = essMeanCol !== -1 ? essMeanCol : essBulkCol;
    const essIsBulk = essMeanCol === -1 && essBulkCol !== -1;

    const mcseCol = tbl.headers.findIndex(
      (h) =>
        /^(?:mcse|mcse\s*_?\s*mean|se\s*_?\s*mean|mc\s*error|monte\s+carlo\s+(?:se|standard\s+error))(?:\s*\([^)]*\))?$/i.test(
          h,
        ) && !/\b(?:sd|median|quantile|q\d)\b/i.test(h),
    );

    const medianCol = tbl.headers.findIndex((h) =>
      /^(?:median|post\.?\s*median|posterior\s+median|50%|q50|0\.50?)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const meanCol = tbl.headers.findIndex((h) =>
      /^(?:mean|post\.?\s*mean|posterior\s+mean|estimate|est\.?)(?:\s*\([^)]*\))?$/i.test(h),
    );

    let criCombinedCol = -1;
    let criLoCol = -1;
    let criHiCol = -1;
    let ivKind: "cri" | "hdi" = "cri";
    let ivLevel: number | null = null;

    if (isBayesianTable) {
      for (let c = 0; c < tbl.headers.length; c++) {
        const h = tbl.headers[c] ?? "";
        if (
          /\b(?:cri|eti|hdi|hpd|credible\s+interval|ci)\b/i.test(h) &&
          !/\b(?:lower|upper|l-|u-|min|max|lo|hi|width|2\.5|97\.5|5%|95%)\b/i.test(h)
        ) {
          criCombinedCol = c;
          ivKind = /\b(?:hdi|hpd)\b/i.test(h) ? "hdi" : "cri";
          const lvM = h.match(/\b(\d{2})\s*%/);
          ivLevel = lvM?.[1] ? Number(lvM[1]) : null;
          break;
        }
      }
      criLoCol = tbl.headers.findIndex((h) =>
        /^(?:2\.5%|q2\.5|q0\.025|5%|q5|l-?95%\s*c[ir]?i?|l-?90%\s*c[ir]?i?|lower\s*(?:9[059]%\s*)?(?:cri|hdi|hpd|ci|bound)?|cri\s*low(?:er)?|hdi\s*low(?:er)?|ll)$/i.test(
          h,
        ),
      );
      criHiCol = tbl.headers.findIndex((h) =>
        /^(?:97\.5%|q97\.5|q0\.975|95%|q95|u-?95%\s*c[ir]?i?|u-?90%\s*c[ir]?i?|upper\s*(?:9[059]%\s*)?(?:cri|hdi|hpd|ci|bound)?|cri\s*high|cri\s*upper|hdi\s*high|hdi\s*upper|ul)$/i.test(
          h,
        ),
      );
      if (criLoCol !== -1 && criHiCol !== -1) {
        const pairHdr = `${tbl.headers[criLoCol] ?? ""} ${tbl.headers[criHiCol] ?? ""}`;
        ivKind = /\b(?:hdi|hpd)\b/i.test(pairHdr) ? "hdi" : "cri";
        const lvM = pairHdr.match(/\b(\d{2})\s*%/);
        if (lvM?.[1]) ivLevel = Number(lvM[1]);
        else if (/2\.5%/.test(pairHdr) && /97\.5%/.test(pairHdr)) ivLevel = 95;
        else if (/\b5%/.test(pairHdr) && /\b95%/.test(pairHdr)) ivLevel = 90;
      }
    }

    if (rhatCol === -1 && (sdCol === -1 || essCol === -1 || mcseCol === -1) && criCombinedCol === -1 && (criLoCol === -1 || criHiCol === -1)) {
      continue;
    }

    for (const row of tbl.rows) {
      if (row.cells.length < 2) continue;
      const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 60);
      const excerpt = row.line.replace(/\s+/g, " ").trim();

      if (rhatCol !== -1) {
        const rh = parseLeadingNum(row.cells[rhatCol] ?? "");
        if (rh) checkRhat(rh, rowLabel, excerpt);
      }

      if (sdCol !== -1 && essCol !== -1 && mcseCol !== -1) {
        const sd = parseLeadingNum(row.cells[sdCol] ?? "");
        const ess = parseLeadingNum(row.cells[essCol] ?? "");
        const mcse = parseLeadingNum(row.cells[mcseCol] ?? "");
        if (sd && ess && mcse) {
          checkMcse(sd, ess, mcse, essIsBulk, rowLabel, excerpt);
        }
      }

      if (isBayesianTable) {
        const med = medianCol !== -1 ? parseLeadingNum(row.cells[medianCol] ?? "") : null;
        const mn = meanCol !== -1 ? parseLeadingNum(row.cells[meanCol] ?? "") : null;

        if (criLoCol !== -1 && criHiCol !== -1) {
          const lo = parseLeadingNum(row.cells[criLoCol] ?? "");
          const hi = parseLeadingNum(row.cells[criHiCol] ?? "");
          if (lo && hi) {
            if (med) {
              checkCredibleInterval(med, "median", lo, hi, ivKind, ivLevel, rowLabel, tblCtx, excerpt);
            } else if (mn) {
              checkCredibleInterval(mn, "mean", lo, hi, ivKind, ivLevel, rowLabel, tblCtx, excerpt);
            } else {
              checkCredibleInterval(null, "unknown", lo, hi, ivKind, ivLevel, rowLabel, tblCtx, excerpt);
            }
          }
        } else if (criCombinedCol !== -1) {
          const cell = row.cells[criCombinedCol] ?? "";
          const iv = parseInterval(cell);
          if (iv) {
            const leadingInCell = /^[+-]?[−–—-]?(?:\d+(?:\.\d+)?|\.\d+)\s*[[(]/.test(cell.trim())
              ? parseLeadingNum(cell)
              : null;
            const est = med ?? mn ?? leadingInCell;
            const kind: "mean" | "median" | "unknown" = med
              ? "median"
              : mn
                ? "mean"
                : /\bmedian\b/i.test(tbl.headers[criCombinedCol] ?? "")
                  ? "median"
                  : /\bmean\b/i.test(tbl.headers[criCombinedCol] ?? "")
                    ? "mean"
                    : "unknown";
            checkCredibleInterval(est, kind, iv.lo, iv.hi, ivKind, ivLevel, rowLabel, tblCtx, excerpt);
          }
        }
      }
    }
  }

  const proseRhatRe =
    /\b(?:R\s*[-_ ]?hat|R̂|PSRF|Gelman[- ]?Rubin\s+R\s*[-_ ]?hat)\s*(?:=|was|of|:)\s*([+-]?\d+(?:\.\d+)?)/gi;
  for (const m of norm.matchAll(proseRhatRe)) {
    const idx = m.index ?? 0;
    const before = norm.slice(Math.max(0, idx - 25), idx);
    if (/[Δ∆]|delta|change|diff|minus/i.test(before)) continue;
    const rh = parseNum(m[1] ?? "");
    if (rh) checkRhat(rh, "inline prose", snippetAt(norm, idx, m[0].length));
  }

  const proseCriRe =
    /\b(?:posterior\s+)?(mean|median)\s*(?:=|was|of|:)?\s*([+-]?[−–—-]?\d+(?:\.\d+)?)\s*[,;]?\s*\(?\s*(?:(\d{2})\s*%\s*)?(CrI|ETI|HDI|HPD|credible\s+interval)\s*[:=]?\s*[[(]?\s*([+-]?[−–—-]?\d+(?:\.\d+)?)\s*(?:,|;|\s+to\s+|\s*[–—]\s*|(?<=\d)\s*-\s*(?=[+-]?[−–—-]?\d))\s*([+-]?[−–—-]?\d+(?:\.\d+)?)\s*[\])]?/gi;
  for (const m of norm.matchAll(proseCriRe)) {
    const idx = m.index ?? 0;
    const estKind = /median/i.test(m[1] ?? "") ? "median" : "mean";
    const est = parseNum(m[2] ?? "");
    const lvl = m[3] ? Number(m[3]) : null;
    const ivKind: "cri" | "hdi" = /hdi|hpd/i.test(m[4] ?? "") ? "hdi" : "cri";
    const lo = parseNum(m[5] ?? "");
    const hi = parseNum(m[6] ?? "");
    if (!est || !lo || !hi) continue;
    const ctx = norm.slice(Math.max(0, idx - 80), Math.min(norm.length, idx + m[0].length + 60));
    if (/\b(?:vs\.?|versus|respectively|compared)\b/i.test(ctx)) continue;
    checkCredibleInterval(est, estKind, lo, hi, ivKind, lvl, "inline prose", ctx, snippetAt(norm, idx, m[0].length));
  }

  return findings;
}

export function scanBayesIcLooWaic(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:waic|looic|loo[- ]?ic|elpd(?:_?(?:loo|waic))?|p_?(?:loo|waic)|deviance\s+information\s+criterion|\bdic\b|d_?bar|d̄|mean\s+deviance)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const checkElpdIc = (
    elpd: NumVal,
    ic: NumVal,
    kind: "WAIC" | "LOOIC",
    isDiff: boolean,
    rowLabel: string,
    excerpt: string,
  ) => {
    const elpdLo = elpd.val - elpd.halfUlp;
    const elpdHi = elpd.val + elpd.halfUlp;
    const icLo = ic.val - ic.halfUlp;
    const icHi = ic.val + ic.halfUlp;
    const expIc = computeIcFromElpd(elpd.val);
    const expLo = -2 * elpdHi;
    const expHi = -2 * elpdLo;
    const slack = Math.max(0.08, 0.005 * Math.abs(expIc));
    const directOk = intervalsOverlap(expLo, expHi, icLo, icHi, slack);
    const absDiffOk =
      isDiff &&
      intervalsOverlap(2 * Math.abs(elpdLo), 2 * Math.abs(elpdHi), Math.abs(icLo), Math.abs(icHi), slack);
    if (!directOk && !absDiffOk) {
      const gap = Math.abs(ic.val - expIc);
      const key = `ic-elpd:${kind}:${rowLabel}:${elpd.raw}:${ic.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `bayes-ic-${findings.length + 1}`,
          detector: "bayes_ic_loo_waic",
          label: `${kind} contradicts −2 × elpd (${rowLabel})`,
          severity: gap >= 2.0 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 200),
          reported: `elpd = ${elpd.raw}, ${kind} = ${ic.raw}`,
          computed: `−2 × elpd = ${expIc.toFixed(2)} (rounding interval [${expLo.toFixed(2)}, ${expHi.toFixed(2)}])`,
          explanation: `By definition ${kind} = −2 · elpd_${kind === "WAIC" ? "waic" : "loo"} = ${expIc.toFixed(2)} (interval [${expLo.toFixed(2)}, ${expHi.toFixed(2)}]), contradicting printed ${kind} = ${ic.raw}.`,
          assumption: `Applies to standard deviance-scale ${kind} = −2 · elpd (Vehtari, Gelman & Gabry 2017).`,
        });
      }
    }
  };

  const checkElpdSeIcSe = (
    seElpd: NumVal,
    seIc: NumVal,
    kind: "WAIC" | "LOOIC",
    rowLabel: string,
    excerpt: string,
  ) => {
    if (seElpd.val <= 0 || seIc.val <= 0) return;
    const expLo = computeIcSeFromElpdSe(Math.max(0, seElpd.val - seElpd.halfUlp));
    const expHi = computeIcSeFromElpdSe(seElpd.val + seElpd.halfUlp);
    const expMid = computeIcSeFromElpdSe(seElpd.val);
    const repLo = Math.max(0, seIc.val - seIc.halfUlp);
    const repHi = seIc.val + seIc.halfUlp;
    const slack = Math.max(0.06, 0.015 * expMid);
    if (!intervalsOverlap(expLo, expHi, repLo, repHi, slack)) {
      const key = `ic-se:${kind}:${rowLabel}:${seElpd.raw}:${seIc.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `bayes-ic-${findings.length + 1}`,
          detector: "bayes_ic_loo_waic",
          label: `SE(${kind}) contradicts 2 × SE(elpd) (${rowLabel})`,
          severity: Math.abs(seIc.val - expMid) >= 1.0 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 200),
          reported: `SE(elpd) = ${seElpd.raw}, SE(${kind}) = ${seIc.raw}`,
          computed: `2 × SE(elpd) = ${expMid.toFixed(2)} (rounding interval [${expLo.toFixed(2)}, ${expHi.toFixed(2)}])`,
          explanation: `Since ${kind} = −2 · elpd, its standard error satisfies SE(${kind}) = 2 · SE(elpd) = ${expMid.toFixed(2)}, contradicting reported ${seIc.raw}.`,
          assumption: `Applies when SE(elpd) and SE(${kind}) summarize the same pointwise elpd vector.`,
        });
      }
    }
  };

  const checkDicRow = (
    dev: NumVal,
    pD: NumVal,
    dic: NumVal,
    devIsExplicitBar: boolean,
    devIsExplicitHat: boolean,
    rowLabel: string,
    excerpt: string,
  ) => {
    const devLo = dev.val - dev.halfUlp;
    const devHi = dev.val + dev.halfUlp;
    const pLo = pD.val - pD.halfUlp;
    const pHi = pD.val + pD.halfUlp;
    const dicLo = dic.val - dic.halfUlp;
    const dicHi = dic.val + dic.halfUlp;

    const expBar = computeDic(dev.val, pD.val);
    const barLo = devLo + pLo;
    const barHi = devHi + pHi;
    const barSlack = Math.max(0.1, 0.005 * Math.abs(expBar));

    const expHat = dev.val + 2 * pD.val;
    const hatLo = devLo + 2 * pLo;
    const hatHi = devHi + 2 * pHi;
    const hatSlack = Math.max(0.1, 0.005 * Math.abs(expHat));

    const okBar = intervalsOverlap(barLo, barHi, dicLo, dicHi, barSlack);
    const okHat = intervalsOverlap(hatLo, hatHi, dicLo, dicHi, hatSlack);

    const ok = devIsExplicitBar ? okBar : devIsExplicitHat ? okHat : okBar || okHat;
    if (!ok) {
      const target = devIsExplicitHat ? expHat : expBar;
      const formula = devIsExplicitHat ? "D(θ̂) + 2·pD" : "D̄ + pD";
      const key = `ic-dic:${rowLabel}:${dev.raw}:${pD.raw}:${dic.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `bayes-ic-${findings.length + 1}`,
          detector: "bayes_ic_loo_waic",
          label: `DIC contradicts ${formula} (${rowLabel})`,
          severity: Math.abs(dic.val - target) >= 2.0 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 200),
          reported: `Deviance = ${dev.raw}, pD = ${pD.raw}, DIC = ${dic.raw}`,
          computed: `${formula} = ${target.toFixed(2)}`,
          explanation: `Under Spiegelhalter's DIC identity, ${formula} = ${target.toFixed(2)}, contradicting reported DIC = ${dic.raw}.`,
          assumption: "Applies to Spiegelhalter (2002) DIC = D̄ + pD = D(θ̂) + 2·pD.",
        });
      }
    }
  };

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (let ti = 0; ti < tables.length; ti++) {
    const tbl = tables[ti];
    if (!tbl) continue;

    const waicCol = tbl.headers.findIndex((h) => /^(?:Δ|delta|diff)?\s*waic(?:\s*\([^)]*\))?$/i.test(h) && !/\bse\b/i.test(h));
    const looicCol = tbl.headers.findIndex((h) => /^(?:Δ|delta|diff)?\s*loo[- ]?ic(?:\s*\([^)]*\))?$/i.test(h) && !/\bse\b/i.test(h));
    const elpdWaicCol = tbl.headers.findIndex((h) => /^(?:Δ|delta|diff)?\s*elpd\s*_?\s*waic(?:\s*\([^)]*\))?$/i.test(h) && !/\bse\b/i.test(h));
    const elpdLooCol = tbl.headers.findIndex((h) => /^(?:Δ|delta|diff)?\s*elpd\s*_?\s*loo(?:\s*\([^)]*\))?$/i.test(h) && !/\bse\b/i.test(h));
    const elpdGenericCol = tbl.headers.findIndex((h) => /^(?:Δ|delta|diff)?\s*elpd(?:\s*_?\s*diff)?(?:\s*\([^)]*\))?$/i.test(h) && !/\bse\b/i.test(h));

    const seWaicCol = tbl.headers.findIndex((h) => /^(?:se\s*\(?\s*waic\s*\)?|se_?waic|waic\s+se)$/i.test(h));
    const seLooicCol = tbl.headers.findIndex((h) => /^(?:se\s*\(?\s*loo[- ]?ic\s*\)?|se_?looic|loo[- ]?ic\s+se)$/i.test(h));
    const seElpdWaicCol = tbl.headers.findIndex((h) => /^(?:se\s*\(?\s*elpd_?waic\s*\)?|se_?elpd_?waic|elpd_?waic\s+se)$/i.test(h));
    const seElpdLooCol = tbl.headers.findIndex((h) => /^(?:se\s*\(?\s*elpd_?loo\s*\)?|se_?elpd_?loo|elpd_?loo\s+se)$/i.test(h));
    const seElpdGenericCol = tbl.headers.findIndex((h) => /^(?:se\s*\(?\s*elpd(?:_?diff)?\s*\)?|se_?elpd(?:_?diff)?|elpd\s+se)$/i.test(h));

    const dicCol = tbl.headers.findIndex((h) => /^dic(?:\s*\([^)]*\))?$/i.test(h) && !/Δ|delta|diff/i.test(h));
    const pdCol = tbl.headers.findIndex((h) => /^(?:p\s*_?\s*[dv]|effective\s+(?:number\s+of\s+)?parameters(?:\s*\(?p\s*_?\s*[dv]\)?)?)$/i.test(h));
    const devCol = tbl.headers.findIndex((h) =>
      /^(?:d\s*_?\s*bar|d̄|mean\s+deviance|posterior\s+mean\s+deviance|deviance|d\s*\(\s*(?:θ̂|theta_?hat|mean)\s*\)|d\s*_?\s*hat)$/i.test(
        h,
      ),
    );

    const hasColMode =
      (waicCol !== -1 && (elpdWaicCol !== -1 || (elpdGenericCol !== -1 && looicCol === -1))) ||
      (looicCol !== -1 && (elpdLooCol !== -1 || (elpdGenericCol !== -1 && waicCol === -1))) ||
      (dicCol !== -1 && pdCol !== -1 && devCol !== -1);

    if (hasColMode) {
      const devHdr = devCol !== -1 ? (tbl.headers[devCol] ?? "") : "";
      const devIsBar = /(?:d\s*_?\s*bar|d̄|mean\s+deviance)/i.test(devHdr);
      const devIsHat = /(?:d\s*\(|d\s*_?\s*hat|theta_?hat|θ̂)/i.test(devHdr);

      for (const row of tbl.rows) {
        if (row.cells.length < 2) continue;
        const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 60);
        const excerpt = row.line.replace(/\s+/g, " ").trim();

        const useElpdWaic = elpdWaicCol !== -1 ? elpdWaicCol : looicCol === -1 ? elpdGenericCol : -1;
        if (waicCol !== -1 && useElpdWaic !== -1) {
          const wCell = row.cells[waicCol] ?? "";
          const eCell = row.cells[useElpdWaic] ?? "";
          const wEstSe = parseEstAndSe(wCell);
          const eEstSe = parseEstAndSe(eCell);
          const wNum = wEstSe?.est ?? parseLeadingNum(wCell);
          const eNum = eEstSe?.est ?? parseLeadingNum(eCell);
          const isDiff = /Δ|delta|diff/i.test(`${tbl.headers[waicCol] ?? ""} ${tbl.headers[useElpdWaic] ?? ""}`);
          if (wNum && eNum) checkElpdIc(eNum, wNum, "WAIC", isDiff, rowLabel, excerpt);

          const seW = (seWaicCol !== -1 ? parseLeadingNum(row.cells[seWaicCol] ?? "") : null) ?? wEstSe?.se ?? null;
          const seE =
            (seElpdWaicCol !== -1
              ? parseLeadingNum(row.cells[seElpdWaicCol] ?? "")
              : seElpdGenericCol !== -1 && looicCol === -1
                ? parseLeadingNum(row.cells[seElpdGenericCol] ?? "")
                : null) ??
            eEstSe?.se ??
            null;
          if (seW && seE) checkElpdSeIcSe(seE, seW, "WAIC", rowLabel, excerpt);
        }

        const useElpdLoo = elpdLooCol !== -1 ? elpdLooCol : waicCol === -1 ? elpdGenericCol : -1;
        if (looicCol !== -1 && useElpdLoo !== -1) {
          const lCell = row.cells[looicCol] ?? "";
          const eCell = row.cells[useElpdLoo] ?? "";
          const lEstSe = parseEstAndSe(lCell);
          const eEstSe = parseEstAndSe(eCell);
          const lNum = lEstSe?.est ?? parseLeadingNum(lCell);
          const eNum = eEstSe?.est ?? parseLeadingNum(eCell);
          const isDiff = /Δ|delta|diff/i.test(`${tbl.headers[looicCol] ?? ""} ${tbl.headers[useElpdLoo] ?? ""}`);
          if (lNum && eNum) checkElpdIc(eNum, lNum, "LOOIC", isDiff, rowLabel, excerpt);

          const seL = (seLooicCol !== -1 ? parseLeadingNum(row.cells[seLooicCol] ?? "") : null) ?? lEstSe?.se ?? null;
          const seE =
            (seElpdLooCol !== -1
              ? parseLeadingNum(row.cells[seElpdLooCol] ?? "")
              : seElpdGenericCol !== -1 && waicCol === -1
                ? parseLeadingNum(row.cells[seElpdGenericCol] ?? "")
                : null) ??
            eEstSe?.se ??
            null;
          if (seL && seE) checkElpdSeIcSe(seE, seL, "LOOIC", rowLabel, excerpt);
        }

        if (dicCol !== -1 && pdCol !== -1 && devCol !== -1) {
          const dev = parseLeadingNum(row.cells[devCol] ?? "");
          const pD = parseLeadingNum(row.cells[pdCol] ?? "");
          const dic = parseLeadingNum(row.cells[dicCol] ?? "");
          if (dev && pD && dic) {
            checkDicRow(dev, pD, dic, devIsBar, devIsHat, rowLabel, excerpt);
          }
        }
      }
      continue;
    }

    const estCol = tbl.headers.findIndex((h) => /^(?:estimate|est\.?|value|model\s+\d+|full|baseline)$/i.test(h));
    const seCol = tbl.headers.findIndex((h) => /^(?:se|s\.e\.|std\.?\s*error)$/i.test(h));
    if (estCol !== -1) {
      let elpdLooRow: { est: NumVal; se: NumVal | null; line: string } | null = null;
      let looicRow: { est: NumVal; se: NumVal | null; line: string } | null = null;
      let elpdWaicRow: { est: NumVal; se: NumVal | null; line: string } | null = null;
      let waicRow: { est: NumVal; se: NumVal | null; line: string } | null = null;

      for (const row of tbl.rows) {
        const lbl = cleanHdr(row.cells[0] ?? "");
        const cell = row.cells[estCol] ?? "";
        const estSe = parseEstAndSe(cell);
        const est = estSe?.est ?? parseLeadingNum(cell);
        const se = (seCol !== -1 ? parseLeadingNum(row.cells[seCol] ?? "") : null) ?? estSe?.se ?? null;
        if (!est) continue;
        const entry = { est, se, line: row.line.replace(/\s+/g, " ").trim() };
        if (/^elpd\s*_?\s*loo$/i.test(lbl)) elpdLooRow = entry;
        else if (/^loo[- ]?ic$/i.test(lbl)) looicRow = entry;
        else if (/^elpd\s*_?\s*waic$/i.test(lbl)) elpdWaicRow = entry;
        else if (/^waic$/i.test(lbl)) waicRow = entry;
      }

      if (elpdLooRow && looicRow) {
        const excerpt = `${elpdLooRow.line} | ${looicRow.line}`;
        checkElpdIc(elpdLooRow.est, looicRow.est, "LOOIC", false, `Table ${ti + 1}`, excerpt);
        if (elpdLooRow.se && looicRow.se) {
          checkElpdSeIcSe(elpdLooRow.se, looicRow.se, "LOOIC", `Table ${ti + 1}`, excerpt);
        }
      }
      if (elpdWaicRow && waicRow) {
        const excerpt = `${elpdWaicRow.line} | ${waicRow.line}`;
        checkElpdIc(elpdWaicRow.est, waicRow.est, "WAIC", false, `Table ${ti + 1}`, excerpt);
        if (elpdWaicRow.se && waicRow.se) {
          checkElpdSeIcSe(elpdWaicRow.se, waicRow.se, "WAIC", `Table ${ti + 1}`, excerpt);
        }
      }
    }
  }

  const proseElpdIcRe =
    /\belpd\s*_?\s*(loo|waic)\s*(?:=|was|of|:)\s*([+-]?[−–—-]?\d+(?:\.\d+)?)(?:[^.;\n]{0,65}?)\b(LOO[- ]?IC|WAIC)\s*(?:=|was|of|:)\s*([+-]?[−–—-]?\d+(?:\.\d+)?)/gi;
  for (const m of norm.matchAll(proseElpdIcRe)) {
    const k1 = /loo/i.test(m[1] ?? "") ? "LOOIC" : "WAIC";
    const k2 = /loo/i.test(m[3] ?? "") ? "LOOIC" : "WAIC";
    if (k1 !== k2) continue;
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 50), Math.min(norm.length, idx + m[0].length + 50));
    if (/\b(?:vs\.?|versus|respectively|compared|diff|delta|Δ)\b/i.test(ctx)) continue;
    const elpd = parseNum(m[2] ?? "");
    const ic = parseNum(m[4] ?? "");
    if (elpd && ic) checkElpdIc(elpd, ic, k1, false, "inline prose", snippetAt(norm, idx, m[0].length));
  }

  const proseIcElpdRe =
    /\b(LOO[- ]?IC|WAIC)\s*(?:=|was|of|:)\s*([+-]?[−–—-]?\d+(?:\.\d+)?)(?:[^.;\n]{0,65}?)\belpd\s*_?\s*(loo|waic)\s*(?:=|was|of|:)\s*([+-]?[−–—-]?\d+(?:\.\d+)?)/gi;
  for (const m of norm.matchAll(proseIcElpdRe)) {
    const k1 = /loo/i.test(m[1] ?? "") ? "LOOIC" : "WAIC";
    const k2 = /loo/i.test(m[3] ?? "") ? "LOOIC" : "WAIC";
    if (k1 !== k2) continue;
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 50), Math.min(norm.length, idx + m[0].length + 50));
    if (/\b(?:vs\.?|versus|respectively|compared|diff|delta|Δ)\b/i.test(ctx)) continue;
    const ic = parseNum(m[2] ?? "");
    const elpd = parseNum(m[4] ?? "");
    if (elpd && ic) checkElpdIc(elpd, ic, k1, false, "inline prose", snippetAt(norm, idx, m[0].length));
  }

  const proseDicRe =
    /\b(?:D\s*_?\s*bar|D̄|posterior\s+mean\s+deviance|mean\s+deviance)\s*(?:=|was|of|:)\s*([+-]?\d+(?:\.\d+)?)(?:[^.;\n]{0,60}?)\bp\s*_?\s*[DV]\s*(?:=|was|of|:)\s*([+-]?\d+(?:\.\d+)?)(?:[^.;\n]{0,60}?)\bDIC\s*(?:=|was|of|:)\s*([+-]?\d+(?:\.\d+)?)/gi;
  for (const m of norm.matchAll(proseDicRe)) {
    const idx = m.index ?? 0;
    const dev = parseNum(m[1] ?? "");
    const pD = parseNum(m[2] ?? "");
    const dic = parseNum(m[3] ?? "");
    if (dev && pD && dic) {
      checkDicRow(dev, pD, dic, true, false, "inline prose", snippetAt(norm, idx, m[0].length));
    }
  }

  return findings;
}

type RecistField = "cr" | "pr" | "sd" | "noncrpd" | "pd" | "ne" | "orr" | "dcr" | "cbr";

function classifyRecistLabel(raw: string): RecistField | null {
  const s = cleanHdr(raw);
  if (!s) return null;
  if (/\b(?:unconfirmed|ratio|ci|95%|p[- ]?val|diff|delta|duration|time\s+to|median|mean|hr|or\b|s\s*cr|vgpr|cri|crh|mlfs|minor\s+response)\b/i.test(s)) {
    return null;
  }
  if (/^(?:non[- ]?cr\s*\/\s*non[- ]?pd)(?:\s*,?\s*(?:n\s*\(%?\)|%|\(%\)|\(n\)))?$/i.test(s)) return "noncrpd";
  if (/^(?:cr|complete\s+response(?:\s*\(cr\))?)(?:\s*,?\s*(?:n\s*\(%?\)|%|\(%\)|\(n\)))?$/i.test(s)) return "cr";
  if (/^(?:pr|partial\s+response(?:\s*\(pr\))?)(?:\s*,?\s*(?:n\s*\(%?\)|%|\(%\)|\(n\)))?$/i.test(s)) return "pr";
  if (/^(?:sd|stable\s+disease(?:\s*\(sd\))?)(?:\s*,?\s*(?:n\s*\(%?\)|%|\(%\)|\(n\)))?$/i.test(s)) return "sd";
  if (/^(?:pd|progressive\s+disease(?:\s*\(pd\))?)(?:\s*,?\s*(?:n\s*\(%?\)|%|\(%\)|\(n\)))?$/i.test(s)) return "pd";
  if (/^(?:ne|not\s+evaluable|unevaluable|missing|unknown|not\s+assessed)(?:\s*,?\s*(?:n\s*\(%?\)|%|\(%\)|\(n\)))?$/i.test(s)) {
    return "ne";
  }
  if (/^(?:orr|objective\s+response\s+rate(?:\s*\(orr\))?|overall\s+response\s+rate(?:\s*\(orr\))?|confirmed\s+orr)(?:\s*,?\s*(?:n\s*\(%?\)|%|\(%\)|\(n\)))?$/i.test(s)) {
    return "orr";
  }
  if (/^(?:dcr|disease\s+control\s+rate(?:\s*\(dcr\))?)(?:\s*,?\s*(?:n\s*\(%?\)|%|\(%\)|\(n\)))?$/i.test(s)) {
    return "dcr";
  }
  if (/^(?:cbr|clinical\s+benefit\s+rate(?:\s*\(cbr\))?)(?:\s*,?\s*(?:n\s*\(%?\)|%|\(%\)|\(n\)))?$/i.test(s)) {
    return "cbr";
  }
  return null;
}

function extractArmN(raw: string): number | null {
  const m = raw.match(/\(\s*n\s*=\s*(\d+(?:,\d{3})*)\s*\)/i);
  if (!m?.[1]) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isInteger(n) && n > 0 ? n : null;
}

function survivalUnitToMonths(raw: string): number | null {
  const s = raw.toLowerCase();
  if (/\b(?:years?|yrs?|yr)\b/.test(s)) return 12;
  if (/\b(?:weeks?|wks?|wk)\b/.test(s)) return 12 / 52.1775;
  if (/\b(?:days?|d\b)\b/.test(s)) return 12 / 365.25;
  if (/\b(?:months?|mos?|mo\b)\b/.test(s)) return 1;
  return null;
}

export function scanTrialOncologyRecist(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:recist|orr|objective\s+response\s+rate|overall\s+response\s+rate|dcr|disease\s+control\s+rate|cbr|clinical\s+benefit\s+rate|complete\s+response|partial\s+response|stable\s+disease|progressive\s+disease|median\s+(?:pfs|os)|progression[- ]?free\s+survival|overall\s+survival|adverse\s+events?|grade\s*(?:≥|>=|3)|teae|trae|ctcae)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const checkRecistBundle = (
    tblId: number,
    armLabel: string,
    armN: number | null,
    vals: Partial<Record<RecistField, { cp: CountPctVal; line: string }>>,
    tblCtx: string,
  ) => {
    if (/\b(?:vgpr|stringent\s+cr|\bscr\b|\bcri\b|\bcrh\b|mlfs|minor\s+response|myeloma|iwg|cheson|lugano)\b/i.test(tblCtx)) {
      return;
    }
    const durableDcrCue = /\b(?:durable\s+sd|sd\s*(?:≥|>=|>)\s*\d+\s*(?:wk|week|mo|month)|≥\s*24\s*week|≥\s*6\s*month)\b/i.test(
      tblCtx,
    );

    const cr = vals.cr?.cp;
    const pr = vals.pr?.cp;
    const sd = vals.sd?.cp;
    const nonCrPd = vals.noncrpd?.cp;
    const pd = vals.pd?.cp;
    const ne = vals.ne?.cp;
    const orr = vals.orr?.cp;
    const dcr = vals.dcr?.cp;
    const cbr = vals.cbr?.cp;

    const excerptParts = [vals.cr, vals.pr, vals.sd, vals.pd, vals.orr, vals.dcr, vals.cbr]
      .filter((x): x is { cp: CountPctVal; line: string } => Boolean(x))
      .map((x) => x.line.replace(/\s+/g, " ").trim());
    const excerpt = excerptParts.slice(0, 3).join(" | ").slice(0, 200);

    if (cr && pr && orr) {
      if (cr.count && pr.count && orr.count) {
        const expN = computeRecistOrr(cr.count.val, pr.count.val);
        if (Math.abs(orr.count.val - expN) > 0.5) {
          const key = `recist-orr-n:${tblId}:${armLabel}:${cr.count.raw}:${pr.count.raw}:${orr.count.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `onco-recist-${findings.length + 1}`,
              detector: "trial_oncology_recist",
              label: `RECIST ORR count contradicts CR + PR (${armLabel})`,
              severity: "CRITICAL",
              excerpt,
              reported: `CR = ${cr.count.raw}, PR = ${pr.count.raw}, ORR = ${orr.count.raw}`,
              computed: `ORR = CR + PR = ${expN}`,
              explanation: `Under RECIST, objective response count equals CR + PR = ${cr.count.raw} + ${pr.count.raw} = ${expN}, contradicting reported ORR count ${orr.count.raw}.`,
              assumption: "Applies to solid-tumor RECIST best overall response where ORR = CR + PR (confirmed/unconfirmed matched).",
            });
          }
        }
      } else if (cr.pct && pr.pct && orr.pct) {
        const expPct = computeRecistOrr(cr.pct.val, pr.pct.val);
        const tol = cr.pct.halfUlp + pr.pct.halfUlp + orr.pct.halfUlp + 0.25;
        if (Math.abs(orr.pct.val - expPct) > tol) {
          const key = `recist-orr-p:${tblId}:${armLabel}:${cr.pct.raw}:${pr.pct.raw}:${orr.pct.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `onco-recist-${findings.length + 1}`,
              detector: "trial_oncology_recist",
              label: `RECIST ORR percentage contradicts CR + PR (${armLabel})`,
              severity: Math.abs(orr.pct.val - expPct) >= 2.0 ? "CRITICAL" : "HIGH",
              excerpt,
              reported: `CR = ${cr.pct.raw}%, PR = ${pr.pct.raw}%, ORR = ${orr.pct.raw}%`,
              computed: `ORR = CR + PR = ${expPct.toFixed(1)}% (±${tol.toFixed(2)}% rounding)`,
              explanation: `Under RECIST, ORR = CR + PR = ${expPct.toFixed(1)}%, contradicting reported ORR = ${orr.pct.raw}%.`,
              assumption: "Applies to RECIST response tables where CR, PR, and ORR share the same evaluable denominator.",
            });
          }
        }
      }
    }

    if (cr && pr && sd && dcr && !durableDcrCue) {
      if (cr.count && pr.count && sd.count && dcr.count) {
        const expN = computeRecistDcr(cr.count.val, pr.count.val, sd.count.val);
        const expWithNonCrPd = nonCrPd?.count ? expN + nonCrPd.count.val : expN;
        if (Math.abs(dcr.count.val - expN) > 0.5 && Math.abs(dcr.count.val - expWithNonCrPd) > 0.5) {
          const key = `recist-dcr-n:${tblId}:${armLabel}:${expWithNonCrPd}:${dcr.count.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `onco-recist-${findings.length + 1}`,
              detector: "trial_oncology_recist",
              label: `RECIST DCR count contradicts CR + PR + SD (${armLabel})`,
              severity: "CRITICAL",
              excerpt,
              reported: `CR = ${cr.count.raw}, PR = ${pr.count.raw}, SD = ${sd.count.raw}${nonCrPd?.count ? `, Non-CR/non-PD = ${nonCrPd.count.raw}` : ""}, DCR = ${dcr.count.raw}`,
              computed: `DCR = CR + PR + SD${nonCrPd?.count ? " (+ Non-CR/non-PD)" : ""} = ${expWithNonCrPd}`,
              explanation: `Under RECIST, Disease Control Rate count equals CR + PR + SD${nonCrPd?.count ? " (+ Non-CR/non-PD)" : ""} = ${expWithNonCrPd}, contradicting reported DCR count ${dcr.count.raw}.`,
              assumption: "Applies to standard RECIST DCR = CR + PR + SD (+ Non-CR/non-PD) without duration-restricted SD.",
            });
          }
        }
      } else if (cr.pct && pr.pct && sd.pct && dcr.pct) {
        const expPct = computeRecistDcr(cr.pct.val, pr.pct.val, sd.pct.val);
        const expWithNonCrPd = nonCrPd?.pct ? expPct + nonCrPd.pct.val : expPct;
        const tol =
          cr.pct.halfUlp + pr.pct.halfUlp + sd.pct.halfUlp + (nonCrPd?.pct ? nonCrPd.pct.halfUlp : 0) + dcr.pct.halfUlp + 0.35;
        if (Math.abs(dcr.pct.val - expPct) > tol && Math.abs(dcr.pct.val - expWithNonCrPd) > tol) {
          const key = `recist-dcr-p:${tblId}:${armLabel}:${expWithNonCrPd.toFixed(1)}:${dcr.pct.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `onco-recist-${findings.length + 1}`,
              detector: "trial_oncology_recist",
              label: `RECIST DCR percentage contradicts CR + PR + SD (${armLabel})`,
              severity: Math.abs(dcr.pct.val - expWithNonCrPd) >= 2.0 ? "CRITICAL" : "HIGH",
              excerpt,
              reported: `CR = ${cr.pct.raw}%, PR = ${pr.pct.raw}%, SD = ${sd.pct.raw}%${nonCrPd?.pct ? `, Non-CR/non-PD = ${nonCrPd.pct.raw}%` : ""}, DCR = ${dcr.pct.raw}%`,
              computed: `DCR = CR + PR + SD${nonCrPd?.pct ? " (+ Non-CR/non-PD)" : ""} = ${expWithNonCrPd.toFixed(1)}% (±${tol.toFixed(2)}% rounding)`,
              explanation: `Under RECIST, DCR = CR + PR + SD${nonCrPd?.pct ? " (+ Non-CR/non-PD)" : ""} = ${expWithNonCrPd.toFixed(1)}%, contradicting reported DCR = ${dcr.pct.raw}%.`,
              assumption: "Applies to standard RECIST DCR = CR + PR + SD (+ Non-CR/non-PD) on the same denominator.",
            });
          }
        }
      }
    }

    if (cr && pr && sd && cbr) {
      if (cr.count && pr.count && sd.count && cbr.count) {
        const maxN = computeRecistDcr(cr.count.val, pr.count.val, sd.count.val);
        const minN = computeRecistOrr(cr.count.val, pr.count.val);
        if (cbr.count.val > maxN + 0.5 || cbr.count.val < minN - 0.5) {
          const key = `recist-cbr-n:${tblId}:${armLabel}:${cbr.count.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `onco-recist-${findings.length + 1}`,
              detector: "trial_oncology_recist",
              label: `Clinical benefit rate count violates CR+PR ≤ CBR ≤ CR+PR+SD (${armLabel})`,
              severity: "CRITICAL",
              excerpt,
              reported: `CR = ${cr.count.raw}, PR = ${pr.count.raw}, SD = ${sd.count.raw}, CBR = ${cbr.count.raw}`,
              computed: `CR + PR (${minN}) ≤ CBR ≤ CR + PR + SD (${maxN})`,
              explanation: `Even when CBR restricts SD to durable stable disease, CBR count must satisfy CR + PR (${minN}) ≤ CBR ≤ CR + PR + SD (${maxN}); reported ${cbr.count.raw} is impossible.`,
              assumption: "Applies to solid-tumor RECIST CBR defined as CR + PR + (durable) SD.",
            });
          }
        }
      } else if (cr.pct && pr.pct && sd.pct && cbr.pct) {
        const maxPct = computeRecistDcr(cr.pct.val, pr.pct.val, sd.pct.val);
        const minPct = computeRecistOrr(cr.pct.val, pr.pct.val);
        const tol = cr.pct.halfUlp + pr.pct.halfUlp + sd.pct.halfUlp + cbr.pct.halfUlp + 0.35;
        if (cbr.pct.val > maxPct + tol || cbr.pct.val < minPct - tol) {
          const key = `recist-cbr-p:${tblId}:${armLabel}:${cbr.pct.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `onco-recist-${findings.length + 1}`,
              detector: "trial_oncology_recist",
              label: `Clinical benefit rate violates CR+PR ≤ CBR ≤ CR+PR+SD (${armLabel})`,
              severity: "CRITICAL",
              excerpt,
              reported: `CR = ${cr.pct.raw}%, PR = ${pr.pct.raw}%, SD = ${sd.pct.raw}%, CBR = ${cbr.pct.raw}%`,
              computed: `[${minPct.toFixed(1)}%, ${maxPct.toFixed(1)}%]`,
              explanation: `CBR must lie between CR + PR (${minPct.toFixed(1)}%) and CR + PR + SD (${maxPct.toFixed(1)}%); reported CBR = ${cbr.pct.raw}% violates this bound.`,
              assumption: "Applies to solid-tumor RECIST CBR = CR + PR + (durable) SD.",
            });
          }
        }
      }
    }

    if (cr && pr && sd && pd) {
      if (cr.count && pr.count && sd.count && pd.count && armN !== null) {
        const sumN = cr.count.val + pr.count.val + sd.count.val + pd.count.val + (ne?.count ? ne.count.val : 0);
        if (sumN > armN) {
          const key = `recist-sum-n:${tblId}:${armLabel}:${sumN}:${armN}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `onco-recist-${findings.length + 1}`,
              detector: "trial_oncology_recist",
              label: `RECIST response counts exceed arm N (${armLabel})`,
              severity: "CRITICAL",
              excerpt,
              reported: `CR+PR+SD+PD${ne?.count ? "+NE" : ""} = ${sumN}, Arm N = ${armN}`,
              computed: `Mutually exclusive best response counts must be ≤ N (${armN})`,
              explanation: `Best overall RECIST categories are mutually exclusive, so their count sum (${sumN}) cannot exceed the arm sample size N = ${armN}.`,
              assumption: "Applies to mutually exclusive best overall response counts per patient.",
            });
          }
        }
      }
      const pctParts: Array<{ name: string; pct: NumVal }> = [];
      if (cr.pct) pctParts.push({ name: "CR", pct: cr.pct });
      if (pr.pct) pctParts.push({ name: "PR", pct: pr.pct });
      if (sd.pct) pctParts.push({ name: "SD", pct: sd.pct });
      if (pd.pct) pctParts.push({ name: "PD", pct: pd.pct });
      if (ne?.pct) pctParts.push({ name: "NE", pct: ne.pct });
      if (pctParts.length >= 2) {
        const sumPct = pctParts.reduce((acc, p) => acc + p.pct.val, 0);
        const halfSum = pctParts.reduce((acc, p) => acc + p.pct.halfUlp, 0);
        if (sumPct > 100 + halfSum + 0.6) {
          const partNames = pctParts.map((p) => p.name).join("+");
          const key = `recist-sum-p:${tblId}:${armLabel}:${sumPct.toFixed(1)}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `onco-recist-${findings.length + 1}`,
              detector: "trial_oncology_recist",
              label: `RECIST response percentages exceed 100% (${armLabel})`,
              severity: "CRITICAL",
              excerpt,
              reported: `${partNames} = ${sumPct.toFixed(1)}%`,
              computed: `Mutually exclusive RECIST response percentages must sum to ≤ 100% (rounding slack ±${halfSum.toFixed(2)}%)`,
              explanation: `Mutually exclusive best overall RECIST percentages (${partNames}) sum to ${sumPct.toFixed(1)}%, exceeding 100% beyond rounding tolerance.`,
              assumption: "Applies to mutually exclusive best overall RECIST response categories.",
            });
          }
        }
      }
    }
  };

  const checkPfsVsOs = (
    pfs: NumVal,
    os: NumVal,
    pfsUnitText: string,
    osUnitText: string,
    armLabel: string,
    excerpt: string,
  ) => {
    if (pfs.val <= 0 || os.val <= 0) return;
    const pfsU = survivalUnitToMonths(pfsUnitText);
    const osU = survivalUnitToMonths(osUnitText);
    const pfsFactor = pfsU ?? osU ?? 1;
    const osFactor = osU ?? pfsU ?? 1;
    const pfsMo = pfs.val * pfsFactor;
    const osMo = os.val * osFactor;
    const pfsHalf = pfs.halfUlp * pfsFactor;
    const osHalf = os.halfUlp * osFactor;
    if (pfsMo - pfsHalf > osMo + osHalf + 0.08) {
      const key = `onco-pfs-os:${armLabel}:${pfs.raw}:${os.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `onco-recist-${findings.length + 1}`,
          detector: "trial_oncology_recist",
          label: `Impossible survival ordering: median PFS > median OS (${armLabel})`,
          severity: pfsMo - osMo >= 0.5 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 200),
          reported: `Median PFS = ${pfs.raw}, Median OS = ${os.raw}`,
          computed: "Median PFS ≤ Median OS always (progression or death occurs no later than death)",
          explanation: `Because PFS is time to min(progression, death) while OS is time to death in the same cohort, median PFS (${pfsMo.toFixed(2)} mo) cannot strictly exceed median OS (${osMo.toFixed(2)} mo).`,
          assumption: "Applies when median PFS and median OS are reached and evaluated in the same cohort/arm in matching time units.",
        });
      }
    }
  };

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (let ti = 0; ti < tables.length; ti++) {
    const tbl = tables[ti];
    if (!tbl) continue;
    const tblCtx = `${tbl.context} ${tbl.rawHeaders.join(" ")}`;

    const colRecist = tbl.headers.map((h) => classifyRecistLabel(h));
    if (colRecist.filter((k) => k !== null).length >= 2) {
      for (const row of tbl.rows) {
        if (row.cells.length < 3) continue;
        const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 60);
        const armN = extractArmN(rowLabel) ?? extractArmN(row.cells[1] ?? "");
        const vals: Partial<Record<RecistField, { cp: CountPctVal; line: string }>> = {};
        for (let c = 0; c < Math.min(row.cells.length, colRecist.length); c++) {
          const kind = colRecist[c];
          if (!kind) continue;
          const hdr = tbl.rawHeaders[c] ?? "";
          const hdrPct = /%|percent|rate/i.test(hdr);
          const hdrCount = /\bn\b|\bcount\b/i.test(hdr) && !/%/.test(hdr);
          const cp = parseCountPct(row.cells[c] ?? "", hdrPct, hdrCount);
          if (cp.count || cp.pct) {
            vals[kind] = { cp, line: row.line };
          }
        }
        checkRecistBundle(ti, rowLabel, armN, vals, tblCtx);
      }
    } else {
      const RECIST_SKIP_COL_RE =
        /\b(?:p[- ]?val|hr|or\b|rr\b|rd\b|diff|95%\s*ci|trials?|studies|study\s+count|k\b|i\s*[²2]|i2|heterogeneity|tau|τ|q[- ]?stat|egger|begg|weight|z[- ]?val|t[- ]?val|se\b|sd\b)\b/i;
      const RECIST_SECTION_HDR_RE =
        /\b(?:response|recist|clinical|biochemical|hormonal|radiological|symptomatic|metabolic|pathologic(?:al)?|molecular|cytogenetic|hematologic(?:al)?|best\s+overall|subgroup|cohort|arm\s+[a-z0-9]|phase\s+[123]|ars)\b/i;

      interface RecistPanel {
        name: string;
        rows: Map<number, RecistField>;
      }
      const panels: RecistPanel[] = [];
      let curPanel: RecistPanel = { name: "", rows: new Map<number, RecistField>() };
      let curKinds = new Set<RecistField>();

      const flushPanel = (nextName: string) => {
        if (curPanel.rows.size >= 2) panels.push(curPanel);
        curPanel = { name: nextName, rows: new Map<number, RecistField>() };
        curKinds = new Set<RecistField>();
      };

      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r];
        if (!row) continue;
        const lbl = (row.cells[0] ?? "").trim();
        const kind = classifyRecistLabel(lbl);
        if (!kind) {
          const dataCellsEmpty = row.cells.slice(1).every((c) => !c.trim());
          if (dataCellsEmpty || RECIST_SECTION_HDR_RE.test(lbl)) {
            flushPanel(lbl.slice(0, 40));
          }
          continue;
        }
        if (curKinds.has(kind)) {
          flushPanel(curPanel.name);
        }
        curPanel.rows.set(r, kind);
        curKinds.add(kind);
      }
      if (curPanel.rows.size >= 2) panels.push(curPanel);

      if (panels.length > 0) {
        const maxCols = Math.min(12, Math.max(...tbl.rows.map((r) => r.cells.length)));
        for (let pIdx = 0; pIdx < panels.length; pIdx++) {
          const panel = panels[pIdx];
          if (!panel) continue;
          const panelTag = panel.name ? ` [${panel.name}]` : "";
          for (let c = 1; c < maxCols; c++) {
            const colHdr = tbl.rawHeaders[c] ?? `Col ${c}`;
            if (RECIST_SKIP_COL_RE.test(colHdr)) continue;
            const armN = extractArmN(colHdr);
            const hdrPct = /%|percent/i.test(colHdr);
            const hdrCount = /\bn\b/i.test(colHdr) && !/%/.test(colHdr) && armN === null;
            const vals: Partial<Record<RecistField, { cp: CountPctVal; line: string }>> = {};
            for (const [rIdx, kind] of panel.rows.entries()) {
              const row = tbl.rows[rIdx];
              if (!row) continue;
              const rowLbl = row.cells[0] ?? "";
              const rowIsPct = hdrPct || /%|rate/i.test(rowLbl);
              const cp = parseCountPct(row.cells[c] ?? "", rowIsPct, hdrCount);
              if (cp.count || cp.pct) {
                vals[kind] = { cp, line: row.line };
              }
            }
            checkRecistBundle(ti * 100 + pIdx, `${colHdr.slice(0, 50)}${panelTag}`, armN, vals, tblCtx);
          }
        }
      }
    }

    const pfsCol = tbl.headers.findIndex(
      (h) =>
        /^(?:median\s+)?(?:pfs|progression[- ]?free\s+survival)(?:\s*\([^)]*\))?$/i.test(h) &&
        !/\b(?:hr|hazard|p[- ]?val|rate|%|1-year|2-year|3-year|5-year|month\s+rate|months?\s+%)\b/i.test(h),
    );
    const osCol = tbl.headers.findIndex(
      (h) =>
        /^(?:median\s+)?(?:os|overall\s+survival)(?:\s*\([^)]*\))?$/i.test(h) &&
        !/\b(?:hr|hazard|p[- ]?val|rate|%|1-year|2-year|3-year|5-year|month\s+rate|months?\s+%)\b/i.test(h),
    );
    const hasMedianCtx =
      /\bmedian\b/i.test(tblCtx) ||
      (pfsCol !== -1 && /\bmedian\b/i.test(tbl.headers[pfsCol] ?? "")) ||
      (osCol !== -1 && /\bmedian\b/i.test(tbl.headers[osCol] ?? ""));

    if (pfsCol !== -1 && osCol !== -1 && hasMedianCtx) {
      const preCtx = lines.slice(Math.max(0, tbl.headerIdx - 3), tbl.headerIdx).join(" ");
      for (const row of tbl.rows) {
        if (row.cells.length <= Math.max(pfsCol, osCol)) continue;
        const pfsCell = row.cells[pfsCol] ?? "";
        const osCell = row.cells[osCol] ?? "";
        if (/\b(?:nr|ne|na|not\s+reached|not\s+estimable)\b/i.test(`${pfsCell} ${osCell}`)) continue;
        if (/%/.test(`${pfsCell} ${osCell}`)) continue;
        const pfsN = parseNumAllowUnitSuffix(pfsCell);
        const osN = parseNumAllowUnitSuffix(osCell);
        if (!pfsN || !osN) continue;
        const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 60);
        const pfsUnitStr = survivalUnitToMonths(`${pfsCell} ${tbl.rawHeaders[pfsCol] ?? ""}`) !== null
          ? `${pfsCell} ${tbl.rawHeaders[pfsCol] ?? ""}`
          : preCtx;
        const osUnitStr = survivalUnitToMonths(`${osCell} ${tbl.rawHeaders[osCol] ?? ""}`) !== null
          ? `${osCell} ${tbl.rawHeaders[osCol] ?? ""}`
          : preCtx;
        checkPfsVsOs(
          pfsN,
          osN,
          pfsUnitStr,
          osUnitStr,
          rowLabel,
          row.line.replace(/\s+/g, " ").trim(),
        );
      }
    } else {
      let pfsRowIdx = -1;
      let osRowIdx = -1;
      for (let r = 0; r < tbl.rows.length; r++) {
        const lbl = cleanHdr(tbl.rows[r]?.cells[0] ?? "");
        if (/^median\s+(?:pfs|progression[- ]?free\s+survival)(?:\s*\([^)]*\))?$/i.test(lbl)) pfsRowIdx = r;
        if (/^median\s+(?:os|overall\s+survival)(?:\s*\([^)]*\))?$/i.test(lbl)) osRowIdx = r;
      }
      if (pfsRowIdx !== -1 && osRowIdx !== -1) {
        const pfsRow = tbl.rows[pfsRowIdx];
        const osRow = tbl.rows[osRowIdx];
        const preCtx = lines.slice(Math.max(0, tbl.headerIdx - 3), tbl.headerIdx).join(" ");
        if (pfsRow && osRow) {
          const cols = Math.min(pfsRow.cells.length, osRow.cells.length);
          for (let c = 1; c < cols; c++) {
            const colHdr = tbl.rawHeaders[c] ?? `Arm ${c}`;
            if (/\b(?:p[- ]?val|hr|hazard|diff)\b/i.test(colHdr)) continue;
            const pCell = pfsRow.cells[c] ?? "";
            const oCell = osRow.cells[c] ?? "";
            if (/\b(?:nr|ne|na|not\s+reached|not\s+estimable)\b/i.test(`${pCell} ${oCell}`)) continue;
            if (/%/.test(`${pCell} ${oCell}`)) continue;
            const pfsN = parseNumAllowUnitSuffix(pCell);
            const osN = parseNumAllowUnitSuffix(oCell);
            if (!pfsN || !osN) continue;
            const pUnit = survivalUnitToMonths(`${pCell} ${pfsRow.cells[0] ?? ""}`) !== null
              ? `${pCell} ${pfsRow.cells[0] ?? ""}`
              : preCtx;
            const oUnit = survivalUnitToMonths(`${oCell} ${osRow.cells[0] ?? ""}`) !== null
              ? `${oCell} ${osRow.cells[0] ?? ""}`
              : preCtx;
            checkPfsVsOs(
              pfsN,
              osN,
              pUnit,
              oUnit,
              colHdr.slice(0, 60),
              `${pfsRow.line.replace(/\s+/g, " ").trim()} | ${osRow.line.replace(/\s+/g, " ").trim()}`,
            );
          }
        }
      }
    }

    const isAeTable = /\b(?:adverse|teae|trae|toxicity|toxicities|safety|ctcae|grade\s*(?:≥|>=|3)|any\s+grade|all\s+grade)\b/i.test(
      tblCtx,
    );
    if (isAeTable) {
      const armPairs = new Map<string, { allCol?: number; g3Col?: number }>();
      for (let c = 1; c < tbl.headers.length; c++) {
        const h = tbl.headers[c] ?? "";
        if (/\b(?:grade\s*1\s*[-–]\s*2|grade\s*1\s*[-–]\s*3|mild|moderate|p[- ]?val)\b/i.test(h)) continue;
        const allM = h.match(/^(.*?)\b(any\s+grade|all\s+grades?|grade\s*1\s*[-–]\s*5|total\s+aes?|overall\s+aes?)(?:\s*,?\s*(?:n\s*\(%?\)|%|\(%\)|\(n\)))?$/i);
        const g3M = h.match(/^(.*?)\b(grade\s*(?:≥|>=)\s*3|grade\s*3\s*[-–]\s*[45]|grade\s*3\+|g\s*(?:≥|>=)\s*3|g3\s*[-–]\s*[45]|severe\s*\(?grade\s*3[-–][45]\)?)(?:\s*,?\s*(?:n\s*\(%?\)|%|\(%\)|\(n\)))?$/i);
        if (allM) {
          const armKey = (allM[1] ?? "").trim() || "__single__";
          const cur = armPairs.get(armKey) ?? {};
          if (cur.allCol === undefined) cur.allCol = c;
          armPairs.set(armKey, cur);
        } else if (g3M) {
          const armKey = (g3M[1] ?? "").trim() || "__single__";
          const cur = armPairs.get(armKey) ?? {};
          if (cur.g3Col === undefined) cur.g3Col = c;
          armPairs.set(armKey, cur);
        }
      }

      for (const [armKey, pair] of armPairs.entries()) {
        if (pair.allCol === undefined || pair.g3Col === undefined) continue;
        const allHdr = tbl.rawHeaders[pair.allCol] ?? "";
        const g3Hdr = tbl.rawHeaders[pair.g3Col] ?? "";
        const allIsPct = /%|percent/i.test(allHdr) && !/\bn\s*\(/i.test(allHdr);
        const g3IsPct = /%|percent/i.test(g3Hdr) && !/\bn\s*\(/i.test(g3Hdr);
        const allIsCount = /\bn\b/i.test(allHdr) && !/%/.test(allHdr);
        const g3IsCount = /\bn\b/i.test(g3Hdr) && !/%/.test(g3Hdr);
        const armDisp = armKey === "__single__" ? "" : ` [${armKey}]`;

        for (const row of tbl.rows) {
          if (row.cells.length <= Math.max(pair.allCol, pair.g3Col)) continue;
          const aeTerm = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 50);
          const allCp = parseCountPct(row.cells[pair.allCol] ?? "", allIsPct, allIsCount);
          const g3Cp = parseCountPct(row.cells[pair.g3Col] ?? "", g3IsPct, g3IsCount);

          if (allCp.count && g3Cp.count && g3Cp.count.val > allCp.count.val + 0.5) {
            const key = `ae-nest-n:${ti}:${armKey}:${aeTerm}:${allCp.count.raw}:${g3Cp.count.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `onco-recist-${findings.length + 1}`,
                detector: "trial_oncology_recist",
                label: `Severe (Grade ≥3) AE count exceeds All-Grade count (${aeTerm}${armDisp})`,
                severity: "CRITICAL",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 200),
                reported: `All-Grade = ${row.cells[pair.allCol] ?? ""}, Grade ≥3 = ${row.cells[pair.g3Col] ?? ""}`,
                computed: `Grade ≥3 count (${g3Cp.count.raw}) must be ≤ All-Grade count (${allCp.count.raw})`,
                explanation: `Grade 3–5 adverse events are a strict subset of All-Grade adverse events, so Grade ≥3 count (${g3Cp.count.raw}) cannot exceed All-Grade count (${allCp.count.raw}) for ${aeTerm}.`,
                assumption: "Applies when both columns summarize the same adverse event term in the same treatment arm.",
              });
            }
          } else if (allCp.pct && g3Cp.pct) {
            const tol = allCp.pct.halfUlp + g3Cp.pct.halfUlp + 0.15;
            if (g3Cp.pct.val > allCp.pct.val + tol) {
              const key = `ae-nest-p:${ti}:${armKey}:${aeTerm}:${allCp.pct.raw}:${g3Cp.pct.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `onco-recist-${findings.length + 1}`,
                  detector: "trial_oncology_recist",
                  label: `Severe (Grade ≥3) AE percentage exceeds All-Grade percentage (${aeTerm}${armDisp})`,
                  severity: "CRITICAL",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 200),
                  reported: `All-Grade = ${row.cells[pair.allCol] ?? ""}, Grade ≥3 = ${row.cells[pair.g3Col] ?? ""}`,
                  computed: `Grade ≥3 (${g3Cp.pct.raw}%) must be ≤ All-Grade (${allCp.pct.raw}%)`,
                  explanation: `Grade 3–5 adverse events are a strict subset of All-Grade adverse events, so Grade ≥3 (${g3Cp.pct.raw}%) cannot exceed All-Grade (${allCp.pct.raw}%) for ${aeTerm}.`,
                  assumption: "Applies when both columns summarize the same adverse event term and arm.",
                });
              }
            }
          }
        }
      }
    }
  }

  const prosePfsOsRe =
    /\bmedian\s+(?:PFS|progression[- ]?free\s+survival)\s+(?:was|of|=|:)\s*(\d+(?:\.\d+)?)\s*(months?|mos?|weeks?|wks?|days?|years?|yrs?)(?:[^.;\n]{0,75}?)\bmedian\s+(?:OS|overall\s+survival)\s+(?:was|of|=|:)\s*(\d+(?:\.\d+)?)\s*(months?|mos?|weeks?|wks?|days?|years?|yrs?)/gi;
  for (const m of norm.matchAll(prosePfsOsRe)) {
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 60), Math.min(norm.length, idx + m[0].length + 60));
    if (/\b(?:vs\.?|versus|compared\s+with|respectively|arm\s+[ab2]\s+vs|control\s+arm|placebo\s+arm|responder)\b/i.test(ctx)) {
      continue;
    }
    const pfsN = parseNum(m[1] ?? "");
    const osN = parseNum(m[3] ?? "");
    if (pfsN && osN) {
      checkPfsVsOs(pfsN, osN, m[2] ?? "months", m[4] ?? "months", "inline prose", snippetAt(norm, idx, m[0].length));
    }
  }

  const proseOrrRe =
    /\b(?:ORR|objective\s+response\s+rate|overall\s+response\s+rate)\s*(?:was|of|=|:)\s*(\d+(?:\.\d+)?)\s*%\s*\(\s*(?:CR|complete\s+response)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*%?\s*(?:,|and|\+)\s*(?:PR|partial\s+response)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*%?\s*\)/gi;
  for (const m of norm.matchAll(proseOrrRe)) {
    const idx = m.index ?? 0;
    const orr = parseNum(`${m[1] ?? ""}%`);
    const cr = parseNum(`${m[2] ?? ""}%`);
    const pr = parseNum(`${m[3] ?? ""}%`);
    if (!orr || !cr || !pr) continue;
    const exp = computeRecistOrr(cr.val, pr.val);
    const tol = orr.halfUlp + cr.halfUlp + pr.halfUlp + 0.25;
    if (Math.abs(orr.val - exp) > tol) {
      const key = `prose-orr:${cr.raw}:${pr.raw}:${orr.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `onco-recist-${findings.length + 1}`,
          detector: "trial_oncology_recist",
          label: "RECIST ORR percentage contradicts CR + PR (inline prose)",
          severity: Math.abs(orr.val - exp) >= 2.0 ? "CRITICAL" : "HIGH",
          excerpt: snippetAt(norm, idx, m[0].length),
          reported: `ORR = ${orr.raw}% (CR = ${cr.raw}%, PR = ${pr.raw}%)`,
          computed: `CR + PR = ${exp.toFixed(1)}%`,
          explanation: `In solid-tumor RECIST reporting, ORR = CR + PR = ${exp.toFixed(1)}%, contradicting reported ORR = ${orr.raw}%.`,
          assumption: "Applies to solid-tumor RECIST ORR = CR + PR.",
        });
      }
    }
  }

  return findings;
}

function parseIntCount(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, "");
  if (!/^\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

export function scanTrialConsortPrisma(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:assessed\s+for\s+eligibility|randomi[sz]ed|allocated\s+to|assigned\s+to|lost\s+to\s+follow[- ]?up|consort|prisma|records?\s+(?:were\s+)?identified|duplicates?\s+(?:were\s+)?removed|removing\s+\d+(?:,\d{3})*\s+duplicates?|records?\s+(?:were\s+)?screened|full[- ]?text\s+(?:articles?|reports?)\s+(?:were\s+)?assessed|studies\s+(?:were\s+)?included)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const consortAssessRe =
    /\b(?:a\s+total\s+of\s+)?(\d{1,3}(?:,\d{3})*|\d+)\s+(?:patients?|participants?|subjects?|individuals?|adults?|children|women|men|cases?)\s+(?:were\s+)?assessed\s+for\s+eligibility([^.\n]{0,220}?)(?:of\s+whom\s+|;\s*|,\s*and\s+|,\s*)?(\d{1,3}(?:,\d{3})*|\d+)\s+(?:patients?|participants?|subjects?|individuals?)?\s*(?:were\s+)?excluded([^.\n]{0,220}?)(?:leaving\s+|and\s+|,\s*and\s+|;\s*|resulting\s+in\s+)?(\d{1,3}(?:,\d{3})*|\d+)\s+(?:patients?|participants?|subjects?|individuals?)?\s*(?:were\s+)?randomi[sz]ed\b/gi;
  for (const m of norm.matchAll(consortAssessRe)) {
    const assessed = parseIntCount(m[1] ?? "");
    const mid1 = m[2] ?? "";
    const excluded = parseIntCount(m[3] ?? "");
    const mid2 = m[4] ?? "";
    const randomized = parseIntCount(m[5] ?? "");
    if (assessed === null || excluded === null || randomized === null) continue;
    const mid2NoParen = mid2.replace(/\([^)]*\)/g, " ");
    const hasExtraAttrition =
      /\b(?:run[- ]?in|withdrew|declined|refused|died|lost\s+before|not\s+randomi[sz]ed|not\s+enrolled|failed\s+screening)\b/i.test(
        `${mid1} ${mid2NoParen}`,
      ) && /\b\d+\b/.test(`${mid1} ${mid2NoParen}`);
    if (hasExtraAttrition) continue;
    const expected = assessed - excluded;
    if (expected !== randomized) {
      const idx = m.index ?? 0;
      const key = `consort-elig:${assessed}:${excluded}:${randomized}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `trial-flow-${findings.length + 1}`,
          detector: "trial_consort_prisma",
          label: "CONSORT eligibility flow arithmetic mismatch (assessed − excluded ≠ randomized)",
          severity: "CRITICAL",
          excerpt: snippetAt(norm, idx, m[0].length),
          reported: `Assessed = ${assessed}, Excluded = ${excluded}, Randomized = ${randomized}`,
          computed: `Assessed − Excluded = ${assessed} − ${excluded} = ${expected}`,
          explanation: `In the CONSORT enrollment flow, ${assessed} assessed minus ${excluded} excluded yields ${expected} eligible for randomization, contradicting reported ${randomized} randomized.`,
          assumption: "Applies when the stated exclusion count is the total count of unique participants excluded prior to randomization.",
        });
      }
    }
  }

  const consortStructRe =
    /assessed\s+for\s+eligibility\s*(?:\(\s*n\s*=\s*|[:=]\s*|\t+)(\d{1,3}(?:,\d{3})*|\d+)\)?[^\n]*\n+\s*(?:total\s+)?excluded\s*(?:\(\s*n\s*=\s*|[:=]\s*|\t+)(\d{1,3}(?:,\d{3})*|\d+)\)?(?:[^\n]*\n){1,8}?\s*randomi[sz]ed\s*(?:\(\s*n\s*=\s*|[:=]\s*|\t+)(\d{1,3}(?:,\d{3})*|\d+)\)?/gi;
  for (const m of norm.matchAll(consortStructRe)) {
    const assessed = parseIntCount(m[1] ?? "");
    const excluded = parseIntCount(m[2] ?? "");
    const randomized = parseIntCount(m[3] ?? "");
    if (assessed === null || excluded === null || randomized === null) continue;
    const block = m[0];
    if (/\b(?:run[- ]?in|withdrew\s+before|not\s+randomi[sz]ed|consented)\b/i.test(block)) continue;
    const expected = assessed - excluded;
    if (expected !== randomized) {
      const idx = m.index ?? 0;
      const key = `consort-struct:${assessed}:${excluded}:${randomized}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `trial-flow-${findings.length + 1}`,
          detector: "trial_consort_prisma",
          label: "Structured CONSORT flow mismatch (assessed − excluded ≠ randomized)",
          severity: "CRITICAL",
          excerpt: snippetAt(norm, idx, m[0].length),
          reported: `Assessed = ${assessed}, Excluded = ${excluded}, Randomized = ${randomized}`,
          computed: `Assessed − Excluded = ${expected}`,
          explanation: `Structured CONSORT counts show ${assessed} assessed − ${excluded} excluded = ${expected}, contradicting ${randomized} randomized.`,
          assumption: "Applies to sequential CONSORT enrollment flow stages.",
        });
      }
    }
  }

  const consortAllocRe =
    /\b(?:a\s+total\s+of\s+)?(\d{1,3}(?:,\d{3})*|\d+)\s+(?:patients?|participants?|subjects?|individuals?|adults?|children|women|men|cases?)\s+(?:were\s+)?(?:randomly\s+(?:assigned|allocated)|randomi[sz]ed)(?:\s+in\s+a\s+[\d:]+\s+ratio)?\s+(?:to|into)\s+([^.;\n]{10,240})/gi;
  for (const m of norm.matchAll(consortAllocRe)) {
    const total = parseIntCount(m[1] ?? "");
    const tail = m[2] ?? "";
    if (total === null || total < 4) continue;
    if (
      /\b(?:analy[sz]ed|completed|evaluated|included\s+in\s+(?:the\s+)?(?:final|primary|per[- ]?protocol|modified|mitt)|received|remaining|after\s+exclud|lost\s+to|withdrew|discontinued|dropout|respectively|including|of\s+whom)\b/i.test(
        tail,
      )
    ) {
      continue;
    }
    const armCounts = [...tail.matchAll(/\(\s*n\s*=\s*(\d{1,3}(?:,\d{3})*|\d+)\s*\)/gi)]
      .map((am) => parseIntCount(am[1] ?? ""))
      .filter((x): x is number => x !== null);
    if (armCounts.length < 2) continue;
    const armSum = armCounts.reduce((a, b) => a + b, 0);
    if (armSum !== total) {
      const idx = m.index ?? 0;
      const key = `consort-arms:${total}:${armCounts.join("+")}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `trial-flow-${findings.length + 1}`,
          detector: "trial_consort_prisma",
          label: "CONSORT randomized total does not equal sum of allocated arms",
          severity: "CRITICAL",
          excerpt: snippetAt(norm, idx, m[0].length),
          reported: `Randomized = ${total}; allocated arms = ${armCounts.join(" + ")} = ${armSum}`,
          computed: `Sum of allocated arms must equal ${total} (discrepancy = ${armSum - total})`,
          explanation: `The reported allocated arm sizes (${armCounts.join(" + ")} = ${armSum}) do not sum to the stated randomized total (${total}).`,
          assumption: "Applies when all randomized treatment arms are enumerated immediately after randomization.",
        });
      }
    }
  }

  const consortLossRe =
    /\b(?:of\s+(?:the\s+)?)?(\d{1,3}(?:,\d{3})*|\d+)\s+(?:patients?|participants?|subjects?)\s+(?:were\s+)?(?:allocated|assigned)\s+to\s+[^.;\n]{2,60}?[;,]\s*(\d{1,3}(?:,\d{3})*|\d+)\s+(?:patients?|participants?|subjects?)?\s*(?:were\s+)?(?:lost\s+to\s+follow[- ]?up|discontinued(?:\s+intervention)?)(?:\s+and\s+(\d{1,3}(?:,\d{3})*|\d+)\s+(?:patients?|participants?|subjects?)?\s*(?:were\s+)?(?:lost\s+to\s+follow[- ]?up|discontinued(?:\s+intervention)?|withdrew))?(?:[^.;\n]{0,60}?)(?:leaving\s+|and\s+|,\s*)(\d{1,3}(?:,\d{3})*|\d+)\s+(?:patients?|participants?|subjects?)?\s*(?:were\s+)?(?:analy[sz]ed|included\s+in\s+(?:the\s+)?(?:final\s+)?analysis)\b/gi;
  for (const m of norm.matchAll(consortLossRe)) {
    const idx = m.index ?? 0;
    const allocated = parseIntCount(m[1] ?? "");
    const loss1 = parseIntCount(m[2] ?? "");
    const loss2 = m[3] ? parseIntCount(m[3]) : 0;
    const analyzed = parseIntCount(m[4] ?? "");
    if (allocated === null || loss1 === null || loss2 === null || analyzed === null) continue;
    const clause = m[0];
    if (analyzed > allocated) {
      const key = `consort-an-gt:${allocated}:${analyzed}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `trial-flow-${findings.length + 1}`,
          detector: "trial_consort_prisma",
          label: "CONSORT analyzed count exceeds allocated count",
          severity: "CRITICAL",
          excerpt: snippetAt(norm, idx, clause.length),
          reported: `Allocated = ${allocated}, Analyzed = ${analyzed}`,
          computed: `Analyzed (${analyzed}) must be ≤ Allocated (${allocated})`,
          explanation: `More participants were reported as analyzed (${analyzed}) than were allocated to the arm (${allocated}).`,
          assumption: "Applies to within-arm CONSORT follow-up accounting.",
        });
      }
      continue;
    }
    if (/\b(?:intention[- ]?to[- ]?treat|\bitt\b|protocol\s+violation|missing\s+data|excluded\s+from\s+analysis)\b/i.test(clause)) {
      continue;
    }
    if (analyzed === allocated) continue;
    const expected = allocated - loss1 - loss2;
    if (expected !== analyzed) {
      const key = `consort-loss:${allocated}:${loss1}:${loss2}:${analyzed}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `trial-flow-${findings.length + 1}`,
          detector: "trial_consort_prisma",
          label: "CONSORT follow-up subtraction mismatch (allocated − lost/discontinued ≠ analyzed)",
          severity: "HIGH",
          excerpt: snippetAt(norm, idx, clause.length),
          reported: `Allocated = ${allocated}, Lost/Discontinued = ${loss1 + loss2}, Analyzed = ${analyzed}`,
          computed: `Allocated − Lost/Discontinued = ${expected}`,
          explanation: `Subtracting ${loss1 + loss2} lost/discontinued from ${allocated} allocated yields ${expected} remaining for analysis, contradicting reported ${analyzed}.`,
          assumption: "Applies to exhaustive per-protocol/complete-case attrition statements without ITT carry-forward or unstated exclusions.",
        });
      }
    }
  }

  const prismaIdDupScreenRe =
    /\b(?:a\s+total\s+of\s+)?(\d{1,3}(?:,\d{3})*|\d+)\s+(?:records?|articles?|citations?|studies|references?)\s+(?:were\s+)?identified\s+(?:through|from|via)\s+[^.\n]{3,80}?(?:\band\s+(\d{1,3}(?:,\d{3})*|\d+)\s+(?:additional\s+)?(?:records?|articles?|studies|citations?)\s+(?:were\s+)?(?:identified\s+)?(?:through|from|via)\s+other\s+sources)?[^.\n]{0,40}?\.\s*(?:After\s+(?:removing|removal\s+of)\s+(\d{1,3}(?:,\d{3})*|\d+)\s+duplicates?|(\d{1,3}(?:,\d{3})*|\d+)\s+duplicates?\s+(?:were\s+)?removed)[^.\n]{0,60}?(?:leaving\s+|,\s*|and\s+)?(\d{1,3}(?:,\d{3})*|\d+)\s+(?:unique\s+)?(?:records?|articles?|citations?|titles?\s+and\s+abstracts?)\s+(?:were\s+)?screened\b/gi;
  for (const m of norm.matchAll(prismaIdDupScreenRe)) {
    const idx = m.index ?? 0;
    const identified = parseIntCount(m[1] ?? "");
    const otherSrc = m[2] ? parseIntCount(m[2]) : 0;
    const dups = parseIntCount(m[3] ?? m[4] ?? "");
    const screened = parseIntCount(m[5] ?? "");
    if (identified === null || otherSrc === null || dups === null || screened === null) continue;
    if (/\b(?:automation\s+tools?|removed\s+for\s+other\s+reasons?|marked\s+as\s+ineligible)\b/i.test(m[0])) continue;
    const expected = identified + otherSrc - dups;
    if (expected !== screened) {
      const key = `prisma-id:${identified}:${otherSrc}:${dups}:${screened}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `trial-flow-${findings.length + 1}`,
          detector: "trial_consort_prisma",
          label: "PRISMA identification flow mismatch (identified − duplicates ≠ screened)",
          severity: "CRITICAL",
          excerpt: snippetAt(norm, idx, m[0].length),
          reported: `Identified = ${identified}${otherSrc > 0 ? ` + ${otherSrc}` : ""}, Duplicates = ${dups}, Screened = ${screened}`,
          computed: `Identified − Duplicates = ${expected}`,
          explanation: `In the PRISMA screening flow, ${identified + otherSrc} identified records minus ${dups} duplicates yields ${expected} unique records to screen, contradicting reported ${screened}.`,
          assumption: "Applies when no additional pre-screening removals (e.g., automation tools) occurred between deduplication and screening.",
        });
      }
    }
  }

  const prismaScreenFtRe =
    /\b(\d{1,3}(?:,\d{3})*|\d+)\s+(?:unique\s+)?(?:records?|articles?|titles?\s+and\s+abstracts?)\s+(?:were\s+)?screened[^.\n]{0,80}?(?:of\s+which\s+|,\s*|and\s+)?(\d{1,3}(?:,\d{3})*|\d+)\s+(?:records?|articles?)?\s*(?:were\s+)?excluded[^.\n]{0,80}?(?:leaving\s+|and\s+|,\s*)?(\d{1,3}(?:,\d{3})*|\d+)\s+(?:full[- ]?text\s+(?:articles?|reports?|papers?))\s+(?:were\s+)?assessed\s+for\s+eligibility\b/gi;
  for (const m of norm.matchAll(prismaScreenFtRe)) {
    const idx = m.index ?? 0;
    const screened = parseIntCount(m[1] ?? "");
    const excluded = parseIntCount(m[2] ?? "");
    const ftAssessed = parseIntCount(m[3] ?? "");
    if (screened === null || excluded === null || ftAssessed === null) continue;
    if (/\b(?:not\s+retrieved|could\s+not\s+be\s+retrieved|unavailable|sought\s+for\s+retrieval)\b/i.test(m[0])) {
      continue;
    }
    const expected = screened - excluded;
    if (expected !== ftAssessed) {
      const key = `prisma-scr:${screened}:${excluded}:${ftAssessed}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `trial-flow-${findings.length + 1}`,
          detector: "trial_consort_prisma",
          label: "PRISMA screening flow mismatch (screened − excluded ≠ full-text assessed)",
          severity: "CRITICAL",
          excerpt: snippetAt(norm, idx, m[0].length),
          reported: `Screened = ${screened}, Excluded = ${excluded}, Full-text assessed = ${ftAssessed}`,
          computed: `Screened − Excluded = ${expected}`,
          explanation: `In the PRISMA screening stage, ${screened} screened minus ${excluded} excluded yields ${expected} full-text articles for eligibility assessment, contradicting reported ${ftAssessed}.`,
          assumption: "Applies when all non-excluded records were retrieved for full-text eligibility assessment (no unretrieved reports).",
        });
      }
    }
  }

  const prismaFtInclRe =
    /\b(\d{1,3}(?:,\d{3})*|\d+)\s+(?:full[- ]?text\s+(?:articles?|reports?|papers?))\s+(?:were\s+)?assessed\s+for\s+eligibility[^.\n]{0,80}?(?:of\s+which\s+|,\s*|;\s*|and\s+)?(\d{1,3}(?:,\d{3})*|\d+)\s+(?:full[- ]?text\s+)?(?:articles?|reports?|papers?)?\s*(?:were\s+)?excluded(?:\s+with\s+reasons?)?[^.\n]{0,90}?(?:leaving\s+|and\s+|,\s*)?(\d{1,3}(?:,\d{3})*|\d+)\s+(?:studies|articles?|reports?|trials?)\s+(?:were\s+)?included\s+in\s+(?:the\s+)?(?:systematic\s+review|qualitative\s+synthesis|review|final\s+analysis)\b/gi;
  for (const m of norm.matchAll(prismaFtInclRe)) {
    const idx = m.index ?? 0;
    const assessed = parseIntCount(m[1] ?? "");
    const excluded = parseIntCount(m[2] ?? "");
    const included = parseIntCount(m[3] ?? "");
    if (assessed === null || excluded === null || included === null) continue;
    const wide = norm.slice(Math.max(0, idx - 40), Math.min(norm.length, idx + m[0].length + 90));
    if (
      /\b(?:previous\s+version|citation\s+search|hand\s+search|reference\s+list|other\s+methods|additional\s+studies|representing\s+\d+\s+studies|\(\s*\d+\s+reports?\s*\)|meta[- ]?analysis|quantitative\s+synthesis)\b/i.test(
        wide,
      )
    ) {
      continue;
    }
    const expected = assessed - excluded;
    if (expected !== included) {
      const key = `prisma-ft:${assessed}:${excluded}:${included}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `trial-flow-${findings.length + 1}`,
          detector: "trial_consort_prisma",
          label: "PRISMA full-text flow mismatch (assessed − excluded ≠ included)",
          severity: "CRITICAL",
          excerpt: snippetAt(norm, idx, m[0].length),
          reported: `Full-text assessed = ${assessed}, Excluded = ${excluded}, Included = ${included}`,
          computed: `Full-text assessed − Excluded = ${expected}`,
          explanation: `In the PRISMA eligibility stage, ${assessed} full-text articles assessed minus ${excluded} excluded yields ${expected} included, contradicting reported ${included}.`,
          assumption: "Applies to 1:1 article-to-study PRISMA flow without added citation-search/previous-review studies or multi-report merges.",
        });
      }
    }
  }

  return findings;
}

type LipidKey = "tc" | "hdl" | "ldl" | "tg";
type BpKey = "sbp" | "dbp" | "map";
type ElecKey = "na" | "cl" | "hco3" | "k" | "ag";
type MacroKey = "kcal" | "carb" | "pro" | "fat" | "alc" | "fiber";

function classifyLipid(raw: string): LipidKey | null {
  const s = cleanHdr(raw);
  if (!s || /\b(?:ratio|non-?hdl|\/hdl|\/ldl|remnant|apo|change|delta|Δ|diff|p[- ]?val|sd|se|iqr)\b/i.test(s)) {
    return null;
  }
  if (/^(?:tc|total\s+cholesterol|t-?chol)(?:\s*(?:\([^)]*\)|,\s*(?:mg\/dl|mmol\/l)))?$/i.test(s)) return "tc";
  if (/^(?:hdl|hdl-?c|hdl\s+cholesterol)(?:\s*(?:\([^)]*\)|,\s*(?:mg\/dl|mmol\/l)))?$/i.test(s)) return "hdl";
  if (/^(?:ldl|ldl-?c|ldl\s+cholesterol)(?:\s*(?:\([^)]*\)|,\s*(?:mg\/dl|mmol\/l)))?$/i.test(s)) return "ldl";
  if (/^(?:tg|triglycerides?)(?:\s*(?:\([^)]*\)|,\s*(?:mg\/dl|mmol\/l)))?$/i.test(s)) return "tg";
  return null;
}

function classifyBp(raw: string): BpKey | null {
  const s = cleanHdr(raw);
  if (!s || /\b(?:change|delta|Δ|diff|variability|cv|sd|se|p[- ]?val|central|invasive|ratio|target)\b/i.test(s)) {
    return null;
  }
  if (/^(?:sbp|systolic\s+(?:bp|blood\s+pressure))(?:\s*(?:\([^)]*\)|,\s*mm\s*hg))?$/i.test(s)) return "sbp";
  if (/^(?:dbp|diastolic\s+(?:bp|blood\s+pressure))(?:\s*(?:\([^)]*\)|,\s*mm\s*hg))?$/i.test(s)) return "dbp";
  if (/^(?:map|mean\s+arterial\s+(?:pressure|bp))(?:\s*(?:\([^)]*\)|,\s*mm\s*hg))?$/i.test(s)) return "map";
  return null;
}

function classifyElectrolyte(raw: string): ElecKey | null {
  const s = cleanHdr(raw);
  if (!s || /\b(?:change|delta|Δ|diff|corrected|cag|acag|albumin|ratio|urine|urinary|fractional|fe|p[- ]?val)\b/i.test(s)) {
    return null;
  }
  if (/^(?:na\+?|sodium|serum\s+na\+?)(?:\s*(?:\([^)]*\)|,\s*(?:meq\/l|mmol\/l)))?$/i.test(s)) return "na";
  if (/^(?:cl[-−]?|chloride|serum\s+cl[-−]?)(?:\s*(?:\([^)]*\)|,\s*(?:meq\/l|mmol\/l)))?$/i.test(s)) return "cl";
  if (/^(?:hco3[-−]?|hco₃[-−]?|bicarbonate|serum\s+hco3[-−]?|tco2)(?:\s*(?:\([^)]*\)|,\s*(?:meq\/l|mmol\/l)))?$/i.test(s)) {
    return "hco3";
  }
  if (/^(?:k\+?|potassium|serum\s+k\+?)(?:\s*(?:\([^)]*\)|,\s*(?:meq\/l|mmol\/l)))?$/i.test(s)) return "k";
  if (/^(?:ag|anion\s+gap)(?:\s*(?:\([^)]*\)|,\s*(?:meq\/l|mmol\/l)))?$/i.test(s)) return "ag";
  return null;
}

function classifyMacro(raw: string): MacroKey | null {
  const s = cleanHdr(raw);
  if (!s || /%|percent|\/kg|ratio|change|delta|Δ|diff|p[- ]?val|score|index/i.test(s)) return null;
  if (/^(?:energy|calories?|total\s+energy|caloric\s+intake|kcal)(?:\s*(?:\([^)]*\)|,\s*(?:kcal|kj)(?:\/d(?:ay)?)?))?$/i.test(s)) {
    return "kcal";
  }
  if (/^(?:carbohydrates?|carbs?|cho|total\s+carbohydrates?)(?:\s*(?:\([^)]*\)|,\s*g(?:\/d(?:ay)?)?))?$/i.test(s)) {
    return "carb";
  }
  if (/^(?:protein|total\s+protein)(?:\s*(?:\([^)]*\)|,\s*g(?:\/d(?:ay)?)?))?$/i.test(s)) return "pro";
  if (/^(?:fat|total\s+fat|lipids?|dietary\s+fat)(?:\s*(?:\([^)]*\)|,\s*g(?:\/d(?:ay)?)?))?$/i.test(s)) return "fat";
  if (/^(?:alcohol|ethanol)(?:\s*(?:\([^)]*\)|,\s*g(?:\/d(?:ay)?)?))?$/i.test(s)) return "alc";
  if (/^(?:fiber|fibre|dietary\s+fiber|total\s+fiber)(?:\s*(?:\([^)]*\)|,\s*g(?:\/d(?:ay)?)?))?$/i.test(s)) {
    return "fiber";
  }
  return null;
}

const SUMMARY_STAT_CTX_RE =
  /\b(?:median|iqr|interquartile|geometric\s+mean|change\s+from\s+baseline|mean\s+change|difference\s+from)\b/i;

const INDIVIDUAL_ROW_RE =
  /^(?:patient|case|subject|participant|volunteer|donor|pt\.?|subj\.?|id)\s*#?\s*[a-z0-9-]+$|^#?\d{1,3}$|^[ps]\d{1,3}$/i;

const GROUP_SUMMARY_CUE_RE =
  /\b(?:mean|sd|s\.d\.|se|sem|median|iqr|group|arm|cohort|control|placebo|treatment|intervention|total|overall|all\s+patients|n\s*=|±)\b/i;

const PHYSIO_NON_CONC_COL_RE =
  /\b(?:p[- ]?val(?:ue)?s?|p[- ]?(?:for[- ]?)?trend|diff|change|delta|Δ|t[- ]?stat|z[- ]?stat|ci\b|duration|half[- ]?life|lifespan|life\s+span|exposure[- ]?period|follow[- ]?up|time|window|lag|period|sample\s+size|\bn\b|correlation|beta|coef|odds\s+ratio|hazard\s+ratio|risk\s+ratio|irr\b|rr\b|hr\b|or\b|threshold|cutoff|cut-?off)\b|^(?:overall\s+)?p$/i;

const PHYSIO_TIME_UNIT_RE =
  /\b(?:days?|weeks?|wks?|months?|mos?|years?|yrs?|hours?|hrs?|min(?:utes?)?|sec(?:onds?)?)\b/i;

function parsePhysioCellNum(raw: string): NumVal | null {
  if (PHYSIO_TIME_UNIT_RE.test(raw)) return null;
  return parseNumAllowUnitSuffix(raw);
}

export function scanClinicalPhysioMetabolic(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:ldl|hdl|triglyceride|total\s+cholesterol|\btc\b|\btg\b|friedewald|mean\s+arterial\s+pressure|\bmap\b|\bsbp\b|\bdbp\b|systolic|diastolic|anion\s+gap|bicarbonate|hco3|hco₃|carbohydrate|protein|kcal|kilocalorie|atwater|\bbmi\b|body\s+mass\s+index)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const checkLipidBundle = (
    tblId: number,
    tag: string,
    tc: NumVal,
    hdl: NumVal,
    ldl: NumVal,
    tg: NumVal,
    unitHint: string,
    ctx: string,
    excerpt: string,
  ) => {
    if (SUMMARY_STAT_CTX_RE.test(ctx)) return;
    if (
      /\b(?:odds\s+ratio|hazard\s+ratio|risk\s+ratio|relative\s+risk|\ba?or\b|\ba?hr\b|\ba?rr\b|95\s*%\s*ci|confidence\s+interval|univariable|multivariable|univariate\s+(?:logistic|cox)|multivariate\s+(?:logistic|cox)|logistic\s+regression|cox\s+(?:regression|proportional)|regression\s+model)\b/i.test(
        ctx,
      )
    ) {
      return;
    }
    if (
      /\b(?:direct\s+ldl|direct\s+assay|direct\s+measurement|enzymatic\s+direct|homogeneous|ultracentrifug|beta[- ]?quant|martin[- /]?hopkins|sampson|nih\s+equation|\bnmr\b|non[- ]?fasting)\b/i.test(
        ctx,
      )
    ) {
      return;
    }
    if (tc.val <= 0 || hdl.val <= 0 || ldl.val <= 0 || tg.val <= 0) return;

    let unit: "mgdl" | "mmoll" | null = null;
    if (/mmol\s*\/\s*l/i.test(unitHint)) unit = "mmoll";
    else if (/mg\s*\/\s*dl/i.test(unitHint)) unit = "mgdl";
    else if (tc.val >= 60 && tc.val <= 600 && hdl.val >= 10 && hdl.val <= 150) unit = "mgdl";
    else if (tc.val >= 1.5 && tc.val <= 16 && hdl.val >= 0.25 && hdl.val <= 4.0) unit = "mmoll";
    if (!unit) return;

    const tgLimit = unit === "mgdl" ? 400 : 4.52;
    const isExplicitFriedewald = /\bfriedewald\b/i.test(ctx);

    const sumTol = tc.halfUlp + hdl.halfUlp + ldl.halfUlp + (unit === "mgdl" ? Math.max(8, 0.05 * tc.val) : Math.max(0.22, 0.05 * tc.val));
    if (ldl.val + hdl.val > tc.val + sumTol) {
      const key = `lipid-sum:${tblId}:${tag}:${tc.raw}:${hdl.raw}:${ldl.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `physio-met-${findings.length + 1}`,
          detector: "clinical_physio_metabolic",
          label: `Lipid conservation violated: LDL + HDL exceeds Total Cholesterol (${tag})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 200),
          reported: `TC = ${tc.raw}, HDL = ${hdl.raw}, LDL = ${ldl.raw} (${unit === "mgdl" ? "mg/dL" : "mmol/L"})`,
          computed: `LDL + HDL = ${(ldl.val + hdl.val).toFixed(1)} > TC (${tc.raw}); TC = LDL + HDL + VLDL requires LDL + HDL ≤ TC`,
          explanation: `Because total cholesterol equals LDL + HDL + VLDL (and VLDL > 0), LDL + HDL (${(ldl.val + hdl.val).toFixed(1)}) cannot exceed TC (${tc.raw}).`,
          assumption: "Applies to fasting lipid profiles in matching units (holds for both individual values and group arithmetic means).",
        });
      }
      return;
    }

    if (tg.val >= tgLimit) return;
    if (!isExplicitFriedewald && tg.val >= (unit === "mgdl" ? 300 : 3.4)) return;

    const div = unit === "mgdl" ? 5 : 2.2;
    const expLdl =
      unit === "mgdl"
        ? computeFriedewaldLdlMgDl(tc.val, hdl.val, tg.val)
        : computeFriedewaldLdlMmolL(tc.val, hdl.val, tg.val);
    const expLo = tc.val - tc.halfUlp - (hdl.val + hdl.halfUlp) - (tg.val + tg.halfUlp) / div;
    const expHi = tc.val + tc.halfUlp - (hdl.val - hdl.halfUlp) - (tg.val - tg.halfUlp) / div;

    if (isExplicitFriedewald) {
      const slack = Math.max(unit === "mgdl" ? 2.0 : 0.06, 0.03 * Math.max(expLdl, 1));
      if (!intervalsOverlap(expLo, expHi, ldl.val - ldl.halfUlp, ldl.val + ldl.halfUlp, slack)) {
        const key = `friedewald:${tblId}:${tag}:${tc.raw}:${hdl.raw}:${tg.raw}:${ldl.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `physio-met-${findings.length + 1}`,
            detector: "clinical_physio_metabolic",
            label: `Friedewald LDL contradicts TC − HDL − TG/${div} (${tag})`,
            severity: Math.abs(ldl.val - expLdl) >= (unit === "mgdl" ? 15 : 0.4) ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 200),
            reported: `TC = ${tc.raw}, HDL = ${hdl.raw}, TG = ${tg.raw}, LDL = ${ldl.raw}`,
            computed: `Friedewald LDL = ${expLdl.toFixed(unit === "mgdl" ? 1 : 2)} ${unit === "mgdl" ? "mg/dL" : "mmol/L"}`,
            explanation: `By the linear Friedewald formula, LDL = TC − HDL − TG/${div} = ${expLdl.toFixed(unit === "mgdl" ? 1 : 2)}, contradicting printed LDL = ${ldl.raw}.`,
            assumption: `Applies when LDL is calculated via Friedewald with TG < ${tgLimit} ${unit === "mgdl" ? "mg/dL" : "mmol/L"} (holds for arithmetic means).`,
          });
        }
      }
      return;
    }

    const altDivLo = unit === "mgdl" ? 3.5 : 1.5;
    const altDivHi = unit === "mgdl" ? 9.0 : 4.0;
    const broadLo = tc.val - tc.halfUlp - (hdl.val + hdl.halfUlp) - (tg.val + tg.halfUlp) / altDivLo;
    const broadHi = tc.val + tc.halfUlp - (hdl.val - hdl.halfUlp) - (tg.val - tg.halfUlp) / altDivHi;
    const broadSlack = Math.max(unit === "mgdl" ? 18 : 0.48, 0.18 * Math.max(expLdl, ldl.val, 1));
    if (!intervalsOverlap(broadLo, broadHi, ldl.val - ldl.halfUlp, ldl.val + ldl.halfUlp, broadSlack)) {
      const key = `friedewald-broad:${tblId}:${tag}:${tc.raw}:${hdl.raw}:${tg.raw}:${ldl.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `physio-met-${findings.length + 1}`,
          detector: "clinical_physio_metabolic",
          label: `LDL-C strongly contradicts Friedewald / Martin–Hopkins lipid closure (${tag})`,
          severity: "HIGH",
          excerpt: excerpt.slice(0, 200),
          reported: `TC = ${tc.raw}, HDL = ${hdl.raw}, TG = ${tg.raw}, LDL = ${ldl.raw}`,
          computed: `Friedewald LDL = ${expLdl.toFixed(unit === "mgdl" ? 1 : 2)} (broad equation range [${broadLo.toFixed(1)}, ${broadHi.toFixed(1)}])`,
          explanation: `Reported LDL (${ldl.raw}) diverges sharply from TC − HDL − TG/${div} = ${expLdl.toFixed(unit === "mgdl" ? 1 : 2)} and lies outside both Friedewald and Martin–Hopkins/Sampson plausible bounds.`,
          assumption: "Applies to fasting lipid panels in matching units (excludes TG ≥ 300 mg/dL, medians, and stated direct LDL assays).",
        });
      }
    }
  };

  const checkBpBundle = (
    tblId: number,
    tag: string,
    sbp: NumVal,
    dbp: NumVal,
    map: NumVal,
    ctx: string,
    excerpt: string,
  ) => {
    if (SUMMARY_STAT_CTX_RE.test(ctx)) return;
    if (
      /\b(?:invasive|arterial\s+(?:line|catheter)|radial\s+artery|waveform|oscillometric|razminia|pulse\s+wave|sphygmocor|applanation|central\s+map|0\.4\s*\*|0\.33\s*\+)\b/i.test(
        ctx,
      )
    ) {
      return;
    }
    if (sbp.val < 40 || sbp.val > 300 || dbp.val < 20 || dbp.val > 200 || map.val < 20 || map.val > 250) return;

    if (sbp.val + sbp.halfUlp < dbp.val - dbp.halfUlp - 0.5) {
      const key = `bp-sbp-dbp:${tblId}:${tag}:${sbp.raw}:${dbp.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `physio-met-${findings.length + 1}`,
          detector: "clinical_physio_metabolic",
          label: `Impossible blood pressure ordering: SBP < DBP (${tag})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 200),
          reported: `SBP = ${sbp.raw}, DBP = ${dbp.raw}`,
          computed: "SBP ≥ DBP always",
          explanation: `Systolic blood pressure (${sbp.raw} mmHg) cannot be lower than diastolic blood pressure (${dbp.raw} mmHg).`,
          assumption: "Applies to arterial blood pressure measurements in mmHg.",
        });
      }
      return;
    }

    const boundTol = map.halfUlp + Math.max(sbp.halfUlp, dbp.halfUlp) + 0.5;
    if (map.val < dbp.val - boundTol || map.val > sbp.val + boundTol) {
      const key = `bp-map-oob:${tblId}:${tag}:${sbp.raw}:${dbp.raw}:${map.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `physio-met-${findings.length + 1}`,
          detector: "clinical_physio_metabolic",
          label: `Impossible MAP outside [DBP, SBP] (${tag})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 200),
          reported: `SBP = ${sbp.raw}, DBP = ${dbp.raw}, MAP = ${map.raw}`,
          computed: `DBP (${dbp.raw}) ≤ MAP ≤ SBP (${sbp.raw}) always`,
          explanation: `Mean arterial pressure (${map.raw} mmHg) must lie between DBP (${dbp.raw}) and SBP (${sbp.raw}).`,
          assumption: "Applies to arterial blood pressure summaries in matching units.",
        });
      }
      return;
    }

    const expMap = computeMap(sbp.val, dbp.val);
    const pp = sbp.val - dbp.val;
    const explicitFormula = /\bdbp\s*\+\s*\(?sbp\s*[-−]\s*dbp\)?\s*\/\s*3|\(\s*sbp\s*\+\s*2\s*[·*×]?\s*dbp\s*\)\s*\/\s*3/i.test(ctx);
    const ffLo = explicitFormula ? 1 / 3 : 0.28;
    const ffHi = explicitFormula ? 1 / 3 : 0.45;
    const expLo = dbp.val - dbp.halfUlp + ffLo * Math.max(0, pp - sbp.halfUlp - dbp.halfUlp);
    const expHi = dbp.val + dbp.halfUlp + ffHi * (pp + sbp.halfUlp + dbp.halfUlp);
    const slack = explicitFormula ? 1.5 : 2.5;
    if (!intervalsOverlap(expLo, expHi, map.val - map.halfUlp, map.val + map.halfUlp, slack)) {
      const key = `bp-map:${tblId}:${tag}:${sbp.raw}:${dbp.raw}:${map.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `physio-met-${findings.length + 1}`,
          detector: "clinical_physio_metabolic",
          label: `Mean arterial pressure contradicts DBP + (SBP − DBP)/3 (${tag})`,
          severity: Math.abs(map.val - expMap) >= 8 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 200),
          reported: `SBP = ${sbp.raw}, DBP = ${dbp.raw}, MAP = ${map.raw} mmHg`,
          computed: `MAP = DBP + (SBP − DBP)/3 = ${expMap.toFixed(1)} mmHg (plausible form-factor range [${expLo.toFixed(1)}, ${expHi.toFixed(1)}])`,
          explanation: `From SBP = ${sbp.raw} and DBP = ${dbp.raw}, standard MAP = ${expMap.toFixed(1)} mmHg, contradicting printed MAP = ${map.raw} mmHg even after allowing waveform form-factor variation.`,
          assumption: "Applies to standard cuff-derived MAP = DBP + (SBP − DBP)/3 (linear, holds on arithmetic means; excludes invasive/oscillometric/median tables).",
        });
      }
    }
  };

  const docHasIcuExtremaLabs =
    /\b(?:mimic[- ]?(?:iii|iv|3|4)|eicu|icu\s+admission|intensive\s+care\s+unit)\b/i.test(norm) &&
    /\b(?:most\s+severe|highest\s+or\s+lowest|maximum\s+or\s+minimum|worst\s+(?:value|laboratory|lab|result)|max(?:imum)?\s+anion\s+gap|min(?:imum)?\s+bicarbonate|extreme\s+value)\b/i.test(
      norm,
    );

  const checkAnionGapBundle = (
    tblId: number,
    tag: string,
    na: NumVal,
    cl: NumVal,
    hco3: NumVal,
    ag: NumVal,
    k: NumVal | null,
    ctx: string,
    excerpt: string,
  ) => {
    if (docHasIcuExtremaLabs || SUMMARY_STAT_CTX_RE.test(ctx)) return;
    if (
      /\b(?:albumin[- ]?corrected|corrected\s+anion\s+gap|\bcag\b|\bacag\b|k[- ]?inclusive|including\s+potassium|na\s*\+\s*k|strong\s+ion|\bsid\b|\bsig\b|delta\s+gap)\b/i.test(
        ctx,
      )
    ) {
      return;
    }
    if (na.val < 100 || na.val > 180 || cl.val < 60 || cl.val > 140 || hco3.val < 2 || hco3.val > 55) return;

    const expAg = computeAnionGap(na.val, cl.val, hco3.val);
    const expLo = na.val - na.halfUlp - (cl.val + cl.halfUlp) - (hco3.val + hco3.halfUlp);
    const expHi = na.val + na.halfUlp - (cl.val - cl.halfUlp) - (hco3.val - hco3.halfUlp);
    const slack = 1.2;
    const okStd = intervalsOverlap(expLo, expHi, ag.val - ag.halfUlp, ag.val + ag.halfUlp, slack);
    if (okStd) return;

    if (k && k.val >= 1.5 && k.val <= 10) {
      const kLo = expLo + (k.val - k.halfUlp);
      const kHi = expHi + (k.val + k.halfUlp);
      if (intervalsOverlap(kLo, kHi, ag.val - ag.halfUlp, ag.val + ag.halfUlp, slack)) return;
    }

    const key = `ag:${tblId}:${tag}:${na.raw}:${cl.raw}:${hco3.raw}:${ag.raw}`;
    if (!seen.has(key)) {
      seen.add(key);
      findings.push({
        id: `physio-met-${findings.length + 1}`,
        detector: "clinical_physio_metabolic",
        label: `Anion gap contradicts Na⁺ − (Cl⁻ + HCO3⁻) (${tag})`,
        severity: Math.abs(ag.val - expAg) >= 4 ? "CRITICAL" : "HIGH",
        excerpt: excerpt.slice(0, 200),
        reported: `Na = ${na.raw}, Cl = ${cl.raw}, HCO3 = ${hco3.raw}, AG = ${ag.raw}`,
        computed: `Na − (Cl + HCO3) = ${expAg.toFixed(1)} mEq/L (rounding interval [${expLo.toFixed(1)}, ${expHi.toFixed(1)}])`,
        explanation: `From Na = ${na.raw}, Cl = ${cl.raw}, and HCO3 = ${hco3.raw}, the uncorrected anion gap is ${expAg.toFixed(1)} mEq/L, contradicting printed AG = ${ag.raw}.`,
        assumption: "Applies to uncorrected serum anion gap Na⁺ − (Cl⁻ + HCO3⁻) (excludes albumin-corrected and potassium-inclusive AG).",
      });
    }
  };

  const checkAtwaterBundle = (
    tblId: number,
    tag: string,
    kcalRaw: NumVal,
    carb: NumVal,
    pro: NumVal,
    fat: NumVal,
    alc: NumVal | null,
    fiber: NumVal | null,
    kcalUnitText: string,
    ctx: string,
    excerpt: string,
  ) => {
    if (SUMMARY_STAT_CTX_RE.test(ctx)) return;
    if (carb.val < 0 || pro.val < 0 || fat.val < 0 || kcalRaw.val <= 0) return;
    const isKj = /\bkj\b|kilojoule/i.test(kcalUnitText) && !/\bkcal\b/i.test(kcalUnitText);
    const alcVal = alc ? alc.val : 0;
    const atwater = computeAtwaterKcal(carb.val, pro.val, fat.val, alcVal);
    if (atwater < 20) return;

    let kcalVal = isKj ? kcalRaw.val / 4.184 : kcalRaw.val;
    let kcalHalf = isKj ? kcalRaw.halfUlp / 4.184 : kcalRaw.halfUlp;
    if (!isKj && !/\bkcal\b/i.test(kcalUnitText)) {
      const ratioToAtwater = kcalVal / atwater;
      if (ratioToAtwater >= 3.6 && ratioToAtwater <= 4.7) {
        kcalVal = kcalRaw.val / 4.184;
        kcalHalf = kcalRaw.halfUlp / 4.184;
      }
    }

    const fiberVal = fiber ? Math.min(fiber.val, carb.val) : 0;
    const availCarb = Math.max(0, carb.val - fiberVal);
    const lo =
      fiber !== null
        ? 3.5 * Math.max(0, availCarb - carb.halfUlp) +
          3.6 * Math.max(0, pro.val - pro.halfUlp) +
          8.3 * Math.max(0, fat.val - fat.halfUlp) +
          6.8 * Math.max(0, alcVal - (alc?.halfUlp ?? 0))
        : 3.1 * Math.max(0, carb.val - carb.halfUlp) +
          3.5 * Math.max(0, pro.val - pro.halfUlp) +
          8.2 * Math.max(0, fat.val - fat.halfUlp) +
          6.8 * Math.max(0, alcVal - (alc?.halfUlp ?? 0));
    const dietBonus = alc === null && /\b(?:dietary|daily|intake|ffq|recall|24[- ]?h)\b/i.test(ctx) ? Math.max(150, 0.15 * atwater) : 0;
    const hi =
      4.25 * (carb.val + carb.halfUlp) +
      4.3 * (pro.val + pro.halfUlp) +
      9.4 * (fat.val + fat.halfUlp) +
      7.2 * (alcVal + (alc?.halfUlp ?? 0)) +
      dietBonus;
    const pad = Math.max(30, 0.08 * atwater);

    if (!intervalsOverlap(lo - pad, hi + pad, kcalVal - kcalHalf, kcalVal + kcalHalf, 0)) {
      const key = `atwater:${tblId}:${tag}:${carb.raw}:${pro.raw}:${fat.raw}:${kcalRaw.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `physio-met-${findings.length + 1}`,
          detector: "clinical_physio_metabolic",
          label: `Energy intake contradicts Atwater 4C + 4P + 9F macronutrient sum (${tag})`,
          severity: Math.abs(kcalVal - atwater) / atwater >= 0.35 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 200),
          reported: `Carb = ${carb.raw} g, Protein = ${pro.raw} g, Fat = ${fat.raw} g${alc ? `, Alcohol = ${alc.raw} g` : ""}, Energy = ${kcalRaw.raw}${isKj ? " kJ" : " kcal"}`,
          computed: `Atwater 4C + 4P + 9F${alc ? " + 7A" : ""} = ${atwater.toFixed(0)} kcal (wide fiber/factor range [${Math.max(0, lo - pad).toFixed(0)}, ${(hi + pad).toFixed(0)}] kcal)`,
          explanation: `From macronutrients (${carb.raw} g carb, ${pro.raw} g protein, ${fat.raw} g fat${alc ? `, ${alc.raw} g alcohol` : ""}), Atwater energy is ${atwater.toFixed(0)} kcal, contradicting reported ${kcalVal.toFixed(0)} kcal even after wide fiber/polyol and specific-factor allowance.`,
          assumption: "Applies to matching-unit energy (kcal or kJ) and gram macronutrients (excludes %E and per-kg densities).",
        });
      }
    }
  };

  const checkIndividualBmi = (
    tblId: number,
    tag: string,
    weight: NumVal,
    height: NumVal,
    bmi: NumVal,
    wCellText: string,
    wHdrText: string,
    hCellText: string,
    hHdrText: string,
    excerpt: string,
  ) => {
    if (weight.val <= 0 || height.val <= 0 || bmi.val <= 0) return;
    const wUnitText = /\b(?:kg|lb|lbs|pounds?)\b/i.test(wCellText) ? wCellText : wHdrText;
    const hUnitText = /\b(?:cm|m|in|inch|inches|ft)\b/i.test(hCellText) ? hCellText : hHdrText;
    let wKg = weight.val;
    let wHalf = weight.halfUlp;
    if (/\b(?:lb|lbs|pounds?)\b/i.test(wUnitText)) {
      wKg = weight.val * 0.45359237;
      wHalf = weight.halfUlp * 0.45359237;
    }
    let hM = height.val;
    let hHalf = height.halfUlp;
    if (/\b(?:in|inch|inches)\b/i.test(hUnitText)) {
      hM = height.val * 0.0254;
      hHalf = height.halfUlp * 0.0254;
    } else if (
      /\bcm\b/i.test(hUnitText) ||
      (!/\b(?:m|in|inch|inches|ft)\b/i.test(hUnitText) && height.val >= 90 && height.val <= 240)
    ) {
      hM = height.val / 100;
      hHalf = height.halfUlp / 100;
    }
    if (wKg < 15 || wKg > 350 || hM < 0.8 || hM > 2.5) return;

    const expBmi = computeBmi(wKg, hM);
    const expLo = computeBmi(Math.max(1, wKg - wHalf), hM + hHalf);
    const expHi = computeBmi(wKg + wHalf, Math.max(0.5, hM - hHalf));
    const slack = 0.25;
    if (!intervalsOverlap(expLo, expHi, bmi.val - bmi.halfUlp, bmi.val + bmi.halfUlp, slack)) {
      const key = `bmi-ind:${tblId}:${tag}:${weight.raw}:${height.raw}:${bmi.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `physio-met-${findings.length + 1}`,
          detector: "clinical_physio_metabolic",
          label: `Individual BMI contradicts weight / height² (${tag})`,
          severity: Math.abs(bmi.val - expBmi) >= 2.0 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 200),
          reported: `Weight = ${weight.raw}, Height = ${height.raw}, BMI = ${bmi.raw}`,
          computed: `weight / height² = ${expBmi.toFixed(2)} kg/m² (rounding interval [${expLo.toFixed(2)}, ${expHi.toFixed(2)}])`,
          explanation: `For this individual patient (weight ${wKg.toFixed(1)} kg, height ${hM.toFixed(3)} m), BMI = weight / height² = ${expBmi.toFixed(2)} kg/m², contradicting reported BMI = ${bmi.raw}.`,
          assumption: "Applies strictly to individual-subject rows/case reports (never group means, since E[W/H²] ≠ E[W]/E[H]²).",
        });
      }
    }
  };

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (let ti = 0; ti < tables.length; ti++) {
    const tbl = tables[ti];
    if (!tbl) continue;
    const tblCtx = `${tbl.context} ${tbl.rawHeaders.join(" ")}`;

    const lipidCols: Partial<Record<LipidKey, number>> = {};
    const bpCols: Partial<Record<BpKey, number>> = {};
    const elecCols: Partial<Record<ElecKey, number>> = {};
    const macroCols: Partial<Record<MacroKey, number>> = {};
    let weightCol = -1;
    let heightCol = -1;
    let bmiCol = -1;

    for (let c = 0; c < tbl.headers.length; c++) {
      const h = tbl.headers[c] ?? "";
      const lk = classifyLipid(h);
      if (lk && lipidCols[lk] === undefined) lipidCols[lk] = c;
      const bk = classifyBp(h);
      if (bk && bpCols[bk] === undefined) bpCols[bk] = c;
      const ek = classifyElectrolyte(h);
      if (ek && elecCols[ek] === undefined) elecCols[ek] = c;
      const mk = classifyMacro(h);
      if (mk && macroCols[mk] === undefined) macroCols[mk] = c;

      if (weightCol === -1 && /^(?:weight|body\s+weight|wt)(?:\s*(?:\([^)]*\)|,\s*(?:kg|lbs?)))?$/i.test(h)) {
        weightCol = c;
      }
      if (heightCol === -1 && /^(?:height|stature|ht)(?:\s*(?:\([^)]*\)|,\s*(?:cm|m|in)))?$/i.test(h)) {
        heightCol = c;
      }
      if (bmiCol === -1 && /^(?:bmi|body\s+mass\s+index)(?:\s*(?:\([^)]*\)|,\s*kg\/m[²2]))?$/i.test(h)) {
        bmiCol = c;
      }
    }

    if (lipidCols.tc !== undefined && lipidCols.hdl !== undefined && lipidCols.ldl !== undefined && lipidCols.tg !== undefined) {
      const unitHint = `${tbl.context} ${tbl.rawHeaders[lipidCols.tc] ?? ""} ${tbl.rawHeaders[lipidCols.ldl] ?? ""}`;
      for (const row of tbl.rows) {
        const rawCells = [
          row.cells[lipidCols.tc] ?? "",
          row.cells[lipidCols.hdl] ?? "",
          row.cells[lipidCols.ldl] ?? "",
          row.cells[lipidCols.tg] ?? "",
        ];
        if (rawCells.some((s) => /\(\s*-?\d+(?:\.\d+)?\s*(?:[-–—]|to|,)\s*-?\d+(?:\.\d+)?\s*\)/.test(s))) {
          continue;
        }
        const tc = parsePhysioCellNum(rawCells[0] ?? "");
        const hdl = parsePhysioCellNum(rawCells[1] ?? "");
        const ldl = parsePhysioCellNum(rawCells[2] ?? "");
        const tg = parsePhysioCellNum(rawCells[3] ?? "");
        if (!tc || !hdl || !ldl || !tg) continue;
        const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 50);
        checkLipidBundle(ti, rowLabel, tc, hdl, ldl, tg, unitHint, `${tblCtx} ${row.line}`, row.line.replace(/\s+/g, " ").trim());
      }
    }

    if (bpCols.sbp !== undefined && bpCols.dbp !== undefined && bpCols.map !== undefined) {
      for (const row of tbl.rows) {
        const sbp = parsePhysioCellNum(row.cells[bpCols.sbp] ?? "");
        const dbp = parsePhysioCellNum(row.cells[bpCols.dbp] ?? "");
        const map = parsePhysioCellNum(row.cells[bpCols.map] ?? "");
        if (!sbp || !dbp || !map) continue;
        const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 50);
        checkBpBundle(ti, rowLabel, sbp, dbp, map, `${tblCtx} ${row.line}`, row.line.replace(/\s+/g, " ").trim());
      }
    }

    if (elecCols.na !== undefined && elecCols.cl !== undefined && elecCols.hco3 !== undefined && elecCols.ag !== undefined) {
      for (const row of tbl.rows) {
        const na = parsePhysioCellNum(row.cells[elecCols.na] ?? "");
        const cl = parsePhysioCellNum(row.cells[elecCols.cl] ?? "");
        const hco3 = parsePhysioCellNum(row.cells[elecCols.hco3] ?? "");
        const ag = parsePhysioCellNum(row.cells[elecCols.ag] ?? "");
        const k = elecCols.k !== undefined ? parsePhysioCellNum(row.cells[elecCols.k] ?? "") : null;
        if (!na || !cl || !hco3 || !ag) continue;
        const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 50);
        checkAnionGapBundle(ti, rowLabel, na, cl, hco3, ag, k, `${tblCtx} ${row.line}`, row.line.replace(/\s+/g, " ").trim());
      }
    }

    if (macroCols.kcal !== undefined && macroCols.carb !== undefined && macroCols.pro !== undefined && macroCols.fat !== undefined) {
      const kcalUnitText = `${tbl.rawHeaders[macroCols.kcal] ?? ""} ${tbl.context}`;
      for (const row of tbl.rows) {
        const kcal = parsePhysioCellNum(row.cells[macroCols.kcal] ?? "");
        const carb = parsePhysioCellNum(row.cells[macroCols.carb] ?? "");
        const pro = parsePhysioCellNum(row.cells[macroCols.pro] ?? "");
        const fat = parsePhysioCellNum(row.cells[macroCols.fat] ?? "");
        const alc = macroCols.alc !== undefined ? parsePhysioCellNum(row.cells[macroCols.alc] ?? "") : null;
        const fiber = macroCols.fiber !== undefined ? parsePhysioCellNum(row.cells[macroCols.fiber] ?? "") : null;
        if (!kcal || !carb || !pro || !fat) continue;
        const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 50);
        checkAtwaterBundle(ti, rowLabel, kcal, carb, pro, fat, alc, fiber, kcalUnitText, `${tblCtx} ${row.line}`, row.line.replace(/\s+/g, " ").trim());
      }
    }

    if (weightCol !== -1 && heightCol !== -1 && bmiCol !== -1) {
      const tableHasGroupSummary = GROUP_SUMMARY_CUE_RE.test(tblCtx);
      const firstHdrIsIndividual = /^(?:patient|case|subject|participant|id|pt|no\.?|#)$/i.test(
        tbl.headers[0] ?? "",
      );
      if (!tableHasGroupSummary) {
        for (const row of tbl.rows) {
          const rowLabel = (row.cells[0] ?? "").trim();
          const wCell = row.cells[weightCol] ?? "";
          const hCell = row.cells[heightCol] ?? "";
          const bCell = row.cells[bmiCol] ?? "";
          if (GROUP_SUMMARY_CUE_RE.test(`${rowLabel} ${wCell} ${hCell} ${bCell}`)) continue;
          if (/[±(]/.test(`${wCell} ${hCell} ${bCell}`)) continue;
          if (!firstHdrIsIndividual && !INDIVIDUAL_ROW_RE.test(rowLabel)) continue;
          const wN = parseNumAllowUnitSuffix(wCell);
          const hN = parseNumAllowUnitSuffix(hCell);
          const bN = parseNumAllowUnitSuffix(bCell);
          if (!wN || !hN || !bN) continue;
          checkIndividualBmi(
            ti,
            rowLabel.slice(0, 40) || `Row ${row.lineIdx - tbl.headerIdx}`,
            wN,
            hN,
            bN,
            wCell,
            tbl.rawHeaders[weightCol] ?? "",
            hCell,
            tbl.rawHeaders[heightCol] ?? "",
            row.line.replace(/\s+/g, " ").trim(),
          );
        }
      }
    }

    const rowLipids: Partial<Record<LipidKey, number>> = {};
    const rowBps: Partial<Record<BpKey, number>> = {};
    const rowElecs: Partial<Record<ElecKey, number>> = {};
    const rowMacros: Partial<Record<MacroKey, number>> = {};
    for (let r = 0; r < tbl.rows.length; r++) {
      const lbl = tbl.rows[r]?.cells[0] ?? "";
      const lk = classifyLipid(lbl);
      if (lk && rowLipids[lk] === undefined) rowLipids[lk] = r;
      const bk = classifyBp(lbl);
      if (bk && rowBps[bk] === undefined) rowBps[bk] = r;
      const ek = classifyElectrolyte(lbl);
      if (ek && rowElecs[ek] === undefined) rowElecs[ek] = r;
      const mk = classifyMacro(lbl);
      if (mk && rowMacros[mk] === undefined) rowMacros[mk] = r;
    }

    const maxCols = Math.min(12, Math.max(...tbl.rows.map((r) => r.cells.length)));
    if (rowLipids.tc !== undefined && rowLipids.hdl !== undefined && rowLipids.ldl !== undefined && rowLipids.tg !== undefined) {
      const rTc = tbl.rows[rowLipids.tc];
      const rHdl = tbl.rows[rowLipids.hdl];
      const rLdl = tbl.rows[rowLipids.ldl];
      const rTg = tbl.rows[rowLipids.tg];
      if (rTc && rHdl && rLdl && rTg) {
        const unitHint = `${tbl.context} ${rTc.cells[0] ?? ""} ${rLdl.cells[0] ?? ""}`;
        for (let c = 1; c < maxCols; c++) {
          const colHdr = tbl.rawHeaders[c] ?? `Col ${c}`;
          if (PHYSIO_NON_CONC_COL_RE.test(colHdr)) continue;
          const rawCells = [
            rTc.cells[c] ?? "",
            rHdl.cells[c] ?? "",
            rLdl.cells[c] ?? "",
            rTg.cells[c] ?? "",
          ];
          if (rawCells.some((s) => /\(\s*-?\d+(?:\.\d+)?\s*(?:[-–—]|to|,)\s*-?\d+(?:\.\d+)?\s*\)/.test(s))) {
            continue;
          }
          const tc = parsePhysioCellNum(rawCells[0] ?? "");
          const hdl = parsePhysioCellNum(rawCells[1] ?? "");
          const ldl = parsePhysioCellNum(rawCells[2] ?? "");
          const tg = parsePhysioCellNum(rawCells[3] ?? "");
          if (!tc || !hdl || !ldl || !tg) continue;
          checkLipidBundle(
            ti,
            colHdr.slice(0, 50),
            tc,
            hdl,
            ldl,
            tg,
            unitHint,
            `${tblCtx} ${colHdr}`,
            `${rTc.cells[0]}: ${tc.raw}, ${rHdl.cells[0]}: ${hdl.raw}, ${rTg.cells[0]}: ${tg.raw}, ${rLdl.cells[0]}: ${ldl.raw}`,
          );
        }
      }
    }

    if (rowBps.sbp !== undefined && rowBps.dbp !== undefined && rowBps.map !== undefined) {
      const rSbp = tbl.rows[rowBps.sbp];
      const rDbp = tbl.rows[rowBps.dbp];
      const rMap = tbl.rows[rowBps.map];
      if (rSbp && rDbp && rMap) {
        for (let c = 1; c < maxCols; c++) {
          const colHdr = tbl.rawHeaders[c] ?? `Col ${c}`;
          if (PHYSIO_NON_CONC_COL_RE.test(colHdr)) continue;
          const sbp = parsePhysioCellNum(rSbp.cells[c] ?? "");
          const dbp = parsePhysioCellNum(rDbp.cells[c] ?? "");
          const map = parsePhysioCellNum(rMap.cells[c] ?? "");
          if (!sbp || !dbp || !map) continue;
          checkBpBundle(
            ti,
            colHdr.slice(0, 50),
            sbp,
            dbp,
            map,
            `${tblCtx} ${colHdr}`,
            `SBP: ${sbp.raw}, DBP: ${dbp.raw}, MAP: ${map.raw}`,
          );
        }
      }
    }

    if (rowElecs.na !== undefined && rowElecs.cl !== undefined && rowElecs.hco3 !== undefined && rowElecs.ag !== undefined) {
      const rNa = tbl.rows[rowElecs.na];
      const rCl = tbl.rows[rowElecs.cl];
      const rHco3 = tbl.rows[rowElecs.hco3];
      const rAg = tbl.rows[rowElecs.ag];
      const rK = rowElecs.k !== undefined ? tbl.rows[rowElecs.k] : undefined;
      if (rNa && rCl && rHco3 && rAg) {
        for (let c = 1; c < maxCols; c++) {
          const colHdr = tbl.rawHeaders[c] ?? `Col ${c}`;
          if (PHYSIO_NON_CONC_COL_RE.test(colHdr)) continue;
          const na = parsePhysioCellNum(rNa.cells[c] ?? "");
          const cl = parsePhysioCellNum(rCl.cells[c] ?? "");
          const hco3 = parsePhysioCellNum(rHco3.cells[c] ?? "");
          const ag = parsePhysioCellNum(rAg.cells[c] ?? "");
          const k = rK ? parsePhysioCellNum(rK.cells[c] ?? "") : null;
          if (!na || !cl || !hco3 || !ag) continue;
          checkAnionGapBundle(
            ti,
            colHdr.slice(0, 50),
            na,
            cl,
            hco3,
            ag,
            k,
            `${tblCtx} ${colHdr}`,
            `Na: ${na.raw}, Cl: ${cl.raw}, HCO3: ${hco3.raw}, AG: ${ag.raw}`,
          );
        }
      }
    }

    if (rowMacros.kcal !== undefined && rowMacros.carb !== undefined && rowMacros.pro !== undefined && rowMacros.fat !== undefined) {
      const rKcal = tbl.rows[rowMacros.kcal];
      const rCarb = tbl.rows[rowMacros.carb];
      const rPro = tbl.rows[rowMacros.pro];
      const rFat = tbl.rows[rowMacros.fat];
      const rAlc = rowMacros.alc !== undefined ? tbl.rows[rowMacros.alc] : undefined;
      const rFib = rowMacros.fiber !== undefined ? tbl.rows[rowMacros.fiber] : undefined;
      if (rKcal && rCarb && rPro && rFat) {
        const kcalUnitText = `${rKcal.cells[0] ?? ""} ${tbl.context}`;
        for (let c = 1; c < maxCols; c++) {
          const colHdr = tbl.rawHeaders[c] ?? `Col ${c}`;
          if (PHYSIO_NON_CONC_COL_RE.test(colHdr)) continue;
          const kcal = parsePhysioCellNum(rKcal.cells[c] ?? "");
          const carb = parsePhysioCellNum(rCarb.cells[c] ?? "");
          const pro = parsePhysioCellNum(rPro.cells[c] ?? "");
          const fat = parsePhysioCellNum(rFat.cells[c] ?? "");
          const alc = rAlc ? parsePhysioCellNum(rAlc.cells[c] ?? "") : null;
          const fib = rFib ? parsePhysioCellNum(rFib.cells[c] ?? "") : null;
          if (!kcal || !carb || !pro || !fat) continue;
          checkAtwaterBundle(
            ti,
            colHdr.slice(0, 50),
            kcal,
            carb,
            pro,
            fat,
            alc,
            fib,
            kcalUnitText,
            `${tblCtx} ${colHdr}`,
            `Energy: ${kcal.raw}, Carb: ${carb.raw}, Pro: ${pro.raw}, Fat: ${fat.raw}`,
          );
        }
      }
    }
  }

  const proseMapRe =
    /\b(?:SBP|systolic\s+blood\s+pressure)\s*(?:=|was|of|:)\s*(\d+(?:\.\d+)?)\s*(?:mm\s*Hg)?[^.;\n]{0,40}?\b(?:DBP|diastolic\s+blood\s+pressure)\s*(?:=|was|of|:)\s*(\d+(?:\.\d+)?)\s*(?:mm\s*Hg)?[^.;\n]{0,50}?\b(?:MAP|mean\s+arterial\s+pressure)\s*(?:=|was|of|:)\s*(\d+(?:\.\d+)?)\s*(?:mm\s*Hg)?/gi;
  for (const m of norm.matchAll(proseMapRe)) {
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 60), Math.min(norm.length, idx + m[0].length + 60));
    if (/\b(?:vs\.?|versus|respectively|compared)\b/i.test(ctx)) continue;
    const sbp = parseNum(m[1] ?? "");
    const dbp = parseNum(m[2] ?? "");
    const map = parseNum(m[3] ?? "");
    if (sbp && dbp && map) checkBpBundle(-1, "inline prose", sbp, dbp, map, ctx, snippetAt(norm, idx, m[0].length));
  }

  const proseAgRe =
    /\b(?:Na\+?|sodium)\s*(?:=|was|of|:)\s*(\d+(?:\.\d+)?)\s*(?:mEq\/L|mmol\/L)?[^.;\n]{0,35}?\b(?:Cl[-−]?|chloride)\s*(?:=|was|of|:)\s*(\d+(?:\.\d+)?)\s*(?:mEq\/L|mmol\/L)?[^.;\n]{0,35}?\b(?:HCO3[-−]?|HCO₃[-−]?|bicarbonate)\s*(?:=|was|of|:)\s*(\d+(?:\.\d+)?)\s*(?:mEq\/L|mmol\/L)?[^.;\n]{0,45}?\b(?:AG|anion\s+gap)\s*(?:=|was|of|:)\s*(\d+(?:\.\d+)?)/gi;
  for (const m of norm.matchAll(proseAgRe)) {
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 60), Math.min(norm.length, idx + m[0].length + 60));
    if (/\b(?:vs\.?|versus|respectively|compared)\b/i.test(ctx)) continue;
    const na = parseNum(m[1] ?? "");
    const cl = parseNum(m[2] ?? "");
    const hco3 = parseNum(m[3] ?? "");
    const ag = parseNum(m[4] ?? "");
    if (na && cl && hco3 && ag) {
      checkAnionGapBundle(-1, "inline prose", na, cl, hco3, ag, null, ctx, snippetAt(norm, idx, m[0].length));
    }
  }

  const proseBmiRe =
    /\b(?:height)\s*(?:=|was|of|:)?\s*(\d+(?:\.\d+)?)\s*(cm|m|in(?:ches)?)\b[^.;\n]{0,30}?\b(?:weight)\s*(?:=|was|of|:)?\s*(\d+(?:\.\d+)?)\s*(kg|lbs?)\b[^.;\n]{0,35}?\b(?:BMI|body\s+mass\s+index)\s*(?:=|was|of|:)?\s*(\d+(?:\.\d+)?)/gi;
  for (const m of norm.matchAll(proseBmiRe)) {
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 70), Math.min(norm.length, idx + m[0].length + 60));
    if (GROUP_SUMMARY_CUE_RE.test(ctx)) continue;
    const h = parseNum(m[1] ?? "");
    const w = parseNum(m[3] ?? "");
    const b = parseNum(m[5] ?? "");
    if (h && w && b) {
      checkIndividualBmi(
        -1,
        "inline case",
        w,
        h,
        b,
        m[4] ?? "kg",
        "kg",
        m[2] ?? "m",
        "m",
        snippetAt(norm, idx, m[0].length),
      );
    }
  }

  return findings;
}

export function scanFieldBayesianTrials(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  return [
    ...scanBayesFactorOdds(text),
    ...scanBayesMcmcDiagnostics(text),
    ...scanBayesIcLooWaic(text),
    ...scanTrialOncologyRecist(text),
    ...scanTrialConsortPrisma(text),
    ...scanClinicalPhysioMetabolic(text),
  ];
}
