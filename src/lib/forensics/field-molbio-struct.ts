import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
  sd?: number;
}

interface ParsedTable {
  caption: string;
  foot: string;
  headerRows: string[][];
  mergedHeaders: string[];
  leafHeaders: string[];
  superHeaders: string[];
  rows: string[][];
}

interface Table1Pair {
  overall: NumVal;
  shell: NumVal | null;
}

const GAS_CONSTANT_KJ = 0.008314462618;
const GAS_CONSTANT_KCAL = 0.001987204259;

const SUMMARY_OR_STAT_ROW_RE =
  /^(?:mean|average|avg\.?|grand\s+mean|overall|sd|s\.d\.|std\.?\s*dev\.?|standard\s+deviation|se|s\.e\.|sem|min(?:imum)?|max(?:imum)?|median|iqr|range|total|sum|change|%\s*change|diff(?:erence)?|delta|Δ|ratio|cv|rsd|p[- ]?val(?:ue)?|f[- ]?val(?:ue)?|t[- ]?val(?:ue)?|anova|note|n\/a)\b/i;

const STAT_OR_DIFF_HEADER_RE =
  /\b(?:p[- ]?val(?:ue)?s?|q[- ]?val(?:ue)?s?|fdr|t[- ]?stat|f[- ]?stat|z[- ]?score|sd\b|se\b|sem\b|cv\b|rsd\b|diff(?:erence)?|change|fold\s+diff|ratio\s+to\s+wt|mut\s*\/\s*wt|wt\s*\/\s*mut|relative\s+to\s+wt)\b/i;

function normalizeText(text: string): string {
  return text
    .replace(/[\u00a0\u2009\u202f\u2007]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-")
    .replace(/[\u2010\u2011]/g, "-");
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && (cells[end - 1] ?? "").trim() === "") end--;
  return cells.slice(0, end);
}

function decodeSupExp(raw: string): number {
  const supMap: Record<string, string> = {
    "⁻": "-",
    "⁺": "+",
    "-": "-",
    "+": "+",
    "−": "-",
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
  };
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charAt(i);
    out += supMap[ch] ?? ch;
  }
  return Number(out);
}

function parseSciOrDec(raw: string): NumVal | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-")
    .replace(/\u00b7/g, ".")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "")
    .replace(/\s*[*†‡]+$/g, "")
    .trim();
  if (!cleaned || /^[<>≤≥~≈±]/.test(cleaned)) return null;
  if (/^\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?$/.test(cleaned)) return null;

  const sciMul = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[×xX*]\s*10\s*\^?\s*\(?\s*([+-]?\d+)\s*\)?$/,
  );
  if (sciMul?.[1] && sciMul[2]) {
    const mantStr = sciMul[1].replace(/^\+/, "");
    const exp = Number(sciMul[2]);
    const mant = Number(mantStr);
    if (!Number.isFinite(mant) || !Number.isFinite(exp) || Math.abs(exp) > 30) return null;
    const dot = mantStr.indexOf(".");
    const decimals = dot === -1 ? 0 : mantStr.length - dot - 1;
    const scale = Math.pow(10, exp);
    return {
      val: mant * scale,
      raw: cleaned,
      decimals,
      halfUlp: 0.5 * Math.pow(10, -decimals) * scale,
      isPercent: false,
    };
  }

  const sciSup = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[×xX*]\s*10([⁻⁺+-]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)$/,
  );
  if (sciSup?.[1] && sciSup[2]) {
    const mantStr = sciSup[1].replace(/^\+/, "");
    const exp = decodeSupExp(sciSup[2]);
    const mant = Number(mantStr);
    if (!Number.isFinite(mant) || !Number.isFinite(exp) || Math.abs(exp) > 30) return null;
    const dot = mantStr.indexOf(".");
    const decimals = dot === -1 ? 0 : mantStr.length - dot - 1;
    const scale = Math.pow(10, exp);
    return {
      val: mant * scale,
      raw: cleaned,
      decimals,
      halfUlp: 0.5 * Math.pow(10, -decimals) * scale,
      isPercent: false,
    };
  }

  const sciE = cleaned.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))[eE]([+-]?\d+)$/);
  if (sciE?.[1] && sciE[2]) {
    const mantStr = sciE[1].replace(/^\+/, "");
    const exp = Number(sciE[2]);
    const mant = Number(mantStr);
    if (!Number.isFinite(mant) || !Number.isFinite(exp) || Math.abs(exp) > 30) return null;
    const dot = mantStr.indexOf(".");
    const decimals = dot === -1 ? 0 : mantStr.length - dot - 1;
    const scale = Math.pow(10, exp);
    return {
      val: mant * scale,
      raw: cleaned,
      decimals,
      halfUlp: 0.5 * Math.pow(10, -decimals) * scale,
      isPercent: false,
    };
  }

  const dec = cleaned.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(%)?$/);
  if (!dec?.[1]) return null;
  const numStr = dec[1].replace(/^\+/, "");
  const val = Number(numStr);
  if (!Number.isFinite(val)) return null;
  const dot = numStr.indexOf(".");
  const decimals = dot === -1 ? 0 : numStr.length - dot - 1;
  return {
    val,
    raw: numStr + (dec[2] ? "%" : ""),
    decimals,
    halfUlp: 0.5 * Math.pow(10, -decimals),
    isPercent: Boolean(dec[2]),
  };
}

function parseLeadingNum(raw: string): NumVal | null {
  const direct = parseSciOrDec(raw);
  if (direct) return direct;
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-")
    .replace(/\u00b7/g, ".")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!cleaned || /^[<>≤≥~≈±]/.test(cleaned)) return null;
  if (/^\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?(?:\s*%|$)/.test(cleaned)) return null;

  const pmSci = cleaned.match(
    /^\(\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:±|\+\/-)\s*(\d+(?:\.\d+)?|\.\d+)\s*\)\s*[×xX*]\s*10\s*(?:\^?\s*\(?\s*([+-]?\d+)\s*\)?|([⁻⁺+-]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+))/,
  );
  if (pmSci?.[1] && pmSci[2] && (pmSci[3] || pmSci[4])) {
    const exp = pmSci[3] ? Number(pmSci[3]) : decodeSupExp(pmSci[4] ?? "");
    const meanBase = parseSciOrDec(pmSci[1]);
    const sdBase = parseSciOrDec(pmSci[2]);
    if (meanBase && sdBase && Number.isFinite(exp) && Math.abs(exp) <= 30) {
      const sc = Math.pow(10, exp);
      return {
        val: meanBase.val * sc,
        raw: cleaned,
        decimals: meanBase.decimals,
        halfUlp: meanBase.halfUlp * sc,
        isPercent: false,
        sd: sdBase.val * sc,
      };
    }
  }

  const pm = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+|\s*[×xX*]\s*10(?:\s*\^?\s*\(?\s*[+-]?\d+\s*\)?|[⁻⁺+-]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+))?)\s*(%?)\s*(?:±|\+\/-)\s*(\d+(?:\.\d+)?|\.\d+(?:[eE][+-]?\d+|\s*[×xX*]\s*10(?:\s*\^?\s*\(?\s*[+-]?\d+\s*\)?|[⁻⁺+-]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+))?)\s*(%?)/,
  );
  if (pm?.[1] && pm[3]) {
    const mVal = parseSciOrDec(`${pm[1]}${pm[2] || pm[4] ? "%" : ""}`);
    const sVal = parseSciOrDec(pm[3]);
    if (mVal) {
      if (sVal && sVal.val >= 0) {
        return { ...mVal, sd: sVal.val };
      }
      return mVal;
    }
  }

  const parenSd = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(%?)\s*\(\s*(\d+(?:\.\d+)?|\.\d+)\s*%?\s*\)/,
  );
  if (parenSd?.[1] && parenSd[3]) {
    const mVal = parseSciOrDec(`${parenSd[1]}${parenSd[2] ?? ""}`);
    const sVal = parseSciOrDec(parenSd[3]);
    if (mVal) {
      if (sVal && sVal.val >= 0) {
        return { ...mVal, sd: sVal.val };
      }
      return mVal;
    }
  }

  const withUnit = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+|\s*[×xX*]\s*10(?:\s*\^?\s*\(?\s*[+-]?\d+\s*\)?|[⁻⁺+-]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+))?)(?:\s*(%))?(?:\s*[*†‡]+)?\s*(?:kJ\b|J\b|kcal\b|cal\b|s[-−]?\^?-?1|s⁻¹|min[-−]?\^?-?1|min⁻¹|h[-−]?\^?-?1|hr[-−]?\^?-?1|M[-−]?\^?-?1|M⁻¹|mM|μM|µM|uM|nM|pM|fM|M\b|mg|μg|µg|ug|ng|pg|fg|nt\b|bp\b|mer\b|bases\b|cells|events|°?\s*C\b|K\b)/i,
  );
  if (withUnit?.[1]) {
    return parseSciOrDec(`${withUnit[1]}${withUnit[2] ?? ""}`);
  }

  return null;
}

function parseTable1Pair(raw: string): Table1Pair | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/\u00b7/g, ".")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "")
    .replace(/\s*[*†‡]+$/g, "")
    .trim();
  if (!cleaned) return null;
  const pairM = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(%?)\s*\(\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(%?)\s*\)$/,
  );
  if (pairM?.[1] && pairM[3]) {
    const ov = parseSciOrDec(`${pairM[1]}${pairM[2] ?? ""}`);
    const sh = parseSciOrDec(`${pairM[3]}${pairM[4] || pairM[2] || ""}`);
    if (ov) return { overall: ov, shell: sh };
  }
  const direct = parseSciOrDec(cleaned);
  if (direct) return { overall: direct, shell: null };
  return null;
}

function intervalGap(aLo: number, aHi: number, bLo: number, bHi: number): number {
  if (aHi < bLo) return bLo - aHi;
  if (bHi < aLo) return aLo - bHi;
  return 0;
}

function isLikelyHeaderRow(cells: string[]): boolean {
  let nonEmpty = 0;
  let numeric = 0;
  for (const c of cells) {
    const t = c.trim();
    if (!t) continue;
    nonEmpty++;
    if (
      parseLeadingNum(t) !== null ||
      /^\d+(?:\.\d+)?\s*[-–—]\s*\d+(?:\.\d+)?(?:\s*\(|$)/.test(t)
    ) {
      numeric++;
    }
  }
  return nonEmpty >= 2 && numeric / nonEmpty < 0.45;
}

function buildParsedTable(caption: string, foot: string, block: string[][]): ParsedTable | null {
  if (block.length < 2) return null;
  const headerRows: string[][] = [];
  let dataStart = 0;
  while (dataStart < Math.min(3, block.length - 1) && isLikelyHeaderRow(block[dataStart] ?? [])) {
    headerRows.push(block[dataStart] ?? []);
    dataStart++;
  }
  if (headerRows.length === 0) {
    headerRows.push(block[0] ?? []);
    dataStart = 1;
  }
  const rows = block.slice(dataStart);
  if (rows.length === 0) return null;

  const maxCols = Math.max(
    ...headerRows.map((r) => r.length),
    ...rows.map((r) => r.length),
  );
  const propagated: string[][] = headerRows.map((row) => {
    const out: string[] = [];
    let carry = "";
    for (let c = 0; c < maxCols; c++) {
      const val = (row[c] ?? "").trim();
      if (val) {
        carry = val;
        out.push(val);
      } else {
        out.push(headerRows.length > 1 ? carry : "");
      }
    }
    return out;
  });

  const mergedHeaders: string[] = [];
  const leafHeaders: string[] = [];
  const superHeaders: string[] = [];
  for (let c = 0; c < maxCols; c++) {
    const parts: string[] = [];
    let leaf = "";
    const supers: string[] = [];
    for (let r = 0; r < headerRows.length; r++) {
      const direct = (headerRows[r]?.[c] ?? "").trim();
      const val = direct || (r < headerRows.length - 1 ? (propagated[r]?.[c] ?? "") : "");
      if (val && !parts.includes(val)) parts.push(val);
      if (direct) leaf = direct;
      if (r < headerRows.length - 1 && val && !supers.includes(val)) supers.push(val);
    }
    mergedHeaders.push(parts.join(" | "));
    leafHeaders.push(leaf || parts[parts.length - 1] || "");
    superHeaders.push(supers.join(" | "));
  }

  return { caption, foot, headerRows, mergedHeaders, leafHeaders, superHeaders, rows };
}

function parseTables(text: string): ParsedTable[] {
  const lines = text.split(/\r?\n/);
  const tables: ParsedTable[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (line.includes("\t")) {
      const startIdx = i;
      const rawBlock: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").includes("\t")) {
        const cells = stripTrailingEmpty((lines[i] ?? "").split("\t").map((c) => c.trim()));
        if (cells.length >= 1) rawBlock.push(cells);
        i++;
      }
      if (rawBlock.length >= 2) {
        const caption = lines
          .slice(Math.max(0, startIdx - 5), startIdx)
          .map((l) => l.trim())
          .filter((l) => l.length > 0 && l.length < 400)
          .slice(-3)
          .join(" ");
        const foot = lines
          .slice(i, Math.min(lines.length, i + 4))
          .map((l) => l.trim())
          .filter((l) => l.length > 0 && l.length < 400)
          .join(" ");
        const built = buildParsedTable(caption, foot, rawBlock);
        if (built) tables.push(built);
      }
      continue;
    }

    if (
      line.trim().startsWith("|") &&
      line.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1] ?? "")
    ) {
      const startIdx = i;
      const rawBlock: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith("|")) {
        const cur = (lines[i] ?? "").trim();
        if (/^\|?[\s:|-]+\|[\s:|-]*$/.test(cur)) {
          i++;
          continue;
        }
        const splitCells = cur
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());
        rawBlock.push(stripTrailingEmpty(splitCells));
        i++;
      }
      if (rawBlock.length >= 2) {
        const caption = lines
          .slice(Math.max(0, startIdx - 5), startIdx)
          .map((l) => l.trim())
          .filter((l) => l.length > 0 && l.length < 400)
          .slice(-3)
          .join(" ");
        const foot = lines
          .slice(i, Math.min(lines.length, i + 4))
          .map((l) => l.trim())
          .filter((l) => l.length > 0 && l.length < 400)
          .join(" ");
        const built = buildParsedTable(caption, foot, rawBlock);
        if (built) tables.push(built);
      }
      continue;
    }

    i++;
  }
  return tables;
}

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 65);
  const end = Math.min(text.length, idx + len + 95);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

export function computeCatalyticEfficiency(kcat: number, km: number): number {
  if (!Number.isFinite(kcat) || !Number.isFinite(km) || km <= 0 || kcat < 0) return Number.NaN;
  return kcat / km;
}

export function computeChengPrusoffKi(
  ic50: number,
  substrateConc: number,
  km: number,
): number {
  if (
    !Number.isFinite(ic50) ||
    !Number.isFinite(substrateConc) ||
    !Number.isFinite(km) ||
    ic50 < 0 ||
    substrateConc < 0 ||
    km <= 0
  ) {
    return Number.NaN;
  }
  return ic50 / (1 + substrateConc / km);
}

export function computeBindingDeltaG(
  kdMolar: number,
  tempK = 298.15,
  inKcal = false,
): number {
  if (!Number.isFinite(kdMolar) || kdMolar <= 0 || !Number.isFinite(tempK) || tempK <= 0) {
    return Number.NaN;
  }
  const R = inKcal ? GAS_CONSTANT_KCAL : GAS_CONSTANT_KJ;
  return R * tempK * Math.log(kdMolar);
}

export function computeQpcrDeltaCt(ctTarget: number, ctRef: number): number {
  if (!Number.isFinite(ctTarget) || !Number.isFinite(ctRef)) return Number.NaN;
  return ctTarget - ctRef;
}

export function computeQpcrDeltaDeltaCt(
  deltaCtTreated: number,
  deltaCtControl: number,
): number {
  if (!Number.isFinite(deltaCtTreated) || !Number.isFinite(deltaCtControl)) return Number.NaN;
  return deltaCtTreated - deltaCtControl;
}

export function computeQpcrFoldChange(ddCt: number): number {
  if (!Number.isFinite(ddCt)) return Number.NaN;
  return Math.pow(2, -ddCt);
}

export function computeSpikeRecoveryPct(
  measured: number,
  spiked: number,
  baseline = 0,
): number {
  if (
    !Number.isFinite(measured) ||
    !Number.isFinite(spiked) ||
    !Number.isFinite(baseline) ||
    spiked <= 0
  ) {
    return Number.NaN;
  }
  return (100 * (measured - baseline)) / spiked;
}

export interface OligoStats {
  length: number;
  gcCount: number;
  atCount: number;
  degenerateCount: number;
  gcMinPct: number;
  gcMaxPct: number;
  gcExactPct: number;
  invalidChars: string[];
}

export function computeOligoStats(seq: string): OligoStats {
  const cleaned = seq.toUpperCase().replace(/[\s-]/g, "");
  let gcCount = 0;
  let atCount = 0;
  let degenerateCount = 0;
  let gcMin = 0;
  let gcMax = 0;
  const invalidChars: string[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned.charAt(i);
    if (ch === "G" || ch === "C") {
      gcCount++;
      gcMin++;
      gcMax++;
    } else if (ch === "A" || ch === "T" || ch === "U") {
      atCount++;
    } else if (ch === "S") {
      degenerateCount++;
      gcMin++;
      gcMax++;
    } else if (ch === "W") {
      degenerateCount++;
    } else if (
      ch === "R" ||
      ch === "Y" ||
      ch === "K" ||
      ch === "M" ||
      ch === "B" ||
      ch === "D" ||
      ch === "H" ||
      ch === "V" ||
      ch === "N" ||
      ch === "I"
    ) {
      degenerateCount++;
      gcMax++;
    } else if (/[A-Z]/.test(ch)) {
      if (!invalidChars.includes(ch)) invalidChars.push(ch);
    }
  }

  const length = gcCount + atCount + degenerateCount;
  if (length === 0) {
    return {
      length: 0,
      gcCount: 0,
      atCount: 0,
      degenerateCount: 0,
      gcMinPct: Number.NaN,
      gcMaxPct: Number.NaN,
      gcExactPct: Number.NaN,
      invalidChars,
    };
  }
  const gcMinPct = (100 * gcMin) / length;
  const gcMaxPct = (100 * gcMax) / length;
  const gcExactPct = (100 * (gcMin + gcMax)) / (2 * length);
  return {
    length,
    gcCount,
    atCount,
    degenerateCount,
    gcMinPct,
    gcMaxPct,
    gcExactPct,
    invalidChars,
  };
}

function extractHeaderPower10(header: string): number[] {
  const m = header.match(/(?:[×xX*]\s*)?10\s*\^?\s*\(?\s*([+-]?[−–—-]?\d+)\s*\)?/);
  if (m?.[1]) {
    const exp = Number(m[1].replace(/[−–—]/g, "-"));
    if (Number.isInteger(exp) && Math.abs(exp) <= 12) {
      return exp === 0 ? [1] : [Math.pow(10, exp), Math.pow(10, -exp)];
    }
  }
  const supM = header.match(/(?:[×xX*]\s*)?10([⁻⁺+-]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/);
  if (supM?.[1]) {
    const exp = decodeSupExp(supM[1]);
    if (Number.isInteger(exp) && Math.abs(exp) <= 12) {
      return exp === 0 ? [1] : [Math.pow(10, exp), Math.pow(10, -exp)];
    }
  }
  return [1];
}

function parseTimeRateToSec(text: string): number | null {
  const s = text.replace(/[−–—]/g, "-").replace(/·/g, " ");
  if (/(?:(?:^|[^A-Za-z])s\s*\^?\s*-\s*1\b|(?:^|[^A-Za-z])s⁻¹|\/\s*s\b|per\s+s(?:ec)?\b|(?:^|[^A-Za-z])sec\s*\^?\s*-\s*1\b)/i.test(s)) {
    return 1;
  }
  if (/(?:(?:^|[^A-Za-z])min\s*\^?\s*-\s*1\b|(?:^|[^A-Za-z])min⁻¹|\/\s*min\b|per\s+min\b)/i.test(s)) {
    return 1 / 60;
  }
  if (/(?:(?:^|[^A-Za-z])h(?:r)?\s*\^?\s*-\s*1\b|(?:^|[^A-Za-z])h(?:r)?⁻¹|\/\s*h(?:r)?\b|per\s+h(?:our)?\b)/i.test(s)) {
    return 1 / 3600;
  }
  return null;
}

interface ConcUnitInfo {
  dim: "molar" | "mass_vol";
  toBase: number;
}

function stripKineticSymbolPrefix(text: string): string {
  return text
    .replace(/\bk\s*_?\s*cat\s*\/\s*k\s*_?\s*m(?:\s*,?\s*app\b|\s*,\s*[A-Za-z0-9]+)?/gi, " ")
    .replace(/\bK\s*_?\s*[MmIiDd](?:\s*,?\s*app\b|\s*,\s*[A-Za-z0-9]+)?\b/g, " ")
    .replace(/\bk\s*_?\s*(?:cat|m|i|d)(?:\s*,?\s*app\b)?\b/gi, " ");
}

function parseConcUnit(text: string): ConcUnitInfo | null {
  const s = stripKineticSymbolPrefix(text)
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/μ|µ/g, "u")
    .replace(/[−–—]/g, "-");

  const molarMap: Record<string, number> = {
    f: 1e-15,
    p: 1e-12,
    n: 1e-9,
    u: 1e-6,
    m: 1e-3,
    "": 1,
  };

  const molSym = s.match(/(?:^|[\s(/[,;])(f|p|n|u|m)?M(?:\s*\^?\s*-\s*1|⁻¹)?(?:$|[\s)/\].,;])/);
  if (molSym) {
    const sc = molarMap[molSym[1] ?? ""];
    if (sc !== undefined) return { dim: "molar", toBase: sc };
  }

  const smallCapsMol = s.match(/(?:[([]\s*)(f|p|n|u|m)\s*m(?:\s*\^?\s*-\s*1|⁻¹)?(?:\s*[)\]])/);
  if (smallCapsMol) {
    const sc = molarMap[smallCapsMol[1] ?? ""];
    if (sc !== undefined) return { dim: "molar", toBase: sc };
  }

  const molPerL = s.match(/(?:^|[\s(/[,;])(f|p|n|u|m)?mol\s*(?:\/|\s+)\s*L(?:\s*\^?\s*-\s*1|⁻¹)?(?:$|[\s)/\].,;])/i);
  if (molPerL) {
    const sc = molarMap[(molPerL[1] ?? "").toLowerCase()];
    if (sc !== undefined) return { dim: "molar", toBase: sc };
  }

  const massVol = s.match(
    /(?:^|[\s(/[,;])(f|p|n|u|m)?g\s*(?:\/|\s+)\s*(u|m)?L(?:\s*\^?\s*-\s*1|⁻¹)?(?:$|[\s)/\].,;])/i,
  );
  if (massVol) {
    const numSc = molarMap[(massVol[1] ?? "").toLowerCase()];
    const denMap: Record<string, number> = { u: 1e-6, m: 1e-3, "": 1 };
    const denSc = denMap[(massVol[2] ?? "").toLowerCase()];
    if (numSc !== undefined && denSc !== undefined) {
      return { dim: "mass_vol", toBase: numSc / denSc };
    }
  }

  return null;
}

function parseEfficiencyUnit(text: string): { dim: "molar" | "mass_vol"; toPerBasePerSec: number } | null {
  const s = stripKineticSymbolPrefix(text)
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/μ|µ/g, "u")
    .replace(/[−–—]/g, "-")
    .replace(/·/g, " ");
  const timeToSec = parseTimeRateToSec(s);
  if (timeToSec === null) return null;

  const molarMap: Record<string, number> = {
    f: 1e-15,
    p: 1e-12,
    n: 1e-9,
    u: 1e-6,
    m: 1e-3,
    "": 1,
  };

  const invMol = s.match(
    /(?:^|[\s(/[,;*]|(?<=1))(f|p|n|u|m)?M\s*(?:\^?\s*-\s*1|⁻¹)|\/\s*(f|p|n|u|m)?M(?:$|[\s)/\].,;])|\/\s*\(\s*(f|p|n|u|m)?M/,
  );
  if (invMol) {
    const pref = invMol[1] ?? invMol[2] ?? invMol[3] ?? "";
    const sc = molarMap[pref];
    if (sc !== undefined) {
      return { dim: "molar", toPerBasePerSec: timeToSec / sc };
    }
  }

  const smallCapsInvMol = s.match(
    /(?:^|[\s(/[,;*]|(?<=1))(f|p|n|u|m)\s*m\s*(?:\^?\s*-\s*1|⁻¹)/,
  );
  if (smallCapsInvMol) {
    const sc = molarMap[smallCapsInvMol[1] ?? ""];
    if (sc !== undefined) {
      return { dim: "molar", toPerBasePerSec: timeToSec / sc };
    }
  }

  const invMassVol = s.match(
    /(?:(u|m)?L\s*(?:\/|\s+)\s*(f|p|n|u|m)?g\s*(?:\^?\s*-\s*1|⁻¹)|\/\s*\(\s*(f|p|n|u|m)?g\s*\/\s*(u|m)?L\s*\))/i,
  );
  if (invMassVol) {
    const denMap: Record<string, number> = { u: 1e-6, m: 1e-3, "": 1 };
    const vPref = (invMassVol[1] ?? invMassVol[4] ?? "").toLowerCase();
    const gPref = (invMassVol[2] ?? invMassVol[3] ?? "").toLowerCase();
    const vSc = denMap[vPref];
    const gSc = molarMap[gPref];
    if (vSc !== undefined && gSc !== undefined) {
      return { dim: "mass_vol", toPerBasePerSec: timeToSec / (gSc / vSc) };
    }
  }

  return null;
}

function detectEnergyUnit(text: string): "kj" | "j" | "kcal" | "cal" | "unknown" {
  const s = text.toLowerCase();
  if (/\bk\s*cal\b/.test(s)) return "kcal";
  if (/\bcal\b/.test(s)) return "cal";
  if (/\bk\s*j\b/.test(s)) return "kj";
  if (/(?:^|[\s(/])j\s*(?:\/|\s*mol|\s*·)/.test(s)) return "j";
  return "unknown";
}

function extractTemperatureK(text: string): number | null {
  const cMatch = text.match(/\b(\d{1,2}(?:\.\d+)?)\s*(?:°\s*C|℃)\b/i);
  if (cMatch?.[1]) {
    const c = Number(cMatch[1]);
    if (Number.isFinite(c) && c >= 0 && c <= 100) return c + 273.15;
  }
  const kMatch = text.match(/\b(2\d{2}(?:\.\d+)?|3\d{2}(?:\.\d+)?)\s*K\b/);
  if (kMatch?.[1]) {
    const k = Number(kMatch[1]);
    if (Number.isFinite(k) && k >= 250 && k <= 380) return k;
  }
  return null;
}

function isEffHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    /(?:k\s*_?\s*cat\s*\/\s*k\s*_?\s*m|catalytic\s+efficiency|specificity\s+constant)/i.test(h) &&
    !/\b(?:relative|fold|%)\b/i.test(h)
  );
}

function isKcatHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    !isEffHdr(h) &&
    /(?:^|[\s(|])k\s*_?\s*cat(?:\b|[\s(/])|\bturnover\s+(?:number|rate)\b/i.test(h) &&
    !/\b(?:relative|fold|vmax|v_max|%)\b/i.test(h)
  );
}

function isKmHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    !isEffHdr(h) &&
    /(?:^|[\s(|])k\s*_?\s*m(?:\b|[\s(/])|\bmichaelis\s+constant\b/i.test(h) &&
    !/\b(?:relative|fold|km\s*\/\s*k|%|distance|kilometer)\b/i.test(h)
  );
}

function isIc50Hdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    /(?:^|[\s(|])ic\s*_?\s*50(?:\b|[\s(/])/i.test(h) &&
    !/\b(?:log|pic50|p\s*ic50|ratio|fold|%)\b/i.test(h)
  );
}

function isKiHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    /(?:^|[\s(|])k\s*_?\s*i(?:\b|[\s(/])/i.test(h) &&
    !/\b(?:log|pki|p\s*ki|ki\s*67|ki-67|ratio|fold|%)\b/i.test(h)
  );
}

function isSubConcHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    /(?:\[\s*s\s*\]|\bsubstrate\s*(?:conc(?:entration)?)?\b)/i.test(h)
  );
}

function isKdHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    /(?:^|[\s(|])k\s*_?\s*d(?:\b|[\s(/])|\bdissociation\s+constant\b/i.test(h) &&
    !/\b(?:log|pkd|kda|kd\s*\/\s*|ratio|fold|off|on|k\s*d\s*a)\b/i.test(h)
  );
}

function isDgHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    /(?:^|[\s(|])(?:Δ|∆|delta\s*)\s*G(?:\s*[°º0o]|_?bind)?(?:\b|[\s(/[ ])|\bbinding\s+free\s+energy\b/i.test(h) &&
    !/(?:ΔΔ|∆∆|delta\s*delta|ddg)/i.test(h)
  );
}

export function scanMolbioEnzymeKinetics(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:kcat|k_cat|k\s*cat|km|k_m|michaelis|cheng[- ]?prusoff|ic50|ic\s*50|ki\b|k_i|kd\b|k_d|catalytic\s+efficiency|binding\s+(?:free\s+)?energy|dissociation\s+constant)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const tables = parseTables(norm);

  const checkKcatKmRow = (
    rowLabel: string,
    excerpt: string,
    kcat: NumVal,
    kcatHdr: string,
    kcatCell: string,
    km: NumVal,
    kmHdr: string,
    kmCell: string,
    eff: NumVal,
    effHdr: string,
    effCell: string,
    keyPrefix: string,
  ) => {
    if (kcat.val <= 0 || km.val <= 0 || eff.val <= 0) return;

    const kcatTime = parseTimeRateToSec(`${kcatHdr} ${kcatCell}`);
    const kmConc = parseConcUnit(`${kmHdr} ${kmCell}`);
    const effUnit = parseEfficiencyUnit(`${effHdr} ${effCell}`);

    const kcatPows = extractHeaderPower10(kcatHdr);
    const kmPows = extractHeaderPower10(kmHdr);
    const effPows = extractHeaderPower10(effHdr);

    const scaleCandidates: Array<{ factor: number; desc: string }> = [];
    if (kcatTime !== null && kmConc !== null && effUnit !== null) {
      if (kmConc.dim !== effUnit.dim) return;
      const baseFactor = kcatTime / kmConc.toBase / effUnit.toPerBasePerSec;
      for (const kp of kcatPows) {
        for (const mp of kmPows) {
          for (const ep of effPows) {
            scaleCandidates.push({
              factor: (baseFactor * kp) / (mp * ep),
              desc: "explicit unit conversion",
            });
          }
        }
      }
    } else if (kcatTime === null && kmConc === null && effUnit === null) {
      for (const kp of kcatPows) {
        for (const mp of kmPows) {
          for (const ep of effPows) {
            for (const mult of [1, 1e3, 1e6, 1e-3, 1e-6, 60, 1 / 60]) {
              scaleCandidates.push({
                factor: ((kp / (mp * ep)) * mult),
                desc: "unitless/prefix conversion",
              });
            }
          }
        }
      }
    } else {
      const tScale = kcatTime ?? 1;
      const cScale = kmConc?.toBase ?? 1;
      const eScale = effUnit?.toPerBasePerSec ?? 1;
      if (kmConc && effUnit && kmConc.dim !== effUnit.dim) return;
      const bases = [tScale / cScale / eScale];
      if (effUnit === null) bases.push(1);
      for (const base of bases) {
        for (const kp of kcatPows) {
          for (const mp of kmPows) {
            for (const ep of effPows) {
              for (const mult of [1, 1e3, 1e6, 1e-3, 1e-6, 60, 1 / 60]) {
                scaleCandidates.push({
                  factor: (base * kp * mult) / (mp * ep),
                  desc: "partial unit conversion",
                });
              }
            }
          }
        }
      }
    }

    const kLo = Math.max(1e-30, kcat.val - kcat.halfUlp);
    const kHi = kcat.val + kcat.halfUlp;
    const mLo = Math.max(1e-30, km.val - km.halfUlp);
    const mHi = km.val + km.halfUlp;
    const rLo = Math.max(0, eff.val - eff.halfUlp);
    const rHi = eff.val + eff.halfUlp;

    const hasSd =
      kcat.sd !== undefined || km.sd !== undefined || eff.sd !== undefined;
    const relSd = hasSd
      ? Math.hypot(
          (kcat.sd ?? 0) / kcat.val,
          (km.sd ?? 0) / km.val,
          (eff.sd ?? 0) / eff.val,
        )
      : 0;
    const relTol = hasSd ? Math.max(0.12, 1.5 * relSd) : 0.05;

    let bestRelGap = Infinity;
    let bestCalc = 0;
    let bestLo = 0;
    let bestHi = 0;

    for (const sc of scaleCandidates) {
      const cLo = (kLo / mHi) * sc.factor;
      const cHi = (kHi / mLo) * sc.factor;
      const cMid = (kcat.val / km.val) * sc.factor;
      const gap = intervalGap(rLo, rHi, cLo, cHi);
      const denom = Math.max(eff.val, cMid, 1e-30);
      const relGap = gap / denom;
      if (relGap < bestRelGap) {
        bestRelGap = relGap;
        bestCalc = cMid;
        bestLo = cLo;
        bestHi = cHi;
      }
    }

    if (bestRelGap > relTol) {
      const ratioErr = Math.max(eff.val / Math.max(bestCalc, 1e-30), bestCalc / Math.max(eff.val, 1e-30));
      pushFinding(`${keyPrefix}:${kcat.raw}:${km.raw}:${eff.raw}`, {
        id: `molbio-kcat-km-${findings.length + 1}`,
        detector: "molbio_enzyme_kinetics",
        label: `Catalytic efficiency kcat/Km contradicts reported kcat and Km (${rowLabel})`,
        severity: ratioErr >= 1.5 ? "CRITICAL" : "HIGH",
        excerpt: excerpt.slice(0, 220),
        reported: `kcat = ${kcat.raw}, Km = ${km.raw}, kcat/Km = ${eff.raw}`,
        computed: `kcat / Km = ${bestCalc.toPrecision(4)} (rounding band [${bestLo.toPrecision(4)}, ${bestHi.toPrecision(4)}])`,
        explanation: `From kcat = ${kcat.raw} and Km = ${km.raw}, Michaelis-Menten catalytic efficiency kcat/Km is ${bestCalc.toPrecision(4)} in the reported units, contradicting ${eff.raw} by ${(bestRelGap * 100).toFixed(1)}% beyond ±0.5 ULP rounding.`,
        assumption:
          "Applies when kcat, Km, and kcat/Km correspond to the same enzyme/substrate kinetic measurement and stated unit scales.",
      });
    }
  };

  const checkChengPrusoffRow = (
    rowLabel: string,
    excerpt: string,
    ic50: NumVal,
    ic50Unit: ConcUnitInfo,
    ki: NumVal,
    kiUnit: ConcUnitInfo,
    sub: NumVal,
    subUnit: ConcUnitInfo,
    km: NumVal,
    kmUnit: ConcUnitInfo,
    keyPrefix: string,
  ) => {
    if (ic50Unit.dim !== kiUnit.dim || subUnit.dim !== kmUnit.dim) return;
    if (ic50.val <= 0 || ki.val <= 0 || sub.val < 0 || km.val <= 0) return;

    const icLo = Math.max(1e-30, (ic50.val - ic50.halfUlp) * ic50Unit.toBase);
    const icHi = (ic50.val + ic50.halfUlp) * ic50Unit.toBase;
    const sLo = Math.max(0, (sub.val - sub.halfUlp) * subUnit.toBase);
    const sHi = (sub.val + sub.halfUlp) * subUnit.toBase;
    const mLo = Math.max(1e-30, (km.val - km.halfUlp) * kmUnit.toBase);
    const mHi = (km.val + km.halfUlp) * kmUnit.toBase;

    const kiCalcLo = computeChengPrusoffKi(icLo, sHi, mLo) / kiUnit.toBase;
    const kiCalcHi = computeChengPrusoffKi(icHi, sLo, mHi) / kiUnit.toBase;
    const kiCalcMid =
      computeChengPrusoffKi(ic50.val * ic50Unit.toBase, sub.val * subUnit.toBase, km.val * kmUnit.toBase) /
      kiUnit.toBase;

    const rLo = Math.max(0, ki.val - ki.halfUlp);
    const rHi = ki.val + ki.halfUlp;
    const gap = intervalGap(rLo, rHi, kiCalcLo, kiCalcHi);
    const hasSd = ic50.sd !== undefined || ki.sd !== undefined || km.sd !== undefined;
    const relTol = hasSd ? 0.18 : 0.08;
    const relGap = gap / Math.max(ki.val, kiCalcMid, 1e-30);

    if (relGap > relTol) {
      const ratioErr = Math.max(ki.val / Math.max(kiCalcMid, 1e-30), kiCalcMid / Math.max(ki.val, 1e-30));
      pushFinding(`${keyPrefix}:cp:${ic50.raw}:${ki.raw}`, {
        id: `molbio-cheng-prusoff-${findings.length + 1}`,
        detector: "molbio_enzyme_kinetics",
        label: `Competitive inhibition Ki contradicts Cheng-Prusoff relation (${rowLabel})`,
        severity: ratioErr >= 1.5 || ki.val * kiUnit.toBase > ic50.val * ic50Unit.toBase * 1.05 ? "CRITICAL" : "HIGH",
        excerpt: excerpt.slice(0, 220),
        reported: `IC50 = ${ic50.raw}, [S] = ${sub.raw}, Km = ${km.raw}, Ki = ${ki.raw}`,
        computed: `Cheng-Prusoff Ki = IC50 / (1 + [S]/Km) = ${kiCalcMid.toPrecision(4)} (band [${kiCalcLo.toPrecision(4)}, ${kiCalcHi.toPrecision(4)}])`,
        explanation: `Under competitive inhibition, Cheng-Prusoff Ki = IC50 / (1 + [S]/Km) equals ${kiCalcMid.toPrecision(4)}, contradicting reported Ki = ${ki.raw} by ${(relGap * 100).toFixed(1)}%.`,
        assumption:
          "Applies to classic reversible competitive inhibition where IC50, [S], Km, and Ki are reported on the same assay.",
      });
    }
  };

  const checkBindingDgRow = (
    rowLabel: string,
    excerpt: string,
    kd: NumVal,
    kdUnit: ConcUnitInfo,
    dg: NumVal,
    dgUnit: "kj" | "j" | "kcal" | "cal" | "unknown",
    statedTempK: number | null,
    keyPrefix: string,
  ) => {
    if (kdUnit.dim !== "molar" || kd.val <= 0) return;
    const kdLoM = Math.max(1e-30, (kd.val - kd.halfUlp) * kdUnit.toBase);
    const kdHiM = (kd.val + kd.halfUlp) * kdUnit.toBase;
    const kdMidM = kd.val * kdUnit.toBase;

    const tLo = statedTempK !== null ? statedTempK - 0.5 : 277.15;
    const tHi = statedTempK !== null ? statedTempK + 0.5 : 310.15;
    const tMid = statedTempK ?? 298.15;

    const unitsToCheck: Array<{ name: string; R: number; absTol: number }> =
      dgUnit === "kj"
        ? [{ name: "kJ/mol", R: GAS_CONSTANT_KJ, absTol: 1.2 }]
        : dgUnit === "j"
          ? [{ name: "J/mol", R: GAS_CONSTANT_KJ * 1000, absTol: 1200 }]
          : dgUnit === "kcal"
            ? [{ name: "kcal/mol", R: GAS_CONSTANT_KCAL, absTol: 0.35 }]
            : dgUnit === "cal"
              ? [{ name: "cal/mol", R: GAS_CONSTANT_KCAL * 1000, absTol: 350 }]
              : [
                  { name: "kJ/mol", R: GAS_CONSTANT_KJ, absTol: 1.2 },
                  { name: "kcal/mol", R: GAS_CONSTANT_KCAL, absTol: 0.35 },
                ];

    let bestGap = Infinity;
    let bestRelGap = Infinity;
    let bestMid = 0;
    let bestUnitName = unitsToCheck[0]?.name ?? "kJ/mol";
    let bestAbsTol = unitsToCheck[0]?.absTol ?? 1.2;

    for (const u of unitsToCheck) {
      const vals = [
        u.R * tLo * Math.log(kdLoM),
        u.R * tLo * Math.log(kdHiM),
        u.R * tHi * Math.log(kdLoM),
        u.R * tHi * Math.log(kdHiM),
      ];
      const cLo = Math.min(...vals);
      const cHi = Math.max(...vals);
      const cMid = u.R * tMid * Math.log(kdMidM);
      const gap = intervalGap(dg.val - dg.halfUlp, dg.val + dg.halfUlp, cLo, cHi);
      const relGap = gap / Math.max(Math.abs(dg.val), Math.abs(cMid), 1);
      if (relGap < bestRelGap) {
        bestRelGap = relGap;
        bestGap = gap;
        bestMid = cMid;
        bestUnitName = u.name;
        bestAbsTol = u.absTol;
      }
    }

    const signFlip = Math.sign(dg.val) !== Math.sign(bestMid) && Math.abs(bestMid) > bestAbsTol;
    const altUnitHint = (() => {
      if (dgUnit === "kj") {
        const asKcal = GAS_CONSTANT_KCAL * tMid * Math.log(kdMidM);
        if (Math.abs(dg.val - asKcal) <= Math.max(0.5, 0.08 * Math.abs(asKcal))) {
          return ` Note: reported ${dg.raw} matches ΔG° in kcal/mol (${asKcal.toFixed(2)} kcal/mol) rather than kJ/mol.`;
        }
      } else if (dgUnit === "kcal") {
        const asKj = GAS_CONSTANT_KJ * tMid * Math.log(kdMidM);
        if (Math.abs(dg.val - asKj) <= Math.max(1.5, 0.08 * Math.abs(asKj))) {
          return ` Note: reported ${dg.raw} matches ΔG° in kJ/mol (${asKj.toFixed(2)} kJ/mol) rather than kcal/mol.`;
        }
      }
      return "";
    })();

    const tol = Math.max(bestAbsTol, (dg.sd !== undefined ? 0.12 : 0.06) * Math.abs(bestMid));
    if (bestGap > tol || signFlip) {
      pushFinding(`${keyPrefix}:dg:${kd.raw}:${dg.raw}`, {
        id: `molbio-binding-dg-${findings.length + 1}`,
        detector: "molbio_enzyme_kinetics",
        label: signFlip
          ? `Binding free energy ΔG° has impossible sign for reported Kd (${rowLabel})`
          : `Binding free energy ΔG° contradicts RT ln(Kd) (${rowLabel})`,
        severity: signFlip || bestRelGap > 0.25 ? "CRITICAL" : "HIGH",
        excerpt: excerpt.slice(0, 220),
        reported: `Kd = ${kd.raw}, ΔG° = ${dg.raw} (${bestUnitName})`,
        computed: `ΔG° = R·T·ln(Kd) = ${bestMid.toFixed(2)} ${bestUnitName} at T = ${tMid.toFixed(2)} K`,
        explanation: `From ΔG° = R·T·ln(Kd) with Kd = ${kd.raw} (${kdMidM.toExponential(2)} M) at T = ${tMid.toFixed(2)} K, binding free energy is ${bestMid.toFixed(2)} ${bestUnitName}, contradicting reported ${dg.raw}.${altUnitHint}`,
        assumption:
          "Applies to equilibrium binding measurements (e.g., ITC, SPR, BLI, fluorescence) where ΔG° is derived from the reported dissociation constant Kd.",
      });
    }
  };

  for (let tIdx = 0; tIdx < tables.length; tIdx++) {
    const tbl = tables[tIdx];
    if (!tbl) continue;
    const tblCtx = `${tbl.caption} ${tbl.mergedHeaders.join(" ")} ${tbl.foot}`;
    const hdrs = tbl.mergedHeaders;
    const leafs = tbl.leafHeaders;

    const kcatCols: number[] = [];
    const kmCols: number[] = [];
    const effCols: number[] = [];
    const ic50Cols: number[] = [];
    const kiCols: number[] = [];
    const subCols: number[] = [];
    const kdCols: number[] = [];
    const dgCols: number[] = [];

    for (let c = 0; c < hdrs.length; c++) {
      const h = hdrs[c] ?? "";
      const l = leafs[c] ?? "";
      if (isEffHdr(l) || isEffHdr(h)) effCols.push(c);
      else if (isKcatHdr(l) || isKcatHdr(h)) kcatCols.push(c);
      else if (isKmHdr(l) || isKmHdr(h)) kmCols.push(c);
      if (isIc50Hdr(l) || isIc50Hdr(h)) ic50Cols.push(c);
      if (isKiHdr(l) || isKiHdr(h)) kiCols.push(c);
      if (isSubConcHdr(l) || isSubConcHdr(h)) subCols.push(c);
      if (isKdHdr(l) || isKdHdr(h)) kdCols.push(c);
      if (isDgHdr(l) || isDgHdr(h)) dgCols.push(c);
    }

    if (kcatCols.length > 0 && kmCols.length > 0 && effCols.length > 0) {
      const kCol = kcatCols[0] ?? -1;
      const mCol = kmCols[0] ?? -1;
      const eCol = effCols[0] ?? -1;
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const label = (row[0] ?? "").trim() || `Row ${r + 1}`;
        if (SUMMARY_OR_STAT_ROW_RE.test(label)) continue;
        const kNum = parseLeadingNum(row[kCol] ?? "");
        const mNum = parseLeadingNum(row[mCol] ?? "");
        const eNum = parseLeadingNum(row[eCol] ?? "");
        if (!kNum || !mNum || !eNum) continue;
        checkKcatKmRow(
          label,
          row.join(" | "),
          kNum,
          hdrs[kCol] ?? "",
          row[kCol] ?? "",
          mNum,
          hdrs[mCol] ?? "",
          row[mCol] ?? "",
          eNum,
          hdrs[eCol] ?? "",
          row[eCol] ?? "",
          `kcat-col:${tIdx}:${r}`,
        );
      }
    }

    const nonCompetitiveCtx =
      /\b(?:non[- ]?competitive|uncompetitive|mixed\s+(?:type\s+)?inhibition|tight[- ]?binding|morrison|slow[- ]?binding|irreversible|covalent|allosteric)\b/i.test(
        tblCtx,
      );
    const competitiveCtx =
      /\b(?:competitive|cheng[- ]?prusoff)\b/i.test(tblCtx) ||
      (ic50Cols.length > 0 && kiCols.length > 0 && subCols.length > 0 && kmCols.length > 0);

    if (!nonCompetitiveCtx && competitiveCtx && ic50Cols.length > 0 && kiCols.length > 0) {
      const icCol = ic50Cols[0] ?? -1;
      const kiCol = kiCols[0] ?? -1;
      const sCol = subCols[0] ?? -1;
      const mCol = kmCols[0] ?? -1;

      const capSubM = tblCtx.match(
        /(?:\[\s*S\s*\]|substrate(?:\s+concentration)?)\s*(?:=|was|of|:)\s*(\d+(?:\.\d+)?)\s*(fM|pM|nM|μM|µM|uM|mM|M|mg\/mL|μg\/mL|µg\/mL|ug\/mL)/i,
      );
      const capKmM = tblCtx.match(
        /\bK\s*_?\s*m\s*(?:=|was|of|:)\s*(\d+(?:\.\d+)?)\s*(fM|pM|nM|μM|µM|uM|mM|M|mg\/mL|μg\/mL|µg\/mL|ug\/mL)/i,
      );
      const capSubNum = capSubM?.[1] ? parseSciOrDec(capSubM[1]) : null;
      const capSubUnit = capSubM?.[2] ? parseConcUnit(capSubM[2]) : null;
      const capKmNum = capKmM?.[1] ? parseSciOrDec(capKmM[1]) : null;
      const capKmUnit = capKmM?.[2] ? parseConcUnit(capKmM[2]) : null;

      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const label = (row[0] ?? "").trim() || `Row ${r + 1}`;
        if (SUMMARY_OR_STAT_ROW_RE.test(label)) continue;
        if (/\b(?:non[- ]?competitive|uncompetitive|mixed)\b/i.test(row.join(" "))) continue;
        const icNum = parseLeadingNum(row[icCol] ?? "");
        const kiNum = parseLeadingNum(row[kiCol] ?? "");
        const sNum = sCol >= 0 ? parseLeadingNum(row[sCol] ?? "") : capSubNum;
        const mNum = mCol >= 0 ? parseLeadingNum(row[mCol] ?? "") : capKmNum;
        if (!icNum || !kiNum || !sNum || !mNum) continue;

        const icUnit = parseConcUnit(`${hdrs[icCol] ?? ""} ${row[icCol] ?? ""}`) ?? { dim: "molar", toBase: 1e-6 };
        const kiUnit = parseConcUnit(`${hdrs[kiCol] ?? ""} ${row[kiCol] ?? ""}`) ?? icUnit;
        const sUnit =
          (sCol >= 0 ? parseConcUnit(`${hdrs[sCol] ?? ""} ${row[sCol] ?? ""}`) : capSubUnit) ??
          { dim: "molar", toBase: 1e-6 };
        const mUnit =
          (mCol >= 0 ? parseConcUnit(`${hdrs[mCol] ?? ""} ${row[mCol] ?? ""}`) : capKmUnit) ?? sUnit;

        checkChengPrusoffRow(
          label,
          row.join(" | "),
          icNum,
          icUnit,
          kiNum,
          kiUnit,
          sNum,
          sUnit,
          mNum,
          mUnit,
          `cp-col:${tIdx}:${r}`,
        );
      }
    }

    const dockingCtx =
      /\b(?:docking|autodock|vina|glide|mm[- ]?gbsa|mm[- ]?pbsa|in\s+silico|docking\s+score|scoring\s+function|predicted\s+binding|calculated\s+binding|molecular\s+dynamics)\b/i.test(
        tblCtx,
      );
    if (!dockingCtx && kdCols.length > 0 && dgCols.length > 0) {
      const kdCol = kdCols[0] ?? -1;
      const dgCol = dgCols[0] ?? -1;
      const tempCol = hdrs.findIndex((h) => /\b(?:temp(?:erature)?|^T\s*\([KC°]\))\b/i.test(h));
      const capTempK = extractTemperatureK(tblCtx);
      const dgUnit = detectEnergyUnit(`${hdrs[dgCol] ?? ""} ${tbl.caption}`);
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const label = (row[0] ?? "").trim() || `Row ${r + 1}`;
        if (SUMMARY_OR_STAT_ROW_RE.test(label)) continue;
        const kdNum = parseLeadingNum(row[kdCol] ?? "");
        const dgNum = parseLeadingNum(row[dgCol] ?? "");
        if (!kdNum || !dgNum) continue;
        const kdUnit = parseConcUnit(`${hdrs[kdCol] ?? ""} ${row[kdCol] ?? ""}`);
        if (!kdUnit) continue;
        const rowTempK =
          tempCol >= 0 ? extractTemperatureK(`${row[tempCol] ?? ""} ${hdrs[tempCol] ?? ""}`) : null;
        const rowDgUnit = detectEnergyUnit(row[dgCol] ?? "");
        checkBindingDgRow(
          label,
          row.join(" | "),
          kdNum,
          kdUnit,
          dgNum,
          rowDgUnit !== "unknown" ? rowDgUnit : dgUnit,
          rowTempK ?? capTempK,
          `dg-col:${tIdx}:${r}`,
        );
      }
    }

    let kcatRow: string[] | null = null;
    let kmRow: string[] | null = null;
    let effRow: string[] | null = null;
    for (const row of tbl.rows) {
      const lbl = (row[0] ?? "").trim();
      if (isEffHdr(lbl)) effRow = row;
      else if (isKcatHdr(lbl)) kcatRow = row;
      else if (isKmHdr(lbl)) kmRow = row;
    }
    if (kcatRow && kmRow && effRow) {
      const maxC = Math.min(kcatRow.length, kmRow.length, effRow.length);
      for (let c = 1; c < maxC; c++) {
        const colLbl = hdrs[c] || `Col ${c}`;
        if (STAT_OR_DIFF_HEADER_RE.test(colLbl)) continue;
        const kNum = parseLeadingNum(kcatRow[c] ?? "");
        const mNum = parseLeadingNum(kmRow[c] ?? "");
        const eNum = parseLeadingNum(effRow[c] ?? "");
        if (!kNum || !mNum || !eNum) continue;
        checkKcatKmRow(
          colLbl,
          `${kcatRow[0]}: ${kcatRow[c]} | ${kmRow[0]}: ${kmRow[c]} | ${effRow[0]}: ${effRow[c]}`,
          kNum,
          kcatRow[0] ?? "",
          kcatRow[c] ?? "",
          mNum,
          kmRow[0] ?? "",
          kmRow[c] ?? "",
          eNum,
          effRow[0] ?? "",
          effRow[c] ?? "",
          `kcat-row:${tIdx}:${c}`,
        );
      }
    }
  }

  return findings;
}

const PFAFFL_GUARD_RE =
  /\b(?:pfaffl|efficiency[- ]?corrected|efficiency[- ]?adjusted|primer\s+efficiency|amplification\s+efficiency|linregpcr|rest\s*2009|standard\s+curve\s+method|absolute\s+quantification|copy\s+number)\b/i;

function isTargetCtHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    !/Δ|∆|delta|dd/i.test(h) &&
    /\b(?:ct|cq)\s*(?:target|gene|goi|of\s+interest|test)\b|\btarget\s*(?:ct|cq)\b/i.test(h)
  );
}

function isRefCtHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    !/Δ|∆|delta|dd/i.test(h) &&
    /\b(?:ct|cq)\s*(?:ref(?:erence)?|hk|housekeeping|endogenous|internal|control\s+gene|gapdh|actb|β-?actin|beta-?actin|18s|rpl|hprt|tbp)\b|\b(?:ref(?:erence)?|housekeeping|gapdh|actb|β-?actin|18s)\s*(?:ct|cq)\b/i.test(
      h,
    )
  );
}

function isDeltaCtHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    !/(?:ΔΔ|∆∆|dd|delta\s*delta|2\s*\^|2[-−]|fold|log)/i.test(h) &&
    /(?:^|[\s(|])(?:Δ|∆|delta\s*|d)\s*(?:ct|cq)(?:\b|[\s(/])/i.test(h)
  );
}

function isDeltaDeltaCtHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    !/(?:2\s*\^|2[-−]|fold|log|relative\s+expression)/i.test(h) &&
    /(?:^|[\s(|])(?:ΔΔ|∆∆|delta\s*delta\s*|dd)\s*(?:ct|cq)(?:\b|[\s(/])/i.test(h)
  );
}

function isLog2FcHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    /\blog\s*_?\s*2\s*\(?\s*(?:fc|fold[- ]?change|rq|expression)\b/i.test(h)
  );
}

function isLinearFcHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    !isLog2FcHdr(h) &&
    !/\b(?:log\s*2|log\s*10|ln\b|2\s*\^?\s*\(?\s*-?\s*(?:Δ|∆|d)(?:ct|cq)\b(?!\s*(?:Δ|∆)))/i.test(h) &&
    /(?:2\s*\^?\s*\(?\s*[−-]?\s*(?:ΔΔ|∆∆|dd)\s*(?:ct|cq)\)?|\bfold[- ]?change\b|\brq\b|\brelative\s+(?:expression|quantification|mrna|fold)\b)/i.test(
      h,
    )
  );
}

export function scanMolbioQpcrFoldChange(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:qpcr|rt[- ]?qpcr|rt[- ]?pcr|ct\b|cq\b|Δct|∆ct|ddct|ΔΔct|∆∆ct|2[-−^]\s*ΔΔ|livak|schmittgen|fold[- ]?change|housekeeping)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const tables = parseTables(norm);

  for (let tIdx = 0; tIdx < tables.length; tIdx++) {
    const tbl = tables[tIdx];
    if (!tbl) continue;
    const tblCtx = `${tbl.caption} ${tbl.mergedHeaders.join(" ")} ${tbl.foot}`;
    const isPfaffl = PFAFFL_GUARD_RE.test(tblCtx);
    const hdrs = tbl.mergedHeaders;
    const leafs = tbl.leafHeaders;

    const ctTgtCol = hdrs.findIndex((h, idx) => isTargetCtHdr(leafs[idx] ?? "") || isTargetCtHdr(h));
    const ctRefCol = hdrs.findIndex((h, idx) => isRefCtHdr(leafs[idx] ?? "") || isRefCtHdr(h));
    const dctCol = hdrs.findIndex((h, idx) => isDeltaCtHdr(leafs[idx] ?? "") || isDeltaCtHdr(h));
    const ddctCol = hdrs.findIndex((h, idx) => isDeltaDeltaCtHdr(leafs[idx] ?? "") || isDeltaDeltaCtHdr(h));
    const log2FcCol = hdrs.findIndex((h, idx) => isLog2FcHdr(leafs[idx] ?? "") || isLog2FcHdr(h));
    const fcCol = hdrs.findIndex((h, idx) => isLinearFcHdr(leafs[idx] ?? "") || isLinearFcHdr(h));

    if (ctTgtCol >= 0 && ctRefCol >= 0 && dctCol >= 0) {
      let stdMatchCount = 0;
      let revMatchCount = 0;
      const dctRows: Array<{ r: number; row: string[]; label: string; t: NumVal; ref: NumVal; d: NumVal }> = [];
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const label = (row[0] ?? "").trim() || `Row ${r + 1}`;
        if (SUMMARY_OR_STAT_ROW_RE.test(label)) continue;
        const t = parseLeadingNum(row[ctTgtCol] ?? "");
        const ref = parseLeadingNum(row[ctRefCol] ?? "");
        const d = parseLeadingNum(row[dctCol] ?? "");
        if (!t || !ref || !d) continue;
        dctRows.push({ r, row, label, t, ref, d });
        const tol = t.halfUlp + ref.halfUlp + d.halfUlp + 0.05;
        if (Math.abs(d.val - (t.val - ref.val)) <= tol) stdMatchCount++;
        if (Math.abs(d.val - (ref.val - t.val)) <= tol) revMatchCount++;
      }
      const reversedConvention = revMatchCount >= 2 && stdMatchCount === 0;
      for (const item of dctRows) {
        const exp = reversedConvention ? item.ref.val - item.t.val : item.t.val - item.ref.val;
        const ulpSum = item.t.halfUlp + item.ref.halfUlp + item.d.halfUlp;
        const gap = Math.abs(item.d.val - exp) - ulpSum;
        if (gap > 0.08) {
          pushFinding(`qpcr-dct:${tIdx}:${item.r}`, {
            id: `molbio-qpcr-dct-${findings.length + 1}`,
            detector: "molbio_qpcr_fold_change",
            label: `RT-qPCR ΔCt contradicts Ct(target) − Ct(ref) (${item.label})`,
            severity: gap > 0.5 ? "CRITICAL" : "HIGH",
            excerpt: item.row.join(" | ").slice(0, 220),
            reported: `Ct(target) = ${item.t.raw}, Ct(ref) = ${item.ref.raw}, ΔCt = ${item.d.raw}`,
            computed: `ΔCt = ${exp.toFixed(Math.max(item.d.decimals, 2))} (±${ulpSum.toFixed(3)} rounding)`,
            explanation: `Subtracting reference Ct (${item.ref.raw}) from target Ct (${item.t.raw}) yields ΔCt = ${exp.toFixed(3)}, contradicting reported ΔCt = ${item.d.raw} beyond ±0.5 ULP rounding.`,
            assumption: "Standard RT-qPCR ΔCt = Ct(target) − Ct(reference) on matched samples.",
            proof: buildVerifiedProof("difference", [item.t.val, item.ref.val], item.d.raw),
          });
        }
      }
    }

    if (dctCol >= 0 && ddctCol >= 0) {
      let ctrlDct: NumVal | null = null;
      for (const row of tbl.rows) {
        const label = (row[0] ?? "").trim();
        const dd = parseLeadingNum(row[ddctCol] ?? "");
        const d = parseLeadingNum(row[dctCol] ?? "");
        if (!d) continue;
        if (
          (/\b(?:control|ctrl|untreated|vehicle|mock|wild[- ]?type|wt|baseline|calibrator|normal|healthy|sham)\b/i.test(
            label,
          ) &&
            dd &&
            Math.abs(dd.val) <= 0.01) ||
          (dd && Math.abs(dd.val) === 0 && ctrlDct === null)
        ) {
          ctrlDct = d;
          break;
        }
      }

      if (ctrlDct) {
        let stdCnt = 0;
        let revCnt = 0;
        const candidates: Array<{ r: number; row: string[]; label: string; d: NumVal; dd: NumVal }> = [];
        for (let r = 0; r < tbl.rows.length; r++) {
          const row = tbl.rows[r] ?? [];
          const label = (row[0] ?? "").trim() || `Row ${r + 1}`;
          if (SUMMARY_OR_STAT_ROW_RE.test(label)) continue;
          const d = parseLeadingNum(row[dctCol] ?? "");
          const dd = parseLeadingNum(row[ddctCol] ?? "");
          if (!d || !dd) continue;
          candidates.push({ r, row, label, d, dd });
          const tol = d.halfUlp + ctrlDct.halfUlp + dd.halfUlp + 0.05;
          if (Math.abs(dd.val - (d.val - ctrlDct.val)) <= tol) stdCnt++;
          if (Math.abs(dd.val - (ctrlDct.val - d.val)) <= tol) revCnt++;
        }
        const useRev = revCnt >= 2 && stdCnt <= 1;
        for (const item of candidates) {
          const exp = useRev ? ctrlDct.val - item.d.val : item.d.val - ctrlDct.val;
          const ulpSum = item.d.halfUlp + ctrlDct.halfUlp + item.dd.halfUlp;
          const gap = Math.abs(item.dd.val - exp) - ulpSum;
          if (gap > 0.08) {
            pushFinding(`qpcr-ddct:${tIdx}:${item.r}`, {
              id: `molbio-qpcr-ddct-${findings.length + 1}`,
              detector: "molbio_qpcr_fold_change",
              label: `RT-qPCR ΔΔCt contradicts ΔCt(treated) − ΔCt(control) (${item.label})`,
              severity: gap > 0.5 ? "CRITICAL" : "HIGH",
              excerpt: item.row.join(" | ").slice(0, 220),
              reported: `ΔCt(control) = ${ctrlDct.raw}, ΔCt = ${item.d.raw}, ΔΔCt = ${item.dd.raw}`,
              computed: `ΔΔCt = ${exp.toFixed(Math.max(item.dd.decimals, 2))}`,
              explanation: `From calibrator ΔCt(control) = ${ctrlDct.raw} and condition ΔCt = ${item.d.raw}, ΔΔCt = ${exp.toFixed(3)}, contradicting reported ΔΔCt = ${item.dd.raw} beyond ±0.5 ULP rounding.`,
              assumption: "Applies when all rows are calibrated against the control row with ΔΔCt = 0.",
            });
          }
        }
      }
    }

    if (!isPfaffl && ddctCol >= 0 && fcCol >= 0) {
      const fcHdr = hdrs[fcCol] ?? "";
      const explicitNegExp = /2\s*\^?\s*\(?\s*[−-]\s*(?:ΔΔ|∆∆|dd)\s*(?:ct|cq)/i.test(fcHdr);
      const fcRows: Array<{ r: number; row: string[]; label: string; dd: NumVal; fc: NumVal }> = [];
      let negExpMatches = 0;
      let posExpMatches = 0;
      let nonZeroCount = 0;
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const label = (row[0] ?? "").trim() || `Row ${r + 1}`;
        if (SUMMARY_OR_STAT_ROW_RE.test(label)) continue;
        const dd = parseLeadingNum(row[ddctCol] ?? "");
        const fc = parseLeadingNum(row[fcCol] ?? "");
        if (!dd || !fc) continue;
        fcRows.push({ r, row, label, dd, fc });
        if (Math.abs(dd.val) > 0.2) {
          nonZeroCount++;
          const negFc = Math.pow(2, -dd.val);
          const posFc = Math.pow(2, dd.val);
          if (Math.abs(fc.val - negFc) / Math.max(negFc, 1e-9) <= 0.1) negExpMatches++;
          if (Math.abs(fc.val - posFc) / Math.max(posFc, 1e-9) <= 0.1) posExpMatches++;
        }
      }
      const consistentPosSign = !explicitNegExp && nonZeroCount >= 2 && posExpMatches === nonZeroCount && negExpMatches === 0;

      for (const item of fcRows) {
        if (Math.abs(item.dd.val) > 30) continue;
        const ddLo = item.dd.val - item.dd.halfUlp;
        const ddHi = item.dd.val + item.dd.halfUlp;
        const expLo = consistentPosSign ? Math.pow(2, ddLo) : Math.pow(2, -ddHi);
        const expHi = consistentPosSign ? Math.pow(2, ddHi) : Math.pow(2, -ddLo);
        const expMid = consistentPosSign ? Math.pow(2, item.dd.val) : Math.pow(2, -item.dd.val);

        if (item.fc.val < -1) {
          const signedEquiv = -1 / item.fc.val;
          if (
            signedEquiv >= expLo * 0.94 &&
            signedEquiv <= expHi * 1.06
          ) {
            continue;
          }
        }

        const hasSd = item.dd.sd !== undefined || item.fc.sd !== undefined;
        const jensenUpper =
          item.dd.sd !== undefined
            ? expHi * Math.min(2.5, Math.exp(Math.pow(item.dd.sd * Math.LN2, 2)))
            : expHi * (hasSd ? 1.15 : 1.04);
        const lowerBound = expLo * (hasSd ? 0.92 : 0.96);

        const rLo = item.fc.val - item.fc.halfUlp;
        const rHi = item.fc.val + item.fc.halfUlp;
        const gap = intervalGap(rLo, rHi, lowerBound, jensenUpper);
        const relGap = gap / Math.max(Math.abs(item.fc.val), expMid, 0.05);

        if (gap > 0.02 && relGap > 0.04) {
          const isSignFlip =
            Math.abs(item.dd.val) > 0.3 &&
            Math.abs(item.fc.val - Math.pow(2, item.dd.val)) / Math.max(Math.pow(2, item.dd.val), 1e-9) < 0.08;
          pushFinding(`qpcr-fc:${tIdx}:${item.r}`, {
            id: `molbio-qpcr-fc-${findings.length + 1}`,
            detector: "molbio_qpcr_fold_change",
            label: isSignFlip
              ? `RT-qPCR fold change uses 2^(+ΔΔCt) instead of 2^(−ΔΔCt) (${item.label})`
              : `RT-qPCR fold change contradicts 2^(−ΔΔCt) (${item.label})`,
            severity: isSignFlip || relGap > 0.25 ? "CRITICAL" : "HIGH",
            excerpt: item.row.join(" | ").slice(0, 220),
            reported: `ΔΔCt = ${item.dd.raw}, Fold change = ${item.fc.raw}`,
            computed: `2^(−ΔΔCt) = ${expMid.toPrecision(4)} (rounding band [${expLo.toPrecision(4)}, ${expHi.toPrecision(4)}])`,
            explanation: `By the Livak-Schmittgen 2^(−ΔΔCt) formula, ΔΔCt = ${item.dd.raw} corresponds to fold change ${expMid.toPrecision(4)}, contradicting reported ${item.fc.raw}.`,
            assumption:
              "Applies to standard 100%-efficiency Livak-Schmittgen 2^(−ΔΔCt) fold-change tables (non-Pfaffl, linear scale).",
          });
        }
      }
    }

    if (!isPfaffl && ddctCol >= 0 && log2FcCol >= 0) {
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const label = (row[0] ?? "").trim() || `Row ${r + 1}`;
        if (SUMMARY_OR_STAT_ROW_RE.test(label)) continue;
        const dd = parseLeadingNum(row[ddctCol] ?? "");
        const l2 = parseLeadingNum(row[log2FcCol] ?? "");
        if (!dd || !l2) continue;
        const ulp = dd.halfUlp + l2.halfUlp;
        const gapNeg = Math.abs(l2.val - -dd.val) - ulp;
        const gapPos = Math.abs(l2.val - dd.val) - ulp;
        if (Math.min(gapNeg, gapPos) > 0.08) {
          pushFinding(`qpcr-log2fc:${tIdx}:${r}`, {
            id: `molbio-qpcr-log2fc-${findings.length + 1}`,
            detector: "molbio_qpcr_fold_change",
            label: `RT-qPCR log2 fold change contradicts ΔΔCt (${label})`,
            severity: Math.min(gapNeg, gapPos) > 0.5 ? "CRITICAL" : "HIGH",
            excerpt: row.join(" | ").slice(0, 220),
            reported: `ΔΔCt = ${dd.raw}, log2(FC) = ${l2.raw}`,
            computed: `log2(2^(−ΔΔCt)) = ${(-dd.val).toFixed(Math.max(l2.decimals, 2))}`,
            explanation: `Under Livak-Schmittgen 2^(−ΔΔCt), log2(fold change) must equal −ΔΔCt (${(-dd.val).toFixed(3)}), contradicting reported ${l2.raw}.`,
            assumption: "Applies to standard 2^(−ΔΔCt) RT-qPCR tables reporting log2 fold change.",
          });
        }
      }
    }
  }

  return findings;
}

type ApopRole = "live" | "early" | "late" | "necrotic" | "total_apop";
type CycleRole = "subg1" | "g1" | "s" | "g2m" | "poly";

function matchApopRole(h: string): ApopRole | null {
  if (STAT_OR_DIFF_HEADER_RE.test(h)) return null;
  if (/\b(?:total\s+apopt\w*|apoptotic\s+total|early\s*\+\s*late|q2\s*\+\s*q4|q2\s*\+\s*q3)\b/i.test(h)) {
    return "total_apop";
  }
  if (/\b(?:early\s+apopt\w*|annexin\s*v?\s*\+\s*\/?\s*(?:pi|7-?aad)\s*-|av\s*\+\s*\/?\s*pi\s*-)/i.test(h)) {
    return "early";
  }
  if (/\b(?:late\s+apopt\w*|secondary\s+necros\w*|annexin\s*v?\s*\+\s*\/?\s*(?:pi|7-?aad)\s*\+|av\s*\+\s*\/?\s*pi\s*\+)/i.test(h)) {
    return "late";
  }
  if (/\b(?:necros\w*|necrotic|mechanical\s+damage|annexin\s*v?\s*-\s*\/?\s*(?:pi|7-?aad)\s*\+|av\s*-\s*\/?\s*pi\s*\+)/i.test(h)) {
    return "necrotic";
  }
  if (/\b(?:live|viable|normal|healthy|annexin\s*v?\s*-\s*\/?\s*(?:pi|7-?aad)\s*-|av\s*-\s*\/?\s*pi\s*-|double\s+negative)\b/i.test(h)) {
    return "live";
  }
  return null;
}

function matchCycleRole(h: string): CycleRole | null {
  if (STAT_OR_DIFF_HEADER_RE.test(h)) return null;
  if (/\b(?:mfi|fluorescence|hours?|hr|min|duration|count|events)\b/i.test(h)) return null;
  const clean = h.replace(/\s*\([^)]*\)/g, "").replace(/%/g, "").trim();
  if (/^(?:sub[- ]?g0\/?g1|sub[- ]?g1|subg1|<2n)$/i.test(clean)) return "subg1";
  if (/^(?:g0\s*[-/]\s*g1|g1(?:\s+phase)?|g0\/g1(?:\s+phase)?)$/i.test(clean)) return "g1";
  if (/^(?:s|s[- ]?phase)$/i.test(clean)) return "s";
  if (/^(?:g2\s*[-/]\s*m|g2(?:\s+phase)?|g2\/m(?:\s+phase)?)$/i.test(clean)) return "g2m";
  if (/^(?:>g2\/m|>4n|polyploid|aneuploid)$/i.test(clean)) return "poly";
  return null;
}

function flowGateHierarchyRank(lbl: string): number | null {
  const s = lbl.trim().toLowerCase();
  if (/^(?:all\s+events?|total\s+(?:events?|cells?))$/.test(s)) return 0;
  if (/^(?:singlets?|single\s+cells?)$/.test(s)) return 1;
  if (/^(?:live(?:\s+cells?)?|viable(?:\s+cells?)?|live\s+singlets?)$/.test(s)) return 2;
  if (/^cd45\+?(?:\s+cells?)?$/.test(s)) return 3;
  if (/^(?:cd3\+?(?:\s+t\s*cells?)?|t\s*cells?)$/.test(s)) return 4;
  if (/^(?:cd4\+?(?:\s+t\s*cells?)?|cd8\+?(?:\s+t\s*cells?)?)$/.test(s)) return 5;
  if (/^(?:cd4\+?\s*cd25\+?|tregs?|regulatory\s+t\s*cells?)$/.test(s)) return 6;
  return null;
}

export function scanMolbioCellFlowPartition(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:apoptos\w*|apoptotic|annexin|flow\s+cytometr\w*|facs|cell[- ]?cycle|g0\s*\/\s*g1|g2\s*\/\s*m|sub-?g1|necrot\w*|necros\w*|singlets?|gating|cd45|cd3)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const tables = parseTables(norm);

  const evaluateApopQuadrants = (
    rowLabel: string,
    excerpt: string,
    vals: Partial<Record<ApopRole, NumVal>>,
    hasExplicitQuad: boolean,
    isSubsetExcluded: boolean,
    keyPrefix: string,
  ) => {
    const parts: Array<[string, NumVal]> = [];
    if (vals.live) parts.push(["Live", vals.live]);
    if (vals.early) parts.push(["Early apoptosis", vals.early]);
    if (vals.late) parts.push(["Late apoptosis", vals.late]);
    if (vals.necrotic) parts.push(["Necrotic", vals.necrotic]);

    if (vals.early && vals.late && vals.total_apop) {
      const expTot = vals.early.val + vals.late.val;
      const ulp = vals.early.halfUlp + vals.late.halfUlp + vals.total_apop.halfUlp;
      const tol = ulp + (vals.early.sd !== undefined || vals.late.sd !== undefined ? 0.5 : 0.15);
      if (Math.abs(vals.total_apop.val - expTot) > tol) {
        pushFinding(`${keyPrefix}:totapop`, {
          id: `molbio-flow-totapop-${findings.length + 1}`,
          detector: "molbio_cell_flow_partition",
          label: `Total apoptosis contradicts Early + Late apoptosis (${rowLabel})`,
          severity: Math.abs(vals.total_apop.val - expTot) > 3 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 220),
          reported: `Early = ${vals.early.raw}, Late = ${vals.late.raw}, Total apoptosis = ${vals.total_apop.raw}`,
          computed: `Early + Late = ${expTot.toFixed(2)}%`,
          explanation: `Total apoptotic percentage must equal Early (${vals.early.raw}) + Late (${vals.late.raw}) = ${expTot.toFixed(2)}%, contradicting reported ${vals.total_apop.raw}.`,
          assumption: "Total apoptosis defined as sum of Annexin V+/PI− (early) and Annexin V+/PI+ (late) quadrants.",
        });
      }
    }

    if (parts.length < 2) return;
    const sum = parts.reduce((acc, [, v]) => acc + v.val, 0);
    const halfUlpSum = parts.reduce((acc, [, v]) => acc + v.halfUlp, 0);
    const anySd = parts.some(([, v]) => v.sd !== undefined);

    if (sum - halfUlpSum > (anySd ? 101.2 : 100.5)) {
      pushFinding(`${keyPrefix}:apop-over`, {
        id: `molbio-flow-apop-over-${findings.length + 1}`,
        detector: "molbio_cell_flow_partition",
        label: `Flow cytometry apoptosis quadrants exceed 100% (${rowLabel})`,
        severity: sum > 103 ? "CRITICAL" : "HIGH",
        excerpt: excerpt.slice(0, 220),
        reported: parts.map(([k, v]) => `${k} = ${v.raw}`).join(", "),
        computed: `Sum = ${sum.toFixed(2)}% (impossible > 100% for mutually exclusive quadrants)`,
        explanation: `Mutually exclusive Annexin V/PI flow cytometry quadrants sum to ${sum.toFixed(2)}%, exceeding 100% by ${(sum - 100).toFixed(2)} percentage points beyond ±0.5 ULP rounding.`,
        assumption: "Quadrants represent mutually exclusive percentages of the same gated cell population.",
      });
      return;
    }

    if (parts.length === 4 && !isSubsetExcluded) {
      const lowLimit = hasExplicitQuad ? 97.5 : 96.0;
      if (sum + halfUlpSum < lowLimit) {
        pushFinding(`${keyPrefix}:apop-under`, {
          id: `molbio-flow-apop-under-${findings.length + 1}`,
          detector: "molbio_cell_flow_partition",
          label: `Flow cytometry apoptosis quadrants fail to sum to 100% (${rowLabel})`,
          severity: sum < 92 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 220),
          reported: parts.map(([k, v]) => `${k} = ${v.raw}`).join(", "),
          computed: `Sum = ${sum.toFixed(2)}% (expected 100% across all 4 quadrants)`,
          explanation: `All four Annexin V/PI quadrants (Live, Early apoptosis, Late apoptosis, Necrotic) sum to ${sum.toFixed(2)}%, falling ${(100 - sum).toFixed(2)} percentage points short of 100%.`,
          assumption: "All four orthogonal quadrants partition 100% of the parent gated cell population.",
        });
      }
    }
  };

  const evaluateCyclePhases = (
    rowLabel: string,
    excerpt: string,
    vals: Partial<Record<CycleRole, NumVal>>,
    hasFitModelCue: boolean,
    hasExcludedCue: boolean,
    keyPrefix: string,
  ) => {
    if (!vals.g1 || !vals.s || !vals.g2m) return;
    if (vals.g1.val < 0 || vals.s.val < 0 || vals.g2m.val < 0) return;

    const coreSum = vals.g1.val + vals.s.val + vals.g2m.val;
    const coreUlp = vals.g1.halfUlp + vals.s.halfUlp + vals.g2m.halfUlp;
    const anySd =
      vals.g1.sd !== undefined ||
      vals.s.sd !== undefined ||
      vals.g2m.sd !== undefined ||
      vals.subg1?.sd !== undefined;
    const upperSlack = hasFitModelCue ? 2.0 : anySd ? 1.2 : 0.6;

    if (coreSum - coreUlp > 100 + upperSlack) {
      pushFinding(`${keyPrefix}:cycle-over`, {
        id: `molbio-flow-cycle-over-${findings.length + 1}`,
        detector: "molbio_cell_flow_partition",
        label: `Cell-cycle phases (G0/G1 + S + G2/M) exceed 100% (${rowLabel})`,
        severity: coreSum > 104 ? "CRITICAL" : "HIGH",
        excerpt: excerpt.slice(0, 220),
        reported: `G0/G1 = ${vals.g1.raw}, S = ${vals.s.raw}, G2/M = ${vals.g2m.raw}`,
        computed: `G0/G1 + S + G2/M = ${coreSum.toFixed(2)}% (cannot exceed 100%)`,
        explanation: `Cell-cycle phase percentages G0/G1 (${vals.g1.raw}) + S (${vals.s.raw}) + G2/M (${vals.g2m.raw}) sum to ${coreSum.toFixed(2)}%, exceeding 100% beyond rounding.`,
        assumption: "Cell-cycle phases represent mutually exclusive percentages of gated singlets.",
      });
      return;
    }

    if (vals.subg1) {
      const fullSum = coreSum + vals.subg1.val + (vals.poly?.val ?? 0);
      const fullUlp = coreUlp + vals.subg1.halfUlp + (vals.poly?.halfUlp ?? 0);
      const coreMatches = Math.abs(coreSum - 100) <= coreUlp + upperSlack + 1.0;
      const fullMatches = Math.abs(fullSum - 100) <= fullUlp + upperSlack + 1.0;
      if (!coreMatches && !fullMatches) {
        if (fullSum - fullUlp > 100 + upperSlack && !coreMatches) {
          pushFinding(`${keyPrefix}:cycle-subg1-over`, {
            id: `molbio-flow-cycle-subg1-${findings.length + 1}`,
            detector: "molbio_cell_flow_partition",
            label: `Cell-cycle phases including Sub-G1 contradict 100% closure (${rowLabel})`,
            severity: Math.min(Math.abs(coreSum - 100), Math.abs(fullSum - 100)) > 5 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 220),
            reported: `Sub-G1 = ${vals.subg1.raw}, G0/G1 = ${vals.g1.raw}, S = ${vals.s.raw}, G2/M = ${vals.g2m.raw}`,
            computed: `G0/G1+S+G2/M = ${coreSum.toFixed(2)}%; with Sub-G1 = ${fullSum.toFixed(2)}%`,
            explanation: `Neither G0/G1 + S + G2/M (${coreSum.toFixed(2)}%) nor Sub-G1 + G0/G1 + S + G2/M (${fullSum.toFixed(2)}%) closes to 100%.`,
            assumption: "Cell-cycle fractions either sum to 100% across G0/G1+S+G2/M or across Sub-G1+G0/G1+S+G2/M.",
          });
        } else if (fullSum + fullUlp < 95.0 && !hasExcludedCue) {
          pushFinding(`${keyPrefix}:cycle-subg1-under`, {
            id: `molbio-flow-cycle-under-${findings.length + 1}`,
            detector: "molbio_cell_flow_partition",
            label: `Cell-cycle phases fail to sum to 100% (${rowLabel})`,
            severity: fullSum < 90 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 220),
            reported: `Sub-G1 = ${vals.subg1.raw}, G0/G1 = ${vals.g1.raw}, S = ${vals.s.raw}, G2/M = ${vals.g2m.raw}`,
            computed: `Sum = ${fullSum.toFixed(2)}% (expected 100%)`,
            explanation: `All reported cell-cycle fractions sum to ${fullSum.toFixed(2)}%, falling ${(100 - fullSum).toFixed(2)} percentage points below 100%.`,
            assumption: "All reported cell-cycle fractions partition 100% of gated cells.",
          });
        }
      }
      return;
    }

    const sumWithPoly = coreSum + (vals.poly?.val ?? 0);
    const ulpWithPoly = coreUlp + (vals.poly?.halfUlp ?? 0);
    if (sumWithPoly + ulpWithPoly < 95.0 && !hasExcludedCue) {
      pushFinding(`${keyPrefix}:cycle-under`, {
        id: `molbio-flow-cycle-under-${findings.length + 1}`,
        detector: "molbio_cell_flow_partition",
        label: `Cell-cycle phases (G0/G1 + S + G2/M) fail to sum to 100% (${rowLabel})`,
        severity: sumWithPoly < 90 ? "CRITICAL" : "HIGH",
        excerpt: excerpt.slice(0, 220),
        reported: `G0/G1 = ${vals.g1.raw}, S = ${vals.s.raw}, G2/M = ${vals.g2m.raw}`,
        computed: `G0/G1 + S + G2/M = ${sumWithPoly.toFixed(2)}% (expected 100%)`,
        explanation: `Cell-cycle phases G0/G1 + S + G2/M sum to ${sumWithPoly.toFixed(2)}%, missing ${(100 - sumWithPoly).toFixed(2)} percentage points with no Sub-G1 or polyploid column reported.`,
        assumption: "G0/G1, S, and G2/M partition 100% of cycling cells when no Sub-G1/debris fraction is excluded.",
      });
    }
  };

  for (let tIdx = 0; tIdx < tables.length; tIdx++) {
    const tbl = tables[tIdx];
    if (!tbl) continue;
    const tblCtx = `${tbl.caption} ${tbl.mergedHeaders.join(" ")} ${tbl.foot}`;
    const hdrs = tbl.mergedHeaders;
    const leafs = tbl.leafHeaders;

    const apopCols: Partial<Record<ApopRole, number>> = {};
    const cycleCols: Partial<Record<CycleRole, number>> = {};
    for (let c = 0; c < hdrs.length; c++) {
      const aRole = matchApopRole(leafs[c] ?? "") ?? matchApopRole(hdrs[c] ?? "");
      if (aRole && apopCols[aRole] === undefined) apopCols[aRole] = c;
      const cRole = matchCycleRole(leafs[c] ?? "") ?? matchCycleRole(hdrs[c] ?? "");
      if (cRole && cycleCols[cRole] === undefined) cycleCols[cRole] = c;
    }

    const apopQuadColsCount = (["live", "early", "late", "necrotic"] as const).filter(
      (k) => apopCols[k] !== undefined,
    ).length;
    if (
      apopQuadColsCount >= 2 &&
      /\b(?:apoptos\w*|apoptotic|annexin|pi|7-?aad|flow\s+cytometr\w*|facs|quadrant|q1|q2|q3|q4)\b/i.test(tblCtx)
    ) {
      const hasExplicitQuad = /\b(?:q1|q2|q3|q4|quadrant)\b/i.test(tblCtx);
      const isSubsetExcluded = /\b(?:ungated|debris\s+excluded|polygon|doublets?\s+excluded)\b/i.test(tblCtx);
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const label = (row[0] ?? "").trim() || `Row ${r + 1}`;
        if (SUMMARY_OR_STAT_ROW_RE.test(label)) continue;
        const vals: Partial<Record<ApopRole, NumVal>> = {};
        for (const role of ["live", "early", "late", "necrotic", "total_apop"] as const) {
          const ci = apopCols[role];
          if (ci !== undefined) {
            const v = parseLeadingNum(row[ci] ?? "");
            if (v && v.val >= 0 && v.val <= 150) vals[role] = v;
          }
        }
        evaluateApopQuadrants(label, row.join(" | "), vals, hasExplicitQuad, isSubsetExcluded, `apop-col:${tIdx}:${r}`);
      }
    }

    if (cycleCols.g1 !== undefined && cycleCols.s !== undefined && cycleCols.g2m !== undefined) {
      const hasFitModelCue = /\b(?:modfit|dean[- ]?jett|watson|multicycle)\b/i.test(tblCtx);
      const hasExcludedCue = /\b(?:sub[- ]?g1|sub[- ]?g0|polyploid|aneuploid|>4n|debris\s+excluded)\b/i.test(tblCtx);
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const label = (row[0] ?? "").trim() || `Row ${r + 1}`;
        if (SUMMARY_OR_STAT_ROW_RE.test(label)) continue;
        const vals: Partial<Record<CycleRole, NumVal>> = {};
        for (const role of ["subg1", "g1", "s", "g2m", "poly"] as const) {
          const ci = cycleCols[role];
          if (ci !== undefined) {
            const v = parseLeadingNum(row[ci] ?? "");
            if (v && v.val >= 0 && v.val <= 150) vals[role] = v;
          }
        }
        evaluateCyclePhases(label, row.join(" | "), vals, hasFitModelCue, hasExcludedCue, `cycle-col:${tIdx}:${r}`);
      }
    }

    const apopRows: Partial<Record<ApopRole, string[]>> = {};
    const cycleRows: Partial<Record<CycleRole, string[]>> = {};
    for (const row of tbl.rows) {
      const lbl = (row[0] ?? "").trim();
      const aRole = matchApopRole(lbl);
      if (aRole && !apopRows[aRole]) apopRows[aRole] = row;
      const cRole = matchCycleRole(lbl);
      if (cRole && !cycleRows[cRole]) cycleRows[cRole] = row;
    }

    const apopRowCount = (["live", "early", "late", "necrotic"] as const).filter(
      (k) => apopRows[k] !== undefined,
    ).length;
    if (apopRowCount >= 2 && /\b(?:apoptos\w*|apoptotic|annexin|pi|flow\s+cytometr\w*|facs)\b/i.test(tblCtx)) {
      const hasExplicitQuad = /\b(?:q1|q2|q3|q4|quadrant)\b/i.test(tblCtx);
      const isSubsetExcluded = /\b(?:ungated|debris\s+excluded|polygon)\b/i.test(tblCtx);
      const maxC = Math.max(
        ...Object.values(apopRows).map((r) => r?.length ?? 0),
      );
      for (let c = 1; c < maxC; c++) {
        const colLbl = hdrs[c] || `Col ${c}`;
        if (STAT_OR_DIFF_HEADER_RE.test(colLbl)) continue;
        const vals: Partial<Record<ApopRole, NumVal>> = {};
        for (const role of ["live", "early", "late", "necrotic", "total_apop"] as const) {
          const rArr = apopRows[role];
          if (rArr) {
            const v = parseLeadingNum(rArr[c] ?? "");
            if (v && v.val >= 0 && v.val <= 150) vals[role] = v;
          }
        }
        const ex = Object.entries(vals)
          .map(([k, v]) => `${k}: ${v?.raw}`)
          .join(" | ");
        evaluateApopQuadrants(colLbl, ex, vals, hasExplicitQuad, isSubsetExcluded, `apop-row:${tIdx}:${c}`);
      }
    }

    if (cycleRows.g1 && cycleRows.s && cycleRows.g2m) {
      const hasFitModelCue = /\b(?:modfit|dean[- ]?jett|watson|multicycle)\b/i.test(tblCtx);
      const hasExcludedCue = /\b(?:sub[- ]?g1|sub[- ]?g0|polyploid|aneuploid|>4n|debris)\b/i.test(tblCtx);
      const maxC = Math.min(cycleRows.g1.length, cycleRows.s.length, cycleRows.g2m.length);
      for (let c = 1; c < maxC; c++) {
        const colLbl = hdrs[c] || `Col ${c}`;
        if (STAT_OR_DIFF_HEADER_RE.test(colLbl)) continue;
        const vals: Partial<Record<CycleRole, NumVal>> = {};
        for (const role of ["subg1", "g1", "s", "g2m", "poly"] as const) {
          const rArr = cycleRows[role];
          if (rArr) {
            const v = parseLeadingNum(rArr[c] ?? "");
            if (v && v.val >= 0 && v.val <= 150) vals[role] = v;
          }
        }
        const ex = `G0/G1=${vals.g1?.raw}, S=${vals.s?.raw}, G2/M=${vals.g2m?.raw}`;
        evaluateCyclePhases(colLbl, ex, vals, hasFitModelCue, hasExcludedCue, `cycle-row:${tIdx}:${c}`);
      }
    }

    const parentCountCol = hdrs.findIndex(
      (h) =>
        !STAT_OR_DIFF_HEADER_RE.test(h) &&
        !/(?:%|percent|mfi|fluorescence)/i.test(h) &&
        /\b(?:parent\s+(?:count|events?|cells?)|total\s+(?:events?|cells?|acquired)|all\s+events?)\b/i.test(h),
    );
    const childCountCol = hdrs.findIndex(
      (h) =>
        !STAT_OR_DIFF_HEADER_RE.test(h) &&
        !/(?:%|percent|mfi|fluorescence)/i.test(h) &&
        /\b(?:child\s+(?:count|events?|cells?)|gated\s+(?:count|events?|cells?)|subset\s+(?:count|events?|cells?)|positive\s+(?:events?|cells?)|target\s+(?:events?|cells?))\b/i.test(
          h,
        ),
    );
    if (parentCountCol >= 0 && childCountCol >= 0 && parentCountCol !== childCountCol) {
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const label = (row[0] ?? "").trim() || `Row ${r + 1}`;
        if (SUMMARY_OR_STAT_ROW_RE.test(label)) continue;
        const pVal = parseLeadingNum(row[parentCountCol] ?? "");
        const cVal = parseLeadingNum(row[childCountCol] ?? "");
        if (!pVal || !cVal || pVal.isPercent || cVal.isPercent || pVal.val < 0 || cVal.val < 0) continue;
        if (cVal.val - cVal.halfUlp > pVal.val + pVal.halfUlp) {
          pushFinding(`gate-col:${tIdx}:${r}`, {
            id: `molbio-flow-gate-${findings.length + 1}`,
            detector: "molbio_cell_flow_partition",
            label: `Gated child cell count exceeds parent count (${label})`,
            severity: "CRITICAL",
            excerpt: row.join(" | ").slice(0, 220),
            reported: `Parent = ${pVal.raw}, Gated child = ${cVal.raw}`,
            computed: `Monotonicity requirement: child ≤ parent (${pVal.raw})`,
            explanation: `In flow cytometry gating, a gated child subset (${cVal.raw}) cannot contain more events than its parent gate (${pVal.raw}).`,
            assumption: "Parent and child columns report event counts from the same acquisition gate hierarchy.",
          });
        }
      }
    }

    const countCol = hdrs.findIndex(
      (h) =>
        !STAT_OR_DIFF_HEADER_RE.test(h) &&
        !/(?:%|percent|of\s+parent|mfi)/i.test(h) &&
        /\b(?:events?|cell\s+count|count|number\s+of\s+cells?)\b/i.test(h),
    );
    const pctTotalCol = hdrs.findIndex(
      (h) =>
        !STAT_OR_DIFF_HEADER_RE.test(h) &&
        !/\bof\s+parent\b/i.test(h) &&
        /(?:%\s*of\s*(?:total|all|live|viable|singlets|cd45)|total\s*%|percent\s+of\s+(?:total|all))/i.test(h),
    );
    const gateMetricCol = countCol >= 0 ? countCol : pctTotalCol;
    if (gateMetricCol >= 0 && /\b(?:gate|gating|flow|facs|singlets?|cd45|cd3|events)\b/i.test(tblCtx)) {
      let prevRank = -1;
      let prevLbl = "";
      let prevNum: NumVal | null = null;
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const lbl = (row[0] ?? "").trim();
        const rank = flowGateHierarchyRank(lbl);
        const val = parseLeadingNum(row[gateMetricCol] ?? "");
        if (rank === null || !val || val.val < 0) continue;
        if (prevNum !== null && rank > prevRank) {
          if (val.val - val.halfUlp > prevNum.val + prevNum.halfUlp) {
            pushFinding(`gate-hier:${tIdx}:${r}`, {
              id: `molbio-flow-gate-hier-${findings.length + 1}`,
              detector: "molbio_cell_flow_partition",
              label: `Downstream flow gate "${lbl}" exceeds parent gate "${prevLbl}"`,
              severity: "CRITICAL",
              excerpt: `${prevLbl}: ${prevNum.raw} -> ${lbl}: ${val.raw}`.slice(0, 220),
              reported: `${prevLbl} = ${prevNum.raw}, ${lbl} = ${val.raw}`,
              computed: `Gating monotonicity requires ${lbl} ≤ ${prevNum.raw}`,
              explanation: `In a sequential flow cytometry gating hierarchy, downstream gate "${lbl}" (${val.raw}) cannot exceed upstream parent gate "${prevLbl}" (${prevNum.raw}).`,
              assumption: "Sequential gating rows report counts or % of a common total denominator rather than % of immediate parent.",
            });
          }
        }
        prevRank = rank;
        prevLbl = lbl;
        prevNum = val;
      }
    }
  }

  return findings;
}

function normalizeRScale(
  a: NumVal,
  b: NumVal,
): { av: number; aUlp: number; bv: number; bUlp: number; isPct: boolean } | null {
  const aPct = a.isPercent || (a.val > 1.5 && b.val > 1.5);
  const bPct = b.isPercent || (a.val > 1.5 && b.val > 1.5);
  if (aPct && bPct) {
    return { av: a.val, aUlp: a.halfUlp, bv: b.val, bUlp: b.halfUlp, isPct: true };
  }
  if (!aPct && !bPct) {
    return { av: a.val, aUlp: a.halfUlp, bv: b.val, bUlp: b.halfUlp, isPct: false };
  }
  if (a.isPercent && !b.isPercent && b.val <= 1.5) {
    return { av: a.val / 100, aUlp: a.halfUlp / 100, bv: b.val, bUlp: b.halfUlp, isPct: false };
  }
  if (!a.isPercent && b.isPercent && a.val <= 1.5) {
    return { av: a.val, aUlp: a.halfUlp, bv: b.val / 100, bUlp: b.halfUlp / 100, isPct: false };
  }
  return null;
}

function isRworkLabel(s: string): boolean {
  return (
    /^(?:r\s*[-_]?\s*work|r\s*[-_]?\s*cryst|r\s*[-_]?\s*factor)(?:\s*\([^)]*\))?$/i.test(s.trim()) &&
    !/free/i.test(s)
  );
}

function isRfreeLabel(s: string): boolean {
  return /^(?:r\s*[-_]?\s*free)(?:\s*\([^)]*\))?$/i.test(s.trim()) && !/work|cryst/i.test(s);
}

function isRworkFreeCombined(s: string): boolean {
  return /(?:r\s*[-_]?\s*(?:work|cryst)\s*\/\s*r\s*[-_]?\s*free|r\s*[-_]?\s*work\s*\/\s*free)/i.test(s);
}

function isRmergeLabel(s: string): boolean {
  return /^(?:r\s*[-_]?\s*merge|r\s*[-_]?\s*sym)(?:\s*\([^)]*\))?$/i.test(s.trim());
}

function isRmeasLabel(s: string): boolean {
  return /^(?:r\s*[-_]?\s*meas|r\s*[-_]?\s*r\.?i\.?m\.?)(?:\s*\([^)]*\))?$/i.test(s.trim());
}

function isRpimLabel(s: string): boolean {
  return /^(?:r\s*[-_]?\s*p\.?i\.?m\.?)(?:\s*\([^)]*\))?$/i.test(s.trim());
}

const STARANISO_DOC_RE =
  /\b(?:staraniso|ellipsoid(?:al)?\s+(?:truncat\w*|cut[- ]?off|resolution|completeness|limit)|anisotrop(?:ic|y)\s+(?:truncat\w*|cut[- ]?off|resolution|scaling|diffraction|completeness|limit|data))\b/i;

const STARANISO_TABLE_RE = /\b(?:staraniso|ellipsoid\w*|anisotrop\w*)\b/i;

function isTotalReflLabel(s: string): boolean {
  const t = s.trim();
  if (/\b(?:unique|independent|refinement|r\s*[-_]?\s*free|test|anomalous|merged|excluded)\b/i.test(t)) {
    return false;
  }
  return /^(?:(?:total|observed|measured|all)\s+(?:no\.?\s+of\s+|number\s+of\s+)?reflections?|(?:no\.?\s+of\s+|number\s+of\s+)(?:total|observed|measured)\s+reflections?|reflections?\s+(?:collected|measured|observed|total))(?:\s*\([^)]*\))?$/i.test(
    t,
  );
}

function isUniqueReflLabel(s: string): boolean {
  const t = s.trim();
  if (/\b(?:total|observed|refinement|r\s*[-_]?\s*free|test|anomalous)\b/i.test(t)) {
    return false;
  }
  return /^(?:unique\s+(?:no\.?\s+of\s+|number\s+of\s+)?reflections?|(?:no\.?\s+of\s+|number\s+of\s+)unique\s+reflections?|independent\s+reflections?)(?:\s*\([^)]*\))?$/i.test(
    t,
  );
}

function isMultiplicityLabel(s: string): boolean {
  const t = s.trim();
  if (/\banomalous\b/i.test(t)) return false;
  return /^(?:(?:average|mean)\s+)?(?:multiplicity|redundancy)(?:\s*\([^)]*\))?$/i.test(t);
}

export function scanMolbioStructTable1Closure(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:r\s*[-_]?\s*work|r\s*[-_]?\s*free|r\s*[-_]?\s*cryst|ramachandran|r\s*[-_]?\s*merge|r\s*[-_]?\s*sym|r\s*[-_]?\s*meas|r\s*[-_]?\s*pim|data\s+collection|refinement|crystallograph\w*|cryo[- ]?em|pdb\s*id|space\s+group)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const tables = parseTables(norm);

  const checkRworkRfree = (
    colLbl: string,
    excerpt: string,
    rw: Table1Pair,
    rf: Table1Pair,
    keyPrefix: string,
  ) => {
    const ov = normalizeRScale(rw.overall, rf.overall);
    if (ov) {
      const limitMax = ov.isPct ? 100 : 1.0;
      if (ov.av >= 0 && ov.av <= limitMax && ov.bv >= 0 && ov.bv <= limitMax) {
        const deficit = (ov.av - ov.aUlp) - (ov.bv + ov.bUlp);
        if (deficit > 1e-9) {
          const decDeficit = ov.isPct ? deficit / 100 : deficit;
          pushFinding(`${keyPrefix}:rfree-ov`, {
            id: `molbio-struct-rfree-${findings.length + 1}`,
            detector: "molbio_struct_table1_closure",
            label: `Refinement Rfree is lower than Rwork (${colLbl})`,
            severity: decDeficit >= 0.015 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 220),
            reported: `Rwork = ${rw.overall.raw}, Rfree = ${rf.overall.raw}`,
            computed: `Expected Rfree ≥ Rwork (${rw.overall.raw})`,
            explanation: `In crystallographic refinement, cross-validated Rfree (${rf.overall.raw}) is strictly below working-set Rwork (${rw.overall.raw}) by ${(ov.av - ov.bv).toFixed(ov.isPct ? 2 : 4)}${ov.isPct ? "%" : ""}, exceeding ±0.5 ULP rounding.`,
            assumption: "Rwork and Rfree correspond to the same refined macromolecular model on an independent test-set split.",
          });
        }
      }
    }

    if (rw.shell && rf.shell) {
      const sh = normalizeRScale(rw.shell, rf.shell);
      if (sh) {
        const decGap = sh.isPct ? (sh.av - sh.aUlp - (sh.bv + sh.bUlp)) / 100 : sh.av - sh.aUlp - (sh.bv + sh.bUlp);
        if (decGap >= 0.01) {
          pushFinding(`${keyPrefix}:rfree-sh`, {
            id: `molbio-struct-rfree-sh-${findings.length + 1}`,
            detector: "molbio_struct_table1_closure",
            label: `High-resolution shell Rfree is lower than Rwork (${colLbl})`,
            severity: decGap >= 0.025 ? "CRITICAL" : "HIGH",
            excerpt: excerpt.slice(0, 220),
            reported: `Outer shell Rwork = ${rw.shell.raw}, Rfree = ${rf.shell.raw}`,
            computed: `Expected outer-shell Rfree ≥ Rwork (${rw.shell.raw})`,
            explanation: `In the highest-resolution shell, Rfree (${rf.shell.raw}) is below Rwork (${rw.shell.raw}) by ${(sh.av - sh.bv).toFixed(sh.isPct ? 2 : 4)}${sh.isPct ? "%" : ""}.`,
            assumption: "Parenthetical values represent highest-resolution shell Rwork and Rfree for the same dataset.",
          });
        }
      }
    }
  };

  const checkRDataOrder = (
    colLbl: string,
    excerpt: string,
    rpim: Table1Pair | null,
    rmerge: Table1Pair | null,
    rmeas: Table1Pair | null,
    keyPrefix: string,
  ) => {
    const checkPair = (
      lowName: string,
      highName: string,
      low: NumVal,
      high: NumVal,
      shellTag: string,
    ) => {
      const sc = normalizeRScale(low, high);
      if (!sc || sc.av < 0 || sc.bv < 0) return;
      const eps = sc.isPct ? 0.01 : 1e-4;
      if (sc.av - sc.aUlp > sc.bv + sc.bUlp + eps) {
        const diff = sc.av - sc.bv;
        const decDiff = sc.isPct ? diff / 100 : diff;
        pushFinding(`${keyPrefix}:${lowName}:${highName}:${shellTag}`, {
          id: `molbio-struct-rorder-${findings.length + 1}`,
          detector: "molbio_struct_table1_closure",
          label: `Data-reduction inequality violated: ${lowName} > ${highName} (${colLbl}, ${shellTag})`,
          severity: decDiff >= 0.01 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 220),
          reported: `${lowName} = ${low.raw}, ${highName} = ${high.raw} (${shellTag})`,
          computed: `Mathematical requirement: Rpim ≤ Rmerge ≤ Rmeas`,
          explanation: `For multiplicity N ≥ 2 in the same resolution shell (${shellTag}), diffraction scaling requires Rpim ≤ Rmerge ≤ Rmeas; reported ${lowName} (${low.raw}) exceeds ${highName} (${high.raw}) beyond ±0.5 ULP rounding.`,
          assumption: "Rpim, Rmerge (Rsym), and Rmeas (Rrim) are computed on the same reflection shell.",
        });
      }
    };

    if (rpim && rmerge) {
      checkPair("Rpim", "Rmerge", rpim.overall, rmerge.overall, "overall");
      if (rpim.shell && rmerge.shell) {
        checkPair("Rpim", "Rmerge", rpim.shell, rmerge.shell, "outer shell");
      }
    }
    if (rmerge && rmeas) {
      checkPair("Rmerge", "Rmeas", rmerge.overall, rmeas.overall, "overall");
      if (rmerge.shell && rmeas.shell) {
        checkPair("Rmerge", "Rmeas", rmerge.shell, rmeas.shell, "outer shell");
      }
    }
    if (rpim && rmeas && !rmerge) {
      checkPair("Rpim", "Rmeas", rpim.overall, rmeas.overall, "overall");
      if (rpim.shell && rmeas.shell) {
        checkPair("Rpim", "Rmeas", rpim.shell, rmeas.shell, "outer shell");
      }
    }
  };

  const checkRamachandran = (
    colLbl: string,
    excerpt: string,
    fav: NumVal | null,
    all: NumVal | null,
    gen: NumVal | null,
    out: NumVal | null,
    keyPrefix: string,
  ) => {
    if (fav && all && out) {
      if (fav.val < 0 || all.val < 0 || out.val < 0 || (gen && gen.val < 0)) return;
      if (
        !gen &&
        all.val > 85 &&
        fav.val > 70 &&
        Math.abs(all.val + out.val - 100) <= all.halfUlp + out.halfUlp + 0.35
      ) {
        return;
      }
      const sum = fav.val + all.val + (gen?.val ?? 0) + out.val;
      const ulpSum = fav.halfUlp + all.halfUlp + (gen?.halfUlp ?? 0) + out.halfUlp;
      if (Math.abs(sum - 100) > ulpSum + 0.35) {
        const parts = [
          `Favored = ${fav.raw}`,
          `Allowed = ${all.raw}`,
          ...(gen ? [`Generously allowed = ${gen.raw}`] : []),
          `Outliers = ${out.raw}`,
        ];
        pushFinding(`${keyPrefix}:rama`, {
          id: `molbio-struct-rama-${findings.length + 1}`,
          detector: "molbio_struct_table1_closure",
          label: `Ramachandran plot percentages do not sum to 100% (${colLbl})`,
          severity: Math.abs(sum - 100) > 2.5 ? "CRITICAL" : "HIGH",
          excerpt: excerpt.slice(0, 220),
          reported: parts.join(", "),
          computed: `Sum = ${sum.toFixed(2)}% (expected 100.00% ± ${(ulpSum + 0.35).toFixed(2)}%)`,
          explanation: `Ramachandran plot categories (${parts.join(", ")}) sum to ${sum.toFixed(2)}%, deviating from 100% by ${Math.abs(sum - 100).toFixed(2)} percentage points beyond ±0.5 ULP rounding.`,
          assumption: "Ramachandran favored, allowed, [generously allowed], and outlier categories partition 100% of evaluated residues.",
        });
      }
      return;
    }

    if (fav && out && !all) {
      const sum = fav.val + out.val;
      const ulp = fav.halfUlp + out.halfUlp;
      if (sum - ulp > 100.35) {
        pushFinding(`${keyPrefix}:rama-partial`, {
          id: `molbio-struct-rama-over-${findings.length + 1}`,
          detector: "molbio_struct_table1_closure",
          label: `Ramachandran favored + outliers exceeds 100% (${colLbl})`,
          severity: "CRITICAL",
          excerpt: excerpt.slice(0, 220),
          reported: `Favored = ${fav.raw}, Outliers = ${out.raw}`,
          computed: `Favored + Outliers = ${sum.toFixed(2)}% (cannot exceed 100%)`,
          explanation: `Ramachandran favored (${fav.raw}%) and outliers (${out.raw}%) alone sum to ${sum.toFixed(2)}%, exceeding 100%.`,
          assumption: "Ramachandran favored and outlier regions are mutually exclusive.",
        });
      }
    }
  };

  const docHasStaraniso = STARANISO_DOC_RE.test(norm);

  const checkMultiplicity = (
    colLbl: string,
    excerpt: string,
    tot: Table1Pair,
    uniq: Table1Pair,
    mult: Table1Pair,
    keyPrefix: string,
    ctxText: string,
  ) => {
    if (docHasStaraniso || STARANISO_TABLE_RE.test(ctxText)) return;

    const evalOne = (
      totV: NumVal,
      uniqV: NumVal,
      multV: NumVal,
      shellTag: string,
      overallMatched1to1: boolean,
    ): boolean => {
      if (totV.isPercent || uniqV.isPercent || multV.isPercent) return false;
      if (totV.val < 50 || uniqV.val < 50 || multV.val <= 0 || multV.val > 500) return false;
      if (totV.val < uniqV.val * 0.5 && totV.val < 1000 && uniqV.val > 1000) return false;

      const calc = totV.val / uniqV.val;
      const calcLo = Math.max(0, totV.val - totV.halfUlp) / (uniqV.val + uniqV.halfUlp);
      const calcHi = (totV.val + totV.halfUlp) / Math.max(1e-9, uniqV.val - uniqV.halfUlp);
      const gap = intervalGap(
        multV.val - multV.halfUlp,
        multV.val + multV.halfUlp,
        calcLo,
        calcHi,
      );

      if (gap <= Math.max(0.2, 0.1 * multV.val)) return true;

      const hasAnomCue = /\b(?:anomalous|friedel|bijvoet|\bsad\b|\bmad\b)\b/i.test(ctxText);
      if (
        !overallMatched1to1 &&
        hasAnomCue &&
        (Math.abs(calc * 2 - multV.val) / multV.val <= 0.15 ||
          Math.abs(calc * 0.5 - multV.val) / multV.val <= 0.15)
      ) {
        return false;
      }

      if (gap > 0.5 && gap / multV.val > 0.25) {
        const relPct = ((Math.abs(calc - multV.val) / multV.val) * 100).toFixed(1);
        const severity: "CRITICAL" | "HIGH" =
          gap / Math.min(multV.val, calc) >= 0.5 ? "CRITICAL" : "HIGH";
        pushFinding(`${keyPrefix}:mult:${shellTag}`, {
          id: `molbio-struct-mult-${findings.length + 1}`,
          detector: "molbio_struct_table1_closure",
          label: `Crystallographic multiplicity contradicts Total / Unique reflections (${colLbl}, ${shellTag})`,
          severity,
          excerpt: excerpt.slice(0, 220),
          reported: `${shellTag}: Total = ${totV.raw}, Unique = ${uniqV.raw}, Multiplicity = ${multV.raw}`,
          computed: `Total / Unique = ${calc.toFixed(2)} (${relPct}% discrepancy vs ${multV.raw})`,
          explanation: `In crystallographic data collection (${shellTag}), multiplicity equals Total reflections / Unique reflections = ${totV.raw} / ${uniqV.raw} = ${calc.toFixed(2)}, contradicting printed multiplicity = ${multV.raw} by ${relPct}%.`,
          assumption:
            "Applies to isotropic crystallographic data-collection statistics where Total, Unique, and Multiplicity refer to the same reflection set (excludes STARANISO/ellipsoidal truncation).",
          proof: buildVerifiedProof("ratio", [totV.val, uniqV.val], multV.raw),
        });
      }
      return false;
    };

    const ovMatched = evalOne(tot.overall, uniq.overall, mult.overall, "overall", false);
    if (tot.shell && uniq.shell && mult.shell) {
      evalOne(tot.shell, uniq.shell, mult.shell, "outer shell", ovMatched);
    }
  };

  for (let tIdx = 0; tIdx < tables.length; tIdx++) {
    const tbl = tables[tIdx];
    if (!tbl) continue;
    const hdrs = tbl.mergedHeaders;
    const leafs = tbl.leafHeaders;

    let rworkRow: string[] | null = null;
    let rfreeRow: string[] | null = null;
    let rmergeRow: string[] | null = null;
    let rmeasRow: string[] | null = null;
    let rpimRow: string[] | null = null;
    let totalReflRow: string[] | null = null;
    let uniqueReflRow: string[] | null = null;
    let multRow: string[] | null = null;
    let ramaFavRow: string[] | null = null;
    let ramaAllRow: string[] | null = null;
    let ramaGenRow: string[] | null = null;
    let ramaOutRow: string[] | null = null;
    let inRamaSection = false;
    const tblCtx = `${tbl.caption} ${tbl.foot} ${hdrs.join(" ")} ${tbl.rows.map((rr) => rr[0] ?? "").join(" ")}`;

    for (let r = 0; r < tbl.rows.length; r++) {
      const row = tbl.rows[r] ?? [];
      const lbl = (row[0] ?? "").trim();
      const lblClean = lbl.replace(/\s*\([^)]*\)/g, "").trim();

      if (/\bramachandran\b/i.test(lbl)) inRamaSection = true;
      else if (/\b(?:r\.?m\.?s\.?\s*deviations|b-?factors?|molprobity|clashscore|rotamer|atoms|water|ligands|resolution)\b/i.test(lbl)) {
        inRamaSection = false;
      }

      if (isRworkFreeCombined(lbl)) {
        for (let c = 1; c < row.length; c++) {
          const cell = (row[c] ?? "").trim();
          const parts = cell.split(/\s*\/\s*/);
          if (parts.length === 2) {
            const rw = parseTable1Pair(parts[0] ?? "");
            const rf = parseTable1Pair(parts[1] ?? "");
            if (rw && rf) {
              checkRworkRfree(hdrs[c] || `Col ${c}`, `${lbl}: ${cell}`, rw, rf, `t1-comb:${tIdx}:${r}:${c}`);
            }
          }
        }
      } else if (isRworkLabel(lblClean)) {
        rworkRow = row;
      } else if (isRfreeLabel(lblClean)) {
        rfreeRow = row;
      } else if (isRmergeLabel(lblClean)) {
        rmergeRow = row;
      } else if (isRmeasLabel(lblClean)) {
        rmeasRow = row;
      } else if (isRpimLabel(lblClean)) {
        rpimRow = row;
      } else if (isTotalReflLabel(lblClean)) {
        totalReflRow = row;
      } else if (isUniqueReflLabel(lblClean)) {
        uniqueReflRow = row;
      } else if (isMultiplicityLabel(lblClean)) {
        multRow = row;
      }

      if (
        /\bramachandran\b/i.test(lbl) &&
        /\bfavou?red\b/i.test(lbl) &&
        /\ballowed\b/i.test(lbl) &&
        /\b(?:outlier|disallowed)\b/i.test(lbl)
      ) {
        for (let c = 1; c < row.length; c++) {
          const cell = (row[c] ?? "").trim();
          const parts = cell.split(/\s*[/,;]\s*/).map((p) => parseSciOrDec(p));
          if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
            checkRamachandran(hdrs[c] || `Col ${c}`, `${lbl}: ${cell}`, parts[0], parts[1], null, parts[2], `t1-ramacomb:${tIdx}:${r}:${c}`);
          } else if (parts.length === 4 && parts[0] && parts[1] && parts[2] && parts[3]) {
            checkRamachandran(hdrs[c] || `Col ${c}`, `${lbl}: ${cell}`, parts[0], parts[1], parts[2], parts[3], `t1-ramacomb4:${tIdx}:${r}:${c}`);
          }
        }
      } else if (/\bramachandran\b/i.test(lbl) || inRamaSection) {
        if (/(?:most\s+favou?red|favou?red|preferred)\b/i.test(lblClean) && !/allowed|outlier|disallowed/i.test(lblClean)) {
          ramaFavRow = row;
        } else if (/generously\s+allowed\b/i.test(lblClean)) {
          ramaGenRow = row;
        } else if (/(?:additionally\s+allowed|allowed)\b/i.test(lblClean) && !/disallowed|generously|fav/i.test(lblClean)) {
          ramaAllRow = row;
        } else if (/(?:outliers?|disallowed|forbidden)\b/i.test(lblClean) && !/rotamer/i.test(lblClean)) {
          ramaOutRow = row;
        }
      }
    }

    if (rworkRow && rfreeRow) {
      const maxC = Math.min(rworkRow.length, rfreeRow.length);
      for (let c = 1; c < maxC; c++) {
        const rw = parseTable1Pair(rworkRow[c] ?? "");
        const rf = parseTable1Pair(rfreeRow[c] ?? "");
        if (rw && rf) {
          checkRworkRfree(
            hdrs[c] || `Col ${c}`,
            `${rworkRow[0]}: ${rworkRow[c]} | ${rfreeRow[0]}: ${rfreeRow[c]}`,
            rw,
            rf,
            `t1-rrow:${tIdx}:${c}`,
          );
        }
      }
    }

    if ((rpimRow && rmergeRow) || (rmergeRow && rmeasRow) || (rpimRow && rmeasRow)) {
      const maxC = Math.max(rpimRow?.length ?? 0, rmergeRow?.length ?? 0, rmeasRow?.length ?? 0);
      for (let c = 1; c < maxC; c++) {
        const rp = rpimRow ? parseTable1Pair(rpimRow[c] ?? "") : null;
        const rmg = rmergeRow ? parseTable1Pair(rmergeRow[c] ?? "") : null;
        const rms = rmeasRow ? parseTable1Pair(rmeasRow[c] ?? "") : null;
        const ex = [
          rpimRow ? `${rpimRow[0]}: ${rpimRow[c]}` : "",
          rmergeRow ? `${rmergeRow[0]}: ${rmergeRow[c]}` : "",
          rmeasRow ? `${rmeasRow[0]}: ${rmeasRow[c]}` : "",
        ]
          .filter(Boolean)
          .join(" | ");
        checkRDataOrder(hdrs[c] || `Col ${c}`, ex, rp, rmg, rms, `t1-ord:${tIdx}:${c}`);
      }
    }

    if (totalReflRow && uniqueReflRow && multRow) {
      const maxC = Math.min(totalReflRow.length, uniqueReflRow.length, multRow.length);
      for (let c = 1; c < maxC; c++) {
        const totP = parseTable1Pair(totalReflRow[c] ?? "");
        const uniqP = parseTable1Pair(uniqueReflRow[c] ?? "");
        const multP = parseTable1Pair(multRow[c] ?? "");
        if (totP && uniqP && multP) {
          const ex = `${totalReflRow[0]}: ${totalReflRow[c]} | ${uniqueReflRow[0]}: ${uniqueReflRow[c]} | ${multRow[0]}: ${multRow[c]}`;
          checkMultiplicity(hdrs[c] || `Col ${c}`, ex, totP, uniqP, multP, `t1-mult:${tIdx}:${c}`, tblCtx);
        }
      }
    }

    if (ramaFavRow && ramaOutRow) {
      const maxC = Math.max(
        ramaFavRow.length,
        ramaAllRow?.length ?? 0,
        ramaGenRow?.length ?? 0,
        ramaOutRow.length,
      );
      for (let c = 1; c < maxC; c++) {
        const fav = parseSciOrDec(ramaFavRow[c] ?? "");
        const all = ramaAllRow ? parseSciOrDec(ramaAllRow[c] ?? "") : null;
        const gen = ramaGenRow ? parseSciOrDec(ramaGenRow[c] ?? "") : null;
        const out = parseSciOrDec(ramaOutRow[c] ?? "");
        const ex = [
          `Favored: ${ramaFavRow[c]}`,
          ramaAllRow ? `Allowed: ${ramaAllRow[c]}` : "",
          ramaGenRow ? `Generously allowed: ${ramaGenRow[c]}` : "",
          `Outliers: ${ramaOutRow[c]}`,
        ]
          .filter(Boolean)
          .join(" | ");
        checkRamachandran(hdrs[c] || `Col ${c}`, ex, fav, all, gen, out, `t1-rama:${tIdx}:${c}`);
      }
    }

    const rworkCol = hdrs.findIndex((_, c) => isRworkLabel((leafs[c] ?? "").replace(/\s*\([^)]*\)/g, "")));
    const rfreeCol = hdrs.findIndex((_, c) => isRfreeLabel((leafs[c] ?? "").replace(/\s*\([^)]*\)/g, "")));
    const rmergeCol = hdrs.findIndex((_, c) => isRmergeLabel((leafs[c] ?? "").replace(/\s*\([^)]*\)/g, "")));
    const rmeasCol = hdrs.findIndex((_, c) => isRmeasLabel((leafs[c] ?? "").replace(/\s*\([^)]*\)/g, "")));
    const rpimCol = hdrs.findIndex((_, c) => isRpimLabel((leafs[c] ?? "").replace(/\s*\([^)]*\)/g, "")));
    const totReflCol = hdrs.findIndex((_, c) => isTotalReflLabel((leafs[c] ?? "").replace(/\s*\([^)]*\)/g, "")));
    const uniqReflCol = hdrs.findIndex((_, c) => isUniqueReflLabel((leafs[c] ?? "").replace(/\s*\([^)]*\)/g, "")));
    const multCol = hdrs.findIndex((_, c) => isMultiplicityLabel((leafs[c] ?? "").replace(/\s*\([^)]*\)/g, "")));
    const favCol = hdrs.findIndex((h) => /\bramachandran\b.*\bfavou?red\b|^favou?red\b/i.test(h));
    const allCol = hdrs.findIndex((h) => /\bramachandran\b.*\ballowed\b|^allowed\b/i.test(h) && !/disallowed|generously/i.test(h));
    const genCol = hdrs.findIndex((h) => /generously\s+allowed/i.test(h));
    const outCol = hdrs.findIndex((h) => /\bramachandran\b.*\b(?:outlier|disallowed)\b|^(?:outliers?|disallowed)\b/i.test(h) && !/rotamer/i.test(h));

    for (let r = 0; r < tbl.rows.length; r++) {
      const row = tbl.rows[r] ?? [];
      const label = (row[0] ?? "").trim() || `Row ${r + 1}`;
      if (SUMMARY_OR_STAT_ROW_RE.test(label)) continue;
      if (rworkCol >= 0 && rfreeCol >= 0) {
        const rw = parseTable1Pair(row[rworkCol] ?? "");
        const rf = parseTable1Pair(row[rfreeCol] ?? "");
        if (rw && rf) checkRworkRfree(label, row.join(" | "), rw, rf, `t1-col-rf:${tIdx}:${r}`);
      }
      if ((rpimCol >= 0 && rmergeCol >= 0) || (rmergeCol >= 0 && rmeasCol >= 0) || (rpimCol >= 0 && rmeasCol >= 0)) {
        const rp = rpimCol >= 0 ? parseTable1Pair(row[rpimCol] ?? "") : null;
        const rmg = rmergeCol >= 0 ? parseTable1Pair(row[rmergeCol] ?? "") : null;
        const rms = rmeasCol >= 0 ? parseTable1Pair(row[rmeasCol] ?? "") : null;
        checkRDataOrder(label, row.join(" | "), rp, rmg, rms, `t1-col-ord:${tIdx}:${r}`);
      }
      if (totReflCol >= 0 && uniqReflCol >= 0 && multCol >= 0) {
        const totP = parseTable1Pair(row[totReflCol] ?? "");
        const uniqP = parseTable1Pair(row[uniqReflCol] ?? "");
        const multP = parseTable1Pair(row[multCol] ?? "");
        if (totP && uniqP && multP) {
          checkMultiplicity(label, row.join(" | "), totP, uniqP, multP, `t1-col-mult:${tIdx}:${r}`, tblCtx);
        }
      }
      if (favCol >= 0 && outCol >= 0 && /\bramachandran\b/i.test(`${tbl.caption} ${hdrs.join(" ")}`)) {
        const fav = parseSciOrDec(row[favCol] ?? "");
        const all = allCol >= 0 ? parseSciOrDec(row[allCol] ?? "") : null;
        const gen = genCol >= 0 ? parseSciOrDec(row[genCol] ?? "") : null;
        const out = parseSciOrDec(row[outCol] ?? "");
        checkRamachandran(label, row.join(" | "), fav, all, gen, out, `t1-col-rama:${tIdx}:${r}`);
      }
    }
  }

  if (!docHasStaraniso) {
    const rawLines = norm.split(/\r?\n/);
    const pairTokenRe = /\d[\d,]*(?:\.\d+)?(?:\s*\(\s*\d[\d,]*(?:\.\d+)?\s*\))?/g;
    const extractSpacePairs = (rest: string): Table1Pair[] => {
      const cleaned = rest.replace(/\s*[*†‡]+$/g, "").trim();
      const matches = cleaned.match(pairTokenRe);
      if (!matches || matches.length === 0) return [];
      const leftover = cleaned.replace(pairTokenRe, "").replace(/\s+/g, "");
      if (leftover.length > 0) return [];
      const pairs: Table1Pair[] = [];
      for (const m of matches) {
        const p = parseTable1Pair(m);
        if (!p) return [];
        pairs.push(p);
      }
      return pairs;
    };

    const totLineRe =
      /^((?:total|observed|measured|all)\s+(?:no\.?\s+of\s+|number\s+of\s+)?reflections?|(?:no\.?\s+of\s+|number\s+of\s+)(?:total|observed|measured)\s+reflections?|reflections?\s+(?:collected|measured|observed|total))\s+(.+)$/i;
    const uniqLineRe =
      /^(unique\s+(?:no\.?\s+of\s+|number\s+of\s+)?reflections?|(?:no\.?\s+of\s+|number\s+of\s+)unique\s+reflections?|independent\s+reflections?)\s+(.+)$/i;
    const multLineRe =
      /^((?:(?:average|mean)\s+)?(?:multiplicity|redundancy)(?:\s*\([^)]*\))?)\s+(.+)$/i;

    for (let i = 0; i < rawLines.length; i++) {
      const ln = (rawLines[i] ?? "").trim();
      if (!ln || ln.includes("\t") || ln.length > 220) continue;
      const tm = ln.match(totLineRe);
      if (!tm?.[1] || !tm[2]) continue;
      if (/\b(?:unique|refinement|r\s*[-_]?\s*free|anomalous)\b/i.test(tm[1])) continue;
      const totPairs = extractSpacePairs(tm[2]);
      if (totPairs.length === 0) continue;

      let uniqPairs: Table1Pair[] | null = null;
      let uniqLine = "";
      let multPairs: Table1Pair[] | null = null;
      let multLine = "";
      for (let j = Math.max(0, i - 6); j < Math.min(rawLines.length, i + 12); j++) {
        if (j === i) continue;
        const cand = (rawLines[j] ?? "").trim();
        if (!cand || cand.includes("\t") || cand.length > 220) continue;
        if (!uniqPairs) {
          const um = cand.match(uniqLineRe);
          if (um?.[1] && um[2] && !/\b(?:total|refinement|r\s*[-_]?\s*free|anomalous)\b/i.test(um[1])) {
            const p = extractSpacePairs(um[2]);
            if (p.length === totPairs.length) {
              uniqPairs = p;
              uniqLine = cand;
            }
          }
        }
        if (!multPairs) {
          const mm = cand.match(multLineRe);
          if (mm?.[1] && mm[2] && !/\banomalous\b/i.test(mm[1])) {
            const p = extractSpacePairs(mm[2]);
            if (p.length === totPairs.length) {
              multPairs = p;
              multLine = cand;
            }
          }
        }
      }

      if (uniqPairs && multPairs) {
        const ctxWindow = rawLines
          .slice(Math.max(0, i - 12), Math.min(rawLines.length, i + 20))
          .join(" ");
        for (let k = 0; k < totPairs.length; k++) {
          const tp = totPairs[k];
          const up = uniqPairs[k];
          const mp = multPairs[k];
          if (!tp || !up || !mp) continue;
          const colLbl = totPairs.length === 1 ? "Data collection" : `Dataset ${k + 1}`;
          checkMultiplicity(
            colLbl,
            `${ln} | ${uniqLine} | ${multLine}`,
            tp,
            up,
            mp,
            `t1-space-mult:${i}:${k}`,
            ctxWindow,
          );
        }
      }
    }
  }

  return findings;
}

const VIAB_CONC_OR_PROSE_HDR_RE =
  /(?:\b(?:mic|mbc|mfc|ic\s*\d+|ec\s*\d+|gi\s*\d+|cc\s*\d+|lc\s*\d+|ld\s*\d+|ed\s*\d+|inhibition\s+constant|inhibitory\s+constant|ki\b|kd\b|km\b|conc(?:entration)?s?|dose|dosage|effects?|mg\s*\/|ug\s*\/|ng\s*\/|pg\s*\/|mm\b|nm\b|cm\b|diameter|zone(?:\s+of)?\s+inhibition|inhibition\s+zone|halo|relative\s+(?:zone|inhibition))\b|(?:^|[\s([/,;])(?:[μµu]m|[μµ]g\s*\/)(?:\b|[\s)\]/,;]|$))/i;

function isNarrativeOrConcCell(raw: string): boolean {
  const s = raw.trim();
  if (s.length > 40) return true;
  if (/(?:\b(?:um|mm|nm|mg\s*\/|ug\s*\/|ng\s*\/|ml\b|hours?|hrs?|days?)\b|(?:^|[\s([/,;\d])(?:[μµ]m|[μµ]g\s*\/)(?:\b|[\s)\]/,;]|$))/i.test(s)) return true;
  const words = s.match(/[A-Za-z]{3,}/g);
  return (words?.length ?? 0) >= 3;
}

function isViabHdr(h: string): boolean {
  if (h.length > 80) return false;
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    !VIAB_CONC_OR_PROSE_HDR_RE.test(h) &&
    !/\b(?:change|diff|delta|Δ|reduction|decrease|increase|log)\b/i.test(h) &&
    /\b(?:cell\s+viabilit\w*|viabilit\w*|viable\s+cells?|live\s+cells?|cell\s+survival|survival\s+rate)\b/i.test(h)
  );
}

function isMortHdr(h: string): boolean {
  if (h.length > 80) return false;
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    !VIAB_CONC_OR_PROSE_HDR_RE.test(h) &&
    !/\b(?:change|diff|delta|Δ|log|hazard|odds|ratio|index|deaths|count|number|observed|expected|excess|cases|rate\s+per\s+10)\b/i.test(h) &&
    /\b(?:mortalit\w*|cell\s+death|dead\s+cells?|death\s+rate|lethality)\b/i.test(h)
  );
}

function isCytoInhibHdr(h: string): boolean {
  if (h.length > 80) return false;
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    !VIAB_CONC_OR_PROSE_HDR_RE.test(h) &&
    !/\b(?:change|diff|delta|Δ|log|ratio|index)\b/i.test(h) &&
    /\b(?:cytotox\w*|inhibit(?:ion|ory)?(?:\s+rate)?|lysis|hemolys\w*|haemolys\w*)\b/i.test(h)
  );
}

function isSpikedHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    /\b(?:spiked|added|nominal|theoretical|expected\s+conc|known\s+conc)\b/i.test(h) &&
    !/\brecovery\b/i.test(h)
  );
}

function isMeasuredHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    /\b(?:measured|found|detected|observed|determined|recovered\s+conc|quantified)\b/i.test(h) &&
    !/\brecovery\s*\(?%\)?|%\s*recovery/i.test(h)
  );
}

function isBaselineHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    /\b(?:baseline|unspiked|endogenous|initial|original|basal|background)\b/i.test(h)
  );
}

function isRecoveryHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    /\b(?:spike\s+recovery|recovery(?:\s+rate)?|%\s*recovery|recovery\s*\(?\s*%\s*\)?)\b/i.test(h) &&
    !/\b(?:conc|pg|ng|μg|ug|mg)\b/i.test(h)
  );
}

export function scanMolbioViabilityElisaBounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:viabilit\w*|cytotox\w*|mortalit\w*|cell\s+death|hemolys\w*|haemolys\w*|lysis|inhibit\w*|elisa|spike\w*|recovery|mtt|cck-?8|ldh|trypan)\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const tables = parseTables(norm);

  for (let tIdx = 0; tIdx < tables.length; tIdx++) {
    const tbl = tables[tIdx];
    if (!tbl) continue;
    const tblCtx = `${tbl.caption} ${tbl.mergedHeaders.join(" ")} ${tbl.foot}`;
    const hdrs = tbl.mergedHeaders;
    const leafs = tbl.leafHeaders;

    const viabCol = hdrs.findIndex(
      (h, i) => !VIAB_CONC_OR_PROSE_HDR_RE.test(h) && (isViabHdr(leafs[i] ?? "") || isViabHdr(h)),
    );
    const rawMortCol = hdrs.findIndex(
      (h, i) => i !== viabCol && !VIAB_CONC_OR_PROSE_HDR_RE.test(h) && (isMortHdr(leafs[i] ?? "") || isMortHdr(h)),
    );
    const cytoCol = hdrs.findIndex(
      (h, i) => i !== viabCol && !VIAB_CONC_OR_PROSE_HDR_RE.test(h) && (isCytoInhibHdr(leafs[i] ?? "") || isCytoInhibHdr(h)),
    );
    const mortHdrStr = rawMortCol >= 0 ? `${hdrs[rawMortCol] ?? ""} ${leafs[rawMortCol] ?? ""}` : "";
    const mortIsPctOrBioassay =
      rawMortCol >= 0 &&
      (/%|\bpercent(?:age)?\b/i.test(mortHdrStr) ||
        viabCol >= 0 ||
        cytoCol >= 0 ||
        /\b(?:cell\s+death|dead\s+cells?|mtt|cck-?8|ldh|trypan|apoptos\w*|necrosis|larva\w*|insect|fish|zebrafish|daphnia|mice|mouse|rat|rats|in\s+vitro|assay)\b/i.test(
          tblCtx,
        ));
    const mortCol = mortIsPctOrBioassay ? rawMortCol : -1;
    const compCol = mortCol >= 0 ? mortCol : cytoCol;

    const dualAssayGuard =
      /\bldh\b/i.test(tblCtx) && /\b(?:mtt|cck-?8|xtt|wst-?1|mts|alamar|resazurin|atp)\b/i.test(tblCtx);

    for (let r = 0; r < tbl.rows.length; r++) {
      const row = tbl.rows[r] ?? [];
      const label = (row[0] ?? "").trim() || `Row ${r + 1}`;
      if (SUMMARY_OR_STAT_ROW_RE.test(label)) continue;

      const vRaw = viabCol >= 0 ? (row[viabCol] ?? "") : "";
      const mRaw = mortCol >= 0 ? (row[mortCol] ?? "") : "";
      const cRaw = cytoCol >= 0 ? (row[cytoCol] ?? "") : "";
      const vNum = viabCol >= 0 && !isNarrativeOrConcCell(vRaw) ? parseLeadingNum(vRaw) : null;
      const mIsCountPct = /^\s*\d[\d,]*\s*\(\s*\d+(?:\.\d+)?\s*%\s*\)/.test(mRaw);
      const mNum =
        mortCol >= 0 && !isNarrativeOrConcCell(mRaw) && !mIsCountPct ? parseLeadingNum(mRaw) : null;
      const cNum = cytoCol >= 0 && !isNarrativeOrConcCell(cRaw) ? parseLeadingNum(cRaw) : null;

      if (vNum) {
        const negThresh = vNum.sd !== undefined ? -Math.max(2.0, vNum.sd) : -0.5;
        if (vNum.val + vNum.halfUlp < negThresh) {
          pushFinding(`viab-neg:${tIdx}:${r}`, {
            id: `molbio-viab-neg-${findings.length + 1}`,
            detector: "molbio_viability_elisa_bounds",
            label: `Impossible negative cell viability (${label})`,
            severity: "CRITICAL",
            excerpt: row.join(" | ").slice(0, 220),
            reported: `Viability = ${vNum.raw}`,
            computed: "Cell viability must be ≥ 0%",
            explanation: `Reported cell viability (${vNum.raw}) is strictly negative beyond rounding and assay noise.`,
            assumption: "Column reports cell viability (%) rather than percentage change from baseline.",
          });
        }
      }

      if (mNum) {
        const upperLimit = mNum.sd !== undefined ? 100 + Math.max(2.0, 1.5 * mNum.sd) : 100.5;
        if (mNum.val - mNum.halfUlp > upperLimit && mNum.val < 1000) {
          pushFinding(`mort-over:${tIdx}:${r}`, {
            id: `molbio-mort-over-${findings.length + 1}`,
            detector: "molbio_viability_elisa_bounds",
            label: `Mortality / cell death exceeds 100% (${label})`,
            severity: "CRITICAL",
            excerpt: row.join(" | ").slice(0, 220),
            reported: `Mortality / death = ${mNum.raw}`,
            computed: "Mortality / cell death must lie in [0%, 100%]",
            explanation: `Reported mortality/cell death (${mNum.raw}) exceeds 100%, which is mathematically impossible.`,
            assumption: "Column reports bounded percentage mortality or dead cells.",
          });
        } else if (mNum.val + mNum.halfUlp < (mNum.sd !== undefined ? -Math.max(2.0, mNum.sd) : -0.5)) {
          pushFinding(`mort-neg:${tIdx}:${r}`, {
            id: `molbio-mort-neg-${findings.length + 1}`,
            detector: "molbio_viability_elisa_bounds",
            label: `Impossible negative mortality / cell death (${label})`,
            severity: "CRITICAL",
            excerpt: row.join(" | ").slice(0, 220),
            reported: `Mortality / death = ${mNum.raw}`,
            computed: "Mortality / cell death must be ≥ 0%",
            explanation: `Reported mortality/cell death (${mNum.raw}) is strictly negative.`,
            assumption: "Column reports percentage mortality or dead cells.",
          });
        }
      }

      if (cNum) {
        const cytoUpper = cNum.sd !== undefined ? 100 + Math.max(8.0, 2.0 * cNum.sd) : 108.0;
        if (cNum.val - cNum.halfUlp > cytoUpper && cNum.val < 1000) {
          pushFinding(`cyto-over:${tIdx}:${r}`, {
            id: `molbio-cyto-over-${findings.length + 1}`,
            detector: "molbio_viability_elisa_bounds",
            label: `Bounded cytotoxicity / lysis / inhibition exceeds 100% (${label})`,
            severity: cNum.val > 115 ? "CRITICAL" : "HIGH",
            excerpt: row.join(" | ").slice(0, 220),
            reported: `${leafs[cytoCol] || "Cytotoxicity/Inhibition"} = ${cNum.raw}`,
            computed: "Bounded inhibition / lysis / cytotoxicity ≤ 100% (allowing assay-noise tolerance)",
            explanation: `Reported ${leafs[cytoCol] || "cytotoxicity/inhibition"} (${cNum.raw}) exceeds 100% well beyond normal assay-control noise.`,
            assumption: "Column reports percentage inhibition, lysis, hemolysis, or cytotoxicity on a 0–100% scale.",
          });
        }
      }

      const compNum = compCol === mortCol ? mNum : cNum;
      if (vNum && compNum && !dualAssayGuard) {
        const isProlifClean = vNum.val > 100 && compNum.val <= 5 && compNum.val >= -15;
        if (!isProlifClean && vNum.val >= 0 && compNum.val >= 0) {
          const sum = vNum.val + compNum.val;
          const ulp = vNum.halfUlp + compNum.halfUlp;
          const sdSlack =
            vNum.sd !== undefined || compNum.sd !== undefined
              ? Math.max(2.5, 1.5 * Math.hypot(vNum.sd ?? 0, compNum.sd ?? 0))
              : 1.5;
          if (Math.abs(sum - 100) > ulp + sdSlack) {
            pushFinding(`viab-comp:${tIdx}:${r}`, {
              id: `molbio-viab-comp-${findings.length + 1}`,
              detector: "molbio_viability_elisa_bounds",
              label: `Complementary viability + cytotoxicity/mortality fails 100% closure (${label})`,
              severity: Math.abs(sum - 100) > 8 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `Viability = ${vNum.raw}, ${leafs[compCol] || "Cytotoxicity/Mortality"} = ${compNum.raw}`,
              computed: `Sum = ${sum.toFixed(2)}% (expected 100%)`,
              explanation: `Complementary viability (${vNum.raw}) and ${leafs[compCol] || "cytotoxicity/mortality"} (${compNum.raw}) sum to ${sum.toFixed(2)}%, deviating from 100% by ${Math.abs(sum - 100).toFixed(2)} percentage points.`,
              assumption:
                "Viability and cytotoxicity/mortality are complementary percentages from the same single-assay condition.",
            });
          }
        }
      }
    }

    const spikeCol = hdrs.findIndex((h, i) => isSpikedHdr(leafs[i] ?? "") || isSpikedHdr(h));
    const measCol = hdrs.findIndex((h, i) => isMeasuredHdr(leafs[i] ?? "") || isMeasuredHdr(h));
    const baseCol = hdrs.findIndex((h, i) => isBaselineHdr(leafs[i] ?? "") || isBaselineHdr(h));
    const recCol = hdrs.findIndex((h, i) => isRecoveryHdr(leafs[i] ?? "") || isRecoveryHdr(h));

    if (spikeCol >= 0 && measCol >= 0 && recCol >= 0) {
      const spikeHdrUnit = parseConcUnit(hdrs[spikeCol] ?? "");
      const measHdrUnit = parseConcUnit(hdrs[measCol] ?? "");
      const baseHdrUnit = baseCol >= 0 ? parseConcUnit(hdrs[baseCol] ?? "") : null;

      let inferredZeroBase: NumVal | null = null;
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const label = (row[0] ?? "").trim() || `Row ${r + 1}`;
        if (SUMMARY_OR_STAT_ROW_RE.test(label)) continue;
        const sNum = parseLeadingNum(row[spikeCol] ?? "");
        const mNum = parseLeadingNum(row[measCol] ?? "");
        if (sNum && sNum.val === 0 && mNum && mNum.val >= 0) {
          inferredZeroBase = mNum;
          continue;
        }
        const recNum = parseLeadingNum(row[recCol] ?? "");
        const bNum = baseCol >= 0 ? parseLeadingNum(row[baseCol] ?? "") : null;
        if (!sNum || !mNum || !recNum || sNum.val <= 0) continue;

        const sUnit = parseConcUnit(row[spikeCol] ?? "") ?? spikeHdrUnit;
        const mUnit = parseConcUnit(row[measCol] ?? "") ?? measHdrUnit ?? sUnit;
        const bUnit = (baseCol >= 0 ? parseConcUnit(row[baseCol] ?? "") : null) ?? baseHdrUnit ?? mUnit;

        if (sUnit && mUnit && sUnit.dim !== mUnit.dim) continue;
        const sScale = sUnit ? sUnit.toBase : 1;
        const mScale = mUnit ? mUnit.toBase : sScale;
        const bScale = bUnit ? bUnit.toBase : mScale;

        const baseCandidates: Array<{ bVal: number; bUlp: number; desc: string }> = [];
        if (bNum) {
          baseCandidates.push({
            bVal: bNum.val * bScale,
            bUlp: bNum.halfUlp * bScale,
            desc: `baseline ${bNum.raw}`,
          });
        } else {
          baseCandidates.push({ bVal: 0, bUlp: 0, desc: "zero baseline" });
          if (inferredZeroBase && inferredZeroBase.val > 0) {
            baseCandidates.push({
              bVal: inferredZeroBase.val * mScale,
              bUlp: inferredZeroBase.halfUlp * mScale,
              desc: `unspiked baseline ${inferredZeroBase.raw}`,
            });
          }
        }

        let bestGap = Infinity;
        let bestMid = 0;
        let bestLo = 0;
        let bestHi = 0;

        const sLo = Math.max(1e-30, (sNum.val - sNum.halfUlp) * sScale);
        const sHi = (sNum.val + sNum.halfUlp) * sScale;
        const mLo = (mNum.val - mNum.halfUlp) * mScale;
        const mHi = (mNum.val + mNum.halfUlp) * mScale;

        for (const bc of baseCandidates) {
          const cLo = (100 * (mLo - (bc.bVal + bc.bUlp))) / sHi;
          const cHi = (100 * (mHi - (bc.bVal - bc.bUlp))) / sLo;
          const cMid = computeSpikeRecoveryPct(mNum.val * mScale, sNum.val * sScale, bc.bVal);
          const gap = intervalGap(recNum.val - recNum.halfUlp, recNum.val + recNum.halfUlp, cLo, cHi);
          if (gap < bestGap) {
            bestGap = gap;
            bestMid = cMid;
            bestLo = cLo;
            bestHi = cHi;
          }
        }

        const sdSlack =
          mNum.sd !== undefined || recNum.sd !== undefined
            ? Math.max(2.5, (150 * (mNum.sd ?? 0) * mScale) / (sNum.val * sScale), 1.5 * (recNum.sd ?? 0))
            : 1.5;
        if (bestGap > sdSlack) {
          pushFinding(`elisa-rec:${tIdx}:${r}`, {
            id: `molbio-elisa-rec-${findings.length + 1}`,
            detector: "molbio_viability_elisa_bounds",
            label: `ELISA / assay spike recovery % contradicts measured/spiked ratio (${label})`,
            severity: bestGap > 8 ? "CRITICAL" : "HIGH",
            excerpt: row.join(" | ").slice(0, 220),
            reported: `Spiked = ${sNum.raw}, Measured = ${mNum.raw}${bNum ? `, Baseline = ${bNum.raw}` : ""}, Recovery = ${recNum.raw}`,
            computed: `Recovery = ${bestMid.toFixed(2)}% (rounding band [${bestLo.toFixed(2)}%, ${bestHi.toFixed(2)}%])`,
            explanation: `From spiked (${sNum.raw}) and measured (${mNum.raw}) concentrations, spike recovery is ${bestMid.toFixed(2)}%, contradicting reported ${recNum.raw} by ${bestGap.toFixed(2)} percentage points beyond ±0.5 ULP rounding.`,
            assumption: "Recovery (%) = 100 × (Measured − Baseline) / Spiked in matched concentration units.",
          });
        }
      }
    }
  }

  return findings;
}

interface IclacEntry {
  name: string;
  nameRe: RegExp;
  claimedOriginRe: RegExp;
  claimedLabel: string;
  actualIdentity: string;
  specificCaveatRe: RegExp;
}

const ICLAC_CELL_LINES: IclacEntry[] = [
  {
    name: "HEp-2",
    nameRe: /\bHEp-?2\b/,
    claimedOriginRe: /\b(?:laryn(?:x|geal)|epidermoid\s+carcinoma|head\s+and\s+neck|throat\s+cancer)\b/i,
    claimedLabel: "laryngeal / epidermoid carcinoma",
    actualIdentity: "HeLa (cervical adenocarcinoma)",
    specificCaveatRe: /\b(?:HeLa|ICLAC|misidentif\w*|cross[- ]?contaminat\w*)\b/i,
  },
  {
    name: "KB",
    nameRe: /\bKB\s+(?:cells?|cell\s+line|human\s+(?:oral|epidermoid|nasopharyngeal|carcinoma))\b/,
    claimedOriginRe: /\b(?:oral|mouth|epidermoid|nasopharyngeal|epidermal)\s+(?:squamous\s+)?(?:carcinoma|cancer|cell)/i,
    claimedLabel: "oral / epidermoid / nasopharyngeal carcinoma",
    actualIdentity: "HeLa (cervical adenocarcinoma)",
    specificCaveatRe: /\b(?:HeLa|ICLAC|misidentif\w*|cross[- ]?contaminat\w*)\b/i,
  },
  {
    name: "WISH",
    nameRe: /\bWISH\s+(?:cells?|cell\s+line|human\s+amnion)\b/,
    claimedOriginRe: /\b(?:amnion|amniotic)\b/i,
    claimedLabel: "human amnion epithelial cells",
    actualIdentity: "HeLa (cervical adenocarcinoma)",
    specificCaveatRe: /\b(?:HeLa|ICLAC|misidentif\w*|cross[- ]?contaminat\w*)\b/i,
  },
  {
    name: "Chang liver",
    nameRe: /\bChang\s+[Ll]iver\b/,
    claimedOriginRe: /\b(?:normal\s+(?:human\s+)?(?:liver|hepatic|hepatocyte)|human\s+(?:liver|hepatic|hepatocyte)|non[- ]?tumorigenic\s+liver|liver\s+(?:epithelial\s+)?cells?)\b/i,
    claimedLabel: "normal human liver / hepatocytes",
    actualIdentity: "HeLa (cervical adenocarcinoma)",
    specificCaveatRe: /\b(?:HeLa|ICLAC|misidentif\w*|cross[- ]?contaminat\w*)\b/i,
  },
  {
    name: "INT 407",
    nameRe: /\b(?:INT[- ]?407|Intestine[- ]?407)\b/i,
    claimedOriginRe: /\b(?:intestin(?:e|al)|jejunum|ileum|embryonic\s+intestin\w*)\b/i,
    claimedLabel: "human embryonic intestinal epithelial cells",
    actualIdentity: "HeLa (cervical adenocarcinoma)",
    specificCaveatRe: /\b(?:HeLa|ICLAC|misidentif\w*|cross[- ]?contaminat\w*)\b/i,
  },
  {
    name: "MDA-MB-435",
    nameRe: /\bMDA-MB-435S?\b/i,
    claimedOriginRe: /\b(?:breast\s+(?:cancer|carcinoma|adenocarcinoma|tumor)|mammary\s+(?:carcinoma|cancer|epithelial))\b/i,
    claimedLabel: "human breast cancer",
    actualIdentity: "M14 (melanoma)",
    specificCaveatRe: /\b(?:M14|melanoma|ICLAC|misidentif\w*|cross[- ]?contaminat\w*)\b/i,
  },
  {
    name: "ECV304",
    nameRe: /\bECV-?304\b/i,
    claimedOriginRe: /\b(?:endothelial|huvec|umbilical\s+vein)\b/i,
    claimedLabel: "human umbilical vein endothelial cells",
    actualIdentity: "T24 (bladder carcinoma)",
    specificCaveatRe: /\b(?:T24|bladder|ICLAC|misidentif\w*|cross[- ]?contaminat\w*)\b/i,
  },
  {
    name: "L-02 / LO2",
    nameRe: /\b(?:L-02|LO2|HL-?7702)\b(?=\s*(?:cells?|cell\s+line|human|normal|liver|hepat|\(|,|and\b))/,
    claimedOriginRe: /\b(?:normal\s+(?:human\s+)?(?:liver|hepatic|hepatocyte)|human\s+(?:normal\s+)?(?:liver|hepatic|hepatocyte)|immortalized\s+(?:human\s+)?hepatocyte)\b/i,
    claimedLabel: "normal human liver / hepatocytes",
    actualIdentity: "HeLa (cervical adenocarcinoma)",
    specificCaveatRe: /\b(?:HeLa|ICLAC|misidentif\w*|cross[- ]?contaminat\w*)\b/i,
  },
  {
    name: "BEL-7402",
    nameRe: /\bBEL-?7402\b/i,
    claimedOriginRe: /\b(?:hepatocellular\s+carcinoma|hcc\b|hepatoma|liver\s+cancer|hepatic\s+carcinoma)\b/i,
    claimedLabel: "human hepatocellular carcinoma",
    actualIdentity: "HeLa (cervical adenocarcinoma)",
    specificCaveatRe: /\b(?:HeLa|ICLAC|misidentif\w*|cross[- ]?contaminat\w*)\b/i,
  },
  {
    name: "SMMC-7721",
    nameRe: /\bSMMC-?7721\b/i,
    claimedOriginRe: /\b(?:hepatocellular\s+carcinoma|hcc\b|hepatoma|liver\s+cancer|hepatic\s+carcinoma)\b/i,
    claimedLabel: "human hepatocellular carcinoma",
    actualIdentity: "HeLa (cervical adenocarcinoma)",
    specificCaveatRe: /\b(?:HeLa|ICLAC|misidentif\w*|cross[- ]?contaminat\w*)\b/i,
  },
  {
    name: "BGC-823",
    nameRe: /\bBGC-?823\b/i,
    claimedOriginRe: /\b(?:gastric\s+(?:cancer|carcinoma|adenocarcinoma|tumor)|stomach\s+cancer)\b/i,
    claimedLabel: "human gastric carcinoma",
    actualIdentity: "HeLa (cervical adenocarcinoma)",
    specificCaveatRe: /\b(?:HeLa|ICLAC|misidentif\w*|cross[- ]?contaminat\w*)\b/i,
  },
  {
    name: "MGC-803",
    nameRe: /\bMGC-?803\b/i,
    claimedOriginRe: /\b(?:gastric\s+(?:cancer|carcinoma|adenocarcinoma|tumor)|stomach\s+cancer)\b/i,
    claimedLabel: "human gastric carcinoma",
    actualIdentity: "HeLa (cervical adenocarcinoma / hybrid)",
    specificCaveatRe: /\b(?:HeLa|ICLAC|misidentif\w*|cross[- ]?contaminat\w*)\b/i,
  },
  {
    name: "SGC-7901",
    nameRe: /\bSGC-?7901\b/i,
    claimedOriginRe: /\b(?:gastric\s+(?:cancer|carcinoma|adenocarcinoma|tumor)|stomach\s+cancer)\b/i,
    claimedLabel: "human gastric carcinoma",
    actualIdentity: "HeLa (cervical adenocarcinoma)",
    specificCaveatRe: /\b(?:HeLa|ICLAC|misidentif\w*|cross[- ]?contaminat\w*)\b/i,
  },
];

function extractOligoSequence(cell: string, isExplicitOligoCol: boolean): { seq: string; hasEndpoints: boolean } | null {
  let s = cell.trim();
  if (!s || s.length < 12) return null;

  s = s
    .replace(/\[[^\]]{1,20}\]/g, "")
    .replace(/\/[35][^/]{1,20}\//g, "")
    .replace(/^(?:FAM|HEX|VIC|ROX|CY[35]|TAMRA|JOE|TET|BIO|PHOS|DIG)[-–—_\s]+/i, "")
    .replace(/[-–—_\s]+(?:TAMRA|BHQ-?[123]|MGB|NFQ|IABkFQ|DABCYL|CY[35]|SH|NH2|PHOS)$/i, "")
    .replace(/^(?:F(?:orward|wd)?|R(?:everse|ev)?|Sense|Antisense|Probe|F\d+|R\d+)\s*[-–—:]\s*/i, "")
    .replace(
      /^(?:F(?:orward|wd)?|R(?:everse|ev)?|Sense|Antisense|Probe|F\d+|R\d+)\s+(?=(?:5['′’]\s*[-–—]?\s*)?[ACGTUacgtu]{10})/i,
      "",
    )
    .trim();

  const endpointM = s.match(
    /(?:5['′’]\s*[-–—]?\s*)([A-Za-z\s-]{12,180}?)(?:\s*[-–—]?\s*3['′’])/,
  );
  if (endpointM?.[1]) {
    const body = endpointM[1].replace(/[\s-]/g, "").toUpperCase();
    if (body.length >= 12 && /^[A-Z]+$/.test(body)) {
      return { seq: body, hasEndpoints: true };
    }
  }

  if (!isExplicitOligoCol) return null;
  const bare = s
    .replace(/^5['′’]\s*[-–—]?\s*/, "")
    .replace(/\s*(?:[-–—]\s*)?3['′’]$/, "")
    .replace(/[\s-]/g, "")
    .toUpperCase();
  if (bare.length < 12 || bare.length > 180 || !/^[A-Z]+$/.test(bare)) return null;
  let acgtu = 0;
  for (let i = 0; i < bare.length; i++) {
    const ch = bare.charAt(i);
    if (ch === "A" || ch === "C" || ch === "G" || ch === "T" || ch === "U") acgtu++;
  }
  if (acgtu / bare.length < 0.7) return null;
  return { seq: bare, hasEndpoints: false };
}

function extractOligoSequences(cell: string, isExplicitOligoCol: boolean): Array<{ seq: string; hasEndpoints: boolean }> {
  const s = cell.trim();
  if (!s || s.length < 12) return [];
  const dirRe = /(?:^|[\s,;]+|(?<=[ACGTUacgtu3'′’]))(?:F(?:orward|wd)?|R(?:everse|ev)?|Sense|Antisense|Probe)\s*[-–—:]\s*/gi;
  const matches = [...s.matchAll(dirRe)];
  if (matches.length >= 2) {
    const out: Array<{ seq: string; hasEndpoints: boolean }> = [];
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      if (!m || m.index === undefined) continue;
      const start = m.index + m[0].length;
      const end = matches[i + 1]?.index ?? s.length;
      const part = s.slice(start, end).trim();
      const parsed = extractOligoSequence(part, isExplicitOligoCol);
      if (parsed) out.push(parsed);
    }
    if (out.length > 0) return out;
  }
  const single = extractOligoSequence(s, isExplicitOligoCol);
  return single ? [single] : [];
}

function isOligoSeqHdr(h: string): boolean {
  return (
    !/\b(?:peptide|amino\s+acid|protein|epitope|aa\s+seq)\b/i.test(h) &&
    /\b(?:primer|oligo(?:nucleotide)?|sequence|probe|sirna|shrna|grna|sgrna|crrna|forward|reverse|sense|antisense)\b/i.test(
      h,
    )
  );
}

function isPrimerLenHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    !/\b(?:amplicon|product|fragment|pcr\s+product|expected\s+size|band\s+size|insert|c?dna\s+size|transcript|gene\s+length|protein)\b/i.test(
      h,
    ) &&
    /\b(?:(?:primer|oligo)\s*length|length\s*(?:\(\s*(?:nt|bp|bases|mer)\s*\))?|^length$|^nt$|^bases$|^mer$)\b/i.test(
      h.trim(),
    )
  );
}

function isGcHdr(h: string): boolean {
  return (
    !STAT_OR_DIFF_HEADER_RE.test(h) &&
    /(?:^|[\s(|])(?:%\s*gc|gc\s*(?:%|content|\(\s*%\s*\))|g\s*\+\s*c\s*(?:%|content|\(\s*%\s*\))?)(?:\b|[\s)/%]|$)/i.test(
      h.trim(),
    )
  );
}

export function scanMolbioReagentCelllineCheck(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const tables = parseTables(norm);

  for (let tIdx = 0; tIdx < tables.length; tIdx++) {
    const tbl = tables[tIdx];
    if (!tbl) continue;
    const hdrs = tbl.mergedHeaders;
    const leafs = tbl.leafHeaders;
    const tblCtx = `${tbl.caption} ${hdrs.join(" ")}`;
    if (/\b(?:peptide|amino\s+acid|protein\s+sequence|epitope)\b/i.test(tblCtx)) continue;

    const seqCols: number[] = [];
    const lenCols: number[] = [];
    const gcCols: number[] = [];
    for (let c = 0; c < hdrs.length; c++) {
      const l = leafs[c] ?? "";
      const h = hdrs[c] ?? "";
      if (isOligoSeqHdr(l) || isOligoSeqHdr(h)) seqCols.push(c);
      if (isPrimerLenHdr(l) || isPrimerLenHdr(h)) lenCols.push(c);
      if (isGcHdr(l) || isGcHdr(h)) gcCols.push(c);
    }

    const validLenCols = lenCols.filter((lc) => {
      const nums = tbl.rows
        .map((r) => parseSciOrDec(r[lc] ?? "")?.val)
        .filter((v): v is number => v !== undefined);
      if (nums.length === 0) return false;
      const hugeCount = nums.filter((v) => v > 70).length;
      if (hugeCount / nums.length >= 0.5 && !/\b(?:primer|oligo)\s*length\b/i.test(hdrs[lc] ?? "")) {
        return false;
      }
      return true;
    });

    const gcIsFraction = new Map<number, boolean>();
    for (const gcCol of gcCols) {
      const hasPctHdr = /%|percent/i.test(hdrs[gcCol] ?? "");
      const vals = tbl.rows
        .map((r) => parseSciOrDec(r[gcCol] ?? ""))
        .filter((v): v is NumVal => v !== null);
      const frac =
        !hasPctHdr &&
        vals.length >= 1 &&
        vals.every((v) => !v.isPercent && v.val > 0 && v.val <= 1);
      gcIsFraction.set(gcCol, frac);
    }

    const activeSeqCols =
      seqCols.length > 0
        ? seqCols
        : hdrs
            .map((_, c) => c)
            .filter((c) => tbl.rows.some((r) => extractOligoSequence(r[c] ?? "", false) !== null));

    if (activeSeqCols.length === 0) continue;

    for (let r = 0; r < tbl.rows.length; r++) {
      const row = tbl.rows[r] ?? [];
      const label = (row[0] ?? "").trim() || `Row ${r + 1}`;
      if (SUMMARY_OR_STAT_ROW_RE.test(label)) continue;

      for (let sIdx = 0; sIdx < activeSeqCols.length; sIdx++) {
        const sc = activeSeqCols[sIdx] ?? -1;
        if (sc < 0) continue;
        const explicitCol = seqCols.includes(sc);
        const extractedList = extractOligoSequences(row[sc] ?? "", explicitCol);
        if (extractedList.length === 0) continue;

        for (let pIdx = 0; pIdx < extractedList.length; pIdx++) {
          const extracted = extractedList[pIdx];
          if (!extracted) continue;
          const stats = computeOligoStats(extracted.seq);
          if (stats.invalidChars.length > 0 && (extracted.hasEndpoints || stats.length >= 12)) {
            pushFinding(`oligo-iupac:${tIdx}:${r}:${sc}:${pIdx}`, {
              id: `molbio-oligo-iupac-${findings.length + 1}`,
              detector: "molbio_reagent_cellline_check",
              label: `Non-IUPAC base characters in oligonucleotide sequence (${label})`,
              severity: "HIGH",
              excerpt: `${label}: ${row[sc]}`.slice(0, 220),
              reported: `${row[sc]} (invalid characters: ${stats.invalidChars.join(", ")})`,
              computed: "Valid IUPAC nucleotide alphabet: A, C, G, T, U, R, Y, S, W, K, M, B, D, H, V, N, I",
              explanation: `Oligonucleotide sequence "${extracted.seq}" contains non-IUPAC character(s) (${stats.invalidChars.join(", ")}), indicating a typographical or OCR corruption in the primer table.`,
              assumption: "Column contains nucleotide primer/probe sequences rather than peptide sequences.",
            });
          }

          if (extractedList.length > 1 || stats.invalidChars.length > 0 || stats.length < 12) continue;

          const pairedLenCol =
            validLenCols.length === 1 && activeSeqCols.length === 1
              ? (validLenCols[0] ?? -1)
              : (validLenCols.find((lc) => lc > sc && lc <= sc + 3) ?? -1);

          if (pairedLenCol >= 0) {
            const repLen = parseLeadingNum(row[pairedLenCol] ?? "");
            if (repLen && Number.isInteger(repLen.val) && repLen.val >= 8 && repLen.val <= 200) {
              if (repLen.val !== stats.length) {
                pushFinding(`oligo-len:${tIdx}:${r}:${sc}`, {
                  id: `molbio-oligo-len-${findings.length + 1}`,
                  detector: "molbio_reagent_cellline_check",
                  label: `Primer/oligo reported length contradicts base count (${label})`,
                  severity: Math.abs(repLen.val - stats.length) >= 2 ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `Length = ${repLen.raw} nt, Sequence = ${extracted.seq}`,
                  computed: `Exact base count = ${stats.length} nt`,
                  explanation: `The printed oligonucleotide sequence "${extracted.seq}" has ${stats.length} nucleotides, contradicting reported length ${repLen.raw} nt.`,
                  assumption: "Length column reports the nucleotide length of the paired primer/oligo sequence rather than PCR amplicon size.",
                });
              }
            }
          }

          const pairedGcCol =
            gcCols.length === 1 && activeSeqCols.length === 1
              ? (gcCols[0] ?? -1)
              : (gcCols.find((gc) => gc > sc && gc <= sc + 4) ?? -1);

          if (pairedGcCol >= 0) {
            const repGc = parseLeadingNum(row[pairedGcCol] ?? "");
            if (repGc) {
              const isFrac = gcIsFraction.get(pairedGcCol) ?? false;
              const gcVal = isFrac ? repGc.val * 100 : repGc.val;
              const gcHalf = isFrac ? repGc.halfUlp * 100 : repGc.halfUlp;
              if (gcVal >= 0 && gcVal <= 100) {
                const gap = intervalGap(
                  stats.gcMinPct,
                  stats.gcMaxPct,
                  gcVal - gcHalf,
                  gcVal + gcHalf,
                );
                if (gap > 0.15) {
                  const expStr =
                    stats.degenerateCount > 0
                      ? `[${stats.gcMinPct.toFixed(2)}%, ${stats.gcMaxPct.toFixed(2)}%]`
                      : `${stats.gcExactPct.toFixed(2)}% (${stats.gcCount}/${stats.length})`;
                  pushFinding(`oligo-gc:${tIdx}:${r}:${sc}`, {
                    id: `molbio-oligo-gc-${findings.length + 1}`,
                    detector: "molbio_reagent_cellline_check",
                    label: `Primer/oligo GC% contradicts sequence composition (${label})`,
                    severity: gap > 5 ? "CRITICAL" : "HIGH",
                    excerpt: row.join(" | ").slice(0, 220),
                    reported: `GC = ${repGc.raw}, Sequence = ${extracted.seq}`,
                    computed: `Exact GC% = ${expStr}`,
                    explanation: `From "${extracted.seq}" (length ${stats.length}), GC content is ${expStr}, contradicting reported ${repGc.raw} by ${gap.toFixed(2)} percentage points beyond ±0.5 ULP rounding.`,
                    assumption: "GC% is computed as 100 × (G + C) / length over the printed oligonucleotide sequence.",
                  });
                }
              }
            }
          }
        }
      }
    }
  }

  const docHasGlobalAuthCaveat =
    /\b(?:ICLAC|register\s+of\s+misidentified|misidentified\s+cell\s+lines?|cell\s+line\s+misidentification|cross[- ]?contaminated\s+cell\s+lines?)\b/i.test(
      norm,
    );
  const docIsReviewArticle =
    /\b(?:this\s+review|review\s+article|narrative\s+review|systematic\s+review|scoping\s+review|literature\s+review|in\s+this\s+review|reviewed\s+herein)\b/i.test(
      norm,
    ) &&
    !/\b(?:cells?\s+were\s+(?:purchased|obtained|acquired|cultured|maintained|grown|seeded|treated)|were\s+purchased\s+from\s+(?:atcc|the\s+cell\s+bank|chinese\s+academy))\b/i.test(
      norm,
    );

  if (!docHasGlobalAuthCaveat && !docIsReviewArticle) {
    const authNearRe =
      /\b(?:STR\s+(?:profil\w*|authenticat\w*|verif\w*|genotyp\w*)|short\s+tandem\s+repeat|authenticat(?:ed|ion)\s+(?:by|via|using)\s+STR|misidentif\w*|cross[- ]?contaminat\w*|contaminat(?:ed|ion)\s+(?:with|by))\b/i;
    const thirdPartyCiteRe =
      /\b(?:et\s+al\.?|previous(?:ly)?\s+(?:study|studies|report\w*|shown|demonstrated)|prior\s+stud(?:y|ies)|reported\s+that|showed\s+that|demonstrated\s+that|found\s+that|observed\s+that|according\s+to)\b/i;

    for (const entry of ICLAC_CELL_LINES) {
      const globalRe = new RegExp(entry.nameRe.source, "gi");
      for (const m of norm.matchAll(globalRe)) {
        const idx = m.index ?? 0;
        const sentStart = Math.max(0, norm.lastIndexOf(".", idx) + 1, norm.lastIndexOf("\n", idx) + 1);
        const nextDot = norm.indexOf(".", idx + m[0].length);
        const nextNl = norm.indexOf("\n", idx + m[0].length);
        const sentEnd = Math.min(
          norm.length,
          nextDot === -1 ? norm.length : nextDot + 1,
          nextNl === -1 ? norm.length : nextNl,
        );
        const sentence = norm.slice(sentStart, sentEnd);
        if (thirdPartyCiteRe.test(sentence)) continue;

        const localCtx = norm.slice(Math.max(0, idx - 260), Math.min(norm.length, idx + m[0].length + 260));
        const wideCtx = norm.slice(Math.max(0, idx - 650), Math.min(norm.length, idx + m[0].length + 650));

        if (!entry.claimedOriginRe.test(localCtx)) continue;
        if (entry.specificCaveatRe.test(wideCtx) || authNearRe.test(wideCtx)) continue;

        pushFinding(`iclac:${entry.name}`, {
          id: `molbio-iclac-${findings.length + 1}`,
          detector: "molbio_reagent_cellline_check",
          label: `ICLAC commonly misidentified cell line "${entry.name}" described as ${entry.claimedLabel} without caveat`,
          severity: "MEDIUM",
          excerpt: snippetAt(norm, idx, m[0].length).slice(0, 220),
          reported: `"${m[0]}" presented in context of ${entry.claimedLabel}`,
          computed: `ICLAC Register: ${entry.name} is widely documented as misidentified / cross-contaminated (${entry.actualIdentity})`,
          explanation: `The cell line ${entry.name} is listed in the ICLAC Register of Misidentified Cell Lines as ${entry.actualIdentity}, yet is described here as ${entry.claimedLabel} without mentioning misidentification, ${entry.actualIdentity.split(" ")[0]}, or STR authentication caveats.`,
          assumption:
            "Advisory reagent-integrity check; confirm whether authentic original stock or STR profiling documentation exists in supplementary methods.",
        });
        break;
      }
    }
  }

  return findings;
}

export function scanFieldMolbioStruct(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  return [
    ...scanMolbioEnzymeKinetics(text),
    ...scanMolbioQpcrFoldChange(text),
    ...scanMolbioCellFlowPartition(text),
    ...scanMolbioStructTable1Closure(text),
    ...scanMolbioViabilityElisaBounds(text),
    ...scanMolbioReagentCelllineCheck(text),
  ];
}
