import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

interface CiBounds {
  lo: NumVal;
  hi: NumVal;
}

interface ParsedTable {
  headerIdx: number;
  dataStartIdx: number;
  headers: string[];
  rawHeaders: string[];
  context: string;
  rows: Array<{ lineIdx: number; line: string; cells: string[] }>;
}

const POOLED_META_CTX_RE =
  /\b(?:pooled|meta[- ]?analys\w*|summary\s+(?:estimate|roc)|sroc|hsroc|bivariate|random[- ]?effects|dersimonian|i\s*[2²]|heterogeneity|forest)\b/i;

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

function parseNum(raw: string): NumVal | null {
  let trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-")
    .replace(/\u00b7/g, ".");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  trimmed = trimmed.replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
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
  };
}

function parseLeadingNum(raw: string): NumVal | null {
  const direct = parseNum(raw);
  if (direct) return direct;
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-")
    .replace(/\u00b7/g, ".")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡]+)?\s*[[(,;±]/);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function cellHasLeadingEstimateBeforeBracket(raw: string): boolean {
  const cleaned = raw.trim().replace(/[−–—]/g, "-");
  return /^[+-]?(?:\d+(?:,\d{3})*(?:\.\d+)?|\.\d+)\s*%?\s*[*†‡]*\s*[[(]/.test(cleaned);
}

function parseCiBounds(raw: string): CiBounds | null {
  const cleaned = raw
    .trim()
    .replace(/\u00b7/g, ".")
    .replace(/([−–—-])\s+(?=\d|\.\d)/g, "-");
  if (/(?:∞|inf\b|\bnr\b|\bna\b|not\s+reached|nnth|nntb)/i.test(cleaned)) return null;
  const bracketed = cleaned.match(
    /[[(]\s*(?:95\s*%\s*ci\s*[:=]?\s*)?([+-]?[−–—-]?(?:\d+(?:,\d{3})*(?:\.\d+)?|\.\d+))\s*%?\s*(?:,|;|\s+to\s+|\s*[–—]\s*|(?<=\d)\s*-\s*(?=-?\d|\.\d))\s*([+-]?[−–—-]?(?:\d+(?:,\d{3})*(?:\.\d+)?|\.\d+))\s*%?\s*[\])]/i,
  );
  if (bracketed?.[1] && bracketed[2]) {
    const lo = parseNum(bracketed[1]);
    const hi = parseNum(bracketed[2]);
    if (lo && hi) return { lo, hi };
  }
  const bare = cleaned.match(
    /^([+-]?[−–—-]?(?:\d+(?:,\d{3})*(?:\.\d+)?|\.\d+))\s*%?\s*(?:,|;|\s+to\s+|\s*[–—]\s*|(?<=\d)\s*-\s*(?=-?\d|\.\d))\s*([+-]?[−–—-]?(?:\d+(?:,\d{3})*(?:\.\d+)?|\.\d+))\s*%?$/i,
  );
  if (bare?.[1] && bare[2]) {
    const lo = parseNum(bare[1]);
    const hi = parseNum(bare[2]);
    if (lo && hi) return { lo, hi };
  }
  return null;
}

function parsePBound(raw: string): { kind: "eq" | "lt" | "gt"; val: number; raw: string } | null {
  const s = raw
    .trim()
    .replace(/\u00b7/g, ".")
    .replace(/[*†‡§]+$/g, "")
    .trim();
  if (!s || /^[-–—.]+$/.test(s)) return null;
  const m = s.match(/^(<=|>=|<|>|≤|≥|=)?\s*(0?\.\d+(?:e[+-]?\d+)?|\d+(?:\.\d+)?e[+-]?\d+)$/i);
  if (!m?.[2]) return null;
  const val = Number(m[2]);
  if (!Number.isFinite(val) || val < 0 || val > 1) return null;
  const op = m[1] ?? "=";
  const kind = op === "<" || op === "<=" || op === "≤" ? "lt" : op === ">" || op === ">=" || op === "≥" ? "gt" : "eq";
  return { kind, val, raw: s };
}

function cleanHdr(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().toLowerCase();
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
        /\b(?:nnt|arr|rrr|cer|eer|sens|spec|lr|dor|tp|fp|fn|tn|events|total|weight|brier|nri|idi|ccc|pearson|bias|sd|ci|lower|upper|year|month|day|survival|mortality|observed|expected|slope|intercept|dxy|somers|c-?index|auc)\b/i.test(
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
    while (r < Math.min(lines.length, dataStart + 180)) {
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
  for (let idx = 1; idx < coeffs.length; idx++) {
    const c = coeffs[idx];
    if (c !== undefined) x += c / (zm1 + idx);
  }
  const t = zm1 + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm1 + 0.5) * Math.log(t) - t + Math.log(x);
}

export function computeChi2UpperTail(x: number, df: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(df) || df <= 0 || x < 0) return Number.NaN;
  if (x === 0) return 1;
  const a = df / 2;
  const z = x / 2;
  const gln = logGamma(a);
  if (z < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 200; n++) {
      ap += 1;
      del *= z / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-12) break;
    }
    const pLower = sum * Math.exp(-z + a * Math.log(z) - gln);
    return Math.max(0, Math.min(1, 1 - pLower));
  }
  let b = z + 1 - a;
  let c = 1 / 1e-30;
  let d = 1 / b;
  let h = d;
  for (let n = 1; n <= 200; n++) {
    const an = -n * (n - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return Math.max(0, Math.min(1, Math.exp(-z + a * Math.log(z) - gln) * h));
}

export function computeArr(cer: number, eer: number): number {
  if (!Number.isFinite(cer) || !Number.isFinite(eer)) return Number.NaN;
  return cer - eer;
}

export function computeRrr(cer: number, eer: number): number {
  if (!Number.isFinite(cer) || !Number.isFinite(eer) || cer <= 0) return Number.NaN;
  return (cer - eer) / cer;
}

export function computeNnt(arr: number): number {
  if (!Number.isFinite(arr) || arr === 0) return Number.NaN;
  return 1 / arr;
}

export function computeRrFromRisks(eer: number, cer: number): number {
  if (!Number.isFinite(eer) || !Number.isFinite(cer) || cer <= 0) return Number.NaN;
  return eer / cer;
}

export function computeLrNeg(sens: number, spec: number): number {
  if (!Number.isFinite(sens) || !Number.isFinite(spec) || spec <= 0 || sens < 0 || sens > 1 || spec > 1) {
    return Number.NaN;
  }
  return (1 - sens) / spec;
}

export function computeDor(sens: number, spec: number): number {
  if (
    !Number.isFinite(sens) ||
    !Number.isFinite(spec) ||
    sens <= 0 ||
    sens >= 1 ||
    spec <= 0 ||
    spec >= 1
  ) {
    return Number.NaN;
  }
  return (sens * spec) / ((1 - sens) * (1 - spec));
}

export function computeDorFromLrs(lrPos: number, lrNeg: number): number {
  if (!Number.isFinite(lrPos) || !Number.isFinite(lrNeg) || lrPos <= 0 || lrNeg <= 0) {
    return Number.NaN;
  }
  return lrPos / lrNeg;
}

export function computeSomersDxyFromC(cIndex: number): number {
  if (!Number.isFinite(cIndex) || cIndex < 0 || cIndex > 1) return Number.NaN;
  return 2 * cIndex - 1;
}

export function computeCFromSomersDxy(dxy: number): number {
  if (!Number.isFinite(dxy) || dxy < -1 || dxy > 1) return Number.NaN;
  return 0.5 * (dxy + 1);
}

export function computeTotalNri(nriEvents: number, nriNonEvents: number): number {
  if (!Number.isFinite(nriEvents) || !Number.isFinite(nriNonEvents)) return Number.NaN;
  return nriEvents + nriNonEvents;
}

export function computeScaledBrier(brier: number, brierNull: number): number {
  if (!Number.isFinite(brier) || !Number.isFinite(brierNull) || brierNull <= 0) return Number.NaN;
  return 1 - brier / brierNull;
}

export function computeLinsCcc(pearsonR: number, cb: number): number {
  if (!Number.isFinite(pearsonR) || !Number.isFinite(cb)) return Number.NaN;
  return pearsonR * cb;
}

export function computeRepeatabilityCoeff(withinSd: number, z = 1.959964): number {
  if (!Number.isFinite(withinSd) || withinSd < 0 || !Number.isFinite(z) || z <= 0) return Number.NaN;
  return z * Math.SQRT2 * withinSd;
}

function isColumnPercentScale(
  rawHeader: string,
  rows: Array<{ cells: string[] }>,
  col: number,
): boolean {
  let pctTagged = 0;
  let gt1 = 0;
  let unitProps = 0;
  for (const r of rows) {
    const n = parseLeadingNum(r.cells[col] ?? "");
    if (!n) continue;
    if (n.isPercent) pctTagged++;
    if (Math.abs(n.val) > 1.005 && Math.abs(n.val) <= 100.5) gt1++;
    else if (n.val >= 0 && n.val <= 1.005) unitProps++;
  }
  if (gt1 > 0 && unitProps === 0) return true;
  if (unitProps >= 2 && gt1 === 0 && pctTagged === 0) return false;
  if (pctTagged > 0 && unitProps === 0) return true;
  if (/%|percent/i.test(rawHeader) && unitProps === 0) return true;
  return gt1 > unitProps;
}

function normalizeProb(num: NumVal, colPct: boolean): { val: number; halfUlp: number; isPct: boolean } | null {
  const isPct = num.isPercent || Math.abs(num.val) > 1.005 || colPct;
  const scale = isPct ? 100 : 1;
  const val = num.val / scale;
  if (val < -0.005 || val > 1.005) return null;
  return { val, halfUlp: num.halfUlp / scale, isPct };
}

function parseNntNumber(raw: string): NumVal | null {
  const cleaned = raw
    .trim()
    .replace(/^(?:nnt[bh]?|nnh)\s*[:=]?\s*/i, "")
    .trim();
  return parseLeadingNum(cleaned);
}

function nntCompatibleWithArr(
  nnt: NumVal,
  arrMag: number,
  arrHalf: number,
): { ok: boolean; expected: number; loNnt: number; hiNnt: number } {
  if (arrMag <= 0) return { ok: true, expected: Number.NaN, loNnt: 0, hiNnt: Infinity };
  const expected = 1 / arrMag;
  const arrLo = Math.max(1e-6, arrMag - arrHalf);
  const arrHi = Math.min(1, arrMag + arrHalf);
  const loExact = 1 / arrHi;
  const hiExact = 1 / arrLo;
  const nntAbs = Math.abs(nnt.val);
  const loBound = Math.max(1, Math.floor(loExact) - nnt.halfUlp - 0.5);
  const hiBound = Math.ceil(hiExact) + nnt.halfUlp + 0.5;
  const relSlack = Math.max(0.5, 0.04 * expected);
  const ok = nntAbs >= loBound - relSlack && nntAbs <= hiBound + relSlack;
  return { ok, expected, loNnt: loExact, hiNnt: hiExact };
}

export function scanEpiNntRiskClosure(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:nnt[bh]?|nnh|number\s+needed\s+to\s+(?:treat|harm|screen)|absolute\s+risk\s+reduction|relative\s+risk\s+reduction|\barr\b|\brrr\b)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  const checkNntVsArr = (
    nnt: NumVal,
    arrRaw: NumVal,
    arrIsPctScale: boolean,
    rowLabel: string,
    excerpt: string,
  ) => {
    const arrIsPct = arrRaw.isPercent || Math.abs(arrRaw.val) > 1.005;
    let arrScale = arrIsPct ? 100 : 1;
    if (!arrRaw.isPercent && Math.abs(arrRaw.val) <= 1.005) {
      const asProp = nntCompatibleWithArr(nnt, Math.abs(arrRaw.val), arrRaw.halfUlp);
      const asPct = nntCompatibleWithArr(nnt, Math.abs(arrRaw.val) / 100, arrRaw.halfUlp / 100);
      if (asProp.ok || asPct.ok) return;
      arrScale =
        Math.abs(Math.abs(nnt.val) - asPct.expected) < Math.abs(Math.abs(nnt.val) - asProp.expected)
          ? 100
          : 1;
    } else if (arrIsPctScale && !arrRaw.isPercent && Math.abs(arrRaw.val) > 1.005) {
      const asPer1000 = nntCompatibleWithArr(nnt, Math.abs(arrRaw.val) / 1000, arrRaw.halfUlp / 1000);
      if (asPer1000.ok) return;
    }
    const arrMag = Math.abs(arrRaw.val) / arrScale;
    const arrHalf = arrRaw.halfUlp / arrScale;
    if (arrMag <= 0.002 || arrMag > 1.005) return;
    if (Math.abs(nnt.val) > 50000) return;

    if (Math.abs(nnt.val) > 0 && Math.abs(nnt.val) < 0.99) {
      const key = `nnt-lt1:${rowLabel}:${nnt.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `epi-nnt-${findings.length + 1}`,
          detector: "epi_nnt_risk_closure",
          label: `Impossible NNT/NNH below 1 (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 200),
          reported: `NNT = ${nnt.raw}`,
          computed: "Since |ARR| ≤ 1 (100%), |NNT| = 1 / |ARR| ≥ 1 always",
          explanation: `The number needed to treat (NNT = 1 / |ARR|) can never have magnitude below 1 because absolute risk reduction cannot exceed 100%; printed NNT = ${nnt.raw} is mathematically impossible.`,
          assumption: "Applies to standard clinical NNT/NNH = 1 / |ARR| (not person-year NNT or ARR printed in the NNT column).",
        });
      }
      return;
    }

    const res = nntCompatibleWithArr(nnt, arrMag, arrHalf);
    if (!res.ok) {
      const ratio = Math.max(Math.abs(nnt.val) / res.expected, res.expected / Math.max(Math.abs(nnt.val), 1e-6));
      if (ratio < 1.12 && Math.abs(Math.abs(nnt.val) - res.expected) < 2) return;
      const key = `nnt-arr:${rowLabel}:${nnt.raw}:${arrRaw.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `epi-nnt-${findings.length + 1}`,
          detector: "epi_nnt_risk_closure",
          label: `NNT/NNH contradicts 1 / ARR (${rowLabel})`,
          severity: ratio >= 1.5 || Math.abs(Math.abs(nnt.val) - res.expected) >= 5 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 200),
          reported: `ARR = ${arrRaw.raw}${arrScale === 100 ? "%" : ""}, NNT = ${nnt.raw}`,
          computed: `1 / |ARR| = ${res.expected.toFixed(1)} (rounding range [${res.loNnt.toFixed(1)}, ${res.hiNnt.toFixed(1)}])`,
          explanation: `From ARR = ${(arrMag * 100).toFixed(2)}%, the reciprocal NNT = 1 / |ARR| is ${res.expected.toFixed(1)} (feasible range [${res.loNnt.toFixed(1)}, ${res.hiNnt.toFixed(1)}] after rounding), contradicting printed NNT = ${nnt.raw}.`,
          assumption: "Applies when NNT and ARR quantify the same binary risk contrast over the same follow-up horizon (not baseline-risk-recalibrated NNT).",
        });
      }
    }
  };

  for (const tbl of tables) {
    const tblCtx = `${tbl.context} ${tbl.headers.join(" ")}`;
    if (/\b(?:person[- ]?year|per\s+1,?000|per\s+100|‰|adjusted\s+risk\s+ratio|hazard\s+ratio|survival\s+time|baseline\s+risk\s+of|assumed\s+control\s+risk|meta[- ]?analys)\b/i.test(tblCtx)) {
      continue;
    }
    const nntCol = tbl.headers.findIndex(
      (h) =>
        /^(?:nnt[bh]?|nnh|number\s+needed\s+to\s+(?:treat|harm))(?:\s*\([^)]*\))?$/i.test(h) &&
        !/ci|95%|p[- ]?val/i.test(h),
    );
    const nntInlineCiCol = tbl.headers.findIndex((h) =>
      /^(?:nnt[bh]?|nnh|number\s+needed\s+to\s+(?:treat|harm))\s*\(\s*95%\s*ci\s*\)$/i.test(h),
    );
    const activeNntCol = nntCol !== -1 ? nntCol : nntInlineCiCol;

    const arrCol = tbl.headers.findIndex(
      (h) =>
        /^(?:arr|ard|absolute\s+risk\s+(?:reduction|difference)|risk\s+difference)(?:\s*(?:%|,\s*%|\(\s*%\s*\)|\(\s*95%\s*ci\s*\)))?$/i.test(
          h,
        ) && !/\b(?:adjusted\s+relative\s+risk|adjusted\s+risk\s+ratio|annualized\s+relapse)\b/i.test(h),
    );
    const rrrCol = tbl.headers.findIndex((h) =>
      /^(?:rrr|relative\s+risk\s+reduction)(?:\s*(?:%|,\s*%|\(\s*%\s*\)|\(\s*95%\s*ci\s*\)))?$/i.test(h),
    );
    const cerCol = tbl.headers.findIndex((h) =>
      /^(?:cer|control\s+(?:event\s+)?(?:rate|risk)|placebo\s+(?:event\s+)?(?:rate|risk))(?:\s*\([^)]*\))?$/i.test(h),
    );
    const eerCol = tbl.headers.findIndex((h) =>
      /^(?:eer|experimental\s+(?:event\s+)?(?:rate|risk)|intervention\s+(?:event\s+)?(?:rate|risk)|treatment\s+(?:event\s+)?(?:rate|risk))(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );

    const arrHdrIsActuallyRatio =
      arrCol !== -1 &&
      /\b(?:adjusted\s+(?:relative|risk)\s+ratio|adjusted\s+rr|annualized\s+relapse\s+rate)\b/i.test(
        `${tbl.context} ${tbl.rawHeaders[arrCol] ?? ""}`,
      );
    const useArrCol = arrHdrIsActuallyRatio ? -1 : arrCol;

    if (activeNntCol === -1 && useArrCol === -1 && rrrCol === -1) continue;

    const arrColPct = useArrCol !== -1 && isColumnPercentScale(tbl.rawHeaders[useArrCol] ?? "", tbl.rows, useArrCol);
    const rrrColPct = rrrCol !== -1 && isColumnPercentScale(tbl.rawHeaders[rrrCol] ?? "", tbl.rows, rrrCol);
    const cerColPct = cerCol !== -1 && isColumnPercentScale(tbl.rawHeaders[cerCol] ?? "", tbl.rows, cerCol);
    const eerColPct = eerCol !== -1 && isColumnPercentScale(tbl.rawHeaders[eerCol] ?? "", tbl.rows, eerCol);

    for (const row of tbl.rows) {
      if (row.cells.length < 2) continue;
      const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 60);
      const excerpt = row.line.replace(/\s+/g, " ").trim();

      const nntCell = activeNntCol !== -1 ? (row.cells[activeNntCol] ?? "") : "";
      const nntNum = activeNntCol !== -1 ? parseNntNumber(nntCell) : null;
      const arrNum = useArrCol !== -1 ? parseLeadingNum(row.cells[useArrCol] ?? "") : null;
      const rrrNum = rrrCol !== -1 ? parseLeadingNum(row.cells[rrrCol] ?? "") : null;
      const cerNum = cerCol !== -1 ? parseLeadingNum(row.cells[cerCol] ?? "") : null;
      const eerNum = eerCol !== -1 ? parseLeadingNum(row.cells[eerCol] ?? "") : null;

      if (nntNum && !nntNum.isPercent) {
        if (Math.abs(nntNum.val) > 0 && Math.abs(nntNum.val) < 0.99) {
          const key = `tbl-nnt-lt1:${tbl.headerIdx}:${rowLabel}:${nntNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `epi-nnt-${findings.length + 1}`,
              detector: "epi_nnt_risk_closure",
              label: `Impossible NNT/NNH below 1 (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: excerpt.slice(0, 200),
              reported: `NNT = ${nntNum.raw}`,
              computed: "Since |ARR| ≤ 100%, |NNT| ≥ 1 always",
              explanation: `Reported NNT/NNH = ${nntNum.raw} has magnitude strictly less than 1, which is impossible because absolute risk reduction cannot exceed 100%.`,
              assumption: "Applies to standard binary-event NNT/NNH.",
            });
          }
        }
        const ci = parseCiBounds(nntCell);
        if (ci && ci.lo.val > 0 && ci.hi.val > ci.lo.val && nntNum.val > 0) {
          const tol = nntNum.halfUlp + Math.max(ci.lo.halfUlp, ci.hi.halfUlp) + 0.5;
          if (nntNum.val < ci.lo.val - tol || nntNum.val > ci.hi.val + tol) {
            const key = `tbl-nnt-ci:${tbl.headerIdx}:${rowLabel}:${nntNum.raw}:${ci.lo.raw}:${ci.hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `epi-nnt-${findings.length + 1}`,
                detector: "epi_nnt_risk_closure",
                label: `NNT point estimate lies outside its own finite 95% CI (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: excerpt.slice(0, 200),
                reported: `NNT = ${nntNum.raw} (95% CI ${ci.lo.raw} to ${ci.hi.raw})`,
                computed: `Finite same-sign NNT CI must contain ${nntNum.raw}`,
                explanation: `For a finite same-sign NNT 95% CI [${ci.lo.raw}, ${ci.hi.raw}] not spanning infinity, the point estimate (${nntNum.raw}) must lie inside the interval.`,
                assumption: "Applies to finite same-sign NNT/NNH CIs that do not cross the null (NNT = ∞).",
              });
            }
          }
        }
      }

      if (nntNum && arrNum && !nntNum.isPercent) {
        checkNntVsArr(nntNum, arrNum, arrColPct, rowLabel, excerpt);
      }

      if (cerNum && eerNum) {
        const cer = normalizeProb(cerNum, cerColPct);
        const eer = normalizeProb(eerNum, eerColPct);
        if (cer && eer && cer.val > 0.005) {
          const expArr = Math.abs(cer.val - eer.val);
          const arrTol = cer.halfUlp + eer.halfUlp;
          if (arrNum) {
            const arrAsProp = Math.abs(arrNum.val);
            const arrAsPct = Math.abs(arrNum.val) / 100;
            const matchesProp =
              !arrNum.isPercent &&
              arrAsProp <= 1.005 &&
              Math.abs(arrAsProp - expArr) <= arrTol + arrNum.halfUlp + 0.015;
            const matchesPct =
              arrAsPct <= 1.005 &&
              Math.abs(arrAsPct - expArr) <= arrTol + arrNum.halfUlp / 100 + 0.015;
            if (!matchesProp && !matchesPct) {
              const arrIsPct = arrNum.isPercent || arrColPct || Math.abs(arrNum.val) > 1.005;
              const arrVal = Math.abs(arrNum.val) / (arrIsPct ? 100 : 1);
              const arrHalf = arrNum.halfUlp / (arrIsPct ? 100 : 1);
              if (arrVal <= 1.005 && Math.abs(arrVal - expArr) > arrTol + arrHalf + 0.015) {
                const key = `tbl-arr-cer:${tbl.headerIdx}:${rowLabel}:${cerNum.raw}:${eerNum.raw}:${arrNum.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `epi-nnt-${findings.length + 1}`,
                    detector: "epi_nnt_risk_closure",
                    label: `Absolute risk reduction contradicts |CER − EER| (${rowLabel})`,
                    severity: Math.abs(arrVal - expArr) >= 0.05 ? "CRITICAL" : "HIGH",
                    excerpt: excerpt.slice(0, 200),
                    reported: `CER = ${cerNum.raw}, EER = ${eerNum.raw}, ARR = ${arrNum.raw}`,
                    computed: `|CER − EER| = ${(expArr * 100).toFixed(2)}%`,
                    explanation: `From control risk ${(cer.val * 100).toFixed(2)}% and experimental risk ${(eer.val * 100).toFixed(2)}%, |CER − EER| = ${(expArr * 100).toFixed(2)}%, contradicting printed ARR = ${(arrVal * 100).toFixed(2)}%.`,
                    assumption: "Applies to unadjusted binary risk differences ARR = CER − EER.",
                  });
                }
              }
            }
          }
          if (nntNum && !nntNum.isPercent && expArr > 0.005 && !arrNum) {
            const fakeArr: NumVal = {
              val: expArr * 100,
              raw: (expArr * 100).toFixed(2),
              decimals: 2,
              halfUlp: arrTol * 100,
              isPercent: true,
            };
            checkNntVsArr(nntNum, fakeArr, true, rowLabel, excerpt);
          }
          if (rrrNum) {
            const rrrIsPct = rrrNum.isPercent || Math.abs(rrrNum.val) > 1.005 || (rrrColPct && Math.abs(rrrNum.val) > 1.005);
            const rrrVal = Math.abs(rrrNum.val) / (rrrIsPct ? 100 : 1);
            const rrrHalf = rrrNum.halfUlp / (rrrIsPct ? 100 : 1);
            const expRrr = Math.abs(cer.val - eer.val) / cer.val;
            const cerLo = Math.max(0.001, cer.val - cer.halfUlp);
            const cerHi = Math.min(1, cer.val + cer.halfUlp);
            const rrrLo = Math.max(0, Math.abs(cer.val - eer.val) - arrTol) / cerHi;
            const rrrHi = (Math.abs(cer.val - eer.val) + arrTol) / cerLo;
            if (
              rrrVal <= 1.05 &&
              (rrrVal + rrrHalf < rrrLo - 0.03 || rrrVal - rrrHalf > rrrHi + 0.03)
            ) {
              const key = `tbl-rrr-cer:${tbl.headerIdx}:${rowLabel}:${cerNum.raw}:${eerNum.raw}:${rrrNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `epi-nnt-${findings.length + 1}`,
                  detector: "epi_nnt_risk_closure",
                  label: `Relative risk reduction contradicts (CER − EER) / CER (${rowLabel})`,
                  severity: Math.abs(rrrVal - expRrr) >= 0.08 ? "CRITICAL" : "HIGH",
                  excerpt: excerpt.slice(0, 200),
                  reported: `CER = ${cerNum.raw}, EER = ${eerNum.raw}, RRR = ${rrrNum.raw}`,
                  computed: `|CER − EER| / CER = ${(expRrr * 100).toFixed(1)}%`,
                  explanation: `From CER = ${(cer.val * 100).toFixed(2)}% and EER = ${(eer.val * 100).toFixed(2)}%, RRR = |CER − EER| / CER = ${(expRrr * 100).toFixed(1)}%, contradicting printed RRR = ${(rrrVal * 100).toFixed(1)}%.`,
                  assumption: "Applies to unadjusted binary relative risk reduction RRR = (CER − EER) / CER.",
                });
              }
            }
          }
        }
      }
    }
  }

  const proseArrNntRe =
    /\b(?:absolute\s+risk\s+(?:reduction|difference)|ARR|ARD)\s*(?:\(\s*(?:ARR|ARD)\s*\))?\s*(?:of|was|=|:|\s)\s*([+-]?\d+(?:\.\d+)?)\s*(%|pp\b|percentage\s+points?)(?:[^.;\n]{0,95}?)\b(?:number\s+needed\s+to\s+(?:treat|harm)|NNT[BH]?|NNH)\s*(?:\(\s*NNT[BH]?\s*\))?\s*(?:of|was|=|:|\s)\s*([+-]?\d+(?:\.\d+)?)\b/gi;
  for (const m of norm.matchAll(proseArrNntRe)) {
    const arrNum = parseNum(`${m[1] ?? ""}%`);
    const nntNum = parseNum(m[3] ?? "");
    if (!arrNum || !nntNum) continue;
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 90), Math.min(norm.length, idx + m[0].length + 90));
    if (/\b(?:person[- ]?year|per\s+1000|per\s+100|versus|vs\.?|respectively|compared\s+with|control\s+risk|baseline\s+risk|assumed|model|example|hypothetical|if\s+the)\b/i.test(ctx)) {
      continue;
    }
    checkNntVsArr(nntNum, arrNum, true, "inline prose", snippetAt(norm, idx, m[0].length));
  }

  const proseNntArrRe =
    /\b(?:number\s+needed\s+to\s+(?:treat|harm)|NNT[BH]?|NNH)\s*(?:\(\s*NNT[BH]?\s*\))?\s*(?:of|was|=|:)\s*([+-]?\d+(?:\.\d+)?)(?:[^.;\n]{0,95}?)\b(?:absolute\s+risk\s+(?:reduction|difference)|ARR|ARD)\s*(?:\(\s*(?:ARR|ARD)\s*\))?\s*(?:of|was|=|:)\s*([+-]?\d+(?:\.\d+)?)\s*(%|pp\b|percentage\s+points?)/gi;
  for (const m of norm.matchAll(proseNntArrRe)) {
    const nntNum = parseNum(m[1] ?? "");
    const arrNum = parseNum(`${m[2] ?? ""}%`);
    if (!arrNum || !nntNum) continue;
    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 90), Math.min(norm.length, idx + m[0].length + 90));
    if (/\b(?:person[- ]?year|per\s+1000|per\s+100|versus|vs\.?|respectively|compared\s+with|control\s+risk|baseline\s+risk|assumed|model|example|hypothetical|if\s+the)\b/i.test(ctx)) {
      continue;
    }
    checkNntVsArr(nntNum, arrNum, true, "inline prose", snippetAt(norm, idx, m[0].length));
  }

  return findings;
}

export function scanEpiDiagnosticLrDor(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/(?:\blikelihood\s+ratio\b|\bdiagnostic\s+odds\s+ratio\b|\bnlr\b|\blr\s*[-−]|\bdor\b|\btrue\s+positive\b|\bfalse\s+negative\b|\btp\b|\bfn\b)/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (const tbl of tables) {
    const tblDesc = `${tbl.context} ${tbl.rawHeaders.join(" ")}`;
    const isMetaTbl = POOLED_META_CTX_RE.test(tblDesc);

    const sensCol = tbl.headers.findIndex(
      (h) => /^(?:sens(?:itivity)?|tpr)(?:\s*(?:\([^)]*\)|%))?$/i.test(h) && !/\b(?:diff|change|delta|sd|se)\b/i.test(h),
    );
    const specCol = tbl.headers.findIndex(
      (h) => /^(?:spec(?:ificity)?|tnr)(?:\s*(?:\([^)]*\)|%))?$/i.test(h) && !/\b(?:diff|change|delta|sd|se)\b/i.test(h),
    );
    const lrpCol = tbl.headers.findIndex((h) =>
      /^(?:lr\s*\+?|\+\s*lr|lr\s*\(\s*\+\s*\)|plr|pos(?:itive)?\s*lr|positive\s+likelihood\s+ratio)(?:\s*\([^)]*\))?$/i.test(h) &&
      /(?:\+|plr|pos)/i.test(h),
    );
    const lrnCol = tbl.headers.findIndex((h) =>
      /^(?:lr\s*[-−]|[-−]\s*lr|lr\s*\(\s*[-−]\s*\)|nlr|neg(?:ative)?\s*lr|negative\s+likelihood\s+ratio)(?:\s*\([^)]*\))?$/i.test(h) &&
      !/neutrophil/i.test(tblDesc),
    );
    const dorCol = tbl.headers.findIndex(
      (h) =>
        /^(?:dor|diagnostic\s+odds\s+ratio)(?:\s*\([^)]*\))?$/i.test(h) &&
        !/\bnm\b|\bgroup\b|\bopioid\b|\bmor\b|\bkor\b/i.test(tblDesc),
    );

    const tpCol = tbl.headers.findIndex((h) => /^(?:tp|true\s+positives?)(?:\s*\(n\))?$/i.test(h));
    const fpCol = tbl.headers.findIndex((h) => /^(?:fp|false\s+positives?)(?:\s*\(n\))?$/i.test(h));
    const fnCol = tbl.headers.findIndex((h) => /^(?:fn|false\s+negatives?)(?:\s*\(n\))?$/i.test(h));
    const tnCol = tbl.headers.findIndex((h) => /^(?:tn|true\s+negatives?)(?:\s*\(n\))?$/i.test(h));
    const slash2x2Col = tbl.headers.findIndex(
      (h) =>
        /^(?:tp|fp|fn|tn)\s*\/\s*(?:tp|fp|fn|tn)\s*\/\s*(?:tp|fp|fn|tn)\s*\/\s*(?:tp|fp|fn|tn)$/i.test(h) &&
        !/per\s+100/i.test(h),
    );
    const slashOrder =
      slash2x2Col !== -1
        ? (tbl.headers[slash2x2Col] ?? "")
            .toLowerCase()
            .split("/")
            .map((s) => s.trim())
        : null;
    const validSlashOrder =
      slashOrder &&
      slashOrder.length === 4 &&
      new Set(slashOrder).size === 4 &&
      slashOrder.every((k) => k === "tp" || k === "fp" || k === "fn" || k === "tn")
        ? slashOrder
        : null;
    const ppvCol = tbl.headers.findIndex((h) => /^(?:ppv|positive\s+predictive\s+value)(?:\s*(?:\([^)]*\)|%))?$/i.test(h));
    const npvCol = tbl.headers.findIndex((h) => /^(?:npv|negative\s+predictive\s+value)(?:\s*(?:\([^)]*\)|%))?$/i.test(h));
    const accCol = tbl.headers.findIndex(
      (h) => /^(?:acc(?:uracy)?)(?:\s*(?:\([^)]*\)|%))?$/i.test(h) && !/balanced/i.test(h),
    );

    const sensColPct = sensCol !== -1 && isColumnPercentScale(tbl.rawHeaders[sensCol] ?? "", tbl.rows, sensCol);
    const specColPct = specCol !== -1 && isColumnPercentScale(tbl.rawHeaders[specCol] ?? "", tbl.rows, specCol);
    const ppvColPct = ppvCol !== -1 && isColumnPercentScale(tbl.rawHeaders[ppvCol] ?? "", tbl.rows, ppvCol);
    const npvColPct = npvCol !== -1 && isColumnPercentScale(tbl.rawHeaders[npvCol] ?? "", tbl.rows, npvCol);
    const accColPct = accCol !== -1 && isColumnPercentScale(tbl.rawHeaders[accCol] ?? "", tbl.rows, accCol);

    for (const row of tbl.rows) {
      if (row.cells.length < 3) continue;
      const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 60);
      if (/\b(?:pooled|summary|overall|total|meta|i\s*[2²])\b/i.test(rowLabel) && isMetaTbl) continue;
      const excerpt = row.line.replace(/\s+/g, " ").trim();

      const sensNum = sensCol !== -1 ? parseLeadingNum(row.cells[sensCol] ?? "") : null;
      const specNum = specCol !== -1 ? parseLeadingNum(row.cells[specCol] ?? "") : null;
      const lrpNum = lrpCol !== -1 ? parseLeadingNum(row.cells[lrpCol] ?? "") : null;
      const lrnNum = lrnCol !== -1 ? parseLeadingNum(row.cells[lrnCol] ?? "") : null;
      const dorNum = dorCol !== -1 ? parseLeadingNum(row.cells[dorCol] ?? "") : null;

      const sens = sensNum ? normalizeProb(sensNum, sensColPct) : null;
      const spec = specNum ? normalizeProb(specNum, specColPct) : null;

      if (!isMetaTbl && sens && spec && lrnNum && lrnNum.val >= 0 && !lrnNum.isPercent) {
        if (spec.val >= 0.08 && sens.val <= 0.99 && sens.val >= 0.01) {
          const expLrn = computeLrNeg(sens.val, spec.val);
          const sLo = Math.max(0, sens.val - sens.halfUlp);
          const sHi = Math.min(1, sens.val + sens.halfUlp);
          const spLo = Math.max(0.01, spec.val - spec.halfUlp);
          const spHi = Math.min(1, spec.val + spec.halfUlp);
          const lrnLo = (1 - sHi) / spHi;
          const lrnHi = (1 - sLo) / spLo;
          const tol = lrnNum.halfUlp + Math.max(0.03, 0.06 * expLrn);
          if (
            (lrnNum.val + lrnNum.halfUlp < lrnLo - tol || lrnNum.val - lrnNum.halfUlp > lrnHi + tol) &&
            Math.abs(lrnNum.val - expLrn) > 0.05
          ) {
            const ratio = Math.max(
              (lrnNum.val + 0.01) / (expLrn + 0.01),
              (expLrn + 0.01) / (lrnNum.val + 0.01),
            );
            if (ratio >= 1.2) {
              const key = `tbl-lrn:${tbl.headerIdx}:${rowLabel}:${sensNum?.raw}:${specNum?.raw}:${lrnNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `epi-diag-${findings.length + 1}`,
                  detector: "epi_diagnostic_lr_dor",
                  label: `Negative likelihood ratio (LR−) contradicts (1 − Sens) / Spec (${rowLabel})`,
                  severity: ratio >= 2.0 ? "CRITICAL" : "HIGH",
                  excerpt: excerpt.slice(0, 200),
                  reported: `Sens = ${sensNum?.raw}, Spec = ${specNum?.raw}, LR− = ${lrnNum.raw}`,
                  computed: `LR− = (1 − Sens) / Spec = ${expLrn.toFixed(3)} (rounding range [${lrnLo.toFixed(3)}, ${lrnHi.toFixed(3)}])`,
                  explanation: `Negative likelihood ratio equals (1 − Sensitivity) / Specificity = ${expLrn.toFixed(3)}, contradicting printed LR− = ${lrnNum.raw} (${ratio.toFixed(2)}× discrepancy).`,
                  assumption: "Applies to single-study binary diagnostic accuracy tables (excluding independently pooled univariate meta-analysis summaries).",
                });
              }
            }
          }
        }
      }

      if (!isMetaTbl && lrpNum && lrnNum && dorNum && lrpNum.val > 0 && lrnNum.val > 0.01 && dorNum.val > 0) {
        const expDor = computeDorFromLrs(lrpNum.val, lrnNum.val);
        const lrpLo = Math.max(1e-4, lrpNum.val - lrpNum.halfUlp);
        const lrpHi = lrpNum.val + lrpNum.halfUlp;
        const lrnLo = Math.max(1e-4, lrnNum.val - lrnNum.halfUlp);
        const lrnHi = lrnNum.val + lrnNum.halfUlp;
        const dorLo = lrpLo / lrnHi;
        const dorHi = lrpHi / lrnLo;
        const outside = dorNum.val + dorNum.halfUlp < dorLo * 0.85 || dorNum.val - dorNum.halfUlp > dorHi * 1.15;
        const ratio = Math.max(dorNum.val / expDor, expDor / dorNum.val);
        if (outside && ratio >= 1.35 && Math.abs(dorNum.val - expDor) > 0.5) {
          const key = `tbl-dor-lr:${tbl.headerIdx}:${rowLabel}:${lrpNum.raw}:${lrnNum.raw}:${dorNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `epi-diag-${findings.length + 1}`,
              detector: "epi_diagnostic_lr_dor",
              label: `Diagnostic odds ratio (DOR) contradicts LR+ / LR− (${rowLabel})`,
              severity: ratio >= 2.5 ? "CRITICAL" : "HIGH",
              excerpt: excerpt.slice(0, 200),
              reported: `LR+ = ${lrpNum.raw}, LR− = ${lrnNum.raw}, DOR = ${dorNum.raw}`,
              computed: `DOR = LR+ / LR− = ${expDor.toFixed(2)} (rounding range [${dorLo.toFixed(2)}, ${dorHi.toFixed(2)}])`,
              explanation: `Diagnostic odds ratio satisfies DOR = LR+ / LR− = ${expDor.toFixed(2)}, contradicting printed DOR = ${dorNum.raw} (${ratio.toFixed(2)}× discrepancy).`,
              assumption: "Applies to single-study diagnostic tables where LR+, LR−, and DOR derive from the same 2×2 table without continuity-correction mismatch.",
              proof: buildVerifiedProof("ratio", [lrpNum.val, lrnNum.val], dorNum.raw),
            });
          }
        }
      } else if (
        !isMetaTbl &&
        sens &&
        spec &&
        dorNum &&
        dorNum.val > 0 &&
        sens.val > 0.05 &&
        sens.val < 0.97 &&
        spec.val > 0.05 &&
        spec.val < 0.97
      ) {
        const expDor = computeDor(sens.val, spec.val);
        const sLo = Math.max(0.01, sens.val - sens.halfUlp);
        const sHi = Math.min(0.995, sens.val + sens.halfUlp);
        const spLo = Math.max(0.01, spec.val - spec.halfUlp);
        const spHi = Math.min(0.995, spec.val + spec.halfUlp);
        const dorLo = computeDor(sLo, spLo);
        const dorHi = computeDor(sHi, spHi);
        const outside = dorNum.val + dorNum.halfUlp < dorLo * 0.82 || dorNum.val - dorNum.halfUlp > dorHi * 1.18;
        const ratio = Math.max(dorNum.val / expDor, expDor / dorNum.val);
        if (outside && ratio >= 1.4 && Math.abs(dorNum.val - expDor) > 0.5) {
          const key = `tbl-dor-ss:${tbl.headerIdx}:${rowLabel}:${sensNum?.raw}:${specNum?.raw}:${dorNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `epi-diag-${findings.length + 1}`,
              detector: "epi_diagnostic_lr_dor",
              label: `Diagnostic odds ratio (DOR) contradicts Sens & Spec (${rowLabel})`,
              severity: ratio >= 2.5 ? "CRITICAL" : "HIGH",
              excerpt: excerpt.slice(0, 200),
              reported: `Sens = ${sensNum?.raw}, Spec = ${specNum?.raw}, DOR = ${dorNum.raw}`,
              computed: `DOR = (Sens·Spec)/((1−Sens)(1−Spec)) = ${expDor.toFixed(2)}`,
              explanation: `From Sensitivity = ${(sens.val * 100).toFixed(1)}% and Specificity = ${(spec.val * 100).toFixed(1)}%, DOR = ${expDor.toFixed(2)} (rounding range [${dorLo.toFixed(2)}, ${dorHi.toFixed(2)}]), contradicting printed DOR = ${dorNum.raw}.`,
              assumption: "Applies to single-study 2×2 diagnostic tables without zero-cell Haldane continuity correction.",
            });
          }
        }
      }

      let counts2x2: { tp: number; fp: number; fn: number; tn: number } | null = null;
      if (tpCol !== -1 && fpCol !== -1 && fnCol !== -1 && tnCol !== -1) {
        const tpN = parseNum(row.cells[tpCol] ?? "");
        const fpN = parseNum(row.cells[fpCol] ?? "");
        const fnN = parseNum(row.cells[fnCol] ?? "");
        const tnN = parseNum(row.cells[tnCol] ?? "");
        if (
          tpN &&
          fpN &&
          fnN &&
          tnN &&
          !tpN.isPercent &&
          !fpN.isPercent &&
          !fnN.isPercent &&
          !tnN.isPercent &&
          Number.isInteger(tpN.val) &&
          Number.isInteger(fpN.val) &&
          Number.isInteger(fnN.val) &&
          Number.isInteger(tnN.val) &&
          tpN.val >= 0 &&
          fpN.val >= 0 &&
          fnN.val >= 0 &&
          tnN.val >= 0
        ) {
          counts2x2 = { tp: tpN.val, fp: fpN.val, fn: fnN.val, tn: tnN.val };
        }
      } else if (slash2x2Col !== -1 && validSlashOrder && slash2x2Col < row.cells.length) {
        const sm = (row.cells[slash2x2Col] ?? "").trim().match(/^(\d+(?:,\d{3})*)\s*\/\s*(\d+(?:,\d{3})*)\s*\/\s*(\d+(?:,\d{3})*)\s*\/\s*(\d+(?:,\d{3})*)$/);
        if (sm?.[1] && sm[2] && sm[3] && sm[4]) {
          const vals = [sm[1], sm[2], sm[3], sm[4]].map((v) => Number(v.replace(/,/g, "")));
          const map2x2: Record<string, number> = {};
          for (let k = 0; k < 4; k++) {
            const keyName = validSlashOrder[k];
            const numVal = vals[k];
            if (keyName !== undefined && numVal !== undefined && Number.isInteger(numVal)) {
              map2x2[keyName] = numVal;
            }
          }
          if (
            map2x2.tp !== undefined &&
            map2x2.fp !== undefined &&
            map2x2.fn !== undefined &&
            map2x2.tn !== undefined
          ) {
            counts2x2 = { tp: map2x2.tp, fp: map2x2.fp, fn: map2x2.fn, tn: map2x2.tn };
          }
        }
      }

      if (counts2x2) {
        const { tp, fp, fn, tn } = counts2x2;
        const tot = tp + fp + fn + tn;
        if (tot >= 10) {
          const check2x2Metric = (
            metricName: string,
            repNum: NumVal | null,
            colPct: boolean,
            numCount: number,
            denCount: number,
          ) => {
            if (!repNum || denCount <= 0) return;
            const rep = normalizeProb(repNum, colPct);
            if (!rep) return;
            const exact = numCount / denCount;
            const tol = rep.halfUlp + 0.015;
            if (Math.abs(rep.val - exact) > tol) {
              const key = `tbl-2x2-${metricName}:${tbl.headerIdx}:${rowLabel}:${tp}:${fp}:${fn}:${tn}:${repNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `epi-diag-${findings.length + 1}`,
                  detector: "epi_diagnostic_lr_dor",
                  label: `2×2 TP/FP/FN/TN counts contradict printed ${metricName} (${rowLabel})`,
                  severity: Math.abs(rep.val - exact) >= 0.05 ? "CRITICAL" : "HIGH",
                  excerpt: excerpt.slice(0, 200),
                  reported: `TP=${tp}, FP=${fp}, FN=${fn}, TN=${tn}, ${metricName}=${repNum.raw}`,
                  computed: `${metricName} = ${numCount}/${denCount} = ${(exact * (rep.isPct ? 100 : 1)).toFixed(2)}${rep.isPct ? "%" : ""}`,
                  explanation: `From printed 2×2 counts (TP=${tp}, FP=${fp}, FN=${fn}, TN=${tn}), ${metricName} equals ${numCount}/${denCount} = ${(exact * 100).toFixed(2)}%, contradicting reported ${(rep.val * 100).toFixed(2)}%.`,
                  assumption: "Applies when TP, FP, FN, TN are exact counts for the same diagnostic evaluation row.",
                });
              }
            }
          };

          check2x2Metric("Sensitivity", sensNum, sensColPct, tp, tp + fn);
          check2x2Metric("Specificity", specNum, specColPct, tn, tn + fp);
          if (ppvCol !== -1) {
            check2x2Metric("PPV", parseLeadingNum(row.cells[ppvCol] ?? ""), ppvColPct, tp, tp + fp);
          }
          if (npvCol !== -1) {
            check2x2Metric("NPV", parseLeadingNum(row.cells[npvCol] ?? ""), npvColPct, tn, tn + fn);
          }
          if (accCol !== -1) {
            check2x2Metric("Accuracy", parseLeadingNum(row.cells[accCol] ?? ""), accColPct, tp + tn, tot);
          }
        }
      }
    }
  }

  return findings;
}

function parseTimepointHeader(raw: string): { time: number; unit: string; kind: "surv" | "inc" | "plain" } | null {
  const h = raw.trim().toLowerCase();
  if (
    /\b(?:conditional|interval|annual|period|landmark|change|diff|delta|hr|hazard|or|rr|p[- ]?val|se|sd|auc|auroc|roc|c[- ]?index|c[- ]?stat|brier|ibs|sens|spec|time[- ]?dependent|event\s*\(|n\s*\(|follow[- ]?up|mid[- ]?term|recovery|long[- ]?term|short[- ]?term)\b/i.test(
      h,
    ) ||
    /^\+|to\s*<?\s*\d|\d\s*[-–—]\s*\d/.test(h)
  ) {
    return null;
  }
  const m = h.match(
    /(?:^|\b)(\d+(?:\.\d+)?)\s*[- ]?(year|yr|month|mo|day|week|wk)s?(?:\b|$)/i,
  );
  if (!m?.[1] || !m[2]) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val < 0) return null;
  let unit = m[2].toLowerCase();
  if (unit === "yr") unit = "year";
  if (unit === "mo") unit = "month";
  if (unit === "wk") unit = "week";
  const isSurv = /\b(?:survival|os|pfs|dfs|rfs|efs|css|dss|ffs)\b/i.test(h);
  const isInc = /\b(?:cumulative\s+(?:incidence|mortality|risk|failure|recurrence|relapse)|cif)\b/i.test(h);
  const isNonSurvEvent = /\b(?:mortality|death|incidence|progression|recurrence|relapse|failure|seroreversion|hospitalization|event|mace|complication)\b/i.test(
    h,
  );
  if (isSurv && (isInc || isNonSurvEvent)) return null;
  if (isSurv) return { time: val, unit, kind: "surv" };
  if (isInc) return { time: val, unit, kind: "inc" };
  if (isNonSurvEvent) return null;
  return { time: val, unit, kind: "plain" };
}

export function scanEpiSurvivalKmClosure(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:kaplan[- ]?meier|survival|cumulative\s+incidence|number\s+at\s+risk|no\.?\s+at\s+risk|patients\s+at\s+risk|overall\s+survival|median\s+(?:overall\s+|progression[- ]?free\s+)?survival)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const docIsConditionalSurv = /\bconditional\s+(?:overall\s+|disease[- ]?free\s+|cancer[- ]?specific\s+)?survival\b/i.test(
    norm.slice(0, 3000),
  );
  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (const tbl of tables) {
    const tblDesc = `${tbl.context} ${tbl.rawHeaders.join(" ")}`;
    const skipMonoCtx =
      docIsConditionalSurv ||
      /\b(?:conditional\s+survival|period\s+survival|interval\s+survival|annual\s+survival|relative\s+survival|net\s+survival|landmark|left[- ]?truncat|delayed\s+entry|dynamic\s+cohort|person[- ]?year|hazard\s+rate|age\s+group|cohort\s+year|calendar\s+year|follow[- ]?up\s+duration|seroreversion|progression|hospitalization|mace|revascularization|baseline\s+characteristics)\b/i.test(
        tblDesc,
      );

    const timeCols: Array<{ col: number; time: number; unit: string; kind: "surv" | "inc" | "plain"; hdr: string }> = [];
    for (let c = 1; c < tbl.rawHeaders.length; c++) {
      const parsed = parseTimepointHeader(tbl.rawHeaders[c] ?? "");
      if (parsed) {
        timeCols.push({ col: c, ...parsed, hdr: tbl.rawHeaders[c] ?? "" });
      }
    }

    const byUnit = new Map<string, typeof timeCols>();
    for (const tc of timeCols) {
      const list = byUnit.get(tc.unit) ?? [];
      list.push(tc);
      byUnit.set(tc.unit, list);
    }

    const tblExplicitSurv =
      /\b(?:overall\s+survival|progression[- ]?free\s+survival|disease[- ]?free\s+survival|recurrence[- ]?free\s+survival|survival\s+(?:rate|probability|estimates?))\b/i.test(
        tblDesc,
      ) &&
      !/\b(?:cumulative\s+incidence|mortality|death|relapse|recurrence\s+rate|event\s+rate|adverse|outcome|incidence|seroreversion|progression)\b/i.test(
        tblDesc,
      );

    const tblExplicitInc =
      /\b(?:cumulative\s+incidence|cumulative\s+mortality|cumulative\s+risk)\b/i.test(tblDesc) &&
      !/\b(?:survival|baseline\s+characteristics|mean\s*\(\s*sd\s*\)|age\b)\b/i.test(tblDesc);

    if (!skipMonoCtx) {
      for (const [, cols] of byUnit) {
        const sorted = cols.toSorted((a, b) => a.time - b.time);
        const deduped: typeof sorted = [];
        for (const item of sorted) {
          if (deduped.length === 0 || item.time > (deduped[deduped.length - 1]?.time ?? -1)) {
            deduped.push(item);
          }
        }
        if (deduped.length < 2) continue;
        const explicitSurvCols = deduped.every((d) => d.kind === "surv");
        const explicitIncCols = deduped.every((d) => d.kind === "inc");
        const sameKindSurv = explicitSurvCols || (tblExplicitSurv && deduped.every((d) => d.kind !== "inc"));
        const sameKindInc = explicitIncCols || (tblExplicitInc && deduped.every((d) => d.kind !== "surv"));

        for (const row of tbl.rows) {
          if (row.cells.length < 3) continue;
          const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 60);
          if (
            /\b(?:conditional|annual|interval|landmark|p[- ]?val|hazard|hr\b|ratio|diff|change|delta|median|mean|iqr|sd\b|se\b|events?\b|deaths?\b|censored|age\b|bmi\b|sex\b|male\b|female\b|score\b|hospitalization|stroke|infarction|bleeding|complication|progression|seroreversion)\b/i.test(
              rowLabel,
            )
          ) {
            continue;
          }
          const isRiskRow = /\b(?:no\.?\s*at\s*risk|number\s+at\s+risk|patients?\s+at\s+risk|subjects?\s+at\s+risk|at\s+risk)\b/i.test(
            rowLabel,
          );

          if (isRiskRow) {
            let prev: { time: number; hdr: string; num: NumVal } | null = null;
            for (const tc of deduped) {
              const nVal = parseNum(row.cells[tc.col] ?? "");
              if (!nVal || nVal.isPercent || !Number.isInteger(nVal.val) || nVal.val < 0) continue;
              if (prev && nVal.val > prev.num.val) {
                const key = `km-nar:${tbl.headerIdx}:${rowLabel}:${prev.hdr}:${tc.hdr}:${prev.num.val}:${nVal.val}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `epi-surv-${findings.length + 1}`,
                    detector: "epi_survival_km_closure",
                    label: `Number at risk increases over time (${rowLabel})`,
                    severity: "CRITICAL",
                    excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 200),
                    reported: `${prev.hdr}: n = ${prev.num.raw} → ${tc.hdr}: n = ${nVal.raw}`,
                    computed: `Number at risk must satisfy n(${tc.hdr}) ≤ n(${prev.hdr}) = ${prev.num.raw}`,
                    explanation: `In a fixed cohort without delayed entry, the Kaplan–Meier number at risk is monotonically non-increasing over time; jumping from ${prev.num.raw} at ${prev.hdr} to ${nVal.raw} at ${tc.hdr} is impossible.`,
                    assumption: "Applies to fixed-entry Kaplan–Meier risk tables without left-truncation or late cohort enrollment.",
                  });
                }
              }
              prev = { time: tc.time, hdr: tc.hdr, num: nVal };
            }
            continue;
          }

          if (!sameKindSurv && !sameKindInc) continue;
          const rowPrefix = row.cells.slice(0, 2).join(" ");
          const rowIsInc = /\b(?:mortality|death|incidence|cif|recurrence|relapse|failure)\b/i.test(rowPrefix);
          const rowIsSurv = /\b(?:survival|os\b|pfs\b|dfs\b|rfs\b|efs\b)\b/i.test(rowPrefix);
          if (sameKindSurv && rowIsInc) continue;
          if (sameKindInc && rowIsSurv) continue;

          let prev: { time: number; hdr: string; val: number; halfUlp: number; raw: string; isPct: boolean } | null = null;
          for (const tc of deduped) {
            const rawCell = row.cells[tc.col] ?? "";
            if (/^\d+\s*\(\s*\d+\s*\)$/.test(rawCell.trim()) || /\(\s*\d+\s*\/\s*\d+\s*\)/.test(rawCell)) {
              continue;
            }
            const nVal = parseLeadingNum(rawCell);
            if (!nVal) continue;
            const colPct = isColumnPercentScale(tc.hdr, tbl.rows, tc.col);
            const p = normalizeProb(nVal, colPct);
            if (!p) continue;
            if (prev && p.isPct === prev.isPct) {
              const tol = prev.halfUlp + p.halfUlp + 0.015;
              if (sameKindSurv && p.val > prev.val + tol) {
                const gapPp = (p.val - prev.val) * 100;
                const key = `km-surv-mono:${tbl.headerIdx}:${rowLabel}:${prev.hdr}:${tc.hdr}:${prev.raw}:${nVal.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `epi-surv-${findings.length + 1}`,
                    detector: "epi_survival_km_closure",
                    label: `Kaplan–Meier survival increases at later timepoint (${rowLabel})`,
                    severity: gapPp >= 5 ? "CRITICAL" : "HIGH",
                    excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 200),
                    reported: `${prev.hdr} = ${prev.raw}${prev.isPct ? "%" : ""} → ${tc.hdr} = ${nVal.raw}${p.isPct ? "%" : ""}`,
                    computed: `S(${tc.hdr}) must be ≤ S(${prev.hdr}) (+${gapPp.toFixed(1)} pp impossible rise)`,
                    explanation: `Cumulative survival probability S(t) is mathematically non-increasing in t; rising from ${(prev.val * 100).toFixed(1)}% at ${prev.hdr} to ${(p.val * 100).toFixed(1)}% at ${tc.hdr} (+${gapPp.toFixed(1)} pp) is impossible for a single cohort.`,
                    assumption: "Applies to cumulative Kaplan–Meier survival curves for the same cohort (not conditional, period, or relative survival).",
                  });
                }
              } else if (sameKindInc && p.val < prev.val - tol) {
                const gapPp = (prev.val - p.val) * 100;
                const key = `km-inc-mono:${tbl.headerIdx}:${rowLabel}:${prev.hdr}:${tc.hdr}:${prev.raw}:${nVal.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `epi-surv-${findings.length + 1}`,
                    detector: "epi_survival_km_closure",
                    label: `Cumulative incidence decreases at later timepoint (${rowLabel})`,
                    severity: gapPp >= 5 ? "CRITICAL" : "HIGH",
                    excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 200),
                    reported: `${prev.hdr} = ${prev.raw}${prev.isPct ? "%" : ""} → ${tc.hdr} = ${nVal.raw}${p.isPct ? "%" : ""}`,
                    computed: `CIF(${tc.hdr}) must be ≥ CIF(${prev.hdr}) (−${gapPp.toFixed(1)} pp impossible drop)`,
                    explanation: `Cumulative incidence F(t) is mathematically non-decreasing in t; dropping from ${(prev.val * 100).toFixed(1)}% at ${prev.hdr} to ${(p.val * 100).toFixed(1)}% at ${tc.hdr} (−${gapPp.toFixed(1)} pp) is impossible for a single cohort.`,
                    assumption: "Applies to cumulative incidence or cumulative mortality functions on the same cohort.",
                  });
                }
              }
            }
            prev = { time: tc.time, hdr: tc.hdr, val: p.val, halfUlp: p.halfUlp, raw: nVal.raw, isPct: p.isPct };
          }
        }
      }
    }

    const survOnlyCol = tbl.headers.findIndex(
      (h) =>
        /^(?:overall\s+survival|survival\s+rate|os\s+rate)(?:\s*(?:\(%?\)|%))?$/i.test(h) &&
        !/median|mean|time|month|year|conditional|relative/i.test(h),
    );
    const mortOnlyCol = tbl.headers.findIndex(
      (h) =>
        /^(?:overall\s+mortality|all[- ]?cause\s+mortality|mortality\s+rate|death\s+rate|cumulative\s+mortality)(?:\s*(?:\(%?\)|%))?$/i.test(
          h,
        ) && !/cause[- ]?specific|cancer[- ]?specific|cardiac|in[- ]?hospital|30[- ]?day|90[- ]?day|rate\s+ratio|per\s+1/i.test(h),
    );
    if (
      survOnlyCol !== -1 &&
      mortOnlyCol !== -1 &&
      !/\b(?:competing\s+risk|cause[- ]?specific|cancer[- ]?specific|in[- ]?hospital|conditional|relative\s+survival)\b/i.test(
        tblDesc,
      )
    ) {
      const sPct = isColumnPercentScale(tbl.rawHeaders[survOnlyCol] ?? "", tbl.rows, survOnlyCol);
      const mPct = isColumnPercentScale(tbl.rawHeaders[mortOnlyCol] ?? "", tbl.rows, mortOnlyCol);
      for (const row of tbl.rows) {
        if (row.cells.length <= Math.max(survOnlyCol, mortOnlyCol)) continue;
        const sN = parseLeadingNum(row.cells[survOnlyCol] ?? "");
        const mN = parseLeadingNum(row.cells[mortOnlyCol] ?? "");
        if (!sN || !mN) continue;
        const sP = normalizeProb(sN, sPct);
        const mP = normalizeProb(mN, mPct);
        if (!sP || !mP) continue;
        const sum = sP.val + mP.val;
        const tol = sP.halfUlp + mP.halfUlp + 0.025;
        if (Math.abs(sum - 1) > tol) {
          const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 60);
          const key = `km-comp:${tbl.headerIdx}:${rowLabel}:${sN.raw}:${mN.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `epi-surv-${findings.length + 1}`,
              detector: "epi_survival_km_closure",
              label: `Overall survival and all-cause mortality do not sum to 100% (${rowLabel})`,
              severity: Math.abs(sum - 1) >= 0.05 ? "CRITICAL" : "HIGH",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 200),
              reported: `Survival = ${sN.raw}, Mortality = ${mN.raw} (sum = ${(sum * 100).toFixed(1)}%)`,
              computed: "S(t) + M(t) = 100.0% at matching timepoint",
              explanation: `For all-cause mortality at the same follow-up horizon, overall survival (${(sP.val * 100).toFixed(1)}%) plus cumulative mortality (${(mP.val * 100).toFixed(1)}%) must sum to 100%, but printed values sum to ${(sum * 100).toFixed(1)}%.`,
              assumption: "Applies when overall survival and all-cause mortality summarize the same cohort and time horizon.",
            });
          }
        }
      }
    }

    const medianCol = tbl.headers.findIndex((h) =>
      /^(?:median\s+(?:os|pfs|dfs|rfs|efs|survival|overall\s+survival|progression[- ]?free\s+survival)|os\s*\(months?\)|pfs\s*\(months?\))(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    if (medianCol !== -1) {
      const medHdr = tbl.rawHeaders[medianCol] ?? "";
      const nextH = tbl.headers[medianCol + 1] ?? "";
      const hasPureAdjCi =
        !/\b95\s*%\s*ci\b/i.test(medHdr) &&
        /^(?:95\s*%\s*ci|ci\s*\(?\s*95\s*%\s*\)?|95\s*%\s*confidence\s+interval)$/i.test(nextH);
      for (const row of tbl.rows) {
        if (row.cells.length <= medianCol) continue;
        const medCell = row.cells[medianCol] ?? "";
        if (/\b(?:nr|na|not\s+reached|iqr|range)\b/i.test(medCell)) continue;
        const medNum = parseLeadingNum(medCell);
        if (!medNum || medNum.isPercent || medNum.val < 0) continue;
        let ciRaw = "";
        if (cellHasLeadingEstimateBeforeBracket(medCell)) {
          if (!/\b95\s*%\s*ci\b/i.test(medHdr) && !/\b95\s*%\s*ci\b/i.test(medCell)) continue;
          ciRaw = medCell;
        } else if (hasPureAdjCi && row.cells[medianCol + 1]) {
          const adjCell = row.cells[medianCol + 1] ?? "";
          if (cellHasLeadingEstimateBeforeBracket(adjCell)) continue;
          ciRaw = adjCell;
        } else {
          continue;
        }
        const ci = parseCiBounds(ciRaw);
        if (!ci || ci.lo.val < 0 || ci.hi.val <= ci.lo.val) continue;
        const tol = medNum.halfUlp + Math.max(ci.lo.halfUlp, ci.hi.halfUlp) + 0.05;
        if (medNum.val < ci.lo.val - tol || medNum.val > ci.hi.val + tol) {
          const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 60);
          const key = `km-med-ci:${tbl.headerIdx}:${rowLabel}:${medNum.raw}:${ci.lo.raw}:${ci.hi.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `epi-surv-${findings.length + 1}`,
              detector: "epi_survival_km_closure",
              label: `Median survival lies outside its own 95% CI (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 200),
              reported: `Median = ${medNum.raw} (95% CI ${ci.lo.raw} to ${ci.hi.raw})`,
              computed: `Median must lie within [${ci.lo.raw}, ${ci.hi.raw}]`,
              explanation: `Printed median survival (${medNum.raw}) lies strictly outside its own 95% confidence interval [${ci.lo.raw}, ${ci.hi.raw}].`,
              assumption: "Applies to Kaplan–Meier median survival with its paired 95% CI (excluding IQRs or ranges).",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanEpiPredictionCalibration(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:brier\s+score|scaled\s+brier|somers|d_?xy|net\s+reclassification|\bnri\b|\bidi\b|calibration\s+(?:slope|intercept)|observed\s*\/\s*expected|expected\s*\/\s*observed|o\s*\/\s*e\s+ratio|e\s*\/\s*o\s+ratio|o\/e|e\/o|tripod|c[- ]?index|c[- ]?statistic)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (const tbl of tables) {
    const tblCtx = `${tbl.context} ${tbl.rawHeaders.join(" ")}`;
    const isMultiClassBrier = /\b(?:multi[- ]?class|multinomial|categorical|ranked\s+probability|continuous\s+ranked|crps)\b/i.test(
      tblCtx,
    );

    const brierCol = tbl.headers.findIndex(
      (h) =>
        /^(?:(?:apparent|cv|validated|test|internal|external)?\s*brier(?:\s+score)?|ibs|integrated\s+brier(?:\s+score)?)(?:\s*\([^)]*\))?$/i.test(
          h,
        ) && !/scaled|skill|bss|ipa|diff|change|delta/i.test(h),
    );
    const ipaCol = tbl.headers.findIndex((h) =>
      /^(?:scaled\s+brier(?:\s+score)?|brier\s+skill\s+score|\bbss\b|\bipa\b|index\s+of\s+prediction\s+accuracy)(?:\s*(?:\(%?\)|%))?$/i.test(
        h,
      ),
    );
    const cCol = tbl.headers.findIndex((h) =>
      /^(?:c[- ]?(?:index|stat(?:istic)?)|harrell(?:'s|’s)?\s*c(?:[- ]?index)?|concordance(?:\s+index)?|auc|auroc)(?:\s*\([^)]*\))?$/i.test(
        h,
      ),
    );
    const dxyCol = tbl.headers.findIndex((h) =>
      /^(?:somers(?:'s?|’s?)?\s*d(?:\s*_?\s*xy)?|d\s*_?\s*xy)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const nriTotCol = tbl.headers.findIndex(
      (h) =>
        /^(?:(?:overall|total|continuous|category[- ]?free|categorical)?\s*nri|net\s+reclassification\s+(?:index|improvement))(?:\s*(?:\(%?\)|%|\(95%\s*ci\)))?$/i.test(
          h,
        ) && !/event|case|control|non[- ]?event|p[- ]?val|se\b/i.test(h),
    );
    const nriEvCol = tbl.headers.findIndex((h) =>
      /^(?:nri[\s_]*(?:\+|events?|cases?)|event\s+nri|nri\s*\(\s*events?\s*\)|nri_?e)(?:\s*(?:\(%?\)|%|\(95%\s*ci\)))?$/i.test(
        h,
      ),
    );
    const nriNonEvCol = tbl.headers.findIndex((h) =>
      /^(?:nri[\s_]*(?:[-−]|non[- ]?events?|controls?)|non[- ]?event\s+nri|nri\s*\(\s*non[- ]?events?\s*\)|nri_?ne)(?:\s*(?:\(%?\)|%|\(95%\s*ci\)))?$/i.test(
        h,
      ),
    );
    const idiCol = tbl.headers.findIndex(
      (h) =>
        /^(?:idi|integrated\s+discrimination\s+improvement)(?:\s*(?:\(%?\)|%|\(95%\s*ci\)))?$/i.test(h) &&
        !/relative|p[- ]?val|se\b/i.test(h),
    );
    const oeCol = tbl.headers.findIndex((h) =>
      /^(?:o\s*\/\s*e(?:\s+ratio)?|observed\s*\/\s*expected(?:\s+ratio)?|o\s*:\s*e)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const eoCol = tbl.headers.findIndex((h) =>
      /^(?:e\s*\/\s*o(?:\s+ratio)?|expected\s*\/\s*observed(?:\s+ratio)?|e\s*:\s*o)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const obsCol = tbl.headers.findIndex((h) =>
      /^(?:observed(?:\s+(?:events?|deaths?|risk|rate))?|o)(?:\s*(?:\(%?\)|%|n))?$/i.test(h),
    );
    const expCol = tbl.headers.findIndex((h) =>
      /^(?:expected(?:\s+(?:events?|deaths?|risk|rate))?|(?:mean\s+)?predicted(?:\s+(?:events?|deaths?|risk|rate))?|e)(?:\s*(?:\(%?\)|%|n))?$/i.test(
        h,
      ),
    );

    const cColPct = cCol !== -1 && isColumnPercentScale(tbl.rawHeaders[cCol] ?? "", tbl.rows, cCol);
    const nriTotPct = nriTotCol !== -1 && /%|percent/i.test(tbl.rawHeaders[nriTotCol] ?? "");
    const nriEvPct = nriEvCol !== -1 && /%|percent/i.test(tbl.rawHeaders[nriEvCol] ?? "");
    const nriNonEvPct = nriNonEvCol !== -1 && /%|percent/i.test(tbl.rawHeaders[nriNonEvCol] ?? "");
    const idiPct = idiCol !== -1 && /%|percent/i.test(tbl.rawHeaders[idiCol] ?? "");
    const ipaPct = ipaCol !== -1 && /%|percent/i.test(tbl.rawHeaders[ipaCol] ?? "");

    for (const row of tbl.rows) {
      if (row.cells.length < 2) continue;
      const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 60);
      const excerpt = row.line.replace(/\s+/g, " ").trim();

      if (brierCol !== -1 && !isMultiClassBrier && brierCol < row.cells.length) {
        const bsCell = row.cells[brierCol] ?? "";
        if (!/[×x]\s*10|e[+-]?\d/i.test(bsCell)) {
          const bs = parseLeadingNum(bsCell);
          if (bs && !bs.isPercent && (bs.val < -0.005 || bs.val > 1.005)) {
            const key = `pred-brier:${tbl.headerIdx}:${rowLabel}:${bs.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `epi-pred-${findings.length + 1}`,
                detector: "epi_prediction_calibration",
                label: `Brier score outside [0, 1] (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: excerpt.slice(0, 200),
                reported: `Brier score = ${bs.raw}`,
                computed: "Binary Brier score = mean((p_i − y_i)²) ∈ [0, 1]",
                explanation: `For any binary or survival outcome, the Brier score is a mean squared probability error strictly bounded in [0, 1]; reported ${bs.raw} is mathematically impossible.`,
                assumption: "Applies to binary or survival (integrated) Brier scores on the [0, 1] probability scale.",
              });
            }
          }
        }
      }

      if (ipaCol !== -1 && ipaCol < row.cells.length) {
        const ipa = parseLeadingNum(row.cells[ipaCol] ?? "");
        if (ipa) {
          const isPct = ipa.isPercent || ipaPct || Math.abs(ipa.val) > 5;
          const v = ipa.val / (isPct ? 100 : 1);
          if (v > 1.005) {
            const key = `pred-ipa:${tbl.headerIdx}:${rowLabel}:${ipa.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `epi-pred-${findings.length + 1}`,
                detector: "epi_prediction_calibration",
                label: `Scaled Brier / IPA exceeds 1.0 (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: excerpt.slice(0, 200),
                reported: `Scaled Brier / IPA = ${ipa.raw}${isPct ? "%" : ""}`,
                computed: "IPA = 1 − BS / BS_null ≤ 1.0 (100%)",
                explanation: `Because Brier score BS ≥ 0, scaled Brier (IPA = 1 − BS/BS_null) can never exceed 1.0 (100%); reported ${ipa.raw} is impossible.`,
                assumption: "Applies to Steyerberg scaled Brier / Kattan–Gerds IPA.",
              });
            }
          }
        }
      }

      if (cCol !== -1 && dxyCol !== -1 && cCol < row.cells.length && dxyCol < row.cells.length) {
        const cNum = parseLeadingNum(row.cells[cCol] ?? "");
        const dNum = parseLeadingNum(row.cells[dxyCol] ?? "");
        if (cNum && dNum && !dNum.isPercent) {
          const cP = normalizeProb(cNum, cColPct);
          if (cP && cP.val >= 0 && cP.val <= 1 && Math.abs(dNum.val) <= 1.05) {
            const expDxy = computeSomersDxyFromC(cP.val);
            const tol = 2 * cP.halfUlp + dNum.halfUlp + 0.015;
            if (Math.abs(dNum.val - expDxy) > tol) {
              const key = `pred-dxy:${tbl.headerIdx}:${rowLabel}:${cNum.raw}:${dNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `epi-pred-${findings.length + 1}`,
                  detector: "epi_prediction_calibration",
                  label: `Somers' Dxy contradicts 2·C − 1 (${rowLabel})`,
                  severity: Math.abs(dNum.val - expDxy) >= 0.04 ? "CRITICAL" : "HIGH",
                  excerpt: excerpt.slice(0, 200),
                  reported: `C = ${cNum.raw}, Somers' Dxy = ${dNum.raw}`,
                  computed: `Dxy = 2·C − 1 = ${expDxy.toFixed(3)}`,
                  explanation: `Harrell's concordance index C and Somers' rank correlation Dxy satisfy the exact algebraic identity Dxy = 2·C − 1 = ${expDxy.toFixed(3)}, contradicting printed Dxy = ${dNum.raw}.`,
                  assumption: "Applies when C-index and Somers' Dxy are computed on the same validation sample (not optimism-corrected vs apparent mixed).",
                });
              }
            }
          }
        }
      }

      if (nriTotCol !== -1 && nriEvCol !== -1 && nriNonEvCol !== -1) {
        const totN = parseLeadingNum(row.cells[nriTotCol] ?? "");
        const evN = parseLeadingNum(row.cells[nriEvCol] ?? "");
        const nonEvN = parseLeadingNum(row.cells[nriNonEvCol] ?? "");
        if (totN && evN && nonEvN) {
          const anyPct =
            totN.isPercent ||
            evN.isPercent ||
            nonEvN.isPercent ||
            nriTotPct ||
            nriEvPct ||
            nriNonEvPct ||
            Math.max(Math.abs(totN.val), Math.abs(evN.val), Math.abs(nonEvN.val)) > 2.05;
          const scale = anyPct ? 100 : 1;
          const totV = totN.val / scale;
          const evV = evN.val / scale;
          const nonEvV = nonEvN.val / scale;
          if (Math.abs(evV) <= 1.02 && Math.abs(nonEvV) <= 1.02 && Math.abs(totV) <= 2.05) {
            const expTot = computeTotalNri(evV, nonEvV);
            const tol = (totN.halfUlp + evN.halfUlp + nonEvN.halfUlp) / scale + 0.015;
            if (Math.abs(totV - expTot) > tol) {
              const key = `pred-nri-sum:${tbl.headerIdx}:${rowLabel}:${evN.raw}:${nonEvN.raw}:${totN.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `epi-pred-${findings.length + 1}`,
                  detector: "epi_prediction_calibration",
                  label: `Total NRI contradicts NRI_events + NRI_nonevents (${rowLabel})`,
                  severity: Math.abs(totV - expTot) >= 0.05 ? "CRITICAL" : "HIGH",
                  excerpt: excerpt.slice(0, 200),
                  reported: `NRI_events = ${evN.raw}, NRI_nonevents = ${nonEvN.raw}, Total NRI = ${totN.raw}`,
                  computed: `NRI_events + NRI_nonevents = ${(expTot * scale).toFixed(anyPct ? 1 : 3)}${anyPct ? "%" : ""}`,
                  explanation: `Pencina's Net Reclassification Improvement satisfies the exact additive identity NRI = NRI_events + NRI_nonevents = ${(expTot * scale).toFixed(anyPct ? 1 : 3)}${anyPct ? "%" : ""}, contradicting printed Total NRI = ${totN.raw}.`,
                  assumption: "Applies to standard additive NRI (not half-weighted 0.5·(NRI_events + NRI_nonevents)).",
                });
              }
            }
          }
        }
      }

      if (idiCol !== -1 && idiCol < row.cells.length) {
        const idiN = parseLeadingNum(row.cells[idiCol] ?? "");
        if (idiN) {
          const isPct = idiN.isPercent || idiPct;
          const v = idiN.val / (isPct ? 100 : 1);
          if (Math.abs(v) > 1.005 && (isPct || Math.abs(v) <= 5)) {
            const key = `pred-idi-bound:${tbl.headerIdx}:${rowLabel}:${idiN.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `epi-pred-${findings.length + 1}`,
                detector: "epi_prediction_calibration",
                label: `Integrated Discrimination Improvement (IDI) outside [-1, 1] (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: excerpt.slice(0, 200),
                reported: `IDI = ${idiN.raw}${isPct ? "%" : ""}`,
                computed: "IDI = (IS_new − IS_old) ∈ [−1, 1] (−100% to +100%)",
                explanation: `Because discrimination slopes lie in [0, 1], IDI = IS_new − IS_old is strictly bounded in [−1, 1]; reported IDI = ${idiN.raw} is impossible.`,
                assumption: "Applies to absolute IDI rather than relative IDI (rIDI).",
              });
            }
          }
        }
      }

      if ((oeCol !== -1 || eoCol !== -1) && obsCol !== -1 && expCol !== -1) {
        const ratioCol = oeCol !== -1 ? oeCol : eoCol;
        const isOE = oeCol !== -1;
        const rN = parseLeadingNum(row.cells[ratioCol] ?? "");
        const oN = parseLeadingNum(row.cells[obsCol] ?? "");
        const eN = parseLeadingNum(row.cells[expCol] ?? "");
        if (rN && oN && eN && oN.val > 0 && eN.val > 0 && rN.val > 0 && !rN.isPercent) {
          const expRatio = isOE ? oN.val / eN.val : eN.val / oN.val;
          const numLo = Math.max(1e-6, (isOE ? oN.val : eN.val) - (isOE ? oN.halfUlp : eN.halfUlp));
          const numHi = (isOE ? oN.val : eN.val) + (isOE ? oN.halfUlp : eN.halfUlp);
          const denLo = Math.max(1e-6, (isOE ? eN.val : oN.val) - (isOE ? eN.halfUlp : oN.halfUlp));
          const denHi = (isOE ? eN.val : oN.val) + (isOE ? eN.halfUlp : oN.halfUlp);
          const rLo = numLo / denHi;
          const rHi = numHi / denLo;
          const tol = rN.halfUlp + Math.max(0.03, 0.04 * expRatio);
          if (rN.val + rN.halfUlp < rLo - tol || rN.val - rN.halfUlp > rHi + tol) {
            const key = `pred-oe:${tbl.headerIdx}:${rowLabel}:${oN.raw}:${eN.raw}:${rN.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `epi-pred-${findings.length + 1}`,
                detector: "epi_prediction_calibration",
                label: `Calibration ${isOE ? "O/E" : "E/O"} ratio contradicts Observed and Expected (${rowLabel})`,
                severity: Math.abs(rN.val - expRatio) / Math.max(expRatio, 0.1) >= 0.15 ? "CRITICAL" : "HIGH",
                excerpt: excerpt.slice(0, 200),
                reported: `Observed = ${oN.raw}, Expected = ${eN.raw}, ${isOE ? "O/E" : "E/O"} = ${rN.raw}`,
                computed: `${isOE ? "O / E" : "E / O"} = ${expRatio.toFixed(3)}`,
                explanation: `Dividing ${isOE ? "Observed" : "Expected"} (${isOE ? oN.raw : eN.raw}) by ${isOE ? "Expected" : "Observed"} (${isOE ? eN.raw : oN.raw}) yields ${expRatio.toFixed(3)}, contradicting printed ${isOE ? "O/E" : "E/O"} = ${rN.raw}.`,
                assumption: "Applies to calibration-in-the-large ratios computed directly from the printed Observed and Expected values.",
              });
            }
          }
        }
      }
    }
  }

  const proseBrierRe =
    /\b(?:integrated\s+)?brier\s+score\s*(?:of|was|=|:)\s*([+-]?\d+(?:\.\d+)?)(?![.\d])/gi;
  for (const m of norm.matchAll(proseBrierRe)) {
    const num = parseNum(m[1] ?? "");
    if (!num) continue;
    const idx = m.index ?? 0;
    const after = norm.slice(idx + m[0].length, Math.min(norm.length, idx + m[0].length + 28));
    if (/^\s*(?:%|percent|[×x]\s*10|e[+-]?\d|[-–—]?\s*(?:to\s*[\d.]+\s*)?[-–—]?fold\b)/i.test(after)) {
      continue;
    }
    const lineStart = norm.lastIndexOf("\n", Math.max(0, idx - 1)) + 1;
    const lineEndIdx = norm.indexOf("\n", idx + m[0].length);
    const lineEnd = lineEndIdx === -1 ? norm.length : lineEndIdx;
    const ctx = norm.slice(Math.max(lineStart, idx - 80), Math.min(lineEnd, idx + m[0].length + 80));
    if (/\b(?:multi[- ]?class|multinomial|scaled|skill|bss|percent|%|change|reduction|decrease|increase|difference|fold)\b/i.test(ctx)) {
      continue;
    }
    if (num.val < -0.005 || (num.val > 1.005 && num.val < 50)) {
      const key = `prose-brier:${num.raw}:${idx >> 6}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `epi-pred-${findings.length + 1}`,
          detector: "epi_prediction_calibration",
          label: "Prose Brier score lies outside [0, 1]",
          severity: "CRITICAL",
          excerpt: snippetAt(norm, idx, m[0].length),
          reported: `Brier score = ${num.raw}`,
          computed: "Binary Brier score ∈ [0, 1]",
          explanation: `Reported Brier score (${num.raw}) lies outside the mathematically valid [0, 1] interval for binary/survival probability predictions.`,
          assumption: "Applies to unscaled binary/survival Brier scores.",
        });
      }
    }
  }

  return findings;
}

export function scanEpiMetaForestClosure(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:meta[- ]?analys|forest\s+plot|weight\s*\(%?\)|subgroup\s+differences|revman|mantel[- ]?haenszel|dersimonian|pooled|random[- ]?effects|fixed[- ]?effect)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  for (const tbl of tables) {
    const tblDesc = `${tbl.context} ${tbl.rawHeaders.join(" ")}`;
    const isMetaTbl = /\b(?:meta[- ]?analys|forest|pooled|random[- ]?effects|fixed[- ]?effect|mantel[- ]?haenszel|inverse\s+variance|heterogeneity|study|studies)\b/i.test(
      tblDesc,
    );

    const weightCol = tbl.headers.findIndex(
      (h) =>
        /^(?:weight|wt\.?)(?:\s*(?:\(%?\)|%))?$/i.test(h) &&
        !/body|birth|kg|lb|gain|loss|bmi|mean|sd|change|molecular|dry|wet/i.test(`${tblDesc} ${h}`),
    );

    if (isMetaTbl && weightCol !== -1) {
      let studyWeights: Array<{ val: number; halfUlp: number; raw: string; label: string }> = [];
      let totalWeightSeen: { val: number; raw: string; line: string } | null = null;
      let hasSubgroups = false;

      const flushWeightBlock = () => {
        if (studyWeights.length >= 3 && totalWeightSeen) {
          const sum = studyWeights.reduce((acc, w) => acc + w.val, 0);
          const halfSum = studyWeights.reduce((acc, w) => acc + w.halfUlp, 0);
          const target = totalWeightSeen.val;
          if (Math.abs(target - 100) <= 0.5) {
            const tol = Math.max(1.5, halfSum + 0.5);
            if (Math.abs(sum - 100) > tol && !hasSubgroups) {
              const key = `meta-wt-sum:${tbl.headerIdx}:${studyWeights.length}:${sum.toFixed(1)}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `epi-meta-${findings.length + 1}`,
                  detector: "epi_meta_forest_closure",
                  label: `Meta-analysis study weights sum to ${sum.toFixed(1)}% instead of 100%`,
                  severity: Math.abs(sum - 100) >= 5 ? "CRITICAL" : "HIGH",
                  excerpt: totalWeightSeen.line.replace(/\s+/g, " ").trim().slice(0, 200),
                  reported: `Total weight = ${totalWeightSeen.raw}% across ${studyWeights.length} studies`,
                  computed: `Σ study weights = ${sum.toFixed(2)}% (gap ${sum - 100 >= 0 ? "+" : ""}${(sum - 100).toFixed(2)} pp)`,
                  explanation: `The ${studyWeights.length} individual study weights in this meta-analysis table sum to ${sum.toFixed(2)}%, contradicting the printed Total weight of ${totalWeightSeen.raw}% beyond rounding tolerance (±${tol.toFixed(2)} pp).`,
                  assumption: "Applies to complete single-model meta-analysis forest tables without omitted studies or multi-subgroup double counting.",
                });
              }
            }
          }
        }
        studyWeights = [];
        totalWeightSeen = null;
        hasSubgroups = false;
      };

      for (const row of tbl.rows) {
        if (row.cells.length <= weightCol) continue;
        const lbl = (row.cells[0] ?? "").trim();
        const wNum = parseLeadingNum(row.cells[weightCol] ?? "");
        if (/^(?:subtotal|subgroup)\b/i.test(lbl)) {
          hasSubgroups = true;
          continue;
        }
        if (/^(?:total|overall|pooled|summary|combined)\b/i.test(lbl)) {
          if (wNum && Math.abs(wNum.val - 100) <= 1.0) {
            totalWeightSeen = { val: wNum.val, raw: wNum.raw, line: row.line };
            flushWeightBlock();
          }
          continue;
        }
        if (!wNum) continue;
        if (wNum.val < -0.01 || wNum.val > 100.5) {
          const key = `meta-wt-bound:${tbl.headerIdx}:${lbl}:${wNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `epi-meta-${findings.length + 1}`,
              detector: "epi_meta_forest_closure",
              label: `Impossible meta-analysis study weight outside [0%, 100%] (${lbl.slice(0, 50)})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 200),
              reported: `Weight = ${wNum.raw}%`,
              computed: "0% ≤ study weight ≤ 100%",
              explanation: `Inverse-variance / Mantel–Haenszel study weights are non-negative proportions bounded in [0%, 100%]; printed weight ${wNum.raw}% is impossible.`,
              assumption: "Applies to percentage study weights in a meta-analysis table.",
            });
          }
          continue;
        }
        studyWeights.push({ val: wNum.val, halfUlp: wNum.halfUlp, raw: wNum.raw, label: lbl });
      }
    }

    if (isMetaTbl) {
      const eventCols: Array<{ evCol: number; totCol: number; label: string }> = [];
      for (let c = 1; c + 1 < tbl.headers.length; c++) {
        const h1 = tbl.headers[c] ?? "";
        const h2 = tbl.headers[c + 1] ?? "";
        if (/\bevents?\b/i.test(h1) && /\btotal\b/i.test(h2) && !/rate|%|ci|ratio/i.test(`${h1} ${h2}`)) {
          eventCols.push({ evCol: c, totCol: c + 1, label: tbl.rawHeaders[c] ?? `Col ${c + 1}` });
        }
      }
      for (const ec of eventCols) {
        let sumEv = 0;
        let sumTot = 0;
        let nStudies = 0;
        let hasSub = false;
        for (const row of tbl.rows) {
          if (row.cells.length <= ec.totCol) continue;
          const lbl = (row.cells[0] ?? "").trim();
          const evN = parseNum(row.cells[ec.evCol] ?? "");
          const totN = parseNum(row.cells[ec.totCol] ?? "");
          if (/^(?:subtotal|subgroup)\b/i.test(lbl)) {
            hasSub = true;
            continue;
          }
          if (/^(?:total|overall|pooled|summary)\b/i.test(lbl)) {
            if (!hasSub && nStudies >= 3 && evN && totN && Number.isInteger(evN.val) && Number.isInteger(totN.val)) {
              if (evN.val !== sumEv || totN.val !== sumTot) {
                const key = `meta-evtot:${tbl.headerIdx}:${ec.evCol}:${sumEv}:${evN.val}:${sumTot}:${totN.val}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `epi-meta-${findings.length + 1}`,
                    detector: "epi_meta_forest_closure",
                    label: `Meta-analysis Total Events/N disagrees with sum of studies (${ec.label})`,
                    severity: "CRITICAL",
                    excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 200),
                    reported: `Total = ${evN.raw} / ${totN.raw}`,
                    computed: `Σ studies = ${sumEv} / ${sumTot} across ${nStudies} studies`,
                    explanation: `Summing the ${nStudies} study rows gives ${sumEv} events out of ${sumTot} total participants, contradicting the printed Total row (${evN.raw} / ${totN.raw}).`,
                    assumption: "Applies to complete single-level RevMan / Mantel–Haenszel binary event tables.",
                  });
                }
              }
            }
            sumEv = 0;
            sumTot = 0;
            nStudies = 0;
            hasSub = false;
            continue;
          }
          if (evN && totN && !evN.isPercent && !totN.isPercent && Number.isInteger(evN.val) && Number.isInteger(totN.val) && totN.val > 0) {
            if (evN.val > totN.val) {
              const key = `meta-ev-gt-n:${tbl.headerIdx}:${lbl}:${evN.val}:${totN.val}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `epi-meta-${findings.length + 1}`,
                  detector: "epi_meta_forest_closure",
                  label: `Meta-analysis study events exceed arm total N (${lbl.slice(0, 50)})`,
                  severity: "CRITICAL",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 200),
                  reported: `Events = ${evN.raw}, Total = ${totN.raw}`,
                  computed: `Events must satisfy 0 ≤ Events ≤ Total (${totN.raw})`,
                  explanation: `In binary-outcome meta-analysis table row "${lbl.slice(0, 50)}", printed events (${evN.raw}) exceed arm sample size (${totN.raw}).`,
                  assumption: "Applies to binary participant event counts (not recurrent episode counts).",
                });
              }
            }
            sumEv += evN.val;
            sumTot += totN.val;
            nStudies++;
          }
        }
      }
    }
  }

  const subgroupRe =
    /(?:test\s+for\s+subgroup\s+differences\s*:|subgroup\s+differences[^.;\n]{0,55}?[(,:])\s*(?:chi\s*[²2]|χ\s*[²2]|q)\s*=\s*(\d+(?:\.\d+)?)\s*[,;]\s*df\s*=\s*(\d+)\s*(?:\(\s*p\s*([=<>≤≥])\s*(0?\.\d+)\s*\)|[,;]\s*p\s*([=<>≤≥])\s*(0?\.\d+))(?:\s*[,;]\s*i\s*[²2]\s*=\s*(\d+(?:\.\d+)?)\s*%)?/gi;
  for (const m of norm.matchAll(subgroupRe)) {
    const qN = parseNum(m[1] ?? "");
    const dfVal = Number(m[2]);
    const op = m[3] ?? m[5] ?? "=";
    const pRaw = m[4] ?? m[6] ?? "";
    const pB = parsePBound(`${op}${pRaw}`);
    const i2N = m[7] ? parseNum(m[7]) : null;
    if (!qN || !Number.isInteger(dfVal) || dfVal < 1 || dfVal > 500 || !pB) continue;

    const pLo = computeChi2UpperTail(qN.val + qN.halfUlp, dfVal);
    const pHi = computeChi2UpperTail(Math.max(0, qN.val - qN.halfUlp), dfVal);
    const pMid = computeChi2UpperTail(qN.val, dfVal);
    const mismatch =
      (pB.kind === "lt" && pLo > Math.max(pB.val * 3, pB.val + 0.08)) ||
      (pB.kind === "gt" && pHi < Math.min(pB.val / 3, pB.val - 0.04)) ||
      (pB.kind === "eq" &&
        (pB.val < pLo - 0.05 || pB.val > pHi + 0.05) &&
        Math.max(pB.val / Math.max(pMid, 1e-6), pMid / Math.max(pB.val, 1e-6)) > 2.5);
    if (mismatch) {
      const key = `meta-sub-qp:${qN.raw}:${dfVal}:${pB.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `epi-meta-${findings.length + 1}`,
          detector: "epi_meta_forest_closure",
          label: `Cochrane subgroup heterogeneity χ²(${dfVal}) contradicts p-value`,
          severity: "CRITICAL",
          excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 200),
          reported: `Chi² = ${qN.raw}, df = ${dfVal}, P ${op} ${pRaw}`,
          computed: `Exact χ²(${dfVal}) upper tail p = ${pMid < 0.0001 ? "<0.0001" : pMid.toFixed(4)}`,
          explanation: `In the Cochrane test for subgroup differences, χ²(${dfVal}) = ${qN.raw} gives exact p = ${pMid < 0.0001 ? "<0.0001" : pMid.toFixed(4)}, contradicting printed P ${op} ${pRaw}.`,
          assumption: "Applies to Cochrane/RevMan chi-square tests for subgroup differences.",
        });
      }
    }

    if (i2N && i2N.val >= 0 && i2N.val <= 100) {
      const expI2 = qN.val > dfVal ? ((qN.val - dfVal) / qN.val) * 100 : 0;
      const i2Lo = qN.val - qN.halfUlp > dfVal ? (((qN.val - qN.halfUlp) - dfVal) / (qN.val - qN.halfUlp)) * 100 : 0;
      const i2Hi = qN.val + qN.halfUlp > dfVal ? (((qN.val + qN.halfUlp) - dfVal) / (qN.val + qN.halfUlp)) * 100 : 0;
      if (i2N.val + i2N.halfUlp < i2Lo - 4.0 || i2N.val - i2N.halfUlp > i2Hi + 4.0) {
        const key = `meta-sub-i2:${qN.raw}:${dfVal}:${i2N.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `epi-meta-${findings.length + 1}`,
            detector: "epi_meta_forest_closure",
            label: `Cochrane subgroup I² contradicts Chi² and df`,
            severity: Math.abs(i2N.val - expI2) >= 15 ? "CRITICAL" : "HIGH",
            excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 200),
            reported: `Chi² = ${qN.raw}, df = ${dfVal}, I² = ${i2N.raw}%`,
            computed: `I² = max(0, (Chi² − df) / Chi²) × 100% = ${expI2.toFixed(1)}%`,
            explanation: `In RevMan's test for subgroup differences, Chi² = ${qN.raw} on df = ${dfVal} yields I² = ${expI2.toFixed(1)}%, contradicting printed I² = ${i2N.raw}%.`,
            assumption: "Applies to Cochrane/RevMan subgroup heterogeneity statistics.",
          });
        }
      }
    }
  }

  return findings;
}

export function scanEpiAgreementCccBa(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  const hasCcc = /\b(?:concordance\s+correlation|lin(?:'s|’s)?\s*ccc|\bccc\b|ρ\s*_?\s*c)\b/i.test(norm);
  const hasCr = /\b(?:repeatability\s+coefficient|coefficient\s+of\s+repeatability|within[- ]?subject\s+(?:standard\s+deviation|sd)|bland[- ]?altman)\b/i.test(
    norm,
  );
  if (!hasCcc && !hasCr) return findings;

  const lines = norm.split(/\r?\n/);
  const tables = extractTabTables(lines);

  const checkCccRow = (
    ccc: NumVal,
    r: NumVal | null,
    cb: NumVal | null,
    ci: CiBounds | null,
    rowLabel: string,
    excerpt: string,
  ) => {
    if (!ccc.isPercent && Math.abs(ccc.val) > 1.005) {
      const key = `ccc-bound:${rowLabel}:${ccc.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `epi-agr-${findings.length + 1}`,
          detector: "epi_agreement_ccc_ba",
          label: `Lin's CCC outside [-1, 1] (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 200),
          reported: `CCC = ${ccc.raw}`,
          computed: "−1 ≤ Lin's CCC ≤ +1 always",
          explanation: `Lin's concordance correlation coefficient ρ_c is strictly bounded in [−1, 1]; reported CCC = ${ccc.raw} is mathematically impossible.`,
          assumption: "Applies to Lin's concordance correlation coefficient (CCC).",
        });
      }
      return;
    }

    if (ci && !ccc.isPercent && Math.abs(ci.lo.val) <= 1.05 && Math.abs(ci.hi.val) <= 1.05) {
      if (ci.lo.val > ci.hi.val + 0.005) {
        const key = `ccc-ci-inv:${rowLabel}:${ccc.raw}:${ci.lo.raw}:${ci.hi.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `epi-agr-${findings.length + 1}`,
            detector: "epi_agreement_ccc_ba",
            label: `Inverted Lin's CCC 95% CI bounds (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: excerpt.slice(0, 200),
            reported: `CCC = ${ccc.raw} (95% CI ${ci.lo.raw} to ${ci.hi.raw})`,
            computed: `Lower bound (${ci.lo.raw}) must be ≤ upper bound (${ci.hi.raw})`,
            explanation: `The printed 95% CI lower bound (${ci.lo.raw}) exceeds the upper bound (${ci.hi.raw}) for Lin's CCC = ${ccc.raw}.`,
            assumption: "Applies to ordered [lower, upper] 95% CIs for Lin's CCC.",
          });
        }
      } else {
        const tol = ccc.halfUlp + Math.max(ci.lo.halfUlp, ci.hi.halfUlp) + 0.01;
        if (ccc.val < ci.lo.val - tol || ccc.val > ci.hi.val + tol) {
          const key = `ccc-ci-out:${rowLabel}:${ccc.raw}:${ci.lo.raw}:${ci.hi.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `epi-agr-${findings.length + 1}`,
              detector: "epi_agreement_ccc_ba",
              label: `Lin's CCC lies outside its own 95% CI (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: excerpt.slice(0, 200),
              reported: `CCC = ${ccc.raw} (95% CI ${ci.lo.raw} to ${ci.hi.raw})`,
              computed: `CCC must lie within [${ci.lo.raw}, ${ci.hi.raw}]`,
              explanation: `Reported Lin's CCC (${ccc.raw}) lies strictly outside its own 95% confidence interval [${ci.lo.raw}, ${ci.hi.raw}].`,
              assumption: "Applies to Lin's CCC and its paired 95% confidence interval.",
            });
          }
        }
      }
    }

    if (cb && !cb.isPercent && (cb.val <= 0 || cb.val > 1.005)) {
      const key = `ccc-cb-bound:${rowLabel}:${cb.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `epi-agr-${findings.length + 1}`,
          detector: "epi_agreement_ccc_ba",
          label: `Lin's bias correction factor Cb outside (0, 1] (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 200),
          reported: `Cb = ${cb.raw}`,
          computed: "0 < Cb = 2 / (v + 1/v + u²) ≤ 1 always",
          explanation: `Lin's accuracy/bias-correction factor Cb is strictly bounded in (0, 1]; reported Cb = ${cb.raw} is impossible.`,
          assumption: "Applies to Lin's (1989) bias correction factor Cb.",
        });
      }
    }

    if (r && !ccc.isPercent && !r.isPercent && Math.abs(r.val) <= 1.005 && Math.abs(ccc.val) <= 1.005) {
      const tol = ccc.halfUlp + r.halfUlp + 0.015;
      if (Math.abs(ccc.val) > Math.abs(r.val) + tol) {
        const key = `ccc-gt-r:${rowLabel}:${ccc.raw}:${r.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `epi-agr-${findings.length + 1}`,
            detector: "epi_agreement_ccc_ba",
            label: `Lin's |CCC| exceeds Pearson |r| (${rowLabel})`,
            severity: Math.abs(ccc.val) - Math.abs(r.val) >= 0.05 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 200),
            reported: `CCC = ${ccc.raw}, Pearson r = ${r.raw}`,
            computed: `|CCC| = |r|·Cb ≤ |r| = ${Math.abs(r.val).toFixed(3)} (since Cb ∈ (0, 1])`,
            explanation: `By Lin's (1989) identity ρ_c = r · C_b with 0 < C_b ≤ 1, |CCC| (${Math.abs(ccc.val).toFixed(3)}) can never exceed Pearson |r| (${Math.abs(r.val).toFixed(3)}).`,
            assumption: "Applies when Lin's CCC and Pearson r evaluate the same pair of continuous measurements (not R² printed as r).",
          });
        }
      } else if (Math.abs(ccc.val) > 0.03 && Math.abs(r.val) > 0.03 && ccc.val * r.val < 0) {
        const key = `ccc-sign-r:${rowLabel}:${ccc.raw}:${r.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `epi-agr-${findings.length + 1}`,
            detector: "epi_agreement_ccc_ba",
            label: `Lin's CCC and Pearson r have opposite signs (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: excerpt.slice(0, 200),
            reported: `CCC = ${ccc.raw}, Pearson r = ${r.raw}`,
            computed: "CCC = r·Cb must share the sign of r (Cb > 0)",
            explanation: `Because Lin's bias-correction factor C_b is strictly positive, CCC (${ccc.raw}) and Pearson r (${r.raw}) cannot have opposite signs.`,
            assumption: "Applies when Lin's CCC and Pearson r evaluate the same measurement pair.",
          });
        }
      }

      if (cb && !cb.isPercent && cb.val > 0 && cb.val <= 1.005) {
        const expCcc = computeLinsCcc(r.val, cb.val);
        const rLo = r.val - r.halfUlp;
        const rHi = r.val + r.halfUlp;
        const cLo = Math.max(0, cb.val - cb.halfUlp);
        const cHi = Math.min(1, cb.val + cb.halfUlp);
        const prods = [rLo * cLo, rLo * cHi, rHi * cLo, rHi * cHi];
        const pLo = Math.min(...prods);
        const pHi = Math.max(...prods);
        const prodTol = ccc.halfUlp + 0.015;
        if (ccc.val + ccc.halfUlp < pLo - prodTol || ccc.val - ccc.halfUlp > pHi + prodTol) {
          const key = `ccc-prod:${rowLabel}:${ccc.raw}:${r.raw}:${cb.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `epi-agr-${findings.length + 1}`,
              detector: "epi_agreement_ccc_ba",
              label: `Lin's CCC contradicts Pearson r × Cb (${rowLabel})`,
              severity: Math.abs(ccc.val - expCcc) >= 0.05 ? "CRITICAL" : "HIGH",
              excerpt: excerpt.slice(0, 200),
              reported: `CCC = ${ccc.raw}, r = ${r.raw}, Cb = ${cb.raw}`,
              computed: `r × Cb = ${expCcc.toFixed(3)}`,
              explanation: `Lin's concordance correlation equals Pearson r (${r.raw}) × Cb (${cb.raw}) = ${expCcc.toFixed(3)}, contradicting printed CCC = ${ccc.raw}.`,
              assumption: "Applies to Lin's (1989) exact factorization ρ_c = r · C_b.",
            });
          }
        }
      }
    }
  };

  for (const tbl of tables) {
    const tblCtx = `${tbl.context} ${tbl.rawHeaders.join(" ")}`;
    const hasLinearCorrCtx = /\b(?:concordance\s+correlation|lin(?:'s|’s)?|agreement|repeatability|bland[- ]?altman|method\s+comparison)\b/i.test(
      tblCtx,
    );

    const cccCol = tbl.headers.findIndex(
      (h) =>
        /^(?:lin(?:'s|’s)?\s*)?(?:ccc|ρ\s*_?\s*c|concordance\s+correlation(?:\s+coeff\w*)?)(?:\s*\([^)]*\))?$/i.test(
          h,
        ) && !/p[- ]?val|se\b|bias/i.test(h),
    );
    const pearsonCol = tbl.headers.findIndex(
      (h) =>
        /^(?:pearson(?:'s|’s)?\s*r|r\s*\(pearson\)|precision\s*\(?r\)?|\br\b)(?:\s*\([^)]*\))?$/i.test(h) &&
        !/r\s*[2²]|spearman|kendall|icc|p[- ]?val/i.test(h),
    );
    const cbCol = tbl.headers.findIndex((h) =>
      /^(?:c\s*_?\s*b|bias\s+correction(?:\s+factor)?|accuracy\s*\(\s*c\s*_?\s*b\s*\))$/i.test(h),
    );

    if (cccCol !== -1 && hasLinearCorrCtx) {
      const cccHdr = tbl.rawHeaders[cccCol] ?? "";
      const nextH = tbl.headers[cccCol + 1] ?? "";
      const hasPureAdjCi =
        !/\b95\s*%\s*ci\b/i.test(cccHdr) &&
        /^(?:95\s*%\s*ci|ci\s*\(?\s*95\s*%\s*\)?|95\s*%\s*confidence\s+interval)$/i.test(nextH);
      for (const row of tbl.rows) {
        if (row.cells.length <= cccCol) continue;
        const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 60);
        const cccCell = row.cells[cccCol] ?? "";
        const cccNum = parseLeadingNum(cccCell);
        if (!cccNum) continue;
        const rNum = pearsonCol !== -1 && pearsonCol < row.cells.length ? parseLeadingNum(row.cells[pearsonCol] ?? "") : null;
        const cbNum = cbCol !== -1 && cbCol < row.cells.length ? parseLeadingNum(row.cells[cbCol] ?? "") : null;
        let ci: CiBounds | null = null;
        if (cellHasLeadingEstimateBeforeBracket(cccCell)) {
          ci = parseCiBounds(cccCell);
        } else if (hasPureAdjCi && row.cells[cccCol + 1]) {
          const adjCell = row.cells[cccCol + 1] ?? "";
          if (!cellHasLeadingEstimateBeforeBracket(adjCell)) {
            ci = parseCiBounds(adjCell);
          }
        }
        checkCccRow(cccNum, rNum, cbNum, ci, rowLabel, row.line.replace(/\s+/g, " ").trim());
      }
    }

    const swCol = tbl.headers.findIndex((h) =>
      /^(?:s\s*_?\s*w|within[- ]?subject\s+sd|within[- ]?subject\s+standard\s+deviation)(?:\s*\([^)]*\))?$/i.test(h),
    );
    const crCol = tbl.headers.findIndex(
      (h) =>
        /^(?:cr|rc|repeatability\s+coefficient|coefficient\s+of\s+repeatability)(?:\s*\([^)]*\))?$/i.test(h) &&
        !/%|cv|percent|relative/i.test(h),
    );
    if (swCol !== -1 && crCol !== -1 && hasCr) {
      for (const row of tbl.rows) {
        if (row.cells.length <= Math.max(swCol, crCol)) continue;
        const swN = parseLeadingNum(row.cells[swCol] ?? "");
        const crN = parseLeadingNum(row.cells[crCol] ?? "");
        if (!swN || !crN || swN.isPercent || crN.isPercent || swN.val <= 0 || crN.val <= 0) continue;
        const multLo = Math.max(0, crN.val - crN.halfUlp) / (swN.val + swN.halfUlp);
        const multHi = (crN.val + crN.halfUlp) / Math.max(1e-6, swN.val - swN.halfUlp);
        if (multHi < 2.55 || multLo > 3.65) {
          const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 60);
          const expCr = computeRepeatabilityCoeff(swN.val);
          const key = `ba-cr-sw:${tbl.headerIdx}:${rowLabel}:${swN.raw}:${crN.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `epi-agr-${findings.length + 1}`,
              detector: "epi_agreement_ccc_ba",
              label: `Bland–Altman Repeatability Coefficient contradicts 2.77 × s_w (${rowLabel})`,
              severity: multHi < 1.8 || multLo > 4.5 ? "CRITICAL" : "HIGH",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 200),
              reported: `s_w = ${swN.raw}, CR = ${crN.raw} (ratio ${(crN.val / swN.val).toFixed(2)}×)`,
              computed: `CR = 1.96·√2·s_w = 2.77·s_w = ${expCr.toFixed(3)}`,
              explanation: `Bland & Altman's 95% repeatability coefficient equals 1.96 × √2 × s_w ≈ 2.77 × ${swN.raw} = ${expCr.toFixed(3)}; printed CR = ${crN.raw} implies a multiplier of ${(crN.val / swN.val).toFixed(2)}×.`,
              assumption: "Applies to Bland–Altman absolute repeatability coefficient CR = 1.96·√2·s_w on the same measurement scale.",
            });
          }
        }
      }
    }
  }

  if (hasCr) {
    const baSdProseRe =
      /(?:mean\s*(?:bias|difference)|bias)\s*(?:was|of|=|:)\s*([−–—-]?\s*\d+(?:\.\d+)?)\s*(?:±|\+\/-)\s*(\d+(?:\.\d+)?)\b[^.;\n]{0,70}?(?:95%\s*)?(?:limits?\s*of\s*agreement|\bloa\b)\s*(?:of|was|were|=|:|\()?\s*([−–—-]?\s*\d+(?:\.\d+)?)\s*(?:to|,|;|–|—)\s*([−–—-]?\s*\d+(?:\.\d+)?)/gi;
    for (const m of norm.matchAll(baSdProseRe)) {
      const idx = m.index ?? 0;
      const wider = norm.slice(Math.max(0, idx - 90), Math.min(norm.length, idx + m[0].length + 90));
      if (
        /\b(?:non[- ]?parametric|percentile|quantile|ratio|log[- ]?transform|geometric|proportional|se\b|sem\b|standard\s+error|95%\s*ci\s*of\s*bias)\b/i.test(
          wider,
        )
      ) {
        continue;
      }
      const bN = parseNum(m[1] ?? "");
      const sdN = parseNum(m[2] ?? "");
      const loN = parseNum(m[3] ?? "");
      const hiN = parseNum(m[4] ?? "");
      if (!bN || !sdN || !loN || !hiN || sdN.val <= 0 || hiN.val <= loN.val) continue;
      const mid = (loN.val + hiN.val) / 2;
      const halfW = (hiN.val - loN.val) / 2;
      const midTol = bN.halfUlp + 0.5 * (loN.halfUlp + hiN.halfUlp) + Math.max(0.05, 0.06 * halfW);
      if (Math.abs(mid - bN.val) > midTol) continue;
      const multLo = Math.max(0, halfW - 0.5 * (loN.halfUlp + hiN.halfUlp)) / (sdN.val + sdN.halfUlp);
      const multHi = (halfW + 0.5 * (loN.halfUlp + hiN.halfUlp)) / Math.max(1e-6, sdN.val - sdN.halfUlp);
      if (multHi < 1.65 || multLo > 3.35) {
        const key = `ba-prose-sd:${bN.raw}:${sdN.raw}:${loN.raw}:${hiN.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          const expLo = bN.val - 1.96 * sdN.val;
          const expHi = bN.val + 1.96 * sdN.val;
          findings.push({
            id: `epi-agr-${findings.length + 1}`,
            detector: "epi_agreement_ccc_ba",
            label: "Prose Bland–Altman LoA half-width contradicts 1.96 × SD_diff",
            severity: multHi < 1.25 || multLo > 4.2 ? "CRITICAL" : "HIGH",
            excerpt: m[0].replace(/\s+/g, " ").trim().slice(0, 200),
            reported: `Bias = ${bN.raw} ± ${sdN.raw}, 95% LoA = [${loN.raw}, ${hiN.raw}]`,
            computed: `Bias ± 1.96·SD_diff = [${expLo.toFixed(2)}, ${expHi.toFixed(2)}] (implied multiplier = ${(halfW / sdN.val).toFixed(2)}×)`,
            explanation: `The printed 95% LoA half-width (${halfW.toFixed(3)}) equals ${(halfW / sdN.val).toFixed(2)}× the printed SD_diff (${sdN.raw}), outside parametric 95% Bland–Altman multipliers (1.96 to small-sample t).`,
            assumption: "Applies when ± denotes SD of paired differences (not SE or CI half-width) and LoA are parametric 95% limits.",
          });
        }
      }
    }
  }

  return findings;
}

export function scanFieldClinicalEpi(text: string): AdvancedFinding[] {
  return [
    ...scanEpiNntRiskClosure(text),
    ...scanEpiDiagnosticLrDor(text),
    ...scanEpiSurvivalKmClosure(text),
    ...scanEpiPredictionCalibration(text),
    ...scanEpiMetaForestClosure(text),
    ...scanEpiAgreementCccBa(text),
  ];
}
