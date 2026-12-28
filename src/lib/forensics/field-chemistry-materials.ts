import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

interface ParsedTable {
  caption: string;
  headerRows: string[][];
  mergedHeaders: string[];
  leafHeaders: string[];
  superHeaders: string[];
  rows: string[][];
}

const GAS_CONSTANT_KJ = 0.008314462618;
const GAS_CONSTANT_KCAL = 0.001987204259;

const SUMMARY_OR_DELTA_ROW_RE =
  /^(?:mean|average|avg\.?|grand\s+mean|overall|sd|s\.d\.|std\.?\s*dev\.?|standard\s+deviation|se|s\.e\.|sem|min(?:imum)?|max(?:imum)?|median|iqr|range|total|sum|change|%\s*change|diff(?:erence)?|delta|Δ|ratio|cv|rsd|blank|n\/a)\b/i;

const NON_LANGMUIR_MODEL_ROW_RE =
  /^(?:freundlich|temkin|dubinin|d-?r\b|sips|redlich|toth|elovich|intraparticle|weber|boyd|pseudo[- ]?first|pfo\b|pseudo[- ]?second|pso\b|avrami|bangham|flory|halsey|harkins|bet\b|koble)/i;

const SUBTABLE_BANNER_RE =
  /^(?:langmuir|freundlich|temkin|dubinin|d-?r\b|sips|redlich|toth|elovich|pseudo[- ]?first|pseudo[- ]?second|intraparticle|non[- ]?linear\s+form|linear\s+form|intra[- ]?day|inter[- ]?day)\b/i;

const NEEDS_NORM_RE = /[\u00a0\u2009\u202f\u2007\u2010-\u2014]/;

function normalizeText(text: string): string {
  if (!NEEDS_NORM_RE.test(text)) return text;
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
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[×xX*]\s*10\s*\^?\s*\(?\s*([+-]?[−–—-]?\d+)\s*\)?$/,
  );
  if (sciMul?.[1] && sciMul[2]) {
    const mantStr = sciMul[1].replace(/^\+/, "");
    const exp = Number(sciMul[2].replace(/[−–—]/g, "-"));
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
  if (/^\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?/.test(cleaned)) return null;
  const pm = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+|\s*[×xX*]\s*10\s*\^?\s*[+-]?\d+)?)\s*(?:±|\+\/-|\(\s*\d)/,
  );
  if (pm?.[1]) return parseSciOrDec(pm[1]);
  const withUnit = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(%?)\s*(?:[*†‡]+)?\s*(?:°?\s*C\b|K\b|kJ\b|J\b|kcal\b|cal\b|nm\b|Å\b|A\b|m2|m²|cm3|cm³|mg|ug|μg|µg|ng|pg|fg|g\b|L\b|mL\b|Wh|mWh|W\b|kW|mW|F\b|s\b|min\b|h\b|hr\b|V\b|mV\b|Ω|ohm|M\b|mM\b|μM|µM|uM|nM|pM|fM|ppm|ppb|ppt)/i,
  );
  if (withUnit?.[1]) return parseSciOrDec(`${withUnit[1]}${withUnit[2] ?? ""}`);
  return null;
}

function parseMeanPmSd(raw: string): { mean: NumVal; sd: NumVal } | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/\u00b7/g, ".")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  const m = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:±|\+\/-)\s*(\d+(?:\.\d+)?|\.\d+)\s*%?$/,
  );
  if (!m?.[1] || !m[2]) return null;
  const mean = parseSciOrDec(m[1]);
  const sd = parseSciOrDec(m[2]);
  if (!mean || !sd || sd.val < 0) return null;
  return { mean, sd };
}

function isLikelyHeaderRow(cells: string[]): boolean {
  let nonEmpty = 0;
  let numeric = 0;
  let tempHeaderCount = 0;
  for (const c of cells) {
    const t = c.trim();
    if (!t) continue;
    nonEmpty++;
    if (/^\d{2,3}(?:\.\d+)?\s*(?:K|°\s*C|℃)$/i.test(t)) {
      tempHeaderCount++;
    } else if (parseSciOrDec(t) !== null || parseMeanPmSd(t) !== null) {
      numeric++;
    }
  }
  if (tempHeaderCount >= 2 && numeric === 0) return true;
  return nonEmpty >= 2 && numeric / nonEmpty < 0.45;
}

function isBannerSplitRow(cells: string[]): boolean {
  const nonEmpty = cells.filter((c) => c.trim().length > 0);
  if (nonEmpty.length === 0) return false;
  if (nonEmpty.length === 1 && SUBTABLE_BANNER_RE.test(nonEmpty[0] ?? "")) return true;
  const allNonNumeric = nonEmpty.every((c) => parseSciOrDec(c) === null && parseMeanPmSd(c) === null);
  if (nonEmpty.length >= 2 && SUBTABLE_BANNER_RE.test(nonEmpty[0] ?? "") && allNonNumeric) {
    return true;
  }
  if (
    nonEmpty.length >= 3 &&
    allNonNumeric &&
    /\b(?:accuracy|stability|precision|sensitivity|linearity|recovery|mean|rsd|lod|loq|sample|analyte|parameter|compound)\b/i.test(
      nonEmpty.join(" "),
    )
  ) {
    return true;
  }
  return false;
}

function buildParsedTable(caption: string, block: string[][]): ParsedTable | null {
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

  return { caption, headerRows, mergedHeaders, leafHeaders, superHeaders, rows };
}

function parseTabTables(text: string): ParsedTable[] {
  const lines = text.split("\n");
  const tables: ParsedTable[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) {
      i++;
      continue;
    }
    const startIdx = i;
    const rawBlock: string[][] = [];
    while (i < lines.length && (lines[i] ?? "").includes("\t")) {
      const cells = stripTrailingEmpty((lines[i] ?? "").split("\t").map((c) => c.trim()));
      if (cells.length >= 1) rawBlock.push(cells);
      i++;
    }
    if (rawBlock.length < 2) continue;

    const captionLines: string[] = [];
    for (let k = Math.max(0, startIdx - 5); k < startIdx; k++) {
      const prev = (lines[k] ?? "").trim();
      if (prev.length > 0 && prev.length < 400) captionLines.push(prev);
    }
    const baseCaption = captionLines.slice(-3).join(" ");

    let curCaption = baseCaption;
    let curBlock: string[][] = [];
    for (let r = 0; r < rawBlock.length; r++) {
      const row = rawBlock[r] ?? [];
      if (r >= 2 && curBlock.length >= 2 && isBannerSplitRow(row)) {
        const built = buildParsedTable(curCaption, curBlock);
        if (built) tables.push(built);
        const nonEmpty = row.filter((c) => c.trim().length > 0);
        if (nonEmpty.length === 1) {
          curCaption = `${baseCaption} ${nonEmpty[0] ?? ""}`.trim();
          curBlock = [];
        } else {
          curCaption = `${baseCaption} ${nonEmpty[0] ?? ""}`.trim();
          curBlock = [row];
        }
      } else {
        curBlock.push(row);
      }
    }
    const lastBuilt = buildParsedTable(curCaption, curBlock);
    if (lastBuilt) tables.push(lastBuilt);
  }
  return tables;
}

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 65);
  const end = Math.min(text.length, idx + len + 95);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function intervalGap(aLo: number, aHi: number, bLo: number, bHi: number): number {
  if (aHi < bLo) return bLo - aHi;
  if (bHi < aLo) return aLo - bHi;
  return 0;
}

export function computeGibbsFreeEnergy(
  dH: number,
  tempK: number,
  dS: number,
  dSInJPerMolK = true,
): number {
  const dSScaled = dSInJPerMolK ? dS / 1000 : dS;
  return dH - tempK * dSScaled;
}

export function computeVantHoffGibbs(
  tempK: number,
  lnK: number,
  inKcal = false,
): number {
  const R = inKcal ? GAS_CONSTANT_KCAL : GAS_CONSTANT_KJ;
  return -R * tempK * lnK;
}

export function computeCylindricalPoreDiameterNm(
  vTotalCm3PerG: number,
  sBetM2PerG: number,
): number {
  if (!(sBetM2PerG > 0) || vTotalCm3PerG < 0) return Number.NaN;
  return (4000 * vTotalCm3PerG) / sBetM2PerG;
}

export function computeLangmuirRL(kL: number, c0: number): number {
  const denom = 1 + kL * c0;
  if (!(denom > 0)) return Number.NaN;
  return 1 / denom;
}

export function computePsoInitialRate(k2: number, qe: number): number {
  return k2 * qe * qe;
}

export function computeAdsorptionRemovalPct(c0: number, ce: number): number {
  if (!(c0 > 0)) return Number.NaN;
  return (100 * (c0 - ce)) / c0;
}

export function computeAdsorptionQe(
  c0: number,
  ce: number,
  volL: number,
  massG: number,
): number {
  if (!(massG > 0) || volL < 0) return Number.NaN;
  return ((c0 - ce) * volL) / massG;
}

export function computeSupercapEnergyWhKg(
  capacitanceFg: number,
  deltaV: number,
  symmetricSingleElectrode = false,
): number {
  const factor = symmetricSingleElectrode ? 0.125 : 0.5;
  return (factor * capacitanceFg * deltaV * deltaV) / 3.6;
}

export function computeSupercapPowerWKg(
  energyWhKg: number,
  dischargeSec: number,
): number {
  if (!(dischargeSec > 0)) return Number.NaN;
  return (3600 * energyWhKg) / dischargeSec;
}

export function computeImpedanceMagnitude(zReal: number, zImag: number): number {
  return Math.hypot(zReal, zImag);
}

export function computeAnalyticalRsdPct(mean: number, sd: number): number {
  if (!(Math.abs(mean) > 0) || sd < 0) return Number.NaN;
  return (100 * sd) / Math.abs(mean);
}

export function computeRietveldGofFromChi2(chi2: number): number {
  if (!Number.isFinite(chi2) || chi2 < 0) return Number.NaN;
  return Math.sqrt(chi2);
}

export function normalizeConcUnitScale(
  unitRaw: string,
): { dim: "mass_vol" | "mass_mass" | "molar" | "ratio" | "mass"; scale: number } | null {
  const rawTrim = unitRaw
    .trim()
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/μ|µ/g, "u")
    .replace(/\s+/g, " ")
    .replace(/·/g, " ");

  const molarSym = rawTrim.match(/^(f|p|n|u|m)?M$/);
  if (molarSym) {
    const map: Record<string, number> = {
      f: 1e-15,
      p: 1e-12,
      n: 1e-9,
      u: 1e-6,
      m: 1e-3,
      "": 1,
    };
    const scale = map[molarSym[1] ?? ""];
    if (scale !== undefined) return { dim: "molar", scale };
  }

  const u = rawTrim.toLowerCase();

  const molarWord = u.match(
    /^(f|p|n|u|m)?mol\s*(?:\/|per\s+|\s+)(?:l|dm3|dm-3|dm\^-3|l-1|l\^-1|l\s*-\s*1)$/,
  );
  if (molarWord) {
    const map: Record<string, number> = {
      f: 1e-15,
      p: 1e-12,
      n: 1e-9,
      u: 1e-6,
      m: 1e-3,
      "": 1,
    };
    const scale = map[molarWord[1] ?? ""];
    if (scale !== undefined) return { dim: "molar", scale };
  }

  const massVol = u.match(
    /^(f|p|n|u|m)?g\s*(?:\/|per\s+|\s+)(?:(u|m)?l(?:\s*\^?\s*-?\s*1)?)$/,
  );
  if (massVol) {
    const numMap: Record<string, number> = {
      f: 1e-15,
      p: 1e-12,
      n: 1e-9,
      u: 1e-6,
      m: 1e-3,
      "": 1,
    };
    const denMap: Record<string, number> = { u: 1e-6, m: 1e-3, "": 1 };
    const nScale = numMap[massVol[1] ?? ""];
    const dScale = denMap[massVol[2] ?? ""];
    if (nScale !== undefined && dScale !== undefined) {
      return { dim: "mass_vol", scale: nScale / dScale };
    }
  }

  const massMass = u.match(
    /^(f|p|n|u|m)?g\s*(?:\/|per\s+|\s+)(k|m)?g(?:\s*\^?\s*-?\s*1)?$/,
  );
  if (massMass) {
    const numMap: Record<string, number> = {
      f: 1e-15,
      p: 1e-12,
      n: 1e-9,
      u: 1e-6,
      m: 1e-3,
      "": 1,
    };
    const denMap: Record<string, number> = { k: 1e3, m: 1e-3, "": 1 };
    const nScale = numMap[massMass[1] ?? ""];
    const dScale = denMap[massMass[2] ?? ""];
    if (nScale !== undefined && dScale !== undefined) {
      return { dim: "mass_mass", scale: nScale / dScale };
    }
  }

  if (/^ppq$/.test(u)) return { dim: "ratio", scale: 1e-15 };
  if (/^ppt$/.test(u)) return { dim: "ratio", scale: 1e-12 };
  if (/^ppb$/.test(u)) return { dim: "ratio", scale: 1e-9 };
  if (/^ppm$/.test(u)) return { dim: "ratio", scale: 1e-6 };
  if (/^%$/.test(u)) return { dim: "ratio", scale: 1e-2 };

  const bareMass = u.match(/^(f|p|n|u|m)?g$/);
  if (bareMass) {
    const numMap: Record<string, number> = {
      f: 1e-15,
      p: 1e-12,
      n: 1e-9,
      u: 1e-6,
      m: 1e-3,
      "": 1,
    };
    const nScale = numMap[bareMass[1] ?? ""];
    if (nScale !== undefined) return { dim: "mass", scale: nScale };
  }

  return null;
}

function detectEnergyUnit(header: string): "kj" | "j" | "kcal" | "cal" | "unknown" {
  const h = header.toLowerCase();
  if (/\bk\s*cal\b/.test(h)) return "kcal";
  if (/\bcal\b/.test(h)) return "cal";
  if (/\bk\s*j\b/.test(h)) return "kj";
  if (/(?:^|[\s(/])j\s*(?:\/|\s*mol|\s*·)/.test(h)) return "j";
  return "unknown";
}

function tempToKelvin(rawVal: number, rawCell: string, header: string): number | null {
  const h = `${header} ${rawCell}`.toLowerCase();
  if (/\b(?:°\s*c|℃|celsius)\b/.test(h) || (/°\s*c|℃/.test(h) && rawVal < 200)) {
    const k = rawVal + 273.15;
    return k >= 150 && k <= 2000 ? k : null;
  }
  if (/\bk\b|\bkelvin\b/i.test(h)) {
    if (rawVal >= 150 && rawVal <= 2000) return rawVal;
    if (rawVal >= 0 && rawVal <= 120) return rawVal + 273.15;
    return null;
  }
  if (rawVal >= 200 && rawVal <= 1500) return rawVal;
  if (rawVal >= 0 && rawVal <= 120) return rawVal + 273.15;
  return null;
}

function hasNegThermoHeaderPrefix(hdr: string, sym: "G" | "H" | "S"): boolean {
  return new RegExp(
    `(?:^|[\\s(|])(?:\\(\\s*[-−–]\\s*\\)|[-−])\\s*(?:Δ|∆|delta\\s*)\\s*${sym}\\b`,
    "i",
  ).test(hdr);
}

function applyThermoHeaderSign(n: NumVal | null, neg: boolean): NumVal | null {
  if (!n || !neg || n.val <= 0) return n;
  return { ...n, val: -n.val, raw: `-${n.raw}` };
}

export function scanChemGibbsVantHoff(
  text: string,
  preNorm?: string,
  preTables?: ParsedTable[],
): AdvancedFinding[] {
  const norm = preNorm ?? normalizeText(text);
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = preTables ?? (norm.includes("\t") ? parseTabTables(norm) : []);

  const dgColRe = /(?:^|[\s(|−-])(?:Δ|∆|delta\s*)\s*G(?:\s*[°º0o‡])?(?:\s*(?:\(|\[|$|k?\s*j|k?\s*cal|ads|rxn|\|))/i;
  const dhColRe = /(?:^|[\s(|−-])(?:Δ|∆|delta\s*)\s*H(?:\s*[°º0o‡])?(?:\s*(?:\(|\[|$|k?\s*j|k?\s*cal|ads|rxn|\|))/i;
  const dsColRe = /(?:^|[\s(|−-])(?:Δ|∆|delta\s*)\s*S(?:\s*[°º0o‡])?(?:\s*(?:\(|\[|$|k?\s*j|k?\s*cal|ads|rxn|\|))/i;
  const tdsExcludeRe = /(?:-?\s*T\s*[·*×]?\s*(?:Δ|∆|delta\s*)\s*S|TΔS|T∆S)/i;
  const tempColRe = /^(?:T|temp(?:erature)?)\b(?:\s*\(\s*(?:K|°\s*K|°\s*C|℃)\s*\))?$/i;
  const lnkColRe = /^(?:ln\s*\(?K(?:[cdl0°ºa-z]{0,3})?\)?)$/i;

  for (const tbl of tables) {
    const hdrs = tbl.mergedHeaders;
    const leafs = tbl.leafHeaders;
    const supers = tbl.superHeaders;

    const dhCols: number[] = [];
    const dsCols: number[] = [];
    for (let c = 0; c < hdrs.length; c++) {
      const leaf = leafs[c] ?? "";
      if (dhColRe.test(leaf) && !dgColRe.test(leaf) && !dsColRe.test(leaf)) dhCols.push(c);
      if (dsColRe.test(leaf) && !tdsExcludeRe.test(leaf) && !dgColRe.test(leaf) && !dhColRe.test(leaf)) {
        dsCols.push(c);
      }
    }

    const tIdx = leafs.findIndex((leaf) => tempColRe.test(leaf) || /\btemperature\b/i.test(leaf));
    const lnkCols: number[] = [];
    for (let c = 0; c < leafs.length; c++) {
      if (lnkColRe.test((leafs[c] ?? "").trim())) lnkCols.push(c);
    }

    const dgCols: Array<{
      idx: number;
      hdr: string;
      fixedTempK: number | null;
      dhIdx: number;
      dsIdx: number;
      lnkIdx: number;
      negDg: boolean;
    }> = [];

    for (let c = 0; c < hdrs.length; c++) {
      const h = hdrs[c] ?? "";
      const leaf = leafs[c] ?? "";
      const sup = supers[c] ?? "";
      const isDirectDg = dgColRe.test(leaf) && !tdsExcludeRe.test(leaf) && !dhColRe.test(leaf) && !dsColRe.test(leaf);
      const isTempUnderDg =
        !isDirectDg &&
        dgColRe.test(sup) &&
        !dhColRe.test(leaf) &&
        !dsColRe.test(leaf) &&
        /\b\d{2,3}(?:\.\d+)?\s*(?:K|°\s*C|℃)\b/i.test(leaf);
      if (!isDirectDg && !isTempUnderDg) continue;

      const tm = leaf.match(/\b(\d{2,3}(?:\.\d+)?)\s*(K|°\s*C|℃)\b/i) ?? h.match(/\b(\d{2,3}(?:\.\d+)?)\s*(K|°\s*C|℃)\b/i);
      const fixedTempK = tm?.[1] ? tempToKelvin(Number(tm[1]), tm[0], tm[2] ?? "") : null;

      let pairedDh = -1;
      let pairedDs = -1;
      if (dhCols.length === 1 && dsCols.length === 1) {
        pairedDh = dhCols[0] ?? -1;
        pairedDs = dsCols[0] ?? -1;
      } else if (dhCols.length > 1 && dsCols.length > 1) {
        const sameSupDh = dhCols.filter((d) => (supers[d] ?? "") === sup && sup !== "");
        const sameSupDs = dsCols.filter((d) => (supers[d] ?? "") === sup && sup !== "");
        if (sameSupDh.length === 1 && sameSupDs.length === 1) {
          pairedDh = sameSupDh[0] ?? -1;
          pairedDs = sameSupDs[0] ?? -1;
        } else {
          const nearDh = dhCols.filter((d) => Math.abs(d - c) <= 3).toSorted((a, b) => Math.abs(a - c) - Math.abs(b - c))[0];
          const nearDs = dsCols.filter((d) => Math.abs(d - c) <= 3).toSorted((a, b) => Math.abs(a - c) - Math.abs(b - c))[0];
          if (nearDh !== undefined && nearDs !== undefined && Math.abs(nearDh - nearDs) <= 2) {
            pairedDh = nearDh;
            pairedDs = nearDs;
          }
        }
      }

      const pairedLnk =
        lnkCols.length === 1
          ? (lnkCols[0] ?? -1)
          : (lnkCols.find((lc) => (supers[lc] ?? "") === sup && Math.abs(lc - c) <= 2) ?? -1);

      const negDg = hasNegThermoHeaderPrefix(leaf, "G") || hasNegThermoHeaderPrefix(sup, "G");
      dgCols.push({ idx: c, hdr: h, fixedTempK, dhIdx: pairedDh, dsIdx: pairedDs, lnkIdx: pairedLnk, negDg });
    }

    if (dgCols.length === 0) continue;

    const carryByPair = new Map<string, { dh: NumVal | null; ds: NumVal | null }>();

    for (const row of tbl.rows) {
      const firstCell = (row[0] ?? "").trim();
      if (SUMMARY_OR_DELTA_ROW_RE.test(firstCell)) continue;

      const rowTempRaw = tIdx >= 0 ? (row[tIdx] ?? "") : "";
      const rowTempNum = tIdx >= 0 ? parseLeadingNum(rowTempRaw) : null;
      const rowTempK =
        rowTempNum !== null ? tempToKelvin(rowTempNum.val, rowTempRaw, hdrs[tIdx] ?? "") : null;

      for (const dgCol of dgCols) {
        const dgNum = applyThermoHeaderSign(parseLeadingNum(row[dgCol.idx] ?? ""), dgCol.negDg);
        if (!dgNum) continue;
        const tempK = dgCol.fixedTempK ?? rowTempK;
        if (tempK === null || tempK < 150 || tempK > 1600) continue;

        const dgUnit = detectEnergyUnit(dgCol.hdr || tbl.caption);
        const dhUnit = dgCol.dhIdx >= 0 ? detectEnergyUnit(hdrs[dgCol.dhIdx] ?? tbl.caption) : dgUnit;
        const isKcal = dgUnit === "kcal" || dhUnit === "kcal";
        const isJoule = dgUnit === "j" && dhUnit === "j" && (Math.abs(dgNum.val) > 250 || dgUnit === "j");

        if (dgCol.dhIdx >= 0 && dgCol.dsIdx >= 0) {
          const pKey = `${dgCol.dhIdx}:${dgCol.dsIdx}`;
          const prev = carryByPair.get(pKey) ?? { dh: null, ds: null };
          const negDh =
            hasNegThermoHeaderPrefix(leafs[dgCol.dhIdx] ?? "", "H") ||
            hasNegThermoHeaderPrefix(supers[dgCol.dhIdx] ?? "", "H");
          const negDs =
            hasNegThermoHeaderPrefix(leafs[dgCol.dsIdx] ?? "", "S") ||
            hasNegThermoHeaderPrefix(supers[dgCol.dsIdx] ?? "", "S");
          const dhCell = applyThermoHeaderSign(parseLeadingNum(row[dgCol.dhIdx] ?? ""), negDh);
          const dsCell = applyThermoHeaderSign(parseLeadingNum(row[dgCol.dsIdx] ?? ""), negDs);

          if (dhCell !== null && dsCell !== null) {
            carryByPair.set(pKey, { dh: dhCell, ds: dsCell });
          } else if (
            firstCell !== "" &&
            tIdx !== 0 &&
            !/^\d{2,3}(?:\.\d+)?\s*(?:K|°\s*C|℃)?$/.test(firstCell)
          ) {
            carryByPair.set(pKey, { dh: dhCell, ds: dsCell });
          }

          const cur = carryByPair.get(pKey) ?? prev;
          const activeDh = dhCell ?? cur.dh;
          const activeDs = dsCell ?? cur.ds;

          if (activeDh !== null && activeDs !== null) {
            const scales = isJoule && Math.abs(dgNum.val) > 250 ? [1, 1000] : [1 / 1000, 1];
            let bestGap = Infinity;
            let bestCalc = 0;
            let bestScale = scales[0] ?? 1 / 1000;
            const tempCandidates =
              tempK >= 273 && tempK <= 420 ? [tempK, Math.round(tempK)] : [tempK];

            for (const sc of scales) {
              for (const tk of tempCandidates) {
                const calc = activeDh.val - tk * activeDs.val * sc;
                const calcUlp =
                  activeDh.halfUlp + tk * activeDs.halfUlp * sc + 0.25 * Math.abs(activeDs.val * sc);
                const gap = intervalGap(
                  dgNum.val - dgNum.halfUlp,
                  dgNum.val + dgNum.halfUlp,
                  calc - calcUlp,
                  calc + calcUlp,
                );
                if (gap < bestGap) {
                  bestGap = gap;
                  bestCalc = calc;
                  bestScale = sc;
                }
              }
            }

            const effectiveJoule = isJoule && Math.abs(dgNum.val) > 250;
            const signFlipCalc = activeDh.val + tempK * activeDs.val * bestScale;
            const isSignFlip =
              Math.abs(dgNum.val - signFlipCalc) <=
                Math.max(effectiveJoule ? 1500 : 1.8, 0.1 * Math.abs(dgNum.val)) &&
              Math.abs(tempK * activeDs.val * bestScale) > (effectiveJoule ? 2000 : 2.0);
            const oppositeSign =
              Math.sign(dgNum.val) !== Math.sign(bestCalc) &&
              Math.abs(dgNum.val) > (effectiveJoule ? 1500 : 1.5) &&
              Math.abs(bestCalc) > (effectiveJoule ? 2500 : 2.5);
            const absTol = effectiveJoule ? 4500 : isKcal ? 1.5 : 4.5;
            const relTol = 0.25 * Math.max(Math.abs(dgNum.val), Math.abs(bestCalc));

            if (bestGap > Math.max(absTol, relTol) || (isSignFlip && bestGap > (effectiveJoule ? 3000 : 3.5)) || oppositeSign) {
              const key = `gibbs:${tempK.toFixed(1)}:${dgNum.raw}:${activeDh.raw}:${activeDs.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                const unitStr = effectiveJoule ? "J/mol" : isKcal ? "kcal/mol" : "kJ/mol";
                const dsUnitStr = bestScale === 1 ? `${unitStr}/K` : isKcal ? "cal/(mol·K)" : "J/(mol·K)";
                findings.push({
                  id: `chem-gibbs-${findings.length + 1}`,
                  detector: "chem_gibbs_vant_hoff",
                  label: isSignFlip
                    ? "Gibbs free energy uses ΔH° + TΔS° instead of ΔH° − TΔS°"
                    : "Gibbs free energy contradicts ΔG° = ΔH° − TΔS°",
                  severity:
                    isSignFlip ||
                    oppositeSign ||
                    bestGap > Math.max(absTol * 2.5, 0.4 * Math.max(Math.abs(dgNum.val), Math.abs(bestCalc)))
                      ? "CRITICAL"
                      : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `T = ${tempK.toFixed(2)} K, ΔG° = ${dgNum.raw} ${unitStr} (ΔH° = ${activeDh.raw}, ΔS° = ${activeDs.raw})`,
                  computed: `ΔH° − T·ΔS° = ${bestCalc.toFixed(2)} ${unitStr} (using ΔS° in ${dsUnitStr})`,
                  explanation: `By the Gibbs-Helmholtz identity ΔG° = ΔH° − T·ΔS°, substituting T = ${tempK.toFixed(2)} K, ΔH° = ${activeDh.raw}, and ΔS° = ${activeDs.raw} yields ${bestCalc.toFixed(2)} ${unitStr}, contradicting reported ΔG° = ${dgNum.raw} ${unitStr} by ${bestGap.toFixed(2)} ${unitStr} across both J and kJ entropy unit conventions.`,
                  assumption:
                    "Applies when ΔG°, ΔH°, and ΔS° belong to the same equilibrium state and temperature row in standard thermodynamic units.",
                  proof: !effectiveJoule && !isKcal && bestScale !== 1
                    ? buildVerifiedProof("gibbsFreeEnergy", [activeDh.val, tempK, activeDs.val], dgNum.raw)
                    : undefined,
                });
              }
            }
          }
        }

        if (dgCol.lnkIdx >= 0) {
          const lnkNum = parseLeadingNum(row[dgCol.lnkIdx] ?? "");
          if (lnkNum !== null) {
            const effectiveJoule = isJoule && Math.abs(dgNum.val) > 250;
            const R = effectiveJoule ? 8.314462618 : isKcal ? GAS_CONSTANT_KCAL : GAS_CONSTANT_KJ;
            const calcDg = -R * tempK * lnkNum.val;
            const calcUlp = R * tempK * lnkNum.halfUlp;
            const gap = intervalGap(
              dgNum.val - dgNum.halfUlp,
              dgNum.val + dgNum.halfUlp,
              calcDg - calcUlp,
              calcDg + calcUlp,
            );
            const absTol = effectiveJoule ? 2000 : isKcal ? 0.7 : 2.0;
            const relTol = 0.16 * Math.max(Math.abs(dgNum.val), Math.abs(calcDg));
            if (gap > Math.max(absTol, relTol)) {
              const key = `vanthoff:${tempK.toFixed(1)}:${dgNum.raw}:${lnkNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                const unitStr = effectiveJoule ? "J/mol" : isKcal ? "kcal/mol" : "kJ/mol";
                findings.push({
                  id: `chem-vanthoff-${findings.length + 1}`,
                  detector: "chem_gibbs_vant_hoff",
                  label: "Gibbs free energy contradicts ΔG° = −RT ln(K)",
                  severity: Math.sign(dgNum.val) !== Math.sign(calcDg) && Math.abs(calcDg) > absTol ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `T = ${tempK.toFixed(2)} K, ln(K) = ${lnkNum.raw}, ΔG° = ${dgNum.raw} ${unitStr}`,
                  computed: `−RT·ln(K) = ${calcDg.toFixed(2)} ${unitStr}`,
                  explanation: `From ΔG° = −R·T·ln(K) at T = ${tempK.toFixed(2)} K with ln(K) = ${lnkNum.raw}, the exact free energy is ${calcDg.toFixed(2)} ${unitStr}, contradicting reported ΔG° = ${dgNum.raw} ${unitStr}.`,
                  assumption:
                    "Applies when the printed ln(K) column is the natural logarithm of the equilibrium constant used to compute ΔG°.",
                });
              }
            }
          }
        }
      }
    }
  }

  return findings;
}

function detectPoreVolumeUnitToCm3G(header: string): number | null {
  const h = header.toLowerCase();
  if (/\bstp\b/.test(h)) return null;
  if (/\bmm\s*(?:3|³)\s*(?:\/|\s*g|\s*·)/.test(h)) return 0.001;
  if (/\b(?:cm\s*(?:3|³)|ml)\s*(?:\/|\s*g|\s*·)/.test(h)) return 1;
  return 1;
}

function detectDiameterUnitToNm(header: string): number | null {
  const h = header.toLowerCase();
  if (/\b(?:å|angstrom)\b/.test(h) || /\(\s*[åa]\s*\)/i.test(header)) return 0.1;
  if (/\b(?:μm|µm|um)\b/.test(h)) return 1000;
  if (/\bnm\b/.test(h)) return 1;
  return null;
}

export function scanChemBetPorosity(
  text: string,
  preNorm?: string,
  preTables?: ParsedTable[],
): AdvancedFinding[] {
  const norm = preNorm ?? normalizeText(text);
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = preTables ?? (norm.includes("\t") ? parseTabTables(norm) : []);

  const sBetRe = /(?:^|[\s(|])(?:S\s*[_-]?\s*BET|SBET|BET\s+(?:specific\s+)?surface\s+area|specific\s+surface\s+area|surface\s+area)(?:\s|$|\(|\[|m2|m²)/i;
  const sMicroRe = /(?:^|[\s(|])(?:S\s*[_-]?\s*mic(?:ro)?|Smic(?:ro)?|micropor(?:e|ous)\s+(?:surface\s+)?area)/i;
  const sExtRe = /(?:^|[\s(|])(?:S\s*[_-]?\s*ext(?:ernal)?|Sext|external\s+(?:surface\s+)?area)/i;
  const vTotalRe = /(?:^|[\s(|])(?:V\s*[_-]?\s*(?:tot(?:al)?|t|p)\b|Vtot(?:al)?|total\s+pore\s+vol(?:ume)?|pore\s+volume)(?!\s*(?:micro|meso|macro|fraction|%))/i;
  const vMicroRe = /(?:^|[\s(|])(?:V\s*[_-]?\s*mic(?:ro)?|Vmic(?:ro)?|micropor(?:e|ous)\s+vol(?:ume)?)(?!\s*(?:fraction|%|\(\s*%\s*\)))/i;
  const vMesoRe = /(?:^|[\s(|])(?:V\s*[_-]?\s*mes(?:o)?|Vmes(?:o)?|mesopor(?:e|ous)\s+vol(?:ume)?)(?!\s*(?:fraction|%|\(\s*%\s*\)))/i;
  const dExplicit4VSRe = /(?:4\s*V\s*\/\s*(?:S|A)|average\s+pore\s+diameter\s*\(\s*4V|BET\s+(?:average\s+)?pore\s+(?:diameter|size|width))/i;
  const dAnyRe = /(?:^|[\s(|])(?:D\s*[_-]?\s*(?:av(?:g|erage)?|p|mean|pore)\b|average\s+pore\s+(?:diameter|size|width)|pore\s+(?:diameter|size|width))/i;
  const nonBetDiamRe = /\b(?:bjh|dft|nldft|qsdft|hk|sf|horvath|saito|desorption|adsorption\s+branch|peak|mode|median|radius|radii|r\s*[_-]?p|barrett|macropore|micropore\s+(?:diameter|size|width))\b/i;

  for (const tbl of tables) {
    const leafs = tbl.leafHeaders;
    const hdrs = tbl.mergedHeaders;
    const sBetIdx = leafs.findIndex((h) => sBetRe.test(h) && !sMicroRe.test(h) && !sExtRe.test(h) && !/%/.test(h));
    const sMicroIdx = leafs.findIndex((h) => sMicroRe.test(h) && !/%/.test(h) && !/\b(?:co2|dr|dubinin|hk|dft)\b/i.test(h));
    const sExtIdx = leafs.findIndex((h) => sExtRe.test(h) && !/%/.test(h));
    const vTotalIdx = leafs.findIndex(
      (h) => vTotalRe.test(h) && !vMicroRe.test(h) && !vMesoRe.test(h) && !/%/.test(h) && !/\b(?:ratio|fraction|bjh|dft)\b/i.test(h),
    );
    const vMicroIdx = leafs.findIndex((h) => vMicroRe.test(h) && !/%/.test(h) && !/\b(?:ratio|fraction|co2)\b/i.test(h));
    const vMesoIdx = leafs.findIndex((h) => vMesoRe.test(h) && !/%/.test(h) && !/\b(?:ratio|fraction)\b/i.test(h));
    const d4vsIdx = hdrs.findIndex((h) => dExplicit4VSRe.test(h) && !nonBetDiamRe.test(h) && !/%/.test(h));
    const dAnyIdx = d4vsIdx >= 0 ? d4vsIdx : hdrs.findIndex((h) => dAnyRe.test(h) && !/%/.test(h));

    if (sBetIdx < 0 && vTotalIdx < 0) continue;

    const vTotScale = vTotalIdx >= 0 ? detectPoreVolumeUnitToCm3G(hdrs[vTotalIdx] ?? "") : null;
    const vMicScale = vMicroIdx >= 0 ? detectPoreVolumeUnitToCm3G(hdrs[vMicroIdx] ?? "") : null;
    const vMesScale = vMesoIdx >= 0 ? detectPoreVolumeUnitToCm3G(hdrs[vMesoIdx] ?? "") : null;
    const dUnitScale = d4vsIdx >= 0 ? detectDiameterUnitToNm(hdrs[d4vsIdx] ?? "") : null;
    const dAnyUnitScale = dAnyIdx >= 0 ? detectDiameterUnitToNm(hdrs[dAnyIdx] ?? "") : null;

    for (const row of tbl.rows) {
      const sample = (row[0] ?? "").trim();
      if (SUMMARY_OR_DELTA_ROW_RE.test(sample)) continue;
      if (/%/.test(sample) && /\b(?:change|increase|decrease|reduction|loss|gain|diff)\b/i.test(sample)) continue;

      const sBet = sBetIdx >= 0 ? parseLeadingNum(row[sBetIdx] ?? "") : null;
      const sMic = sMicroIdx >= 0 ? parseLeadingNum(row[sMicroIdx] ?? "") : null;
      const sExt = sExtIdx >= 0 ? parseLeadingNum(row[sExtIdx] ?? "") : null;
      const vTot = vTotalIdx >= 0 ? parseLeadingNum(row[vTotalIdx] ?? "") : null;
      const vMic = vMicroIdx >= 0 ? parseLeadingNum(row[vMicroIdx] ?? "") : null;
      const vMes = vMesoIdx >= 0 ? parseLeadingNum(row[vMesoIdx] ?? "") : null;
      const dAvg = d4vsIdx >= 0 ? parseLeadingNum(row[d4vsIdx] ?? "") : null;

      if (vTot && vMic && vTotScale !== null && vMicScale !== null && vTot.val > 0 && vMic.val > 0) {
        const vt = vTot.val * vTotScale;
        const vm = vMic.val * vMicScale;
        if (vt < 5 && vm < 5 && vm > vt * 1.15 + 0.015) {
          const key = `vmic>vtot:${sample}:${vMic.raw}:${vTot.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `chem-bet-vmic-${findings.length + 1}`,
              detector: "chem_bet_porosity",
              label: "Micropore volume exceeds total pore volume (V_micro > V_total)",
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${sample || "Row"}: V_micro = ${vMic.raw}, V_total = ${vTot.raw}`,
              computed: `V_micro / V_total = ${(vm / vt).toFixed(2)} (must be ≤ 1.0)`,
              explanation: `Micropore volume (${vm.toFixed(4)} cm³/g) is strictly a subset of total pore volume (${vt.toFixed(4)} cm³/g) and cannot exceed V_total.`,
              assumption:
                "Applies when V_micro and V_total are measured in the same volume-per-mass units on the same isotherm.",
            });
          }
        }
      }

      if (vTot && vMes && vTotScale !== null && vMesScale !== null && vTot.val > 0 && vMes.val > 0) {
        const vt = vTot.val * vTotScale;
        const vme = vMes.val * vMesScale;
        if (vt < 5 && vme < 5 && vme > vt * 1.15 + 0.015) {
          const key = `vmes>vtot:${sample}:${vMes.raw}:${vTot.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `chem-bet-vmes-${findings.length + 1}`,
              detector: "chem_bet_porosity",
              label: "Mesopore volume exceeds total pore volume (V_meso > V_total)",
              severity: "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${sample || "Row"}: V_meso = ${vMes.raw}, V_total = ${vTot.raw}`,
              computed: `V_meso / V_total = ${(vme / vt).toFixed(2)} (must be ≤ 1.0)`,
              explanation: `Mesopore volume (${vme.toFixed(4)} cm³/g) exceeds reported total pore volume (${vt.toFixed(4)} cm³/g), violating part-whole porosity closure.`,
              assumption:
                "Applies when V_meso and V_total share consistent units (cm³/g) and refer to the same sample.",
            });
          }
        }
      }

      if (sBet && sMic && sBet.val > 1 && sMic.val > 0) {
        if (sMic.val > sBet.val * 1.2 + 5) {
          const key = `smic>sbet:${sample}:${sMic.raw}:${sBet.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `chem-bet-smic-${findings.length + 1}`,
              detector: "chem_bet_porosity",
              label: "Micropore surface area exceeds total BET surface area (S_micro > S_BET)",
              severity: "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${sample || "Row"}: S_micro = ${sMic.raw}, S_BET = ${sBet.raw}`,
              computed: `S_micro / S_BET = ${(sMic.val / sBet.val).toFixed(2)} (must be ≤ 1.0)`,
              explanation: `Reported t-plot/micropore surface area (${sMic.raw} m²/g) exceeds total BET surface area (${sBet.raw} m²/g) by more than 20%.`,
              assumption:
                "Applies when S_micro is a t-plot partition of S_BET (S_BET = S_micro + S_ext) rather than an independent CO2/DR surface area.",
            });
          }
        }
      }

      if (sBet && sExt && sBet.val > 1 && sExt.val > 0) {
        const rawMicCell = sMicroIdx >= 0 ? (row[sMicroIdx] ?? "").trim() : "";
        const sMicroSuppressed =
          sMicroIdx >= 0 &&
          (sMic !== null
            ? sMic.val <= 0
            : /^(?:|[-–—−]+|n\/?[ad]\.?|n\.?[ad]\.?|b\.?d\.?l\.?|below\s+detection|undetect\w*|nil|none)$/i.test(
                rawMicCell,
              ));
        const dAnyVal = dAnyIdx >= 0 ? parseLeadingNum(row[dAnyIdx] ?? "") : null;
        const dAnyNm =
          dAnyVal && dAnyVal.val > 0 && dAnyUnitScale !== null
            ? dAnyVal.val * dAnyUnitScale
            : vTot && vTotScale !== null && vTot.val > 0
              ? computeCylindricalPoreDiameterNm(vTot.val * vTotScale, sBet.val)
              : null;
        const isTPlotNegInterceptArtifact =
          sMicroSuppressed &&
          sBet.val < 100 &&
          sExt.val <= sBet.val * 1.5 &&
          (dAnyNm === null || dAnyNm > 5);
        if (sExt.val > sBet.val * 1.15 + 5 && !isTPlotNegInterceptArtifact) {
          const key = `sext>sbet:${sample}:${sExt.raw}:${sBet.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `chem-bet-sext-${findings.length + 1}`,
              detector: "chem_bet_porosity",
              label: "External surface area exceeds total BET surface area (S_ext > S_BET)",
              severity: "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${sample || "Row"}: S_ext = ${sExt.raw}, S_BET = ${sBet.raw}`,
              computed: `S_ext / S_BET = ${(sExt.val / sBet.val).toFixed(2)} (must be ≤ 1.0)`,
              explanation: `External surface area (${sExt.raw} m²/g) cannot exceed total BET surface area (${sBet.raw} m²/g).`,
              assumption:
                "Applies when S_ext and S_BET are both reported in m²/g from the same N2 physisorption analysis.",
            });
          }
        }
      }

      if (
        sBet &&
        vTot &&
        dAvg &&
        vTotScale !== null &&
        sBet.val > 1 &&
        vTot.val > 0 &&
        dAvg.val > 0 &&
        dUnitScale !== null
      ) {
        const vt = vTot.val * vTotScale;
        const dNm = dAvg.val * dUnitScale;
        const dCalc4 = computeCylindricalPoreDiameterNm(vt, sBet.val);
        const dCalc2 = dCalc4 / 2;
        if (Number.isFinite(dCalc4) && dCalc4 > 0 && vt < 10) {
          const mismatch =
            Math.abs(dNm - dCalc4) > Math.max(0.6, 0.22 * dCalc4) &&
            Math.abs(dNm - dCalc2) > Math.max(0.6, 0.22 * dCalc2);
          if (mismatch && !/\b(?:bjh|dft|nldft|qsdft|hk|desorption)\b/i.test(tbl.caption)) {
            const key = `bet-4vs:${sample}:${sBet.raw}:${vTot.raw}:${dAvg.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `chem-bet-4vs-${findings.length + 1}`,
                detector: "chem_bet_porosity",
                label: "BET average pore diameter contradicts 4V_total / S_BET geometry",
                severity: "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${sample || "Row"}: S_BET = ${sBet.raw} m²/g, V_total = ${vTot.raw} cm³/g, D_avg = ${dAvg.raw}`,
                computed: `4000·V/S = ${dCalc4.toFixed(2)} nm (slit/radius 2000·V/S = ${dCalc2.toFixed(2)} nm)`,
                explanation: `Under cylindrical pore geometry (Rouquerol/Thommes IUPAC), d_avg = 4000·V_total / S_BET = ${dCalc4.toFixed(2)} nm (or ${dCalc2.toFixed(2)} nm for slit/radius convention), contradicting reported D_avg = ${dNm.toFixed(2)} nm.`,
                assumption:
                  "Applies to explicitly designated BET / 4V/S average pore diameter columns (excludes BJH/DFT/HK pore widths).",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

export function scanChemAdsorptionIsotherm(
  text: string,
  preNorm?: string,
  preTables?: ParsedTable[],
): AdvancedFinding[] {
  const norm = preNorm ?? normalizeText(text);
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = preTables ?? (norm.includes("\t") ? parseTabTables(norm) : []);

  const k2LeafRe = /(?:^|[\s(|])k\s*[_-]?\s*2\b/i;
  const qeLeafRe = /(?:^|[\s(|])q\s*[_-]?\s*(?:e(?:,?\s*cal(?:c)?)?|eq)\b/i;
  const hLeafRe = /(?:^|[\s(|])(?:h\s*\(\s*(?:mg|g|mmol|μmol|µmol)|h\s*[_-]?\s*0\b|initial\s+(?:ad)?sorption\s+rate)/i;
  const rlLeafRe = /^(?:R\s*[_-]?\s*L(?:\s*\([^)]*\))?)$/i;
  const klLeafRe = /(?:^|[\s(|])(?:K\s*[_-]?\s*L\b|b\s*\(\s*L\s*\/\s*mg)/i;
  const c0LeafRe = /(?:^|[\s(|])(?:C\s*[_-]?\s*(?:0|i|init)\b|initial\s+conc(?:entration)?)/i;
  const ceLeafRe = /(?:^|[\s(|])(?:C\s*[_-]?\s*(?:e|eq|f)\b|(?:equilibrium|final)\s+conc(?:entration)?)/i;
  const explicitRemLeafRe = /(?:^|[\s(|])(?:removal\s*(?:efficiency|rate|percentage)?\s*\(\s*%\s*\)|%\s*removal)/i;
  const shortRLeafRe = /^R\s*\(\s*%\s*\)$/i;

  for (const tbl of tables) {
    const hdrs = tbl.mergedHeaders;
    const leafs = tbl.leafHeaders;
    const supers = tbl.superHeaders;
    const tableCtx = `${tbl.caption} ${hdrs.join(" ")}`;
    const isPsoTable = /\b(?:pseudo[- ]?second|pso|kinetic)\b/i.test(tableCtx);
    const isLangmuirTable = /\b(?:langmuir|isotherm|adsorption)\b/i.test(tableCtx);
    const isAnalyticalRecoveryTable = /\b(?:recovery|spiked|spike|accuracy|precision|rsd|lod|loq|s\+std|standard\s+addition)\b/i.test(tableCtx);

    if (isPsoTable) {
      const k2Cols: number[] = [];
      const qeCols: number[] = [];
      const hCols: number[] = [];
      for (let c = 0; c < leafs.length; c++) {
        const lf = leafs[c] ?? "";
        if (k2LeafRe.test(lf) && !/r\s*2|r²/i.test(lf)) k2Cols.push(c);
        if (qeLeafRe.test(lf) && !/\bexp\b/i.test(lf)) qeCols.push(c);
        if (hLeafRe.test(lf) && !/ΔH|∆H|enthalpy|hour/i.test(lf)) hCols.push(c);
      }

      for (const k2Idx of k2Cols) {
        const k2Sup = supers[k2Idx] ?? "";
        const hIdx = hCols.find(
          (hc) =>
            (k2Sup !== "" && (supers[hc] ?? "") === k2Sup) ||
            (k2Cols.length === 1 && hCols.length === 1 && Math.abs(hc - k2Idx) <= 3),
        );
        if (hIdx === undefined) continue;

        const sameSupQe = qeCols.filter((qc) => k2Sup !== "" && (supers[qc] ?? "") === k2Sup);
        const qeIdx =
          sameSupQe.length === 1
            ? sameSupQe[0]
            : qeCols
                .filter((qc) => Math.abs(qc - k2Idx) <= 2)
                .toSorted((a, b) => Math.abs(a - k2Idx) - Math.abs(b - k2Idx))[0];
        if (qeIdx === undefined) continue;

        const k2Hdr = hdrs[k2Idx] ?? "";
        const hHdr = hdrs[hIdx] ?? "";
        const timeUnitMismatch =
          (/\bmin\b/i.test(k2Hdr) && /\b(?:h|hr|hour|s|sec)\b/i.test(hHdr) && !/\bmin\b/i.test(hHdr)) ||
          (/\b(?:h|hr|hour)\b/i.test(k2Hdr) && /\bmin\b/i.test(hHdr) && !/\b(?:h|hr|hour)\b/i.test(hHdr));
        if (timeUnitMismatch) continue;

        const k2Scale = /\b10\s*\^?\s*-3\b|\b×\s*10-3/.test(k2Hdr)
          ? 1e-3
          : /\b10\s*\^?\s*-4\b/.test(k2Hdr)
            ? 1e-4
            : 1;

        for (const row of tbl.rows) {
          const rowLbl = (row[0] ?? "").trim();
          if (SUMMARY_OR_DELTA_ROW_RE.test(rowLbl)) continue;
          const k2Num = parseLeadingNum(row[k2Idx] ?? "");
          const qeNum = parseLeadingNum(row[qeIdx] ?? "");
          const hNum = parseLeadingNum(row[hIdx] ?? "");
          if (!k2Num || !qeNum || !hNum) continue;
          if (!(k2Num.val > 0 && qeNum.val > 0 && hNum.val > 0)) continue;
          const k2 = k2Num.val * k2Scale;
          const calcH = computePsoInitialRate(k2, qeNum.val);
          const calcLo = computePsoInitialRate(
            Math.max(0, (k2Num.val - k2Num.halfUlp) * k2Scale),
            Math.max(0, qeNum.val - qeNum.halfUlp),
          );
          const calcHi = computePsoInitialRate(
            (k2Num.val + k2Num.halfUlp) * k2Scale,
            qeNum.val + qeNum.halfUlp,
          );
          const gap = intervalGap(
            hNum.val - hNum.halfUlp,
            hNum.val + hNum.halfUlp,
            calcLo,
            calcHi,
          );
          const relErr = gap / Math.max(hNum.val, calcH, 1e-12);
          const isUnitFactor =
            Math.abs(calcH / hNum.val - 60) < 4 ||
            Math.abs(hNum.val / calcH - 60) < 4 ||
            Math.abs(calcH / hNum.val - 1000) < 60 ||
            Math.abs(hNum.val / calcH - 1000) < 60;
          if (relErr > 0.15 && gap > 0.02 && !isUnitFactor) {
            const key = `pso-h:${k2Num.raw}:${qeNum.raw}:${hNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `chem-pso-h-${findings.length + 1}`,
                detector: "chem_adsorption_isotherm",
                label: "Pseudo-second-order initial rate contradicts h = k₂·q_e²",
                severity: relErr > 0.4 ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `k₂ = ${k2Num.raw}, q_e = ${qeNum.raw}, h = ${hNum.raw}`,
                computed: `k₂ · q_e² = ${calcH.toPrecision(4)}`,
                explanation: `Under Ho & McKay's pseudo-second-order kinetic model, the initial sorption rate is algebraically h = k₂·q_e² = ${calcH.toPrecision(4)}, contradicting reported h = ${hNum.raw} (${(relErr * 100).toFixed(1)}% discrepancy outside rounding bounds).`,
                assumption:
                  "Applies when k₂, q_e, and h share consistent mass and time units from the same pseudo-second-order fit.",
              });
            }
          }
        }
      }
    }

    if (isLangmuirTable) {
      const rlIdx = leafs.findIndex((lf) => rlLeafRe.test(lf.trim()));
      const klIdx = leafs.findIndex((lf) => klLeafRe.test(lf));
      const c0Idx = leafs.findIndex((lf) => c0LeafRe.test(lf));

      if (rlIdx >= 0) {
        const expectedLen = tbl.headerRows[tbl.headerRows.length - 1]?.length ?? hdrs.length;
        for (const row of tbl.rows) {
          const rowLbl = (row[0] ?? "").trim();
          if (SUMMARY_OR_DELTA_ROW_RE.test(rowLbl) || NON_LANGMUIR_MODEL_ROW_RE.test(rowLbl)) continue;
          if (Math.abs(row.length - expectedLen) > 1) continue;
          const rlCell = (row[rlIdx] ?? "").trim();
          const rlNum = parseLeadingNum(rlCell);
          const klNum = klIdx >= 0 ? parseLeadingNum(row[klIdx] ?? "") : null;
          const c0Num = c0Idx >= 0 && c0Idx !== rlIdx ? parseLeadingNum(row[c0Idx] ?? "") : null;

          if (rlNum && (rlNum.val > 1.005 || rlNum.val < -0.001) && (!klNum || klNum.val > 0)) {
            if (!/\b(?:unfavorable|irreversible|linear|criterion|range)\b/i.test(row.join(" "))) {
              const key = `rl-bound:${rlNum.raw}:${klNum?.raw ?? ""}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `chem-rl-bound-${findings.length + 1}`,
                  detector: "chem_adsorption_isotherm",
                  label: "Langmuir separation factor R_L outside mathematically possible (0, 1) bounds",
                  severity: "CRITICAL",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `R_L = ${rlNum.raw}${klNum ? `, K_L = ${klNum.raw}` : ""}`,
                  computed: "0 < R_L = 1 / (1 + K_L·C₀) < 1 for K_L > 0, C₀ > 0",
                  explanation: `For positive Langmuir constant K_L and initial concentration C₀, R_L = 1/(1 + K_L·C₀) must strictly satisfy 0 < R_L < 1; reported R_L = ${rlNum.raw} is mathematically impossible.`,
                  assumption:
                    "Applies to dimensionless Langmuir separation factors computed with positive K_L and C₀.",
                });
              }
            }
          } else if (
            rlNum &&
            klNum &&
            c0Num &&
            klNum.val > 0 &&
            c0Num.val > 0 &&
            rlNum.val > 0 &&
            rlNum.val <= 1
          ) {
            const cands = [
              computeLangmuirRL(klNum.val, c0Num.val),
              computeLangmuirRL(klNum.val, c0Num.val / 1000),
              computeLangmuirRL(klNum.val, c0Num.val * 1000),
            ];
            const bestCalc = cands.reduce((a, b) =>
              Math.abs(b - rlNum.val) < Math.abs(a - rlNum.val) ? b : a,
            );
            const lo = computeLangmuirRL(klNum.val + klNum.halfUlp, c0Num.val + c0Num.halfUlp);
            const hi = computeLangmuirRL(
              Math.max(1e-12, klNum.val - klNum.halfUlp),
              Math.max(1e-12, c0Num.val - c0Num.halfUlp),
            );
            const directGap = intervalGap(rlNum.val - rlNum.halfUlp, rlNum.val + rlNum.halfUlp, lo, hi);
            const minGap = Math.min(directGap, Math.abs(bestCalc - rlNum.val));
            if (minGap > Math.max(0.05, 0.2 * Math.max(rlNum.val, bestCalc))) {
              const key = `rl-replay:${klNum.raw}:${c0Num.raw}:${rlNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `chem-rl-replay-${findings.length + 1}`,
                  detector: "chem_adsorption_isotherm",
                  label: "Langmuir separation factor contradicts R_L = 1 / (1 + K_L·C₀)",
                  severity: "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `K_L = ${klNum.raw}, C₀ = ${c0Num.raw}, R_L = ${rlNum.raw}`,
                  computed: `1 / (1 + K_L·C₀) = ${computeLangmuirRL(klNum.val, c0Num.val).toFixed(4)}`,
                  explanation: `Evaluating R_L = 1/(1 + K_L·C₀) from K_L = ${klNum.raw} and C₀ = ${c0Num.raw} yields ${computeLangmuirRL(klNum.val, c0Num.val).toFixed(4)}, contradicting reported R_L = ${rlNum.raw} even allowing 1000× concentration unit conversions.`,
                  assumption:
                    "Applies when R_L is evaluated at the printed row's C₀ rather than a different concentration in the series.",
                });
              }
            }
          }
        }
      }
    }

    const c0Idx = leafs.findIndex((lf) => c0LeafRe.test(lf));
    const ceIdx = leafs.findIndex((lf) => ceLeafRe.test(lf));
    const remIdx = leafs.findIndex((lf) => {
      if (/\b(?:q\s*max|q\s*m|q\s*e|capacity|mg\s*\/|mg\s+g|mmol|recovery)\b/i.test(lf)) return false;
      if (explicitRemLeafRe.test(lf)) return true;
      if (shortRLeafRe.test(lf.trim()) && !isAnalyticalRecoveryTable && /\b(?:removal|adsorption|degradation|decolor|sorption)\b/i.test(tableCtx)) {
        return true;
      }
      return false;
    });
    if (remIdx >= 0 && !isAnalyticalRecoveryTable) {
      for (const row of tbl.rows) {
        const rowLbl = (row[0] ?? "").trim();
        if (SUMMARY_OR_DELTA_ROW_RE.test(rowLbl)) continue;
        const remRawCell = (row[remIdx] ?? "").trim();
        if (/\b(?:mg\s*\/|mg\s+g|g\s*\/|mmol|μmol|µmol|ug|μg|µg)\b/i.test(remRawCell)) continue;
        const remNum = parseLeadingNum(remRawCell);
        if (!remNum) continue;
        if (remNum.val > 101.0 || remNum.val < -0.5) {
          if (/\b(?:et\s+al\.?|ref(?:erence)?s?|this\s+work)\b/i.test(hdrs.join(" "))) continue;
          const key = `rem-bound:${remNum.raw}:${rowLbl}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `chem-rem-bound-${findings.length + 1}`,
              detector: "chem_adsorption_isotherm",
              label: "Adsorption removal efficiency exceeds 100%",
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `Removal = ${remNum.raw}%`,
              computed: "0% ≤ R% = 100·(C₀ − C_e)/C₀ ≤ 100%",
              explanation: `Mass conservation forbids removing more than 100% of initial solute (reported ${remNum.raw}%).`,
              assumption:
                "Applies to single-pass solute removal percentage rather than relative enhancement over a control.",
            });
          }
        } else if (c0Idx >= 0 && ceIdx >= 0 && remNum.val >= 0 && remNum.val <= 100) {
          const c0Num = parseLeadingNum(row[c0Idx] ?? "");
          const ceNum = parseLeadingNum(row[ceIdx] ?? "");
          if (c0Num && ceNum && c0Num.val > 0 && ceNum.val >= 0 && ceNum.val <= c0Num.val * 1.05) {
            const calcR = computeAdsorptionRemovalPct(c0Num.val, ceNum.val);
            const rLo = computeAdsorptionRemovalPct(
              c0Num.val + c0Num.halfUlp,
              ceNum.val + ceNum.halfUlp,
            );
            const rHi = computeAdsorptionRemovalPct(
              Math.max(1e-12, c0Num.val - c0Num.halfUlp),
              Math.max(0, ceNum.val - ceNum.halfUlp),
            );
            const gap = intervalGap(
              remNum.val - remNum.halfUlp,
              remNum.val + remNum.halfUlp,
              Math.min(rLo, rHi),
              Math.max(rLo, rHi),
            );
            if (gap > Math.max(3.0, 0.08 * Math.max(remNum.val, calcR))) {
              const key = `rem-replay:${c0Num.raw}:${ceNum.raw}:${remNum.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `chem-rem-replay-${findings.length + 1}`,
                  detector: "chem_adsorption_isotherm",
                  label: "Removal efficiency contradicts 100·(C₀ − C_e) / C₀",
                  severity: "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `C₀ = ${c0Num.raw}, C_e = ${ceNum.raw}, Removal = ${remNum.raw}%`,
                  computed: `100·(C₀ − C_e)/C₀ = ${calcR.toFixed(2)}%`,
                  explanation: `From C₀ = ${c0Num.raw} and C_e = ${ceNum.raw}, mass-balance removal efficiency is ${calcR.toFixed(2)}%, contradicting reported ${remNum.raw}% by ${gap.toFixed(2)} percentage points.`,
                  assumption:
                    "Applies when C₀ and C_e are in identical concentration units for the same batch experiment.",
                });
              }
            }
          }
        }
      }
    }
  }

  const inlineRemRe =
    /\b(?:removal\s+(?:efficiency|rate|percentage)|adsorption\s+efficiency|degradation\s+efficiency)\s+(?:of|was|reached|attained|up\s+to|=)\s*(\d{3}(?:\.\d+)?)\s*%/gi;
  for (const m of norm.matchAll(inlineRemRe)) {
    const val = Number(m[1]);
    if (!Number.isFinite(val) || val <= 101.0 || val > 500) continue;
    const idx = m.index ?? 0;
    const ctx = snippetAt(norm, idx, m[0].length);
    if (
      /\b(?:equivalent|increase|improved|higher|relative|control|recovery|fold|times|more\s+than\s+the)\b/i.test(
        ctx,
      )
    ) {
      continue;
    }
    const key = `inline-rem:${m[1]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `chem-inline-rem-${findings.length + 1}`,
      detector: "chem_adsorption_isotherm",
      label: "Inline removal/degradation efficiency exceeds 100%",
      severity: "CRITICAL",
      excerpt: ctx,
      reported: m[0].trim(),
      computed: "0% ≤ efficiency ≤ 100%",
      explanation: `Reported removal/degradation efficiency of ${m[1]}% exceeds the physical upper bound of 100%.`,
      assumption:
        "Applies to absolute percent solute removal rather than relative percentage improvement over a baseline.",
    });
  }

  return findings;
}

export function scanChemElectrochemistryStorage(
  text: string,
  preNorm?: string,
  preTables?: ParsedTable[],
): AdvancedFinding[] {
  const norm = preNorm ?? normalizeText(text);
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = preTables ?? (norm.includes("\t") ? parseTabTables(norm) : []);

  const eColRe = /(?:^|[\s(|])(?:energy\s+density|specific\s+energy|E\s*\(\s*(?:m|μ|µ)?Wh)/i;
  const pColRe = /(?:^|[\s(|])(?:power\s+density|specific\s+power|P\s*\(\s*(?:k|m|μ|µ)?W)/i;
  const dtColRe = /(?:^|[\s(|])(?:discharge\s+time|Δt|∆t|t\s*[_-]?\s*d\b|time\s*\(\s*s\s*\))/i;
  const capColRe = /(?:^|[\s(|])(?:specific\s+capacitance|capacitance|C\s*[_-]?\s*(?:s|sp|cell|g)\b)\s*\(\s*F\s*(?:\/|\s*g)/i;
  const dvColRe = /(?:^|[\s(|])(?:voltage\s+window|potential\s+window|operating\s+voltage|ΔV|∆V|V\s*\(\s*V\s*\))/i;
  const zMagColRe = /(?:^|[\s(|])(?:\|Z\||Z\s*[_-]?\s*(?:mod|mag|tot)\b|impedance\s+modulus)/i;
  const zReColRe = /(?:^|[\s(|])(?:Z['′](?=\s|$|\(|\[|\|)|Z\s*[_-]?\s*re\b|real\s+impedance)/i;
  const zImColRe = /(?:^|[\s(|])(?:-?Z(?:''|″|′′)(?=\s|$|\(|\[|\|)|Z\s*[_-]?\s*im\b|imaginary\s+impedance)/i;

  for (const tbl of tables) {
    const hdrs = tbl.mergedHeaders;
    const leafs = tbl.leafHeaders;
    const eIdx = leafs.findIndex((h) => eColRe.test(h));
    const pIdx = leafs.findIndex((h) => pColRe.test(h));
    const dtIdx = leafs.findIndex((h) => dtColRe.test(h));
    const capIdx = leafs.findIndex((h) => capColRe.test(h));
    const dvIdx = leafs.findIndex((h) => dvColRe.test(h));

    if (eIdx >= 0 && pIdx >= 0 && dtIdx >= 0) {
      const eHdr = (hdrs[eIdx] ?? "").toLowerCase();
      const pHdr = (hdrs[pIdx] ?? "").toLowerCase();
      const dtHdr = (hdrs[dtIdx] ?? "").toLowerCase();
      const eToWh = /\bmwh\b/.test(eHdr) ? 1e-3 : /\b(?:uwh|μwh|µwh)\b/.test(eHdr) ? 1e-6 : 1;
      const pToW = /\bkw\b/.test(pHdr) ? 1e3 : /\bmw\b/.test(pHdr) ? 1e-3 : /\b(?:uw|μw|µw)\b/.test(pHdr) ? 1e-6 : 1;
      const dtToSec = /\bmin\b/.test(dtHdr) ? 60 : /\b(?:h|hr|hour)\b/.test(dtHdr) ? 3600 : 1;
      const sameBasis =
        /\bkg\b/.test(eHdr) === /\bkg\b/.test(pHdr) &&
        /\bcm\b/.test(eHdr) === /\bcm\b/.test(pHdr) &&
        /\bl\b/.test(eHdr) === /\bl\b/.test(pHdr);

      if (sameBasis) {
        for (const row of tbl.rows) {
          if (SUMMARY_OR_DELTA_ROW_RE.test((row[0] ?? "").trim())) continue;
          const eNum = parseLeadingNum(row[eIdx] ?? "");
          const pNum = parseLeadingNum(row[pIdx] ?? "");
          const dtNum = parseLeadingNum(row[dtIdx] ?? "");
          if (!eNum || !pNum || !dtNum) continue;
          if (!(eNum.val > 0 && pNum.val > 0 && dtNum.val > 0)) continue;
          const eVal = eNum.val * eToWh;
          const pVal = pNum.val * pToW;
          const dtVal = dtNum.val * dtToSec;
          const calcP = computeSupercapPowerWKg(eVal, dtVal);
          const pLo = computeSupercapPowerWKg(
            Math.max(0, (eNum.val - eNum.halfUlp) * eToWh),
            (dtNum.val + dtNum.halfUlp) * dtToSec,
          );
          const pHi = computeSupercapPowerWKg(
            (eNum.val + eNum.halfUlp) * eToWh,
            Math.max(1e-9, (dtNum.val - dtNum.halfUlp) * dtToSec),
          );
          const gap = intervalGap(
            (pNum.val - pNum.halfUlp) * pToW,
            (pNum.val + pNum.halfUlp) * pToW,
            pLo,
            pHi,
          );
          const relErr = gap / Math.max(pVal, calcP, 1e-12);
          if (relErr > 0.25) {
            const key = `echem-p:${eNum.raw}:${pNum.raw}:${dtNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `chem-echem-p-${findings.length + 1}`,
                detector: "chem_electrochemistry_storage",
                label: "Supercapacitor power density contradicts P = 3600·E / Δt",
                severity: relErr > 0.45 ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `E = ${eNum.raw}, Δt = ${dtNum.raw}, P = ${pNum.raw}`,
                computed: `P = 3600·E/Δt = ${(calcP / pToW).toFixed(2)} (in table P units)`,
                explanation: `By conservation of energy (Conway/Simon), average power density is identically P = 3600·E/Δt = ${(calcP / pToW).toFixed(2)}, contradicting reported P = ${pNum.raw} by ${(relErr * 100).toFixed(1)}%.`,
                assumption:
                  "Applies when E, P, and discharge time Δt are reported for the same galvanostatic discharge rate on matching mass/area/volume basis.",
              });
            }
          }
        }
      }
    }

    if (eIdx >= 0 && capIdx >= 0 && dvIdx >= 0) {
      const eHdr = (hdrs[eIdx] ?? "").toLowerCase();
      if (/\bwh\s*(?:\/|\s*kg|\s*·\s*kg)/.test(eHdr) && !/\bmwh\b|\bwh\s*\/\s*l\b|\bwh\s*\/\s*cm/.test(eHdr)) {
        for (const row of tbl.rows) {
          if (SUMMARY_OR_DELTA_ROW_RE.test((row[0] ?? "").trim())) continue;
          const eNum = parseLeadingNum(row[eIdx] ?? "");
          const cNum = parseLeadingNum(row[capIdx] ?? "");
          const vNum = parseLeadingNum(row[dvIdx] ?? "");
          if (!eNum || !cNum || !vNum) continue;
          if (!(eNum.val > 0 && cNum.val > 0 && vNum.val > 0 && vNum.val <= 6)) continue;
          const eCell = computeSupercapEnergyWhKg(cNum.val, vNum.val, false);
          const eSym = computeSupercapEnergyWhKg(cNum.val, vNum.val, true);
          const eHalf = eCell / 2;
          const closest = [eCell, eHalf, eSym].reduce((a, b) =>
            Math.abs(b - eNum.val) < Math.abs(a - eNum.val) ? b : a,
          );
          const ratioMax = eNum.val / eCell;
          const ratioMin = eNum.val / eSym;
          if (ratioMax > 2.2 || ratioMin < 0.4) {
            const key = `echem-e:${cNum.raw}:${vNum.raw}:${eNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              const forgot36 =
                Math.abs(eNum.val / eCell - 3.6) < 0.35 || Math.abs(eNum.val / eSym - 3.6) < 0.35;
              findings.push({
                id: `chem-echem-e-${findings.length + 1}`,
                detector: "chem_electrochemistry_storage",
                label: forgot36
                  ? "Supercapacitor energy density omits 3.6 J/g → Wh/kg conversion factor"
                  : "Supercapacitor energy density contradicts E = (1/2)CΔV²/3.6 bounds",
                severity: forgot36 || ratioMax > 3.2 ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `C = ${cNum.raw} F/g, ΔV = ${vNum.raw} V, E = ${eNum.raw} Wh/kg`,
                computed: `E_cell = ${eCell.toFixed(2)} Wh/kg (symmetric 2-electrode E_sym = ${eSym.toFixed(2)} Wh/kg; closest = ${closest.toFixed(2)})`,
                explanation: `From C = ${cNum.raw} F/g and ΔV = ${vNum.raw} V, standard supercapacitor energy density lies between ${eSym.toFixed(2)} Wh/kg (single-electrode C_s / 8) and ${eCell.toFixed(2)} Wh/kg (cell C / 2), contradicting reported E = ${eNum.raw} Wh/kg.`,
                assumption:
                  "Applies to gravimetric supercapacitor energy density (Wh/kg) from the same current density on matching mass basis.",
              });
            }
          }
        }
      }
    }

    const zMagIdx = leafs.findIndex((h) => zMagColRe.test(h));
    const zReIdx = leafs.findIndex((h) => zReColRe.test(h));
    const zImIdx = leafs.findIndex((h) => zImColRe.test(h));
    if (zMagIdx >= 0 && zReIdx >= 0 && zImIdx >= 0) {
      for (const row of tbl.rows) {
        if (SUMMARY_OR_DELTA_ROW_RE.test((row[0] ?? "").trim())) continue;
        const zm = parseLeadingNum(row[zMagIdx] ?? "");
        const zr = parseLeadingNum(row[zReIdx] ?? "");
        const zi = parseLeadingNum(row[zImIdx] ?? "");
        if (!zm || !zr || !zi || zm.val <= 0) continue;
        const calcZ = computeImpedanceMagnitude(zr.val, zi.val);
        const zLo = computeImpedanceMagnitude(
          Math.max(0, Math.abs(zr.val) - zr.halfUlp),
          Math.max(0, Math.abs(zi.val) - zi.halfUlp),
        );
        const zHi = computeImpedanceMagnitude(
          Math.abs(zr.val) + zr.halfUlp,
          Math.abs(zi.val) + zi.halfUlp,
        );
        const gap = intervalGap(zm.val - zm.halfUlp, zm.val + zm.halfUlp, zLo, zHi);
        if (gap > Math.max(0.1, 0.1 * Math.max(zm.val, calcZ))) {
          const key = `eis-z:${zr.raw}:${zi.raw}:${zm.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `chem-eis-z-${findings.length + 1}`,
              detector: "chem_electrochemistry_storage",
              label: "Nyquist impedance modulus contradicts |Z|² = (Z')² + (Z'')²",
              severity: "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `Z' = ${zr.raw}, Z'' = ${zi.raw}, |Z| = ${zm.raw}`,
              computed: `√((Z')² + (Z'')²) = ${calcZ.toFixed(3)}`,
              explanation: `Complex impedance magnitude satisfies |Z| = √((Z')² + (Z'')²) = ${calcZ.toFixed(3)}, contradicting reported |Z| = ${zm.raw}.`,
              assumption:
                "Applies when |Z|, Z', and Z'' are reported at the same frequency in identical impedance units.",
            });
          }
        }
      }
    }
  }

  const feInlineRe =
    /\b(?:faradaic\s+efficienc(?:y|ies)|FE)\s*(?:of|was|reached|attained|=|:)\s*(\d{3}(?:\.\d+)?)\s*%/gi;
  for (const m of norm.matchAll(feInlineRe)) {
    const val = Number(m[1]);
    if (!Number.isFinite(val) || val <= 108 || val > 500) continue;
    const idx = m.index ?? 0;
    const ctx = snippetAt(norm, idx, m[0].length);
    const isPairedCtx =
      /\b(?:apparent|combined\s+(?:anodic|fe|faradaic)|total\s+faradaic|paired\s+electroly|coupled\s+electroly|dual[- ]?electrode|200\s*%|both\s+electrodes|cathode\s+and\s+anode|anode\s+and\s+cathode|chemical\s+dissolution|spontaneous|sunlight|solar|photo[- ]?electro|H\s*2\s*O\s*2)\b/i.test(
        ctx,
      );
    if (isPairedCtx && val <= 205) continue;
    const key = `fe-over:${m[1]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `chem-fe-over-${findings.length + 1}`,
      detector: "chem_electrochemistry_storage",
      label: "Faradaic efficiency exceeds physical 100% ceiling",
      severity: "CRITICAL",
      excerpt: ctx,
      reported: m[0].trim(),
      computed: "0% ≤ Faradaic efficiency ≤ 100% (single-electrode reaction)",
      explanation: `By Faraday's law of electrolysis (Bard & Faulkner), single-electrode Faradaic efficiency cannot exceed 100%; reported ${m[1]}% exceeds 100% well beyond analytical GC/NMR measurement scatter.`,
      assumption:
        "Applies to single-electrode Faradaic efficiency (excludes paired anodic+cathodic electrolysis cells where combined theoretical FE can reach 200%).",
    });
  }

  const ceInlineRe =
    /\b(?:coulombic\s+efficienc(?:y|ies)|CE)\s*(?:of|was|remained|maintained|reached|retained|=|:)\s*(\d{3}(?:\.\d+)?)\s*%/gi;
  for (const m of norm.matchAll(ceInlineRe)) {
    const val = Number(m[1]);
    if (!Number.isFinite(val) || val <= 115 || val > 500) continue;
    const idx = m.index ?? 0;
    const ctx = snippetAt(norm, idx, m[0].length);
    if (
      /\b(?:first|1st|initial|activation|pre-?lithiat|pre-?sodiat|exceed|over\s+100|above\s+100|greater\s+than\s+100|more\s+than\s+100|shuttl|side\s+reaction|anomalous|apparent|artifact|charge\/discharge|photo[- ]?induced|photo[- ]?assisted|photo[- ]?charg|illuminat|solar|light\s+irradiation|gradually\s+opens)\b/i.test(
        ctx,
      )
    ) {
      continue;
    }
    const key = `ce-over:${m[1]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `chem-ce-over-${findings.length + 1}`,
      detector: "chem_electrochemistry_storage",
      label: "Steady-state Coulombic efficiency grossly exceeds 100%",
      severity: "HIGH",
      excerpt: ctx,
      reported: m[0].trim(),
      computed: "Steady-state Coulombic efficiency ≤ 100%",
      explanation: `Reported Coulombic efficiency of ${m[1]}% grossly exceeds 100% without first-cycle activation, photo-charging, pre-lithiation, or shuttle-effect explanation.`,
      assumption:
        "Applies to steady-state cycling Coulombic efficiency (Q_discharge / Q_charge); excludes explicitly discussed initial activation, photo-assisted charging, or inverted ratios.",
    });
  }

  return findings;
}

const ELEMENT_SYMBOL_RE =
  /^(?:H|He|Li|Be|B|C|N|O|F|Ne|Na|Mg|Al|Si|P|S|Cl|Ar|K|Ca|Sc|Ti|V|Cr|Mn|Fe|Co|Ni|Cu|Zn|Ga|Ge|As|Se|Br|Kr|Rb|Sr|Y|Zr|Nb|Mo|Tc|Ru|Rh|Pd|Ag|Cd|In|Sn|Sb|Te|I|Xe|Cs|Ba|La|Ce|Pr|Nd|Sm|Eu|Gd|Tb|Dy|Ho|Er|Tm|Yb|Lu|Hf|Ta|W|Re|Os|Ir|Pt|Au|Hg|Tl|Pb|Bi)(?:\s*\d+[spdf](?:\s*\d+\/\d+)?)?(?:\s*\(\s*(?:wt\.?\s*%|at\.?\s*%|atomic\s*%|weight\s*%|mass\s*%)\s*\))?$/;

const ELEMENT_FULLNAME_RE =
  /^(?:carbon|nitrogen|oxygen|hydrogen|sulfur|sulphur|phosphorus|silicon|chlorine|fluorine|sodium|potassium|calcium|magnesium|iron|copper|zinc|nickel|cobalt|manganese|titanium|aluminum|aluminium)(?:\s*\(\s*(?:wt\.?\s*%|at\.?\s*%|atomic\s*%|weight\s*%|mass\s*%)\s*\))?$/i;

function baseElementKey(leaf: string): string {
  const m = leaf.trim().match(/^([A-Za-z]+)/);
  return (m?.[1] ?? leaf).toLowerCase();
}

export function scanChemCompositionYieldPh(
  text: string,
  preNorm?: string,
  preTables?: ParsedTable[],
): AdvancedFinding[] {
  const norm = preNorm ?? normalizeText(text);
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = preTables ?? (norm.includes("\t") ? parseTabTables(norm) : []);

  const compTableCue =
    /\b(?:xps|eds|edx|chns|xrf|elemental\s+(?:composition|analysis|content)|atomic\s+(?:%|percent|concentration|fraction)|weight\s+(?:%|percent)|mass\s+(?:%|percent)|wt\.?\s*%|at\.?\s*%)/i;
  const concTableExcludeCue =
    /\b(?:mg\s*\/\s*kg|mg\s*\/\s*l|mg\s+kg-1|mg\s+l-1|μg\s*\/\s*g|µg\s*\/\s*g|ug\s*\/\s*g|μg\s*\/\s*l|µg\s*\/\s*l|ng\s*\/\s*g|ng\s*\/\s*ml|ppm|ppb|ppt|leaching|leachate|heavy\s+metal\s+conc|metal\s+concentration|mg\s*\/\s*g|mg\s+g-1|sequential\s+extraction|tessier|bcr\s+fraction)\b/i;
  const proximateCue = /\b(?:proximate|volatile\s+matter|fixed\s+carbon|ash\s*\(|moisture\s*\(|hhv|lhv|calorific)\b/i;

  for (const tbl of tables) {
    const hdrs = tbl.mergedHeaders;
    const leafs = tbl.leafHeaders;
    const supers = tbl.superHeaders;
    const contextStr = `${tbl.caption} ${hdrs.join(" ")}`;
    if (!compTableCue.test(contextStr)) continue;
    if (concTableExcludeCue.test(contextStr)) continue;
    const hasProximate = proximateCue.test(contextStr);

    const panelMap = new Map<string, { label: string; cols: number[]; elems: Set<string>; explicitUnit: boolean }>();

    for (let c = 1; c < hdrs.length; c++) {
      const h = hdrs[c] ?? "";
      const leaf = (leafs[c] ?? "").trim();
      const sup = (supers[c] ?? "").trim();
      if (/\b(?:ratio|\/|total|sum|yield|bet|area|size|band|gap|energy|temp|time|ph|r2|r²|ash|fc|vm|conc|removal)\b/i.test(leaf)) {
        continue;
      }
      if (hasProximate && /^(?:V|M|A|FC|VM|W)$/i.test(leaf)) continue;
      const isElem = ELEMENT_SYMBOL_RE.test(leaf) || ELEMENT_FULLNAME_RE.test(leaf);
      if (!isElem) continue;

      let kind: "wt%" | "at%" | "plain" = "plain";
      if (/\b(?:wt\.?\s*%|weight\s*%|mass\s*%)/i.test(h)) kind = "wt%";
      else if (/\b(?:at\.?\s*%|atomic\s*%)/i.test(h)) kind = "at%";
      else if (
        !/\b(?:xps|eds|edx|chns|xrf|elemental\s+(?:composition|analysis)|atomic\s+(?:%|percent)|weight\s+(?:%|percent)|wt\.?\s*%|at\.?\s*%)/i.test(
          tbl.caption,
        )
      ) {
        continue;
      }

      const resolvedLabel =
        kind !== "plain" ? kind : /\b(?:at\.?\s*%|atomic\s*%)/i.test(contextStr) ? "at%" : "wt%";
      const elKey = baseElementKey(leaf);
      let mapKey = `${resolvedLabel}|${sup}|0`;
      for (let panelIdx = 0; panelIdx < 32; panelIdx++) {
        const candidate = `${resolvedLabel}|${sup}|${panelIdx}`;
        mapKey = candidate;
        if (!panelMap.get(candidate)?.elems.has(elKey)) break;
      }
      const existing = panelMap.get(mapKey) ?? {
        label: resolvedLabel,
        cols: [],
        elems: new Set<string>(),
        explicitUnit: false,
      };
      existing.cols.push(c);
      existing.elems.add(elKey);
      if (kind !== "plain") existing.explicitUnit = true;
      panelMap.set(mapKey, existing);
    }

    const matrixElems = new Set(["c", "o", "n", "si", "al", "fe", "ti", "s", "p", "carbon", "oxygen", "nitrogen"]);

    for (const grp of panelMap.values()) {
      if (grp.cols.length < 2) continue;
      if (!grp.explicitUnit) {
        const hasMatrix = [...grp.elems].some((e) => matrixElems.has(e));
        if (!hasMatrix) continue;
        if (grp.cols.length === 2 && hdrs.length > 5) continue;
      }
      for (const row of tbl.rows) {
        const sample = (row[0] ?? "").trim();
        if (SUMMARY_OR_DELTA_ROW_RE.test(sample)) continue;
        if (
          ELEMENT_SYMBOL_RE.test(sample) ||
          ELEMENT_FULLNAME_RE.test(sample) ||
          /\b(?:C\s*[-–=]\s*[CHON]|O\s*[-–=]\s*[CH]|N\s*[-–=]\s*[CH]|sp\s*[23]|[A-Z][a-z]?\s*\d[spdf])\b/i.test(
            sample,
          )
        ) {
          continue;
        }
        let sum = 0;
        let sumUlp = 0;
        let count = 0;
        let anyOver100 = false;
        const parts: string[] = [];
        for (const c of grp.cols) {
          const cell = (row[c] ?? "").trim();
          if (!cell || /^(?:[-–—]+|n\.?d\.?|bdl|n\/a)$/i.test(cell)) continue;
          const num = parseLeadingNum(cell);
          if (!num || num.val < 0) continue;
          if (num.val > 100.5) anyOver100 = true;
          sum += num.val;
          sumUlp += num.halfUlp;
          count++;
          const elLbl = (leafs[c] ?? `col${c}`).trim();
          parts.push(`${elLbl}=${num.raw}`);
        }
        if (count >= 2 && (sum - sumUlp > 106.0 || anyOver100) && sum < 400) {
          const key = `elem-row:${grp.label}:${sample}:${sum.toFixed(1)}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `chem-elem-sum-${findings.length + 1}`,
              detector: "chem_composition_yield_ph",
              label: `Elemental ${grp.label} composition row sum exceeds 100%`,
              severity: sum > 112 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${sample || "Sample"} (${grp.label}): ${parts.join(", ")}`,
              computed: `Sum = ${sum.toFixed(2)}% (cannot exceed 100%)`,
              explanation: `Elemental ${grp.label} fractions across constituent elements for ${sample || "this sample"} sum to ${sum.toFixed(2)}%, exceeding the physical 100% mass/atomic closure ceiling beyond rounding tolerance.`,
              assumption:
                "Applies when the elemental columns partition one sample's wt% or at% composition (excluding mixed wt%/at% columns or proximate analysis).",
            });
          }
        }
      }
    }
  }

  const yieldRe =
    /\b(?:isolated\s+yield|reaction\s+yield|synthetic\s+yield|chemical\s+yield|product\s+yield|extraction\s+yield|conversion\s+rate|selectivity)\s*(?:of|was|reached|attained|=|:)\s*(\d{3}(?:\.\d+)?)\s*%/gi;
  for (const m of norm.matchAll(yieldRe)) {
    const val = Number(m[1]);
    if (!Number.isFinite(val) || val <= 102.5 || val > 500) continue;
    const idx = m.index ?? 0;
    const ctx = snippetAt(norm, idx, m[0].length);
    if (/\b(?:relative|quantum|singlet\s+fission|increase|improved|higher|control|compared|recovery|biomass|biogas|methane|ethanol|grain|crop|dry\s+matter|fold|times)\b/i.test(ctx)) {
      continue;
    }
    const key = `yield-over:${m[1]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `chem-yield-over-${findings.length + 1}`,
      detector: "chem_composition_yield_ph",
      label: "Chemical/extraction yield or selectivity exceeds 100%",
      severity: "CRITICAL",
      excerpt: ctx,
      reported: m[0].trim(),
      computed: "0% ≤ yield / selectivity ≤ 100%",
      explanation: `Stoichiometric mass conservation bounds chemical reaction yield, extraction yield, and selectivity at ≤ 100%; reported ${m[1]}% is physically impossible.`,
      assumption:
        "Applies to absolute stoichiometric/gravimetric percentage yield (excludes relative yield vs. control, analytical spike recovery, or singlet-fission quantum yields).",
    });
  }

  const phPohRe =
    /\bpH\s*=\s*(-?\d+(?:\.\d+)?)\b[^.;\n]{0,40}\bpOH\s*=\s*(-?\d+(?:\.\d+)?)\b|\bpOH\s*=\s*(-?\d+(?:\.\d+)?)\b[^.;\n]{0,40}\bpH\s*=\s*(-?\d+(?:\.\d+)?)\b/g;
  for (const m of norm.matchAll(phPohRe)) {
    const phRaw = m[1] ?? m[4];
    const pohRaw = m[2] ?? m[3];
    if (!phRaw || !pohRaw) continue;
    const ph = Number(phRaw);
    const poh = Number(pohRaw);
    if (!Number.isFinite(ph) || !Number.isFinite(poh)) continue;
    const ctx = snippetAt(norm, m.index ?? 0, m[0].length);
    if (/\b(?:non-?aqueous|supercritical|high\s+temperature|[4-9]\d\s*°\s*C|1\d\d\s*°\s*C)\b/i.test(ctx)) {
      continue;
    }
    const sum = ph + poh;
    if (Math.abs(sum - 14) > 0.6) {
      const key = `ph-poh:${phRaw}:${pohRaw}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          id: `chem-ph-poh-${findings.length + 1}`,
          detector: "chem_composition_yield_ph",
          label: "Aqueous pH + pOH contradicts 14.0 at 25 °C",
          severity: "HIGH",
          excerpt: ctx,
          reported: `pH = ${phRaw}, pOH = ${pohRaw}`,
          computed: `pH + pOH = ${sum.toFixed(2)} (expected 14.00 at 25 °C)`,
          explanation: `In aqueous solution at 25 °C, pK_w = pH + pOH = 14.00; reported pH = ${phRaw} and pOH = ${pohRaw} sum to ${sum.toFixed(2)}.`,
          assumption:
            "Applies to standard aqueous solutions near 25 °C (pK_w ≈ 14.0).",
        });
      }
    }
  }

  const badPhRe = /(?:^|[\s(,;])pH\s*(?:=|of|was)\s*(\d{2,3}(?:\.\d+)?)\b(?!\s*[-–—]\s*\d)/g;
  for (const m of norm.matchAll(badPhRe)) {
    const phRaw = m[1];
    if (!phRaw) continue;
    const ph = Number(phRaw);
    if (!Number.isFinite(ph) || ph <= 16.0 || ph > 140) continue;
    const idx = m.index ?? 0;
    const after = norm.slice(idx + m[0].length, idx + m[0].length + 30);
    if (
      /^\s*(?:%|ppm|ppb|ppt|kPa|MPa|mmHg|mV|mg|g|mL|uL|μL|µL|L|min|h|hr|°C|K|bp|kDa|Da|nm|μm|µm|um|mM|μM|µM|uM|nM|M|N|wt|vol|mol|mmol)\b/i.test(
        after,
      )
    ) {
      continue;
    }
    const ctx = snippetAt(norm, idx, m[0].length);
    if (/\b(?:pleckstrin|homology|pulmonary\s+hypertension|proportional\s+hazards|polyhydroxy|phenyl|phospho|pH-?meter\s+model|pH\s*\d{2,3}\s*(?:electrode|probe|sensor|buffer\s+kit)|superacid|hammett)\b/i.test(ctx)) {
      continue;
    }
    if (!/\b(?:solution|aqueous|buffer|acid|base|alkali|water|adsorption|electrolyte|titrat|hydroxide|HCl|NaOH|PBS|acetate|citrate)\b/i.test(ctx)) {
      continue;
    }
    const key = `bad-ph:${phRaw}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `chem-ph-bound-${findings.length + 1}`,
      detector: "chem_composition_yield_ph",
      label: "Impossible aqueous pH value outside [-2, 16]",
      severity: "HIGH",
      excerpt: ctx,
      reported: m[0].trim(),
      computed: "Aqueous pH must lie within [-2, 16]",
      explanation: `Reported aqueous ${m[0].trim()} lies far outside the physically possible aqueous pH range [-2, 16] (frequently caused by a dropped decimal point such as pH 7.4 → 74).`,
      assumption:
        "Applies to aqueous solution pH values (excludes concentration phrases like 'pH of 50 ppm solution' or instrument models).",
    });
  }

  return findings;
}

function extractInlineUnit(s: string): { dim: string; scale: number; raw: string } | null {
  const massVol = s.match(
    /(?:^|[\s([/,;])((?:f|p|n|u|μ|µ|m)?g\s*(?:\/|per\s+|\s+)(?:(?:u|μ|µ|m)?L(?:\s*\^?\s*[−–—-]?\s*1)?|(?:k|m)?g(?:\s*\^?\s*[−–—-]?\s*1)?))(?=$|[\s)\],;])/i,
  );
  if (massVol?.[1]) {
    const parsed = normalizeConcUnitScale(massVol[1].replace(/[−–—]/g, "-"));
    if (parsed) return { ...parsed, raw: massVol[1] };
  }
  const molarWord = s.match(
    /(?:^|[\s([/,;])((?:f|p|n|u|μ|µ|m)?mol\s*(?:\/|per\s+|\s+)(?:L|dm3|dm-3|L-1|L\s*[−–—-]\s*1))(?=$|[\s)\],;])/i,
  );
  if (molarWord?.[1]) {
    const parsed = normalizeConcUnitScale(molarWord[1].replace(/[−–—]/g, "-"));
    if (parsed) return { ...parsed, raw: molarWord[1] };
  }
  const molarSym = s.match(/(?:^|[\s([/,;])((?:f|p|n|u|μ|µ|m)?M)(?=$|[\s)\],;])/);
  if (molarSym?.[1]) {
    const parsed = normalizeConcUnitScale(molarSym[1]);
    if (parsed) return { ...parsed, raw: molarSym[1] };
  }
  const ratio = s.match(/(?:^|[\s([/,;])(ppq|ppt|ppb|ppm)(?=$|[\s)\],;])/i);
  if (ratio?.[1]) {
    const parsed = normalizeConcUnitScale(ratio[1]);
    if (parsed) return { ...parsed, raw: ratio[1] };
  }
  return null;
}

export function scanChemAnalyticalValidation(
  text: string,
  preNorm?: string,
  preTables?: ParsedTable[],
): AdvancedFinding[] {
  const norm = preNorm ?? normalizeText(text);
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = preTables ?? (norm.includes("\t") ? parseTabTables(norm) : []);

  const lodColRe = /(?:^|[\s(|a-c])(?:LOD|LoD|limit\s+of\s+detection|detection\s+limit)\b/i;
  const loqColRe = /(?:^|[\s(|a-c])(?:LOQ|LoQ|limit\s+of\s+quantification|limit\s+of\s+quantitation|quantification\s+limit)\b/i;
  const lodLoqExcludeRe =
    /(?:\b(?:accuracy|recovery|precision|rsd|bias|level|samples?\s*(?:above|≥|>)|detect(?:ed|ion)\s*(?:rate|freq)|above|below|count)\b|(?:^|[\s(|])(?:n|%|no\.?)\s*[≥>=<≤])/i;
  const r2LeafRe = /^(?:[Rr]\s*(?:2|²|\^2)|adj\.?\s*[Rr]\s*(?:2|²|\^2)|coeff(?:icient)?\s+of\s+determination)$/i;
  const rsdColRe = /(?:^|[\s(|])(?:%?\s*RSD|RSD\s*\(\s*%\s*\)|CV\s*\(\s*%\s*\)|relative\s+standard\s+deviation)/i;
  const meanColRe = /(?:^|[\s(|])(?:mean|found|measured|determined|detected|average)\b/i;
  const sdColRe = /^(?:SD|S\.D\.|standard\s+deviation)(?:\s*\([^)]*\))?$/i;

  for (const tbl of tables) {
    const hdrs = tbl.mergedHeaders;
    const leafs = tbl.leafHeaders;
    const supers = tbl.superHeaders;
    const lodIdx = leafs.findIndex(
      (h, idx) => lodColRe.test(h) && !loqColRe.test(h) && !lodLoqExcludeRe.test(hdrs[idx] ?? h),
    );
    const loqIdx = leafs.findIndex(
      (h, idx) => loqColRe.test(h) && !lodColRe.test(h) && !lodLoqExcludeRe.test(hdrs[idx] ?? h),
    );

    if (lodIdx >= 0 && loqIdx >= 0) {
      const lodHdrUnit = extractInlineUnit(hdrs[lodIdx] ?? "");
      const loqHdrUnit = extractInlineUnit(hdrs[loqIdx] ?? "");
      for (const row of tbl.rows) {
        if (SUMMARY_OR_DELTA_ROW_RE.test((row[0] ?? "").trim())) continue;
        const lodRawCell = (row[lodIdx] ?? "").trim();
        const loqRawCell = (row[loqIdx] ?? "").trim();
        if (/\b(?:log|pLOD|pLOQ|-\s*log)\b/i.test(`${hdrs[lodIdx]} ${hdrs[loqIdx]} ${row[0]}`)) continue;
        const lodNum = parseLeadingNum(lodRawCell);
        const loqNum = parseLeadingNum(loqRawCell);
        if (!lodNum || !loqNum || lodNum.val <= 0 || loqNum.val <= 0) continue;

        const uLod = extractInlineUnit(lodRawCell) ?? lodHdrUnit;
        const uLoq = extractInlineUnit(loqRawCell) ?? loqHdrUnit;

        let lodScaled = lodNum.val;
        let loqScaled = loqNum.val;
        let lodUlp = lodNum.halfUlp;
        let loqUlp = loqNum.halfUlp;

        if (uLod && uLoq) {
          if (uLod.dim !== uLoq.dim) continue;
          lodScaled = lodNum.val * uLod.scale;
          loqScaled = loqNum.val * uLoq.scale;
          lodUlp = lodNum.halfUlp * uLod.scale;
          loqUlp = loqNum.halfUlp * uLoq.scale;
        } else if ((uLod && !uLoq) || (!uLod && uLoq)) {
          continue;
        }

        if (lodScaled - lodUlp > loqScaled + loqUlp * 1.001) {
          const analyte = (row[0] ?? "").trim();
          const key = `lod>loq:${analyte}:${lodNum.raw}:${loqNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `chem-lod-loq-${findings.length + 1}`,
              detector: "chem_analytical_validation",
              label: "Limit of detection exceeds limit of quantification (LOD > LOQ)",
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${analyte || "Row"}: LOD = ${lodRawCell}, LOQ = ${loqRawCell}`,
              computed: "Mathematical requirement: LOD ≤ LOQ (typically LOQ ≈ 3.0–3.3 × LOD)",
              explanation: `By IUPAC/ICH analytical definitions (LOD = 3.3σ/S, LOQ = 10σ/S), the detection limit cannot exceed the quantification limit; here LOD (${lodRawCell}) > LOQ (${loqRawCell}).`,
              assumption:
                "Applies when LOD and LOQ are reported in consistent (or explicitly normalized) linear concentration units rather than negative-log scales.",
            });
          }
        }
      }
    }

    const hasR1Col = leafs.some((lf) => /^R\s*1$/i.test(lf.trim()));
    const r2Cols: number[] = [];
    for (let c = 0; c < leafs.length; c++) {
      const lf = (leafs[c] ?? "").trim();
      if (r2LeafRe.test(lf) && !(hasR1Col && /^R2$/i.test(lf))) {
        r2Cols.push(c);
      }
    }
    const r2TableMeta = `${tbl.caption} ${hdrs.join(" ")}`;
    const isAnalyticOrFitTable =
      /\b(?:calibration|linear|validation|lod|loq|isotherm|kinetic|langmuir|freundlich|pseudo|regression|adsorption)\b/i.test(
        r2TableMeta,
      );
    const isFinanceOrEconPanelTable =
      /\b(?:t[- ]?stats?|t[- ]?stat(?:istic)?s?|std\.?\s*err(?:or)?s?|s\.?e\.?|dividend|macroeconomic|industrial\s+production|consumption\s+expenditure|stock\s+return|asset\s+return|portfolio|panel\s+[ab]\b|newey|west|ols\b|fama|french|capm|sharpe|crsp|equity)\b/i.test(
        r2TableMeta,
      );
    if (r2Cols.length > 0 && isAnalyticOrFitTable && !isFinanceOrEconPanelTable) {
      const expectedLen = tbl.headerRows[tbl.headerRows.length - 1]?.length ?? hdrs.length;
      const strictLen = r2Cols.length >= 2;
      for (const r2Idx of r2Cols) {
        const colVals: number[] = [];
        for (const row of tbl.rows) {
          if (strictLen ? row.length !== expectedLen : Math.abs(row.length - expectedLen) > 1) continue;
          const n = parseLeadingNum((row[r2Idx] ?? "").trim());
          if (n && !n.isPercent) colVals.push(n.val);
        }
        const inUnitInterval = colVals.filter((v) => v >= 0 && v <= 1.001).length;
        if (colVals.length >= 2 && inUnitInterval === 0) continue;
        if (colVals.length >= 3 && inUnitInterval / colVals.length < 0.6) continue;

        for (const row of tbl.rows) {
          if (strictLen ? row.length !== expectedLen : Math.abs(row.length - expectedLen) > 1) continue;
          if (
            strictLen &&
            row.some((c) => (c.match(/(?<![A-Za-z0-9_.])-?\d+(?:\.\d+)?(?![A-Za-z0-9_])/g)?.length ?? 0) >= 2)
          ) {
            continue;
          }
          if (SUMMARY_OR_DELTA_ROW_RE.test((row[0] ?? "").trim())) continue;
          const cell = (row[r2Idx] ?? "").trim();
          if (!cell || cell.includes("%")) continue;
          const r2Num = parseLeadingNum(cell);
          if (!r2Num || r2Num.isPercent) continue;
          if (r2Num.val > 1.001 && r2Num.val < 10.0) {
            const key = `tab-r2:${row[0] ?? ""}:${r2Num.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `chem-tab-r2-${findings.length + 1}`,
                detector: "chem_analytical_validation",
                label: "Tabular calibration/model coefficient of determination R² exceeds 1.0",
                severity: "CRITICAL",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${row[0] || "Row"}: R² = ${r2Num.raw}`,
                computed: "0 ≤ R² ≤ 1.0",
                explanation: `Coefficient of determination R² in a linear calibration or model-fit table cannot exceed 1.0; reported R² = ${r2Num.raw}.`,
                assumption:
                  "Applies to R² reported on a [0, 1] scale rather than a percentage [0, 100%] scale.",
              });
            }
          }
        }
      }
    }

    const rsdCols: number[] = [];
    const meanCols: number[] = [];
    const sdCols: number[] = [];
    for (let c = 0; c < leafs.length; c++) {
      const lf = leafs[c] ?? "";
      if (rsdColRe.test(lf) && !/\b(?:inter[- ]?day|overall|pooled|between)\b/i.test(hdrs[c] ?? "")) {
        rsdCols.push(c);
      }
      if (
        meanColRe.test(lf) &&
        !rsdColRe.test(lf) &&
        !sdColRe.test(lf.trim()) &&
        !/\b(?:recovery|labeled|labelled|internal\s+standard)\b/i.test(hdrs[c] ?? lf)
      ) {
        meanCols.push(c);
      }
      if (sdColRe.test(lf.trim()) && !rsdColRe.test(lf)) {
        sdCols.push(c);
      }
    }

    if (rsdCols.length > 0 && meanCols.length > 0 && meanCols.length <= rsdCols.length + 1) {
      for (const rsdIdx of rsdCols) {
        const rsdSup = supers[rsdIdx] ?? "";
        const meanIdx = meanCols
          .filter((mc) => mc < rsdIdx && rsdIdx - mc <= 2 && (rsdSup === "" || (supers[mc] ?? "") === rsdSup))
          .toSorted((a, b) => rsdIdx - a - (rsdIdx - b))[0];
        if (meanIdx === undefined) continue;

        const sdIdx =
          sdCols.find((sc) => sc > meanIdx && sc < rsdIdx && (rsdSup === "" || (supers[sc] ?? "") === rsdSup)) ?? -1;

        const recoveryBetween =
          leafs.slice(meanIdx + 1, rsdIdx).some((lf) => /\brecovery\b/i.test(lf));
        if (recoveryBetween) continue;

        for (const row of tbl.rows) {
          if (SUMMARY_OR_DELTA_ROW_RE.test((row[0] ?? "").trim())) continue;
          const rsdRawCell = (row[rsdIdx] ?? "").trim();
          if (/±|\+\/-/.test(rsdRawCell)) continue;
          const rsdNum = parseLeadingNum(rsdRawCell);
          if (!rsdNum || rsdNum.val < 0) continue;
          let meanNum: NumVal | null = null;
          let sdNum: NumVal | null = null;
          if (sdIdx >= 0) {
            const sdRawCell = (row[sdIdx] ?? "").trim();
            if (/±|\+\/-/.test(sdRawCell)) continue;
            meanNum = parseLeadingNum(row[meanIdx] ?? "");
            sdNum = parseLeadingNum(sdRawCell);
          } else if (rsdIdx - meanIdx === 1) {
            const pm = parseMeanPmSd(row[meanIdx] ?? "");
            if (pm) {
              meanNum = pm.mean;
              sdNum = pm.sd;
            }
          }
          if (!meanNum || !sdNum || Math.abs(meanNum.val) < 1e-9 || sdNum.val < 0) continue;
          const absM = Math.abs(meanNum.val);
          const calcRsd = computeAnalyticalRsdPct(absM, sdNum.val);
          const rsdLo = computeAnalyticalRsdPct(
            absM + meanNum.halfUlp,
            Math.max(0, sdNum.val - sdNum.halfUlp),
          );
          const rsdHi =
            absM - meanNum.halfUlp > 1e-9
              ? computeAnalyticalRsdPct(absM - meanNum.halfUlp, sdNum.val + sdNum.halfUlp)
              : Infinity;
          const gap = intervalGap(
            rsdNum.val - rsdNum.halfUlp,
            rsdNum.val + rsdNum.halfUlp,
            rsdLo,
            rsdHi,
          );
          const isProportionScale =
            rsdNum.val < 1 &&
            !rsdNum.isPercent &&
            Math.abs(rsdNum.val * 100 - calcRsd) <= Math.max(0.5, 0.1 * calcRsd);
          const isSem =
            Math.abs(calcRsd * Math.sqrt(3) - rsdNum.val) <= Math.max(0.5, 0.12 * rsdNum.val) ||
            Math.abs(calcRsd / Math.sqrt(3) - rsdNum.val) <= Math.max(0.5, 0.12 * rsdNum.val) ||
            Math.abs(calcRsd * Math.sqrt(6) - rsdNum.val) <= Math.max(0.5, 0.12 * rsdNum.val);
          if (gap > Math.max(2.0, 0.25 * Math.max(rsdNum.val, calcRsd)) && !isProportionScale && !isSem) {
            const key = `rsd:${meanNum.raw}:${sdNum.raw}:${rsdNum.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `chem-rsd-${findings.length + 1}`,
                detector: "chem_analytical_validation",
                label: "Analytical RSD% contradicts 100 · SD / Mean",
                severity: gap > Math.max(5, 0.4 * Math.max(rsdNum.val, calcRsd)) ? "HIGH" : "MEDIUM",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `Mean = ${meanNum.raw}, SD = ${sdNum.raw}, RSD = ${rsdNum.raw}%`,
                computed: `100·SD/Mean = ${calcRsd.toFixed(2)}% (rounding band [${rsdLo.toFixed(2)}%, ${Number.isFinite(rsdHi) ? rsdHi.toFixed(2) : "∞"}%])`,
                explanation: `Relative standard deviation is defined as RSD% = 100·SD/|Mean| = ${calcRsd.toFixed(2)}%, contradicting reported RSD = ${rsdNum.raw}% outside rounding bounds.`,
                assumption:
                  "Applies when the printed dispersion is sample SD (not SEM or inter-day pooled RSD computed from a different replicate set).",
                proof: buildVerifiedProof("percent", [sdNum.val, absM], rsdNum.raw),
              });
            }
          }
        }
      }
    }
  }

  const inlineLodLoqRe =
    /\b(?:LOD|limit\s+of\s+detection)\b\s*(?:and|\/)\s*(?:LOQ|limit\s+of\s+quantif(?:ication|itation))\s*(?:were|are|was|of|=|:)\s*(\d+(?:\.\d+)?)\s*(f|p|n|u|μ|µ|m)?(g\/(?:m?L|k?g)|mol\/L|M|ppm|ppb|ppt)?\s*(?:and|,)\s*(\d+(?:\.\d+)?)\s*(f|p|n|u|μ|µ|m)?(g\/(?:m?L|k?g)|mol\/L|M|ppm|ppb|ppt)\b/gi;
  for (const m of norm.matchAll(inlineLodLoqRe)) {
    const lodVal = Number(m[1]);
    const loqVal = Number(m[4]);
    const unit2 = `${m[5] ?? ""}${m[6] ?? ""}`;
    const unit1 = m[3] ? `${m[2] ?? ""}${m[3]}` : unit2;
    const u1 = normalizeConcUnitScale(unit1);
    const u2 = normalizeConcUnitScale(unit2);
    if (!u1 || !u2 || u1.dim !== u2.dim) continue;
    if (!(lodVal > 0 && loqVal > 0)) continue;
    if (lodVal * u1.scale > loqVal * u2.scale * 1.001) {
      const idx = m.index ?? 0;
      const ctx = snippetAt(norm, idx, m[0].length);
      if (/\b(?:respectively|two\s+different|range|from)\b/i.test(ctx) && /\band\b[^.]{0,40}\band\b/i.test(ctx)) {
        continue;
      }
      const key = `inline-lod-loq:${m[1]}:${unit1}:${m[4]}:${unit2}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        id: `chem-inline-lod-${findings.length + 1}`,
        detector: "chem_analytical_validation",
        label: "Inline limit of detection exceeds limit of quantification (LOD > LOQ)",
        severity: "CRITICAL",
        excerpt: ctx,
        reported: `LOD = ${m[1]} ${unit1}, LOQ = ${m[4]} ${unit2}`,
        computed: "Mathematical requirement: LOD ≤ LOQ",
        explanation: `After unit normalization, reported LOD (${m[1]} ${unit1}) strictly exceeds LOQ (${m[4]} ${unit2}), violating LOD ≤ LOQ.`,
        assumption:
          "Applies when the paired numbers correspond to LOD and LOQ of the same analyte in linear concentration units.",
      });
    }
  }

  return findings;
}

const RIETVELD_DOC_RE =
  /\b(?:rietveld|pxrd|xrd|powder\s+x[- ]?ray|x[- ]?ray\s+diffraction|r\s*[-_]?\s*wp|r\s*[-_]?\s*exp|gsas|fullprof|topas|highscore|maud|profex)\b/i;

const RIETVELD_CHI2_HDR_RE =
  /^(?:reduced\s+)?(?:χ\s*[2²]|chi\s*[2²]|chi\s*\^?\s*2|chi[- ]?squared?)(?:\s*\([^)]*\))?$/i;

const RIETVELD_GOF_HDR_RE =
  /^(?:g\.?o\.?f\.?|goodness[- ]of[- ]fit(?:\s*\(\s*s\s*\))?|s\s*\(\s*g\.?o\.?f\.?\s*\))(?:\s*\([^)]*\))?$/i;

const RIETVELD_BARE_S_HDR_RE = /^s(?:\s*\([^)]*\))?$/i;

export function scanChemRietveldGof(
  text: string,
  preNorm?: string,
  preTables?: ParsedTable[],
): AdvancedFinding[] {
  const norm = preNorm ?? normalizeText(text);
  if (!RIETVELD_DOC_RE.test(norm)) return [];

  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();

  interface RietveldRowPair {
    label: string;
    excerpt: string;
    chi2: NumVal;
    gof: NumVal;
  }

  const evaluateRietveldRows = (rows: RietveldRowPair[], tblKey: string) => {
    const valid = rows.filter(
      (r) =>
        !r.chi2.isPercent &&
        !r.gof.isPercent &&
        r.chi2.val > 0 &&
        r.gof.val > 0 &&
        r.chi2.val <= 1e5 &&
        r.gof.val <= 1e4,
    );
    if (valid.length === 0) return;

    let sqrtConfirmCount = 0;
    let eqConfirmCount = 0;
    for (const r of valid) {
      if (r.chi2.val < 1.15) continue;
      const expSqrt = Math.sqrt(r.chi2.val);
      const sqrtUlp = r.gof.halfUlp + r.chi2.halfUlp / (2 * Math.max(0.1, expSqrt));
      if (Math.abs(r.gof.val - expSqrt) <= Math.max(0.04, 0.03 * expSqrt) + sqrtUlp) {
        sqrtConfirmCount++;
      }
      if (Math.abs(r.gof.val - r.chi2.val) <= Math.max(0.05, 0.03 * r.chi2.val) + r.gof.halfUlp + r.chi2.halfUlp) {
        eqConfirmCount++;
      }
    }

    const tableConfirmsSqrt = sqrtConfirmCount >= 2 && sqrtConfirmCount >= eqConfirmCount * 2;
    const tableConfirmsEq = eqConfirmCount >= 2 && sqrtConfirmCount === 0;
    if (tableConfirmsEq) return;

    for (const r of valid) {
      const expSqrt = computeRietveldGofFromChi2(r.chi2.val);
      const expLo = Math.sqrt(Math.max(0, r.chi2.val - r.chi2.halfUlp));
      const expHi = Math.sqrt(r.chi2.val + r.chi2.halfUlp);
      const gapSqrt = intervalGap(
        r.gof.val - r.gof.halfUlp,
        r.gof.val + r.gof.halfUlp,
        expLo,
        expHi,
      );
      const gapEq = intervalGap(
        r.gof.val - r.gof.halfUlp,
        r.gof.val + r.gof.halfUlp,
        r.chi2.val - r.chi2.halfUlp,
        r.chi2.val + r.chi2.halfUlp,
      );

      let trigger = false;
      let copiedChi2 = false;
      if (tableConfirmsSqrt) {
        trigger = gapSqrt > Math.max(0.08, 0.07 * expSqrt);
        copiedChi2 = trigger && gapEq <= Math.max(0.05, 0.03 * r.chi2.val) && r.chi2.val >= 1.25;
      } else {
        trigger =
          r.chi2.val > 1 &&
          gapSqrt > Math.max(0.25, 0.3 * expSqrt) &&
          gapEq > Math.max(0.25, 0.25 * r.chi2.val);
      }

      if (!trigger) continue;
      const key = `rietveld:${tblKey}:${r.label}:${r.chi2.raw}:${r.gof.raw}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const relErrPct = ((Math.abs(r.gof.val - expSqrt) / Math.max(1e-9, expSqrt)) * 100).toFixed(1);
      const severity: "CRITICAL" | "HIGH" =
        copiedChi2 || gapSqrt > Math.max(0.5, 0.25 * expSqrt) ? "CRITICAL" : "HIGH";
      findings.push({
        id: `chem-rietveld-gof-${findings.length + 1}`,
        detector: "chem_analytical_validation",
        label: copiedChi2
          ? `Rietveld GOF duplicates χ² instead of √χ² (${r.label})`
          : `Rietveld GOF contradicts √χ² (${r.label})`,
        severity,
        excerpt: r.excerpt.slice(0, 220),
        reported: `${r.label}: χ² = ${r.chi2.raw}, GOF = ${r.gof.raw}`,
        computed: `√χ² = ${expSqrt.toFixed(2)} (GOF² = ${(r.gof.val * r.gof.val).toFixed(2)} vs χ² = ${r.chi2.raw})`,
        explanation: copiedChi2
          ? `In this Rietveld refinement table (${sqrtConfirmCount} rows confirm GOF = √χ²), GOF (${r.gof.raw}) duplicates χ² (${r.chi2.raw}) instead of √${r.chi2.raw} = ${expSqrt.toFixed(2)}.`
          : `In Rietveld refinement, goodness-of-fit satisfies GOF = √χ² = √${r.chi2.raw} = ${expSqrt.toFixed(2)} (equivalently χ² = GOF² = ${(r.gof.val * r.gof.val).toFixed(2)}), contradicting reported GOF = ${r.gof.raw} by ${relErrPct}%.`,
        assumption:
          "Applies to Rietveld/XRD refinement tables where χ² = (Rwp/Rexp)² and GOF (S) = Rwp/Rexp = √χ².",
      });
    }
  };

  const tables = preTables ?? (norm.includes("\t") ? parseTabTables(norm) : []);
  for (let tIdx = 0; tIdx < tables.length; tIdx++) {
    const tbl = tables[tIdx];
    if (!tbl) continue;
    const hdrs = tbl.mergedHeaders;
    const leafs = tbl.leafHeaders;
    const tblCtx = `${tbl.caption} ${hdrs.join(" ")}`;
    if (!RIETVELD_DOC_RE.test(tblCtx)) continue;

    const chi2Col = leafs.findIndex((lf) => RIETVELD_CHI2_HDR_RE.test(lf.trim()));
    const gofCol = leafs.findIndex(
      (lf) =>
        RIETVELD_GOF_HDR_RE.test(lf.trim()) ||
        (RIETVELD_BARE_S_HDR_RE.test(lf.trim()) &&
          /\b(?:rietveld|r\s*[-_]?\s*wp|r\s*[-_]?\s*exp)\b/i.test(tblCtx)),
    );

    if (chi2Col >= 0 && gofCol >= 0 && chi2Col !== gofCol) {
      const pairs: RietveldRowPair[] = [];
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r] ?? [];
        const label = (row[0] ?? "").trim() || `Row ${r + 1}`;
        if (SUMMARY_OR_DELTA_ROW_RE.test(label)) continue;
        const c2 = parseLeadingNum(row[chi2Col] ?? "");
        const gf = parseLeadingNum(row[gofCol] ?? "");
        if (c2 && gf) {
          pairs.push({ label, excerpt: row.join(" | "), chi2: c2, gof: gf });
        }
      }
      evaluateRietveldRows(pairs, `tab-col:${tIdx}`);
    }

    let chi2Row: string[] | null = null;
    let gofRow: string[] | null = null;
    for (const row of tbl.rows) {
      const lbl = (row[0] ?? "").trim();
      if (RIETVELD_CHI2_HDR_RE.test(lbl)) chi2Row = row;
      else if (
        RIETVELD_GOF_HDR_RE.test(lbl) ||
        (RIETVELD_BARE_S_HDR_RE.test(lbl) &&
          /\b(?:rietveld|r\s*[-_]?\s*wp|r\s*[-_]?\s*exp)\b/i.test(tblCtx))
      ) {
        gofRow = row;
      }
    }
    if (chi2Row && gofRow) {
      const pairs: RietveldRowPair[] = [];
      const maxC = Math.min(chi2Row.length, gofRow.length);
      for (let c = 1; c < maxC; c++) {
        const c2 = parseLeadingNum(chi2Row[c] ?? "");
        const gf = parseLeadingNum(gofRow[c] ?? "");
        if (c2 && gf) {
          pairs.push({
            label: hdrs[c] || `Col ${c}`,
            excerpt: `${chi2Row[0]}: ${chi2Row[c]} | ${gofRow[0]}: ${gofRow[c]}`,
            chi2: c2,
            gof: gf,
          });
        }
      }
      evaluateRietveldRows(pairs, `tab-row:${tIdx}`);
    }
  }

  const lines = norm.split(/\r?\n/);
  const spaceChi2Re = /(?:reduced\s+)?(?:χ\s*[2²]|chi\s*[2²]|chi\s*\^?\s*2|chi[- ]?squared?)/i;
  const spaceGofRe = /\b(?:g\.?o\.?f\.?|goodness[- ]of[- ]fit)\b/i;
  const trailingNumSeqRe = /(?:\s+[+-]?(?:\d+(?:\.\d+)?|\.\d+)){2,}$/;

  for (let i = 0; i < lines.length; i++) {
    const ln = (lines[i] ?? "").trim();
    if (!ln || ln.includes("\t") || ln.length > 180) continue;
    if (/\.{3,}/.test(ln)) continue;
    const cm = ln.match(spaceChi2Re);
    const gm = ln.match(spaceGofRe);
    if (!cm || !gm || cm.index === undefined || gm.index === undefined) continue;

    const ctxAround = lines
      .slice(Math.max(0, i - 6), Math.min(lines.length, i + 4))
      .join(" ");
    if (!RIETVELD_DOC_RE.test(ctxAround)) continue;

    const chiFirst = cm.index < gm.index;
    const afterPair = ln.slice(Math.max(cm.index + cm[0].length, gm.index + gm[0].length)).trim();

    let dataStart = i + 1;
    const extraHdrTokens: string[] = [];
    if (afterPair && !/^\([^)]*\)$/.test(afterPair)) {
      extraHdrTokens.push(afterPair);
    }
    while (dataStart < Math.min(lines.length, i + 6)) {
      const nextLn = (lines[dataStart] ?? "").trim();
      if (!nextLn) {
        dataStart++;
        continue;
      }
      if (trailingNumSeqRe.test(` ${nextLn}`)) break;
      if (nextLn.length > 60) break;
      if (!/^\([^)]*\)$/.test(nextLn)) {
        extraHdrTokens.push(nextLn);
      }
      dataStart++;
    }

    const joinedExtra = extraHdrTokens.join(" ").trim();
    let trailingCols = 0;
    if (joinedExtra.length > 0) {
      const collapsed = joinedExtra
        .replace(/\b(?:lattice\s+param(?:eter)?s?|unit\s+cell(?:\s+param(?:eter)?s?)?|cell\s+volume|crystallite\s+size|space\s+group|phase\s+fraction)\b/gi, "COL")
        .replace(/\([^)]*\)/g, "")
        .trim();
      const parts = collapsed.split(/\s+/).filter(Boolean);
      trailingCols = Math.min(3, Math.max(1, parts.length));
    }

    const pairs: RietveldRowPair[] = [];
    let missStreak = 0;
    for (let r = dataStart; r < Math.min(lines.length, dataStart + 40); r++) {
      const rowLn = (lines[r] ?? "").trim();
      if (!rowLn) {
        missStreak++;
        if (missStreak >= 2) break;
        continue;
      }
      if (/^(?:table|figure)\s+\d+/i.test(rowLn) || rowLn.length > 160) break;
      if (rowLn.endsWith(".") && !/\d\.$/.test(rowLn) && rowLn.split(/\s+/).length > 10) break;

      const seqM = rowLn.match(trailingNumSeqRe);
      if (!seqM) {
        missStreak++;
        if (missStreak >= 2) break;
        continue;
      }
      missStreak = 0;
      const numTokens = seqM[0].trim().split(/\s+/);
      if (numTokens.length < trailingCols + 2) continue;

      const labelPart = rowLn.slice(0, seqM.index).trim() || (lines[r - 1] ?? "").trim() || `Row ${pairs.length + 1}`;
      if (SUMMARY_OR_DELTA_ROW_RE.test(labelPart)) continue;

      const pairSecondIdx = numTokens.length - 1 - trailingCols;
      const pairFirstIdx = pairSecondIdx - 1;
      const rawChi2 = chiFirst ? numTokens[pairFirstIdx] : numTokens[pairSecondIdx];
      const rawGof = chiFirst ? numTokens[pairSecondIdx] : numTokens[pairFirstIdx];
      const c2 = parseSciOrDec(rawChi2 ?? "");
      const gf = parseSciOrDec(rawGof ?? "");
      if (c2 && gf) {
        pairs.push({ label: labelPart.slice(0, 60), excerpt: rowLn, chi2: c2, gof: gf });
      }
    }

    evaluateRietveldRows(pairs, `space:${i}`);
  }

  return findings;
}

export function scanFieldChemistryMaterials(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  const norm = normalizeText(text);
  const tables = norm.includes("\t") ? parseTabTables(norm) : [];
  return [
    ...scanChemGibbsVantHoff(text, norm, tables),
    ...scanChemBetPorosity(text, norm, tables),
    ...scanChemAdsorptionIsotherm(text, norm, tables),
    ...scanChemElectrochemistryStorage(text, norm, tables),
    ...scanChemCompositionYieldPh(text, norm, tables),
    ...scanChemAnalyticalValidation(text, norm, tables),
    ...scanChemRietveldGof(text, norm, tables),
  ];
}
