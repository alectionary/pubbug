import type { AdvancedFinding } from "./advanced";
import { pFromF } from "./statcheck";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

interface ParsedPVal {
  op: "=" | "<" | "<=" | ">" | ">=";
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
}

interface ParsedTable {
  headerIdx: number;
  dataStartIdx: number;
  headers: string[];
  rawHeaders: string[][];
  context: string;
  rows: Array<{ lineIdx: number; line: string; cells: string[] }>;
}

const NORM_CHAR_RE = /[\u00a0\u2009\u202f\u2010-\u2014]/;

function normalizeText(text: string): string {
  if (!NORM_CHAR_RE.test(text)) return text;
  return text
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-");
}

interface SharedIccContext {
  norm: string;
  tables?: ParsedTable[];
}

function getSharedTables(ctx: SharedIccContext): ParsedTable[] {
  if (!ctx.tables) ctx.tables = extractTabTables(ctx.norm.split(/\r?\n/));
  return ctx.tables;
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function parseNum(raw: string): NumVal | null {
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥]/.test(trimmed)) return null;
  const m = trimmed.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡§a-d]+)?$/i);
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
  const m = trimmed.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡§a-d]+)?\s*[[(]/i);
  if (!m?.[1]) return null;
  return parseNum(`${m[1]}${m[2] ?? ""}`);
}

function parseCiPair(raw: string): { lo: NumVal; hi: NumVal } | null {
  const cleaned = raw.trim().replace(/[−–—]/g, "-");
  const m = cleaned.match(
    /(?:[[(]\s*|^)([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?\s*(?:to|,|;|\s-\s|-)\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[\])]|$)/i,
  );
  if (!m?.[1] || !m[3]) return null;
  const lo = parseNum(`${m[1]}${m[2] ?? ""}`);
  const hi = parseNum(`${m[3]}${m[4] ?? ""}`);
  if (!lo || !hi) return null;
  return { lo, hi };
}

function parsePValCell(raw: string): ParsedPVal | null {
  const s = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/[*†‡§a-d]+$/i, "")
    .trim();
  if (!s || /^[.-]+$/.test(s)) return null;
  if (/^ns$/i.test(s)) {
    return { op: ">", val: 0.05, raw: "ns", decimals: 2, halfUlp: 0.005 };
  }
  const m = s.match(/^(<=|>=|≤|≥|<|>|=)?\s*(\d*(?:\.\d+)?(?:e[+-]?\d+)?)$/i);
  if (!m?.[2] || m[2] === ".") return null;
  const val = Number(m[2]);
  if (!Number.isFinite(val) || val < 0 || val > 1) return null;
  const opRaw = m[1] ?? "=";
  const op: ParsedPVal["op"] =
    opRaw === "≤"
      ? "<="
      : opRaw === "≥"
        ? ">="
        : opRaw === "<" || opRaw === ">" || opRaw === "<=" || opRaw === ">="
          ? opRaw
          : "=";
  const dot = m[2].indexOf(".");
  const hasExp = /e/i.test(m[2]);
  const decimals = hasExp ? 6 : dot === -1 ? 0 : m[2].length - dot - 1;
  return {
    op,
    val,
    raw: s,
    decimals,
    halfUlp: hasExp ? val * 0.05 : 0.5 * Math.pow(10, -decimals),
  };
}

function parseUnitProb(
  n: NumVal,
  isPctCol: boolean,
): { val: number; halfUlp: number; raw: string; isPct: boolean } | null {
  const asPct = n.isPercent || isPctCol || (n.val > 1.005 && n.val <= 100.5);
  if (asPct) {
    if (n.val < -0.5 || n.val > 100.5) return null;
    return {
      val: n.val / 100,
      halfUlp: n.halfUlp / 100,
      raw: n.isPercent ? `${n.raw}%` : `${n.raw}%`,
      isPct: true,
    };
  }
  if (n.val < -0.005 || n.val > 1.005) return null;
  return { val: n.val, halfUlp: n.halfUlp, raw: n.raw, isPct: false };
}

export function computeIccAverageFromSingle(iccSingle: number, k: number): number {
  if (!Number.isFinite(iccSingle) || !Number.isFinite(k) || k < 2) return Number.NaN;
  const denom = 1 + (k - 1) * iccSingle;
  if (denom <= 1e-12) return Number.NaN;
  return (k * iccSingle) / denom;
}

export function computeIccSingleFromAverage(iccAvg: number, k: number): number {
  if (!Number.isFinite(iccAvg) || !Number.isFinite(k) || k < 2) return Number.NaN;
  const denom = k - (k - 1) * iccAvg;
  if (denom <= 1e-12) return Number.NaN;
  return iccAvg / denom;
}

export function computeIccF(icc: number, k: number, isAverage: boolean): number {
  if (!Number.isFinite(icc) || icc >= 1) return Number.NaN;
  if (isAverage) {
    return 1 / (1 - icc);
  }
  if (!Number.isFinite(k) || k < 2) return Number.NaN;
  const numer = 1 + (k - 1) * icc;
  if (numer < 0) return Number.NaN;
  return numer / (1 - icc);
}

export function computeIccPFromF(f: number, df1: number, df2: number): number {
  if (!Number.isFinite(f) || !Number.isFinite(df1) || !Number.isFinite(df2)) {
    return Number.NaN;
  }
  if (f < 0 || df1 <= 0 || df2 <= 0) return Number.NaN;
  return pFromF(f, df1, df2);
}

export function computeKappaFromPoPe(po: number, pe: number): number {
  if (!Number.isFinite(po) || !Number.isFinite(pe)) return Number.NaN;
  if (po < 0 || po > 1 || pe < 0 || pe >= 1) return Number.NaN;
  return (po - pe) / (1 - pe);
}

function mergeHeaderRows(rows: string[][]): string[] {
  const maxLen = Math.max(...rows.map((r) => r.length));
  const merged: string[] = Array.from({ length: maxLen }, () => "");
  for (const row of rows) {
    let lastCarry = "";
    for (let c = 0; c < maxLen; c++) {
      const cell = (row[c] ?? "").trim();
      if (cell) lastCarry = cell;
      const piece =
        cell ||
        (rows.length >= 2 &&
        row !== rows[rows.length - 1] &&
        c > 0 &&
        /confidence|ci|f[- ]?test|icc|intraclass|agreement/i.test(lastCarry)
          ? lastCarry
          : "");
      if (piece) {
        merged[c] = merged[c] ? `${merged[c]} ${piece}` : piece;
      }
    }
  }
  return merged;
}

const SUBHDR_CUE_RE =
  /\b(?:lower|upper|bound|boundary|df\s*1|df\s*2|value|sig\.?|p[- ]?val|icc|intraclass|single|average|consistency|absolute|agreement|kappa|observed|expected|po|pe|ci)\b/i;

function extractTabTables(lines: string[]): ParsedTable[] {
  const tables: ParsedTable[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) {
      i++;
      continue;
    }
    const hdrRows: string[][] = [];
    let cur = i;
    while (cur < Math.min(lines.length, i + 3)) {
      const cl = lines[cur] ?? "";
      if (!cl.includes("\t")) break;
      const cells = cl.split("\t").map((c) => c.trim());
      const nonEmpty = cells.filter(Boolean);
      const numCount = nonEmpty.filter((c) => parseLeadingNum(c) !== null).length;
      if (cur === i) {
        hdrRows.push(cells);
        cur++;
        continue;
      }
      if (numCount === 0 && nonEmpty.length >= 2 && SUBHDR_CUE_RE.test(nonEmpty.join(" "))) {
        hdrRows.push(cells);
        cur++;
        continue;
      }
      break;
    }
    const mergedHeaders =
      hdrRows.length === 1 ? (hdrRows[0] ?? []) : mergeHeaderRows(hdrRows);
    const dataStart = cur;
    const rows: Array<{ lineIdx: number; line: string; cells: string[] }> = [];
    let r = dataStart;
    while (r < Math.min(lines.length, dataStart + 180)) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      rows.push({
        lineIdx: r,
        line: rl,
        cells: rl.split("\t").map((c) => c.trim()),
      });
      r++;
    }
    if (rows.length > 0 && stripTrailingEmpty(mergedHeaders).length >= 2) {
      const ctxLines: string[] = [];
      for (let k = i; k >= Math.max(0, i - 5); k--) {
        const cl = (lines[k] ?? "").trim();
        if (k < i && (!cl || (k < i - 1 && (lines[k] ?? "").includes("\t")))) break;
        ctxLines.unshift(cl);
      }
      tables.push({
        headerIdx: i,
        dataStartIdx: dataStart,
        headers: mergedHeaders,
        rawHeaders: hdrRows,
        context: ctxLines.join(" "),
        rows,
      });
    }
    i = Math.max(i + 1, r);
  }
  return tables;
}

const ICC_DOC_RE = /\b(?:intraclass\s+correlation|icc)\b/i;
const KAPPA_DOC_RE = /\b(?:kappa|cohen['’]?s?\s*κ|fleiss['’]?s?\s*κ|weighted\s*κ|κ\s*=)\b|(?:\bpo\b.*\bpe\b)/i;
const MULTILEVEL_ONLY_RE = /\b(?:bliese|icc\s*\(\s*1\s*\)\s*and\s*icc\s*\(\s*2\s*\)|design\s+effect|\bdeff\b|multilevel\s+aggregation)\b/i;

function inferKFromDf(df1: number, df2: number): { kTwo: number | null; kOne: number | null } {
  let kTwo: number | null = null;
  let kOne: number | null = null;
  if (df1 >= 1 && df2 >= 1) {
    const rawTwo = df2 / df1 + 1;
    const rndTwo = Math.round(rawTwo);
    if (rndTwo >= 2 && rndTwo <= 200 && Math.abs(rawTwo - rndTwo) <= 0.03) {
      kTwo = rndTwo;
    }
    const rawOne = df2 / (df1 + 1) + 1;
    const rndOne = Math.round(rawOne);
    if (rndOne >= 2 && rndOne <= 200 && Math.abs(rawOne - rndOne) <= 0.03) {
      kOne = rndOne;
    }
  }
  return { kTwo, kOne };
}

function extractExplicitKFromLabel(label: string): number | null {
  const m = label.match(/\bicc\s*\(\s*[123ac]\s*,\s*(\d{1,3})\s*\)/i);
  if (m?.[1]) {
    const k = Number(m[1]);
    if (Number.isInteger(k) && k >= 2 && k <= 200) return k;
  }
  return null;
}

function isSingleMeasureLabel(s: string): boolean {
  return (
    /\bsingle\s+measures?\b/i.test(s) ||
    /\bicc\s*\(\s*[123ac]\s*,\s*1\s*\)/i.test(s) ||
    /\bicc\s*[123ac]\s*,\s*1\b/i.test(s)
  );
}

function isAverageMeasureLabel(s: string): boolean {
  return (
    /\baverage\s+measures?\b/i.test(s) ||
    /\bicc\s*\(\s*[123ac]\s*,\s*(?:k|[2-9]|[1-9]\d)\s*\)/i.test(s) ||
    /\bicc\s*[123ac]\s*,\s*(?:k|[2-9])\b/i.test(s)
  );
}

function iccFamilyOf(s: string): "1" | "2" | "3" | null {
  if (/\bicc\s*\(?\s*1\s*,|\bone[- ]?way\b/i.test(s)) return "1";
  if (/\bicc\s*\(?\s*(?:2|a)\s*,|\babsolute\s+agreement\b/i.test(s)) return "2";
  if (/\bicc\s*\(?\s*(?:3|c)\s*,|\bconsistency\b/i.test(s)) return "3";
  return null;
}

function isIccValueHeader(h: string): boolean {
  if (/\b(?:lower|upper|bound|boundary|ci|confidence|df|sig|p[- ]?val|f[- ]?test|f[- ]?val|se|sem|mdc|sd|mean|bias|loa|cronbach|alpha)\b/i.test(h)) {
    return false;
  }
  return /\b(?:icc|intraclass\s+correlation(?:\s+coefficient)?)\b/i.test(h);
}

function findSpssIccColumns(headers: string[], rawHeaders: string[][] = []): {
  iccCol: number;
  loCol: number;
  hiCol: number;
  ciCol: number;
  fCol: number;
  df1Col: number;
  df2Col: number;
  pCol: number;
} {
  let iccCol = -1;
  let loCol = -1;
  let hiCol = -1;
  let ciCol = -1;
  let fCol = -1;
  let df1Col = -1;
  let df2Col = -1;
  let pCol = -1;
  const leafRow = rawHeaders.length > 0 ? (rawHeaders[rawHeaders.length - 1] ?? []) : [];

  for (let c = 0; c < headers.length; c++) {
    const h = headers[c] ?? "";
    const leaf = (leafRow[c] ?? "").trim();
    const isLeafP = /^(?:p|p[- ]?val(?:ue)?|sig\.?)$/i.test(leaf);
    const isLeafFVal = /^(?:f|value|f[- ]?val(?:ue)?)$/i.test(leaf);
    const isLeafDf1 = /^df\s*1$/i.test(leaf);
    const isLeafDf2 = /^df\s*2$/i.test(leaf);

    if (isLeafP && pCol === -1) {
      pCol = c;
    } else if (isLeafDf1 && df1Col === -1) {
      df1Col = c;
    } else if (isLeafDf2 && df2Col === -1) {
      df2Col = c;
    } else if (isLeafFVal && fCol === -1) {
      fCol = c;
    } else if (iccCol === -1 && isIccValueHeader(h)) {
      iccCol = c;
    } else if (
      loCol === -1 &&
      /\b(?:lower(?:\s+bound(?:ary)?|\s+limit|\s+ci)?|llci|lcl)\b/i.test(h) &&
      !/\b(?:loa|limits?\s+of\s+agreement|bland)\b/i.test(h)
    ) {
      loCol = c;
    } else if (
      hiCol === -1 &&
      /\b(?:upper(?:\s+bound(?:ary)?|\s+limit|\s+ci)?|ulci|ucl)\b/i.test(h) &&
      !/\b(?:loa|limits?\s+of\s+agreement|bland)\b/i.test(h)
    ) {
      hiCol = c;
    } else if (
      ciCol === -1 &&
      /\b(?:95\s*%\s*ci|ci\s*95\s*%|95\s*%\s*confidence|confidence\s+interval)\b/i.test(h) &&
      !/lower|upper/i.test(h)
    ) {
      ciCol = c;
    } else if (df1Col === -1 && /\bdf\s*1\b/i.test(h) && !/\bf\s*\(\s*df\s*1/i.test(h)) {
      df1Col = c;
    } else if (df2Col === -1 && /\bdf\s*2\b/i.test(h) && !/\bf\s*\(\s*df\s*1/i.test(h)) {
      df2Col = c;
    } else if (
      fCol === -1 &&
      (/\bf[- ]?(?:test|val(?:ue)?|stat(?:istic)?|ratio)\b/i.test(h) ||
        /\bf\s*\(\s*df\s*1/i.test(h) ||
        /^(?:f|value)$/i.test(h.trim()) ||
        (/\bvalue\b/i.test(h) && /\bf[- ]?test\b/i.test(h))) &&
      !/\bdf\s*[12]\b/i.test(h.replace(/\bf\s*\(\s*df\s*1\s*,\s*df\s*2\s*\)/i, "")) &&
      !/\b(?:sig\.?|p[- ]?val)\b/i.test(h)
    ) {
      fCol = c;
    } else if (
      pCol === -1 &&
      (/\b(?:sig\.?|p[- ]?val(?:ue)?)\b/i.test(h) || /^p$/i.test(h.trim())) &&
      !/\b(?:ci|confidence|icc)\b/i.test(h)
    ) {
      pCol = c;
    }
  }

  return { iccCol, loCol, hiCol, ciCol, fCol, df1Col, df2Col, pCol };
}

function getEffectiveRowCell(
  rowCells: string[],
  headerLen: number,
  colIdx: number,
): string {
  if (colIdx < 0) return "";
  if (colIdx < rowCells.length && rowCells.length === headerLen) {
    return rowCells[colIdx] ?? "";
  }
  const shift = rowCells.length - headerLen;
  if (Math.abs(shift) === 1 && colIdx + shift >= 0 && colIdx + shift < rowCells.length) {
    return rowCells[colIdx + shift] ?? "";
  }
  return rowCells[colIdx] ?? "";
}

function scanIccSingleAverageImpl(shared: SharedIccContext): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = shared.norm;
  if (!ICC_DOC_RE.test(norm)) return findings;

  const tables = getSharedTables(shared);

  for (const tbl of tables) {
    const hdrBlob = tbl.headers.join(" ");
    const fullCtx = `${tbl.context} ${hdrBlob}`;
    if (!ICC_DOC_RE.test(fullCtx) && !tbl.rows.some((r) => isSingleMeasureLabel(r.line))) {
      continue;
    }
    if (MULTILEVEL_ONLY_RE.test(fullCtx) && !/single\s+measure|average\s+measure|icc\s*\(\s*[123ac]\s*,/i.test(fullCtx)) {
      continue;
    }

    const cols = findSpssIccColumns(tbl.headers, tbl.rawHeaders);
    const hdrLen = tbl.headers.length;

    const checkPair = (
      rowLabel: string,
      sVal: NumVal,
      aVal: NumVal,
      kCandidates: number[],
      excerpt: string,
      isOneWay: boolean,
    ): void => {
      if (sVal.isPercent || aVal.isPercent) return;
      if (Math.abs(sVal.val) > 1.5 || Math.abs(aVal.val) > 5) return;

      if (sVal.val > 1.005 || aVal.val > 1.005) {
        const badVal = sVal.val > 1.005 ? sVal : aVal;
        const kind = sVal.val > 1.005 ? "Single-measure ICC" : "Average-measure ICC";
        const key = `icc-gt1:${rowLabel}:${badVal.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-icc-sa-${findings.length + 1}`,
            detector: "psych_icc_single_avg",
            label: `${kind} exceeds theoretical maximum 1.0 (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: excerpt.slice(0, 190),
            reported: `${kind} = ${badVal.raw}`,
            computed: "ICC ≤ 1.000 always",
            explanation: `Intraclass correlation coefficients are bounded above by 1.000; printed ${kind} = ${badVal.raw} is mathematically impossible.`,
            assumption: "Applies to Shrout–Fleiss / McGraw–Wong ICCs reported on the standard correlation scale (not percentages).",
          });
        }
        return;
      }

      if (isOneWay && kCandidates.length === 1 && kCandidates[0] && kCandidates[0] >= 2) {
        const k = kCandidates[0];
        const minOneWay = -1 / (k - 1);
        if (sVal.val + sVal.halfUlp < minOneWay - 0.015) {
          const key = `icc-oneway-lo:${rowLabel}:${sVal.raw}:${k}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-icc-sa-${findings.length + 1}`,
              detector: "psych_icc_single_avg",
              label: `One-way ICC(1,1) below theoretical lower bound −1/(k−1) (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: excerpt.slice(0, 190),
              reported: `ICC(1,1) = ${sVal.raw} (k = ${k})`,
              computed: `ICC(1,1) ≥ −1/(${k}−1) = ${minOneWay.toFixed(4)}`,
              explanation: `For one-way random effects with k = ${k} ratings per target, ICC(1,1) = (MS_R − MS_W)/(MS_R + (k−1)MS_W) cannot fall below −1/(k−1) = ${minOneWay.toFixed(4)}, contradicting printed ${sVal.raw}.`,
              assumption: "Applies to Shrout–Fleiss one-way random-effects ICC(1,1) with k measurements per target.",
            });
          }
          return;
        }
      }

      if (sVal.val > 0.02 && aVal.val + aVal.halfUlp < sVal.val - sVal.halfUlp - 0.01) {
        const key = `icc-ord:${rowLabel}:${sVal.raw}:${aVal.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `psych-icc-sa-${findings.length + 1}`,
            detector: "psych_icc_single_avg",
            label: `Impossible ICC ordering: Average-measure ICC < Single-measure ICC (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: excerpt.slice(0, 190),
            reported: `Single = ${sVal.raw}, Average = ${aVal.raw}`,
            computed: `ICC(·, k) = k·ICC(·,1)/[1 + (k−1)·ICC(·,1)] ≥ ${sVal.raw} for all k ≥ 2`,
            explanation: `For any positive single-measure ICC (${sVal.raw}) and k ≥ 2 raters/measurements, average-measure reliability ICC(·, k) strictly exceeds single-measure reliability ICC(·, 1); printed Average = ${aVal.raw} < Single = ${sVal.raw}.`,
            assumption: "Applies when Single Measures and Average Measures evaluate the same model family and ratings.",
          });
        }
        return;
      }

      if (kCandidates.length === 0 && sVal.val > 0.05 && sVal.val < 0.99) {
        const minK2 = computeIccAverageFromSingle(Math.max(0, sVal.val - sVal.halfUlp), 2);
        const tol = Math.max(0.015, aVal.halfUlp + 0.005);
        if (Number.isFinite(minK2) && aVal.val + aVal.halfUlp < minK2 - tol) {
          const key = `icc-sb-mink2:${rowLabel}:${sVal.raw}:${aVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-icc-sa-${findings.length + 1}`,
              detector: "psych_icc_single_avg",
              label: `Average-measure ICC below minimum k = 2 Spearman–Brown bound (${rowLabel})`,
              severity: minK2 - aVal.val >= 0.05 ? "CRITICAL" : "HIGH",
              excerpt: excerpt.slice(0, 190),
              reported: `Single = ${sVal.raw}, Average = ${aVal.raw}`,
              computed: `For any k ≥ 2, ICC(·, k) ≥ 2·${sVal.raw}/(1 + ${sVal.raw}) = ${computeIccAverageFromSingle(sVal.val, 2).toFixed(4)}`,
              explanation: `Under Shrout–Fleiss / McGraw–Wong Spearman–Brown scaling, average-measure ICC(·, k) is strictly increasing in k ≥ 2, so Single = ${sVal.raw} requires Average ≥ ${minK2.toFixed(4)} for every k ≥ 2, contradicting printed ${aVal.raw}.`,
              assumption: "Applies when Single Measures and Average Measures come from the same ICC model and ratings.",
            });
          }
          return;
        }
      }

      if (kCandidates.length > 0 && sVal.val >= -0.95 && sVal.val <= 0.995) {
        let anyFits = false;
        let bestK = kCandidates[0] ?? 2;
        let bestExp = Number.NaN;
        let bestGap = Number.POSITIVE_INFINITY;

        for (const k of kCandidates) {
          const sLo = sVal.val - sVal.halfUlp;
          const sHi = Math.min(0.999999, sVal.val + sVal.halfUlp);
          if (1 + (k - 1) * sLo <= 0.05) {
            anyFits = true;
            break;
          }
          const avgLo = computeIccAverageFromSingle(sLo, k);
          const avgHi = computeIccAverageFromSingle(sHi, k);
          const avgMid = computeIccAverageFromSingle(sVal.val, k);
          if (!Number.isFinite(avgLo) || !Number.isFinite(avgHi) || !Number.isFinite(avgMid)) {
            anyFits = true;
            break;
          }
          const tol = Math.max(0.015, aVal.halfUlp + 0.005);
          if (aVal.val + aVal.halfUlp >= avgLo - tol && aVal.val - aVal.halfUlp <= avgHi + tol) {
            anyFits = true;
            break;
          }
          const gap =
            aVal.val < avgLo ? avgLo - aVal.val : aVal.val - avgHi;
          if (gap < bestGap) {
            bestGap = gap;
            bestK = k;
            bestExp = avgMid;
          }
        }

        if (!anyFits && Number.isFinite(bestExp) && bestGap >= 0.015) {
          const key = `icc-sb:${rowLabel}:${sVal.raw}:${aVal.raw}:${bestK}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-icc-sa-${findings.length + 1}`,
              detector: "psych_icc_single_avg",
              label: `Average-measure ICC contradicts Spearman–Brown link from Single-measure ICC (${rowLabel})`,
              severity: bestGap >= 0.05 ? "CRITICAL" : "HIGH",
              excerpt: excerpt.slice(0, 190),
              reported: `Single = ${sVal.raw}, Average = ${aVal.raw} (k = ${bestK})`,
              computed: `ICC(·, ${bestK}) = ${bestK}·${sVal.raw}/[1 + ${bestK - 1}·${sVal.raw}] = ${bestExp.toFixed(4)}`,
              explanation: `Under the Shrout–Fleiss / McGraw–Wong Spearman–Brown identity with k = ${bestK}, single-measure ICC = ${sVal.raw} implies average-measure ICC = ${bestExp.toFixed(4)}, contradicting printed ${aVal.raw} (gap ${bestGap.toFixed(3)} beyond rounding bounds).`,
              assumption: "Applies when Single and Average ICCs come from the same Shrout–Fleiss model family and k measurements/raters.",
            });
          }
        }
      }
    };

    if (cols.iccCol !== -1) {
      let currentBlock = "";
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r];
        if (!row) continue;
        const firstTwo = `${row.cells[0] ?? ""} ${row.cells[1] ?? ""}`.trim();
        const nonEmpty = row.cells.filter(Boolean);
        if (nonEmpty.length === 1 && !isSingleMeasureLabel(firstTwo) && !isAverageMeasureLabel(firstTwo)) {
          currentBlock = nonEmpty[0]?.slice(0, 45) ?? "";
          continue;
        }
        if (isSingleMeasureLabel(firstTwo) && r + 1 < tbl.rows.length) {
          const nextRow = tbl.rows[r + 1];
          if (!nextRow) continue;
          const nextFirstTwo = `${nextRow.cells[0] ?? ""} ${nextRow.cells[1] ?? ""}`.trim();
          if (!isAverageMeasureLabel(nextFirstTwo)) continue;

          const sCell = getEffectiveRowCell(row.cells, hdrLen, cols.iccCol);
          const aCell = getEffectiveRowCell(nextRow.cells, hdrLen, cols.iccCol);
          const sVal = parseLeadingNum(sCell);
          const aVal = parseLeadingNum(aCell);
          if (!sVal || !aVal) continue;

          const kCands: number[] = [];
          const expK = extractExplicitKFromLabel(nextFirstTwo);
          if (expK !== null) {
            kCands.push(expK);
          } else if (cols.df1Col !== -1 && cols.df2Col !== -1) {
            const df1 = parseLeadingNum(getEffectiveRowCell(row.cells, hdrLen, cols.df1Col));
            const df2 = parseLeadingNum(getEffectiveRowCell(row.cells, hdrLen, cols.df2Col));
            if (df1 && df2) {
              const { kTwo, kOne } = inferKFromDf(df1.val, df2.val);
              const isOneWay = /\bone[- ]?way\b/i.test(fullCtx) && !/\btwo[- ]?way\b/i.test(fullCtx);
              if (isOneWay && kOne !== null) kCands.push(kOne);
              else {
                if (kTwo !== null) kCands.push(kTwo);
                if (kOne !== null && kOne !== kTwo) kCands.push(kOne);
              }
            }
          }

          const rowTag =
            (row.cells[0] && !isSingleMeasureLabel(row.cells[0]) ? row.cells[0] : currentBlock) ||
            `Row ${r + 1}`;
          const isOneWay = /\bone[- ]?way\b/i.test(fullCtx) && !/\btwo[- ]?way\b/i.test(fullCtx);
          checkPair(
            rowTag.slice(0, 50),
            sVal,
            aVal,
            kCands,
            `${row.line.replace(/\s+/g, " ").trim()} | ${nextRow.line.replace(/\s+/g, " ").trim()}`,
            isOneWay,
          );
        }
      }
    }

    const singleCols: number[] = [];
    const avgCols: number[] = [];
    for (let c = 0; c < tbl.headers.length; c++) {
      const h = tbl.headers[c] ?? "";
      if (/\b(?:ci|confidence|lower|upper|p[- ]?val|sig|df|f[- ]?val)\b/i.test(h) && !isSingleMeasureLabel(h) && !isAverageMeasureLabel(h)) {
        continue;
      }
      if (isSingleMeasureLabel(h) && !isAverageMeasureLabel(h)) singleCols.push(c);
      else if (isAverageMeasureLabel(h) && !isSingleMeasureLabel(h)) avgCols.push(c);
    }

    if (singleCols.length > 0 && avgCols.length > 0) {
      for (const sc of singleCols) {
        const sFam = iccFamilyOf(tbl.headers[sc] ?? "");
        const matchingAvg = avgCols.find((ac) => {
          const aFam = iccFamilyOf(tbl.headers[ac] ?? "");
          if (sFam && aFam && sFam !== aFam) return false;
          return Math.abs(ac - sc) <= 3;
        });
        if (matchingAvg === undefined) continue;

        const avgHdr = tbl.headers[matchingAvg] ?? "";
        const expK = extractExplicitKFromLabel(avgHdr);
        const kCands = expK !== null ? [expK] : [];
        const isOneWay = sFam === "1" || (/\bone[- ]?way\b/i.test(fullCtx) && !/\btwo[- ]?way\b/i.test(fullCtx));

        for (const row of tbl.rows) {
          const sCell = getEffectiveRowCell(row.cells, hdrLen, sc);
          const aCell = getEffectiveRowCell(row.cells, hdrLen, matchingAvg);
          const sVal = parseLeadingNum(sCell);
          const aVal = parseLeadingNum(aCell);
          if (!sVal || !aVal) continue;
          const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 50);
          const c0 = (row.cells[0] ?? "").trim();
          const c1 = (row.cells[1] ?? "").trim();
          const isPairwiseRaterRow =
            (sc >= 2 &&
              /^(?:(?:rater|observer|reader|expert|judge|session|trial|ai)\s*)?(?:[1-9]|1[0-2]|[A-F])$/i.test(
                c0,
              ) &&
              /^(?:(?:rater|observer|reader|expert|judge|session|trial|ai)\s*)?(?:[1-9]|1[0-2]|[A-F])$/i.test(
                c1,
              ) &&
              c0.toLowerCase() !== c1.toLowerCase()) ||
            /\bvs\.?\b|\bv\.\b|(?:rater|observer|reader|expert|judge)\s*\d+\s*[-–—/&]\s*(?:(?:rater|observer|reader|expert|judge)\s*)?\d+/i.test(
              `${c0} ${c1}`,
            );
          const rowKCands =
            isPairwiseRaterRow && !kCands.includes(2) ? [...kCands, 2] : kCands;
          checkPair(
            rowLabel,
            sVal,
            aVal,
            rowKCands,
            row.line.replace(/\s+/g, " ").trim(),
            isOneWay,
          );
        }
      }
    }
  }

  return findings;
}

function scanIccConsistencyAgreementImpl(shared: SharedIccContext): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = shared.norm;
  if (!ICC_DOC_RE.test(norm)) return findings;

  const tables = getSharedTables(shared);

  for (const tbl of tables) {
    const hdrBlob = tbl.headers.join(" ");
    const fullCtx = `${tbl.context} ${hdrBlob}`;
    const hasIccCue =
      ICC_DOC_RE.test(fullCtx) ||
      tbl.rows.some((r) => isSingleMeasureLabel(r.line) || isAverageMeasureLabel(r.line));
    if (!hasIccCue) continue;

    const hdrLen = tbl.headers.length;
    const cols = findSpssIccColumns(tbl.headers, tbl.rawHeaders);

    const separateCiAdjacent =
      cols.loCol !== -1 &&
      cols.hiCol !== -1 &&
      Math.abs(cols.loCol - cols.iccCol) <= 2 &&
      Math.abs(cols.hiCol - cols.loCol) === 1;

    if (cols.iccCol !== -1 && separateCiAdjacent) {
      let currentBlock = "";
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r];
        if (!row) continue;
        const nonEmpty = row.cells.filter(Boolean);
        if (nonEmpty.length === 1 && !parseLeadingNum(nonEmpty[0] ?? "")) {
          currentBlock = nonEmpty[0]?.slice(0, 45) ?? "";
          continue;
        }
        const iccCell = getEffectiveRowCell(row.cells, hdrLen, cols.iccCol);
        if (/[([\]]/.test(iccCell) && parseCiPair(iccCell.slice(iccCell.search(/[[(]/))) !== null) {
          continue;
        }
        const icc = parseLeadingNum(iccCell);
        const lo = parseLeadingNum(getEffectiveRowCell(row.cells, hdrLen, cols.loCol));
        const hi = parseLeadingNum(getEffectiveRowCell(row.cells, hdrLen, cols.hiCol));
        if (!icc || !lo || !hi) continue;
        if (icc.isPercent || lo.isPercent || hi.isPercent) continue;
        if (Math.abs(icc.val) > 2 || Math.abs(hi.val) > 10) continue;

        const rowLabel =
          (row.cells[0] && row.cells[1] && (isSingleMeasureLabel(row.cells[1]) || isAverageMeasureLabel(row.cells[1]))
            ? `${row.cells[0]} ${row.cells[1]}`
            : currentBlock && (isSingleMeasureLabel(row.cells[0] ?? "") || isAverageMeasureLabel(row.cells[0] ?? ""))
              ? `${currentBlock} (${row.cells[0]})`
              : row.cells[0] || `Row ${r + 1}`
          ).slice(0, 55);

        const tol = Math.max(0.008, icc.halfUlp + Math.max(lo.halfUlp, hi.halfUlp) + 0.002);

        if (lo.val > hi.val + tol) {
          const key = `icc-ci-rev:${rowLabel}:${icc.raw}:${lo.raw}:${hi.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-icc-ca-${findings.length + 1}`,
              detector: "psych_icc_consistency_agreement",
              label: `ICC 95% CI has reversed bounds (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 190),
              reported: `ICC = ${icc.raw} (95% CI ${lo.raw} to ${hi.raw})`,
              computed: `Lower bound (${lo.raw}) must be ≤ Upper bound (${hi.raw})`,
              explanation: `In this Shrout–Fleiss ICC table, the lower 95% CI bound (${lo.raw}) exceeds the upper 95% CI bound (${hi.raw}).`,
              assumption: "Applies to low-to-high 95% confidence intervals for an intraclass correlation coefficient.",
            });
          }
          continue;
        }

        if (hi.val > 1.005) {
          const key = `icc-ci-gt1:${rowLabel}:${icc.raw}:${hi.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-icc-ca-${findings.length + 1}`,
              detector: "psych_icc_consistency_agreement",
              label: `ICC 95% CI upper bound exceeds 1.0 (${rowLabel})`,
              severity: "HIGH",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 190),
              reported: `ICC = ${icc.raw} (95% CI ${lo.raw}–${hi.raw})`,
              computed: "ICC upper 95% CI bound ≤ 1.000",
              explanation: `An intraclass correlation coefficient cannot exceed 1.000, so an exact F-based confidence interval upper bound (${hi.raw}) > 1.000 is impossible.`,
              assumption: "Applies to Shrout–Fleiss / McGraw–Wong ICCs reported on the correlation scale (not percentages).",
            });
          }
        }

        if (icc.val < lo.val - tol || icc.val > hi.val + tol) {
          const key = `icc-ci-out:${rowLabel}:${icc.raw}:${lo.raw}:${hi.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-icc-ca-${findings.length + 1}`,
              detector: "psych_icc_consistency_agreement",
              label: `ICC point estimate sits outside its own 95% CI (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 190),
              reported: `ICC = ${icc.raw} (95% CI ${lo.raw}–${hi.raw})`,
              computed: `Must sit in [${lo.raw}, ${hi.raw}]`,
              explanation: `Printed ICC = ${icc.raw} lies strictly outside its own 95% confidence interval [${lo.raw}, ${hi.raw}].`,
              assumption: "Applies when the ICC point estimate and Lower/Upper bound columns evaluate the same item and model.",
            });
          }
        }
      }
    }

    const agreeCols: number[] = [];
    const consistCols: number[] = [];
    for (let c = 0; c < tbl.headers.length; c++) {
      const h = tbl.headers[c] ?? "";
      if (/\b(?:percent(?:age)?\s+agreement|exact\s+agreement)\b|\(\s*%\s*\)/i.test(h)) continue;
      const isAgree =
        /\babsolute\s+agreement\b/i.test(h) || /\bicc\s*\(\s*(?:2|a)\s*,\s*[1k\d]+\s*\)/i.test(h);
      const isConsist =
        /\bconsistency\b/i.test(h) || /\bicc\s*\(\s*(?:3|c)\s*,\s*[1k\d]+\s*\)/i.test(h);
      if (isAgree && !isConsist) agreeCols.push(c);
      else if (isConsist && !isAgree) consistCols.push(c);
    }

    const nMatch = fullCtx.match(/\b[nN]\s*=\s*(\d{2,5})\b/);
    const tableN = nMatch?.[1] ? Number(nMatch[1]) : null;

    if (agreeCols.length > 0 && consistCols.length > 0) {
      for (const ac of agreeCols) {
        const aHdr = tbl.headers[ac] ?? "";
        const aSingle = isSingleMeasureLabel(aHdr);
        const aAvg = isAverageMeasureLabel(aHdr);
        const cc = consistCols.find((cand) => {
          const cHdr = tbl.headers[cand] ?? "";
          if (aSingle && isAverageMeasureLabel(cHdr)) return false;
          if (aAvg && isSingleMeasureLabel(cHdr)) return false;
          return Math.abs(cand - ac) <= 3;
        });
        if (cc === undefined) continue;

        for (const row of tbl.rows) {
          const aVal = parseLeadingNum(getEffectiveRowCell(row.cells, hdrLen, ac));
          const cVal = parseLeadingNum(getEffectiveRowCell(row.cells, hdrLen, cc));
          if (!aVal || !cVal || aVal.isPercent || cVal.isPercent) continue;
          if (aVal.val < 0 || aVal.val > 1.005 || cVal.val < 0 || cVal.val > 1.005) continue;

          const effN = tableN && tableN >= 5 ? tableN : 10;
          const maxAgree =
            cVal.val >= 0.999
              ? 1
              : Math.min(1, cVal.val / Math.max(0.05, 1 - (1 - cVal.val) / effN));
          const minGap = tableN && tableN >= 15 ? 0.015 : 0.035;
          const tol = Math.max(minGap, aVal.halfUlp + cVal.halfUlp + 0.005);

          if (aVal.val - aVal.halfUlp > maxAgree + tol) {
            const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 50);
            const key = `icc-ca-col:${rowLabel}:${aVal.raw}:${cVal.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-icc-ca-${findings.length + 1}`,
                detector: "psych_icc_consistency_agreement",
                label: `Absolute-agreement ICC exceeds Consistency ICC beyond MS_C = 0 bound (${rowLabel})`,
                severity: aVal.val - maxAgree >= 0.08 ? "CRITICAL" : "HIGH",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `Absolute agreement = ${aVal.raw}, Consistency = ${cVal.raw}`,
                computed: `ICC(A) ≤ ${maxAgree.toFixed(3)} (exact McGraw–Wong bound from ICC(C) = ${cVal.raw})`,
                explanation: `Under McGraw & Wong (1996), absolute-agreement ICC(2,·)/ICC(A,·) includes rater mean-shift variance (MS_C − MS_E)/n in its denominator and cannot exceed ${maxAgree.toFixed(3)} even at MS_C = 0 (and is ≤ ${cVal.raw} whenever MS_C ≥ MS_E), contradicting printed ${aVal.raw}.`,
                assumption: "Applies when Absolute Agreement and Consistency columns evaluate the same ratings, model order k, and sample.",
              });
            }
          }
        }
      }
    }

    if (cols.iccCol !== -1) {
      for (let r = 0; r + 1 < tbl.rows.length; r++) {
        const r1 = tbl.rows[r];
        const r2 = tbl.rows[r + 1];
        if (!r1 || !r2) continue;
        const lbl1 = `${r1.cells[0] ?? ""} ${r1.cells[1] ?? ""}`.trim();
        const lbl2 = `${r2.cells[0] ?? ""} ${r2.cells[1] ?? ""}`.trim();
        const r1Agree =
          (/\babsolute\s+agreement\b/i.test(lbl1) || /\bicc\s*\(\s*(?:2|a)\s*,/i.test(lbl1)) &&
          !/\bconsistency\b/i.test(lbl1);
        const r1Consist =
          (/\bconsistency\b/i.test(lbl1) || /\bicc\s*\(\s*(?:3|c)\s*,/i.test(lbl1)) &&
          !/\babsolute\s+agreement\b/i.test(lbl1);
        const r2Agree =
          (/\babsolute\s+agreement\b/i.test(lbl2) || /\bicc\s*\(\s*(?:2|a)\s*,/i.test(lbl2)) &&
          !/\bconsistency\b/i.test(lbl2);
        const r2Consist =
          (/\bconsistency\b/i.test(lbl2) || /\bicc\s*\(\s*(?:3|c)\s*,/i.test(lbl2)) &&
          !/\babsolute\s+agreement\b/i.test(lbl2);

        if (!((r1Agree && r2Consist) || (r1Consist && r2Agree))) continue;
        const agreeRow = r1Agree ? r1 : r2;
        const consistRow = r1Consist ? r1 : r2;
        const agreeLbl = r1Agree ? lbl1 : lbl2;
        const consistLbl = r1Consist ? lbl1 : lbl2;
        if (isSingleMeasureLabel(agreeLbl) && isAverageMeasureLabel(consistLbl)) continue;
        if (isAverageMeasureLabel(agreeLbl) && isSingleMeasureLabel(consistLbl)) continue;
        if (/\bwithout\b|\bexcluding\b|\bsubset\b|\bsubgroup\b|\bnonverbal\b/i.test(`${lbl1} ${lbl2}`)) {
          continue;
        }

        const aVal = parseLeadingNum(getEffectiveRowCell(agreeRow.cells, hdrLen, cols.iccCol));
        const cVal = parseLeadingNum(getEffectiveRowCell(consistRow.cells, hdrLen, cols.iccCol));
        if (!aVal || !cVal || aVal.isPercent || cVal.isPercent) continue;
        if (aVal.val < 0 || aVal.val > 1.005 || cVal.val < 0 || cVal.val > 1.005) continue;

        const effN = tableN && tableN >= 5 ? tableN : 10;
        const maxAgree =
          cVal.val >= 0.999
            ? 1
            : Math.min(1, cVal.val / Math.max(0.05, 1 - (1 - cVal.val) / effN));
        const minGap = tableN && tableN >= 15 ? 0.015 : 0.035;
        const tol = Math.max(minGap, aVal.halfUlp + cVal.halfUlp + 0.005);

        if (aVal.val - aVal.halfUlp > maxAgree + tol) {
          const key = `icc-ca-row:${r}:${aVal.raw}:${cVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-icc-ca-${findings.length + 1}`,
              detector: "psych_icc_consistency_agreement",
              label: "Absolute-agreement ICC exceeds Consistency ICC beyond MS_C = 0 bound",
              severity: aVal.val - maxAgree >= 0.08 ? "CRITICAL" : "HIGH",
              excerpt: `${r1.line.replace(/\s+/g, " ").trim()} | ${r2.line.replace(/\s+/g, " ").trim()}`.slice(0, 190),
              reported: `Absolute agreement = ${aVal.raw}, Consistency = ${cVal.raw}`,
              computed: `ICC(A) ≤ ${maxAgree.toFixed(3)} (exact McGraw–Wong bound from ICC(C) = ${cVal.raw})`,
              explanation: `Absolute-agreement ICC (${aVal.raw}) exceeds the McGraw–Wong upper bound (${maxAgree.toFixed(3)}) implied by Consistency ICC (${cVal.raw}) on the same ratings.`,
              assumption: "Applies when paired Absolute Agreement and Consistency rows evaluate the same ratings and k.",
            });
          }
        }
      }
    }
  }

  return findings;
}

const NON_ZERO_NULL_ICC_RE =
  /\b(?:true\s+value\s+(?:0?\.[1-9]|1)|test\s+value\s*(?:=|:)?\s*0?\.[1-9]|h\s*0\s*[:=]\s*(?:icc|ρ|rho)\s*(?:=|≤|<=)\s*0?\.[1-9]|r\s*_?\s*0\s*=\s*0?\.[1-9])\b/i;

function scanIccFReplayImpl(shared: SharedIccContext): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = shared.norm;
  if (!ICC_DOC_RE.test(norm)) return findings;

  const tables = getSharedTables(shared);
  const docMentionsAbsoluteAgreement = /\babsolute\s+agreement\b/i.test(norm);

  for (const tbl of tables) {
    const hdrBlob = tbl.headers.join(" ");
    const fullCtx = `${tbl.context} ${hdrBlob}`;
    if (!ICC_DOC_RE.test(fullCtx)) continue;
    if (NON_ZERO_NULL_ICC_RE.test(fullCtx)) continue;

    const cols = findSpssIccColumns(tbl.headers, tbl.rawHeaders);
    const hdrLen = tbl.headers.length;
    if (cols.fCol === -1) continue;

    const isCombinedFCol = /\bf\s*\(\s*df\s*1\s*,\s*df\s*2\s*\)/i.test(tbl.headers[cols.fCol] ?? "");
    const hasDfCols = (cols.df1Col !== -1 && cols.df2Col !== -1) || isCombinedFCol;
    if (!hasDfCols) continue;

    const isExplicitConsistencyOrOneWay =
      (/\bconsistency\b/i.test(hdrBlob) ||
        /\bicc\s*\(\s*[1c]\s*,/i.test(hdrBlob) ||
        /\bone[- ]?way\s+random/i.test(fullCtx) ||
        (/\bconsistency\b/i.test(tbl.context) && /\b(?:two[- ]?way|mixed|random|icc)\b/i.test(tbl.context))) &&
      !/\babsolute\s+agreement\b/i.test(fullCtx) &&
      !/\bicc\s*\(\s*[2a]\s*,/i.test(fullCtx) &&
      !(docMentionsAbsoluteAgreement && !/\bconsistency\b/i.test(fullCtx) && !/\bicc\s*\(\s*c\s*,/i.test(fullCtx));

    let currentBlock = "";
    for (let r = 0; r < tbl.rows.length; r++) {
      const row = tbl.rows[r];
      if (!row) continue;
      const nonEmpty = row.cells.filter(Boolean);
      if (nonEmpty.length === 1 && !parseLeadingNum(nonEmpty[0] ?? "")) {
        currentBlock = nonEmpty[0]?.slice(0, 45) ?? "";
        continue;
      }
      if (NON_ZERO_NULL_ICC_RE.test(row.line)) continue;

      let fVal: NumVal | null = null;
      let df1Val: NumVal | null = null;
      let df2Val: NumVal | null = null;

      if (isCombinedFCol) {
        const cell = getEffectiveRowCell(row.cells, hdrLen, cols.fCol).replace(/[−–—]/g, "-");
        const fm = cell.match(
          /^(\d+(?:\.\d+)?)\s*\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)/,
        );
        if (fm?.[1] && fm[2] && fm[3]) {
          fVal = parseNum(fm[1]);
          df1Val = parseNum(fm[2]);
          df2Val = parseNum(fm[3]);
        }
      } else {
        fVal = parseLeadingNum(getEffectiveRowCell(row.cells, hdrLen, cols.fCol));
        df1Val = parseLeadingNum(getEffectiveRowCell(row.cells, hdrLen, cols.df1Col));
        df2Val = parseLeadingNum(getEffectiveRowCell(row.cells, hdrLen, cols.df2Col));
      }

      if (!fVal || !df1Val || !df2Val) continue;
      if (fVal.val < 0 || df1Val.val < 2 || df2Val.val < 2) continue;

      const rowLabel =
        (row.cells[0] && row.cells[1] && (isSingleMeasureLabel(row.cells[1]) || isAverageMeasureLabel(row.cells[1]))
          ? `${row.cells[0]} ${row.cells[1]}`
          : currentBlock && (isSingleMeasureLabel(row.cells[0] ?? "") || isAverageMeasureLabel(row.cells[0] ?? ""))
            ? `${currentBlock} (${row.cells[0]})`
            : row.cells[0] || `Row ${r + 1}`
        ).slice(0, 55);

      if (cols.pCol !== -1) {
        const pv = parsePValCell(getEffectiveRowCell(row.cells, hdrLen, cols.pCol));
        if (pv) {
          const pExact = computeIccPFromF(fVal.val, df1Val.val, df2Val.val);
          const pMin = computeIccPFromF(fVal.val + fVal.halfUlp, df1Val.val, df2Val.val);
          const pMax = computeIccPFromF(
            Math.max(0, fVal.val - fVal.halfUlp),
            df1Val.val,
            df2Val.val,
          );
          if (Number.isFinite(pExact) && Number.isFinite(pMin) && Number.isFinite(pMax)) {
            const pTol = Math.max(pv.halfUlp + 0.002, 0.005);
            const isErr =
              pv.op === "="
                ? pv.val + pTol < pMin || pv.val - pTol > pMax
                : pv.op === "<" || pv.op === "<="
                  ? pMin > pv.val + 0.002
                  : pMax < pv.val - 0.002;
            const claimedSig =
              pv.op === "="
                ? pv.val + pv.halfUlp < 0.05
                : (pv.op === "<" && pv.val <= 0.05) || (pv.op === "<=" && pv.val < 0.05);
            const claimedNs =
              pv.op === "="
                ? pv.val - pv.halfUlp >= 0.05
                : (pv.op === ">" || pv.op === ">=") && pv.val >= 0.05;
            const actualSig = pMax < 0.049;
            const actualNs = pMin >= 0.051;
            const decisionFlip =
              isErr && ((claimedSig && actualNs) || (claimedNs && actualSig));
            const bigGap =
              isErr &&
              (pv.op === "="
                ? Math.min(Math.abs(pv.val - pMin), Math.abs(pv.val - pMax)) >= 0.03
                : pv.op === "<" || pv.op === "<="
                  ? pMin - pv.val >= 0.03
                  : pv.val - pMax >= 0.03);

            if (decisionFlip || bigGap) {
              const key = `icc-fp:${rowLabel}:${fVal.raw}:${df1Val.raw}:${df2Val.raw}:${pv.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-icc-f-${findings.length + 1}`,
                  detector: "psych_icc_f_replay",
                  label: decisionFlip
                    ? `ICC F-test p-value α = 0.05 decision flip (${rowLabel})`
                    : `ICC F-test p-value contradicts F(${df1Val.raw}, ${df2Val.raw}) = ${fVal.raw} (${rowLabel})`,
                  severity: decisionFlip ? "CRITICAL" : "HIGH",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 190),
                  reported: `F(${df1Val.raw}, ${df2Val.raw}) = ${fVal.raw}, p ${pv.op === "=" ? "=" : pv.op} ${pv.raw}`,
                  computed: `Exact upper-tail p = ${pExact < 0.0001 ? pExact.toExponential(2) : pExact.toFixed(4)}`,
                  explanation: `For the Shrout–Fleiss ICC F-test F(${df1Val.raw}, ${df2Val.raw}) = ${fVal.raw}, exact upper-tail p = ${pExact < 0.0001 ? pExact.toExponential(2) : pExact.toFixed(4)} (rounding interval [${pMin.toFixed(4)}, ${pMax.toFixed(4)}]), contradicting printed ${pv.raw}${decisionFlip ? " and flipping statistical significance at α = 0.05" : ""}.`,
                  assumption: "Applies to standard upper-tail ICC F-tests under H0: ICC = 0.",
                });
              }
            }
          }
        }
      }

      if (cols.iccCol !== -1) {
        const icc = parseLeadingNum(getEffectiveRowCell(row.cells, hdrLen, cols.iccCol));
        if (!icc || icc.isPercent || icc.val > 0.995 || icc.val < -0.95) continue;

        const rowStr = `${row.cells[0] ?? ""} ${row.cells[1] ?? ""} ${tbl.headers[cols.iccCol] ?? ""}`;
        const isAvg = isAverageMeasureLabel(rowStr);
        const isSingle = isSingleMeasureLabel(rowStr);

        if ((icc.val - icc.halfUlp > 0.03 && fVal.val + fVal.halfUlp < 0.97) ||
            (icc.val + icc.halfUlp < -0.03 && fVal.val - fVal.halfUlp > 1.03)) {
          const key = `icc-f-sign:${rowLabel}:${icc.raw}:${fVal.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-icc-f-${findings.length + 1}`,
              detector: "psych_icc_f_replay",
              label: `ICC sign contradicts F-ratio around 1.0 (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 190),
              reported: `ICC = ${icc.raw}, F(${df1Val.raw}, ${df2Val.raw}) = ${fVal.raw}`,
              computed: icc.val > 0 ? "ICC > 0 requires F = MS_R / MS_E > 1.0" : "ICC < 0 requires F = MS_R / MS_E < 1.0",
              explanation: `In every Shrout–Fleiss ICC model, ICC has numerator MS_R − MS_E and strictly positive denominator, so ICC > 0 iff F > 1 and ICC < 0 iff F < 1; printed ICC = ${icc.raw} contradicts F = ${fVal.raw}.`,
              assumption: "Applies to Shrout–Fleiss ICC F-tests with null value H0: ICC = 0.",
            });
          }
          continue;
        }

        const nTargets = df1Val.val + 1;
        const { kTwo, kOne } = inferKFromDf(df1Val.val, df2Val.val);
        const kList: number[] = [];
        if (kTwo !== null) kList.push(kTwo);
        if (kOne !== null && kOne !== kTwo) kList.push(kOne);

        if (isAvg && !isSingle) {
          const iccLo = icc.val - icc.halfUlp;
          const iccHi = Math.min(0.9999, icc.val + icc.halfUlp);
          const fExact = computeIccF(icc.val, 2, true);
          const fMinExact = computeIccF(iccLo, 2, true);
          const fMaxExact = computeIccF(iccHi, 2, true);
          const fUniversalLower = Math.max(0, (1 - iccLo / nTargets) / Math.max(1e-6, 1 - iccLo));

          const tooLow = fVal.val + fVal.halfUlp < fUniversalLower * 0.92 - 0.12;
          const tooHigh =
            isExplicitConsistencyOrOneWay &&
            fVal.val - fVal.halfUlp > fMaxExact * 1.08 + 0.12;

          if (tooLow || tooHigh) {
            const key = `icc-f-avg:${rowLabel}:${icc.raw}:${fVal.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-icc-f-${findings.length + 1}`,
                detector: "psych_icc_f_replay",
                label: `Average-measure ICC contradicts F-statistic (${rowLabel})`,
                severity:
                  Math.abs(fVal.val - fExact) / Math.max(fExact, 1) > 0.25 ? "CRITICAL" : "HIGH",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `Average ICC = ${icc.raw}, F(${df1Val.raw}, ${df2Val.raw}) = ${fVal.raw}`,
                computed: isExplicitConsistencyOrOneWay
                  ? `F = 1 / (1 − ICC) = ${fExact.toFixed(3)} (rounding band [${fMinExact.toFixed(3)}, ${fMaxExact.toFixed(3)}])`
                  : `F ≥ ${fUniversalLower.toFixed(3)} (exact 1/(1−ICC) = ${fExact.toFixed(3)} for consistency)`,
                explanation: `For average-measure ICC = ${icc.raw}, the Shrout–Fleiss F-ratio equals 1 / (1 − ICC) = ${fExact.toFixed(3)} under consistency/one-way models (and satisfies F ≥ ${fUniversalLower.toFixed(3)} even under absolute agreement with MS_C = 0), contradicting printed F = ${fVal.raw}.`,
                assumption: "Applies to Shrout–Fleiss ICC tables under H0: ICC = 0.",
              });
            }
          }
        } else if (isSingle && !isAvg && kList.length > 0 && icc.val < 0.985) {
          let fitsAnyK = false;
          let repK = kList[0] ?? 2;
          let repF = Number.NaN;
          let repLower = Number.NaN;

          for (const k of kList) {
            const iccLo = icc.val - icc.halfUlp;
            const iccHi = Math.min(0.9999, icc.val + icc.halfUlp);
            const fEx = computeIccF(icc.val, k, false);
            const fMaxEx = computeIccF(iccHi, k, false);
            if (!Number.isFinite(fEx) || !Number.isFinite(fMaxEx)) {
              fitsAnyK = true;
              break;
            }
            const fUnivLo = Math.max(
              0,
              (1 + (k - 1 - k / nTargets) * iccLo) / Math.max(1e-6, 1 - iccLo),
            );
            const okLow = fVal.val + fVal.halfUlp >= fUnivLo * 0.92 - 0.12;
            const okHigh =
              !isExplicitConsistencyOrOneWay ||
              fVal.val - fVal.halfUlp <= fMaxEx * 1.08 + 0.12;
            if (okLow && okHigh) {
              fitsAnyK = true;
              break;
            }
            repK = k;
            repF = fEx;
            repLower = fUnivLo;
          }

          if (!fitsAnyK && Number.isFinite(repF)) {
            const key = `icc-f-sng:${rowLabel}:${icc.raw}:${fVal.raw}:${repK}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-icc-f-${findings.length + 1}`,
                detector: "psych_icc_f_replay",
                label: `Single-measure ICC contradicts F-statistic (${rowLabel})`,
                severity:
                  Math.abs(fVal.val - repF) / Math.max(repF, 1) > 0.25 ? "CRITICAL" : "HIGH",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `Single ICC = ${icc.raw}, F(${df1Val.raw}, ${df2Val.raw}) = ${fVal.raw} (k = ${repK})`,
                computed: isExplicitConsistencyOrOneWay
                  ? `F = [1 + (${repK}−1)·ICC] / (1 − ICC) = ${repF.toFixed(3)}`
                  : `F ≥ ${repLower.toFixed(3)} (exact ${repF.toFixed(3)} for consistency)`,
                explanation: `With k = ${repK} (from df1 = ${df1Val.raw}, df2 = ${df2Val.raw}), single-measure ICC = ${icc.raw} implies F = [1 + (${repK}−1)·ICC]/(1 − ICC) = ${repF.toFixed(3)} under consistency/one-way models (and F ≥ ${repLower.toFixed(3)} universally under absolute agreement), contradicting printed F = ${fVal.raw}.`,
                assumption: "Applies to Shrout–Fleiss ICC tables under H0: ICC = 0.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

const SKIP_KAPPA_VARIANT_RE =
  /\b(?:pabak|prevalence[- ]?adjusted|bias[- ]?adjusted|gwet['’]?s?\s*ac|ac\s*[12]\b|brennan[- ]?prediger|krippendorff|scott['’]?s?\s*pi)\b/i;

function isPoHeader(h: string): boolean {
  return /^(?:observed(?:\s+(?:percent(?:age)?|proportion))?\s+agreement|raw\s+agreement|percent(?:age)?\s+(?:of\s+)?(?:observed\s+)?agreement|actual\s+agreement|p\s*_?\s*o)(?:\s*\([^)]*\)|\s*,?\s*%)?$/i.test(
    h.trim(),
  );
}

function isPeHeader(h: string): boolean {
  return /^(?:expected(?:\s+(?:percent(?:age)?|proportion))?\s+agreement(?:\s+by\s+chance)?|chance(?:\s+expected)?\s+agreement|agreement\s+by\s+chance|p\s*_?\s*e)(?:\s*\([^)]*\)|\s*,?\s*%)?$/i.test(
    h.trim(),
  );
}

function isKappaHeader(h: string): boolean {
  if (SKIP_KAPPA_VARIANT_RE.test(h)) return false;
  if (/\b(?:ci|confidence|lower|upper|se|std|err|z|p[- ]?val|sig|interpretation|level|category)\b/i.test(h) && !/^(?:(?:cohen['’]?s?|fleiss['’]?s?|weighted|unweighted|linear\s+weighted|quadratic\s+weighted|qwk)\s*)?(?:kappa|κ)\s*\(\s*95\s*%\s*ci\s*\)$/i.test(h.trim())) {
    return false;
  }
  return /^(?:(?:cohen['’]?s?|fleiss['’]?s?|weighted|unweighted|linear\s+weighted|quadratic\s+weighted)\s+)?(?:kappa|κ|qwk|κ\s*_?\s*w)(?:\s*\([^)]*\))?$/i.test(
    h.trim(),
  );
}

function scanKappaPoPeImpl(shared: SharedIccContext): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = shared.norm;
  if (!KAPPA_DOC_RE.test(norm)) return findings;

  const tables = getSharedTables(shared);

  const checkKappaTriple = (
    rowLabel: string,
    poRaw: NumVal,
    peRaw: NumVal,
    kRaw: NumVal,
    poIsPct: boolean,
    peIsPct: boolean,
    excerpt: string,
    isWeighted: boolean,
  ): void => {
    const po = parseUnitProb(poRaw, poIsPct);
    const pe = parseUnitProb(peRaw, peIsPct);
    if (!po || !pe) return;
    if (pe.val >= 0.995) return;

    const kVal = kRaw.isPercent ? kRaw.val / 100 : kRaw.val;
    const kHalf = kRaw.isPercent ? kRaw.halfUlp / 100 : kRaw.halfUlp;

    if (kVal > 1.005 || kVal < -1.005) {
      const key = `k-bound:${rowLabel}:${kRaw.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-kappa-${findings.length + 1}`,
          detector: "psych_kappa_po_pe",
          label: `Kappa value outside theoretical bounds [−1, 1] (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 190),
          reported: `κ = ${kRaw.raw}`,
          computed: "κ ∈ [−1.000, 1.000]",
          explanation: `Cohen's / Fleiss' κ is mathematically bounded within [−1, 1]; reported κ = ${kRaw.raw} is impossible.`,
          assumption: "Applies to kappa coefficients reported on the standard [−1, 1] scale.",
        });
      }
      return;
    }

    const poLo = Math.max(0, po.val - po.halfUlp);
    const poHi = Math.min(1, po.val + po.halfUlp);
    const peLo = Math.max(0, pe.val - pe.halfUlp);
    const peHi = Math.min(0.9999, pe.val + pe.halfUlp);

    const kExact = computeKappaFromPoPe(po.val, pe.val);
    if (!Number.isFinite(kExact)) return;

    const corners = [
      computeKappaFromPoPe(poLo, peLo),
      computeKappaFromPoPe(poLo, peHi),
      computeKappaFromPoPe(poHi, peLo),
      computeKappaFromPoPe(poHi, peHi),
    ].filter(Number.isFinite);
    if (corners.length === 0) return;

    const kLo = Math.min(...corners);
    const kHi = Math.max(...corners);
    const tol = Math.max(0.02, kHalf + 0.008);

    if (kVal + kHalf < kLo - tol || kVal - kHalf > kHi + tol) {
      const gap = kVal < kLo ? kLo - kVal : kVal - kHi;
      if (isWeighted && gap < 0.05) return;
      if (/\b(?:section\s+\d+|domain|subscale|overall\s+tool|mixed\s*\()\b/i.test(`${rowLabel} ${excerpt}`) && gap < 0.08) {
        return;
      }
      const key = `k-pope:${rowLabel}:${po.raw}:${pe.raw}:${kRaw.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-kappa-${findings.length + 1}`,
          detector: "psych_kappa_po_pe",
          label: `Kappa contradicts (P_o − P_e) / (1 − P_e) (${rowLabel})`,
          severity: gap >= 0.08 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 190),
          reported: `P_o = ${po.raw}, P_e = ${pe.raw}, κ = ${kRaw.raw}`,
          computed: `κ = (${po.val.toFixed(4)} − ${pe.val.toFixed(4)}) / (1 − ${pe.val.toFixed(4)}) = ${kExact.toFixed(4)} (band [${kLo.toFixed(4)}, ${kHi.toFixed(4)}])`,
          explanation: `From observed agreement P_o = ${po.raw} and expected chance agreement P_e = ${pe.raw}, the exact kappa identity yields κ = (P_o − P_e)/(1 − P_e) = ${kExact.toFixed(4)}, contradicting printed κ = ${kRaw.raw} (gap ${gap.toFixed(3)} beyond rounding bounds).`,
          assumption: isWeighted
            ? "Applies when P_o and P_e are the weighted observed and expected agreement proportions corresponding to the printed weighted κ."
            : "Applies to standard Cohen's/Fleiss' κ computed from the same observed (P_o) and chance-expected (P_e) agreement proportions.",
        });
      }
      return;
    }

    if (!isWeighted && kVal - kHalf > po.val + po.halfUlp + 0.01) {
      const key = `k-gt-po:${rowLabel}:${po.raw}:${kRaw.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `psych-kappa-${findings.length + 1}`,
          detector: "psych_kappa_po_pe",
          label: `Kappa exceeds observed agreement P_o (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 190),
          reported: `P_o = ${po.raw}, P_e = ${pe.raw}, κ = ${kRaw.raw}`,
          computed: `κ = (P_o − P_e)/(1 − P_e) ≤ P_o = ${po.val.toFixed(4)}`,
          explanation: `Whenever chance agreement P_e ≥ 0, κ = (P_o − P_e)/(1 − P_e) cannot exceed P_o (${po.val.toFixed(4)}), contradicting printed κ = ${kRaw.raw}.`,
          assumption: "Applies to unweighted Cohen's or Fleiss' κ paired with observed agreement P_o.",
        });
      }
    }
  };

  for (const tbl of tables) {
    const hdrBlob = tbl.headers.join(" ");
    const fullCtx = `${tbl.context} ${hdrBlob}`;
    if (!/kappa|κ|qwk/i.test(fullCtx) && !tbl.rows.some((r) => /\bkappa\b|κ/i.test(r.cells[0] ?? ""))) {
      continue;
    }
    if (SKIP_KAPPA_VARIANT_RE.test(fullCtx)) continue;

    const hdrLen = tbl.headers.length;
    const poCol = tbl.headers.findIndex((h) => isPoHeader(h));
    const peCol = tbl.headers.findIndex((h) => isPeHeader(h));
    const kCol = tbl.headers.findIndex((h) => isKappaHeader(h));
    const loCol = tbl.headers.findIndex((h) => /\b(?:lower(?:\s+bound|\s+ci)?|llci|lcl)\b/i.test(h));
    const hiCol = tbl.headers.findIndex((h) => /\b(?:upper(?:\s+bound|\s+ci)?|ulci|ucl)\b/i.test(h));
    const ciCol = tbl.headers.findIndex((h) =>
      /^(?:95\s*%\s*)?(?:ci|confidence\s+interval)(?:\s*\([^)]*\))?$/i.test(h.trim()),
    );

    const isWeighted = /\b(?:weighted|quadratic|linear\s+weight|qwk|κ\s*_?\s*w)\b/i.test(fullCtx);

    if (poCol !== -1 && peCol !== -1 && kCol !== -1) {
      const poIsPct = /%|percent/i.test(tbl.headers[poCol] ?? "");
      const peIsPct = /%|percent/i.test(tbl.headers[peCol] ?? "");
      for (const row of tbl.rows) {
        if (SKIP_KAPPA_VARIANT_RE.test(row.line)) continue;
        const poRaw = parseLeadingNum(getEffectiveRowCell(row.cells, hdrLen, poCol));
        const peRaw = parseLeadingNum(getEffectiveRowCell(row.cells, hdrLen, peCol));
        const kRaw = parseLeadingNum(getEffectiveRowCell(row.cells, hdrLen, kCol));
        if (!poRaw || !peRaw || !kRaw) continue;
        const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 50);
        checkKappaTriple(
          rowLabel,
          poRaw,
          peRaw,
          kRaw,
          poIsPct,
          peIsPct,
          row.line.replace(/\s+/g, " ").trim(),
          isWeighted,
        );
      }
    }

    if (kCol !== -1) {
      for (const row of tbl.rows) {
        if (SKIP_KAPPA_VARIANT_RE.test(row.line)) continue;
        const kCell = getEffectiveRowCell(row.cells, hdrLen, kCol);
        const kRaw = parseLeadingNum(kCell);
        if (!kRaw || kRaw.isPercent) continue;
        const rowLabel = (row.cells[0] || `Row ${row.lineIdx - tbl.headerIdx}`).slice(0, 50);

        if (kRaw.val > 1.005 || kRaw.val < -1.005) {
          const key = `k-tbl-bound:${rowLabel}:${kRaw.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `psych-kappa-${findings.length + 1}`,
              detector: "psych_kappa_po_pe",
              label: `Kappa value outside theoretical bounds [−1, 1] (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 190),
              reported: `κ = ${kRaw.raw}`,
              computed: "κ ∈ [−1.000, 1.000]",
              explanation: `Cohen's / Fleiss' κ is mathematically bounded in [−1, 1]; reported κ = ${kRaw.raw} is impossible.`,
              assumption: "Applies to kappa coefficients on the [−1, 1] scale.",
            });
          }
          continue;
        }

        let lo: NumVal | null = null;
        let hi: NumVal | null = null;
        const inlinePair = /[([\]]/.test(kCell) ? parseCiPair(kCell.slice(kCell.search(/[[(]/))) : null;
        if (inlinePair) {
          lo = inlinePair.lo;
          hi = inlinePair.hi;
        } else if (loCol !== -1 && hiCol !== -1) {
          lo = parseLeadingNum(getEffectiveRowCell(row.cells, hdrLen, loCol));
          hi = parseLeadingNum(getEffectiveRowCell(row.cells, hdrLen, hiCol));
        } else if (ciCol !== -1 && Math.abs(ciCol - kCol) <= 2) {
          const pair = parseCiPair(getEffectiveRowCell(row.cells, hdrLen, ciCol));
          if (pair) {
            lo = pair.lo;
            hi = pair.hi;
          }
        }
        if (lo && hi && !lo.isPercent && !hi.isPercent && Math.abs(lo.val) <= 2 && Math.abs(hi.val) <= 5) {
          const tol = Math.max(0.008, kRaw.halfUlp + Math.max(lo.halfUlp, hi.halfUlp) + 0.002);
          if (lo.val > hi.val + tol) {
            const key = `k-ci-rev:${rowLabel}:${kRaw.raw}:${lo.raw}:${hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-kappa-${findings.length + 1}`,
                detector: "psych_kappa_po_pe",
                label: `Kappa 95% CI has reversed bounds (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `κ = ${kRaw.raw} (95% CI ${lo.raw} to ${hi.raw})`,
                computed: `Lower bound (${lo.raw}) ≤ Upper bound (${hi.raw})`,
                explanation: `In this agreement table, the 95% CI lower bound (${lo.raw}) exceeds the upper bound (${hi.raw}).`,
                assumption: "Applies to low-to-high 95% confidence intervals paired with κ.",
              });
            }
          } else if (kRaw.val < lo.val - tol || kRaw.val > hi.val + tol) {
            const key = `k-ci-out:${rowLabel}:${kRaw.raw}:${lo.raw}:${hi.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `psych-kappa-${findings.length + 1}`,
                detector: "psych_kappa_po_pe",
                label: `Kappa point estimate sits outside its own 95% CI (${rowLabel})`,
                severity: "CRITICAL",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 190),
                reported: `κ = ${kRaw.raw} (95% CI ${lo.raw}–${hi.raw})`,
                computed: `Must sit in [${lo.raw}, ${hi.raw}]`,
                explanation: `Printed κ = ${kRaw.raw} lies strictly outside its own printed 95% confidence interval [${lo.raw}, ${hi.raw}].`,
                assumption: "Applies when κ and the 95% CI column evaluate the same rating pair.",
              });
            }
          } else if (hi.val > 1.005) {
            const waldSymHi = 2 * kRaw.val - lo.val;
            const waldSlack = Math.max(0.02, 2 * kRaw.halfUlp + lo.halfUlp + hi.halfUlp);
            const isUntruncatedSymWald =
              kRaw.val <= 1.005 && hi.val <= 1.25 && Math.abs(hi.val - waldSymHi) <= waldSlack;
            if (!isUntruncatedSymWald) {
              const key = `k-ci-gt1:${rowLabel}:${kRaw.raw}:${hi.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `psych-kappa-${findings.length + 1}`,
                  detector: "psych_kappa_po_pe",
                  label: `Kappa 95% CI upper bound exceeds 1.0 (${rowLabel})`,
                  severity: "HIGH",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 190),
                  reported: `κ = ${kRaw.raw} (95% CI ${lo.raw}–${hi.raw})`,
                  computed: "Upper 95% CI bound must be ≤ 1.000",
                  explanation: `Cohen's / Fleiss' κ is bounded above by 1.000, yet the printed 95% CI upper bound (${hi.raw}) exceeds 1.000 and is not consistent with an untruncated symmetric Wald interval (${waldSymHi.toFixed(3)}).`,
                  assumption: "Applies to kappa coefficients on the [−1, 1] scale (skipping exact untruncated symmetric Wald κ ± 1.96·SE up to 1.25).",
                });
              }
            }
          }
        }
      }
    }

    const poRowIdx = tbl.rows.findIndex((r) => isPoHeader(r.cells[0] ?? ""));
    const peRowIdx = tbl.rows.findIndex((r) => isPeHeader(r.cells[0] ?? ""));
    const kRowIdx = tbl.rows.findIndex((r) => isKappaHeader(r.cells[0] ?? ""));
    if (poRowIdx !== -1 && peRowIdx !== -1 && kRowIdx !== -1) {
      const poRow = tbl.rows[poRowIdx];
      const peRow = tbl.rows[peRowIdx];
      const kRow = tbl.rows[kRowIdx];
      if (poRow && peRow && kRow) {
        const poIsPct = /%|percent/i.test(poRow.cells[0] ?? "");
        const peIsPct = /%|percent/i.test(peRow.cells[0] ?? "");
        const maxC = Math.min(poRow.cells.length, peRow.cells.length, kRow.cells.length);
        for (let c = 1; c < maxC; c++) {
          const poRaw = parseLeadingNum(poRow.cells[c] ?? "");
          const peRaw = parseLeadingNum(peRow.cells[c] ?? "");
          const kRaw = parseLeadingNum(kRow.cells[c] ?? "");
          if (!poRaw || !peRaw || !kRaw) continue;
          const colLabel = (tbl.headers[c] || `Col ${c + 1}`).slice(0, 45);
          checkKappaTriple(
            colLabel,
            poRaw,
            peRaw,
            kRaw,
            poIsPct,
            peIsPct,
            `${colLabel}: Po=${poRow.cells[c]}, Pe=${peRow.cells[c]}, κ=${kRow.cells[c]}`,
            isWeighted,
          );
        }
      }
    }
  }

  const proseBlocks = norm.split(/(?<=[.!?])\s+|\n{2,}/);
  for (const blk of proseBlocks) {
    if (blk.length < 25 || blk.length > 500 || blk.includes("\t")) continue;
    if (SKIP_KAPPA_VARIANT_RE.test(blk)) continue;
    if (!/(?:kappa|κ)/i.test(blk)) continue;
    if (!/(?:observed\s+agreement|p\s*_?\s*o\s*=)/i.test(blk)) continue;
    if (!/(?:expected\s+agreement|chance\s+agreement|p\s*_?\s*e\s*=)/i.test(blk)) continue;

    const poM = blk.match(
      /(?:observed\s+agreement(?:\s+(?:was|of|between[^=:\d]{0,30}))?|\bp\s*_?\s*o)\s*(?:=|was|of|:)?\s*(\d{1,3}(?:\.\d+)?\s*%|\d?\.\d+)/i,
    );
    const peM = blk.match(
      /(?:(?:expected|chance)\s+agreement(?:\s+(?:by\s+chance|was|of))?|\bp\s*_?\s*e)\s*(?:=|was|of|:)?\s*(\d{1,3}(?:\.\d+)?\s*%|\d?\.\d+)/i,
    );
    const kM = blk.match(
      /(?:(?:cohen['’]?s?|fleiss['’]?s?|weighted|unweighted)\s+)?(?:kappa|κ)\s*(?:=|was|of|:)\s*([+-]?\d?\.\d+)/i,
    );
    if (poM?.[1] && peM?.[1] && kM?.[1]) {
      const poRaw = parseNum(poM[1]);
      const peRaw = parseNum(peM[1]);
      const kRaw = parseNum(kM[1]);
      if (poRaw && peRaw && kRaw) {
        const isWeighted = /\b(?:weighted|quadratic|linear\s+weight|qwk)\b/i.test(blk);
        checkKappaTriple(
          "prose",
          poRaw,
          peRaw,
          kRaw,
          poRaw.isPercent,
          peRaw.isPercent,
          blk.replace(/\s+/g, " ").trim(),
          isWeighted,
        );
      }
    }
  }

  return findings;
}

export function scanIccSingleAverage(text: string): AdvancedFinding[] {
  return scanIccSingleAverageImpl({ norm: normalizeText(text) });
}

export function scanIccConsistencyAgreement(text: string): AdvancedFinding[] {
  return scanIccConsistencyAgreementImpl({ norm: normalizeText(text) });
}

export function scanIccFReplay(text: string): AdvancedFinding[] {
  return scanIccFReplayImpl({ norm: normalizeText(text) });
}

export function scanKappaPoPe(text: string): AdvancedFinding[] {
  return scanKappaPoPeImpl({ norm: normalizeText(text) });
}

export function scanPsychometricsWave13Icc(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  const shared: SharedIccContext = { norm: normalizeText(text) };
  return [
    ...scanIccSingleAverageImpl(shared),
    ...scanIccConsistencyAgreementImpl(shared),
    ...scanIccFReplayImpl(shared),
    ...scanKappaPoPeImpl(shared),
  ];
}
