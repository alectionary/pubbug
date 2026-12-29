import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
  isSci: boolean;
  hasSpread: boolean;
}

interface ParsedTable {
  caption: string;
  headers: string[];
  leafHeaders: string[];
  superHeaders: string[];
  rows: string[][];
  lineIdx: number;
}

const SUMMARY_ROW_RE =
  /^(?:mean|average|avg\.?|grand\s+mean|overall\s+mean|arithmetic\s+mean|min(?:imum)?|max(?:imum)?|median|sd|s\.d\.|std\.?\s*dev\.?|se|s\.e\.|sem|se\s*\([md]\)|c\.?d\.?(?:\s*\(|$)|l\.?s\.?d\.?|iqr|range|cv|c\.v\.|rsd|summary|rank|count|n|quartile\s*[123]|p25|p50|p75|diff(?:erence)?|delta|Δ|δ|gain|change|%\s*change|improv(?:e|ement)|p[- ]?val(?:ue)?|f[- ]?val(?:ue)?)\b/i;

const TOTAL_ROW_RE =
  /^(?:total(?:\s+(?:mass|weight|mole|molar|volume|vol|composition|fraction|share|percentage|stream|feed|product|sum))?|sum(?:\s+of\s+components)?|overall\s+total|grand\s+total)(?:\s*\([^)]*\))?$/i;

const COMPARISON_PROSE_RE =
  /\b(?:vs\.?|versus|whereas|while|however|compared\s+(?:to|with)|respectively|ranging\s+from|ranged\s+from|from\s+\d+(?:\.\d+)?\s*%?\s+to\s+\d|between\s+\d+(?:\.\d+)?\s*%?\s+and\s+\d|improved\s+by|increased\s+by|decreased\s+by|reduced\s+by|higher\s+than|lower\s+than|outperform\w*)\b/i;

const NORM_CHAR_RE = /[\u00a0\u2009\u202f\u2007\u2010-\u2014]/;

function normalizeText(text: string): string {
  if (!NORM_CHAR_RE.test(text)) return text;
  return text
    .replace(/[\u00a0\u2009\u202f\u2007]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-")
    .replace(/[\u2010\u2011]/g, "-");
}

interface SharedEeContext {
  norm: string;
  tables?: ParsedTable[];
}

function getSharedTables(ctx: SharedEeContext): ParsedTable[] {
  if (!ctx.tables) ctx.tables = parseTables(ctx.norm);
  return ctx.tables;
}

function cleanHeader(raw: string): string {
  return raw
    .replace(/\\documentclass[\s\S]*?\\begin\{document\}/g, "")
    .replace(/\\end\{document\}/g, "")
    .replace(/\\boldsymbol\b|\\mathbf\b|\\mathrm\b|\\text\b|\\mathit\b/g, "")
    .replace(/[$^{}]/g, " ")
    .replace(/[*†‡§]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function intervalGap(aLo: number, aHi: number, bLo: number, bHi: number): number {
  if (aHi < bLo) return bLo - aHi;
  if (aLo > bHi) return aLo - bHi;
  return 0;
}

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 60);
  const end = Math.min(text.length, idx + len + 90);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function parseSciOrDec(raw: string): NumVal | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-")
    .replace(/\u00b7/g, ".")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "")
    .replace(/\s*[*†‡§]+$/g, "")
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
    if (!Number.isFinite(mant) || !Number.isFinite(exp) || Math.abs(exp) > 100) return null;
    const dot = mantStr.indexOf(".");
    const decimals = dot === -1 ? 0 : mantStr.length - dot - 1;
    const scale = Math.pow(10, exp);
    return {
      val: mant * scale,
      raw: cleaned,
      decimals,
      halfUlp: 0.5 * Math.pow(10, -decimals) * scale,
      isPercent: false,
      isSci: true,
      hasSpread: false,
    };
  }

  const sciSup = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[×xX*]\s*10([⁻⁺+-]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)$/,
  );
  if (sciSup?.[1] && sciSup[2]) {
    const supMap: Record<string, string> = {
      "⁻": "-",
      "⁺": "+",
      "-": "-",
      "+": "+",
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
    const expStr = sciSup[2].replace(/./g, (ch) => supMap[ch] ?? ch);
    const mantStr = sciSup[1].replace(/^\+/, "");
    const exp = Number(expStr);
    const mant = Number(mantStr);
    if (!Number.isFinite(mant) || !Number.isFinite(exp) || Math.abs(exp) > 100) return null;
    const dot = mantStr.indexOf(".");
    const decimals = dot === -1 ? 0 : mantStr.length - dot - 1;
    const scale = Math.pow(10, exp);
    return {
      val: mant * scale,
      raw: cleaned,
      decimals,
      halfUlp: 0.5 * Math.pow(10, -decimals) * scale,
      isPercent: false,
      isSci: true,
      hasSpread: false,
    };
  }

  const sciE = cleaned.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))[eE]([+-]?\d+)$/);
  if (sciE?.[1] && sciE[2]) {
    const mantStr = sciE[1].replace(/^\+/, "");
    const exp = Number(sciE[2]);
    const mant = Number(mantStr);
    if (!Number.isFinite(mant) || !Number.isFinite(exp) || Math.abs(exp) > 100) return null;
    const dot = mantStr.indexOf(".");
    const decimals = dot === -1 ? 0 : mantStr.length - dot - 1;
    const scale = Math.pow(10, exp);
    return {
      val: mant * scale,
      raw: cleaned,
      decimals,
      halfUlp: 0.5 * Math.pow(10, -decimals) * scale,
      isPercent: false,
      isSci: true,
      hasSpread: false,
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
    isSci: false,
    hasSpread: false,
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
  if (/^\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?/.test(cleaned)) return null;

  const ratioColon = cleaned.match(/^(\d+(?:\.\d+)?)\s*:\s*1$/);
  if (ratioColon?.[1]) {
    return parseSciOrDec(ratioColon[1]);
  }

  const multX = cleaned.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[×xX]$/);
  if (multX?.[1]) {
    return parseSciOrDec(multX[1]);
  }

  const pm = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:(?:[eE][+-]?\d+)|(?:\s*[×xX*]\s*10\s*\^?\s*[+-]?\d+))?)\s*(%?)\s*(?:±|\+\/-|\(\s*±|\(\s*\d|\[\s*-?\d)/,
  );
  if (pm?.[1]) {
    const parsed = parseSciOrDec(`${pm[1]}${pm[2] ?? ""}`);
    if (parsed) {
      return {
        ...parsed,
        hasSpread: /(?:±|\+\/-|\[)/.test(cleaned),
      };
    }
  }

  const withUnit = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:(?:[eE][+-]?\d+)|(?:\s*[×xX*]\s*10\s*\^?\s*[+-]?\d+))?)(?:\s*(%))?(?:\s*[*†‡§]+)?\s*(?:db\b|w\b|kw\b|mw\b|gw\b|va\b|kva\b|mva\b|var\b|kvar\b|mvar\b|hz\b|khz\b|mhz\b|ghz\b|bps\b|kbps\b|mbps\b|gbps\b|wh|mwh|kwh|mah|ah\b|v\b|mv\b|s\b|sec\b|ms\b|us\b|μs\b|µs\b|ns\b|min\b|h\b|hr\b|kg|g\b|mg|m\b|cm\b|mm\b|μm|µm|um\b|pa|mpa|cp\b|cst\b|qps\b|rps\b|tps\b|req|ops|tx\b|jobs|kb\b|mb\b|gb\b|tb\b|b\b|x\b)/i,
  );
  if (withUnit?.[1]) {
    return parseSciOrDec(`${withUnit[1]}${withUnit[2] ?? ""}`);
  }
  return null;
}

function isLikelyHeaderRow(cells: string[]): boolean {
  let nonEmpty = 0;
  let numeric = 0;
  for (const c of cells) {
    const t = c.trim();
    if (!t) continue;
    nonEmpty++;
    if (parseSciOrDec(t) !== null) numeric++;
  }
  return nonEmpty >= 2 && numeric / nonEmpty < 0.4;
}

function buildParsedTable(caption: string, block: string[][], lineIdx: number): ParsedTable | null {
  if (block.length < 2) return null;
  const first = block[0] ?? [];
  const second = block[1];
  let headerRows: string[][] = [first];
  let dataStart = 1;
  if (second && block.length >= 3 && isLikelyHeaderRow(second)) {
    headerRows = [first, second];
    dataStart = 2;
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

  const headers: string[] = [];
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
    headers.push(parts.join(" "));
    leafHeaders.push(leaf || parts[parts.length - 1] || "");
    superHeaders.push(supers.join(" "));
  }

  return { caption, headers, leafHeaders, superHeaders, rows, lineIdx };
}

function parsePipeRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((c) => c.trim());
}

function isMarkdownSepRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  const cells = parsePipeRow(trimmed);
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function parseTables(text: string): ParsedTable[] {
  const lines = text.split(/\r?\n/);
  const tables: ParsedTable[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (line.includes("\t")) {
      const startIdx = i;
      const captionLines: string[] = [];
      for (let k = Math.max(0, i - 5); k < i; k++) {
        const cl = (lines[k] ?? "").trim();
        if (cl && !cl.includes("\t") && cl.length < 360) captionLines.push(cl);
      }
      const block: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").includes("\t")) {
        block.push((lines[i] ?? "").split("\t").map((c) => c.trim()));
        i++;
      }
      const tbl = buildParsedTable(captionLines.join(" ").slice(0, 500), block, startIdx);
      if (tbl) tables.push(tbl);
      continue;
    }

    if (
      line.includes("|") &&
      i + 2 < lines.length &&
      isMarkdownSepRow(lines[i + 1] ?? "")
    ) {
      const startIdx = i;
      const captionLines: string[] = [];
      for (let k = Math.max(0, i - 4); k < i; k++) {
        const cl = (lines[k] ?? "").trim();
        if (cl && !cl.includes("|") && cl.length < 360) captionLines.push(cl);
      }
      const block: string[][] = [parsePipeRow(line)];
      i += 2;
      while (i < lines.length && (lines[i] ?? "").includes("|")) {
        const rl = (lines[i] ?? "").trim();
        if (!rl) break;
        if (!isMarkdownSepRow(rl)) {
          block.push(parsePipeRow(rl));
        }
        i++;
      }
      const tbl = buildParsedTable(captionLines.join(" ").slice(0, 500), block, startIdx);
      if (tbl) tables.push(tbl);
      continue;
    }

    i++;
  }
  return tables;
}

export function computeApparentPower(p: number, q: number): number {
  if (!Number.isFinite(p) || !Number.isFinite(q)) return Number.NaN;
  return Math.hypot(p, q);
}

export function computePowerFactor(p: number, s: number): number {
  if (!Number.isFinite(p) || !Number.isFinite(s) || s <= 0) return Number.NaN;
  return p / s;
}

export function computePowerEfficiencyPct(pOut: number, pIn: number): number {
  if (!Number.isFinite(pOut) || !Number.isFinite(pIn) || pIn <= 0 || pOut < 0) return Number.NaN;
  return (pOut / pIn) * 100;
}

export function computeDbFromLinearPower(ratio: number): number {
  if (!Number.isFinite(ratio) || ratio <= 0) return Number.NaN;
  return 10 * Math.log10(ratio);
}

export function computeDbFromLinearAmplitude(ratio: number): number {
  if (!Number.isFinite(ratio) || ratio <= 0) return Number.NaN;
  return 20 * Math.log10(ratio);
}

export function computeLinearPowerFromDb(db: number): number {
  if (!Number.isFinite(db)) return Number.NaN;
  return Math.pow(10, db / 10);
}

export function computeLinearAmplitudeFromDb(db: number): number {
  if (!Number.isFinite(db)) return Number.NaN;
  return Math.pow(10, db / 20);
}

export function computeShannonCapacityBps(bandwidthHz: number, snrLinear: number): number {
  if (!Number.isFinite(bandwidthHz) || !Number.isFinite(snrLinear) || bandwidthHz <= 0 || snrLinear < 0) {
    return Number.NaN;
  }
  return bandwidthHz * Math.log2(1 + snrLinear);
}

export function computeBatteryEnergyDensityWhKg(
  specificCapacityMahG: number,
  avgVoltageV: number,
): number {
  if (
    !Number.isFinite(specificCapacityMahG) ||
    !Number.isFinite(avgVoltageV) ||
    specificCapacityMahG < 0 ||
    avgVoltageV < 0
  ) {
    return Number.NaN;
  }
  return specificCapacityMahG * avgVoltageV;
}

export function computeCoulombicEfficiencyPct(qDischarge: number, qCharge: number): number {
  if (!Number.isFinite(qDischarge) || !Number.isFinite(qCharge) || qCharge <= 0 || qDischarge < 0) {
    return Number.NaN;
  }
  return (qDischarge / qCharge) * 100;
}

export function computeCapacityRetentionPct(cFinal: number, cInitial: number): number {
  if (!Number.isFinite(cFinal) || !Number.isFinite(cInitial) || cInitial <= 0 || cFinal < 0) {
    return Number.NaN;
  }
  return (cFinal / cInitial) * 100;
}

export function computeRoundTripEfficiencyPct(vePct: number, cePct: number): number {
  if (!Number.isFinite(vePct) || !Number.isFinite(cePct) || vePct < 0 || cePct < 0) {
    return Number.NaN;
  }
  return (vePct * cePct) / 100;
}

export function computeReactorYield(
  conversion: number,
  selectivity: number,
  isPercent = false,
): number {
  if (!Number.isFinite(conversion) || !Number.isFinite(selectivity) || conversion < 0 || selectivity < 0) {
    return Number.NaN;
  }
  return isPercent ? (conversion * selectivity) / 100 : conversion * selectivity;
}

export function computeExergyEfficiencyPct(exergyOut: number, exergyIn: number): number {
  if (!Number.isFinite(exergyOut) || !Number.isFinite(exergyIn) || exergyIn <= 0 || exergyOut < 0) {
    return Number.NaN;
  }
  return (exergyOut / exergyIn) * 100;
}

export function computePeclet(re: number, prOrSc: number): number {
  if (!Number.isFinite(re) || !Number.isFinite(prOrSc) || re < 0 || prOrSc < 0) return Number.NaN;
  return re * prOrSc;
}

export function computeLewis(sc: number, pr: number): number {
  if (!Number.isFinite(sc) || !Number.isFinite(pr) || sc < 0 || pr <= 0) return Number.NaN;
  return sc / pr;
}

export function computeReynolds(
  rhoKgM3: number,
  velocityMs: number,
  lengthM: number,
  muPaS: number,
): number {
  if (
    !Number.isFinite(rhoKgM3) ||
    !Number.isFinite(velocityMs) ||
    !Number.isFinite(lengthM) ||
    !Number.isFinite(muPaS) ||
    rhoKgM3 <= 0 ||
    velocityMs < 0 ||
    lengthM <= 0 ||
    muPaS <= 0
  ) {
    return Number.NaN;
  }
  return (rhoKgM3 * velocityMs * lengthM) / muPaS;
}

export function computeReynoldsKinematic(
  velocityMs: number,
  lengthM: number,
  nuM2S: number,
): number {
  if (
    !Number.isFinite(velocityMs) ||
    !Number.isFinite(lengthM) ||
    !Number.isFinite(nuM2S) ||
    velocityMs < 0 ||
    lengthM <= 0 ||
    nuM2S <= 0
  ) {
    return Number.NaN;
  }
  return (velocityMs * lengthM) / nuM2S;
}

export function computeParallelSpeedup(t1: number, tp: number): number {
  if (!Number.isFinite(t1) || !Number.isFinite(tp) || t1 <= 0 || tp <= 0) return Number.NaN;
  return t1 / tp;
}

export function computeParallelEfficiency(
  speedup: number,
  processors: number,
  asPercent = false,
): number {
  if (!Number.isFinite(speedup) || !Number.isFinite(processors) || processors <= 0 || speedup < 0) {
    return Number.NaN;
  }
  return asPercent ? (speedup / processors) * 100 : speedup / processors;
}

export function computeSpaceSavingsPct(compressionRatio: number): number {
  if (!Number.isFinite(compressionRatio) || compressionRatio <= 0) return Number.NaN;
  return (1 - 1 / compressionRatio) * 100;
}

export function computeLittlesLawConcurrency(throughputPerSec: number, latencySec: number): number {
  if (
    !Number.isFinite(throughputPerSec) ||
    !Number.isFinite(latencySec) ||
    throughputPerSec < 0 ||
    latencySec < 0
  ) {
    return Number.NaN;
  }
  return throughputPerSec * latencySec;
}

export function computeMacroAverage(values: number[]): number {
  if (values.length === 0) return Number.NaN;
  let sum = 0;
  for (const v of values) {
    if (!Number.isFinite(v)) return Number.NaN;
    sum += v;
  }
  return sum / values.length;
}

export function checkPassAtKMonotonic(
  pairs: Array<{ k: number; score: number }>,
  tolerance = 0,
): Array<{ k1: number; score1: number; k2: number; score2: number }> {
  const sorted = pairs
    .filter((p) => Number.isFinite(p.k) && Number.isFinite(p.score) && p.k > 0)
    .toSorted((a, b) => a.k - b.k);
  const violations: Array<{ k1: number; score1: number; k2: number; score2: number }> = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i];
      const b = sorted[j];
      if (!a || !b || a.k >= b.k) continue;
      if (a.score > b.score + tolerance) {
        violations.push({ k1: a.k, score1: a.score, k2: b.k, score2: b.score });
      }
    }
  }
  return violations;
}

function parsePowerUnitScale(s: string): { scale: number; kind: "W" | "var" | "VA" } | null {
  const t = s.toLowerCase();
  if (/\bgva\b/.test(t)) return { scale: 1e9, kind: "VA" };
  if (/\bmva\b/.test(t)) return { scale: 1e6, kind: "VA" };
  if (/\bkva\b/.test(t)) return { scale: 1e3, kind: "VA" };
  if (/\bva\b/.test(t)) return { scale: 1, kind: "VA" };
  if (/\bgvar\b/.test(t)) return { scale: 1e9, kind: "var" };
  if (/\bmvar\b/.test(t)) return { scale: 1e6, kind: "var" };
  if (/\bkvar\b/.test(t)) return { scale: 1e3, kind: "var" };
  if (/\bvar\b/.test(t)) return { scale: 1, kind: "var" };
  if (/\bgw\b/.test(t)) return { scale: 1e9, kind: "W" };
  if (/\bmw\b/.test(s)) return { scale: 1e-3, kind: "W" };
  if (/\bMW\b/.test(s)) return { scale: 1e6, kind: "W" };
  if (/(?:^|[\s([/])(?:μw|µw|uw)\b/i.test(s)) return { scale: 1e-6, kind: "W" };
  if (/\bkw\b/i.test(s)) return { scale: 1e3, kind: "W" };
  if (/(?:^|[\s([/])w(?=$|[\s)\],;])/i.test(s)) return { scale: 1, kind: "W" };
  return null;
}

function parseFreqUnitHz(s: string): number | null {
  if (/\bghz\b/i.test(s)) return 1e9;
  if (/\bmhz\b/i.test(s)) return 1e6;
  if (/\bkhz\b/i.test(s)) return 1e3;
  if (/\bhz\b/i.test(s)) return 1;
  return null;
}

function parseBitrateUnitBps(s: string): number | null {
  if (/\b(?:gbps|gb\/s|gbit\/s)\b/i.test(s)) return 1e9;
  if (/\b(?:mbps|mb\/s|mbit\/s)\b/i.test(s)) return 1e6;
  if (/\b(?:kbps|kb\/s|kbit\/s)\b/i.test(s)) return 1e3;
  if (/\b(?:bps|b\/s|bit\/s|bits\/s)\b/i.test(s) && !/\/\s*hz\b/i.test(s)) return 1;
  return null;
}

function isRunningPageHeaderRow(row: string[]): boolean {
  const joined = row.join(" ").trim();
  if (!joined) return false;
  const first = (row[0] ?? "").trim();
  const last = (row[row.length - 1] ?? "").trim();
  if (/\b(?:chapter|section|appendix|part)\s+\d+\b/i.test(joined) && (/^\d{1,4}$/.test(first) || /^\d{1,4}$/.test(last))) {
    return true;
  }
  if (row.length >= 3 && /^\d{1,4}$/.test(first) && /^\d{1,4}$/.test(last)) {
    const n1 = Number(first);
    const n2 = Number(last);
    if (n2 === n1 + 1 && row.slice(1, -1).some((c) => /[A-Za-z]{4,}/.test(c))) {
      return true;
    }
  }
  return false;
}

function isAxisTickSequenceRow(row: string[]): boolean {
  const joined = row.join(" ").trim();
  if (!joined || /[A-Za-z]/.test(joined)) return false;
  const tokens = joined.match(/[+-]?\d+(?:\.\d+)?/g);
  if (!tokens || tokens.length < 4) return false;
  const vals = tokens.map(Number);
  if (vals.some((v) => !Number.isFinite(v))) return false;
  for (let p = 2; p <= Math.floor(vals.length / 2); p++) {
    if (vals.length % p !== 0) continue;
    if (vals.every((v, idx) => v === vals[idx % p])) {
      return true;
    }
  }
  const step = (vals[1] ?? 0) - (vals[0] ?? 0);
  if (step > 0 && vals.every((v, idx) => idx === 0 || Math.abs(v - (vals[idx - 1] ?? 0) - step) <= 1e-6)) {
    return true;
  }
  return false;
}

const EE_DOC_RE =
  /\b(?:power\s+factor|apparent\s+power|reactive\s+power|active\s+power|real\s+power|kva\b|kvar\b|mva\b|mvar\b|inverter|converter|rectifier|transformer|amplifier|pae\b|antenna|wireless\s+power|db\b|snr\b|sinr\b|awgn|shannon|channel\s+capacity|spectral\s+efficiency|bandwidth|mhz\b|ghz\b|buck|boost|microgrid|ac\s+power)\b/i;

const EE_EFF_GUARD_RE =
  /\b(?:heat\s+pump|cop\b|coefficient\s+of\s+performance|refrigerat|chiller|condensing\s+boiler|lhv\b|lower\s+heating|relative\s+efficiency|normalized\s+efficiency|efficiency\s+(?:improvement|gain|increase|enhancement|ratio)|luminous\s+efficacy|lm\s*\/\s*w|spectral\s+efficiency|bps\s*\/\s*hz|coding\s+efficiency|carnot|quantum\s+efficiency|external\s+quantum|faradaic|amplification\s+efficiency|pcr\s+efficiency|q?rt[- ]?pcr|qpcr|primers?|amplicon|transfection|transformation|knockdown|editing\s+efficiency|encapsulation\s+efficiency|loading\s+efficiency|extraction\s+efficiency|removal\s+efficiency|degradation\s+efficiency|adsorption\s+efficiency|capture\s+efficiency|collection\s+efficiency|coulombic\s+efficiency|irrigation\s+efficiency|water\s+use\s+efficiency|photosynthetic|feed\s+efficiency|growth\s+efficiency|sleep\s+efficiency|diagnostic\s+efficiency|screening\s+efficiency|overpotential|tafel|oer\b|her\b|orr\b|\bmv\b|kwh\s*\/\s*m|energy\s+demand|final\s+energy|primary\s+energy|heating\s+demand|cooling\s+demand)\b/i;

const EE_EFF_CTX_RE =
  /\b(?:converter|inverter|rectifier|buck|boost|flyback|transformer|amplifier|pae\b|power[- ]added\s+efficiency|drain\s+efficiency|antenna|radiation\s+efficiency|wireless\s+power|wpt\b|dc-?dc|ac-?dc|dc-?ac|motor|generator|power\s+supply|power\s+stage|power\s+transfer|power\s+conversion|rf\b|microgrid|smps)\b/i;

const HARMONIC_DISTORTION_RE =
  /\b(?:thd\b|total\s+harmonic|harmonic\s+distortion|non[- ]?linear\s+load|distortion\s+power|non[- ]?sinusoidal|displacement\s+power\s+factor|dpf\b)\b/i;

const MIMO_GUARD_RE =
  /\b(?:mimo|mu[- ]?mimo|massive\s+mimo|multi[- ]?antenna|spatial\s+(?:stream|multiplex|channel)|n[_\s]?t\s*[=×x]\s*[2-9]|n[_\s]?r\s*[=×x]\s*[2-9]|[2-9]\s*[×x]\s*[2-9]\s*(?:mimo|antenna)?|dual[- ]?polar|sum[- ]?rate|multi[- ]?user|wdm\b|sdm\b|oam\b|antennas?\s*=\s*[2-9]|streams?\s*=\s*[2-9]|subcarriers?|eb\s*\/\s*n[0o])\b/i;

function scanEngEePowerRfImpl(shared: SharedEeContext): AdvancedFinding[] {
  const norm = shared.norm;
  if (!EE_DOC_RE.test(norm)) return [];
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = getSharedTables(shared);
  const docHasHarmonics = HARMONIC_DISTORTION_RE.test(norm);
  const docHasMimo = MIMO_GUARD_RE.test(norm);
  const docHasEeEff = EE_EFF_CTX_RE.test(norm);

  for (const tbl of tables) {
    const cleanHdrs = tbl.headers.map(cleanHeader);
    const leafHdrs = tbl.leafHeaders.map(cleanHeader);
    const tblCtx = `${tbl.caption} ${cleanHdrs.join(" ")}`;
    const tblHarmonics = docHasHarmonics || HARMONIC_DISTORTION_RE.test(tblCtx);

    let pCol = -1;
    let qCol = -1;
    let sCol = -1;
    let pfCol = -1;
    let pInCol = -1;
    let pOutCol = -1;
    let effCol = -1;
    let bwCol = -1;
    let snrCol = -1;
    let capCol = -1;
    let seCol = -1;

    for (let c = 0; c < cleanHdrs.length; c++) {
      const h = cleanHdrs[c] ?? "";
      const leaf = leafHdrs[c] ?? "";
      if (!h) continue;
      if (/[Δδ]|\b(?:diff|delta|gain|change|error|sd\b|std\b|se\b|ci\b|p[- ]?val)\b/i.test(leaf)) {
        if (!/\b(?:gain\s*\(?\s*db|linear\s+gain|voltage\s+gain|power\s+gain)\b/i.test(h)) {
          continue;
        }
      }

      if (
        pInCol === -1 &&
        /\b(?:p[_\s-]?in|input\s+power|dc\s+input\s+power|supplied\s+power)\b/i.test(h)
      ) {
        pInCol = c;
      } else if (
        pOutCol === -1 &&
        /\b(?:p[_\s-]?out|output\s+power|rf\s+output\s+power|delivered\s+power|load\s+power)\b/i.test(h)
      ) {
        pOutCol = c;
      } else if (
        pCol === -1 &&
        (/^(?:active\s+power|real\s+power|p)(?:\s*\([^)]*\))?$/i.test(leaf) ||
          /\b(?:active\s+power|real\s+power)\b/i.test(h)) &&
        !/\b(?:p[_\s-]?(?:in|out|loss|max|min|val)|pressure|prob)\b/i.test(h)
      ) {
        pCol = c;
      } else if (
        qCol === -1 &&
        (/^(?:reactive\s+power|q)(?:\s*\([^)]*\))?$/i.test(leaf) ||
          /\b(?:reactive\s+power)\b/i.test(h) ||
          (/\bq\b/i.test(leaf) && /\b(?:var|kvar|mvar)\b/i.test(h)))
      ) {
        qCol = c;
      } else if (
        sCol === -1 &&
        (/^(?:apparent\s+power|s)(?:\s*\([^)]*\))?$/i.test(leaf) ||
          /\b(?:apparent\s+power)\b/i.test(h) ||
          (/\bs\b/i.test(leaf) && /\b(?:va|kva|mva)\b/i.test(h)))
      ) {
        sCol = c;
      } else if (
        pfCol === -1 &&
        (/\b(?:power\s+factor|pf|cos\s*phi|dpf)\b/i.test(h) || /\bcos\s*\(?\s*[φϕ]\s*\)?/i.test(h)) &&
        !/\b(?:angle|phase|degree|deg)\b/i.test(h)
      ) {
        pfCol = c;
      }

      if (
        effCol === -1 &&
        (/\b(?:efficiency|pae|power[- ]added\s+efficiency|drain\s+efficiency|radiation\s+efficiency|conversion\s+efficiency)\b/i.test(h) ||
          /(?:^|[\s([,/])η(?=$|[\s)\],/:_-])/i.test(h)) &&
        !EE_EFF_GUARD_RE.test(h) &&
        !/\b(?:spectral|bandwidth|coding|bits?\/|bps\/|lm\/w|mv|overpotential|tafel|kwh|mj|gj|btu|demand|consumption|viscosity|pa\s*·?\s*s)\b/i.test(h)
      ) {
        effCol = c;
      }

      if (
        bwCol === -1 &&
        /\b(?:bandwidth|bw|channel\s+bandwidth)\b/i.test(h) &&
        parseFreqUnitHz(h) !== null
      ) {
        bwCol = c;
      } else if (
        snrCol === -1 &&
        /\b(?:snr|signal[- ]to[- ]noise(?:\s+ratio)?)\b/i.test(h) &&
        !/\beb\s*\/\s*n/i.test(h)
      ) {
        snrCol = c;
      } else if (
        seCol === -1 &&
        (/\b(?:spectral\s+efficiency)\b/i.test(h) || /\b(?:bps|bits?\/s)\s*\/\s*hz\b/i.test(h))
      ) {
        seCol = c;
      } else if (
        capCol === -1 &&
        /\b(?:capacity|data\s+rate|bit\s+rate|throughput|shannon\s+capacity|channel\s+capacity)\b/i.test(h) &&
        parseBitrateUnitBps(h) !== null
      ) {
        capCol = c;
      }
    }

    if (pfCol !== -1 || (pCol !== -1 && (qCol !== -1 || sCol !== -1))) {
      const pU = pCol !== -1 ? parsePowerUnitScale(cleanHdrs[pCol] ?? "") : null;
      const qU = qCol !== -1 ? parsePowerUnitScale(cleanHdrs[qCol] ?? "") : null;
      const sU = sCol !== -1 ? parsePowerUnitScale(cleanHdrs[sCol] ?? "") : null;
      const pfHdr = cleanHdrs[pfCol] ?? "";
      const pfIsPctHdr = /%/.test(pfHdr);
      const pfIsDpf = /\b(?:dpf|displacement|cos)\b/i.test(pfHdr);
      const pfExplicitElectricHdr = /\b(?:power\s+factor|pf|dpf)\b/i.test(pfHdr);
      const hasAcContext =
        pU !== null ||
        qU !== null ||
        sU !== null ||
        pfCol !== -1 ||
        /\b(?:ac\s+power|power\s+triangle|active\s+power|reactive\s+power|apparent\s+power|power\s+factor|watt|kva|kvar|mva|mvar|\bva\b|\bvar\b|\bkw\b|\bmw\b|inverter|rectifier|converter|transformer|voltage|current|impedance|three[- ]phase|single[- ]phase|motor|generator|circuit)\b/i.test(
          tblCtx,
        );
      const pfAllowed = pfCol !== -1 && (pfExplicitElectricHdr || hasAcContext);

      const hasAcUnitOrPf = pfAllowed || hasAcContext;

      if (hasAcUnitOrPf) {
        const pScale = pU?.scale ?? 1;
        const qScale = qU?.scale ?? 1;
        const sScale = sU?.scale ?? 1;
        const unitMixUnsafe =
          (pCol !== -1 && sCol !== -1 && (pU === null) !== (sU === null)) ||
          (pCol !== -1 && qCol !== -1 && (pU === null) !== (qU === null));

        for (let r = 0; r < tbl.rows.length; r++) {
          const row = tbl.rows[r] ?? [];
          const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
          if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;

          const pNum = pCol !== -1 ? parseLeadingNum(row[pCol] ?? "") : null;
          const qNum = qCol !== -1 ? parseLeadingNum(row[qCol] ?? "") : null;
          const sNum = sCol !== -1 ? parseLeadingNum(row[sCol] ?? "") : null;
          const pfNum =
            pfAllowed && row.length === tbl.headers.length
              ? parseLeadingNum(row[pfCol] ?? "")
              : null;

          if (pfNum) {
            const pfIsPct = pfNum.isPercent || pfIsPctHdr || (Math.abs(pfNum.val) > 10 && Math.abs(pfNum.val) <= 100);
            const pfScale = pfIsPct ? 100 : 1;
            const pfNorm = pfNum.val / pfScale;
            const pfHalf = pfNum.halfUlp / pfScale;
            if (Math.abs(pfNorm) - pfHalf > 1.005 && Math.abs(pfNorm) < 10) {
              const key = `ee-pf-oob:${tbl.lineIdx}:${r}:${pfNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `ee-pf-oob-${findings.length + 1}`,
                  detector: "eng_ee_power_rf",
                  label: `AC power factor exceeds unity (${lbl})`,
                  severity: "CRITICAL",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${lbl}: PF = ${pfNum.raw}${pfIsPct && !pfNum.isPercent ? "%" : ""}`,
                  computed: "|PF| ≤ 1.0 (≤ 100%)",
                  explanation: `By definition PF = P / S with |P| ≤ S, so power factor is strictly bounded in [-1, 1]; reported ${pfNum.raw} is physically impossible.`,
                  assumption: "Applies to AC electrical power factor (true or displacement).",
                });
              }
            }
          }

          if (unitMixUnsafe) continue;

          if (pNum && sNum && sNum.val > 0) {
            const pAbs = Math.abs(pNum.val) * pScale;
            const pH = pNum.halfUlp * pScale;
            const sVal = sNum.val * sScale;
            const sH = sNum.halfUlp * sScale;
            if (pAbs - pH > sVal + sH + Math.max(0.015 * sVal, 1e-6)) {
              const key = `ee-p-gt-s:${tbl.lineIdx}:${r}:${pNum.raw}:${sNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `ee-p-gt-s-${findings.length + 1}`,
                  detector: "eng_ee_power_rf",
                  label: `Active power |P| exceeds apparent power S (${lbl})`,
                  severity: "CRITICAL",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${lbl}: P = ${pNum.raw}, S = ${sNum.raw}`,
                  computed: "|P| ≤ S always holds (S = √(P² + Q² + D²))",
                  explanation: `Active power magnitude (${pAbs.toPrecision(4)} W) exceeds apparent power (${sVal.toPrecision(4)} VA), violating |P| ≤ S beyond rounding tolerances.`,
                  assumption: "Applies when P and S are measured on the same AC circuit with matching power-unit prefixes.",
                });
              }
            }
          }

          if (pNum && qNum && sNum && sNum.val > 0) {
            const pVal = Math.abs(pNum.val) * pScale;
            const pH = pNum.halfUlp * pScale;
            const qVal = Math.abs(qNum.val) * qScale;
            const qH = qNum.halfUlp * qScale;
            const sVal = sNum.val * sScale;
            const sH = sNum.halfUlp * sScale;

            const sCalc = computeApparentPower(pVal, qVal);
            const sLo = computeApparentPower(Math.max(0, pVal - pH), Math.max(0, qVal - qH));
            const sHi = computeApparentPower(pVal + pH, qVal + qH);
            const tol = Math.max(0.025 * Math.max(sVal, sCalc), 1e-6);

            const violatesLower = sVal + sH < sLo - tol;
            const violatesUpper = !tblHarmonics && sVal - sH > sHi + tol;

            if (violatesLower || violatesUpper) {
              const key = `ee-pqs:${tbl.lineIdx}:${r}:${pNum.raw}:${qNum.raw}:${sNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                const gap = violatesLower ? sLo - (sVal + sH) : sVal - sH - sHi;
                findings.push({
                  id: `ee-pqs-${findings.length + 1}`,
                  detector: "eng_ee_power_rf",
                  label: `AC power triangle S contradicts √(P² + Q²) (${lbl})`,
                  severity: gap > 0.1 * Math.max(sVal, sCalc) ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${lbl}: P = ${pNum.raw}, Q = ${qNum.raw}, S = ${sNum.raw}`,
                  computed: `√(P² + Q²) = ${(sCalc / sScale).toFixed(3)} (band [${(sLo / sScale).toFixed(3)}, ${(sHi / sScale).toFixed(3)}])`,
                  explanation: `From P = ${pNum.raw} and Q = ${qNum.raw}, apparent power satisfies S = √(P² + Q²) = ${(sCalc / sScale).toFixed(3)} (and S ≥ √(P² + Q²) even with harmonic distortion), contradicting reported S = ${sNum.raw}.`,
                  assumption: "Applies to sinusoidal AC circuits (and lower bound S ≥ √(P² + Q²) holds universally including distorted waveforms).",
                });
              }
            }
          }

          if (pNum && sNum && pfNum && sNum.val > 0) {
            const pfIsPct = pfNum.isPercent || pfIsPctHdr || (Math.abs(pfNum.val) > 10 && Math.abs(pfNum.val) <= 100);
            const pfScale = pfIsPct ? 100 : 1;
            const pfAbs = Math.abs(pfNum.val) / pfScale;
            const pfH = pfNum.halfUlp / pfScale;
            if (pfAbs <= 1.005) {
              const pVal = Math.abs(pNum.val) * pScale;
              const pH = pNum.halfUlp * pScale;
              const sVal = sNum.val * sScale;
              const sH = sNum.halfUlp * sScale;
              const pfCalc = computePowerFactor(pVal, sVal);
              const pfLo = Math.max(0, pVal - pH) / (sVal + sH);
              const pfHi = Math.min(1, (pVal + pH) / Math.max(1e-12, sVal - sH));
              let gap = intervalGap(pfAbs - pfH, pfAbs + pfH, pfLo, pfHi);

              if ((tblHarmonics || pfIsDpf) && qNum) {
                const qVal = Math.abs(qNum.val) * qScale;
                const qH = qNum.halfUlp * qScale;
                const sFundLo = computeApparentPower(Math.max(0, pVal - pH), Math.max(0, qVal - qH));
                const sFundHi = computeApparentPower(pVal + pH, qVal + qH);
                if (sFundLo > 0) {
                  const dpfLo = Math.max(0, pVal - pH) / sFundHi;
                  const dpfHi = Math.min(1, (pVal + pH) / sFundLo);
                  gap = Math.min(gap, intervalGap(pfAbs - pfH, pfAbs + pfH, dpfLo, dpfHi));
                }
              }

              if (gap > 0.025) {
                const key = `ee-pf-replay:${tbl.lineIdx}:${r}:${pNum.raw}:${sNum.raw}:${pfNum.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `ee-pf-replay-${findings.length + 1}`,
                    detector: "eng_ee_power_rf",
                    label: `Power factor contradicts P / S (${lbl})`,
                    severity: gap > 0.08 ? "CRITICAL" : "HIGH",
                    excerpt: row.join(" | ").slice(0, 220),
                    reported: `${lbl}: P = ${pNum.raw}, S = ${sNum.raw}, PF = ${pfNum.raw}`,
                    computed: `PF = |P| / S = ${(pfCalc * pfScale).toFixed(3)}${pfIsPct ? "%" : ""} (band [${(pfLo * pfScale).toFixed(3)}, ${(pfHi * pfScale).toFixed(3)}])`,
                    explanation: `Dividing active power (${pNum.raw}) by apparent power (${sNum.raw}) yields PF = ${(pfCalc * pfScale).toFixed(3)}${pfIsPct ? "%" : ""}, contradicting reported ${pfNum.raw} by ${(gap * pfScale).toFixed(3)}.`,
                    assumption: "Applies to true power factor PF = P / S on matching power units.",
                  });
                }
              }
            }
          }
        }
      }
    }

    if (effCol !== -1 && (docHasEeEff || EE_EFF_CTX_RE.test(tblCtx)) && !EE_EFF_GUARD_RE.test(tblCtx) && !isRunningPageHeaderRow(tbl.headers)) {
      const effHdr = cleanHdrs[effCol] ?? "";
      const effIsPctHdr = /%/.test(effHdr);
      const effVals: NumVal[] = [];
      for (const row of tbl.rows) {
        const v = parseLeadingNum(row[effCol] ?? "");
        if (v) effVals.push(v);
      }
      const effColIsPct =
        effIsPctHdr ||
        effVals.some((v) => v.isPercent) ||
        (effVals.length >= 1 && effVals.some((v) => v.val > 1.5));

      const pinU = pInCol !== -1 ? parsePowerUnitScale(cleanHdrs[pInCol] ?? "") : null;
      const poutU = pOutCol !== -1 ? parsePowerUnitScale(cleanHdrs[pOutCol] ?? "") : null;
      const powerPairOk =
        pInCol !== -1 &&
        pOutCol !== -1 &&
        ((pinU === null && poutU === null) || (pinU !== null && poutU !== null));
      const pinScale = pinU?.scale ?? 1;
      const poutScale = poutU?.scale ?? 1;

      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
        if (
          SUMMARY_ROW_RE.test(lbl) ||
          TOTAL_ROW_RE.test(lbl) ||
          EE_EFF_GUARD_RE.test(lbl) ||
          EE_EFF_GUARD_RE.test(row.join(" ")) ||
          isRunningPageHeaderRow(row) ||
          isAxisTickSequenceRow(row)
        ) {
          continue;
        }
        const effNum = parseLeadingNum(row[effCol] ?? "");
        if (!effNum) continue;
        const scale = effNum.isPercent || effColIsPct ? 100 : 1;
        const effFrac = effNum.val / scale;
        const effH = effNum.halfUlp / scale;

        if (effFrac - effH > 1.005 && effFrac < 5) {
          const key = `ee-eff-oob:${tbl.lineIdx}:${r}:${effNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ee-eff-oob-${findings.length + 1}`,
              detector: "eng_ee_power_rf",
              label: `Power/RF efficiency exceeds 100% (${lbl})`,
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: η = ${effNum.raw}${scale === 100 && !effNum.isPercent ? "%" : ""}`,
              computed: "0% ≤ η = P_out / P_in ≤ 100%",
              explanation: `Conservation of energy requires converter, inverter, amplifier, and antenna efficiency η = P_out / P_in ≤ 100%; reported ${effNum.raw} exceeds unity.`,
              assumption: "Applies to electrical/RF power conversion efficiency (excludes heat-pump COP and relative improvements).",
            });
          }
          continue;
        }

        if (powerPairOk) {
          const pinNum = parseLeadingNum(row[pInCol] ?? "");
          const poutNum = parseLeadingNum(row[pOutCol] ?? "");
          if (pinNum && poutNum && pinNum.val > 0 && poutNum.val >= 0) {
            const pin = pinNum.val * pinScale;
            const pinH = pinNum.halfUlp * pinScale;
            const pout = poutNum.val * poutScale;
            const poutH = poutNum.halfUlp * poutScale;
            const etaCalc = computePowerEfficiencyPct(pout, pin) / 100;
            const etaLo = Math.max(0, pout - poutH) / (pin + pinH);
            const etaHi = (pout + poutH) / Math.max(1e-12, pin - pinH);
            const gap = intervalGap(effFrac - effH, effFrac + effH, etaLo, etaHi);
            if (gap > Math.max(0.02, 0.03 * Math.max(effFrac, etaCalc))) {
              const key = `ee-eff-replay:${tbl.lineIdx}:${r}:${pinNum.raw}:${poutNum.raw}:${effNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `ee-eff-replay-${findings.length + 1}`,
                  detector: "eng_ee_power_rf",
                  label: `Power efficiency contradicts P_out / P_in (${lbl})`,
                  severity: gap > 0.08 ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${lbl}: P_in = ${pinNum.raw}, P_out = ${poutNum.raw}, η = ${effNum.raw}`,
                  computed: `P_out / P_in = ${(etaCalc * scale).toFixed(2)}${scale === 100 ? "%" : ""}`,
                  explanation: `Dividing P_out (${poutNum.raw}) by P_in (${pinNum.raw}) yields η = ${(etaCalc * scale).toFixed(2)}${scale === 100 ? "%" : ""}, contradicting reported ${effNum.raw} beyond rounding intervals.`,
                  assumption: "Applies when P_in and P_out are reported for the same operating point in compatible power units.",
                });
              }
            }
          }
        }
      }
    }

    const dbCols: Array<{ col: number; hdr: string }> = [];
    const linCols: Array<{ col: number; hdr: string }> = [];
    for (let c = 0; c < cleanHdrs.length; c++) {
      const h = cleanHdrs[c] ?? "";
      if (!h) continue;
      if (/\(\s*db\s*\)|\bdb\b/i.test(h) && !/\b(?:dbm|dbw|dbi|dbd|dbc|dbfs|dbu|dbμ|dbµ|dbv)\b/i.test(h)) {
        dbCols.push({ col: c, hdr: h });
      } else if (
        /\b(?:linear|ratio|snr|sinr|gain)\b/i.test(h) &&
        !/\bdb/i.test(h) &&
        !/\b(?:dbm|dbw|dbi)\b/i.test(h)
      ) {
        linCols.push({ col: c, hdr: h });
      }
    }
    for (const dc of dbCols) {
      const dBase = dc.hdr
        .toLowerCase()
        .replace(/\(?\s*db\s*\)?/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
      for (const lc of linCols) {
        const lBase = lc.hdr
          .toLowerCase()
          .replace(/\(?\s*(?:linear|lin\.?|ratio|v\/v|w\/w|a\/a)\s*\)?/g, "")
          .replace(/[^a-z0-9]+/g, " ")
          .trim();
        const sameQuantity =
          (dBase && lBase && (dBase === lBase || dBase.includes(lBase) || lBase.includes(dBase))) ||
          (dbCols.length === 1 && linCols.length === 1 && Math.abs(dc.col - lc.col) <= 2);
        if (!sameQuantity) continue;

        const pairCtx = `${dc.hdr} ${lc.hdr} ${tbl.caption}`.toLowerCase();
        const isAmp = /\b(?:voltage|current|amplitude|field|electric\s+field|magnetic\s+field|v\/v|a\/a|s21|s11|pressure)\b/.test(pairCtx);
        const isPow = /\b(?:power|snr|sinr|cnr|cir|w\/w|noise\s+figure)\b/.test(pairCtx);

        for (let r = 0; r < tbl.rows.length; r++) {
          const row = tbl.rows[r] ?? [];
          const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
          if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;
          const dbNum = parseLeadingNum(row[dc.col] ?? "");
          const linNum = parseLeadingNum(row[lc.col] ?? "");
          if (!dbNum || !linNum || linNum.val <= 0 || linNum.isPercent || dbNum.isPercent) continue;

          const linLo = Math.max(1e-12, linNum.val - linNum.halfUlp);
          const linHi = linNum.val + linNum.halfUlp;
          const dbLo10 = computeDbFromLinearPower(linLo);
          const dbHi10 = computeDbFromLinearPower(linHi);
          const dbLo20 = computeDbFromLinearAmplitude(linLo);
          const dbHi20 = computeDbFromLinearAmplitude(linHi);

          const gap10 = intervalGap(dbNum.val - dbNum.halfUlp, dbNum.val + dbNum.halfUlp, dbLo10, dbHi10);
          const gap20 = intervalGap(dbNum.val - dbNum.halfUlp, dbNum.val + dbNum.halfUlp, dbLo20, dbHi20);

          let mismatch = false;
          let expectedFormula = "";
          let expectedVal = Number.NaN;
          let usedWrongFactor = false;

          if (isPow && !isAmp) {
            mismatch = gap10 > 0.35;
            expectedFormula = "10·log10(ratio)";
            expectedVal = computeDbFromLinearPower(linNum.val);
            usedWrongFactor = gap20 <= 0.35;
          } else if (isAmp && !isPow) {
            mismatch = gap20 > 0.35;
            expectedFormula = "20·log10(ratio)";
            expectedVal = computeDbFromLinearAmplitude(linNum.val);
            usedWrongFactor = gap10 <= 0.35;
          } else {
            mismatch = gap10 > 0.35 && gap20 > 0.35;
            expectedFormula = "10·log10(ratio) or 20·log10(ratio)";
            expectedVal = gap10 <= gap20 ? computeDbFromLinearPower(linNum.val) : computeDbFromLinearAmplitude(linNum.val);
          }

          if (mismatch) {
            const key = `ee-db-lin:${tbl.lineIdx}:${r}:${linNum.raw}:${dbNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `ee-db-lin-${findings.length + 1}`,
                detector: "eng_ee_power_rf",
                label: usedWrongFactor
                  ? `dB conversion uses wrong 10 vs 20 log10 factor (${lbl})`
                  : `Linear-to-dB conversion mismatch (${lbl})`,
                severity: Math.abs(dbNum.val - expectedVal) > 2.0 ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: linear = ${linNum.raw}, dB = ${dbNum.raw} dB`,
                computed: `${expectedFormula} = ${expectedVal.toFixed(2)} dB`,
                explanation: usedWrongFactor
                  ? `For a ${isPow ? "power/SNR" : "voltage/amplitude"} ratio of ${linNum.raw}, the exact conversion is ${expectedFormula} = ${expectedVal.toFixed(2)} dB; reported ${dbNum.raw} dB matches the wrong ${isPow ? "20·log10 (field)" : "10·log10 (power)"} factor.`
                  : `Converting linear ratio ${linNum.raw} via ${expectedFormula} gives ${expectedVal.toFixed(2)} dB, contradicting reported ${dbNum.raw} dB.`,
                assumption: "Applies to dimensionless power (10·log10) and voltage/field-amplitude (20·log10) dB ratios.",
              });
            }
          }
        }
      }
    }

    const tblHasMimo = docHasMimo || MIMO_GUARD_RE.test(tblCtx);
    if (!tblHasMimo && snrCol !== -1 && (seCol !== -1 || (bwCol !== -1 && capCol !== -1))) {
      const snrHdr = cleanHdrs[snrCol] ?? "";
      const snrIsDb = /\bdb\b/i.test(snrHdr);
      const bwScale = bwCol !== -1 ? (parseFreqUnitHz(cleanHdrs[bwCol] ?? "") ?? 0) : 0;
      const capScale = capCol !== -1 ? (parseBitrateUnitBps(cleanHdrs[capCol] ?? "") ?? 0) : 0;

      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
        if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl) || MIMO_GUARD_RE.test(row.join(" "))) continue;
        const snrNum = parseLeadingNum(row[snrCol] ?? "");
        if (!snrNum) continue;
        const snrHi = snrIsDb
          ? computeLinearPowerFromDb(snrNum.val + snrNum.halfUlp)
          : Math.max(0, snrNum.val + snrNum.halfUlp);
        const snrMid = snrIsDb ? computeLinearPowerFromDb(snrNum.val) : snrNum.val;
        if (!Number.isFinite(snrHi) || snrHi < 0) continue;

        if (bwCol !== -1 && capCol !== -1 && bwScale > 0 && capScale > 0) {
          const bwNum = parseLeadingNum(row[bwCol] ?? "");
          const capNum = parseLeadingNum(row[capCol] ?? "");
          if (bwNum && capNum && bwNum.val > 0 && capNum.val > 0) {
            const cMaxHi = computeShannonCapacityBps((bwNum.val + bwNum.halfUlp) * bwScale, snrHi);
            const cMaxMid = computeShannonCapacityBps(bwNum.val * bwScale, Math.max(0, snrMid));
            const cRepLo = Math.max(0, capNum.val - capNum.halfUlp) * capScale;
            if (Number.isFinite(cMaxHi) && cRepLo > cMaxHi * 1.03) {
              const key = `ee-shannon:${tbl.lineIdx}:${r}:${bwNum.raw}:${snrNum.raw}:${capNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `ee-shannon-${findings.length + 1}`,
                  detector: "eng_ee_power_rf",
                  label: `SISO AWGN capacity exceeds Shannon-Hartley limit (${lbl})`,
                  severity: "CRITICAL",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${lbl}: B = ${bwNum.raw}, SNR = ${snrNum.raw}${snrIsDb ? " dB" : ""}, C = ${capNum.raw}`,
                  computed: `C ≤ B·log2(1 + SNR) = ${(cMaxMid / capScale).toFixed(3)} (in table rate units)`,
                  explanation: `The Shannon-Hartley capacity bound for a SISO AWGN channel with B = ${bwNum.raw} and SNR = ${snrNum.raw}${snrIsDb ? " dB" : ""} is ${(cMaxMid / capScale).toFixed(3)}, which is exceeded by reported ${capNum.raw}.`,
                  assumption: "Applies to single-input single-output (SISO) AWGN channels (excludes MIMO/multi-antenna spatial multiplexing).",
                });
              }
            }
          }
        }

        if (seCol !== -1) {
          const seNum = parseLeadingNum(row[seCol] ?? "");
          if (seNum && seNum.val > 0) {
            const seMaxHi = Math.log2(1 + snrHi);
            const seMaxMid = Math.log2(1 + Math.max(0, snrMid));
            if (seNum.val - seNum.halfUlp > seMaxHi * 1.03 + 0.05) {
              const key = `ee-shannon-se:${tbl.lineIdx}:${r}:${snrNum.raw}:${seNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `ee-shannon-se-${findings.length + 1}`,
                  detector: "eng_ee_power_rf",
                  label: `SISO spectral efficiency exceeds Shannon limit log2(1 + SNR) (${lbl})`,
                  severity: "CRITICAL",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${lbl}: SNR = ${snrNum.raw}${snrIsDb ? " dB" : ""}, SE = ${seNum.raw} bps/Hz`,
                  computed: `SE ≤ log2(1 + SNR) = ${seMaxMid.toFixed(3)} bps/Hz`,
                  explanation: `At SNR = ${snrNum.raw}${snrIsDb ? " dB" : ""}, SISO AWGN spectral efficiency cannot exceed log2(1 + SNR) = ${seMaxMid.toFixed(3)} bps/Hz, contradicting reported ${seNum.raw} bps/Hz.`,
                  assumption: "Applies to SISO AWGN channels (excludes MIMO spatial multiplexing).",
                });
              }
            }
          }
        }
      }
    }
  }

  const inlinePfRe = /\bpower\s+factor\s*(?:=|of|was|reached|:)\s*([+-]?\d+(?:\.\d+)?)\s*(%?)/gi;
  for (const m of norm.matchAll(inlinePfRe)) {
    const raw = m[1];
    if (!raw) continue;
    const num = parseSciOrDec(`${raw}${m[2] ?? ""}`);
    if (!num) continue;
    const isPct = num.isPercent;
    const scale = isPct ? 100 : 1;
    const v = Math.abs(num.val) / scale;
    if (v - num.halfUlp / scale > 1.005 && v < 5) {
      const idx = m.index ?? 0;
      const ctx = snippetAt(norm, idx, m[0].length);
      if (COMPARISON_PROSE_RE.test(ctx)) continue;
      const key = `ee-inline-pf:${num.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `ee-inline-pf-${findings.length + 1}`,
          detector: "eng_ee_power_rf",
          label: "Inline AC power factor exceeds unity",
          severity: "CRITICAL",
          excerpt: ctx,
          reported: m[0].trim(),
          computed: "|PF| ≤ 1.0 (≤ 100%)",
          explanation: `Power factor PF = P / S cannot exceed 1.0 (100%); reported ${num.raw} is physically impossible.`,
          assumption: "Applies to electrical AC power factor.",
        });
      }
    }
  }

  const inlineEffRe =
    /\b(?:converter|inverter|rectifier|transformer|amplifier|antenna|radiation|drain|power[- ]added|pae)\s+efficienc(?:y|ies)\s*(?:=|of|was|reached|attained|:)\s*(\d{3}(?:\.\d+)?)\s*%/gi;
  for (const m of norm.matchAll(inlineEffRe)) {
    const raw = m[1];
    if (!raw) continue;
    const val = Number(raw);
    if (!Number.isFinite(val) || val <= 100.5 || val > 500) continue;
    const idx = m.index ?? 0;
    const ctx = snippetAt(norm, idx, m[0].length);
    if (EE_EFF_GUARD_RE.test(ctx) || COMPARISON_PROSE_RE.test(ctx)) continue;
    const key = `ee-inline-eff:${raw}`;
    if (!seen.has(key)) {
      seen.add(key);
      findings.push({
        id: `ee-inline-eff-${findings.length + 1}`,
        detector: "eng_ee_power_rf",
        label: "Inline power/RF efficiency exceeds 100%",
        severity: "CRITICAL",
        excerpt: ctx,
        reported: m[0].trim(),
        computed: "0% ≤ η ≤ 100%",
        explanation: `Reported power/RF efficiency of ${raw}% violates conservation of energy (η = P_out / P_in ≤ 100%).`,
        assumption: "Applies to electrical/RF power conversion efficiency (excludes heat-pump COP or relative improvements).",
      });
    }
  }

  const inlineDbRe =
    /\b(power\s+gain|power\s+ratio|snr|voltage\s+gain|amplitude\s+ratio|current\s+gain)\s*(?:=|of|:)\s*(\d+(?:\.\d+)?)\s*\(\s*([+-]?\d+(?:\.\d+)?)\s*dB\s*\)/gi;
  for (const m of norm.matchAll(inlineDbRe)) {
    const kindStr = (m[1] ?? "").toLowerCase();
    const linNum = parseSciOrDec(m[2] ?? "");
    const dbNum = parseSciOrDec(m[3] ?? "");
    if (!linNum || !dbNum || linNum.val <= 0) continue;
    const isAmp = /voltage|amplitude|current/.test(kindStr);
    const factor = isAmp ? 20 : 10;
    const dbLo = factor * Math.log10(Math.max(1e-12, linNum.val - linNum.halfUlp));
    const dbHi = factor * Math.log10(linNum.val + linNum.halfUlp);
    const gap = intervalGap(dbNum.val - dbNum.halfUlp, dbNum.val + dbNum.halfUlp, dbLo, dbHi);
    if (gap > 0.35) {
      const idx = m.index ?? 0;
      const ctx = snippetAt(norm, idx, m[0].length);
      const calcDb = factor * Math.log10(linNum.val);
      const key = `ee-inline-db:${kindStr}:${linNum.raw}:${dbNum.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `ee-inline-db-${findings.length + 1}`,
          detector: "eng_ee_power_rf",
          label: `Inline ${isAmp ? "amplitude" : "power"} linear-to-dB mismatch`,
          severity: gap > 2.0 ? "CRITICAL" : "HIGH",
          excerpt: ctx,
          reported: m[0].trim(),
          computed: `${factor}·log10(${linNum.raw}) = ${calcDb.toFixed(2)} dB`,
          explanation: `For ${kindStr} = ${linNum.raw}, exact dB conversion is ${factor}·log10(${linNum.raw}) = ${calcDb.toFixed(2)} dB, contradicting reported ${dbNum.raw} dB.`,
          assumption: "Applies to dimensionless linear power (10·log10) and amplitude (20·log10) ratios.",
        });
      }
    }
  }

  return findings;
}

const BATTERY_DOC_RE =
  /\b(?:batter(?:y|ies)|lithium|li-?ion|sodium-?ion|na-?ion|zinc-?ion|zn-?ion|cathode|anode|electrolyte|coulombic\s+efficiency|specific\s+capacity|mah\s*\/?\s*g|wh\s*\/?\s*kg|capacity\s+retention|round[- ]?trip|flow\s+battery|vanadium|energy\s+storage|pouch\s+cell|coin\s+cell|full[- ]?cell|half[- ]?cell|bess\b)\b/i;

const CELL_LEVEL_DILUTION_RE =
  /\b(?:cell[- ]level|full[- ]?cell|pack[- ]?level|stack[- ]?level|pouch\s+cell|cylindrical\s+cell|prismatic\s+cell|18650|21700|total\s+(?:cell\s+)?mass|entire\s+cell|both\s+electrodes|cathode\s+and\s+anode|cathode\s*\+\s*anode|n\s*\/\s*p\s+ratio|inactive\s+mass|practical\s+energy\s+density|based\s+on\s+total)\b/i;

const SAME_ACTIVE_BASIS_RE =
  /\b(?:active\s+material(?:\s+mass)?|cathode\s+(?:mass|only|basis)|based\s+on\s+(?:cathode|active))\b/i;

const ANODE_HALF_CELL_RE =
  /\b(?:anode|half[- ]?cell|lithiation|delithiation|sodiation|sei\b|graphite|silicon\s+anode|hard\s+carbon)\b/i;

const BATTERY_EE_GUARD_RE =
  /\b(?:heat\s+pump|cop\b|carnot|boiler|lhv\b|photo[- ]?charg|photo[- ]?assist|solar[- ]?assist|light[- ]?assist|illuminat|relative\s+efficiency|improv(?:ed|ement)|increas(?:ed|e)\s+by)\b/i;

function scanEngBatteryStorageImpl(shared: SharedEeContext): AdvancedFinding[] {
  const norm = shared.norm;
  if (!BATTERY_DOC_RE.test(norm)) return [];
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = getSharedTables(shared);
  const docHasAnode = ANODE_HALF_CELL_RE.test(norm);

  for (const tbl of tables) {
    const cleanHdrs = tbl.headers.map(cleanHeader);
    const leafHdrs = tbl.leafHeaders.map(cleanHeader);
    const tblCtx = `${tbl.caption} ${cleanHdrs.join(" ")}`;

    let capCol = -1;
    let voltCol = -1;
    let voltIsCutoffOrMax = false;
    let energyCol = -1;
    let energyScaleToWhKg = 1;

    let qChgCol = -1;
    let qDisCol = -1;
    let ceCol = -1;

    let cInitCol = -1;
    let cFinCol = -1;
    let retCol = -1;

    let veCol = -1;
    let eeCol = -1;

    for (let c = 0; c < cleanHdrs.length; c++) {
      const h = cleanHdrs[c] ?? "";
      const leaf = leafHdrs[c] ?? "";
      if (!h) continue;
      if (/[Δδ]|\b(?:diff|delta|gain|change|loss|fade|decay|sd\b|std\b|p[- ]?val)\b/i.test(leaf)) continue;

      if (
        capCol === -1 &&
        /\b(?:specific\s+capacity|discharge\s+capacity|reversible\s+capacity|capacity)\b/i.test(h) &&
        /\b(?:mah\s*\/?\s*g|mah\s*g|ah\s*\/?\s*kg)\b/i.test(h) &&
        !/\b(?:initial|final|after|charge\s+capacity|cm|areal|volumetric|f\s*\/?\s*g)\b/i.test(h)
      ) {
        capCol = c;
      }

      if (
        voltCol === -1 &&
        /\b(?:voltage|potential|v[_\s-]?(?:avg|mean|nom|mid|dis|work|plat|cell)|working\s+voltage|average\s+voltage|nominal\s+voltage|discharge\s+voltage|midpoint\s+voltage|plateau\s+voltage)\b/i.test(h) &&
        !/\b(?:efficiency|hysteresis|overpotential|polarization|drop|loss|window|range|cutoff|cut-?off)\b/i.test(h)
      ) {
        voltCol = c;
        voltIsCutoffOrMax = /\b(?:max|upper|cutoff|cut-?off|window|limit)\b/i.test(h);
      }

      if (
        energyCol === -1 &&
        /\b(?:specific\s+energy|energy\s+density|gravimetric\s+energy)\b/i.test(h) &&
        /\b(?:wh\s*\/?\s*kg|wh\s*kg|mwh\s*\/?\s*g|kwh\s*\/?\s*kg)\b/i.test(h) &&
        !/\b(?:wh\s*\/?\s*l|volumetric|areal|cm2|cm²)\b/i.test(h)
      ) {
        energyCol = c;
        energyScaleToWhKg = /\bkwh\s*\/?\s*kg\b/i.test(h) ? 1000 : 1;
      }

      if (
        qChgCol === -1 &&
        /\b(?:charge\s+(?:specific\s+)?capacity|charging\s+capacity|q[_\s-]?(?:chg|ch|charge)|c[_\s-]?(?:chg|charge))\b/i.test(h) &&
        !/\b(?:discharge)\b/i.test(h)
      ) {
        qChgCol = c;
      } else if (
        qDisCol === -1 &&
        /\b(?:discharge\s+(?:specific\s+)?capacity|discharging\s+capacity|q[_\s-]?(?:dis|d|discharge)|c[_\s-]?(?:dis|discharge))\b/i.test(h) &&
        !/\b(?:initial|final|after\s+\d+)\b/i.test(h)
      ) {
        qDisCol = c;
      }

      if (
        ceCol === -1 &&
        /\b(?:coulombic\s+efficiency|initial\s+coulombic\s+efficiency|ce\b|ice\b)\b/i.test(h) &&
        !/\b(?:cycle|cost|cathode|cell)\b/i.test(leaf)
      ) {
        ceCol = c;
      }

      if (
        cInitCol === -1 &&
        /\b(?:initial\s+(?:discharge\s+|specific\s+)?capacity|1st\s+cycle(?:\s+discharge)?\s+capacity|c[_\s-]?(?:0|init|initial|1st))\b/i.test(h)
      ) {
        cInitCol = c;
      } else if (
        cFinCol === -1 &&
        /\b(?:final\s+(?:discharge\s+|specific\s+)?capacity|retained\s+capacity|capacity\s+after\s+\d+|after\s+\d+\s+cycles?|c[_\s-]?(?:final|fin|n|end))\b/i.test(h) &&
        !/\b(?:retention|%)\b/i.test(h)
      ) {
        cFinCol = c;
      }

      if (
        retCol === -1 &&
        /\b(?:capacity\s+retention|retention(?:\s+rate)?|ret\.)\b/i.test(h)
      ) {
        retCol = c;
      }

      if (
        veCol === -1 &&
        /\b(?:voltage\s+efficiency|voltaic\s+efficiency|ve\b)\b/i.test(h)
      ) {
        veCol = c;
      }
      if (
        eeCol === -1 &&
        /\b(?:round[- ]?trip(?:\s+energy)?\s+efficiency|energy\s+efficiency|rte\b|ee\b)\b/i.test(h) &&
        !BATTERY_EE_GUARD_RE.test(h)
      ) {
        eeCol = c;
      }
    }

    const effCapCol = capCol !== -1 ? capCol : qDisCol;
    if (effCapCol !== -1 && voltCol !== -1 && energyCol !== -1) {
      const capHdr = cleanHdrs[effCapCol] ?? "";
      const eHdr = cleanHdrs[energyCol] ?? "";
      const capIsGrav = /\b(?:mah\s*\/?\s*g|mah\s*g|ah\s*\/?\s*kg)\b/i.test(capHdr);
      const isDilutedCell =
        (CELL_LEVEL_DILUTION_RE.test(tblCtx) || CELL_LEVEL_DILUTION_RE.test(eHdr)) &&
        !(SAME_ACTIVE_BASIS_RE.test(capHdr) && SAME_ACTIVE_BASIS_RE.test(eHdr));

      if (capIsGrav) {
        for (let r = 0; r < tbl.rows.length; r++) {
          const row = tbl.rows[r] ?? [];
          const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
          if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;
          const vCell = (row[voltCol] ?? "").trim();
          if (/\d\s*[-–—~]\s*\d/.test(vCell)) continue;
          const cNum = parseLeadingNum(row[effCapCol] ?? "");
          const vNum = parseLeadingNum(vCell);
          const eNum = parseLeadingNum(row[energyCol] ?? "");
          if (!cNum || !vNum || !eNum) continue;
          if (cNum.val <= 0 || vNum.val <= 0 || vNum.val > 10 || eNum.val <= 0) continue;

          const eVal = eNum.val * energyScaleToWhKg;
          const eH = eNum.halfUlp * energyScaleToWhKg;
          const eCalc = computeBatteryEnergyDensityWhKg(cNum.val, vNum.val);
          const eLo = computeBatteryEnergyDensityWhKg(
            Math.max(0, cNum.val - cNum.halfUlp),
            Math.max(0, vNum.val - vNum.halfUlp),
          );
          const eHi = computeBatteryEnergyDensityWhKg(
            cNum.val + cNum.halfUlp,
            vNum.val + vNum.halfUlp,
          );

          const rowDiluted = isDilutedCell || CELL_LEVEL_DILUTION_RE.test(lbl);
          const exceedsUpper = eVal - eH > eHi * 1.05 + 5;
          const belowLower = !rowDiluted && !voltIsCutoffOrMax && eVal + eH < eLo * 0.92 - 5;

          if (exceedsUpper || belowLower) {
            const key = `bat-edens:${tbl.lineIdx}:${r}:${cNum.raw}:${vNum.raw}:${eNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `bat-edens-${findings.length + 1}`,
                detector: "eng_battery_storage",
                label: exceedsUpper
                  ? `Battery specific energy density exceeds C × V_avg (${lbl})`
                  : `Battery specific energy density contradicts C × V_avg (${lbl})`,
                severity: exceedsUpper ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: C = ${cNum.raw} mAh/g, V = ${vNum.raw} V, E = ${eNum.raw} Wh/kg`,
                computed: `C × V_avg = ${eCalc.toFixed(1)} Wh/kg (band [${eLo.toFixed(1)}, ${eHi.toFixed(1)}] Wh/kg)`,
                explanation: exceedsUpper
                  ? `Multiplying specific capacity (${cNum.raw} mAh/g) by average voltage (${vNum.raw} V) gives an upper ceiling of ${eCalc.toFixed(1)} Wh/kg; reported ${eNum.raw} Wh/kg exceeds C × V_avg (inactive mass can only lower, never raise, specific energy).`
                  : `On an active-material basis, E = C × V_avg = ${eCalc.toFixed(1)} Wh/kg, contradicting reported ${eNum.raw} Wh/kg beyond rounding tolerances.`,
                assumption:
                  "Applies to gravimetric specific energy density E [Wh/kg] = C [mAh/g] × V_avg [V]; lower-than-active values are permitted when cell-level/pack-level inactive mass is indicated.",
              });
            }
          }
        }
      }
    }

    if (qChgCol !== -1 && qDisCol !== -1 && ceCol !== -1) {
      const ceHdr = cleanHdrs[ceCol] ?? "";
      const ceIsPctHdr = /%/.test(ceHdr);
      const isAnodeCtx = docHasAnode || ANODE_HALF_CELL_RE.test(tblCtx);

      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
        if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;
        const qc = parseLeadingNum(row[qChgCol] ?? "");
        const qd = parseLeadingNum(row[qDisCol] ?? "");
        const ce = parseLeadingNum(row[ceCol] ?? "");
        if (!qc || !qd || !ce || qc.val <= 0 || qd.val <= 0 || ce.val < 0) continue;

        const isPct = ce.isPercent || ceIsPctHdr || ce.val > 1.5;
        const cePct = isPct ? ce.val : ce.val * 100;
        const ceH = isPct ? ce.halfUlp : ce.halfUlp * 100;

        const r1Mid = computeCoulombicEfficiencyPct(qd.val, qc.val);
        const r1Lo = computeCoulombicEfficiencyPct(Math.max(0, qd.val - qd.halfUlp), qc.val + qc.halfUlp);
        const r1Hi = computeCoulombicEfficiencyPct(qd.val + qd.halfUlp, Math.max(1e-12, qc.val - qc.halfUlp));
        let gap = intervalGap(cePct - ceH, cePct + ceH, r1Lo, r1Hi);
        let bestMid = r1Mid;

        if (isAnodeCtx || (qd.val > qc.val && cePct <= 100.5)) {
          const r2Mid = computeCoulombicEfficiencyPct(qc.val, qd.val);
          const r2Lo = computeCoulombicEfficiencyPct(Math.max(0, qc.val - qc.halfUlp), qd.val + qd.halfUlp);
          const r2Hi = computeCoulombicEfficiencyPct(qc.val + qc.halfUlp, Math.max(1e-12, qd.val - qd.halfUlp));
          const gap2 = intervalGap(cePct - ceH, cePct + ceH, r2Lo, r2Hi);
          if (gap2 < gap) {
            gap = gap2;
            bestMid = r2Mid;
          }
        }

        const tol = Math.max(1.5, 0.02 * Math.max(cePct, bestMid));
        if (gap > tol) {
          const key = `bat-ce:${tbl.lineIdx}:${r}:${qc.raw}:${qd.raw}:${ce.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `bat-ce-${findings.length + 1}`,
              detector: "eng_battery_storage",
              label: `Coulombic efficiency contradicts Q_discharge / Q_charge (${lbl})`,
              severity: gap > 5.0 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: Q_charge = ${qc.raw}, Q_discharge = ${qd.raw}, CE = ${ce.raw}`,
              computed: `CE = (Q_discharge / Q_charge) × 100% = ${r1Mid.toFixed(2)}%`,
              explanation: `From charge capacity (${qc.raw}) and discharge capacity (${qd.raw}), Coulombic efficiency is ${bestMid.toFixed(2)}%, contradicting reported ${ce.raw} by ${gap.toFixed(2)} percentage points.`,
              assumption: "Applies when Q_charge, Q_discharge, and CE correspond to the same cycle in matching capacity units.",
            });
          }
        }
      }
    }

    if (cInitCol !== -1 && cFinCol !== -1 && retCol !== -1) {
      const retHdr = cleanHdrs[retCol] ?? "";
      const retIsPctHdr = /%/.test(retHdr);
      const skipActivation = /\b(?:2nd\s+cycle|second\s+cycle|after\s+activation|after\s+formation|peak\s+capacity|max(?:imum)?\s+capacity)\b/i.test(
        tblCtx,
      );
      if (!skipActivation) {
        for (let r = 0; r < tbl.rows.length; r++) {
          const row = tbl.rows[r] ?? [];
          const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
          if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;
          const ci = parseLeadingNum(row[cInitCol] ?? "");
          const cf = parseLeadingNum(row[cFinCol] ?? "");
          const ret = parseLeadingNum(row[retCol] ?? "");
          if (!ci || !cf || !ret || ci.val <= 0 || cf.val < 0 || ret.val < 0) continue;

          const isPct = ret.isPercent || retIsPctHdr || ret.val > 1.5;
          const retPct = isPct ? ret.val : ret.val * 100;
          const retH = isPct ? ret.halfUlp : ret.halfUlp * 100;

          const calcMid = computeCapacityRetentionPct(cf.val, ci.val);
          const calcLo = computeCapacityRetentionPct(Math.max(0, cf.val - cf.halfUlp), ci.val + ci.halfUlp);
          const calcHi = computeCapacityRetentionPct(cf.val + cf.halfUlp, Math.max(1e-12, ci.val - ci.halfUlp));
          const gap = intervalGap(retPct - retH, retPct + retH, calcLo, calcHi);
          const tol = Math.max(1.5, 0.02 * Math.max(retPct, calcMid));

          if (gap > tol) {
            const key = `bat-ret:${tbl.lineIdx}:${r}:${ci.raw}:${cf.raw}:${ret.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `bat-ret-${findings.length + 1}`,
                detector: "eng_battery_storage",
                label: `Capacity retention contradicts C_final / C_initial (${lbl})`,
                severity: gap > 5.0 ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: C_initial = ${ci.raw}, C_final = ${cf.raw}, Retention = ${ret.raw}`,
                computed: `(C_final / C_initial) × 100% = ${calcMid.toFixed(2)}% (band [${calcLo.toFixed(2)}%, ${calcHi.toFixed(2)}%])`,
                explanation: `Dividing final capacity (${cf.raw}) by initial capacity (${ci.raw}) gives ${calcMid.toFixed(2)}% retention, contradicting reported ${ret.raw} by ${gap.toFixed(2)} percentage points.`,
                assumption: "Applies when initial and final capacities are reported in identical units and retention is computed against C_initial.",
              });
            }
          }
        }
      }
    }

    if (eeCol !== -1 && !BATTERY_EE_GUARD_RE.test(tblCtx) && !isRunningPageHeaderRow(tbl.headers)) {
      const eeHdr = cleanHdrs[eeCol] ?? "";
      const eeIsPctHdr = /%/.test(eeHdr);
      const eeVals: NumVal[] = [];
      for (const row of tbl.rows) {
        const v = parseLeadingNum(row[eeCol] ?? "");
        if (v) eeVals.push(v);
      }
      const eeColIsPct =
        eeIsPctHdr || eeVals.some((v) => v.isPercent) || eeVals.some((v) => v.val > 1.5);

      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
        if (
          SUMMARY_ROW_RE.test(lbl) ||
          TOTAL_ROW_RE.test(lbl) ||
          BATTERY_EE_GUARD_RE.test(lbl) ||
          isRunningPageHeaderRow(row) ||
          isAxisTickSequenceRow(row)
        ) {
          continue;
        }
        const ee = parseLeadingNum(row[eeCol] ?? "");
        if (!ee) continue;
        const scale = ee.isPercent || eeColIsPct ? 100 : 1;
        const eeFrac = ee.val / scale;
        const eeH = ee.halfUlp / scale;

        if (eeFrac - eeH > 1.005 && eeFrac < 5) {
          const key = `bat-ee-oob:${tbl.lineIdx}:${r}:${ee.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `bat-ee-oob-${findings.length + 1}`,
              detector: "eng_battery_storage",
              label: `Round-trip energy efficiency exceeds 100% (${lbl})`,
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: EE = ${ee.raw}${scale === 100 && !ee.isPercent ? "%" : ""}`,
              computed: "0% ≤ EE ≤ 100%",
              explanation: `Energy conservation prohibits a storage cell from returning more energy on discharge than supplied on charge (EE ≤ 100%); reported ${ee.raw} is physically impossible.`,
              assumption: "Applies to round-trip electrical energy efficiency without external photo/thermal energy harvesting.",
            });
          }
          continue;
        }

        if (veCol !== -1 && ceCol !== -1) {
          const ve = parseLeadingNum(row[veCol] ?? "");
          const ce = parseLeadingNum(row[ceCol] ?? "");
          if (ve && ce && ve.val > 0 && ce.val > 0) {
            const vePct = ve.isPercent || /%/.test(cleanHdrs[veCol] ?? "") || ve.val > 1.5 ? ve.val : ve.val * 100;
            const veH = ve.isPercent || /%/.test(cleanHdrs[veCol] ?? "") || ve.val > 1.5 ? ve.halfUlp : ve.halfUlp * 100;
            const cePct = ce.isPercent || /%/.test(cleanHdrs[ceCol] ?? "") || ce.val > 1.5 ? ce.val : ce.val * 100;
            const ceH = ce.isPercent || /%/.test(cleanHdrs[ceCol] ?? "") || ce.val > 1.5 ? ce.halfUlp : ce.halfUlp * 100;
            const eePct = eeFrac * 100;
            const eeHPct = eeH * 100;
            const calcMid = computeRoundTripEfficiencyPct(vePct, cePct);
            const calcLo = computeRoundTripEfficiencyPct(Math.max(0, vePct - veH), Math.max(0, cePct - ceH));
            const calcHi = computeRoundTripEfficiencyPct(vePct + veH, cePct + ceH);
            const gap = intervalGap(eePct - eeHPct, eePct + eeHPct, calcLo, calcHi);
            if (gap > Math.max(1.5, 0.02 * Math.max(eePct, calcMid))) {
              const key = `bat-ee-vece:${tbl.lineIdx}:${r}:${ve.raw}:${ce.raw}:${ee.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `bat-ee-vece-${findings.length + 1}`,
                  detector: "eng_battery_storage",
                  label: `Energy efficiency contradicts VE × CE (${lbl})`,
                  severity: gap > 5.0 ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${lbl}: VE = ${ve.raw}, CE = ${ce.raw}, EE = ${ee.raw}`,
                  computed: `VE × CE = ${calcMid.toFixed(2)}%`,
                  explanation: `Multiplying voltaic efficiency (${vePct.toFixed(2)}%) by Coulombic efficiency (${cePct.toFixed(2)}%) yields EE = ${calcMid.toFixed(2)}%, contradicting reported ${ee.raw}.`,
                  assumption: "Applies to battery cycling tables reporting VE, CE, and round-trip EE at the same current density.",
                });
              }
            }
          }
        }
      }
    }
  }

  const inlineEeRe =
    /\b(?:round[- ]?trip(?:\s+energy)?\s+efficiency|battery\s+energy\s+efficiency|cell\s+energy\s+efficiency)\s*(?:=|of|was|reached|attained|:)\s*(\d{3}(?:\.\d+)?)\s*%/gi;
  for (const m of norm.matchAll(inlineEeRe)) {
    const raw = m[1];
    if (!raw) continue;
    const val = Number(raw);
    if (!Number.isFinite(val) || val <= 100.5 || val > 500) continue;
    const idx = m.index ?? 0;
    const ctx = snippetAt(norm, idx, m[0].length);
    if (BATTERY_EE_GUARD_RE.test(ctx) || COMPARISON_PROSE_RE.test(ctx)) continue;
    const key = `bat-inline-ee:${raw}`;
    if (!seen.has(key)) {
      seen.add(key);
      findings.push({
        id: `bat-inline-ee-${findings.length + 1}`,
        detector: "eng_battery_storage",
        label: "Inline round-trip energy efficiency exceeds 100%",
        severity: "CRITICAL",
        excerpt: ctx,
        reported: m[0].trim(),
        computed: "0% ≤ EE ≤ 100%",
        explanation: `Reported round-trip energy efficiency of ${raw}% violates energy conservation (EE ≤ 100%).`,
        assumption: "Applies to electrical energy storage round-trip efficiency.",
      });
    }
  }

  return findings;
}

const CHEME_REACTOR_DOC_RE =
  /(?:\b(?:conversion|selectivity|yield|reactor|catalyst|catalytic|syngas|biogas|flue\s+gas|mass\s+fraction|mole\s+fraction|heat\s+exchanger|effectiveness|ntu|exergy|exergetic|second[- ]?law|distillation|pyrolysis|gasification|reforming|feed\s+composition|product\s+composition)\b|\b(?:mol|wt|vol)\.?\s*%)/i;

const NON_MOLAR_YIELD_RE =
  /\b(?:sty\b|space[- ]?time\s+yield|mass\s+yield|weight\s+yield|wt\.?\s*%\s*yield|g\s*\/\s*(?:l|kg|h|m2|plant)|mg\s*\/\s*g|mol\s*\/\s*h|t\s*\/?\s*ha|kg\s*\/?\s*ha|tons?\s*\/?\s*ha|tonnes?\s*\/?\s*ha|tof\b|quantum\s+yield|separation\s+factor|selectivity\s+factor|membrane\s+selectivity|ideal\s+selectivity|enantioselectivity|\bee\b|diastereoselectivity|crop\s+yield|grain\s+yield|biomass\s+yield|biogas\s+yield|bio-?oil\s+yield|plant\s+yield|fruit\s+yield|seed\s+yield|tuber\s+yield|head\s+yield|forage\s+yield|milk\s+yield|carcass\s+yield|harvest(?:ed)?\s+(?:weight|yield)|mulch(?:ing)?|cultivar|dividend\s+yield|bond\s+yield|treasury\s+yield|earnings\s+yield|yield\s+(?:curve|spread|to\s+maturity)|stock\s+return|asset\s+return|macroeconomic|portfolio|equity|crsp)\b/i;

const CURRENCY_EXCHANGE_RE =
  /\b(?:currency|currencies|exchange\s+rate|fx\s+rate|forex|eur|gbp|usd|cad|aud|chf|jpy|cny|euro|british\s+pound|us\s+dollar)\b/i;

const SENSITIVITY_ROW_RE =
  /^(?:[+-−–]\s*\d+(?:\.\d+)?\s*%|\(\s*[+-−–]\s*\d+\s*std\.?\s*dev\.?\s*\)|\(\s*base\s+case\s*\))/i;

const NON_FRACTION_YIELD_UNIT_RE =
  /(?:\(\s*(?:k?g|mg|μg|µg|ug|t|tons?|tonnes?|ha|m2|bu|lbs?|ml|l)\b|\b(?:t\s+ha|kg\s+ha|g\s+plant|g\s+pot|mg\s+g|g\s+l)\b)/i;

const HX_CTX_RE =
  /(?:\b(?:heat\s+exchanger|ntu|counter[- ]?flow|parallel[- ]?flow|cross[- ]?flow|shell[- ]and[- ]tube|plate\s+heat|lmtd|recuperator|regenerator|thermal\s+effectiveness)\b|ε-?ntu|ntu-?ε)/i;

const EXERGY_CTX_RE =
  /(?:\b(?:exergy|exergetic|second[- ]?law|second\s+law)\b|(?:^|[\s([,/])(?:η[_\s-]?(?:ii|ex)|ψ[_\s-]?ex)\b)/i;

const COMP_UNIT_RE =
  /(?:\b(?:wt|weight|mass|mol|mole|molar|vol|volume)\.?\s*%|\b(?:mass|mole|molar|volume)\s+fraction\b)/i;

const COMP_EXCLUDE_RE =
  /(?:\b(?:mg\s*\/\s*kg|mg\s*\/\s*l|ug\s*\/|ppm|ppb|ppt|mol\s*\/\s*l|g\s*\/\s*l|leach|heavy\s+metal|crystallite|diffraction|xrd|raman|photophysical|photoluminescence|pholeds?|oleds?|rate\s+constants?|doped\s+films?|device\s+performances?)\b|[μµ]g)/i;

const COMP_CAPTION_CUE_RE =
  /\b(?:composition|fractions?|distribution|proximate|ultimate|content|component|species|elemental|syngas|biogas|flue\s+gas|feed\s+gas|product\s+gas|exhaust|stream|alloy)\b/i;

const COMP_NON_SPECIES_COL_RE =
  /(?:^(?:#|no\.?|n|\d{1,2})$|\b(?:temp|pressure|flow|rate|time|yield|conversion|selectivity|ratio|hhv|lhv|density|viscosity|energy|power|cost|fwhm|d002|lc\b|la\b|eqe|plqy|cie|homo|lumo|roll[- ]?off|lifetime|tau|kr\b|knr\b|kisc|krisc|band\s*gap|wavelength|onset|peak|graphitization|crystallite|degree\s+of|nm|μm|µm|um|mm|cm|deg|ev|kev|mev|mv|kv|ma|ns|μs|µs|us|ms|ps|fs|hz|khz|mhz|ghz|cd\s*\/\s*a|lm\s*\/\s*w|height|depth|elevation|altitude|distance|position|sample|id|code|spot|point|run|trial|replicate|mean|avg\.?|average|sd|std\.?|smd|se|sem|rsd|min(?:imum)?|max(?:imum)?|median|cv|age|year|date|lat(?:itude)?|lon(?:gitude)?|thickness|diameter|width|length|area|volume|ph|pore|surface\s+area|bet)\b|[Å°τΦλ]|\[\s*(?:a°|å|nm|deg|v|ev|ns|µs|μs|m)\s*\]|\(\s*(?:nm|ev|ns|µs|μs|v|k|°c|m|s\s*-\s*1|10\s*\d+\s*s)\b)/i;

const SINGLE_SPECIES_ROW_RE =
  /^(?:[A-Z][a-z]?(?:\d?O\d?|\d)?)$/;

const XPS_ONLY_RE = /\b(?:xps|eds|edx|xrf|chns)\b/i;

const EXHAUSTIVE_OTHER_RE = /^(?:others?|balance|rest|remaining|unidentified|misc(?:\.|ellaneous)?|traces?)$/i;

function scanEngChemeReactorBalanceImpl(shared: SharedEeContext): AdvancedFinding[] {
  const norm = shared.norm;
  if (!CHEME_REACTOR_DOC_RE.test(norm)) return [];
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = getSharedTables(shared);
  const docHasHx = HX_CTX_RE.test(norm);

  for (const tbl of tables) {
    const cleanHdrs = tbl.headers.map(cleanHeader);
    const leafHdrs = tbl.leafHeaders.map(cleanHeader);
    const tblCtx = `${tbl.caption} ${cleanHdrs.join(" ")}`;

    let convCol = -1;
    let selCol = -1;
    let yieldCol = -1;
    let hxEffCol = -1;
    let exEffCol = -1;
    let exInCol = -1;
    let exOutCol = -1;

    for (let c = 0; c < cleanHdrs.length; c++) {
      const h = cleanHdrs[c] ?? "";
      const leaf = leafHdrs[c] ?? "";
      if (!h) continue;
      if (/[Δδ]|\b(?:diff|delta|gain|change|sd\b|std\b|p[- ]?val)\b/i.test(leaf)) continue;

      if (
        convCol === -1 &&
        (/\b(?:conversion|conv\.?)\b/i.test(h) || /^(?:x|x[_\s-]?[a-z0-9]+)(?:\s*\(\s*%\s*\))?$/i.test(leaf)) &&
        !/\b(?:rate|time|cost|energy|power|efficiency|factor|currency|exchange|sensitivity|scenario)\b/i.test(h)
      ) {
        if (!/^x$/i.test(leaf) || /\b(?:conversion|selectivity|yield|reactor|cataly)\b/i.test(tblCtx)) {
          convCol = c;
        }
      } else if (
        selCol === -1 &&
        /\b(?:selectivity|sel\.?)\b/i.test(h) &&
        !NON_MOLAR_YIELD_RE.test(h) &&
        !/\b(?:ratio|factor|alpha|α|h2\s*\/\s*n2|co2\s*\/\s*ch4|co2\s*\/\s*n2|o2\s*\/\s*n2)\b/i.test(h)
      ) {
        selCol = c;
      } else if (
        yieldCol === -1 &&
        /\b(?:yield)\b/i.test(h) &&
        !NON_MOLAR_YIELD_RE.test(h) &&
        !NON_FRACTION_YIELD_UNIT_RE.test(h) &&
        !/\b(?:strength|stress|point|mpa|gpa|kn)\b/i.test(h)
      ) {
        yieldCol = c;
      }

      if (
        hxEffCol === -1 &&
        (docHasHx || HX_CTX_RE.test(tblCtx)) &&
        (/\beffectiveness\b/i.test(h) || /(?:^|[\s([,/])ε(?:[_\s-]?hx)?(?=$|[\s)\],/:])/i.test(h)) &&
        !/\b(?:cost|strain|porosity|emissivity|permittivity|dissipation|extinction)\b/i.test(h)
      ) {
        hxEffCol = c;
      }

      if (
        exEffCol === -1 &&
        (/\b(?:exergy\s+efficiency|exergetic\s+efficiency|second[- ]?law\s+efficiency)\b/i.test(h) ||
          /(?:^|[\s([,/])(?:η[_\s-]?(?:ii|ex)|ψ[_\s-]?ex)\b/i.test(h))
      ) {
        exEffCol = c;
      } else if (
        exInCol === -1 &&
        EXERGY_CTX_RE.test(tblCtx) &&
        /\b(?:exergy\s+in(?:put)?|fuel\s+exergy|inlet\s+exergy|ex[_\s-]?(?:in|f)|e[_\s-]?in)\b/i.test(h)
      ) {
        exInCol = c;
      } else if (
        exOutCol === -1 &&
        EXERGY_CTX_RE.test(tblCtx) &&
        /\b(?:exergy\s+out(?:put)?|product\s+exergy|outlet\s+exergy|useful\s+exergy|ex[_\s-]?(?:out|p)|e[_\s-]?out)\b/i.test(h)
      ) {
        exOutCol = c;
      }
    }

    if (
      (convCol !== -1 || selCol !== -1 || yieldCol !== -1) &&
      !NON_MOLAR_YIELD_RE.test(tbl.caption) &&
      !NON_MOLAR_YIELD_RE.test(tblCtx) &&
      !CURRENCY_EXCHANGE_RE.test(tblCtx) &&
      !/\b(?:input\s+sensitivity|sensitivity\s+analysis)\b/i.test(tblCtx) &&
      /\b(?:conversion|selectivity|yield|reactor|cataly)\b/i.test(tblCtx)
    ) {
      const inferColPct = (col: number): boolean => {
        if (col === -1) return false;
        if (/%/.test(cleanHdrs[col] ?? "")) return true;
        let maxV = 0;
        let anyPct = false;
        for (const r of tbl.rows) {
          const v = parseLeadingNum(r[col] ?? "");
          if (v) {
            if (v.isPercent) anyPct = true;
            if (v.val > maxV) maxV = v.val;
          }
        }
        return anyPct || maxV > 1.5;
      };
      const convPct = inferColPct(convCol);
      const selPct = inferColPct(selCol);
      const yieldPct = inferColPct(yieldCol);

      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
        if (
          SUMMARY_ROW_RE.test(lbl) ||
          TOTAL_ROW_RE.test(lbl) ||
          SENSITIVITY_ROW_RE.test(lbl) ||
          CURRENCY_EXCHANGE_RE.test(row.join(" "))
        ) {
          continue;
        }
        const rowNums = row.slice(1).map((c) => parseLeadingNum(c)).filter((v): v is NumVal => v !== null);
        if (
          rowNums.length >= 2 &&
          rowNums.every((v) => !v.isPercent && v.decimals === 0 && v.val <= -1 && v.val >= -3)
        ) {
          continue;
        }
        if (row.length > cleanHdrs.length + 1) continue;

        const xNum = convCol !== -1 ? parseLeadingNum(row[convCol] ?? "") : null;
        const sNum = selCol !== -1 ? parseLeadingNum(row[selCol] ?? "") : null;
        const yNum = yieldCol !== -1 ? parseLeadingNum(row[yieldCol] ?? "") : null;

        const normRate = (n: NumVal | null, colPct: boolean): { v: number; h: number; scale: number; raw: string } | null => {
          if (!n) return null;
          const isP = n.isPercent || colPct;
          const sc = isP ? 100 : 1;
          return { v: n.val / sc, h: n.halfUlp / sc, scale: sc, raw: n.raw };
        };

        const x = normRate(xNum, convPct);
        const s = normRate(sNum, selPct);
        const y = normRate(yNum, yieldPct);

        const checkBound = (item: { v: number; h: number; scale: number; raw: string } | null, name: string) => {
          if (!item) return false;
          if ((item.v - item.h > 1.005 && item.v < 5) || item.v + item.h < -0.005) {
            const key = `cheme-oob:${tbl.lineIdx}:${r}:${name}:${item.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `cheme-oob-${findings.length + 1}`,
                detector: "eng_cheme_reactor_balance",
                label: `Reactor ${name} outside [0, 100%] (${lbl})`,
                severity: "CRITICAL",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: ${name} = ${item.raw}`,
                computed: `0 ≤ ${name} ≤ ${item.scale === 100 ? "100%" : "1.0"}`,
                explanation: `Stoichiometric mass balance bounds reactor ${name} in [0, ${item.scale === 100 ? "100%" : "1.0"}]; reported ${item.raw} is physically impossible.`,
                assumption: "Applies to molar reactor conversion, selectivity, and yield.",
              });
            }
            return true;
          }
          return false;
        };

        const xBad = checkBound(x, "conversion");
        const sBad = checkBound(s, "selectivity");
        const yBad = checkBound(y, "yield");
        if (xBad || sBad || yBad) continue;

        if (x && y && y.v - y.h > x.v + x.h + 0.015) {
          const key = `cheme-y-gt-x:${tbl.lineIdx}:${r}:${x.raw}:${y.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `cheme-y-gt-x-${findings.length + 1}`,
              detector: "eng_cheme_reactor_balance",
              label: `Reactor yield exceeds conversion Y > X (${lbl})`,
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: Conversion X = ${x.raw}, Yield Y = ${y.raw}`,
              computed: `Y = X · S ≤ X = ${(x.v * y.scale).toFixed(2)}${y.scale === 100 ? "%" : ""}`,
              explanation: `Because selectivity S ≤ 100%, product yield (${(y.v * 100).toFixed(1)}%) cannot exceed reactant conversion (${(x.v * 100).toFixed(1)}%).`,
              assumption: "Applies when conversion and yield are evaluated on the same molar/carbon stoichiometric basis.",
            });
          }
          continue;
        }

        if (x && s && y) {
          const yCalc = computeReactorYield(x.v, s.v, false);
          const yLo = computeReactorYield(Math.max(0, x.v - x.h), Math.max(0, s.v - s.h), false);
          const yHi = computeReactorYield(Math.min(1, x.v + x.h), Math.min(1, s.v + s.h), false);
          const gap = intervalGap(y.v - y.h, y.v + y.h, yLo, yHi);
          if (gap > Math.max(0.018, 0.03 * Math.max(y.v, yCalc))) {
            const key = `cheme-yxs:${tbl.lineIdx}:${r}:${x.raw}:${s.raw}:${y.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const u = y.scale === 100 ? "%" : "";
              findings.push({
                id: `cheme-yxs-${findings.length + 1}`,
                detector: "eng_cheme_reactor_balance",
                label: `Reactor yield contradicts X · S closure (${lbl})`,
                severity: gap > 0.05 ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: X = ${x.raw}, S = ${s.raw}, Y = ${y.raw}`,
                computed: `X · S = ${(yCalc * y.scale).toFixed(2)}${u} (band [${(yLo * y.scale).toFixed(2)}, ${(yHi * y.scale).toFixed(2)}]${u})`,
                explanation: `By definition Y = X · S = ${(yCalc * y.scale).toFixed(2)}${u}, contradicting reported Y = ${y.raw} by ${(gap * y.scale).toFixed(2)}${u}.`,
                assumption: "Applies when conversion, selectivity, and yield share the same limiting reactant and stoichiometric basis.",
                proof: buildVerifiedProof("product", [x.v, s.v], y.v.toFixed(4)),
              });
            }
          }
        }
      }
    }

    const dataHdrCtx = cleanHdrs.slice(1).join(" ");
    const captionHasPureAdditiveLoading =
      COMP_UNIT_RE.test(tbl.caption) &&
      !COMP_UNIT_RE.test(dataHdrCtx) &&
      !COMP_CAPTION_CUE_RE.test(tbl.caption) &&
      /\b\d+(?:\.\d+)?\s*(?:wt|vol|mol)\.?\s*%/i.test(tbl.caption);
    const isCompTable =
      (COMP_UNIT_RE.test(tbl.caption) || COMP_UNIT_RE.test(dataHdrCtx)) &&
      !captionHasPureAdditiveLoading &&
      !COMP_EXCLUDE_RE.test(tblCtx) &&
      !/\b(?:major\s+components|main\s+components|selected\s+species|top\s+\d+)\b/i.test(tblCtx);

    if (isCompTable) {
      const totalRowIdx = tbl.rows.findIndex((r) => TOTAL_ROW_RE.test(cleanHeader(r[0] ?? "")));
      const totalColIdx = cleanHdrs.findIndex((h) => TOTAL_ROW_RE.test(h));
      const skipXpsNoTotal = XPS_ONLY_RE.test(tblCtx) && totalRowIdx === -1 && totalColIdx === -1;

      if (!skipXpsNoTotal) {
        const compCols: number[] = [];
        for (let c = 1; c < cleanHdrs.length; c++) {
          if (c === totalColIdx) continue;
          const h = cleanHdrs[c] ?? "";
          if (COMP_UNIT_RE.test(h)) compCols.push(c);
        }

        const isColumnWiseStream =
          compCols.length >= 1 &&
          (totalRowIdx >= 2 ||
            tbl.rows.some((r) => EXHAUSTIVE_OTHER_RE.test(cleanHeader(r[0] ?? ""))) ||
            (compCols.length <= 2 && tbl.rows.length >= 3));

        if (isColumnWiseStream) {
          const dataRows = totalRowIdx >= 2 ? tbl.rows.slice(0, totalRowIdx) : tbl.rows;
          const hasOtherRow = dataRows.some((r) => EXHAUSTIVE_OTHER_RE.test(cleanHeader(r[0] ?? "")));
          for (const c of compCols) {
            const colHdr = cleanHdrs[c] ?? `Col ${c}`;
            const colIsPct = /%/.test(colHdr);
            let sum = 0;
            let sumH = 0;
            let cnt = 0;
            let maxV = 0;
            for (const r of dataRows) {
              const rLbl = cleanHeader(r[0] ?? "");
              if (SUMMARY_ROW_RE.test(rLbl) || TOTAL_ROW_RE.test(rLbl)) continue;
              const v = parseLeadingNum(r[c] ?? "");
              if (!v || v.val < 0) continue;
              sum += v.val;
              sumH += v.halfUlp;
              cnt++;
              if (v.val > maxV) maxV = v.val;
            }
            if (cnt < 2) continue;
            const scale = colIsPct || maxV > 1.5 ? 100 : 1;
            const unit = scale === 100 ? "%" : "";

            if (totalRowIdx >= 2) {
              const totNum = parseLeadingNum(tbl.rows[totalRowIdx]?.[c] ?? "");
              if (totNum && totNum.val > 0) {
                const tol = sumH + totNum.halfUlp + (scale === 100 ? 1.5 : 0.015);
                const diff = Math.abs(sum - totNum.val);
                if (diff > tol) {
                  const key = `cheme-comp-coltot:${tbl.lineIdx}:${c}:${sum.toFixed(2)}:${totNum.raw}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                      id: `cheme-comp-tot-${findings.length + 1}`,
                      detector: "eng_cheme_reactor_balance",
                      label: `Composition column sum contradicts printed Total (${colHdr})`,
                      severity: diff > scale * 0.05 ? "CRITICAL" : "HIGH",
                      excerpt: `${colHdr}: ${cnt} components sum to ${sum.toFixed(2)}${unit}, Total = ${totNum.raw}`,
                      reported: `${colHdr}: Total = ${totNum.raw}`,
                      computed: `Sum of ${cnt} component fractions = ${sum.toFixed(2)}${unit}`,
                      explanation: `Summing the ${cnt} component fractions in "${colHdr}" gives ${sum.toFixed(2)}${unit}, contradicting printed Total = ${totNum.raw} (discrepancy ${diff.toFixed(2)}${unit}).`,
                      assumption: "Applies to stream/feed/product mass or molar fraction tables with a Total row.",
                    });
                  }
                } else if (totNum.val - totNum.halfUlp > scale * 1.025 && totNum.val < scale * 3.5) {
                  const key = `cheme-comp-coltot100:${tbl.lineIdx}:${c}:${totNum.raw}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                      id: `cheme-comp-over-${findings.length + 1}`,
                      detector: "eng_cheme_reactor_balance",
                      label: `Composition Total exceeds ${scale}${unit} (${colHdr})`,
                      severity: "CRITICAL",
                      excerpt: `${colHdr}: Total = ${totNum.raw}`,
                      reported: `${colHdr}: Total = ${totNum.raw}`,
                      computed: `Σ fractions = ${scale}${unit}`,
                      explanation: `Mass/molar fraction closure requires Σ fractions = ${scale}${unit}; reported Total = ${totNum.raw} exceeds unity.`,
                      assumption: "Applies to single-stream mass/molar/volume fraction partitions.",
                    });
                  }
                }
              }
            } else {
              if (sum - sumH > scale * 1.025 && sum < scale * 3.5) {
                const key = `cheme-comp-colover:${tbl.lineIdx}:${c}:${sum.toFixed(2)}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `cheme-comp-colover-${findings.length + 1}`,
                    detector: "eng_cheme_reactor_balance",
                    label: `Composition fractions exceed ${scale}${unit} (${colHdr})`,
                    severity: sum > scale * 1.08 ? "CRITICAL" : "HIGH",
                    excerpt: `${colHdr}: ${cnt} components sum to ${sum.toFixed(2)}${unit}`,
                    reported: `${colHdr}: Σ = ${sum.toFixed(2)}${unit}`,
                    computed: `Σ fractions ≤ ${scale}${unit}`,
                    explanation: `The ${cnt} component fractions in "${colHdr}" sum to ${sum.toFixed(2)}${unit}, exceeding the physical closure bound of ${scale}${unit}.`,
                    assumption: "Applies when rows partition one stream's mass, mole, or volume composition.",
                  });
                }
              } else if (hasOtherRow && sum + sumH < scale * 0.95) {
                const key = `cheme-comp-colunder:${tbl.lineIdx}:${c}:${sum.toFixed(2)}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `cheme-comp-colunder-${findings.length + 1}`,
                    detector: "eng_cheme_reactor_balance",
                    label: `Exhaustive composition fractions sum below ${scale}${unit} (${colHdr})`,
                    severity: "HIGH",
                    excerpt: `${colHdr}: ${cnt} components (incl. Balance/Others) sum to ${sum.toFixed(2)}${unit}`,
                    reported: `${colHdr}: Σ = ${sum.toFixed(2)}${unit}`,
                    computed: `Σ fractions = ${scale}${unit}`,
                    explanation: `An exhaustive composition column including an Others/Balance row must sum to ${scale}${unit}, but printed entries sum to ${sum.toFixed(2)}${unit}.`,
                    assumption: "Applies to exhaustive stream composition partitions containing an Others/Balance entry.",
                  });
                }
              }
            }
          }
        } else {
          const speciesCols: number[] = [];
          let nonSpeciesCols = 0;
          for (let c = 1; c < cleanHdrs.length; c++) {
            if (c === totalColIdx) continue;
            const h = cleanHdrs[c] ?? "";
            if (COMP_NON_SPECIES_COL_RE.test(h)) {
              nonSpeciesCols++;
              continue;
            }
            speciesCols.push(c);
          }
          const hasOtherCol = speciesCols.some((c) => EXHAUSTIVE_OTHER_RE.test(leafHdrs[c] ?? ""));
          const hasProximateAndUltimate =
            (/\bproximate\b/i.test(tblCtx) && /\bultimate\b/i.test(tblCtx)) ||
            (speciesCols.some((c) => /\b(?:moisture|ash|volatile|fixed\s+carbon)\b/i.test(cleanHdrs[c] ?? "")) &&
              speciesCols.some((c) => /^(?:c|h|n|s|o)(?:\s*\([^)]*\))?$/i.test((leafHdrs[c] ?? "").trim())));
          const totalDataCols = speciesCols.length + nonSpeciesCols;
          if (
            !hasProximateAndUltimate &&
            speciesCols.length >= 3 &&
            (totalColIdx !== -1 || speciesCols.length / Math.max(1, totalDataCols) >= 0.6)
          ) {
            const tblIsPct = /%/.test(tblCtx);
            for (let r = 0; r < tbl.rows.length; r++) {
              const row = tbl.rows[r] ?? [];
              const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
              if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;
              if (totalColIdx === -1 && /^total\b/i.test(lbl)) continue;
              if (totalColIdx === -1 && SINGLE_SPECIES_ROW_RE.test(lbl)) continue;
              let sum = 0;
              let sumH = 0;
              let cnt = 0;
              let maxV = 0;
              let minV = Infinity;
              for (const c of speciesCols) {
                const v = parseLeadingNum(row[c] ?? "");
                if (!v || v.val < 0) continue;
                sum += v.val;
                sumH += v.halfUlp;
                cnt++;
                if (v.val > maxV) maxV = v.val;
                if (v.val < minV) minV = v.val;
              }
              if (cnt < 3) continue;
              const meanV = sum / cnt;
              if (totalColIdx === -1 && minV >= 5 && meanV > 0 && (maxV - minV) / meanV < 0.08) {
                continue;
              }
              const scale = tblIsPct || maxV > 1.5 ? 100 : 1;
              const unit = scale === 100 ? "%" : "";

              if (totalColIdx !== -1) {
                const totNum = parseLeadingNum(row[totalColIdx] ?? "");
                if (totNum && totNum.val > 0) {
                  const tol = sumH + totNum.halfUlp + (scale === 100 ? 1.5 : 0.015);
                  const diff = Math.abs(sum - totNum.val);
                  if (diff > tol) {
                    const key = `cheme-comp-rowtot:${tbl.lineIdx}:${r}:${sum.toFixed(2)}:${totNum.raw}`;
                    if (!seen.has(key)) {
                      seen.add(key);
                      findings.push({
                        id: `cheme-comp-rowtot-${findings.length + 1}`,
                        detector: "eng_cheme_reactor_balance",
                        label: `Composition row sum contradicts printed Total (${lbl})`,
                        severity: diff > scale * 0.05 ? "CRITICAL" : "HIGH",
                        excerpt: row.join(" | ").slice(0, 220),
                        reported: `${lbl}: Total = ${totNum.raw}`,
                        computed: `Sum of ${cnt} component fractions = ${sum.toFixed(2)}${unit}`,
                        explanation: `Summing the ${cnt} component fractions for "${lbl}" yields ${sum.toFixed(2)}${unit}, contradicting printed Total = ${totNum.raw}.`,
                        assumption: "Applies to row-wise mass/molar composition tables with a Total column.",
                      });
                    }
                  }
                }
              } else if (sum - sumH > scale * 1.025 && sum < scale * 3.5) {
                const key = `cheme-comp-rowover:${tbl.lineIdx}:${r}:${sum.toFixed(2)}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `cheme-comp-rowover-${findings.length + 1}`,
                    detector: "eng_cheme_reactor_balance",
                    label: `Composition row fractions exceed ${scale}${unit} (${lbl})`,
                    severity: sum > scale * 1.08 ? "CRITICAL" : "HIGH",
                    excerpt: row.join(" | ").slice(0, 220),
                    reported: `${lbl}: Σ = ${sum.toFixed(2)}${unit}`,
                    computed: `Σ fractions ≤ ${scale}${unit}`,
                    explanation: `Component fractions for "${lbl}" sum to ${sum.toFixed(2)}${unit}, exceeding the physical 100% (1.0) mass/molar closure ceiling.`,
                    assumption: "Applies when species columns partition one sample's mass, mole, or volume composition.",
                  });
                }
              } else if (hasOtherCol && sum + sumH < scale * 0.95) {
                const key = `cheme-comp-rowunder:${tbl.lineIdx}:${r}:${sum.toFixed(2)}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `cheme-comp-rowunder-${findings.length + 1}`,
                    detector: "eng_cheme_reactor_balance",
                    label: `Exhaustive composition row sums below ${scale}${unit} (${lbl})`,
                    severity: "HIGH",
                    excerpt: row.join(" | ").slice(0, 220),
                    reported: `${lbl}: Σ = ${sum.toFixed(2)}${unit}`,
                    computed: `Σ fractions = ${scale}${unit}`,
                    explanation: `Exhaustive composition fractions (including Others/Balance) for "${lbl}" sum to ${sum.toFixed(2)}${unit}, well below ${scale}${unit}.`,
                    assumption: "Applies to exhaustive composition partitions containing an Others/Balance column.",
                  });
                }
              }
            }
          }
        }
      }
    }

    if (hxEffCol !== -1) {
      const isPctHdr = /%/.test(cleanHdrs[hxEffCol] ?? "");
      const vals = tbl.rows.map((r) => parseLeadingNum(r[hxEffCol] ?? "")).filter((v): v is NumVal => v !== null);
      const colIsPct = isPctHdr || vals.some((v) => v.isPercent) || vals.some((v) => v.val > 10 && v.val <= 100);
      const scale = colIsPct ? 100 : 1;
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
        if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;
        const eps = parseLeadingNum(row[hxEffCol] ?? "");
        if (!eps) continue;
        const v = eps.val / scale;
        const h = eps.halfUlp / scale;
        if ((v - h > 1.005 && v < 5) || v + h < -0.005) {
          const key = `cheme-hx:${tbl.lineIdx}:${r}:${eps.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `cheme-hx-${findings.length + 1}`,
              detector: "eng_cheme_reactor_balance",
              label: `Heat-exchanger effectiveness outside [0, 1] (${lbl})`,
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: ε = ${eps.raw}`,
              computed: `0 ≤ ε = Q / Q_max ≤ ${scale === 100 ? "100%" : "1.0"}`,
              explanation: `By the second law of thermodynamics, heat-exchanger effectiveness ε = Q / Q_max cannot exceed 1 (100%); reported ${eps.raw} is physically impossible.`,
              assumption: "Applies to heat-exchanger thermal effectiveness ε.",
            });
          }
        }
      }
    }

    if (exEffCol !== -1) {
      const isPctHdr = /%/.test(cleanHdrs[exEffCol] ?? "");
      const vals = tbl.rows.map((r) => parseLeadingNum(r[exEffCol] ?? "")).filter((v): v is NumVal => v !== null);
      const colIsPct = isPctHdr || vals.some((v) => v.isPercent) || vals.some((v) => v.val > 1.5);
      const scale = colIsPct ? 100 : 1;
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
        if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;
        const ex = parseLeadingNum(row[exEffCol] ?? "");
        if (!ex) continue;
        const v = ex.val / scale;
        const h = ex.halfUlp / scale;
        if ((v - h > 1.005 && v < 5) || v + h < -0.005) {
          const key = `cheme-ex-oob:${tbl.lineIdx}:${r}:${ex.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `cheme-ex-oob-${findings.length + 1}`,
              detector: "eng_cheme_reactor_balance",
              label: `Second-law / exergy efficiency outside [0, 100%] (${lbl})`,
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: η_II = ${ex.raw}`,
              computed: `0 ≤ η_II ≤ ${scale === 100 ? "100%" : "1.0"}`,
              explanation: `Because exergy destruction is non-negative (I ≥ 0), second-law/exergy efficiency η_II cannot exceed 100%; reported ${ex.raw} violates the second law of thermodynamics.`,
              assumption: "Applies to thermodynamic second-law / exergy efficiency.",
            });
          }
          continue;
        }

        if (exInCol !== -1 && exOutCol !== -1) {
          const ein = parseLeadingNum(row[exInCol] ?? "");
          const eout = parseLeadingNum(row[exOutCol] ?? "");
          if (ein && eout && ein.val > 0 && eout.val >= 0) {
            const calcMid = computeExergyEfficiencyPct(eout.val, ein.val) / 100;
            const calcLo = Math.max(0, eout.val - eout.halfUlp) / (ein.val + ein.halfUlp);
            const calcHi = (eout.val + eout.halfUlp) / Math.max(1e-12, ein.val - ein.halfUlp);
            const gap = intervalGap(v - h, v + h, calcLo, calcHi);
            if (gap > Math.max(0.02, 0.03 * Math.max(v, calcMid))) {
              const key = `cheme-ex-replay:${tbl.lineIdx}:${r}:${ein.raw}:${eout.raw}:${ex.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `cheme-ex-replay-${findings.length + 1}`,
                  detector: "eng_cheme_reactor_balance",
                  label: `Exergy efficiency contradicts Ex_out / Ex_in (${lbl})`,
                  severity: gap > 0.08 ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${lbl}: Ex_in = ${ein.raw}, Ex_out = ${eout.raw}, η_II = ${ex.raw}`,
                  computed: `Ex_out / Ex_in = ${(calcMid * scale).toFixed(2)}${scale === 100 ? "%" : ""}`,
                  explanation: `Dividing product exergy (${eout.raw}) by fuel/input exergy (${ein.raw}) yields η_II = ${(calcMid * scale).toFixed(2)}${scale === 100 ? "%" : ""}, contradicting reported ${ex.raw}.`,
                  assumption: "Applies when Ex_in and Ex_out share identical energy/power units.",
                });
              }
            }
          }
        }
      }
    }
  }

  const inlineHxRe =
    /\b(?:heat\s+exchanger\s+effectiveness|thermal\s+effectiveness)\s*(?:=|of|was|reached|:)\s*(\d+(?:\.\d+)?)\s*(%?)/gi;
  for (const m of norm.matchAll(inlineHxRe)) {
    const num = parseSciOrDec(`${m[1] ?? ""}${m[2] ?? ""}`);
    if (!num) continue;
    const scale = num.isPercent ? 100 : 1;
    const v = num.val / scale;
    if (v - num.halfUlp / scale > 1.005 && v < 5) {
      const ctx = snippetAt(norm, m.index ?? 0, m[0].length);
      if (/\b(?:improved\s+by|increased\s+by|decreased\s+by|reduced\s+by|higher\s+than|lower\s+than|ratio\s+of)\b/i.test(ctx)) continue;
      const key = `cheme-inline-hx:${num.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `cheme-inline-hx-${findings.length + 1}`,
          detector: "eng_cheme_reactor_balance",
          label: "Inline heat-exchanger effectiveness exceeds 1",
          severity: "CRITICAL",
          excerpt: ctx,
          reported: m[0].trim(),
          computed: "0 ≤ ε ≤ 1 (0% ≤ ε ≤ 100%)",
          explanation: `Heat-exchanger effectiveness cannot exceed 1 (100%); reported ${num.raw} violates the second law.`,
          assumption: "Applies to heat-exchanger thermal effectiveness.",
        });
      }
    }
  }

  const inlineExRe =
    /\b(?:exergy\s+efficiency|exergetic\s+efficiency|second[- ]?law\s+efficiency)\s*(?:=|of|was|reached|attained|:)\s*(\d{3}(?:\.\d+)?)\s*%/gi;
  for (const m of norm.matchAll(inlineExRe)) {
    const raw = m[1];
    if (!raw) continue;
    const val = Number(raw);
    if (!Number.isFinite(val) || val <= 100.5 || val > 500) continue;
    const ctx = snippetAt(norm, m.index ?? 0, m[0].length);
    if (/\b(?:improved\s+by|increased\s+by|decreased\s+by|reduced\s+by|higher\s+than|lower\s+than)\b/i.test(ctx)) continue;
    const key = `cheme-inline-ex:${raw}`;
    if (!seen.has(key)) {
      seen.add(key);
      findings.push({
        id: `cheme-inline-ex-${findings.length + 1}`,
        detector: "eng_cheme_reactor_balance",
        label: "Inline exergy / second-law efficiency exceeds 100%",
        severity: "CRITICAL",
        excerpt: ctx,
        reported: m[0].trim(),
        computed: "0% ≤ η_II ≤ 100%",
        explanation: `Reported exergy/second-law efficiency of ${raw}% exceeds the physical ceiling of 100%.`,
        assumption: "Applies to thermodynamic exergy efficiency.",
      });
    }
  }

  const sentences = norm.split(/(?<=[.;\n])\s+|\n{2,}/);
  for (const rawSent of sentences) {
    const sent = rawSent.trim();
    if (sent.length < 24 || sent.length > 480 || sent.includes("\t")) continue;
    if (NON_MOLAR_YIELD_RE.test(sent)) continue;
    const cm = sent.match(/\bconversion\s*(?:=|of|was|reached|:)\s*(\d{1,3}(?:\.\d+)?)\s*%/i);
    const sm = sent.match(/\bselectivity\s*(?:=|of|was|reached|:)\s*(\d{1,3}(?:\.\d+)?)\s*%/i);
    const ym = sent.match(/\byield\s*(?:=|of|was|reached|:)\s*(\d{1,3}(?:\.\d+)?)\s*%/i);
    if (!cm?.[1] || !sm?.[1] || !ym?.[1]) continue;
    const spanStart = Math.min(cm.index ?? 0, sm.index ?? 0, ym.index ?? 0);
    const spanEnd = Math.max(
      (cm.index ?? 0) + cm[0].length,
      (sm.index ?? 0) + sm[0].length,
      (ym.index ?? 0) + ym[0].length,
    );
    if (COMPARISON_PROSE_RE.test(sent.slice(spanStart, spanEnd))) continue;
    const xN = parseSciOrDec(`${cm[1]}%`);
    const sN = parseSciOrDec(`${sm[1]}%`);
    const yN = parseSciOrDec(`${ym[1]}%`);
    if (!xN || !sN || !yN) continue;
    if (xN.val > 100 || sN.val > 100 || yN.val > 100) continue;
    const x = xN.val / 100;
    const s = sN.val / 100;
    const y = yN.val / 100;
    const hx = xN.halfUlp / 100;
    const hs = sN.halfUlp / 100;
    const hy = yN.halfUlp / 100;
    const yCalc = computeReactorYield(x, s, false);
    const yLo = computeReactorYield(Math.max(0, x - hx), Math.max(0, s - hs), false);
    const yHi = computeReactorYield(Math.min(1, x + hx), Math.min(1, s + hs), false);
    const gap = intervalGap(y - hy, y + hy, yLo, yHi);
    if (gap > Math.max(0.02, 0.03 * Math.max(y, yCalc))) {
      const key = `cheme-prose-yxs:${xN.raw}:${sN.raw}:${yN.raw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `cheme-prose-yxs-${findings.length + 1}`,
          detector: "eng_cheme_reactor_balance",
          label: "Inline reactor yield contradicts X · S closure",
          severity: gap > 0.05 ? "CRITICAL" : "HIGH",
          excerpt: sent.slice(0, 220),
          reported: `X = ${xN.raw}, S = ${sN.raw}, Y = ${yN.raw}`,
          computed: `X · S = ${(yCalc * 100).toFixed(2)}%`,
          explanation: `From conversion ${xN.raw} and selectivity ${sN.raw}, stoichiometric yield is X · S = ${(yCalc * 100).toFixed(2)}%, contradicting reported ${yN.raw}.`,
          assumption: "Applies to single-reaction molar conversion, selectivity, and yield.",
        });
      }
    }
  }

  return findings;
}

const DIMLESS_DOC_RE =
  /\b(?:reynolds|p[eé]clet|prandtl|schmidt|lewis\s+number|nusselt|sherwood|kinematic\s+viscosity|dynamic\s+viscosity|laminar|turbulent|pipe\s+flow|boundary\s+layer|heat\s+transfer|mass\s+transfer|convective\s+heat)\b/i;

const NON_NEWTONIAN_RE =
  /\b(?:non[- ]?newtonian|power[- ]?law|herschel[- ]?bulkley|bingham|ostwald|generalized\s+reynolds|consistency\s+index|flow\s+behavior\s+index|shear[- ]?thinning|carreau)\b/i;

function parseDensityUnitToKgM3(h: string): number | null {
  if (/\bkg\s*(?:\/\s*m\s*[³3]|m\s*[-−–]?\s*[³3])/i.test(h)) return 1;
  if (/\bg\s*(?:\/\s*(?:cm\s*[³3]|ml)|cm\s*[-−–]?\s*[³3]|ml\s*[-−–]?\s*1)/i.test(h)) return 1000;
  if (/\bkg\s*(?:\/\s*l|l\s*[-−–]?\s*1)/i.test(h)) return 1000;
  if (/\bg\s*(?:\/\s*l|l\s*[-−–]?\s*1)/i.test(h)) return 1;
  return null;
}

function parseVelocityUnitToMs(h: string): number | null {
  if (/\bmm\s*(?:\/\s*s|s\s*[-−–]?\s*1)/i.test(h)) return 1e-3;
  if (/\bcm\s*(?:\/\s*s|s\s*[-−–]?\s*1)/i.test(h)) return 1e-2;
  if (/(?:^|[\s([/])m\s*(?:\/\s*s|s\s*[-−–]?\s*1)/i.test(h)) return 1;
  return null;
}

function parseLengthUnitToM(h: string): number | null {
  if (/(?:^|[\s([/])(?:μm|µm|um)\b/i.test(h)) return 1e-6;
  if (/\bmm\b/i.test(h)) return 1e-3;
  if (/\bcm\b/i.test(h)) return 1e-2;
  if (/\(\s*m\s*\)|\[\s*m\s*\]|\bm\s*$/i.test(h) && !/\b(?:m\/s|m2|m²|m3|m³|mol|min|mpa|mw|mv|ma|mg)\b/i.test(h)) {
    return 1;
  }
  return null;
}

function parseDynViscUnitToPaS(h: string): number | null {
  if (/(?:^|[\s([/])(?:μpa|µpa|upa)\s*[·.\s*-]?\s*s\b/i.test(h)) return 1e-6;
  if (/\b(?:mpa\s*[·.\s*-]?\s*s|cp\b|centipoise)\b/i.test(h)) return 1e-3;
  if (/\b(?:pa\s*[·.\s*-]?\s*s|kg\s*\/\s*\(\s*m\s*[·.\s*]?\s*s\s*\)|kg\s*m\s*[-−–]?\s*1\s*s\s*[-−–]?\s*1|n\s*[·.\s*]?\s*s\s*\/\s*m\s*[²2])\b/i.test(h)) {
    return 1;
  }
  return null;
}

function parseKinViscUnitToM2S(h: string): number | null {
  if (/\b(?:mm\s*[²2]\s*\/\s*s|mm\s*[²2]\s*s\s*[-−–]?\s*1|cst\b|centistokes)\b/i.test(h)) return 1e-6;
  if (/\b(?:cm\s*[²2]\s*\/\s*s|cm\s*[²2]\s*s\s*[-−–]?\s*1|stokes)\b/i.test(h)) return 1e-4;
  if (/\b(?:m\s*[²2]\s*\/\s*s|m\s*[²2]\s*s\s*[-−–]?\s*1)\b/i.test(h)) return 1;
  return null;
}

function scanEngChemeDimensionlessImpl(shared: SharedEeContext): AdvancedFinding[] {
  const norm = shared.norm;
  if (!DIMLESS_DOC_RE.test(norm)) return [];
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = getSharedTables(shared);
  const docInvertedLe = /\ble\s*=\s*(?:pr\s*\/\s*sc|d\s*\/\s*α)/i.test(norm);
  const docIsNonNewtonian = NON_NEWTONIAN_RE.test(norm);

  for (const tbl of tables) {
    const cleanHdrs = tbl.headers.map(cleanHeader);
    const leafHdrs = tbl.leafHeaders.map(cleanHeader);
    const tblCtx = `${tbl.caption} ${cleanHdrs.join(" ")}`;
    const isNonNewtonian = docIsNonNewtonian || NON_NEWTONIAN_RE.test(tblCtx);

    let reCol = -1;
    let prCol = -1;
    let scCol = -1;
    let peCol = -1;
    let peKind: "thermal" | "mass" | "any" = "any";
    let leCol = -1;

    let rhoCol = -1;
    let rhoScale = 0;
    let velCol = -1;
    let velScale = 0;
    let lenCol = -1;
    let lenScale = 0;
    let muCol = -1;
    let muScale = 0;
    let nuCol = -1;
    let nuScale = 0;

    for (let c = 0; c < cleanHdrs.length; c++) {
      const h = cleanHdrs[c] ?? "";
      const leaf = leafHdrs[c] ?? "";
      if (!h) continue;
      if (/[Δδ]|\b(?:diff|delta|error|sd\b|std\b|p[- ]?val)\b/i.test(leaf)) continue;

      if (
        reCol === -1 &&
        (/^(?:re|re[_\s-]?(?:d|l|p|h|x)|reynolds(?:\s+number)?)(?:\s*\([^)]*\))?$/i.test(leaf) ||
          /\breynolds(?:\s+number)?\b/i.test(h)) &&
        !/\b(?:generalized|modified|magnetic|re[_\s-]?(?:g|mr))\b/i.test(h)
      ) {
        reCol = c;
      } else if (
        prCol === -1 &&
        (/^(?:pr|prandtl(?:\s+number)?)(?:\s*\([^)]*\))?$/i.test(leaf) || /\bprandtl(?:\s+number)?\b/i.test(h))
      ) {
        prCol = c;
      } else if (
        scCol === -1 &&
        (/^(?:sc|schmidt(?:\s+number)?)(?:\s*\([^)]*\))?$/i.test(leaf) || /\bschmidt(?:\s+number)?\b/i.test(h))
      ) {
        scCol = c;
      } else if (
        peCol === -1 &&
        (/^(?:pe|pe[_\s-]?(?:t|th|m|h|mass|thermal)|p[eé]clet(?:\s+number)?)(?:\s*\([^)]*\))?$/i.test(leaf) ||
          /\bp[eé]clet(?:\s+number)?\b/i.test(h))
      ) {
        peCol = c;
        if (/\b(?:pe[_\s-]?(?:m|mass)|mass\s+p[eé]clet)\b/i.test(h)) peKind = "mass";
        else if (/\b(?:pe[_\s-]?(?:t|th|h|thermal)|thermal\s+p[eé]clet)\b/i.test(h)) peKind = "thermal";
      } else if (
        leCol === -1 &&
        (/^(?:le|lewis(?:\s+number)?)(?:\s*\([^)]*\))?$/i.test(leaf) || /\blewis(?:\s+number)?\b/i.test(h))
      ) {
        leCol = c;
      }

      if (rhoCol === -1 && (/\b(?:density|rho)\b/i.test(h) || /(?:^|[\s([,/])ρ(?=$|[\s)\],/:_-])/i.test(h))) {
        const sc = parseDensityUnitToKgM3(h);
        if (sc !== null) {
          rhoCol = c;
          rhoScale = sc;
        }
      }
      if (velCol === -1 && /\b(?:velocity|speed|u\b|v\b|u[_\s-]?(?:mean|avg|in|0)?|v[_\s-]?(?:mean|avg|in|0)?)\b/i.test(h)) {
        const sc = parseVelocityUnitToMs(h);
        if (sc !== null) {
          velCol = c;
          velScale = sc;
        }
      }
      if (lenCol === -1 && /\b(?:diameter|pipe\s+diameter|hydraulic\s+diameter|characteristic\s+length|length|width|channel|d[_\s-]?h\b|d\b|l\b)\b/i.test(h)) {
        const sc = parseLengthUnitToM(h);
        if (sc !== null) {
          lenCol = c;
          lenScale = sc;
        }
      }
      if (
        muCol === -1 &&
        (/\b(?:dynamic\s+viscosity|viscosity|mu)\b/i.test(h) || /(?:^|[\s([,/])[μµ](?=$|[\s)\],/:_-])/i.test(h)) &&
        !/\bkinematic\b/i.test(h)
      ) {
        const sc = parseDynViscUnitToPaS(h);
        if (sc !== null) {
          muCol = c;
          muScale = sc;
        }
      }
      if (nuCol === -1 && (/\b(?:kinematic\s+viscosity|nu)\b/i.test(h) || /(?:^|[\s([,/])ν(?=$|[\s)\],/:_-])/i.test(h))) {
        const sc = parseKinViscUnitToM2S(h);
        if (sc !== null) {
          nuCol = c;
          nuScale = sc;
        }
      }
    }

    for (let r = 0; r < tbl.rows.length; r++) {
      const row = tbl.rows[r] ?? [];
      const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
      if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;

      const reNum = reCol !== -1 ? parseLeadingNum(row[reCol] ?? "") : null;
      const prNum = prCol !== -1 ? parseLeadingNum(row[prCol] ?? "") : null;
      const scNum = scCol !== -1 ? parseLeadingNum(row[scCol] ?? "") : null;
      const peNum = peCol !== -1 ? parseLeadingNum(row[peCol] ?? "") : null;
      const leNum = leCol !== -1 ? parseLeadingNum(row[leCol] ?? "") : null;

      if (peNum && reNum && reNum.val > 0 && peNum.val > 0 && (prNum || scNum)) {
        const cands: Array<{ name: string; num: NumVal }> = [];
        if (peKind === "thermal" && prNum && prNum.val > 0) cands.push({ name: "Pr", num: prNum });
        else if (peKind === "mass" && scNum && scNum.val > 0) cands.push({ name: "Sc", num: scNum });
        else {
          if (prNum && prNum.val > 0) cands.push({ name: "Pr", num: prNum });
          if (scNum && scNum.val > 0) cands.push({ name: "Sc", num: scNum });
        }

        if (cands.length > 0) {
          let bestGap = Infinity;
          let bestCalc = Number.NaN;
          let bestLo = 0;
          let bestHi = 0;
          let bestName = "";
          let bestOtherRaw = "";
          for (const cand of cands) {
            const calc = computePeclet(reNum.val, cand.num.val);
            const lo = computePeclet(
              Math.max(0, reNum.val - reNum.halfUlp),
              Math.max(0, cand.num.val - cand.num.halfUlp),
            );
            const hi = computePeclet(reNum.val + reNum.halfUlp, cand.num.val + cand.num.halfUlp);
            const g = intervalGap(peNum.val - peNum.halfUlp, peNum.val + peNum.halfUlp, lo, hi);
            if (g < bestGap) {
              bestGap = g;
              bestCalc = calc;
              bestLo = lo;
              bestHi = hi;
              bestName = cand.name;
              bestOtherRaw = cand.num.raw;
            }
          }
          if (bestGap > Math.max(0.05 * Math.max(peNum.val, bestCalc), 1e-6)) {
            const key = `dim-pe:${tbl.lineIdx}:${r}:${reNum.raw}:${bestOtherRaw}:${peNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `dim-pe-${findings.length + 1}`,
                detector: "eng_cheme_dimensionless",
                label: `Péclet number contradicts Re · ${bestName} (${lbl})`,
                severity: bestGap > 0.15 * Math.max(peNum.val, bestCalc) ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: Re = ${reNum.raw}, ${bestName} = ${bestOtherRaw}, Pe = ${peNum.raw}`,
                computed: `Re · ${bestName} = ${bestCalc.toPrecision(4)} (band [${bestLo.toPrecision(4)}, ${bestHi.toPrecision(4)}])`,
                explanation: `By dimensionless identity, Pe = Re · ${bestName} = ${bestCalc.toPrecision(4)}, contradicting reported Pe = ${peNum.raw} beyond rounding intervals.`,
                assumption: "Applies when Re, Pr/Sc, and Pe refer to the same fluid state and characteristic length.",
              });
            }
          }
        }
      }

      if (leNum && scNum && prNum && !docInvertedLe && scNum.val > 0 && prNum.val > 0 && leNum.val > 0) {
        const calc = computeLewis(scNum.val, prNum.val);
        const lo = computeLewis(Math.max(0, scNum.val - scNum.halfUlp), prNum.val + prNum.halfUlp);
        const hi = computeLewis(scNum.val + scNum.halfUlp, Math.max(1e-12, prNum.val - prNum.halfUlp));
        const gap = intervalGap(leNum.val - leNum.halfUlp, leNum.val + leNum.halfUlp, lo, hi);
        if (gap > Math.max(0.05 * Math.max(leNum.val, calc), 1e-6)) {
          const key = `dim-le:${tbl.lineIdx}:${r}:${scNum.raw}:${prNum.raw}:${leNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `dim-le-${findings.length + 1}`,
              detector: "eng_cheme_dimensionless",
              label: `Lewis number contradicts Sc / Pr (${lbl})`,
              severity: gap > 0.15 * Math.max(leNum.val, calc) ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: Sc = ${scNum.raw}, Pr = ${prNum.raw}, Le = ${leNum.raw}`,
              computed: `Sc / Pr = ${calc.toPrecision(4)} (band [${lo.toPrecision(4)}, ${hi.toPrecision(4)}])`,
              explanation: `By definition, Lewis number satisfies Le = α / D = Sc / Pr = ${calc.toPrecision(4)}, contradicting reported Le = ${leNum.raw}.`,
              assumption: "Applies to standard IUPAC/transport definition Le = Sc / Pr.",
            });
          }
        }
      }

      if (!isNonNewtonian && reNum && reNum.val > 0 && velCol !== -1 && lenCol !== -1) {
        const vNum = parseLeadingNum(row[velCol] ?? "");
        const dNum = parseLeadingNum(row[lenCol] ?? "");
        if (vNum && dNum && vNum.val > 0 && dNum.val > 0) {
          if (rhoCol !== -1 && muCol !== -1) {
            const rNum = parseLeadingNum(row[rhoCol] ?? "");
            const mNum = parseLeadingNum(row[muCol] ?? "");
            if (rNum && mNum && rNum.val > 0 && mNum.val > 0) {
              const rho = rNum.val * rhoScale;
              const rhoH = rNum.halfUlp * rhoScale;
              const v = vNum.val * velScale;
              const vH = vNum.halfUlp * velScale;
              const d = dNum.val * lenScale;
              const dH = dNum.halfUlp * lenScale;
              const mu = mNum.val * muScale;
              const muH = mNum.halfUlp * muScale;

              const calc = computeReynolds(rho, v, d, mu);
              const lo = computeReynolds(
                Math.max(1e-12, rho - rhoH),
                Math.max(0, v - vH),
                Math.max(1e-12, d - dH),
                mu + muH,
              );
              const hi = computeReynolds(rho + rhoH, v + vH, d + dH, Math.max(1e-12, mu - muH));
              const gap = intervalGap(reNum.val - reNum.halfUlp, reNum.val + reNum.halfUlp, lo, hi);
              if (gap > Math.max(0.05 * Math.max(reNum.val, calc), 1e-3)) {
                const key = `dim-re:${tbl.lineIdx}:${r}:${rNum.raw}:${vNum.raw}:${dNum.raw}:${mNum.raw}:${reNum.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `dim-re-${findings.length + 1}`,
                    detector: "eng_cheme_dimensionless",
                    label: `Reynolds number contradicts ρ·v·D / μ (${lbl})`,
                    severity: gap > 0.15 * Math.max(reNum.val, calc) ? "CRITICAL" : "HIGH",
                    excerpt: row.join(" | ").slice(0, 220),
                    reported: `${lbl}: ρ = ${rNum.raw}, v = ${vNum.raw}, D = ${dNum.raw}, μ = ${mNum.raw}, Re = ${reNum.raw}`,
                    computed: `ρ·v·D / μ = ${calc.toFixed(1)} (SI band [${lo.toFixed(1)}, ${hi.toFixed(1)}])`,
                    explanation: `Converting constituent properties to SI yields Re = ρ·v·D / μ = ${calc.toFixed(1)}, contradicting reported Re = ${reNum.raw}.`,
                    assumption: "Applies to Newtonian flows where ρ, v, D, and μ carry explicit SI-convertible units for the same characteristic length.",
                  });
                }
              }
            }
          } else if (nuCol !== -1) {
            const nNum = parseLeadingNum(row[nuCol] ?? "");
            if (nNum && nNum.val > 0) {
              const v = vNum.val * velScale;
              const vH = vNum.halfUlp * velScale;
              const d = dNum.val * lenScale;
              const dH = dNum.halfUlp * lenScale;
              const nu = nNum.val * nuScale;
              const nuH = nNum.halfUlp * nuScale;

              const calc = computeReynoldsKinematic(v, d, nu);
              const lo = computeReynoldsKinematic(Math.max(0, v - vH), Math.max(1e-12, d - dH), nu + nuH);
              const hi = computeReynoldsKinematic(v + vH, d + dH, Math.max(1e-12, nu - nuH));
              const gap = intervalGap(reNum.val - reNum.halfUlp, reNum.val + reNum.halfUlp, lo, hi);
              if (gap > Math.max(0.05 * Math.max(reNum.val, calc), 1e-3)) {
                const key = `dim-re-kin:${tbl.lineIdx}:${r}:${vNum.raw}:${dNum.raw}:${nNum.raw}:${reNum.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `dim-re-kin-${findings.length + 1}`,
                    detector: "eng_cheme_dimensionless",
                    label: `Reynolds number contradicts v·D / ν (${lbl})`,
                    severity: gap > 0.15 * Math.max(reNum.val, calc) ? "CRITICAL" : "HIGH",
                    excerpt: row.join(" | ").slice(0, 220),
                    reported: `${lbl}: v = ${vNum.raw}, D = ${dNum.raw}, ν = ${nNum.raw}, Re = ${reNum.raw}`,
                    computed: `v·D / ν = ${calc.toFixed(1)} (SI band [${lo.toFixed(1)}, ${hi.toFixed(1)}])`,
                    explanation: `Converting constituent properties to SI yields Re = v·D / ν = ${calc.toFixed(1)}, contradicting reported Re = ${reNum.raw}.`,
                    assumption: "Applies to Newtonian flows where v, D, and kinematic viscosity ν carry explicit SI-convertible units.",
                  });
                }
              }
            }
          }
        }
      }
    }
  }

  return findings;
}

const SYS_PERF_DOC_RE =
  /\b(?:speedup|speed-?up|parallel\s+efficiency|strong\s+scaling|weak\s+scaling|cores?\b|processors?\b|threads?\b|gpus?\b|mpi\b|openmp|cuda|compression\s+ratio|space\s+savings?|space\s+reduction|size\s+reduction|little['’]?s\s+law|throughput|latency|concurrency|in-?flight|wip\b|queue\s+length|qps\b|rps\b|tps\b|req\s*\/\s*s|ops\s*\/\s*s)\b/i;

const TAIL_LATENCY_RE =
  /\b(?:p50|p90|p95|p99|p99\.9|95th|99th|median|tail\s+latency|max(?:imum)?\s+latency|min(?:imum)?\s+latency)\b/i;

const CLOSED_LOOP_THINK_RE = /\b(?:think\s+time|closed[- ]?loop\s+think|z\s*=\s*\d)\b/i;

function parseTimeUnitSec(s: string): number | null {
  if (/\b(?:ns|nsec|nanosec(?:onds?)?)\b/i.test(s)) return 1e-9;
  if (/(?:^|[\s([/])(?:μs|µs|us|usec|microsec(?:onds?)?)\b/i.test(s)) return 1e-6;
  if (/\b(?:ms|msec|millisec(?:onds?)?)\b/i.test(s)) return 1e-3;
  if (/\b(?:min|mins|minutes?)\b/i.test(s)) return 60;
  if (/\b(?:hr|hrs|hours?)\b/i.test(s) || /\(\s*h\s*\)/i.test(s)) return 3600;
  if (/\b(?:sec|secs|seconds?)\b/i.test(s) || /\(\s*s\s*\)|\[\s*s\s*\]/i.test(s)) return 1;
  return null;
}

function parseThroughputUnitPerSec(s: string): number | null {
  if (/\b(?:mb\/s|gb\/s|kb\/s|mbps|gbps|kbps|bytes\/s|mib\/s|gib\/s)\b/i.test(s)) return null;
  if (/\b(?:mqps|mrps|mtps|mops\/s|mreq\/s)\b/i.test(s)) return 1e6;
  if (/\b(?:kqps|krps|ktps|kops\/s|kreq\/s)\b/i.test(s)) return 1e3;
  if (/\b(?:qps|rps|tps|(?:req|reqs|requests?|ops|tx|jobs?|tasks?|queries|packets?|items?|msgs?)\s*\/\s*s(?:ec)?|1\s*\/\s*s|s\s*[-−–]\s*1)\b/i.test(s)) {
    return 1;
  }
  if (/\b(?:(?:req|reqs|requests?|ops|tx|jobs?|tasks?|queries|items?)\s*\/\s*ms)\b/i.test(s)) {
    return 1e3;
  }
  if (/\b(?:(?:req|reqs|requests?|ops|tx|jobs?|tasks?|queries|items?)\s*\/\s*min|rpm\b)\b/i.test(s)) {
    return 1 / 60;
  }
  if (/\b(?:(?:req|reqs|requests?|ops|tx|jobs?|tasks?|queries|items?)\s*\/\s*h(?:r|our)?)\b/i.test(s)) {
    return 1 / 3600;
  }
  return null;
}

function parseDataSizeBytes(s: string): number | null {
  if (/\btb\b/i.test(s)) return 1e12;
  if (/\bgb\b/i.test(s)) return 1e9;
  if (/\bmb\b/i.test(s)) return 1e6;
  if (/\bkb\b/i.test(s)) return 1e3;
  if (/\b(?:bytes?|b)\b/i.test(s) && !/\b(?:bit|bps)\b/i.test(s)) return 1;
  return null;
}

function scanEngSysPerfScalingImpl(shared: SharedEeContext): AdvancedFinding[] {
  const norm = shared.norm;
  if (!SYS_PERF_DOC_RE.test(norm)) return [];
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = getSharedTables(shared);

  for (const tbl of tables) {
    const cleanHdrs = tbl.headers.map(cleanHeader);
    const leafHdrs = tbl.leafHeaders.map(cleanHeader);
    const tblCtx = `${tbl.caption} ${cleanHdrs.join(" ")}`;
    const isWeakScaling = /\bweak\s+scaling\b/i.test(tblCtx);

    let pCol = -1;
    let t1Col = -1;
    let tpCol = -1;
    let spCol = -1;
    let epCol = -1;

    let crCol = -1;
    let savCol = -1;
    let origSzCol = -1;
    let compSzCol = -1;

    let concCol = -1;
    let thrCol = -1;
    let latCol = -1;

    const hasParallelSpeedupCtx =
      /\b(?:speedup|speed-?up|cores?|threads?|processors?|procs?|mpi\b|openmp|gpu\b|gpus\b|cuda|parallel|strong\s+scaling|weak\s+scaling|amdahl|gustafson|execution\s+time|runtime|wall[- ]?clock)\b/i.test(
        tblCtx,
      );

    for (let c = 0; c < cleanHdrs.length; c++) {
      const h = cleanHdrs[c] ?? "";
      const leaf = leafHdrs[c] ?? "";
      if (!h) continue;
      if (/[Δδ]|\b(?:diff|delta|sd\b|std\b|p[- ]?val)\b/i.test(leaf)) continue;

      if (
        pCol === -1 &&
        (/^(?:p|n[_\s-]?p|cores?|processors?|procs?|threads?|gpus?|nodes?|workers?|ranks?|#\s*(?:cores?|procs?|threads?|gpus?|nodes?)|num(?:ber)?\s+of\s+(?:cores?|processors?|threads?|gpus?|nodes?))(?:\s*\([^)]*\))?$/i.test(leaf) ||
          /\b(?:number\s+of\s+(?:cores?|processors?|threads?|gpus?|nodes?))\b/i.test(h))
      ) {
        pCol = c;
      } else if (
        t1Col === -1 &&
        /\b(?:t[_\s-]?1|serial\s+time|sequential\s+time|baseline\s+time|single[- ]?(?:core|thread)\s+time)\b/i.test(h)
      ) {
        t1Col = c;
      } else if (
        tpCol === -1 &&
        /\b(?:t[_\s-]?p|parallel\s+time|execution\s+time|runtime|run\s+time|wall(?:\s+clock)?\s+time|elapsed\s+time|time\s*\(\s*(?:s|sec|ms|min|h)\s*\))\b/i.test(h) &&
        !/\b(?:think\s+time|latency|response\s+time|wait\s+time|sojourn)\b/i.test(h)
      ) {
        tpCol = c;
      } else if (
        spCol === -1 &&
        (/\b(?:speedup|speed-?up)\b/i.test(h) ||
          (hasParallelSpeedupCtx &&
            /(?:^|[\s([,])(?:S[_\s-]?p|S\(\s*p\s*\))(?=$|[\s)\],/:])/.test(leaf) &&
            !/\bsp\./i.test(h))) &&
        !/\b(?:max|ideal|theoretical|amdahl)\b/i.test(h)
      ) {
        spCol = c;
      } else if (
        epCol === -1 &&
        /\b(?:parallel\s+efficiency|scaling\s+efficiency|e[_\s-]?p\b|e\(\s*p\s*\)|efficiency)\b/i.test(h) &&
        /\b(?:speedup|speed-?up|cores?|processors?|threads?|gpus?|nodes?|scaling|parallel|mpi|openmp)\b/i.test(tblCtx) &&
        !/\b(?:energy|power|spectral|thermal|coulombic|exergy)\b/i.test(h)
      ) {
        epCol = c;
      }

      if (crCol === -1 && /\b(?:compression\s+ratio|comp\.?\s+ratio|cr\b)\b/i.test(h)) {
        if (!/^cr$/i.test(leaf) || /\b(?:compress|savings?|reduction|size|codec|lz|gzip|zstd)\b/i.test(tblCtx)) {
          crCol = c;
        }
      } else if (
        savCol === -1 &&
        /\b(?:space\s+savings?|space\s+reduction|size\s+reduction|compression\s+savings?|storage\s+savings?)\b/i.test(h)
      ) {
        savCol = c;
      } else if (
        origSzCol === -1 &&
        /\b(?:original\s+size|uncompressed\s+size|raw\s+size)\b/i.test(h)
      ) {
        origSzCol = c;
      } else if (
        compSzCol === -1 &&
        /\b(?:compressed\s+size|encoded\s+size)\b/i.test(h)
      ) {
        compSzCol = c;
      }

      if (
        concCol === -1 &&
        (/\b(?:concurrency|wip\b|work\s+in\s+progress|queue\s+length|in-?flight(?:\s+requests?)?|active\s+requests?|mean\s+jobs|jobs\s+in\s+system)\b/i.test(h) ||
          (/^l$/i.test(leaf) && /\b(?:little|queue|throughput|latency|arrival)\b/i.test(tblCtx)))
      ) {
        concCol = c;
      } else if (
        thrCol === -1 &&
        (/\b(?:throughput|arrival\s+rate|request\s+rate|qps|rps|tps)\b/i.test(h) ||
          /(?:^|[\s([,/])λ(?=$|[\s)\],/:_-])/i.test(h)) &&
        parseThroughputUnitPerSec(h) !== null
      ) {
        thrCol = c;
      } else if (
        latCol === -1 &&
        /\b(?:latency|response\s+time|residence\s+time|sojourn\s+time|service\s+time|mean\s+time|w\b)\b/i.test(h) &&
        !TAIL_LATENCY_RE.test(h) &&
        parseTimeUnitSec(h) !== null
      ) {
        latCol = c;
      }
    }

    if (spCol !== -1 && (hasParallelSpeedupCtx || pCol !== -1 || t1Col !== -1 || tpCol !== -1 || epCol !== -1)) {
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
        if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl) || isAxisTickSequenceRow(row)) continue;
        if (row.every((c) => !c.trim() || /^0(?:\.0+)?$/.test(c.trim()))) continue;
        const spNum = parseLeadingNum(row[spCol] ?? "");
        if (spNum && spNum.val <= 0) {
          const key = `sys-sp-neg:${tbl.lineIdx}:${r}:${spNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sys-sp-neg-${findings.length + 1}`,
              detector: "eng_sys_perf_scaling",
              label: `Impossible non-positive speedup S_p (${lbl})`,
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: S_p = ${spNum.raw}`,
              computed: "S_p = T_1 / T_p > 0",
              explanation: `Because execution times are strictly positive, parallel speedup S_p = T_1 / T_p must be strictly positive; reported ${spNum.raw} is impossible.`,
              assumption: "Applies to parallel speedup S_p = T_1 / T_p (not relative percentage change).",
            });
          }
        }
      }
    }

    if (pCol !== -1 && spCol !== -1 && epCol !== -1) {
      const epHdr = cleanHdrs[epCol] ?? "";
      const epIsPctHdr = /%/.test(epHdr);
      const epVals = tbl.rows.map((r) => parseLeadingNum(r[epCol] ?? "")).filter((v): v is NumVal => v !== null);
      const epColIsPct = epIsPctHdr || epVals.some((v) => v.isPercent) || epVals.some((v) => v.val > 5);

      const groupMinP = new Map<string, { p0: number; s0: number }>();
      for (const row of tbl.rows) {
        const grp = pCol === 0 ? "__all__" : (row[0] ?? "").trim();
        const pN = parseLeadingNum(row[pCol] ?? "");
        const sN = parseLeadingNum(row[spCol] ?? "");
        if (!pN || !sN || pN.val <= 0 || !Number.isInteger(pN.val)) continue;
        const cur = groupMinP.get(grp);
        if (!cur || pN.val < cur.p0) {
          groupMinP.set(grp, { p0: pN.val, s0: sN.val });
        }
      }

      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
        if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;
        const pN = parseLeadingNum(row[pCol] ?? "");
        const sN = parseLeadingNum(row[spCol] ?? "");
        const eN = parseLeadingNum(row[epCol] ?? "");
        if (!pN || !sN || !eN || pN.val <= 0 || !Number.isInteger(pN.val) || sN.val <= 0) continue;

        const scale = eN.isPercent || epColIsPct ? 100 : 1;
        const eVal = eN.val / scale;
        const eH = eN.halfUlp / scale;

        if (eVal < 0) {
          const key = `sys-ep-neg:${tbl.lineIdx}:${r}:${eN.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sys-ep-neg-${findings.length + 1}`,
              detector: "eng_sys_perf_scaling",
              label: `Impossible negative parallel efficiency (${lbl})`,
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: E_p = ${eN.raw}`,
              computed: "E_p = S_p / P > 0",
              explanation: `Parallel efficiency E_p = S_p / P cannot be negative; reported ${eN.raw} is impossible.`,
              assumption: "Applies to parallel scaling efficiency.",
            });
          }
          continue;
        }

        if (isWeakScaling) continue;

        const grp = pCol === 0 ? "__all__" : (row[0] ?? "").trim();
        const base = groupMinP.get(grp);
        const divisors = [pN.val];
        if (base && base.p0 > 1 && Math.abs(base.s0 - 1) <= 0.05 && pN.val >= base.p0) {
          divisors.push(pN.val / base.p0);
        }

        let bestGap = Infinity;
        let bestMid = Number.NaN;
        let bestLo = 0;
        let bestHi = 0;
        let bestDiv = pN.val;

        for (const div of divisors) {
          const calcMid = computeParallelEfficiency(sN.val, div, false);
          const calcLo = computeParallelEfficiency(Math.max(0, sN.val - sN.halfUlp), div, false);
          const calcHi = computeParallelEfficiency(sN.val + sN.halfUlp, div, false);
          const g = intervalGap(eVal - eH, eVal + eH, calcLo, calcHi);
          if (g < bestGap) {
            bestGap = g;
            bestMid = calcMid;
            bestLo = calcLo;
            bestHi = calcHi;
            bestDiv = div;
          }
        }

        if (bestGap > Math.max(0.025, 0.03 * Math.max(eVal, bestMid))) {
          const key = `sys-ep-replay:${tbl.lineIdx}:${r}:${pN.raw}:${sN.raw}:${eN.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            const u = scale === 100 ? "%" : "";
            findings.push({
              id: `sys-ep-replay-${findings.length + 1}`,
              detector: "eng_sys_perf_scaling",
              label: `Parallel efficiency contradicts S_p / P (${lbl})`,
              severity: bestGap > 0.08 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: P = ${pN.raw}, S_p = ${sN.raw}, E_p = ${eN.raw}`,
              computed: `S_p / ${bestDiv} = ${(bestMid * scale).toFixed(2)}${u} (band [${(bestLo * scale).toFixed(2)}, ${(bestHi * scale).toFixed(2)}]${u})`,
              explanation: `Dividing speedup S_p (${sN.raw}) by processor count (${bestDiv}) gives parallel efficiency ${(bestMid * scale).toFixed(2)}${u}, contradicting reported ${eN.raw} by ${(bestGap * scale).toFixed(2)}${u}.`,
              assumption: "Applies to strong-scaling parallel efficiency E_p = S_p / P (superlinear E_p > 100% is permitted when S_p / P matches).",
            });
          }
        }
      }
    }

    if (spCol !== -1 && tpCol !== -1 && !isWeakScaling) {
      const t1Scale = t1Col !== -1 ? (parseTimeUnitSec(cleanHdrs[t1Col] ?? "") ?? 1) : 1;
      const tpScale = parseTimeUnitSec(cleanHdrs[tpCol] ?? "") ?? 1;

      if (t1Col !== -1) {
        const unitsSafe =
          (parseTimeUnitSec(cleanHdrs[t1Col] ?? "") === null) ===
          (parseTimeUnitSec(cleanHdrs[tpCol] ?? "") === null);
        if (unitsSafe) {
          for (let r = 0; r < tbl.rows.length; r++) {
            const row = tbl.rows[r] ?? [];
            const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
            if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;
            const t1N = parseLeadingNum(row[t1Col] ?? "");
            const tpN = parseLeadingNum(row[tpCol] ?? "");
            const sN = parseLeadingNum(row[spCol] ?? "");
            if (!t1N || !tpN || !sN || t1N.val <= 0 || tpN.val <= 0 || sN.val <= 0) continue;

            const t1 = t1N.val * t1Scale;
            const t1H = t1N.halfUlp * t1Scale;
            const tp = tpN.val * tpScale;
            const tpH = tpN.halfUlp * tpScale;
            const calc = computeParallelSpeedup(t1, tp);
            const lo = computeParallelSpeedup(Math.max(1e-12, t1 - t1H), tp + tpH);
            const hi = computeParallelSpeedup(t1 + t1H, Math.max(1e-12, tp - tpH));
            const gap = intervalGap(sN.val - sN.halfUlp, sN.val + sN.halfUlp, lo, hi);
            if (gap > Math.max(0.05, 0.04 * Math.max(sN.val, calc))) {
              const key = `sys-sp-t1tp:${tbl.lineIdx}:${r}:${t1N.raw}:${tpN.raw}:${sN.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `sys-sp-t1tp-${findings.length + 1}`,
                  detector: "eng_sys_perf_scaling",
                  label: `Parallel speedup contradicts T_1 / T_p (${lbl})`,
                  severity: gap > 0.15 * Math.max(sN.val, calc) ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${lbl}: T_1 = ${t1N.raw}, T_p = ${tpN.raw}, S_p = ${sN.raw}`,
                  computed: `T_1 / T_p = ${calc.toFixed(3)} (band [${lo.toFixed(3)}, ${hi.toFixed(3)}])`,
                  explanation: `Dividing serial time (${t1N.raw}) by parallel time (${tpN.raw}) yields speedup S_p = ${calc.toFixed(3)}, contradicting reported ${sN.raw}.`,
                  assumption: "Applies when T_1 and T_p measure the same workload in compatible time units.",
                });
              }
            }
          }
        }
      } else if (pCol !== -1) {
        const baseByGroup = new Map<string, { p0: number; t0: NumVal; s0: number }>();
        for (const row of tbl.rows) {
          const grp = pCol === 0 ? "__all__" : (row[0] ?? "").trim();
          const pN = parseLeadingNum(row[pCol] ?? "");
          const tN = parseLeadingNum(row[tpCol] ?? "");
          const sN = parseLeadingNum(row[spCol] ?? "");
          if (!pN || !tN || !sN || pN.val <= 0 || tN.val <= 0) continue;
          const cur = baseByGroup.get(grp);
          if (!cur || pN.val < cur.p0) {
            baseByGroup.set(grp, { p0: pN.val, t0: tN, s0: sN.val });
          }
        }

        for (let r = 0; r < tbl.rows.length; r++) {
          const row = tbl.rows[r] ?? [];
          const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
          if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;
          const grp = pCol === 0 ? "__all__" : (row[0] ?? "").trim();
          const base = baseByGroup.get(grp);
          if (!base || (base.p0 !== 1 && Math.abs(base.s0 - 1) > 0.05)) continue;
          const pN = parseLeadingNum(row[pCol] ?? "");
          const tN = parseLeadingNum(row[tpCol] ?? "");
          const sN = parseLeadingNum(row[spCol] ?? "");
          if (!pN || !tN || !sN || pN.val === base.p0 || tN.val <= 0 || sN.val <= 0) continue;

          const calc = computeParallelSpeedup(base.t0.val, tN.val);
          const lo = computeParallelSpeedup(Math.max(1e-12, base.t0.val - base.t0.halfUlp), tN.val + tN.halfUlp);
          const hi = computeParallelSpeedup(base.t0.val + base.t0.halfUlp, Math.max(1e-12, tN.val - tN.halfUlp));
          const gap = intervalGap(sN.val - sN.halfUlp, sN.val + sN.halfUlp, lo, hi);
          if (gap > Math.max(0.05, 0.04 * Math.max(sN.val, calc))) {
            const key = `sys-sp-row:${tbl.lineIdx}:${r}:${base.t0.raw}:${tN.raw}:${sN.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sys-sp-row-${findings.length + 1}`,
                detector: "eng_sys_perf_scaling",
                label: `Parallel speedup contradicts T_1 / T_p (${lbl})`,
                severity: gap > 0.15 * Math.max(sN.val, calc) ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl} (P=${pN.raw}): T_1 = ${base.t0.raw}, T_p = ${tN.raw}, S_p = ${sN.raw}`,
                computed: `T_1 / T_p = ${calc.toFixed(3)} (band [${lo.toFixed(3)}, ${hi.toFixed(3)}])`,
                explanation: `From baseline time T_${base.p0} = ${base.t0.raw} and T_${pN.raw} = ${tN.raw}, speedup is ${calc.toFixed(3)}, contradicting reported S_p = ${sN.raw}.`,
                assumption: "Applies to strong-scaling tables where speedup is measured relative to the baseline P row.",
              });
            }
          }
        }
      }
    }

    if (crCol !== -1 && savCol !== -1) {
      const crHdr = cleanHdrs[crCol] ?? "";
      const savHdr = cleanHdrs[savCol] ?? "";
      const crIsPctHdr = /%/.test(crHdr);
      const savIsPctHdr = /%/.test(savHdr);

      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
        if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;
        const crRawCell = (row[crCol] ?? "").trim();
        const crN = parseLeadingNum(crRawCell);
        const savN = parseLeadingNum(row[savCol] ?? "");
        if (!crN || !savN) continue;

        const savIsPct = savN.isPercent || savIsPctHdr || Math.abs(savN.val) > 1.5;
        const savPct = savIsPct ? savN.val : savN.val * 100;
        const savH = savIsPct ? savN.halfUlp : savN.halfUlp * 100;

        if (savPct - savH > 100.5 && savPct < 500) {
          const key = `sys-sav-oob:${tbl.lineIdx}:${r}:${savN.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sys-sav-oob-${findings.length + 1}`,
              detector: "eng_sys_perf_scaling",
              label: `Compression space savings exceeds 100% (${lbl})`,
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: Savings = ${savN.raw}`,
              computed: "Savings% = (1 − 1/CR) × 100% < 100%",
              explanation: `Lossless or lossy compression cannot save more than 100% of original storage space; reported ${savN.raw} is impossible.`,
              assumption: "Applies to space savings percentage.",
            });
          }
          continue;
        }

        if (crN.val <= 0) continue;
        const explicitRatioNotation = /:\s*1$|[×xX]$/.test(crRawCell);
        const isInverseCr = !explicitRatioNotation && (crN.isPercent || crIsPctHdr || crN.val < 1.0);

        let calcMid: number;
        let calcLo: number;
        let calcHi: number;
        let formulaDesc: string;

        if (isInverseCr) {
          const crFrac = crN.isPercent || crIsPctHdr ? crN.val / 100 : crN.val;
          const crFracH = crN.isPercent || crIsPctHdr ? crN.halfUlp / 100 : crN.halfUlp;
          calcMid = (1 - crFrac) * 100;
          calcLo = (1 - (crFrac + crFracH)) * 100;
          calcHi = (1 - Math.max(0, crFrac - crFracH)) * 100;
          formulaDesc = "(1 − CR_inv) × 100%";
        } else {
          calcMid = computeSpaceSavingsPct(crN.val);
          calcLo = computeSpaceSavingsPct(Math.max(1e-12, crN.val - crN.halfUlp));
          calcHi = computeSpaceSavingsPct(crN.val + crN.halfUlp);
          formulaDesc = "(1 − 1/CR) × 100%";
        }

        const gap = intervalGap(savPct - savH, savPct + savH, calcLo, calcHi);
        if (gap > Math.max(1.5, 0.03 * Math.max(Math.abs(savPct), Math.abs(calcMid)))) {
          const key = `sys-cr-sav:${tbl.lineIdx}:${r}:${crN.raw}:${savN.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `sys-cr-sav-${findings.length + 1}`,
              detector: "eng_sys_perf_scaling",
              label: `Space savings contradicts compression ratio (${lbl})`,
              severity: gap > 5.0 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: CR = ${crRawCell}, Savings = ${savN.raw}`,
              computed: `${formulaDesc} = ${calcMid.toFixed(2)}% (band [${calcLo.toFixed(2)}%, ${calcHi.toFixed(2)}%])`,
              explanation: `From compression ratio ${crRawCell}, space savings is ${formulaDesc} = ${calcMid.toFixed(2)}%, contradicting reported ${savN.raw} by ${gap.toFixed(2)} percentage points.`,
              assumption: "Applies when compression ratio and space savings refer to the same dataset.",
            });
          }
        }
      }
    }

    if (origSzCol !== -1 && compSzCol !== -1 && (crCol !== -1 || savCol !== -1)) {
      const oU = parseDataSizeBytes(cleanHdrs[origSzCol] ?? "");
      const cU = parseDataSizeBytes(cleanHdrs[compSzCol] ?? "");
      const unitsCompat = (oU === null && cU === null) || (oU !== null && cU !== null);
      if (unitsCompat) {
        const oScale = oU ?? 1;
        const cScale = cU ?? 1;
        for (let r = 0; r < tbl.rows.length; r++) {
          const row = tbl.rows[r] ?? [];
          const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
          if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;
          const oN = parseLeadingNum(row[origSzCol] ?? "");
          const cN = parseLeadingNum(row[compSzCol] ?? "");
          if (!oN || !cN || oN.val <= 0 || cN.val <= 0) continue;
          const oB = oN.val * oScale;
          const oH = oN.halfUlp * oScale;
          const cB = cN.val * cScale;
          const cH = cN.halfUlp * cScale;

          if (crCol !== -1 && savCol === -1) {
            const crN = parseLeadingNum(row[crCol] ?? "");
            if (crN && crN.val > 0) {
              const stdMid = oB / cB;
              const stdLo = Math.max(1e-12, oB - oH) / (cB + cH);
              const stdHi = (oB + oH) / Math.max(1e-12, cB - cH);
              const invMid = cB / oB;
              const invLo = Math.max(1e-12, cB - cH) / (oB + oH);
              const invHi = (cB + cH) / Math.max(1e-12, oB - oH);
              const crVal = crN.isPercent ? crN.val / 100 : crN.val;
              const crH = crN.isPercent ? crN.halfUlp / 100 : crN.halfUlp;
              const gapStd = intervalGap(crVal - crH, crVal + crH, stdLo, stdHi);
              const gapInv = intervalGap(crVal - crH, crVal + crH, invLo, invHi);
              const gap = Math.min(gapStd, gapInv);
              const bestMid = gapStd <= gapInv ? stdMid : invMid;
              if (gap > Math.max(0.05, 0.04 * Math.max(crVal, bestMid))) {
                const key = `sys-cr-sz:${tbl.lineIdx}:${r}:${oN.raw}:${cN.raw}:${crN.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `sys-cr-sz-${findings.length + 1}`,
                    detector: "eng_sys_perf_scaling",
                    label: `Compression ratio contradicts Original / Compressed size (${lbl})`,
                    severity: "HIGH",
                    excerpt: row.join(" | ").slice(0, 220),
                    reported: `${lbl}: Original = ${oN.raw}, Compressed = ${cN.raw}, CR = ${crN.raw}`,
                    computed: `Original / Compressed = ${stdMid.toFixed(3)} (inverse = ${invMid.toFixed(3)})`,
                    explanation: `From original size (${oN.raw}) and compressed size (${cN.raw}), compression ratio is ${stdMid.toFixed(3)} (or ${invMid.toFixed(3)} inversely), contradicting reported ${crN.raw}.`,
                    assumption: "Applies when original and compressed sizes share compatible byte units.",
                  });
                }
              }
            }
          }
        }
      }
    }

    if (
      concCol !== -1 &&
      thrCol !== -1 &&
      latCol !== -1 &&
      !CLOSED_LOOP_THINK_RE.test(tblCtx) &&
      !TAIL_LATENCY_RE.test(cleanHdrs[latCol] ?? "")
    ) {
      const thrScale = parseThroughputUnitPerSec(cleanHdrs[thrCol] ?? "") ?? 0;
      const latScale = parseTimeUnitSec(cleanHdrs[latCol] ?? "") ?? 0;
      if (thrScale > 0 && latScale > 0) {
        for (let r = 0; r < tbl.rows.length; r++) {
          const row = tbl.rows[r] ?? [];
          const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
          if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;
          const lN = parseLeadingNum(row[concCol] ?? "");
          const lamN = parseLeadingNum(row[thrCol] ?? "");
          const wN = parseLeadingNum(row[latCol] ?? "");
          if (!lN || !lamN || !wN || lN.val <= 0 || lamN.val <= 0 || wN.val <= 0) continue;

          const lam = lamN.val * thrScale;
          const lamH = lamN.halfUlp * thrScale;
          const w = wN.val * latScale;
          const wH = wN.halfUlp * latScale;
          const calcL = computeLittlesLawConcurrency(lam, w);
          const lLo = computeLittlesLawConcurrency(Math.max(0, lam - lamH), Math.max(0, w - wH));
          const lHi = computeLittlesLawConcurrency(lam + lamH, w + wH);
          const gap = intervalGap(lN.val - lN.halfUlp, lN.val + lN.halfUlp, lLo, lHi);
          if (gap > Math.max(0.1, 0.06 * Math.max(lN.val, calcL))) {
            const key = `sys-little:${tbl.lineIdx}:${r}:${lamN.raw}:${wN.raw}:${lN.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `sys-little-${findings.length + 1}`,
                detector: "eng_sys_perf_scaling",
                label: `Concurrency contradicts Little's Law L = λ·W (${lbl})`,
                severity: gap > 0.2 * Math.max(lN.val, calcL) ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: λ = ${lamN.raw}, W = ${wN.raw}, L = ${lN.raw}`,
                computed: `λ · W = ${calcL.toFixed(2)} (band [${lLo.toFixed(2)}, ${lHi.toFixed(2)}])`,
                explanation: `By Little's Law, mean concurrency satisfies L = λ·W = ${calcL.toFixed(2)}, contradicting reported L = ${lN.raw} beyond rounding tolerances.`,
                assumption: "Applies to steady-state queueing systems using mean latency W (excludes tail latencies p95/p99 and closed-loop systems with nonzero think time).",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

const LLM_EVAL_DOC_RE =
  /\b(?:mmlu|gsm8k|humaneval|mbpp|bbh\b|arc-?[ce]\b|hellaswag|winogrande|truthfulqa|gpqa|ifeval|boolq|piqa|triviaqa|agieval|c-?eval|cmmlu|livecodebench|aime\b|mgsm|squad|superglue|glue\b|mmmu|mathvista|docvqa|chartqa|textvqa|vqav2|swe-?bench|simpleqa|pass@\d+|bleu|rouge|exact\s+match|language\s+model|llm\b|benchmark)\b/i;

const BENCHMARK_COL_RE =
  /(?:\b(?:mmlu(?:[- ]?pro|[- ]?redux)?|gsm8k|math(?:500)?|bbh|big[- ]?bench|arc(?:[- ]?[ce]|[- ]?challenge|[- ]?easy)?|hellaswag|winogrande|truthfulqa|gpqa(?:\s+diamond)?|ifeval|boolq|piqa|siqa|obqa|openbookqa|triviaqa|nq|natural\s+questions|drop|agieval|c-?eval|cmmlu|livecodebench|aime(?:\s*20\d{2})?|mgsm|squad(?:\s*v?[12])?|mnli|qqp|qnli|sst-?2|cola|sts-?b|mrpc|rte|wnli|mmmu|mathvista|docvqa|chartqa|textvqa|vqav2|gqa|pope|seed[- ]?bench|scienceqa|ocrbench|swe-?bench|simpleqa|musr|lambada|race|commonsenseqa|csqa|copa|cb|wic|wsc|multirc|record|xnli|xquad|tydiqa|flores|wmt\d*|bleu(?:-\d)?|rouge(?:-[12l])?|meteor|exact\s+match|em|pass@\d+)\b|\b(?:humaneval|mbpp)(?:\+|(?=\b)))/i;

const NON_BENCHMARK_COL_RE =
  /[Δδ]|\b(?:model|method|system|approach|backbone|arch|params?|parameters?|size|active|context|ctx|tokens?|flops?|cost|price|latency|throughput|speed|tps|memory|vram|rank|date|year|license|open|shots?|prompt|perplexity|ppl\b|loss|bits?|bpw|diff|delta|gain|change|std|sd\b|se\b|ci\b|mme\b|mt[- ]?bench|arena[- ]?hard|elo\b|win\s*rate)\b/i;

const WEIGHTED_AVG_GUARD_RE =
  /\b(?:weighted\s+(?:average|avg|mean)|micro[- ]?(?:average|avg|mean)|weighted\s+by|harmonic\s+mean|geometric\s+mean|normalized\s+average|borda|elo\s+rating|rank\s+average|win\s+rate)\b/i;

const AVG_HDR_RE = /^(?:avg\.?|average|mean|overall(?:\s+(?:avg\.?|average|mean|score))?|macro(?:\s*[- ]?(?:avg\.?|average|mean))?)(?:\s*\([^)]*\))?$/i;

const BOUNDED_EVAL_COL_RE =
  /(?:\b(?:pass@\d+|bleu(?:-\d)?|rouge(?:-[12l])?|exact\s+match|em|meteor|accuracy|acc\.?|mmlu(?:[- ]?pro|[- ]?redux)?|gsm8k|math500|bbh|arc[- ]?[ce]|hellaswag|winogrande|truthfulqa|gpqa|ifeval|boolq|piqa|triviaqa|drop|agieval|c-?eval|cmmlu|livecodebench|aime|mgsm|squad|mmmu|mathvista|docvqa|chartqa|textvqa|vqav2|gqa|pope|scienceqa|swe-?bench|simpleqa)\b|\b(?:humaneval|mbpp)(?:\+|(?=\b)))/i;

const PASS_AT_K_RE = /\bpass\s*@\s*(\d+)\b/i;

function scanEngLlmEvalBenchmarkImpl(shared: SharedEeContext): AdvancedFinding[] {
  const norm = shared.norm;
  if (!LLM_EVAL_DOC_RE.test(norm)) return [];
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = getSharedTables(shared);
  const docDiffTemp =
    /\bgreedy\b/i.test(norm) && /\b(?:temperature|t\s*=\s*0\.[2-9]|nucleus|top[- ]?p)\b/i.test(norm);

  for (const tbl of tables) {
    const cleanHdrs = tbl.headers.map(cleanHeader);
    const leafHdrs = tbl.leafHeaders.map(cleanHeader);
    const superHdrs = tbl.superHeaders.map(cleanHeader);
    const tblCtx = `${tbl.caption} ${cleanHdrs.join(" ")}`;
    const isWeighted = WEIGHTED_AVG_GUARD_RE.test(tblCtx);

    const benchCols: number[] = [];
    const avgCols: number[] = [];
    for (let c = 1; c < cleanHdrs.length; c++) {
      const h = cleanHdrs[c] ?? "";
      const leaf = leafHdrs[c] ?? "";
      if (!h) continue;
      if (AVG_HDR_RE.test(leaf) || AVG_HDR_RE.test(h)) {
        avgCols.push(c);
      } else if (BENCHMARK_COL_RE.test(h) && !NON_BENCHMARK_COL_RE.test(h)) {
        benchCols.push(c);
      }
    }

    if (!isWeighted && benchCols.length >= 3 && avgCols.length >= 1) {
      const checkAvgForCols = (
        row: string[],
        rIdx: number,
        avgCol: number,
        candidateGroups: number[][],
      ) => {
        const lbl = (row[0] ?? `Row ${rIdx + 1}`).trim() || `Row ${rIdx + 1}`;
        if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) return;
        const avgNum = parseLeadingNum(row[avgCol] ?? "");
        if (!avgNum || avgNum.hasSpread) return;

        let bestGap = Infinity;
        let bestMean = Number.NaN;
        let bestLo = 0;
        let bestHi = 0;
        let bestCount = 0;
        let bestScale = 100;

        for (const cols of candidateGroups) {
          if (cols.length < 3) continue;
          const nums: NumVal[] = [];
          let missing = false;
          for (const c of cols) {
            const v = parseLeadingNum(row[c] ?? "");
            if (!v || v.hasSpread) {
              missing = true;
              break;
            }
            nums.push(v);
          }
          if (missing || nums.length < 3) continue;

          const allVals = [...nums.map((n) => n.val), avgNum.val];
          const maxV = Math.max(...allVals);
          const minV = Math.min(...allVals);
          if (minV < -0.01 || maxV > 100.5) continue;
          const isFracScale = maxV <= 1.005 && !avgNum.isPercent && nums.every((n) => !n.isPercent);
          const scale = isFracScale ? 1 : 100;

          if (!isFracScale && nums.some((n) => n.val > 0 && n.val <= 1.0 && !n.isPercent) && maxV > 15) {
            continue;
          }

          const mean = computeMacroAverage(nums.map((n) => n.val));
          const meanHalf = nums.reduce((acc, n) => acc + n.halfUlp, 0) / nums.length;
          const lo = mean - meanHalf;
          const hi = mean + meanHalf;
          const g = intervalGap(avgNum.val - avgNum.halfUlp, avgNum.val + avgNum.halfUlp, lo, hi);
          if (g < bestGap) {
            bestGap = g;
            bestMean = mean;
            bestLo = lo;
            bestHi = hi;
            bestCount = nums.length;
            bestScale = scale;
          }
        }

        if (bestCount >= 3) {
          const margin = bestScale === 100 ? 0.25 : 0.0025;
          if (bestGap > margin) {
            const key = `llm-avg:${tbl.lineIdx}:${rIdx}:${avgCol}:${avgNum.raw}:${bestMean.toFixed(2)}`;
            if (!seen.has(key)) {
              seen.add(key);
              const u = avgNum.isPercent ? "%" : "";
              findings.push({
                id: `llm-avg-${findings.length + 1}`,
                detector: "eng_llm_eval_benchmark",
                label: `Benchmark macro-average contradicts task mean (${lbl})`,
                severity: bestGap > (bestScale === 100 ? 1.5 : 0.015) ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: ${cleanHdrs[avgCol] ?? "Average"} = ${avgNum.raw}`,
                computed: `Mean of ${bestCount} tasks = ${bestMean.toFixed(2)}${u} (rounding band [${bestLo.toFixed(2)}, ${bestHi.toFixed(2)}])`,
                explanation: `The unweighted arithmetic mean across the ${bestCount} tabulated benchmark tasks for "${lbl}" is ${bestMean.toFixed(2)}${u}, contradicting reported ${avgNum.raw} by ${bestGap.toFixed(2)} beyond ±0.5 ULP rounding.`,
                assumption: "Applies to unweighted macro-average columns across benchmark tasks on a common scale.",
              });
            }
          }
        }
      };

      if (avgCols.length === 1) {
        const ac = avgCols[0];
        if (ac !== undefined) {
          for (let r = 0; r < tbl.rows.length; r++) {
            const row = tbl.rows[r] ?? [];
            checkAvgForCols(row, r, ac, [benchCols]);
          }
        }
      } else {
        for (let ai = 0; ai < avgCols.length; ai++) {
          const ac = avgCols[ai];
          if (ac === undefined) continue;
          const prevAvg = ai > 0 ? (avgCols[ai - 1] ?? 0) : 0;
          const localBlock = benchCols.filter((c) => c > prevAvg && c < ac);
          const cands: number[][] = [];
          if (localBlock.length >= 3) cands.push(localBlock);
          if (ai === avgCols.length - 1) {
            cands.push(benchCols);
            const subAvgs = avgCols.slice(0, ai);
            if (subAvgs.length >= 3) cands.push(subAvgs);
          }
          if (cands.length === 0) continue;
          for (let r = 0; r < tbl.rows.length; r++) {
            const row = tbl.rows[r] ?? [];
            checkAvgForCols(row, r, ac, cands);
          }
        }
      }
    }

    if (!isWeighted) {
      const avgRowIdx = tbl.rows.findIndex((r) => AVG_HDR_RE.test(cleanHeader(r[0] ?? "")));
      if (avgRowIdx >= 3) {
        const taskRowIndices: number[] = [];
        for (let r = 0; r < avgRowIdx; r++) {
          const rl = cleanHeader(tbl.rows[r]?.[0] ?? "");
          if (BENCHMARK_COL_RE.test(rl) && !NON_BENCHMARK_COL_RE.test(rl)) {
            taskRowIndices.push(r);
          }
        }
        if (taskRowIndices.length >= 3 && taskRowIndices.length === avgRowIdx) {
          const avgRow = tbl.rows[avgRowIdx] ?? [];
          for (let c = 1; c < cleanHdrs.length; c++) {
            const colName = cleanHdrs[c] ?? `Model ${c}`;
            if (/[Δδ]|\b(?:diff|delta|gain|change|std|sd|se|ci|rank|shots?|prompt|metric|task|benchmark|dataset)\b/i.test(colName)) continue;
            const avgNum = parseLeadingNum(avgRow[c] ?? "");
            if (!avgNum || avgNum.hasSpread) continue;
            const nums: NumVal[] = [];
            let missing = false;
            for (const r of taskRowIndices) {
              const v = parseLeadingNum(tbl.rows[r]?.[c] ?? "");
              if (!v || v.hasSpread) {
                missing = true;
                break;
              }
              nums.push(v);
            }
            if (missing || nums.length < 3) continue;
            const allVals = [...nums.map((n) => n.val), avgNum.val];
            const maxV = Math.max(...allVals);
            const minV = Math.min(...allVals);
            if (minV < -0.01 || maxV > 100.5) continue;
            const isFracScale = maxV <= 1.005 && !avgNum.isPercent && nums.every((n) => !n.isPercent);
            const scale = isFracScale ? 1 : 100;
            const mean = computeMacroAverage(nums.map((n) => n.val));
            const meanHalf = nums.reduce((acc, n) => acc + n.halfUlp, 0) / nums.length;
            const gap = intervalGap(
              avgNum.val - avgNum.halfUlp,
              avgNum.val + avgNum.halfUlp,
              mean - meanHalf,
              mean + meanHalf,
            );
            const margin = scale === 100 ? 0.25 : 0.0025;
            if (gap > margin) {
              const key = `llm-vavg:${tbl.lineIdx}:${c}:${avgNum.raw}:${mean.toFixed(2)}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `llm-vavg-${findings.length + 1}`,
                  detector: "eng_llm_eval_benchmark",
                  label: `Benchmark column macro-average contradicts task mean (${colName})`,
                  severity: gap > (scale === 100 ? 1.5 : 0.015) ? "CRITICAL" : "HIGH",
                  excerpt: `${colName}: Average = ${avgNum.raw}, tasks mean = ${mean.toFixed(2)}`,
                  reported: `${colName}: Average = ${avgNum.raw}`,
                  computed: `Mean of ${nums.length} tasks = ${mean.toFixed(2)}`,
                  explanation: `The unweighted mean across ${nums.length} benchmark rows for "${colName}" is ${mean.toFixed(2)}, contradicting printed Average = ${avgNum.raw}.`,
                  assumption: "Applies to unweighted macro-average rows across benchmark tasks.",
                });
              }
            }
          }
        }
      }
    }

    const passGroups = new Map<string, Array<{ col: number; k: number; hdr: string }>>();
    for (let c = 1; c < cleanHdrs.length; c++) {
      const h = cleanHdrs[c] ?? "";
      const leaf = leafHdrs[c] ?? "";
      const sup = superHdrs[c] ?? "";
      const m = leaf.match(PASS_AT_K_RE) ?? h.match(PASS_AT_K_RE);
      if (!m?.[1]) continue;
      const k = Number(m[1]);
      if (!Number.isSafeInteger(k) || k <= 0) continue;
      const prefix = (sup || h.replace(PASS_AT_K_RE, "")).replace(/[^a-z0-9]+/gi, " ").trim().toLowerCase() || "__default__";
      const list = passGroups.get(prefix) ?? [];
      list.push({ col: c, k, hdr: h });
      passGroups.set(prefix, list);
    }

    for (const [grpName, cols] of passGroups.entries()) {
      if (cols.length < 2) continue;
      const sorted = cols.toSorted((a, b) => a.k - b.k);
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
        if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;

        const parsed: Array<{ k: number; num: NumVal; hdr: string }> = [];
        for (const colInfo of sorted) {
          const v = parseLeadingNum(row[colInfo.col] ?? "");
          if (v && v.val >= 0 && v.val <= 100.5) {
            parsed.push({ k: colInfo.k, num: v, hdr: colInfo.hdr });
          }
        }
        if (parsed.length < 2) continue;

        const isPct =
          parsed.some((p) => p.num.isPercent || /%/.test(p.hdr) || p.num.val > 1.05);
        const scale = isPct ? 100 : 1;
        const unit = isPct ? "%" : "";
        const tolBase = docDiffTemp ? (scale === 100 ? 3.0 : 0.03) : scale === 100 ? 0.5 : 0.005;

        for (let i = 0; i < parsed.length; i++) {
          for (let j = i + 1; j < parsed.length; j++) {
            const a = parsed[i];
            const b = parsed[j];
            if (!a || !b || a.k >= b.k) continue;
            const drop = (a.num.val - a.num.halfUlp) - (b.num.val + b.num.halfUlp);
            if (drop > tolBase) {
              const key = `llm-passk:${tbl.lineIdx}:${r}:${grpName}:${a.k}:${b.k}:${a.num.raw}:${b.num.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                const ctxLbl = grpName === "__default__" ? lbl : `${lbl}, ${grpName}`;
                findings.push({
                  id: `llm-passk-${findings.length + 1}`,
                  detector: "eng_llm_eval_benchmark",
                  label: `pass@${a.k} exceeds pass@${b.k} (${ctxLbl})`,
                  severity: drop > (scale === 100 ? 3.0 : 0.03) ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${ctxLbl}: pass@${a.k} = ${a.num.raw}, pass@${b.k} = ${b.num.raw}`,
                  computed: `pass@${a.k} ≤ pass@${b.k} (monotonicity in k)`,
                  explanation: `For any fixed sample pool, pass@k is monotonically non-decreasing in k; reported pass@${a.k} (${a.num.raw}${unit}) exceeds pass@${b.k} (${b.num.raw}${unit}) by ${(a.num.val - b.num.val).toFixed(2)}${unit}.`,
                  assumption: "Applies when pass@k columns evaluate the same model and benchmark under comparable sampling.",
                });
              }
            }
          }
        }
      }
    }

    for (let c = 1; c < cleanHdrs.length; c++) {
      const h = cleanHdrs[c] ?? "";
      if (!h || NON_BENCHMARK_COL_RE.test(h) || !BOUNDED_EVAL_COL_RE.test(h)) continue;
      const hdrHasPct = /%/.test(h);
      const colNums: Array<{ r: number; lbl: string; num: NumVal; row: string[] }> = [];
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const lbl = (row[0] ?? `Row ${r + 1}`).trim() || `Row ${r + 1}`;
        if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;
        const v = parseLeadingNum(row[c] ?? "");
        if (v) colNums.push({ r, lbl, num: v, row });
      }
      const fracCount = colNums.filter((x) => x.num.val >= 0 && x.num.val <= 1.0 && !x.num.isPercent).length;
      const isStrictFracCol = !hdrHasPct && colNums.length >= 3 && fracCount >= colNums.length - 1;

      for (const item of colNums) {
        const { r, lbl, num, row } = item;
        const over100 = num.val - num.halfUlp > 100.5 && num.val < 1000;
        const over1InFrac = isStrictFracCol && num.val - num.halfUlp > 1.05 && num.val < 5;
        const under0 = num.val + num.halfUlp < -0.5;
        if (over100 || over1InFrac || under0) {
          const key = `llm-oob:${tbl.lineIdx}:${r}:${c}:${num.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `llm-oob-${findings.length + 1}`,
              detector: "eng_llm_eval_benchmark",
              label: `Out-of-range eval score in ${h} (${lbl})`,
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: ${h} = ${num.raw}`,
              computed: over1InFrac ? "Score ∈ [0, 1.0]" : "Score ∈ [0%, 100%]",
              explanation: `Evaluation metric "${h}" is strictly bounded in ${over1InFrac ? "[0, 1]" : "[0, 100%]"}; reported ${num.raw} is mathematically impossible.`,
              assumption: "Applies to bounded accuracy, pass@k, BLEU, ROUGE, and Exact Match benchmark scores.",
            });
          }
        }
      }
    }
  }

  const inlineEvalOobRe =
    /\b(pass@\d+|bleu(?:-\d)?|rouge(?:-[12l])?|exact\s+match|mmlu|gsm8k|humaneval|mbpp|hellaswag|arc-?[ce])\s*(?:accuracy|score)?\s*(?:=|of|was|reached|attained|:)\s*(\d{3}(?:\.\d+)?)\s*(%?)/gi;
  for (const m of norm.matchAll(inlineEvalOobRe)) {
    const metric = m[1] ?? "";
    const raw = m[2];
    if (!raw) continue;
    const val = Number(raw);
    if (!Number.isFinite(val) || val <= 100.5 || val > 500) continue;
    const ctx = snippetAt(norm, m.index ?? 0, m[0].length);
    if (COMPARISON_PROSE_RE.test(ctx)) continue;
    if (/\b(?:samples?|questions?|tasks?|problems?|items?|examples?|tokens?|prompts?)\b/i.test(ctx) && !m[3]) {
      continue;
    }
    const key = `llm-inline-oob:${metric.toLowerCase()}:${raw}`;
    if (!seen.has(key)) {
      seen.add(key);
      findings.push({
        id: `llm-inline-oob-${findings.length + 1}`,
        detector: "eng_llm_eval_benchmark",
        label: `Inline ${metric} evaluation score exceeds 100%`,
        severity: "CRITICAL",
        excerpt: ctx,
        reported: m[0].trim(),
        computed: "0% ≤ score ≤ 100%",
        explanation: `Reported ${metric} score of ${raw}${m[3] ?? ""} exceeds the mathematical ceiling of 100%.`,
        assumption: "Applies to bounded [0, 100%] benchmark evaluation metrics.",
      });
    }
  }

  const sentences = norm.split(/(?<=[.;\n])\s+|\n{2,}/);
  for (const rawSent of sentences) {
    const sent = rawSent.trim();
    if (sent.length < 18 || sent.length > 420 || sent.includes("\t")) continue;
    if (COMPARISON_PROSE_RE.test(sent)) continue;
    const matches = [
      ...sent.matchAll(/\bpass\s*@\s*(\d+)\s*(?:=|of|was|reached|:)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/gi),
    ];
    if (matches.length < 2) continue;
    const pairs: Array<{ k: number; num: NumVal }> = [];
    for (const pm of matches) {
      const k = Number(pm[1]);
      const n = parseSciOrDec(`${pm[2] ?? ""}${pm[3] ?? ""}`);
      if (Number.isSafeInteger(k) && k > 0 && n && n.val >= 0 && n.val <= 100.5) {
        pairs.push({ k, num: n });
      }
    }
    if (pairs.length < 2) continue;
    const isPct = pairs.some((p) => p.num.isPercent || p.num.val > 1.05);
    const scale = isPct ? 100 : 1;
    const tol = docDiffTemp ? (scale === 100 ? 3.0 : 0.03) : scale === 100 ? 0.5 : 0.005;
    const sorted = pairs.toSorted((a, b) => a.k - b.k);
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i];
        const b = sorted[j];
        if (!a || !b || a.k >= b.k) continue;
        const drop = (a.num.val - a.num.halfUlp) - (b.num.val + b.num.halfUlp);
        if (drop > tol) {
          const key = `llm-prose-passk:${a.k}:${b.k}:${a.num.raw}:${b.num.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `llm-prose-passk-${findings.length + 1}`,
              detector: "eng_llm_eval_benchmark",
              label: `Inline pass@${a.k} exceeds pass@${b.k}`,
              severity: drop > (scale === 100 ? 3.0 : 0.03) ? "CRITICAL" : "HIGH",
              excerpt: sent.slice(0, 220),
              reported: `pass@${a.k} = ${a.num.raw}, pass@${b.k} = ${b.num.raw}`,
              computed: `pass@${a.k} ≤ pass@${b.k}`,
              explanation: `By monotonicity of pass@k, pass@${a.k} (${a.num.raw}) cannot exceed pass@${b.k} (${b.num.raw}) for the same model and benchmark.`,
              assumption: "Applies when pass@k values refer to the same model and benchmark.",
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanEngEePowerRf(text: string): AdvancedFinding[] {
  return scanEngEePowerRfImpl({ norm: normalizeText(text) });
}

export function scanEngBatteryStorage(text: string): AdvancedFinding[] {
  return scanEngBatteryStorageImpl({ norm: normalizeText(text) });
}

export function scanEngChemeReactorBalance(text: string): AdvancedFinding[] {
  return scanEngChemeReactorBalanceImpl({ norm: normalizeText(text) });
}

export function scanEngChemeDimensionless(text: string): AdvancedFinding[] {
  return scanEngChemeDimensionlessImpl({ norm: normalizeText(text) });
}

export function scanEngSysPerfScaling(text: string): AdvancedFinding[] {
  return scanEngSysPerfScalingImpl({ norm: normalizeText(text) });
}

export function scanEngLlmEvalBenchmark(text: string): AdvancedFinding[] {
  return scanEngLlmEvalBenchmarkImpl({ norm: normalizeText(text) });
}

export function scanFieldEeChemeSys(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  const shared: SharedEeContext = { norm: normalizeText(text) };
  return [
    ...scanEngEePowerRfImpl(shared),
    ...scanEngBatteryStorageImpl(shared),
    ...scanEngChemeReactorBalanceImpl(shared),
    ...scanEngChemeDimensionlessImpl(shared),
    ...scanEngSysPerfScalingImpl(shared),
    ...scanEngLlmEvalBenchmarkImpl(shared),
  ];
}
