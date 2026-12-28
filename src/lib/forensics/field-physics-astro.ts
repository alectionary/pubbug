import type { AdvancedFinding } from "./advanced";
import { buildVerifiedProof } from "./field-proofs";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

interface NumWithMeta {
  num: NumVal;
  err: number | null;
  unitRaw: string;
}

interface ParsedTable {
  startLine: number;
  caption: string;
  foot: string;
  headerRows: string[][];
  mergedHeaders: string[];
  leafHeaders: string[];
  superHeaders: string[];
  rows: string[][];
}

export const HC_EV_NM = 1239.84198;
export const SOLAR_TEFF_K = 5772;
export const R_EARTH_TO_R_SUN = 6378.1 / 695700;
export const R_JUP_TO_R_SUN = 71492 / 695700;
export const DAYS_PER_YEAR = 365.25;
export const TSIRELSON_BOUND = 2 * Math.SQRT2;
export const CU_KA_ANGSTROM = 1.5406;
export const MO_KA_ANGSTROM = 0.71073;

const PARSEC_PER_LY = 1 / 3.261563777;

const SUMMARY_OR_STAT_ROW_RE =
  /^(?:mean|average|avg\.?|grand\s+mean|overall|sd|s\.d\.|std\.?\s*dev\.?|standard\s+deviation|se|s\.e\.|sem|min(?:imum)?|max(?:imum)?|median|iqr|range|change|%\s*change|diff(?:erence)?|delta|Δ|ratio|cv|rsd|p[- ]?val(?:ue)?|t[- ]?val(?:ue)?|f[- ]?val(?:ue)?|anova|note|n\/a)\b/i;

const STAT_COL_EXCLUDE_RE =
  /\b(?:p[- ]?val(?:ue)?s?|t[- ]?val(?:ue)?s?|t[- ]?stat|f[- ]?val(?:ue)?s?|z[- ]?score|sd\b|se\b|sem\b|std\.?\s*dev|ci\b|95%|diff(?:erence)?|residual|delta|Δ|change|error\s+bar|uncert(?:ainty)?)\b/i;

const STUB_HEADER_CUE =
  /\b(?:star|object|source|target|planet|system|sample|specimen|material|device|film|layer|channel|mode|decay|state|model|name|id|label|hd\b|hip\b|gaia|kepler|tess|toi\b|kic\b|tic\b|ngc\b|ic\b|peak|hkl|plane|reflection|band|transition|circuit|qubit|run|fit)\b/i;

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

function parseSuperscriptInt(raw: string): number | null {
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
  const decoded = raw.replace(/./g, (ch) => supMap[ch] ?? ch);
  const val = Number(decoded);
  return Number.isInteger(val) ? val : null;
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
    const exp = parseSuperscriptInt(sciSup[2]);
    const mantStr = sciSup[1].replace(/^\+/, "");
    const mant = Number(mantStr);
    if (exp === null || !Number.isFinite(mant) || Math.abs(exp) > 30) return null;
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

function parseLeadingNumWithMeta(raw: string): NumWithMeta | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/^-\s+(?=\d|\.\d)/, "-")
    .replace(/\u00b7/g, ".")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "")
    .replace(/\s*[*†‡]+$/g, "")
    .trim();
  if (!cleaned || /^[<>≤≥~≈±]/.test(cleaned)) return null;
  if (/^\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?(?:\s*(?:%|nm|μm|um|eV|pc|kpc|AU|K|°|deg))?$/i.test(cleaned)) {
    return null;
  }

  const direct = parseSciOrDec(cleaned);
  if (direct) return { num: direct, err: null, unitRaw: direct.isPercent ? "%" : "" };

  const pmSci = cleaned.match(
    /^\(?\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:±|\+\/-)\s*(\d+(?:\.\d+)?|\.\d+)\s*\)?\s*[×xX*]\s*10\s*\^?\s*\(?\s*([+-]?\d+)\s*\)?\s*(.*)$/,
  );
  if (pmSci?.[1] && pmSci[2] && pmSci[3]) {
    const num = parseSciOrDec(`${pmSci[1]}e${pmSci[3]}`);
    const errNum = parseSciOrDec(`${pmSci[2]}e${pmSci[3]}`);
    if (num && errNum) {
      return { num, err: Math.abs(errNum.val), unitRaw: (pmSci[4] ?? "").trim() };
    }
  }

  const pmMatch = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+|\s*[×xX*]\s*10\s*\^?\s*[+-]?\d+)?)\s*(%?)\s*(?:±|\+\/-)\s*(\d+(?:\.\d+)?|\.\d+)(?:[eE]([+-]?\d+))?\s*(%?)\s*(.*)$/,
  );
  if (pmMatch?.[1] && pmMatch[3]) {
    const isPct = Boolean(pmMatch[2] || pmMatch[5]);
    const num = parseSciOrDec(`${pmMatch[1]}${isPct ? "%" : ""}`);
    const errRaw = pmMatch[4] ? `${pmMatch[3]}e${pmMatch[4]}` : pmMatch[3];
    const errNum = parseSciOrDec(errRaw);
    if (num && errNum) {
      const tail = (pmMatch[6] ?? "").trim();
      return { num, err: Math.abs(errNum.val), unitRaw: isPct ? "%" : tail };
    }
  }

  const asymMatch = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:\(\s*\+(\d+(?:\.\d+)?)\s*\/\s*-(\d+(?:\.\d+)?)\s*\)|\^\{\+(\d+(?:\.\d+)?)\}_\{-(\d+(?:\.\d+)?)\}|\+(\d+(?:\.\d+)?)\s*\/\s*-(\d+(?:\.\d+)?)|\+(\d+(?:\.\d+)?)\s+-(\d+(?:\.\d+)?))\s*(.*)$/,
  );
  if (asymMatch?.[1]) {
    const num = parseSciOrDec(asymMatch[1]);
    const hiStr = asymMatch[2] ?? asymMatch[4] ?? asymMatch[6] ?? asymMatch[8];
    const loStr = asymMatch[3] ?? asymMatch[5] ?? asymMatch[7] ?? asymMatch[9];
    if (num && hiStr && loStr) {
      const hiE = Number(hiStr);
      const loE = Number(loStr);
      const err = Number.isFinite(hiE) && Number.isFinite(loE) ? Math.max(hiE, loE) : null;
      const tail = (asymMatch[10] ?? "").trim();
      return { num, err, unitRaw: tail };
    }
  }

  const parenErr = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*\(\s*(\d+(?:\.\d+)?)\s*\)\s*(%?)\s*(.*)$/,
  );
  if (parenErr?.[1] && parenErr[2]) {
    const isPct = Boolean(parenErr[3]);
    const num = parseSciOrDec(`${parenErr[1]}${isPct ? "%" : ""}`);
    if (num) {
      const pStr = parenErr[2];
      const err =
        pStr.includes(".") || num.decimals === 0
          ? Number(pStr)
          : Number(pStr) * Math.pow(10, -num.decimals);
      return {
        num,
        err: Number.isFinite(err) ? Math.abs(err) : null,
        unitRaw: isPct ? "%" : (parenErr[4] ?? "").trim(),
      };
    }
  }

  const withUnit = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+|\s*[×xX*]\s*10\s*\^?\s*[+-]?\d+)?)\s*(%?)\s*(pc|kpc|Mpc|ly|mas|μas|uas|arcsec|as|mag|mmag|ppm|ppt|‰|nm|μm|µm|um|Å|A|cm-1|cm\^-1|cm⁻¹|eV|meV|keV|MeV|K|°|deg|rad|d|days?|yr|yrs?|years?|h|hr|hrs|AU|au|R_?☉|R_?sun|R_?⊕|R_?E|R_?J|R_?Jup|M_?☉|M_?sun|L_?☉|L_?sun|dex)\b(.*)$/i,
  );
  if (withUnit?.[1]) {
    const isPct = Boolean(withUnit[2]);
    const num = parseSciOrDec(`${withUnit[1]}${isPct ? "%" : ""}`);
    if (num) {
      return { num, err: null, unitRaw: isPct ? "%" : (withUnit[3] ?? "").trim() };
    }
  }

  const degSym = cleaned.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*°$/);
  if (degSym?.[1]) {
    const num = parseSciOrDec(degSym[1]);
    if (num) return { num, err: null, unitRaw: "°" };
  }

  return null;
}

function parseLeadingNum(raw: string): NumVal | null {
  return parseLeadingNumWithMeta(raw)?.num ?? null;
}

function getHeaderScaleFactor(header: string): number {
  const m = header.match(/(?:×|x|\*)\s*10\s*\^?\s*\(?\s*([−–—+-]?\d+)\s*\)?/i);
  if (m?.[1]) {
    const exp = Number(m[1].replace(/[−–—]/g, "-"));
    if (Number.isInteger(exp) && Math.abs(exp) <= 12) return Math.pow(10, exp);
  }
  const supM = header.match(/(?:×|x|\*)\s*10([⁻⁺+-]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/i);
  if (supM?.[1]) {
    const exp = parseSuperscriptInt(supM[1]);
    if (exp !== null && Math.abs(exp) <= 12) return Math.pow(10, exp);
  }
  return 1;
}

function isLikelyHeaderRow(cells: string[]): boolean {
  let nonEmpty = 0;
  let numeric = 0;
  for (const c of cells) {
    const t = c.trim();
    if (!t) continue;
    nonEmpty++;
    if (parseLeadingNumWithMeta(t) !== null) numeric++;
  }
  return nonEmpty >= 2 && numeric / nonEmpty < 0.45;
}

function buildParsedTable(
  startLine: number,
  caption: string,
  foot: string,
  block: string[][],
): ParsedTable | null {
  if (block.length < 2) return null;
  const working = block.map((row) => [...row]);
  const firstRow = working[0] ?? [];
  const sampleData = working.slice(1).filter((r) => r.filter((c) => c !== "").length >= 2);
  if (
    firstRow.length >= 2 &&
    firstRow[0] !== "" &&
    !STUB_HEADER_CUE.test(firstRow[0] ?? "") &&
    sampleData.length >= 2
  ) {
    const shifted1 = sampleData.filter(
      (r) => r.length === firstRow.length + 1 && parseLeadingNum(r[0] ?? "") === null,
    ).length;
    if (shifted1 / sampleData.length >= 0.65) {
      working[0] = ["", ...firstRow];
    }
  }

  const headerRows: string[][] = [];
  let dataStart = 0;
  while (dataStart < Math.min(3, working.length - 1) && isLikelyHeaderRow(working[dataStart] ?? [])) {
    headerRows.push(working[dataStart] ?? []);
    dataStart++;
  }
  if (headerRows.length === 0) {
    headerRows.push(working[0] ?? []);
    dataStart = 1;
  }
  const rows = working.slice(dataStart);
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

  return { startLine, caption, foot, headerRows, mergedHeaders, leafHeaders, superHeaders, rows };
}

function parseTabTables(text: string): ParsedTable[] {
  const lines = text.split(/\r?\n/);
  const tables: ParsedTable[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) {
      i++;
      continue;
    }
    const startLine = i;
    const rawBlock: string[][] = [];
    while (i < lines.length && (lines[i] ?? "").includes("\t")) {
      const cells = stripTrailingEmpty((lines[i] ?? "").split("\t").map((c) => c.trim()));
      if (cells.length >= 2) rawBlock.push(cells);
      i++;
    }
    if (rawBlock.length < 2) continue;
    const caption = lines
      .slice(Math.max(0, startLine - 5), startLine)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s.length < 400)
      .slice(-3)
      .join(" ");
    const foot = lines
      .slice(i, Math.min(lines.length, i + 4))
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s.length < 400)
      .join(" ");
    const built = buildParsedTable(startLine, caption, foot, rawBlock);
    if (built) tables.push(built);
  }
  return tables;
}

function intervalGap(aLo: number, aHi: number, bLo: number, bHi: number): number {
  if (aHi < bLo) return bLo - aHi;
  if (bHi < aLo) return aLo - bHi;
  return 0;
}

function snippetAt(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 60);
  const end = Math.min(text.length, idx + len + 90);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

export function computeDistanceFromParallaxPc(parallaxMas: number): number {
  if (!Number.isFinite(parallaxMas) || parallaxMas <= 0) return Number.NaN;
  return 1000 / parallaxMas;
}

export function computeDistanceModulus(distancePc: number): number {
  if (!Number.isFinite(distancePc) || distancePc <= 0) return Number.NaN;
  return 5 * Math.log10(distancePc) - 5;
}

export function computeDistanceFromModulusPc(distMod: number): number {
  if (!Number.isFinite(distMod)) return Number.NaN;
  return Math.pow(10, (distMod + 5) / 5);
}

export function computeStefanBoltzmannLuminosity(
  radiusRsun: number,
  teffK: number,
  tSunK = SOLAR_TEFF_K,
): number {
  if (
    !Number.isFinite(radiusRsun) ||
    !Number.isFinite(teffK) ||
    !Number.isFinite(tSunK) ||
    radiusRsun <= 0 ||
    teffK <= 0 ||
    tSunK <= 0
  ) {
    return Number.NaN;
  }
  return radiusRsun * radiusRsun * Math.pow(teffK / tSunK, 4);
}

export function computeTransitDepth(rpRsun: number, rStarRsun: number): number {
  if (!Number.isFinite(rpRsun) || !Number.isFinite(rStarRsun) || rpRsun < 0 || rStarRsun <= 0) {
    return Number.NaN;
  }
  const ratio = rpRsun / rStarRsun;
  return ratio * ratio;
}

export function computeKeplerPeriodYr(semiMajorAu: number, massMsun: number): number {
  if (!Number.isFinite(semiMajorAu) || !Number.isFinite(massMsun) || semiMajorAu <= 0 || massMsun <= 0) {
    return Number.NaN;
  }
  return Math.sqrt(Math.pow(semiMajorAu, 3) / massMsun);
}

export function computeKeplerSemiMajorAu(periodYr: number, massMsun: number): number {
  if (!Number.isFinite(periodYr) || !Number.isFinite(massMsun) || periodYr <= 0 || massMsun <= 0) {
    return Number.NaN;
  }
  return Math.cbrt(massMsun * periodYr * periodYr);
}

export function computePhotonEnergyEvFromNm(wavelengthNm: number): number {
  if (!Number.isFinite(wavelengthNm) || wavelengthNm <= 0) return Number.NaN;
  return HC_EV_NM / wavelengthNm;
}

export function computeWavelengthNmFromEv(energyEv: number): number {
  if (!Number.isFinite(energyEv) || energyEv <= 0) return Number.NaN;
  return HC_EV_NM / energyEv;
}

export function computePhotonEnergyEvFromWavenumberCm1(wavenumberCm1: number): number {
  if (!Number.isFinite(wavenumberCm1) || wavenumberCm1 <= 0) return Number.NaN;
  return (HC_EV_NM * wavenumberCm1) / 1e7;
}

export function computeBeerLambertAbsorbance(transmittanceLinear: number): number {
  if (!Number.isFinite(transmittanceLinear) || transmittanceLinear <= 0) return Number.NaN;
  return -Math.log10(transmittanceLinear);
}

export function computeTransmittanceFromAbsorbance(absorbance: number): number {
  if (!Number.isFinite(absorbance)) return Number.NaN;
  return Math.pow(10, -absorbance);
}

export function computeBraggDSpacing(twoThetaDeg: number, wavelengthA: number): number {
  if (
    !Number.isFinite(twoThetaDeg) ||
    !Number.isFinite(wavelengthA) ||
    twoThetaDeg <= 0 ||
    twoThetaDeg >= 180 ||
    wavelengthA <= 0
  ) {
    return Number.NaN;
  }
  const thetaRad = (twoThetaDeg * Math.PI) / 360;
  return wavelengthA / (2 * Math.sin(thetaRad));
}

export function computeBraggTwoThetaDeg(dSpacingA: number, wavelengthA: number): number {
  if (!Number.isFinite(dSpacingA) || !Number.isFinite(wavelengthA) || dSpacingA <= 0 || wavelengthA <= 0) {
    return Number.NaN;
  }
  const sinTheta = wavelengthA / (2 * dSpacingA);
  if (sinTheta > 1) return Number.NaN;
  return (360 / Math.PI) * Math.asin(sinTheta);
}

export function computeScherrerSizeNm(
  fwhmDeg: number,
  twoThetaDeg: number,
  wavelengthA: number,
  kFactor = 0.9,
): number {
  if (
    !Number.isFinite(fwhmDeg) ||
    !Number.isFinite(twoThetaDeg) ||
    !Number.isFinite(wavelengthA) ||
    !Number.isFinite(kFactor) ||
    fwhmDeg <= 0 ||
    twoThetaDeg <= 0 ||
    twoThetaDeg >= 180 ||
    wavelengthA <= 0 ||
    kFactor <= 0
  ) {
    return Number.NaN;
  }
  const betaRad = (fwhmDeg * Math.PI) / 180;
  const thetaRad = (twoThetaDeg * Math.PI) / 360;
  const dAngstrom = (kFactor * wavelengthA) / (betaRad * Math.cos(thetaRad));
  return dAngstrom / 10;
}

export function computeReducedChi2(chi2: number, dof: number): number {
  if (!Number.isFinite(chi2) || !Number.isFinite(dof) || chi2 < 0 || dof <= 0) return Number.NaN;
  return chi2 / dof;
}

export function computeMinPurity(dimension: number): number {
  if (!Number.isFinite(dimension) || dimension < 1) return Number.NaN;
  return 1 / dimension;
}

export function isChshWithinTsirelson(sVal: number): boolean {
  return Number.isFinite(sVal) && Math.abs(sVal) <= TSIRELSON_BOUND;
}

function detectParallaxToMas(hdrOrUnit: string): number | null {
  const s = hdrOrUnit.toLowerCase();
  if (/(?:^|[\s(/])(?:μas|µas)(?:$|[\s),./])|\b(?:uas|microarcsec)/i.test(s)) return 0.001;
  if (/\b(?:mas|milliarcsec)/i.test(s)) return 1;
  if (/\b(?:arcsec|arcseconds?|as)\b|["″]/.test(s)) return 1000;
  return null;
}

function detectDistanceToPc(hdrOrUnit: string): number | null {
  if (/\bMpc\b/i.test(hdrOrUnit)) return 1e6;
  if (/\bkpc\b/i.test(hdrOrUnit)) return 1e3;
  if (/\b(?:pc|parsecs?)\b/i.test(hdrOrUnit)) return 1;
  if (/\b(?:ly|light[- ]?years?)\b/i.test(hdrOrUnit)) return PARSEC_PER_LY;
  return null;
}

function extractPhotometricBandChar(s: string): string | null {
  const m = s.match(/(?:^|[\s_(])(?:m|M)_?([VGBRIKJUvgbr])(?:\b|\)|$)/);
  return m?.[1] ? m[1].toUpperCase() : null;
}

const BAYESIAN_DISTANCE_CUE =
  /\b(?:bailer[- ]?jones|lutz[- ]?kelker|photogeometric|geometric\s+prior|bayesian\s+(?:distance|inference|estimate)|r_med_geo|r_med_photogeo|r_est|starhorse|astronn|edsd|exponentially\s+decreasing\s+space\s+density)\b/i;

const EXTINCTION_CUE =
  /\b(?:extinction|reddening|interstellar\s+absorption|A_?V|A_?G|A_?K|A_?lambda|de-?reddened\s+using|dust\s+attenuation)\b|A_?λ|E\s*\(\s*B\s*[-−–]\s*V\s*\)/i;

const ZERO_POINT_CUE = /\b(?:zero[- ]?point|lindegren|parallax\s+offset|bias\s+correction)\b/i;

export function scanPhysAstroDistanceParallax(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:parallax(?:es)?|parsecs?|kpc|Mpc|mas\b|distance\s+modulus|m\s*[-−–]\s*M|absolute\s+mag|apparent\s+mag|gaia|hipparcos)\b|[ϖπ]\s*\(|\(\s*pc\s*\)|\bM_[VGBRIKJU]\b/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const docHasExtinction = EXTINCTION_CUE.test(norm);
  const docHasZeroPoint = ZERO_POINT_CUE.test(norm);

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const tables = parseTabTables(norm);

  for (const tbl of tables) {
    const tblCtx = `${tbl.caption} ${tbl.mergedHeaders.join(" ")} ${tbl.foot}`;
    const isBayesianTbl = BAYESIAN_DISTANCE_CUE.test(tblCtx);
    const hasZeroPoint = docHasZeroPoint || ZERO_POINT_CUE.test(tblCtx);
    const tblHasExtinctionCue = EXTINCTION_CUE.test(tblCtx);

    const findCol = (re: RegExp, excludeRe?: RegExp): number =>
      tbl.mergedHeaders.findIndex((h, idx) => {
        const leaf = tbl.leafHeaders[idx] ?? h;
        const clean = leaf.replace(/\s*\([^)]*\)/g, "").trim();
        if (STAT_COL_EXCLUDE_RE.test(leaf)) return false;
        if (excludeRe && (excludeRe.test(h) || excludeRe.test(leaf))) return false;
        return re.test(clean) || re.test(leaf);
      });

    const plxCol = findCol(
      /^(?:parallax|plx|ϖ|π|ω)$/i,
      /\b(?:err|σ|sigma|e_|uncert|snr|s\/n|ratio|offset|zp)\b/i,
    );
    const plxErrCol = tbl.mergedHeaders.findIndex((h, idx) => {
      const leaf = tbl.leafHeaders[idx] ?? h;
      return /\b(?:e_?(?:plx|parallax)|σ_?[ϖπ]|sigma_?(?:plx|parallax)|parallax\s+err(?:or)?|plx\s+err)\b/i.test(
        leaf,
      );
    });
    const distCol = findCol(
      /^(?:d|dist(?:ance)?|d_?(?:plx|inv|pc|kpc|mpc)?|r_?(?:pc|kpc)?)$/i,
      /\b(?:modulus|mod\b|err|σ|sigma|e_|angular|projected|galactocentric|peri|apo|heliocentric\s+vel|radial\s+vel|bailer|geo|photogeo|prior|bayes)\b/i,
    );
    const muCol = findCol(
      /^(?:μ|mu|dm|dist(?:ance)?\s*mod(?:ulus)?|\(?\s*m\s*[-−–]\s*M\s*\)?(?:_?0|0)?)$/i,
      /\b(?:err|σ|sigma|e_|proper\s+motion|pmra|pmdec|μ_?α|μ_?δ|μ_?ra|μ_?dec|mas\/yr)\b/i,
    );
    const appMagCol = tbl.mergedHeaders.findIndex((h, idx) => {
      const leaf = tbl.leafHeaders[idx] ?? h;
      const clean = leaf.replace(/\s*\([^)]*\)/g, "").trim();
      if (STAT_COL_EXCLUDE_RE.test(leaf)) return false;
      if (/\b(?:abs(?:olute)?|bol|mass|m_?sun|M_?☉|metallicity|err|σ|e_)\b/i.test(h)) return false;
      if (/^(?:M|M_?[VGBRIKJU])$/.test(clean)) return false;
      return /^(?:m|m_?[VGBRIKJUvgbrikju]|V|G|K|J|H|B|R|I)$/.test(clean) || /^apparent\s+mag/i.test(clean);
    });
    const absMagCol = tbl.mergedHeaders.findIndex((h, idx) => {
      const leaf = tbl.leafHeaders[idx] ?? h;
      const clean = leaf.replace(/\s*\([^)]*\)/g, "").trim();
      if (STAT_COL_EXCLUDE_RE.test(leaf)) return false;
      if (/\b(?:mass|m_?sun|bol(?:ometric)?|err|e_|apparent)\b|M_?☉|σ/i.test(h)) return false;
      return (
        /^(?:M|M_?[VGBRIKJUvgbrikju])$/.test(clean) ||
        /^abs(?:olute)?\s+mag(?:nitude)?$/i.test(clean)
      );
    });
    const extCol = findCol(
      /^(?:A|A_?[vgbrikjuλ]|A_?lambda|extinction)$/i,
      /\b(?:err|σ|e_|semi[- ]?major|au\b|area|albedo|age|absorb)\b/i,
    );

    const plxHdr = plxCol >= 0 ? (tbl.mergedHeaders[plxCol] ?? "") : "";
    const distHdr = distCol >= 0 ? (tbl.mergedHeaders[distCol] ?? "") : "";
    const muHdr = muCol >= 0 ? (tbl.mergedHeaders[muCol] ?? "") : "";
    const appHdr = appMagCol >= 0 ? (tbl.mergedHeaders[appMagCol] ?? "") : "";
    const absHdr = absMagCol >= 0 ? (tbl.mergedHeaders[absMagCol] ?? "") : "";
    const isTrueModulus = /(?:_?0|true|de-?reddened|intrinsic|corrected)/i.test(muHdr);

    for (let r = 0; r < tbl.rows.length; r++) {
      const row = tbl.rows[r] ?? [];
      const rowLabel = (row[0] ?? "").trim() || `Row ${r + 1}`;
      if (SUMMARY_OR_STAT_ROW_RE.test(rowLabel)) continue;

      let dPcMeta: { val: number; halfUlp: number; raw: string; unitStr: string } | null = null;
      if (distCol >= 0) {
        const dMeta = parseLeadingNumWithMeta(row[distCol] ?? "");
        const dScale = dMeta ? (detectDistanceToPc(dMeta.unitRaw) ?? detectDistanceToPc(distHdr)) : null;
        if (dMeta && dScale !== null && dMeta.num.val > 0) {
          const unitStr = dScale === 1e6 ? "Mpc" : dScale === 1e3 ? "kpc" : dScale === 1 ? "pc" : "ly";
          dPcMeta = {
            val: dMeta.num.val * dScale,
            halfUlp: dMeta.num.halfUlp * dScale,
            raw: dMeta.num.raw,
            unitStr,
          };
        }
      }

      if (plxCol >= 0 && dPcMeta && !isBayesianTbl) {
        const pMeta = parseLeadingNumWithMeta(row[plxCol] ?? "");
        const pScale = pMeta ? (detectParallaxToMas(pMeta.unitRaw) ?? detectParallaxToMas(plxHdr)) : null;
        if (pMeta && pScale !== null && pMeta.num.val > 0) {
          const pMas = pMeta.num.val * pScale;
          const pHalf = pMeta.num.halfUlp * pScale;
          const errColMeta = plxErrCol >= 0 ? parseLeadingNumWithMeta(row[plxErrCol] ?? "") : null;
          const errRaw = pMeta.err ?? errColMeta?.num.val ?? null;
          const errMas = errRaw !== null ? errRaw * pScale : null;
          const relErr = errMas !== null ? errMas / pMas : 0;

          if (relErr <= 0.2 && !(hasZeroPoint && pMas < 1.5)) {
            const zpSlack = hasZeroPoint ? 0.06 : 0;
            const pLo = Math.max(1e-9, pMas - pHalf - zpSlack);
            const pHi = pMas + pHalf + zpSlack;
            const calcPc = computeDistanceFromParallaxPc(pMas);
            const dCalcLo = 1000 / pHi;
            const dCalcHi = 1000 / pLo;
            const gap = intervalGap(
              dPcMeta.val - dPcMeta.halfUlp,
              dPcMeta.val + dPcMeta.halfUlp,
              dCalcLo,
              dCalcHi,
            );
            const relTol = Math.max(0.03 * calcPc, 0.03 * dPcMeta.val);
            if (gap > Math.max(relTol, dPcMeta.halfUlp + 1e-6)) {
              const relDiff = Math.abs(dPcMeta.val - calcPc) / calcPc;
              pushFinding(`plx-dist:${tbl.startLine}:${r}:${pMeta.num.raw}:${dPcMeta.raw}`, {
                id: `phys-astro-plx-${findings.length + 1}`,
                detector: "phys_astro_distance_parallax",
                label: `Parallax-distance closure contradicts d = 1000 / ϖ (${rowLabel})`,
                severity: relDiff > 0.15 ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `ϖ = ${pMeta.num.raw} (${pMas.toFixed(3)} mas), d = ${dPcMeta.raw} ${dPcMeta.unitStr} (${dPcMeta.val.toFixed(2)} pc)`,
                computed: `d = 1000 / ϖ = ${calcPc.toFixed(2)} pc (rounding band [${dCalcLo.toFixed(2)}, ${dCalcHi.toFixed(2)}] pc)`,
                explanation: `For parallax ϖ = ${pMas.toFixed(3)} mas (with σ_ϖ/ϖ ≤ 0.2), direct inversion gives d = 1000 / ϖ = ${calcPc.toFixed(2)} pc, contradicting reported d = ${dPcMeta.val.toFixed(2)} pc.`,
                assumption: "Direct trigonometric parallax inversion d[pc] = 1000 / ϖ[mas] (not Bayesian/Bailer-Jones prior distance).",
              });
            }
          }
        }
      }

      const muMeta = muCol >= 0 ? parseLeadingNumWithMeta(row[muCol] ?? "") : null;
      const extMeta = extCol >= 0 ? parseLeadingNumWithMeta(row[extCol] ?? "") : null;

      if (muMeta && dPcMeta && dPcMeta.val > 0) {
        const allowMuCheck = isTrueModulus || extMeta !== null || (!docHasExtinction && !tblHasExtinctionCue);
        if (allowMuCheck) {
          const dLo = Math.max(1e-9, dPcMeta.val - dPcMeta.halfUlp);
          const dHi = dPcMeta.val + dPcMeta.halfUlp;
          const muCalc = computeDistanceModulus(dPcMeta.val);
          const muCalcLo = computeDistanceModulus(dLo);
          const muCalcHi = computeDistanceModulus(dHi);
          const gapTrue = intervalGap(
            muMeta.num.val - muMeta.num.halfUlp,
            muMeta.num.val + muMeta.num.halfUlp,
            muCalcLo,
            muCalcHi,
          );
          let bestGap = gapTrue;
          if (extMeta !== null) {
            const muAppLo = muCalcLo + extMeta.num.val - extMeta.num.halfUlp;
            const muAppHi = muCalcHi + extMeta.num.val + extMeta.num.halfUlp;
            const gapApp = intervalGap(
              muMeta.num.val - muMeta.num.halfUlp,
              muMeta.num.val + muMeta.num.halfUlp,
              muAppLo,
              muAppHi,
            );
            bestGap = Math.min(gapTrue, gapApp);
          }
          const tol = Math.max(0.05, muMeta.num.halfUlp + 0.02);
          if (bestGap > tol) {
            pushFinding(`mu-dist:${tbl.startLine}:${r}:${muMeta.num.raw}:${dPcMeta.raw}`, {
              id: `phys-astro-mu-${findings.length + 1}`,
              detector: "phys_astro_distance_parallax",
              label: `Distance modulus μ contradicts 5 log₁₀(d) − 5 (${rowLabel})`,
              severity: bestGap > 0.25 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `d = ${dPcMeta.raw} ${dPcMeta.unitStr} (${dPcMeta.val.toFixed(2)} pc), μ = ${muMeta.num.raw} mag${extMeta ? `, A = ${extMeta.num.raw} mag` : ""}`,
              computed: `5 log₁₀(d[pc]) − 5 = ${muCalc.toFixed(3)} mag (band [${muCalcLo.toFixed(3)}, ${muCalcHi.toFixed(3)}])`,
              explanation: `From distance d = ${dPcMeta.val.toFixed(2)} pc, the distance modulus identity 5 log₁₀(d) − 5 yields ${muCalc.toFixed(3)} mag, contradicting reported μ = ${muMeta.num.raw} mag.`,
              assumption: "Standard distance modulus μ = 5 log₁₀(d[pc]) − 5 (extinction accounted for or absent).",
            });
          }
        }
      }

      if (appMagCol >= 0 && absMagCol >= 0 && (dPcMeta || muMeta)) {
        const mMeta = parseLeadingNumWithMeta(row[appMagCol] ?? "");
        const mAbsMeta = parseLeadingNumWithMeta(row[absMagCol] ?? "");
        const appBand = extractPhotometricBandChar(appHdr);
        const absBand = extractPhotometricBandChar(absHdr);
        const bandsCompatible = !appBand || !absBand || appBand === absBand;
        const canCheckMag =
          mMeta &&
          mAbsMeta &&
          bandsCompatible &&
          !/\b(?:k[- ]?corr|bolometric\s+corr)\b/i.test(tblCtx) &&
          (extMeta !== null || (!docHasExtinction && !tblHasExtinctionCue));

        if (canCheckMag && mMeta && mAbsMeta) {
          const extVal = extMeta ? extMeta.num.val : 0;
          const extHalf = extMeta ? extMeta.num.halfUlp : 0;
          const obsMod = mMeta.num.val - mAbsMeta.num.val - extVal;
          const obsHalf = mMeta.num.halfUlp + mAbsMeta.num.halfUlp + extHalf;
          if (dPcMeta) {
            const muCalc = computeDistanceModulus(dPcMeta.val);
            const muCalcLo = computeDistanceModulus(Math.max(1e-9, dPcMeta.val - dPcMeta.halfUlp));
            const muCalcHi = computeDistanceModulus(dPcMeta.val + dPcMeta.halfUlp);
            const gap = intervalGap(obsMod - obsHalf, obsMod + obsHalf, muCalcLo, muCalcHi);
            if (gap > Math.max(0.06, obsHalf + 0.02)) {
              pushFinding(`mag-dist:${tbl.startLine}:${r}:${mMeta.num.raw}:${mAbsMeta.num.raw}:${dPcMeta.raw}`, {
                id: `phys-astro-mag-${findings.length + 1}`,
                detector: "phys_astro_distance_parallax",
                label: `Apparent/absolute magnitudes contradict distance modulus (${rowLabel})`,
                severity: gap > 0.3 ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `m = ${mMeta.num.raw}, M = ${mAbsMeta.num.raw}${extMeta ? `, A = ${extMeta.num.raw}` : ""}, d = ${dPcMeta.raw} ${dPcMeta.unitStr}`,
                computed: `m − M${extMeta ? " − A" : ""} = ${obsMod.toFixed(3)} mag vs 5 log₁₀(d) − 5 = ${muCalc.toFixed(3)} mag`,
                explanation: `The reported magnitudes give m − M${extMeta ? " − A" : ""} = ${obsMod.toFixed(3)} mag, contradicting 5 log₁₀(d[pc]) − 5 = ${muCalc.toFixed(3)} mag for d = ${dPcMeta.val.toFixed(2)} pc.`,
                assumption: "Same photometric passband with extinction either explicitly tabulated or negligible.",
              });
            }
          } else if (muMeta) {
            const gapWithExt = intervalGap(
              obsMod - obsHalf,
              obsMod + obsHalf,
              muMeta.num.val - muMeta.num.halfUlp,
              muMeta.num.val + muMeta.num.halfUlp,
            );
            const obsNoExt = mMeta.num.val - mAbsMeta.num.val;
            const obsNoExtHalf = mMeta.num.halfUlp + mAbsMeta.num.halfUlp;
            const gapNoExt = intervalGap(
              obsNoExt - obsNoExtHalf,
              obsNoExt + obsNoExtHalf,
              muMeta.num.val - muMeta.num.halfUlp,
              muMeta.num.val + muMeta.num.halfUlp,
            );
            const bestGap = extMeta ? Math.min(gapWithExt, gapNoExt) : gapNoExt;
            if (bestGap > Math.max(0.05, obsHalf + 0.02)) {
              pushFinding(`mag-mu:${tbl.startLine}:${r}:${mMeta.num.raw}:${mAbsMeta.num.raw}:${muMeta.num.raw}`, {
                id: `phys-astro-magmu-${findings.length + 1}`,
                detector: "phys_astro_distance_parallax",
                label: `Distance modulus μ contradicts m − M (${rowLabel})`,
                severity: bestGap > 0.25 ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `m = ${mMeta.num.raw}, M = ${mAbsMeta.num.raw}${extMeta ? `, A = ${extMeta.num.raw}` : ""}, μ = ${muMeta.num.raw}`,
                computed: `m − M${extMeta ? " − A" : ""} = ${obsMod.toFixed(3)} mag`,
                explanation: `Reported magnitudes imply distance modulus ${obsMod.toFixed(3)} mag, contradicting reported μ = ${muMeta.num.raw} mag.`,
                assumption: "Same photometric passband for m, M, and μ.",
              });
            }
          }
        }
      }
    }
  }

  const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
  for (const sent of sentences) {
    if (sent.length < 20 || sent.length > 500 || sent.includes("\t")) continue;
    if (BAYESIAN_DISTANCE_CUE.test(sent)) continue;

    const plxM = sent.match(
      /\b(?:parallax|ϖ|π)\s*(?:of|is|was|=|:)\s*(\d+(?:\.\d+)?)\s*(?:(?:±|\+\/-)\s*(\d+(?:\.\d+)?)\s*)?(mas|μas|uas|arcsec)\b/i,
    );
    const distM = sent.match(
      /\b(?:distance|d)\s*(?:of|is|was|=|:|corresponding\s+to)?\s*(\d+(?:\.\d+)?)\s*(?:(?:±|\+\/-)\s*(\d+(?:\.\d+)?)\s*)?(pc|kpc|Mpc|ly)\b/i,
    );
    if (plxM?.[1] && plxM[3] && distM?.[1] && distM[3]) {
      const pNum = parseSciOrDec(plxM[1]);
      const dNum = parseSciOrDec(distM[1]);
      const pScale = detectParallaxToMas(plxM[3]);
      const dScale = detectDistanceToPc(distM[3]);
      if (pNum && dNum && pScale !== null && dScale !== null && pNum.val > 0 && dNum.val > 0) {
        const pMas = pNum.val * pScale;
        const pHalf = pNum.halfUlp * pScale;
        const pErr = plxM[2] ? Number(plxM[2]) * pScale : 0;
        if (pErr / pMas <= 0.2 && !(docHasZeroPoint && pMas < 1.5)) {
          const dPc = dNum.val * dScale;
          const dHalf = dNum.halfUlp * dScale;
          const zpSlack = docHasZeroPoint ? 0.06 : 0;
          const calcPc = computeDistanceFromParallaxPc(pMas);
          const dCalcLo = 1000 / (pMas + pHalf + zpSlack);
          const dCalcHi = 1000 / Math.max(1e-9, pMas - pHalf - zpSlack);
          const gap = intervalGap(dPc - dHalf, dPc + dHalf, dCalcLo, dCalcHi);
          if (gap > Math.max(0.04 * calcPc, 0.04 * dPc, dHalf + 1e-6)) {
            pushFinding(`prose-plx:${plxM[1]}:${distM[1]}:${distM[3]}`, {
              id: `phys-astro-plx-${findings.length + 1}`,
              detector: "phys_astro_distance_parallax",
              label: "Inline parallax-distance closure contradicts d = 1000 / ϖ",
              severity: Math.abs(dPc - calcPc) / calcPc > 0.15 ? "CRITICAL" : "HIGH",
              excerpt: sent.slice(0, 220),
              reported: `ϖ = ${plxM[1]} ${plxM[3]}, d = ${distM[1]} ${distM[3]} (${dPc.toFixed(2)} pc)`,
              computed: `d = 1000 / ϖ = ${calcPc.toFixed(2)} pc`,
              explanation: `Direct parallax inversion of ϖ = ${pMas.toFixed(3)} mas gives d = ${calcPc.toFixed(2)} pc, contradicting stated d = ${distM[1]} ${distM[3]} (${dPc.toFixed(2)} pc).`,
              assumption: "Direct parallax inversion d[pc] = 1000 / ϖ[mas] with σ_ϖ/ϖ ≤ 0.2.",
            });
          }
        }
      }
    }

    const muM = sent.match(
      /(?:distance\s+modulus|\(\s*m\s*[-−–]\s*M\s*\)(?:_?0|0)?|\bμ\b)\s*(?:of|is|was|=|:)\s*([+-]?\d+(?:\.\d+)?)\s*(?:(?:±|\+\/-)\s*\d+(?:\.\d+)?\s*)?(?:mag)?/i,
    );
    if (muM?.[1] && distM?.[1] && distM[3]) {
      const isTrue = /(?:_?0|true\s+distance\s+modulus|de-?reddened)/i.test(sent);
      if (isTrue || !docHasExtinction) {
        const muNum = parseSciOrDec(muM[1]);
        const dNum = parseSciOrDec(distM[1]);
        const dScale = detectDistanceToPc(distM[3]);
        if (muNum && dNum && dScale !== null && dNum.val > 0) {
          const dPc = dNum.val * dScale;
          const dHalf = dNum.halfUlp * dScale;
          const muCalc = computeDistanceModulus(dPc);
          const muLo = computeDistanceModulus(Math.max(1e-9, dPc - dHalf));
          const muHi = computeDistanceModulus(dPc + dHalf);
          const gap = intervalGap(
            muNum.val - muNum.halfUlp,
            muNum.val + muNum.halfUlp,
            muLo,
            muHi,
          );
          if (gap > Math.max(0.06, muNum.halfUlp + 0.02)) {
            pushFinding(`prose-mu:${muM[1]}:${distM[1]}:${distM[3]}`, {
              id: `phys-astro-mu-${findings.length + 1}`,
              detector: "phys_astro_distance_parallax",
              label: "Inline distance modulus μ contradicts 5 log₁₀(d) − 5",
              severity: gap > 0.25 ? "CRITICAL" : "HIGH",
              excerpt: sent.slice(0, 220),
              reported: `μ = ${muM[1]} mag, d = ${distM[1]} ${distM[3]} (${dPc.toFixed(2)} pc)`,
              computed: `5 log₁₀(d[pc]) − 5 = ${muCalc.toFixed(3)} mag`,
              explanation: `For distance d = ${dPc.toFixed(2)} pc, the distance modulus 5 log₁₀(d) − 5 is ${muCalc.toFixed(3)} mag, contradicting reported μ = ${muM[1]} mag.`,
              assumption: "True (unreddened) distance modulus μ = 5 log₁₀(d[pc]) − 5.",
            });
          }
        }
      }
    }
  }

  return findings;
}

function detectPlanetRadiusToRsunBand(hdrOrUnit: string): [number, number] | null {
  if (/(?:R_?\s*⊕|R_?\s*earth|R_?\s*E\b|earth\s+radi)/i.test(hdrOrUnit)) {
    return [0.00914, 0.00918];
  }
  if (/(?:R_?\s*J(?:up)?\b|jupiter\s+radi)/i.test(hdrOrUnit)) {
    return [0.1003, 0.1029];
  }
  if (/(?:R_?\s*☉|R_?\s*sun|R_?\s*⊙|solar\s+radi)/i.test(hdrOrUnit)) {
    return [1, 1];
  }
  return null;
}

function detectTransitDepthScale(hdrOrUnit: string, isPercentCell: boolean): number | null {
  if (isPercentCell || /%|percent/i.test(hdrOrUnit)) return 1e-2;
  if (/\bppm\b/i.test(hdrOrUnit)) return 1e-6;
  if (/\bppt\b|‰/i.test(hdrOrUnit)) return 1e-3;
  if (/\b(?:mmag|mag)\b/i.test(hdrOrUnit)) return null;
  return 1;
}

function detectPeriodToYr(hdrOrUnit: string): number | null {
  if (/\b(?:yr|yrs|years?)\b/i.test(hdrOrUnit)) return 1;
  if (/\b(?:d|days?)\b/i.test(hdrOrUnit)) return 1 / DAYS_PER_YEAR;
  if (/\b(?:h|hr|hrs|hours?)\b/i.test(hdrOrUnit)) return 1 / (DAYS_PER_YEAR * 24);
  return null;
}

export function scanPhysAstroStellarExoplanet(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:teff|t_?eff|effective\s+temp|luminosity|transit\s+depth|exoplanet|kepler|semi[- ]?major|orbital\s+period|R_?J|R_?sun|M_?sun|L_?sun|AU)\b|R_?☉|M_?☉|L_?☉|R_?⊕/i.test(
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

  const tables = parseTabTables(norm);

  for (const tbl of tables) {
    const tblCtx = `${tbl.caption} ${tbl.mergedHeaders.join(" ")} ${tbl.foot}`;
    const hasGrazingCue = /\bgrazing\b/i.test(tblCtx);
    const hasLimbOrDilution = /\b(?:limb[- ]?dark|dilut|blend|third[- ]?light|contaminat)\b/i.test(tblCtx);
    const hasBinaryCue =
      /\b(?:binary|eclipsing\s+binary|spectroscopic\s+binary|companion\s+mass|M_?2|secondary\s+mass|mass\s+ratio\s+q)\b/i.test(
        tblCtx,
      );

    const findCol = (re: RegExp, excludeRe?: RegExp): number =>
      tbl.mergedHeaders.findIndex((h, idx) => {
        const leaf = tbl.leafHeaders[idx] ?? h;
        const clean = leaf.replace(/\s*\([^)]*\)/g, "").trim();
        if (STAT_COL_EXCLUDE_RE.test(leaf)) return false;
        if (excludeRe && (excludeRe.test(h) || excludeRe.test(leaf))) return false;
        return re.test(clean) || re.test(leaf);
      });

    const rStarCol = findCol(
      /^(?:R|R_?[★*s]|R_?star|R_?★\/R_?☉|R\/R_?☉|R\/R_?sun|stellar\s+radius|radius)$/i,
      /\b(?:planet|R_?p\b|R_?⊕|R_?J|earth|jup|ratio|R_?p\/R|log\s*R|err|σ|e_|orbital|virial|half[- ]?light)\b/i,
    );
    const teffCol = findCol(
      /^(?:T_?eff|Teff|effective\s+temp(?:erature)?|log\s*T_?eff)$/i,
      /\b(?:eq|equilibrium|planet|T_?p\b|err|σ|e_)\b/i,
    );
    const lumLinCol = findCol(
      /^(?:L|L_?[★*s]|L_?bol|L_?star|L\/L_?☉|L\/L_?sun|luminosity)$/i,
      /\b(?:log|L_?X|X[- ]?ray|L_?IR|L_?FIR|L_?UV|L_?radio|L_?Ha|L_?Hα|L_?acc|L_?disk|L_?line|erg|err|σ|e_)\b/i,
    );
    const lumLogCol = findCol(
      /^(?:log(?:10)?\s*\(?\s*L(?:\/L_?[☉⊙s]|_?bol|\/L_?sun)?\s*\)?)$/i,
      /\b(?:L_?X|X[- ]?ray|L_?IR|L_?FIR|L_?UV|L_?radio|L_?Ha|L_?Hα|L_?acc|L_?disk|L_?line|erg|err|σ|e_)\b/i,
    );

    const rpCol = findCol(
      /^(?:R_?p|Rp|planet\s+radius|R_?p\s*\/\s*R_?[⊕J]|R_?pl)$/i,
      /\b(?:R_?p\s*\/\s*R_?[★*s]|ratio|err|σ|e_)\b/i,
    );
    const rpRsCol = findCol(
      /^(?:R_?p\s*\/\s*R_?[★*s]|Rp\/R\*|k|radius\s+ratio)$/i,
      /\b(?:squared|\^2|²|err|σ|e_|kepler|boltzmann)\b/i,
    );
    const depthCol = findCol(
      /^(?:δ|delta|transit\s+depth|depth|\(?R_?p\s*\/\s*R_?[★*s]\)?\s*(?:\^2|²))$/i,
      /\b(?:secondary|eclipse|occult|err|σ|e_|optical\s+depth|tau|τ)\b/i,
    );
    const impactBCol = findCol(/^(?:b|impact\s+param(?:eter)?)$/i, /\b(?:mag|band|err|σ|e_)\b/i);

    const periodCol = findCol(
      /^(?:P|P_?orb|period|orbital\s+period)$/i,
      /\b(?:rot|rotation|spin|pulsation|p[- ]?val|prob|err|σ|e_|log\s*P)\b/i,
    );
    const semiMajorCol = findCol(
      /^(?:a|semi[- ]?major\s+axis)$/i,
      /\b(?:a\s*\/\s*R|extinction|A_?V|albedo|age|absorb|err|σ|e_)\b/i,
    );
    const massStarCol = findCol(
      /^(?:M|M_?[★*s]|M_?star|M_?tot|M\/M_?☉|M\/M_?sun|stellar\s+mass|host\s+mass|mass)$/i,
      /\b(?:M_?p\b|planet|M_?J|M_?⊕|M_?E|abs|mag|metallicity|err|σ|e_|sin\s*i)\b/i,
    );

    const rStarHdr = rStarCol >= 0 ? (tbl.mergedHeaders[rStarCol] ?? "") : "";
    const teffHdr = teffCol >= 0 ? (tbl.mergedHeaders[teffCol] ?? "") : "";
    const rpHdr = rpCol >= 0 ? (tbl.mergedHeaders[rpCol] ?? "") : "";
    const depthHdr = depthCol >= 0 ? (tbl.mergedHeaders[depthCol] ?? "") : "";
    const periodHdr = periodCol >= 0 ? (tbl.mergedHeaders[periodCol] ?? "") : "";
    const semiMajorHdr = semiMajorCol >= 0 ? (tbl.mergedHeaders[semiMajorCol] ?? "") : "";
    const massStarHdr = massStarCol >= 0 ? (tbl.mergedHeaders[massStarCol] ?? "") : "";

    const isLogTeff = /\blog(?:10)?\b/i.test(teffHdr);
    const rStarIsRsun =
      rStarCol >= 0 &&
      (/(?:R_?\s*☉|R_?\s*sun|R_?\s*⊙|solar)/i.test(rStarHdr) ||
        !/(?:R_?\s*⊕|R_?\s*J|km\b|cm\b|AU\b|pc\b|kpc\b)/i.test(rStarHdr));
    const massIsMsun =
      massStarCol >= 0 &&
      (/(?:M_?\s*☉|M_?\s*sun|M_?\s*⊙|solar)/i.test(massStarHdr) ||
        !/(?:M_?\s*⊕|M_?\s*J|kg\b|g\b)/i.test(massStarHdr));
    const aIsAu =
      semiMajorCol >= 0 &&
      /\bAU\b/i.test(semiMajorHdr);
    const explicitDepthFormula = /\(\s*R_?p\s*\/\s*R_?[★*s]\s*\)\s*(?:\^2|²)/i.test(depthHdr);

    for (let r = 0; r < tbl.rows.length; r++) {
      const row = tbl.rows[r] ?? [];
      const rowLabel = (row[0] ?? "").trim() || `Row ${r + 1}`;
      if (SUMMARY_OR_STAT_ROW_RE.test(rowLabel)) continue;

      if (rStarCol >= 0 && teffCol >= 0 && (lumLinCol >= 0 || lumLogCol >= 0) && rStarIsRsun) {
        const rMeta = parseLeadingNumWithMeta(row[rStarCol] ?? "");
        const tMeta = parseLeadingNumWithMeta(row[teffCol] ?? "");
        if (rMeta && tMeta && rMeta.num.val > 0) {
          const tVal = isLogTeff ? Math.pow(10, tMeta.num.val) : tMeta.num.val;
          const tLo = isLogTeff
            ? Math.pow(10, tMeta.num.val - tMeta.num.halfUlp)
            : Math.max(100, tMeta.num.val - tMeta.num.halfUlp);
          const tHi = isLogTeff
            ? Math.pow(10, tMeta.num.val + tMeta.num.halfUlp)
            : tMeta.num.val + tMeta.num.halfUlp;
          const rLo = Math.max(1e-6, rMeta.num.val - rMeta.num.halfUlp);
          const rHi = rMeta.num.val + rMeta.num.halfUlp;

          if (tVal >= 1500 && tVal <= 100000 && rMeta.num.val < 3000) {
            const lCalc = computeStefanBoltzmannLuminosity(rMeta.num.val, tVal, SOLAR_TEFF_K);
            const lCalcLo = computeStefanBoltzmannLuminosity(rLo, tLo, 5780);
            const lCalcHi = computeStefanBoltzmannLuminosity(rHi, tHi, 5770);

            const relErrR = rMeta.err ? rMeta.err / rMeta.num.val : 0;
            const relErrT = tMeta.err && !isLogTeff ? tMeta.err / tVal : 0;
            const hasLargeUncertainty = relErrR > 0.15 || relErrT > 0.08;

            const lLogMeta = lumLogCol >= 0 ? parseLeadingNumWithMeta(row[lumLogCol] ?? "") : null;
            if (lLogMeta) {
              const logCalc = Math.log10(lCalc);
              const logLo = Math.log10(Math.max(1e-12, lCalcLo));
              const logHi = Math.log10(Math.max(1e-12, lCalcHi));
              const gap = intervalGap(
                lLogMeta.num.val - lLogMeta.num.halfUlp,
                lLogMeta.num.val + lLogMeta.num.halfUlp,
                logLo,
                logHi,
              );
              const dexTol = hasLargeUncertainty ? 0.12 : 0.04;
              if (gap > Math.max(dexTol, lLogMeta.num.halfUlp + 0.015)) {
                pushFinding(`sb-log:${tbl.startLine}:${r}:${rMeta.num.raw}:${tMeta.num.raw}:${lLogMeta.num.raw}`, {
                  id: `phys-astro-sb-${findings.length + 1}`,
                  detector: "phys_astro_stellar_exoplanet",
                  label: `Stefan-Boltzmann log(L/L☉) contradicts R and T_eff (${rowLabel})`,
                  severity: gap > 0.15 ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `R = ${rMeta.num.raw} R☉, T_eff = ${tMeta.num.raw}${isLogTeff ? " (log K)" : " K"}, log(L/L☉) = ${lLogMeta.num.raw}`,
                  computed: `log₁₀[(R/R☉)²(T_eff/5772)⁴] = ${logCalc.toFixed(3)} (band [${logLo.toFixed(3)}, ${logHi.toFixed(3)}])`,
                  explanation: `Stefan-Boltzmann closure gives log₁₀(L/L☉) = ${logCalc.toFixed(3)} from R = ${rMeta.num.raw} R☉ and T_eff = ${tVal.toFixed(0)} K, contradicting reported ${lLogMeta.num.raw}.`,
                  assumption: "Bolometric stellar luminosity L/L☉ = (R/R☉)²(T_eff/5772 K)⁴ with T☉ ∈ [5770, 5780] K.",
                });
              }
            }

            const lLinMeta = lumLinCol >= 0 ? parseLeadingNumWithMeta(row[lumLinCol] ?? "") : null;
            if (lLinMeta && lLinMeta.num.val > 0) {
              const gap = intervalGap(
                lLinMeta.num.val - lLinMeta.num.halfUlp,
                lLinMeta.num.val + lLinMeta.num.halfUlp,
                lCalcLo,
                lCalcHi,
              );
              const relTol = (hasLargeUncertainty ? 0.18 : 0.06) * Math.max(lCalc, lLinMeta.num.val);
              if (gap > Math.max(relTol, lLinMeta.num.halfUlp + 1e-6)) {
                const ratio = lLinMeta.num.val / lCalc;
                pushFinding(`sb-lin:${tbl.startLine}:${r}:${rMeta.num.raw}:${tMeta.num.raw}:${lLinMeta.num.raw}`, {
                  id: `phys-astro-sb-${findings.length + 1}`,
                  detector: "phys_astro_stellar_exoplanet",
                  label: `Stefan-Boltzmann luminosity contradicts R²(T_eff/5772)⁴ (${rowLabel})`,
                  severity: ratio > 1.35 || ratio < 0.7 ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `R = ${rMeta.num.raw} R☉, T_eff = ${tMeta.num.raw}${isLogTeff ? " (log K)" : " K"}, L = ${lLinMeta.num.raw} L☉`,
                  computed: `L/L☉ = (R/R☉)²(T_eff/5772)⁴ = ${lCalc.toFixed(3)} L☉ (band [${lCalcLo.toFixed(3)}, ${lCalcHi.toFixed(3)}])`,
                  explanation: `From R = ${rMeta.num.raw} R☉ and T_eff = ${tVal.toFixed(0)} K, Stefan-Boltzmann yields L = ${lCalc.toFixed(3)} L☉, contradicting reported L = ${lLinMeta.num.raw} L☉.`,
                  assumption: "Bolometric stellar luminosity L/L☉ = (R/R☉)²(T_eff/5772 K)⁴ with T☉ ∈ [5770, 5780] K.",
                });
              }
            }
          }
        }
      }

      if (depthCol >= 0 && !hasGrazingCue && (rpRsCol >= 0 || (rpCol >= 0 && rStarCol >= 0 && rStarIsRsun))) {
        const bMeta = impactBCol >= 0 ? parseLeadingNumWithMeta(row[impactBCol] ?? "") : null;
        if (!bMeta || bMeta.num.val <= 0.85) {
          const dMeta = parseLeadingNumWithMeta(row[depthCol] ?? "");
          const depthScale = dMeta
            ? detectTransitDepthScale(dMeta.unitRaw || depthHdr, dMeta.num.isPercent)
            : null;
          if (dMeta && depthScale !== null && dMeta.num.val > 0) {
            const repFrac = dMeta.num.val * depthScale;
            const repHalf = dMeta.num.halfUlp * depthScale;
            let kLo = Number.NaN;
            let kHi = Number.NaN;
            let kMid = Number.NaN;
            let sourceDesc = "";

            if (rpRsCol >= 0) {
              const kMeta = parseLeadingNumWithMeta(row[rpRsCol] ?? "");
              if (kMeta && kMeta.num.val > 0 && kMeta.num.val < 0.8) {
                kMid = kMeta.num.val;
                kLo = Math.max(0, kMeta.num.val - kMeta.num.halfUlp);
                kHi = kMeta.num.val + kMeta.num.halfUlp;
                sourceDesc = `R_p/R_* = ${kMeta.num.raw}`;
              }
            } else if (rpCol >= 0 && rStarCol >= 0) {
              const rpMeta = parseLeadingNumWithMeta(row[rpCol] ?? "");
              const rsMeta = parseLeadingNumWithMeta(row[rStarCol] ?? "");
              const convBand = rpMeta ? detectPlanetRadiusToRsunBand(rpMeta.unitRaw || rpHdr) : null;
              if (rpMeta && rsMeta && convBand && rpMeta.num.val > 0 && rsMeta.num.val > 0) {
                const rpLoRsun = Math.max(0, rpMeta.num.val - rpMeta.num.halfUlp) * convBand[0];
                const rpHiRsun = (rpMeta.num.val + rpMeta.num.halfUlp) * convBand[1];
                const rpMidRsun = rpMeta.num.val * (0.5 * (convBand[0] + convBand[1]));
                const rsLo = Math.max(1e-6, rsMeta.num.val - rsMeta.num.halfUlp);
                const rsHi = rsMeta.num.val + rsMeta.num.halfUlp;
                kMid = rpMidRsun / rsMeta.num.val;
                kLo = rpLoRsun / rsHi;
                kHi = rpHiRsun / rsLo;
                sourceDesc = `R_p = ${rpMeta.num.raw} (${rpMeta.unitRaw || rpHdr}), R_* = ${rsMeta.num.raw} R☉`;
              }
            }

            if (Number.isFinite(kMid) && kMid > 0 && kMid < 0.8 && repFrac < 0.8) {
              const calcDepth = kMid * kMid;
              const calcLo = kLo * kLo;
              const calcHi = kHi * kHi;
              const gap = intervalGap(repFrac - repHalf, repFrac + repHalf, calcLo, calcHi);
              const skipDilutedDeficit = hasLimbOrDilution && !explicitDepthFormula && repFrac < calcDepth;
              const relMargin = explicitDepthFormula ? 0.04 : hasLimbOrDilution ? 0.28 : 0.12;
              if (!skipDilutedDeficit && gap > Math.max(relMargin * calcDepth, relMargin * repFrac, repHalf + 1e-8)) {
                const depthUnitLabel =
                  depthScale === 1e-6 ? "ppm" : depthScale === 1e-2 ? "%" : depthScale === 1e-3 ? "ppt" : "";
                const calcInUnit = calcDepth / depthScale;
                pushFinding(`transit:${tbl.startLine}:${r}:${dMeta.num.raw}:${kMid.toFixed(4)}`, {
                  id: `phys-astro-transit-${findings.length + 1}`,
                  detector: "phys_astro_stellar_exoplanet",
                  label: `Exoplanet transit depth contradicts (R_p / R_*)² (${rowLabel})`,
                  severity: Math.abs(repFrac - calcDepth) / calcDepth > 0.3 ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${sourceDesc}, δ = ${dMeta.num.raw}${depthUnitLabel ? ` ${depthUnitLabel}` : ""}`,
                  computed: `(R_p / R_*)² = ${calcInUnit.toFixed(depthScale === 1e-6 ? 1 : 4)}${depthUnitLabel ? ` ${depthUnitLabel}` : ""} (${(calcDepth * 1e6).toFixed(1)} ppm)`,
                  explanation: `From ${sourceDesc}, geometric transit depth δ = (R_p / R_*)² = ${(calcDepth * 1e6).toFixed(1)} ppm (${(calcDepth * 100).toFixed(4)}%), contradicting reported ${(repFrac * 1e6).toFixed(1)} ppm.`,
                  assumption: "Non-grazing (b ≤ 0.85), undiluted geometric transit depth δ = (R_p / R_*)².",
                });
              }
            }
          }
        }
      }

      if (periodCol >= 0 && semiMajorCol >= 0 && massStarCol >= 0 && aIsAu && massIsMsun && !hasBinaryCue) {
        const pMeta = parseLeadingNumWithMeta(row[periodCol] ?? "");
        const aMeta = parseLeadingNumWithMeta(row[semiMajorCol] ?? "");
        const mMeta = parseLeadingNumWithMeta(row[massStarCol] ?? "");
        const pToYr = pMeta ? detectPeriodToYr(pMeta.unitRaw || periodHdr) : null;
        if (pMeta && aMeta && mMeta && pToYr !== null && pMeta.num.val > 0 && aMeta.num.val > 0 && mMeta.num.val > 0) {
          const pYr = pMeta.num.val * pToYr;
          const pHalfYr = pMeta.num.halfUlp * pToYr;
          const aLo = Math.max(1e-8, aMeta.num.val - aMeta.num.halfUlp);
          const aHi = aMeta.num.val + aMeta.num.halfUlp;
          const mLo = Math.max(1e-6, mMeta.num.val - mMeta.num.halfUlp);
          const mHi = mMeta.num.val + mMeta.num.halfUlp;
          const pCalcYr = computeKeplerPeriodYr(aMeta.num.val, mMeta.num.val);
          const pCalcLo = computeKeplerPeriodYr(aLo, mHi);
          const pCalcHi = computeKeplerPeriodYr(aHi, mLo);
          const gap = intervalGap(pYr - pHalfYr, pYr + pHalfYr, pCalcLo, pCalcHi);
          if (gap > Math.max(0.05 * pCalcYr, 0.05 * pYr, pHalfYr + 1e-8)) {
            const aCalcAu = computeKeplerSemiMajorAu(pYr, mMeta.num.val);
            const unitOut = pToYr === 1 ? "yr" : "d";
            const pCalcInUnit = pCalcYr / pToYr;
            pushFinding(`kepler:${tbl.startLine}:${r}:${pMeta.num.raw}:${aMeta.num.raw}:${mMeta.num.raw}`, {
              id: `phys-astro-kepler-${findings.length + 1}`,
              detector: "phys_astro_stellar_exoplanet",
              label: `Kepler's third law P² = a³ / M_* violated (${rowLabel})`,
              severity: Math.abs(pYr - pCalcYr) / pCalcYr > 0.2 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `P = ${pMeta.num.raw} ${unitOut}, a = ${aMeta.num.raw} AU, M_* = ${mMeta.num.raw} M☉`,
              computed: `P = √(a³/M_*) = ${pCalcInUnit.toFixed(3)} ${unitOut} (equivalently a = ${aCalcAu.toFixed(4)} AU)`,
              explanation: `Kepler's third law P[yr]² = a[AU]³ / (M_*/M☉) predicts P = ${pCalcInUnit.toFixed(3)} ${unitOut} (a = ${aCalcAu.toFixed(4)} AU), contradicting reported P = ${pMeta.num.raw} ${unitOut} and a = ${aMeta.num.raw} AU.`,
              assumption: "Keplerian orbit with M_planet ≪ M_* and host mass in M☉, semi-major axis in AU.",
            });
          }
        }
      }
    }
  }

  return findings;
}

function detectWavelengthToNm(hdrOrUnit: string): { kind: "length"; factor: number } | { kind: "wavenumber" } | null {
  const s = hdrOrUnit.trim();
  if (/\bcm\s*(?:\^?\s*-?\s*1|⁻¹)/i.test(s) || /\bwavenumber\b/i.test(s)) {
    return { kind: "wavenumber" };
  }
  if (/(?:^|[\s(/])(?:μm|µm)(?:$|[\s),./])|\b(?:um|microns?|micrometers?)\b/i.test(s)) {
    return { kind: "length", factor: 1000 };
  }
  if (/\bnm\b|\bnanometers?\b/i.test(s)) return { kind: "length", factor: 1 };
  if (/(?:^|[\s(/])Å(?:$|[\s),./])|\bangstroms?\b/i.test(s)) return { kind: "length", factor: 0.1 };
  return null;
}

function detectEnergyToEv(hdrOrUnit: string): number | null {
  if (/\bmeV\b/.test(hdrOrUnit)) return 1e-3;
  if (/\bkeV\b/.test(hdrOrUnit)) return 1e3;
  if (/\bMeV\b/.test(hdrOrUnit)) return 1e6;
  if (/\beV\b/.test(hdrOrUnit)) return 1;
  return null;
}

const NON_PHOTON_ENERGY_CUE =
  /\b(?:binding|kinetic|activation|work\s+function|ionization|fermi|urbach|trap|barrier|stokes|shift|splitting|fwhm|linewidth|bandwidth|cohesive|formation|adsorption|surface\s+energy|free\s+energy|gibbs|enthalpy)\b/i;

const OPTICAL_GAIN_CUE = /\b(?:gain|amplif|lasing|laser\s+gain|stimulated\s+emission|active\s+medium)\b/i;
const SCATTERING_LOSS_CUE = /\b(?:scatter\w*|haze|diffuse\s+(?:scatter\w*|loss|reflect\w*|transmi\w*)|diffract\w*|stray\s+light|parasitic\s+loss)\b/i;

export function scanPhysOpticsPhotonics(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:wavelength|wavenumber|photon\s+energy|band\s*gap|reflectance|transmittance|absorptance|absorbance|optical\s+density|beer[- ]?lambert|cm-1|nm|eV)\b|cm⁻¹|μm|µm/i.test(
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

  const tables = parseTabTables(norm);

  for (const tbl of tables) {
    const tblCtx = `${tbl.caption} ${tbl.mergedHeaders.join(" ")} ${tbl.foot}`;
    const hasGain = OPTICAL_GAIN_CUE.test(tblCtx);
    const hasScatter = SCATTERING_LOSS_CUE.test(tblCtx);
    const hasNapierian = /\b(?:napierian|natural\s+log|ln\s*\(\s*1\s*\/\s*T\s*\)|-ln\s*\(?T\)?)\b/i.test(
      `${tblCtx} ${norm.slice(0, 4000)}`,
    );

    const findCol = (re: RegExp, excludeRe?: RegExp): number =>
      tbl.mergedHeaders.findIndex((h, idx) => {
        const leaf = tbl.leafHeaders[idx] ?? h;
        const clean = leaf.replace(/\s*\([^)]*\)/g, "").trim();
        if (STAT_COL_EXCLUDE_RE.test(leaf)) return false;
        if (excludeRe && (excludeRe.test(h) || excludeRe.test(leaf))) return false;
        return re.test(clean) || re.test(leaf);
      });

    const wlCol = findCol(
      /^(?:λ|lambda|wavelength|λ_?(?:g|edge|onset|cut[- ]?off|0|p|peak|max|em|ex)?|wavenumber|ν̃|k|absorption\s+edge|band\s*edge)$/i,
      /\b(?:err|σ|fwhm|width|shift|stokes|range|ex(?:citation)?\s*\/\s*em)\b/i,
    );
    const enCol = findCol(
      /^(?:E|E_?(?:g|gap|ph|photon|peak|max|0)?|hν|hv|photon\s+energy|band\s*gap|optical\s+band\s*gap|transition\s+energy)$/i,
      NON_PHOTON_ENERGY_CUE,
    );

    const rCol = findCol(
      /^(?:R|reflectance|reflectivity|R\s*\(%\))$/i,
      /\b(?:R2|R²|R\^2|R_?wp|R_?p|R_?exp|R_?sun|R_?☉|radius|resistance|ratio|correlation|rate|recovery|removal|err)\b/i,
    );
    const tCol = findCol(
      /^(?:T|transmittance|transmission|T\s*\(%\))$/i,
      /\b(?:temp|T_?eff|T_?g|T_?m|T_?c|time|thickness|t[- ]?stat|t[- ]?val|tesla|err)\b/i,
    );
    const aCol = findCol(
      /^(?:A|absorptance|absorbance|absorption|OD|optical\s+density|A\s*\(%\))$/i,
      /\b(?:area|ampere|angstrom|extinction|semi[- ]?major|activity|accuracy|alpha|err)\b/i,
    );

    const wlHdr = wlCol >= 0 ? (tbl.mergedHeaders[wlCol] ?? "") : "";
    const enHdr = enCol >= 0 ? (tbl.mergedHeaders[enCol] ?? "") : "";
    const wlUnitSpec = wlCol >= 0 ? detectWavelengthToNm(wlHdr) : null;
    const enScale = enCol >= 0 ? detectEnergyToEv(enHdr) : null;

    const wlIsPeak = /λ_?(?:max|peak)\b|\b(?:peak|max)\s+wavelength\b/i.test(wlHdr);
    const enIsGap = /\b(?:E_?g|E_?gap|band\s*gap)\b/i.test(enHdr);
    const wlIsExcitation = /\b(?:ex(?:citation)?|pump)\b/i.test(wlHdr);
    const enIsEmission = /\b(?:em(?:ission)?|pl\b|photolum|fluorescen)\b/i.test(enHdr);
    const compatibleWlEn = !(wlIsPeak && enIsGap) && !(wlIsExcitation && enIsEmission);

    const rHdr = rCol >= 0 ? (tbl.mergedHeaders[rCol] ?? "") : "";
    const tHdr = tCol >= 0 ? (tbl.mergedHeaders[tCol] ?? "") : "";
    const aHdr = aCol >= 0 ? (tbl.mergedHeaders[aCol] ?? "") : "";
    const aHeaderExplicitAbsorptance = /\b(?:absorptance|absorption\s*\(%\)|%)\b/i.test(aHdr);
    const aHeaderExplicitBeerLambert =
      !aHeaderExplicitAbsorptance && /\b(?:absorbance|optical\s+density|OD|a\.u\.)\b/i.test(aHdr);

    const rValsAll =
      rCol >= 0
        ? tbl.rows.map((row) => parseLeadingNum(row[rCol] ?? "")?.val).filter((v): v is number => v !== undefined)
        : [];
    const tValsAll =
      tCol >= 0
        ? tbl.rows.map((row) => parseLeadingNum(row[tCol] ?? "")?.val).filter((v): v is number => v !== undefined)
        : [];
    const aValsAll =
      aCol >= 0
        ? tbl.rows.map((row) => parseLeadingNum(row[aCol] ?? "")?.val).filter((v): v is number => v !== undefined)
        : [];
    const rPctCol = /%|percent/i.test(rHdr) || (rValsAll.length >= 1 && rValsAll.some((v) => v > 1.05 && v <= 105));
    const tPctCol = /%|percent/i.test(tHdr) || (tValsAll.length >= 1 && tValsAll.some((v) => v > 1.05 && v <= 105));
    const aPctCol =
      /%|percent/i.test(aHdr) ||
      (!aHeaderExplicitBeerLambert && rPctCol && tPctCol && aValsAll.some((v) => v > 1.5 && v <= 105));

    for (let r = 0; r < tbl.rows.length; r++) {
      const row = tbl.rows[r] ?? [];
      const rowLabel = (row[0] ?? "").trim() || `Row ${r + 1}`;
      if (SUMMARY_OR_STAT_ROW_RE.test(rowLabel)) continue;

      if (wlCol >= 0 && enCol >= 0 && compatibleWlEn) {
        const wlMeta = parseLeadingNumWithMeta(row[wlCol] ?? "");
        const enMeta = parseLeadingNumWithMeta(row[enCol] ?? "");
        const rowWlSpec = wlMeta ? (detectWavelengthToNm(wlMeta.unitRaw) ?? wlUnitSpec) : null;
        const rowEnScale = enMeta ? (detectEnergyToEv(enMeta.unitRaw) ?? enScale) : null;
        if (wlMeta && enMeta && rowWlSpec && rowEnScale !== null && wlMeta.num.val > 0 && enMeta.num.val > 0) {
          const repEv = enMeta.num.val * rowEnScale;
          const repHalfEv = enMeta.num.halfUlp * rowEnScale;
          let calcEv = Number.NaN;
          let calcLo = Number.NaN;
          let calcHi = Number.NaN;
          let wlDesc = "";

          if (rowWlSpec.kind === "length") {
            const wlNm = wlMeta.num.val * rowWlSpec.factor;
            const wlHalfNm = wlMeta.num.halfUlp * rowWlSpec.factor;
            calcEv = computePhotonEnergyEvFromNm(wlNm);
            calcLo = 1239.7 / (wlNm + wlHalfNm);
            calcHi = 1240.2 / Math.max(1e-9, wlNm - wlHalfNm);
            wlDesc = `${wlMeta.num.raw} ${rowWlSpec.factor === 1000 ? "μm" : rowWlSpec.factor === 0.1 ? "Å" : "nm"}`;
          } else {
            const wn = wlMeta.num.val;
            const wnHalf = wlMeta.num.halfUlp;
            calcEv = computePhotonEnergyEvFromWavenumberCm1(wn);
            calcLo = (1239.7 * Math.max(1e-9, wn - wnHalf)) / 1e7;
            calcHi = (1240.2 * (wn + wnHalf)) / 1e7;
            wlDesc = `${wlMeta.num.raw} cm⁻¹`;
          }

          const gap = intervalGap(repEv - repHalfEv, repEv + repHalfEv, calcLo, calcHi);
          if (gap > Math.max(0.02 * calcEv, 0.02 * repEv, 0.015, repHalfEv + 1e-6)) {
            pushFinding(`photon:${tbl.startLine}:${r}:${wlMeta.num.raw}:${enMeta.num.raw}`, {
              id: `phys-optics-hv-${findings.length + 1}`,
              detector: "phys_optics_photonics",
              label: `Photon energy contradicts E = hc / λ (${rowLabel})`,
              severity: Math.abs(repEv - calcEv) / calcEv > 0.1 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `λ / ν̃ = ${wlDesc}, E = ${enMeta.num.raw} (${repEv.toFixed(4)} eV)`,
              computed: `E = 1239.842 / λ[nm] = ${calcEv.toFixed(4)} eV (band [${calcLo.toFixed(4)}, ${calcHi.toFixed(4)}] eV)`,
              explanation: `The photon energy-wavelength identity E[eV] = 1239.842 / λ[nm] yields ${calcEv.toFixed(4)} eV for ${wlDesc}, contradicting reported ${repEv.toFixed(4)} eV.`,
              assumption: "Same optical transition/photon for wavelength (or wavenumber) and energy.",
            });
          }
        }
      }

      const rMeta = rCol >= 0 ? parseLeadingNumWithMeta(row[rCol] ?? "") : null;
      const tMeta = tCol >= 0 ? parseLeadingNumWithMeta(row[tCol] ?? "") : null;
      const aMeta = aCol >= 0 ? parseLeadingNumWithMeta(row[aCol] ?? "") : null;

      const rFrac = rMeta
        ? {
            val: rMeta.num.isPercent || rPctCol ? rMeta.num.val / 100 : rMeta.num.val,
            half: rMeta.num.isPercent || rPctCol ? rMeta.num.halfUlp / 100 : rMeta.num.halfUlp,
            isPct: rMeta.num.isPercent || rPctCol,
          }
        : null;
      const tFrac = tMeta
        ? {
            val: tMeta.num.isPercent || tPctCol ? tMeta.num.val / 100 : tMeta.num.val,
            half: tMeta.num.isPercent || tPctCol ? tMeta.num.halfUlp / 100 : tMeta.num.halfUlp,
            isPct: tMeta.num.isPercent || tPctCol,
          }
        : null;

      let aLooksBeerLambert = false;
      if (tFrac && aMeta && tFrac.val > 0.0005 && tFrac.val < 0.9995 && !aHeaderExplicitAbsorptance && !aMeta.num.isPercent) {
        const blCalc = computeBeerLambertAbsorbance(tFrac.val);
        const blLo = computeBeerLambertAbsorbance(Math.min(0.999999, tFrac.val + tFrac.half));
        const blHi = computeBeerLambertAbsorbance(Math.max(1e-9, tFrac.val - tFrac.half));
        const blGap = intervalGap(
          aMeta.num.val - aMeta.num.halfUlp,
          aMeta.num.val + aMeta.num.halfUlp,
          blLo,
          blHi,
        );
        if (blGap <= Math.max(0.05, 0.08 * blCalc)) {
          aLooksBeerLambert = true;
        }
        if (rFrac && rFrac.val >= 0 && rFrac.val < 0.99 && tFrac.val / (1 - rFrac.val) > 0.0005 && tFrac.val / (1 - rFrac.val) < 1) {
          const blCorr = computeBeerLambertAbsorbance(tFrac.val / (1 - rFrac.val));
          if (Math.abs(aMeta.num.val - blCorr) <= Math.max(0.05, 0.08 * blCorr)) {
            aLooksBeerLambert = true;
          }
        }
      }

      if (rFrac && tFrac && aMeta && !aLooksBeerLambert && !aHeaderExplicitBeerLambert && !hasGain) {
        const aIsPct = aMeta.num.isPercent || aPctCol;
        const aVal = aIsPct ? aMeta.num.val / 100 : aMeta.num.val;
        const aHalf = aIsPct ? aMeta.num.halfUlp / 100 : aMeta.num.halfUlp;
        if (rFrac.val >= 0 && rFrac.val <= 1.5 && tFrac.val >= 0 && tFrac.val <= 1.5 && aVal >= 0 && aVal <= 1.5) {
          const sum = rFrac.val + tFrac.val + aVal;
          const sumHalf = rFrac.half + tFrac.half + aHalf;
          const over = sum - sumHalf - 1;
          const under = 1 - (sum + sumHalf);
          if (over > 0.025) {
            pushFinding(`rta-over:${tbl.startLine}:${r}:${rMeta?.num.raw}:${tMeta?.num.raw}:${aMeta.num.raw}`, {
              id: `phys-optics-rta-${findings.length + 1}`,
              detector: "phys_optics_photonics",
              label: `Optical energy conservation violated: R + T + A > 1 (${rowLabel})`,
              severity: over > 0.06 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `R = ${(rFrac.val * 100).toFixed(2)}%, T = ${(tFrac.val * 100).toFixed(2)}%, A = ${(aVal * 100).toFixed(2)}% (sum = ${(sum * 100).toFixed(2)}%)`,
              computed: "Passive optical conservation requires R + T + A ≤ 100% (1.000)",
              explanation: `Reflectance, transmittance, and absorptance sum to ${(sum * 100).toFixed(2)}% (${sum.toFixed(4)}), exceeding 100% beyond rounding slack.`,
              assumption: "Passive optical medium (no active gain) with R, T, A measured as fractional/percent energy fluxes.",
            });
          } else if (under > 0.035 && !hasScatter) {
            pushFinding(`rta-under:${tbl.startLine}:${r}:${rMeta?.num.raw}:${tMeta?.num.raw}:${aMeta.num.raw}`, {
              id: `phys-optics-rta-${findings.length + 1}`,
              detector: "phys_optics_photonics",
              label: `Optical R + T + A falls short of 100% (${rowLabel})`,
              severity: under > 0.1 ? "HIGH" : "MEDIUM",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `R = ${(rFrac.val * 100).toFixed(2)}%, T = ${(tFrac.val * 100).toFixed(2)}%, A = ${(aVal * 100).toFixed(2)}% (sum = ${(sum * 100).toFixed(2)}%)`,
              computed: "Optical closure requires R + T + A = 100% (1.000)",
              explanation: `Reflectance, transmittance, and absorptance sum to ${(sum * 100).toFixed(2)}% (${sum.toFixed(4)}), leaving ${(under * 100).toFixed(2)}% unaccounted for with no scattering/loss channel noted.`,
              assumption: "Total hemispherical R, T, A without unmeasured scattering loss.",
            });
          }
        }
      }

      if (tFrac && aMeta && aHeaderExplicitBeerLambert && !aMeta.num.isPercent && tFrac.val > 0.001 && tFrac.val < 0.995 && aMeta.num.val >= 0) {
        const aMatchesAbsorptance =
          rFrac !== null && Math.abs(rFrac.val + tFrac.val + aMeta.num.val - 1) <= 0.035 + rFrac.half + tFrac.half + aMeta.num.halfUlp;
        if (!aMatchesAbsorptance) {
          const blCalc = computeBeerLambertAbsorbance(tFrac.val);
          const blLo = computeBeerLambertAbsorbance(Math.min(0.999999, tFrac.val + tFrac.half));
          const blHi = computeBeerLambertAbsorbance(Math.max(1e-9, tFrac.val - tFrac.half));
          let bestGap = intervalGap(
            aMeta.num.val - aMeta.num.halfUlp,
            aMeta.num.val + aMeta.num.halfUlp,
            blLo,
            blHi,
          );
          if (hasNapierian) {
            const natLo = -Math.log(Math.min(0.999999, tFrac.val + tFrac.half));
            const natHi = -Math.log(Math.max(1e-9, tFrac.val - tFrac.half));
            bestGap = Math.min(
              bestGap,
              intervalGap(aMeta.num.val - aMeta.num.halfUlp, aMeta.num.val + aMeta.num.halfUlp, natLo, natHi),
            );
          }
          if (rFrac && rFrac.val >= 0 && rFrac.val < 0.95) {
            const tCorrLo = Math.max(1e-9, (tFrac.val - tFrac.half) / Math.min(1, 1 - rFrac.val + rFrac.half));
            const tCorrHi = Math.min(0.999999, (tFrac.val + tFrac.half) / Math.max(1e-6, 1 - rFrac.val - rFrac.half));
            const blCorrLo = computeBeerLambertAbsorbance(tCorrHi);
            const blCorrHi = computeBeerLambertAbsorbance(tCorrLo);
            bestGap = Math.min(
              bestGap,
              intervalGap(aMeta.num.val - aMeta.num.halfUlp, aMeta.num.val + aMeta.num.halfUlp, blCorrLo, blCorrHi),
            );
          }
          if (bestGap > Math.max(0.035, 0.06 * blCalc, aMeta.num.halfUlp + 0.01)) {
            pushFinding(`beer:${tbl.startLine}:${r}:${tMeta?.num.raw}:${aMeta.num.raw}`, {
              id: `phys-optics-bl-${findings.length + 1}`,
              detector: "phys_optics_photonics",
              label: `Beer-Lambert absorbance contradicts −log₁₀(T) (${rowLabel})`,
              severity: bestGap > 0.15 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `T = ${tMeta?.num.raw}${tFrac.isPct && !tMeta?.num.isPercent ? "%" : ""}, Absorbance A = ${aMeta.num.raw}`,
              computed: `A = −log₁₀(T) = ${blCalc.toFixed(4)} (band [${blLo.toFixed(4)}, ${blHi.toFixed(4)}])`,
              explanation: `From linear transmittance T = ${(tFrac.val * 100).toFixed(2)}% (${tFrac.val.toFixed(4)}), Beer-Lambert absorbance is −log₁₀(T) = ${blCalc.toFixed(4)}, contradicting reported A = ${aMeta.num.raw}.`,
              assumption: "Base-10 optical absorbance A = −log₁₀(T) paired with linear transmittance T.",
            });
          }
        }
      }
    }
  }

  const inlinePairRe =
    /(?:λ\s*=\s*)?(\d+(?:\.\d+)?)\s*(nm|μm|µm|um|cm-1|cm\^-1|cm⁻¹)\s*\(\s*(?:E(?:_?g)?\s*=\s*|hν\s*=\s*|photon\s+energy\s*(?:of\s*)?)?(\d+(?:\.\d+)?)\s*(meV|keV|MeV|eV)\s*\)|(?:E(?:_?g)?\s*=\s*)?(\d+(?:\.\d+)?)\s*(meV|keV|MeV|eV)\s*\(\s*(?:λ\s*=\s*|wavelength\s*(?:of\s*)?)?(\d+(?:\.\d+)?)\s*(nm|μm|µm|um|cm-1|cm\^-1|cm⁻¹)\s*\)/g;
  for (const m of norm.matchAll(inlinePairRe)) {
    const idx = m.index ?? 0;
    const ctx = snippetAt(norm, idx, m[0].length);
    if (NON_PHOTON_ENERGY_CUE.test(ctx)) continue;
    const wlStr = m[1] ?? m[7];
    const wlUnitStr = m[2] ?? m[8];
    const enStr = m[3] ?? m[5];
    const enUnitStr = m[4] ?? m[6];
    if (!wlStr || !wlUnitStr || !enStr || !enUnitStr) continue;
    const wlNum = parseSciOrDec(wlStr);
    const enNum = parseSciOrDec(enStr);
    const wlSpec = detectWavelengthToNm(wlUnitStr);
    const enScale = detectEnergyToEv(enUnitStr);
    if (!wlNum || !enNum || !wlSpec || enScale === null || wlNum.val <= 0 || enNum.val <= 0) continue;

    const repEv = enNum.val * enScale;
    const repHalfEv = enNum.halfUlp * enScale;
    let calcEv = Number.NaN;
    let calcLo = Number.NaN;
    let calcHi = Number.NaN;
    if (wlSpec.kind === "length") {
      const wlNm = wlNum.val * wlSpec.factor;
      const wlHalfNm = wlNum.halfUlp * wlSpec.factor;
      calcEv = computePhotonEnergyEvFromNm(wlNm);
      calcLo = 1239.7 / (wlNm + wlHalfNm);
      calcHi = 1240.2 / Math.max(1e-9, wlNm - wlHalfNm);
    } else {
      calcEv = computePhotonEnergyEvFromWavenumberCm1(wlNum.val);
      calcLo = (1239.7 * Math.max(1e-9, wlNum.val - wlNum.halfUlp)) / 1e7;
      calcHi = (1240.2 * (wlNum.val + wlNum.halfUlp)) / 1e7;
    }
    const gap = intervalGap(repEv - repHalfEv, repEv + repHalfEv, calcLo, calcHi);
    if (gap > Math.max(0.025 * calcEv, 0.025 * repEv, 0.015, repHalfEv + 1e-6)) {
      pushFinding(`inline-hv:${wlStr}:${wlUnitStr}:${enStr}:${enUnitStr}`, {
        id: `phys-optics-hv-${findings.length + 1}`,
        detector: "phys_optics_photonics",
        label: "Inline photon energy contradicts E = hc / λ",
        severity: Math.abs(repEv - calcEv) / calcEv > 0.1 ? "CRITICAL" : "HIGH",
        excerpt: ctx.slice(0, 220),
        reported: `${wlStr} ${wlUnitStr} (${enStr} ${enUnitStr})`,
        computed: `E = ${calcEv.toFixed(4)} eV (band [${calcLo.toFixed(4)}, ${calcHi.toFixed(4)}] eV)`,
        explanation: `Converting ${wlStr} ${wlUnitStr} via E = hc / λ gives ${calcEv.toFixed(4)} eV, contradicting parenthetical ${enStr} ${enUnitStr} (${repEv.toFixed(4)} eV).`,
        assumption: "Direct wavelength-to-photon-energy conversion for the same optical transition.",
      });
    }
  }

  return findings;
}

function detectXrayWavelengthBandsA(context: string): Array<[number, number]> {
  const bands: Array<[number, number]> = [];
  const explicitRe =
    /(?:λ|lambda|wavelength|Cu\s*-?\s*K\s*[αa]|Mo\s*-?\s*K\s*[αa]|Co\s*-?\s*K\s*[αa]|Cr\s*-?\s*K\s*[αa]|Fe\s*-?\s*K\s*[αa]|X-?ray)\s*(?:radiation\s*)?(?:of|=|:|\()\s*(?:λ\s*=\s*)?(\d+\.\d{2,6})\s*(Å|A\b|nm)\b/gi;
  for (const m of context.matchAll(explicitRe)) {
    const val = Number(m[1]);
    const unit = m[2] ?? "";
    if (!Number.isFinite(val) || val <= 0) continue;
    const inA = /^nm$/i.test(unit) ? val * 10 : val;
    if (inA >= 0.05 && inA <= 5.0) {
      const n = parseSciOrDec(m[1] ?? "");
      const half = (n?.halfUlp ?? 0.001) * (/^nm$/i.test(unit) ? 10 : 1);
      bands.push([inA - half - 0.0005, inA + half + 0.0005]);
    }
  }
  if (/\bCu\s*[- ]?K\s*[αa]|copper\s+K\s*[αa]/i.test(context)) bands.push([1.5404, 1.542]);
  if (/\bMo\s*[- ]?K\s*[αa]|molybdenum\s+K\s*[αa]/i.test(context)) bands.push([0.7091, 0.7109]);
  if (/\bCo\s*[- ]?K\s*[αa]|cobalt\s+K\s*[αa]/i.test(context)) bands.push([1.7888, 1.7905]);
  if (/\bCr\s*[- ]?K\s*[αa]|chromium\s+K\s*[αa]/i.test(context)) bands.push([2.2895, 2.2913]);
  if (/\bFe\s*[- ]?K\s*[αa]|iron\s+K\s*[αa]/i.test(context)) bands.push([1.9358, 1.9376]);
  if (/\bAg\s*[- ]?K\s*[αa]|silver\s+K\s*[αa]/i.test(context)) bands.push([0.5593, 0.561]);
  return bands;
}

function detectXrdDUnitToA(hdr: string, unitRaw: string): number | null {
  const s = `${unitRaw} ${hdr}`;
  if (/\bnm\b/i.test(s)) return 10;
  if (/Å|\bangstrom/i.test(s) || /\(\s*A\s*\)/.test(s)) return 1;
  return null;
}

function detectXrdSizeUnitToNm(hdr: string, unitRaw: string): number {
  const s = `${unitRaw} ${hdr}`;
  if (/Å|\bangstrom/i.test(s)) return 0.1;
  if (/(?:^|[\s(/])(?:μm|µm)(?:$|[\s),./])|\bum\b/i.test(s)) return 1000;
  return 1;
}

const XRD_INST_BROADENING_CUE =
  /\b(?:instrument(?:al)?\s+broadening|caglioti|β_?inst|B_?inst|LaB6|silicon\s+standard|Si\s+standard|corundum\s+standard|deconvolv|corrected\s+for\s+instrument)\b/i;

const XRD_NON_SCHERRER_CUE =
  /\b(?:williamson[- ]?hall|W-?H\s+plot|halder[- ]?wagner|size[- ]?strain\s+plot|rietveld|integral\s+breadth|warren[- ]?averbach|microstrain\s+corrected)\b/i;

export function scanPhysXrdCondensed(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (
    !/\b(?:xrd|x-?ray\s+diffraction|bragg|scherrer|crystallite\s+size|d-?spacing|interplanar|2theta|fwhm)\b|2\s*θ|Cu\s*[- ]?K\s*[αa]|Mo\s*[- ]?K\s*[αa]/i.test(
      norm,
    )
  ) {
    return findings;
  }

  const docWavelengthBands = detectXrayWavelengthBandsA(norm);
  const docInstBroad = XRD_INST_BROADENING_CUE.test(norm);
  const kExplicitMatch = norm.match(/\b(?:shape\s+factor|scherrer\s+constant)\s*(?:K\s*)?(?:=|of|is|was)\s*(0\.\d{1,3}|1\.\d{1,3})\b/i);
  const kExplicit = kExplicitMatch?.[1] ? Number(kExplicitMatch[1]) : null;
  const kMinDoc = kExplicit !== null ? Math.min(0.89, kExplicit - 0.005) : 0.89;
  const kMaxDoc = kExplicit !== null ? Math.max(0.94, kExplicit + 0.005) : 0.94;

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const tables = parseTabTables(norm);

  for (const tbl of tables) {
    const tblCtx = `${tbl.caption} ${tbl.mergedHeaders.join(" ")} ${tbl.foot}`;
    const tblBands = detectXrayWavelengthBandsA(tblCtx);
    const activeBands = tblBands.length > 0 ? tblBands : docWavelengthBands;
    if (activeBands.length === 0) continue;

    const tblNonScherrer = XRD_NON_SCHERRER_CUE.test(tblCtx);
    const tblInstBroad = docInstBroad || XRD_INST_BROADENING_CUE.test(tblCtx);

    const findCol = (re: RegExp, excludeRe?: RegExp): number =>
      tbl.mergedHeaders.findIndex((h, idx) => {
        const leaf = tbl.leafHeaders[idx] ?? h;
        const clean = leaf.replace(/\s*\([^)]*\)/g, "").trim();
        if (STAT_COL_EXCLUDE_RE.test(leaf)) return false;
        if (excludeRe && (excludeRe.test(h) || excludeRe.test(leaf))) return false;
        return re.test(clean) || re.test(leaf);
      });

    const twoThetaCol = findCol(
      /^(?:2\s*θ|2theta|2-?theta|bragg\s+angle|diffraction\s+angle|peak\s+pos(?:ition)?)$/i,
      /\b(?:err|σ|shift|delta|Δ|calc|ref|std)\b/i,
    );
    const sizeCol = tbl.mergedHeaders.findIndex((h, idx) => {
      const leaf = tbl.leafHeaders[idx] ?? h;
      const clean = leaf.replace(/\s*\([^)]*\)/g, "").trim();
      if (STAT_COL_EXCLUDE_RE.test(leaf)) return false;
      if (/\b(?:d-?spacing|interplanar|lattice\s+spacing|williamson|w-?h|halder|ssp|rietveld|tem|sem|afm|dls|bet|pore|err|σ)\b/i.test(h)) {
        return false;
      }
      return (
        /^(?:D|D_?scherrer|L)$/.test(clean) ||
        /^(?:crystallite\s+size|grain\s+size|scherrer\s+size|domain\s+size|average\s+crystallite\s+size|D_?scherrer)$/i.test(
          clean,
        )
      );
    });
    const dSpaceCol = tbl.mergedHeaders.findIndex((h, idx) => {
      if (idx === sizeCol) return false;
      const leaf = tbl.leafHeaders[idx] ?? h;
      const clean = leaf.replace(/\s*\([^)]*\)/g, "").trim();
      if (STAT_COL_EXCLUDE_RE.test(leaf)) return false;
      if (/\b(?:crystallite|grain|particle|size|scherrer|domain|err|σ|calc|ref|std|diameter|density|distance)\b/i.test(h)) {
        return false;
      }
      return (
        /^(?:d|d_?hkl|d_?obs|d_?exp)$/.test(clean) ||
        /^(?:d-?spacing|interplanar\s+spacing|lattice\s+spacing)$/i.test(clean)
      );
    });
    const fwhmCol = findCol(
      /^(?:FWHM|β|beta|B|peak\s+width|full\s+width)$/i,
      /\b(?:inst|standard|err|σ|integral|intensity|area)\b/i,
    );
    const kCol = findCol(/^(?:K|shape\s+factor|scherrer\s+constant)$/i, /\b(?:kelvin|temp|err|σ)\b/i);

    const dSpaceHdr = dSpaceCol >= 0 ? (tbl.mergedHeaders[dSpaceCol] ?? "") : "";
    const fwhmHdr = fwhmCol >= 0 ? (tbl.mergedHeaders[fwhmCol] ?? "") : "";
    const sizeHdr = sizeCol >= 0 ? (tbl.mergedHeaders[sizeCol] ?? "") : "";
    const fwhmExplicitCorrected = /\b(?:corr|corrected|sample|true|net)\b/i.test(fwhmHdr);

    for (let r = 0; r < tbl.rows.length; r++) {
      const row = tbl.rows[r] ?? [];
      const rowLabel = (row[0] ?? "").trim() || `Row ${r + 1}`;
      if (SUMMARY_OR_STAT_ROW_RE.test(rowLabel)) continue;

      const ttMeta = twoThetaCol >= 0 ? parseLeadingNumWithMeta(row[twoThetaCol] ?? "") : null;
      if (!ttMeta || ttMeta.num.val <= 0.5 || ttMeta.num.val >= 175) continue;

      const ttLo = Math.max(0.1, ttMeta.num.val - ttMeta.num.halfUlp);
      const ttHi = Math.min(179.5, ttMeta.num.val + ttMeta.num.halfUlp);

      if (dSpaceCol >= 0) {
        const dMeta = parseLeadingNumWithMeta(row[dSpaceCol] ?? "");
        const dScale = dMeta ? detectXrdDUnitToA(dSpaceHdr, dMeta.unitRaw) : null;
        if (dMeta && dMeta.num.val > 0) {
          const scalesToTry = dScale !== null ? [dScale] : [1, 10];
          let bestGap = Infinity;
          let bestCalcA = Number.NaN;
          let bestBandLo = Number.NaN;
          let bestBandHi = Number.NaN;
          let bestScale = scalesToTry[0] ?? 1;

          for (const sc of scalesToTry) {
            const repA = dMeta.num.val * sc;
            const repHalfA = dMeta.num.halfUlp * sc;
            for (const band of activeBands) {
              const calcMid = computeBraggDSpacing(ttMeta.num.val, 0.5 * (band[0] + band[1]));
              const calcLo = computeBraggDSpacing(ttHi, band[0]);
              const calcHi = computeBraggDSpacing(ttLo, band[1]);
              const gap = intervalGap(repA - repHalfA, repA + repHalfA, calcLo, calcHi);
              if (gap < bestGap) {
                bestGap = gap;
                bestCalcA = calcMid;
                bestBandLo = calcLo;
                bestBandHi = calcHi;
                bestScale = sc;
              }
            }
          }

          const repA = dMeta.num.val * bestScale;
          const repHalfA = dMeta.num.halfUlp * bestScale;
          if (bestGap > Math.max(0.02 * bestCalcA, 0.02, repHalfA + 1e-5)) {
            const unitLabel = bestScale === 10 ? "nm" : "Å";
            pushFinding(`bragg:${tbl.startLine}:${r}:${ttMeta.num.raw}:${dMeta.num.raw}`, {
              id: `phys-xrd-bragg-${findings.length + 1}`,
              detector: "phys_xrd_condensed",
              label: `Bragg's law d-spacing contradicts λ / (2 sin θ) (${rowLabel})`,
              severity: Math.abs(repA - bestCalcA) / bestCalcA > 0.08 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `2θ = ${ttMeta.num.raw}°, d = ${dMeta.num.raw} ${unitLabel} (${repA.toFixed(4)} Å)`,
              computed: `d = λ / (2 sin θ) = ${bestCalcA.toFixed(4)} Å (band [${bestBandLo.toFixed(4)}, ${bestBandHi.toFixed(4)}] Å)`,
              explanation: `For 2θ = ${ttMeta.num.raw}° with the stated X-ray wavelength, Bragg's law gives d = ${bestCalcA.toFixed(4)} Å, contradicting reported d = ${repA.toFixed(4)} Å.`,
              assumption: "First-order Bragg diffraction d = λ / (2 sin θ) with 2θ in degrees.",
            });
          }
        }
      }

      if (fwhmCol >= 0 && sizeCol >= 0 && !tblNonScherrer) {
        const fMeta = parseLeadingNumWithMeta(row[fwhmCol] ?? "");
        const sMeta = parseLeadingNumWithMeta(row[sizeCol] ?? "");
        const kRowMeta = kCol >= 0 ? parseLeadingNumWithMeta(row[kCol] ?? "") : null;
        if (fMeta && sMeta && fMeta.num.val > 0 && sMeta.num.val > 0) {
          const isRadExplicit = /\brad\b/i.test(`${fMeta.unitRaw} ${fwhmHdr}`);
          const isDegExplicit = /°|\bdeg\b/i.test(`${fMeta.unitRaw} ${fwhmHdr}`);
          const fwhmModes: Array<"deg" | "rad"> = isRadExplicit
            ? ["rad"]
            : isDegExplicit
              ? ["deg"]
              : fMeta.num.val < 0.05
                ? ["deg", "rad"]
                : ["deg"];

          const sScale = detectXrdSizeUnitToNm(sizeHdr, sMeta.unitRaw);
          const repNm = sMeta.num.val * sScale;
          const repHalfNm = sMeta.num.halfUlp * sScale;

          const kLo = kRowMeta ? Math.max(0.1, kRowMeta.num.val - kRowMeta.num.halfUlp) : kMinDoc;
          const kHi = kRowMeta ? kRowMeta.num.val + kRowMeta.num.halfUlp : kMaxDoc;
          const kMid = kRowMeta ? kRowMeta.num.val : 0.5 * (kMinDoc + kMaxDoc);

          let bestGap = Infinity;
          let bestCalcNm = Number.NaN;
          let bestLoNm = Number.NaN;
          let bestHiNm = Number.NaN;
          let bestMode: "deg" | "rad" = fwhmModes[0] ?? "deg";

          for (const mode of fwhmModes) {
            const toDeg = mode === "rad" ? 180 / Math.PI : 1;
            const bDeg = fMeta.num.val * toDeg;
            const bLoDeg = Math.max(1e-6, (fMeta.num.val - fMeta.num.halfUlp) * toDeg);
            const bHiDeg = (fMeta.num.val + fMeta.num.halfUlp) * toDeg;
            for (const band of activeBands) {
              const calcMid = computeScherrerSizeNm(bDeg, ttMeta.num.val, 0.5 * (band[0] + band[1]), kMid);
              const calcLo = computeScherrerSizeNm(bHiDeg, ttLo, band[0], kLo);
              const calcHi = computeScherrerSizeNm(bLoDeg, ttHi, band[1], kHi);
              const gap = intervalGap(repNm - repHalfNm, repNm + repHalfNm, calcLo, calcHi);
              if (gap < bestGap) {
                bestGap = gap;
                bestCalcNm = calcMid;
                bestLoNm = calcLo;
                bestHiNm = calcHi;
                bestMode = mode;
              }
            }
          }

          const skipInstLarger = tblInstBroad && !fwhmExplicitCorrected && repNm > bestHiNm;
          if (!skipInstLarger && bestGap > Math.max(0.08 * bestCalcNm, 0.08 * repNm, repHalfNm + 0.5)) {
            const relDiff = Math.abs(repNm - bestCalcNm) / bestCalcNm;
            pushFinding(`scherrer:${tbl.startLine}:${r}:${ttMeta.num.raw}:${fMeta.num.raw}:${sMeta.num.raw}`, {
              id: `phys-xrd-scherrer-${findings.length + 1}`,
              detector: "phys_xrd_condensed",
              label: `Scherrer crystallite size contradicts Kλ / (β cos θ) (${rowLabel})`,
              severity: relDiff > 0.3 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `2θ = ${ttMeta.num.raw}°, FWHM β = ${fMeta.num.raw} ${bestMode}, D = ${sMeta.num.raw} (${repNm.toFixed(2)} nm)`,
              computed: `D = Kλ / (β cos θ) = ${bestCalcNm.toFixed(2)} nm (K ∈ [${kLo.toFixed(2)}, ${kHi.toFixed(2)}], band [${bestLoNm.toFixed(2)}, ${bestHiNm.toFixed(2)}] nm)`,
              explanation: `Substituting 2θ = ${ttMeta.num.raw}° and FWHM β = ${fMeta.num.raw} ${bestMode} into Scherrer's equation yields D = ${bestCalcNm.toFixed(2)} nm (band [${bestLoNm.toFixed(2)}, ${bestHiNm.toFixed(2)}] nm), contradicting reported D = ${repNm.toFixed(2)} nm.`,
              assumption: "Single-peak Scherrer equation D = Kλ / (β cos θ) with β converted to radians.",
            });
          }
        }
      }
    }
  }

  return findings;
}

const SEM_CONTEXT_CUE =
  /\b(?:satorra[- ]?bentler|yuan[- ]?bentler|rmsea|srmr|cfi\b|tli\b|lavaan|mplus|amos|confirmatory\s+factor|structural\s+equation\s+model)\b/i;

const PHYSICS_FIT_CONTEXT_CUE =
  /\b(?:chi2|chi[- ]?squared?|reduced\s+chi|ndf|dof|d\.o\.f\.|degrees?\s+of\s+freedom|spectrum|spectra|spectral\s+fit|xspec|sherpa|minuit|roofit|lmfit|curve\s+fit|least[- ]?squares|branching\s+ratios?|branching\s+fractions?|decay\s+modes?|decay\s+channels?|partial\s+widths?|pdg|nuclides?|isotopes?|mesons?|baryons?|bosons?|leptons?|higgs|quarks?)\b|χ²|χ2|reduced\s+χ/i;

const DECAY_CONTEXT_CUE =
  /\b(?:gev|mev|tev|kev|branching\s+ratios?|branching\s+fractions?|decay\s+modes?|decay\s+channels?|decay\s+table|decay\s+width|partial\s+widths?|pdg|lhc|lhcb|belle|babar|besiii|cern|nuclides?|radionuclides?|radioactive\s+decay|mesons?|baryons?|bosons?|leptons?|higgs|quarks?|hadrons?|muons?|pions?|kaons?|neutrinos?)\b|(?<!(?:genome|cell|protein|tumor|tumour|tissue|brain|human|mouse|cancer|spatial|expression)\s)\b(?:ATLAS|CMS)\s+(?:collaboration|detector|experiment|data|results?)\b|Γ_?i\s*\/\s*Γ|α[- ]?decay|β[- ]?decay|γ[- ]?decay/i;

const TABLE_DECAY_OR_HEP_CUE =
  /\b(?:gev|mev|tev|kev|branching|decay\s+(?:modes?|channels?|widths?|table|fractions?)|final\s+states?|partial\s+widths?|pdg|lhc|lhcb|belle|babar|besiii|nuclides?|radionuclides?|mesons?|baryons?|bosons?|leptons?|higgs|quarks?|hadrons?)\b|Γ_?i\s*\/\s*Γ/i;

const BIOMED_DECAY_GUARD_RE =
  /\b(?:vehicle|placebo|anti[-–— ]?pd[-–— ]?1|α[-–— ]?pd[-–— ]?1|tumor|tumour|xenograft|mice|mouse|cell\s+lines?|immunoblot|western\s+blot|patient|cohort|chemotherapy|immunotherapy)\b/i;

const CHEM_CONFORMER_GUARD_RE =
  /\b(?:conformer|degeneracy|kj\s*\/?\s*mol|kcal\s*\/?\s*mol)\b/i;

const INCLUSIVE_OR_NONEXCLUSIVE_ROW_RE =
  /\b(?:inclusive|anything|unseen|invisible\s+plus|other\s+modes?\s*\(|sub[- ]?mode|subtotal|sum\b|total\b|all\s+modes?|combined|average|ratio\b|relative|limit)\b|\+\s*X\b/i;

export function scanPhysParticleFitStats(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!PHYSICS_FIT_CONTEXT_CUE.test(norm)) return findings;

  const docIsSem = SEM_CONTEXT_CUE.test(norm);
  const docHasDecay = DECAY_CONTEXT_CUE.test(norm);

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const tables = parseTabTables(norm);

  for (const tbl of tables) {
    const tblCtx = `${tbl.caption} ${tbl.mergedHeaders.join(" ")} ${tbl.foot}`;
    const tblIsSem = docIsSem && /\b(?:cfi|tli|rmsea|srmr|model\s+fit)\b/i.test(tblCtx);

    const findCol = (re: RegExp, excludeRe?: RegExp): number =>
      tbl.mergedHeaders.findIndex((h, idx) => {
        const leaf = tbl.leafHeaders[idx] ?? h;
        const clean = leaf.replace(/\s*\([^)]*\)/g, "").trim();
        if (STAT_COL_EXCLUDE_RE.test(leaf)) return false;
        if (excludeRe && (excludeRe.test(h) || excludeRe.test(leaf))) return false;
        return re.test(clean) || re.test(leaf);
      });

    if (!tblIsSem) {
      const chi2Col = findCol(
        /^(?:χ²|χ2|chi2|chi²|chi[- ]?square(?:d)?)$/i,
        /\b(?:red|reduced|\/|per|dof|ndf|ν|nu|p[- ]?val|delta|Δ)\b/i,
      );
      const dofCol = findCol(
        /^(?:ν|nu|dof|d\.o\.f\.|ndf|ndof|df|d\.f\.|degrees?\s+of\s+freedom)$/i,
        /\b(?:χ|chi|\/|red|reduced|err)\b/i,
      );
      const redChi2Col = findCol(
        /^(?:χ²_?(?:red|ν|nu|dof|ndf)|χ2_?(?:red|ν|nu)|χ²\s*\/\s*(?:ν|nu|dof|d\.o\.f\.|ndf|df)|χ2\s*\/\s*(?:ν|nu|dof|ndf|df)|chi2\s*\/\s*(?:dof|ndf|df)|reduced\s+(?:χ²|χ2|chi[- ]?square(?:d)?))$/i,
        /\b(?:err|σ|delta|Δ|p[- ]?val)\b/i,
      );

      if (chi2Col >= 0 && dofCol >= 0 && redChi2Col >= 0) {
        for (let r = 0; r < tbl.rows.length; r++) {
          const row = tbl.rows[r] ?? [];
          const rowLabel = (row[0] ?? "").trim() || `Row ${r + 1}`;
          if (SUMMARY_OR_STAT_ROW_RE.test(rowLabel)) continue;
          const cMeta = parseLeadingNumWithMeta(row[chi2Col] ?? "");
          const dMeta = parseLeadingNumWithMeta(row[dofCol] ?? "");
          const rcMeta = parseLeadingNumWithMeta(row[redChi2Col] ?? "");
          if (!cMeta || !dMeta || !rcMeta || cMeta.num.val < 0 || dMeta.num.val <= 0 || rcMeta.num.val < 0) continue;

          const cLo = Math.max(0, cMeta.num.val - cMeta.num.halfUlp);
          const cHi = cMeta.num.val + cMeta.num.halfUlp;
          const dHalf = dMeta.num.decimals === 0 ? 0 : dMeta.num.halfUlp;
          const dLo = Math.max(1e-6, dMeta.num.val - dHalf);
          const dHi = dMeta.num.val + dHalf;

          const calc = computeReducedChi2(cMeta.num.val, dMeta.num.val);
          const calcLo = cLo / dHi;
          const calcHi = cHi / dLo;
          const gap = intervalGap(
            rcMeta.num.val - rcMeta.num.halfUlp,
            rcMeta.num.val + rcMeta.num.halfUlp,
            calcLo,
            calcHi,
          );
          if (gap > Math.max(0.02, 0.02 * calc, rcMeta.num.halfUlp + 0.005)) {
            pushFinding(`rchi2:${tbl.startLine}:${r}:${cMeta.num.raw}:${dMeta.num.raw}:${rcMeta.num.raw}`, {
              id: `phys-fit-rchi2-${findings.length + 1}`,
              detector: "phys_particle_fit_stats",
              label: `Reduced χ² contradicts χ² / ν (${rowLabel})`,
              severity: Math.abs(rcMeta.num.val - calc) / Math.max(0.1, calc) > 0.15 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `χ² = ${cMeta.num.raw}, ν = ${dMeta.num.raw}, χ²_red = ${rcMeta.num.raw}`,
              computed: `χ² / ν = ${calc.toFixed(4)} (band [${calcLo.toFixed(4)}, ${calcHi.toFixed(4)}])`,
              explanation: `Dividing χ² = ${cMeta.num.raw} by ν = ${dMeta.num.raw} degrees of freedom yields χ²_red = ${calc.toFixed(4)}, contradicting reported ${rcMeta.num.raw}.`,
              assumption: "Standard reduced chi-squared χ²_red = χ² / ν on the same fit row.",
              proof: buildVerifiedProof("ratio", [cMeta.num.val, dMeta.num.val], rcMeta.num.raw),
            });
          }
        }
      }
    }

    if ((docHasDecay || DECAY_CONTEXT_CUE.test(tblCtx)) && !CHEM_CONFORMER_GUARD_RE.test(tblCtx)) {
      const explicitBrCol = findCol(
        /^(?:Γ_?i\s*\/\s*Γ|branching\s+ratio|branching\s+fraction|decay\s+fraction|channel\s+fraction)$/i,
        /\b(?:relative|ratio\s+of|BR\s*1\s*\/\s*BR|limit|upper|err|σ|log)\b/i,
      );
      const shortBrCol =
        explicitBrCol === -1 &&
        TABLE_DECAY_OR_HEP_CUE.test(tblCtx) &&
        !BIOMED_DECAY_GUARD_RE.test(tblCtx)
          ? tbl.mergedHeaders.findIndex((h, idx) => {
              const leaf = (tbl.leafHeaders[idx] ?? h).trim();
              const clean = leaf.replace(/\s*\([^)]*\)/g, "").trim();
              if (STAT_COL_EXCLUDE_RE.test(leaf)) return false;
              if (/\b(?:relative|ratio\s+of|BR\s*1\s*\/\s*BR|limit|upper|err|σ|log)\b/i.test(`${h} ${leaf}`)) {
                return false;
              }
              return /^(?:BR|BF|B)$/.test(clean);
            })
          : -1;
      const brCol = explicitBrCol >= 0 ? explicitBrCol : shortBrCol;
      if (brCol >= 0) {
        const brHdr = tbl.mergedHeaders[brCol] ?? "";
        const hdrScale = getHeaderScaleFactor(brHdr);
        const brPctHdr = /%|percent/i.test(brHdr);
        const valsAll = tbl.rows
          .map((row) => parseLeadingNumWithMeta(row[brCol] ?? "")?.num.val)
          .filter((v): v is number => v !== undefined);
        const inferPct =
          brPctHdr ||
          (hdrScale === 1 &&
            valsAll.length >= 2 &&
            valsAll.some((v) => v > 1.5 && v <= 105) &&
            valsAll.every((v) => v >= 0));
        const scaleToFrac = inferPct ? 0.01 : hdrScale;

        const isExhaustive = /\b(?:exhaustive|all\s+decay\s+modes?|complete\s+branching|sum\s*(?:to|=)\s*100%|full\s+decay\s+table)\b/i.test(
          tblCtx,
        );
        const hasInclusiveCue = /\b(?:inclusive|non[- ]?exclusive|overlapping|selected\s+modes?)\b/i.test(tblCtx);

        interface ChannelRow {
          rowIdx: number;
          label: string;
          frac: number;
          half: number;
          err: number;
          raw: string;
          rowText: string;
        }
        const channelRows: ChannelRow[] = [];
        let totalRow: ChannelRow | null = null;
        const parentPrefixes = new Set<string>();

        for (let r = 0; r < tbl.rows.length; r++) {
          const row = tbl.rows[r] ?? [];
          const label = (row[0] ?? "").trim() || `Row ${r + 1}`;
          const rowJoined = row.join(" ");
          if (CHEM_CONFORMER_GUARD_RE.test(rowJoined)) continue;
          const pow10Cells = row.filter((c) => /^(?:0\.0*1|1|10|100|1000|10000)$/.test(c.trim()));
          if (pow10Cells.length >= 3 && !/[A-Za-z]/.test(rowJoined)) continue;
          const cellRaw = row[brCol] ?? "";
          if (/^[<>≤≥]/.test(cellRaw.trim())) continue;
          const meta = parseLeadingNumWithMeta(cellRaw);
          if (!meta) continue;
          const rowScale = meta.num.isPercent ? 0.01 : scaleToFrac;
          const frac = meta.num.val * rowScale;
          const half = meta.num.halfUlp * rowScale;
          const err = (meta.err ?? 0) * rowScale;

          if (/^(?:total|sum)\b/i.test(label)) {
            totalRow = { rowIdx: r, label, frac, half, err, raw: meta.num.raw, rowText: row.join(" | ") };
            continue;
          }
          if (SUMMARY_OR_STAT_ROW_RE.test(label)) continue;

          if (frac - half - err > 1.005 || frac + half + err < -0.005) {
            pushFinding(`br-bound:${tbl.startLine}:${r}:${meta.num.raw}`, {
              id: `phys-fit-br-${findings.length + 1}`,
              detector: "phys_particle_fit_stats",
              label: `Decay branching fraction outside [0, 1] (${label})`,
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `BR = ${meta.num.raw}${inferPct && !meta.num.isPercent ? "%" : ""} (${(frac * 100).toFixed(2)}%)`,
              computed: "Branching fraction must satisfy 0 ≤ BR ≤ 1 (0% to 100%)",
              explanation: `A decay branching ratio Γ_i / Γ is a probability bounded in [0, 1]; reported ${(frac * 100).toFixed(2)}% is physically impossible.`,
              assumption: "Absolute branching fraction (not a relative ratio between two channels).",
            });
          }

          if (!INCLUSIVE_OR_NONEXCLUSIVE_ROW_RE.test(label)) {
            const arrowMatch = label.match(/^([^→>-]{1,18})\s*(?:→|->)/);
            if (arrowMatch?.[1]) parentPrefixes.add(arrowMatch[1].trim());
            channelRows.push({ rowIdx: r, label, frac, half, err, raw: meta.num.raw, rowText: row.join(" | ") });
          }
        }

        const singleParent = parentPrefixes.size <= 1;
        if (channelRows.length >= 2 && singleParent && !hasInclusiveCue) {
          const sumFrac = channelRows.reduce((acc, item) => acc + item.frac, 0);
          const sumHalf = channelRows.reduce((acc, item) => acc + item.half, 0);
          const sumErrQuad = Math.sqrt(channelRows.reduce((acc, item) => acc + item.err * item.err, 0));
          const sumErrLin = channelRows.reduce((acc, item) => acc + item.err, 0);
          const errSlack = Math.max(sumErrQuad * 1.5, sumErrLin);

          if (totalRow) {
            const totalGap = intervalGap(
              sumFrac - sumHalf - errSlack,
              sumFrac + sumHalf + errSlack,
              totalRow.frac - totalRow.half - totalRow.err,
              totalRow.frac + totalRow.half + totalRow.err,
            );
            if (totalGap > 0.025) {
              pushFinding(`br-total-mismatch:${tbl.startLine}:${sumFrac.toFixed(4)}:${totalRow.frac.toFixed(4)}`, {
                id: `phys-fit-brsum-${findings.length + 1}`,
                detector: "phys_particle_fit_stats",
                label: "Decay branching fractions do not sum to reported Total",
                severity: totalGap > 0.08 ? "CRITICAL" : "HIGH",
                excerpt: totalRow.rowText.slice(0, 220),
                reported: `Reported Total = ${(totalRow.frac * 100).toFixed(2)}% across ${channelRows.length} channels`,
                computed: `Sum of channels = ${(sumFrac * 100).toFixed(2)}%`,
                explanation: `The ${channelRows.length} tabulated decay channels sum to ${(sumFrac * 100).toFixed(2)}%, contradicting the printed Total of ${(totalRow.frac * 100).toFixed(2)}%.`,
                assumption: "Mutually exclusive decay channels listed under a single decaying parent state.",
              });
            }
          }

          if (sumFrac - sumHalf - errSlack > 1.02) {
            pushFinding(`br-over100:${tbl.startLine}:${sumFrac.toFixed(4)}`, {
              id: `phys-fit-brsum-${findings.length + 1}`,
              detector: "phys_particle_fit_stats",
              label: "Exclusive decay branching fractions sum above 100%",
              severity: "CRITICAL",
              excerpt: channelRows.map((c) => `${c.label}: ${c.raw}`).join("; ").slice(0, 220),
              reported: `Sum of ${channelRows.length} channels = ${(sumFrac * 100).toFixed(2)}%`,
              computed: "Exhaustive probability conservation requires Σ BR_i ≤ 100%",
              explanation: `Mutually exclusive decay channels sum to ${(sumFrac * 100).toFixed(2)}%, exceeding 100% beyond rounding and reported uncertainty.`,
              assumption: "Mutually exclusive decay channels of a single decaying particle/state.",
            });
          } else if (isExhaustive && 1 - (sumFrac + sumHalf + errSlack) > 0.03) {
            pushFinding(`br-under100:${tbl.startLine}:${sumFrac.toFixed(4)}`, {
              id: `phys-fit-brsum-${findings.length + 1}`,
              detector: "phys_particle_fit_stats",
              label: "Exhaustive decay branching fractions fail to sum to 100%",
              severity: "HIGH",
              excerpt: channelRows.map((c) => `${c.label}: ${c.raw}`).join("; ").slice(0, 220),
              reported: `Sum of ${channelRows.length} exhaustive channels = ${(sumFrac * 100).toFixed(2)}%`,
              computed: "Exhaustive branching fractions must sum to 100%",
              explanation: `The table is labeled as exhaustive/complete decay modes, yet the channels sum to only ${(sumFrac * 100).toFixed(2)}%.`,
              assumption: "Table reports a complete set of mutually exclusive decay channels.",
            });
          }
        }
      }
    }
  }

  if (!docIsSem) {
    const inlineSlashRe =
      /(?:χ²|χ2|chi2|chi²)\s*\/\s*(?:ν|nu|dof|d\.o\.f\.|ndf|df)\s*=\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*=\s*(\d+(?:\.\d+)?)/gi;
    for (const m of norm.matchAll(inlineSlashRe)) {
      const cNum = parseSciOrDec(m[1] ?? "");
      const dNum = parseSciOrDec(m[2] ?? "");
      const rNum = parseSciOrDec(m[3] ?? "");
      if (!cNum || !dNum || !rNum || dNum.val <= 0) continue;
      const dHalf = dNum.decimals === 0 ? 0 : dNum.halfUlp;
      const calc = computeReducedChi2(cNum.val, dNum.val);
      const calcLo = Math.max(0, cNum.val - cNum.halfUlp) / (dNum.val + dHalf);
      const calcHi = (cNum.val + cNum.halfUlp) / Math.max(1e-6, dNum.val - dHalf);
      const gap = intervalGap(rNum.val - rNum.halfUlp, rNum.val + rNum.halfUlp, calcLo, calcHi);
      if (gap > Math.max(0.02, 0.02 * calc, rNum.halfUlp + 0.005)) {
        pushFinding(`inline-rchi2:${m[1]}:${m[2]}:${m[3]}`, {
          id: `phys-fit-rchi2-${findings.length + 1}`,
          detector: "phys_particle_fit_stats",
          label: "Inline reduced χ² contradicts χ² / dof",
          severity: Math.abs(rNum.val - calc) / Math.max(0.1, calc) > 0.15 ? "CRITICAL" : "HIGH",
          excerpt: snippetAt(norm, m.index ?? 0, m[0].length).slice(0, 220),
          reported: `χ²/dof = ${m[1]}/${m[2]} = ${m[3]}`,
          computed: `${m[1]} / ${m[2]} = ${calc.toFixed(4)}`,
          explanation: `Direct division ${m[1]} / ${m[2]} equals ${calc.toFixed(4)}, contradicting reported reduced χ² = ${m[3]}.`,
          assumption: "Exact ratio χ² / dof.",
        });
      }
    }

    const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
    for (const sent of sentences) {
      if (sent.length < 20 || sent.length > 500 || sent.includes("\t")) continue;
      const cM = sent.match(/(?:^|[\s(,;])(?:χ²|χ2|chi2|chi[- ]?squared?)\s*=\s*(\d+(?:\.\d+)?)/i);
      const dM = sent.match(/(?:^|[\s(,;])(?:dof|d\.o\.f\.|ndf|ndof|ν)\s*=\s*(\d+(?:\.\d+)?)|\bfor\s+(\d+)\s+degrees?\s+of\s+freedom/i);
      const rM = sent.match(
        /(?:reduced\s+(?:χ²|χ2|chi[- ]?squared?)|χ²_?(?:red|ν|nu)|χ2_?(?:red|ν|nu)|χ²\s*\/\s*(?:ν|nu|dof|ndf))\s*=\s*(\d+(?:\.\d+)?)(?!\s*\/)/i,
      );
      if (!cM?.[1] || !(dM?.[1] || dM?.[2]) || !rM?.[1]) continue;
      const cNum = parseSciOrDec(cM[1]);
      const dNum = parseSciOrDec(dM[1] ?? dM[2] ?? "");
      const rNum = parseSciOrDec(rM[1]);
      if (!cNum || !dNum || !rNum || dNum.val <= 0) continue;
      const dHalf = dNum.decimals === 0 ? 0 : dNum.halfUlp;
      const calc = computeReducedChi2(cNum.val, dNum.val);
      const calcLo = Math.max(0, cNum.val - cNum.halfUlp) / (dNum.val + dHalf);
      const calcHi = (cNum.val + cNum.halfUlp) / Math.max(1e-6, dNum.val - dHalf);
      const gap = intervalGap(rNum.val - rNum.halfUlp, rNum.val + rNum.halfUlp, calcLo, calcHi);
      if (gap > Math.max(0.02, 0.02 * calc, rNum.halfUlp + 0.005)) {
        pushFinding(`sent-rchi2:${cNum.raw}:${dNum.raw}:${rNum.raw}`, {
          id: `phys-fit-rchi2-${findings.length + 1}`,
          detector: "phys_particle_fit_stats",
          label: "Inline reduced χ² contradicts χ² and degrees of freedom",
          severity: Math.abs(rNum.val - calc) / Math.max(0.1, calc) > 0.15 ? "CRITICAL" : "HIGH",
          excerpt: sent.slice(0, 220),
          reported: `χ² = ${cNum.raw}, dof = ${dNum.raw}, χ²_red = ${rNum.raw}`,
          computed: `χ² / dof = ${calc.toFixed(4)}`,
          explanation: `From χ² = ${cNum.raw} and dof = ${dNum.raw}, reduced chi-squared is ${calc.toFixed(4)}, contradicting reported ${rNum.raw}.`,
          assumption: "Same model fit for χ², dof, and reduced χ².",
        });
      }
    }
  }

  return findings;
}

const QUANTUM_STATE_CONTEXT_CUE =
  /\b(?:qubits?|qutrits?|qudits?|quantum\s+(?:state|gate|process|circuit|tomography|teleportation|channel|entanglement|correlation)|density\s+matrix|CHSH|bell\s+inequality|bell\s+test|tsirelson|entangl\w*|fidelity|purity|EQE|IQE|external\s+quantum\s+efficiency|internal\s+quantum\s+efficiency)\b|Tr\s*\(\s*ρ\s*(?:2|²|\^2)\s*\)/i;

const SUPERQUANTUM_CHSH_CUE =
  /\b(?:PR[- ]?box|popescu[- ]?rohrlich|non[- ]?signaling|no[- ]?signaling|super[- ]?quantum|post[- ]?select|mermin|svetlichny|cglmp|chained\s+bell|I_?3322|macrorealism|leggett|boxworld|algebraic\s+(?:max|bound|limit)|maximum\s+of\s+4|up\s+to\s+4|general\s+probabilistic\s+theor|loophole\s+exploit)\b/i;

const MEG_GAIN_QE_CUE =
  /\b(?:multi[- ]?exciton|multiple\s+exciton|\bMEG\b|singlet\s+fission|down[- ]?conversion|quantum\s+cutting|carrier\s+multiplication|impact\s+ionization|photoconductive\s+gain|internal\s+gain|avalanche|photomultiplier|PM[- ]?OPD|gain\s*>\s*1|gain\s+exceeding)\b/i;

function detectExplicitDimension(ctx: string): number | null {
  if (/\b(?:multi[- ]?qubit|n[- ]?qubit|continuous[- ]?variable|bosonic|fock|oscillator|infinite[- ]?dim)\b/i.test(ctx)) {
    return null;
  }
  const has1 = /\b(?:single[- ]?qubit|one[- ]?qubit|1[- ]?qubit|two[- ]?level\s+system)\b/i.test(ctx);
  const has2 = /\b(?:two[- ]?qubit|2[- ]?qubit|bell\s+state)\b/i.test(ctx);
  const has3 = /\b(?:three[- ]?qubit|3[- ]?qubit)\b/i.test(ctx);
  const hasQutrit = /\b(?:single[- ]?qutrit|1[- ]?qutrit|qutrit)\b/i.test(ctx);
  const count = [has1, has2, has3, hasQutrit].filter(Boolean).length;
  if (count > 1) return null;
  if (has1) return 2;
  if (hasQutrit) return 3;
  if (has2) return 4;
  if (has3) return 8;
  const dM = ctx.match(/\b(?:hilbert\s+space\s+)?dim(?:ension)?\s*(?:d\s*)?=\s*(\d{1,3})\b/i);
  if (dM?.[1]) {
    const d = Number(dM[1]);
    if (Number.isInteger(d) && d >= 2 && d <= 64) return d;
  }
  return null;
}

export function scanPhysQuantumBounds(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!QUANTUM_STATE_CONTEXT_CUE.test(norm)) return findings;

  const docMegGain = MEG_GAIN_QE_CUE.test(norm);

  const pushFinding = (key: string, f: AdvancedFinding) => {
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  const tables = parseTabTables(norm);

  for (const tbl of tables) {
    const tblCtx = `${tbl.caption} ${tbl.mergedHeaders.join(" ")} ${tbl.foot}`;
    const tblHasQuantumState =
      /\b(?:qubit|qutrit|qudit|quantum|tomography|density\s+matrix|bell|entangl|gate|teleportation|circuit|state\s+fidelity|process\s+fidelity|purity|Tr\s*\(\s*ρ)\b/i.test(
        tblCtx,
      );
    const tblHasChsh = /\b(?:CHSH|bell\s+(?:inequality|parameter|test|violation)|tsirelson)\b/i.test(tblCtx);
    const tblSuperquantum = SUPERQUANTUM_CHSH_CUE.test(tblCtx);
    const tblMegGain = docMegGain || MEG_GAIN_QE_CUE.test(tblCtx);
    const tblDim = detectExplicitDimension(tblCtx);

    const findCol = (re: RegExp, excludeRe?: RegExp): number =>
      tbl.mergedHeaders.findIndex((h, idx) => {
        const leaf = tbl.leafHeaders[idx] ?? h;
        const clean = leaf.replace(/\s*\([^)]*\)/g, "").trim();
        if (STAT_COL_EXCLUDE_RE.test(leaf)) return false;
        if (excludeRe && (excludeRe.test(h) || excludeRe.test(leaf))) return false;
        return re.test(clean) || re.test(leaf);
      });

    const fidCol = tblHasQuantumState
      ? findCol(
          /^(?:F|fidelity|state\s+fidelity|gate\s+fidelity|process\s+fidelity|bell\s+fidelity|avg\.?\s*fidelity)$/i,
          /\b(?:infidelity|1\s*[-−–]\s*F|gain|improve|enhance|ratio|change|ΔF|delta|dB|f[- ]?stat|f[- ]?val|f1|err|σ)\b/i,
        )
      : -1;
    const purCol = tblHasQuantumState
      ? findCol(
          /^(?:P|purity|state\s+purity|Tr\s*\(\s*ρ\s*(?:2|²|\^2)\s*\)|γ)$/i,
          /\b(?:p[- ]?val|power|period|pressure|chemical|spectral|phase|gamma|err|σ)\b/i,
        )
      : -1;
    const dimCol = tblHasQuantumState
      ? findCol(/^(?:d|dim|dimension|hilbert\s+dim)$/i, /\b(?:distance|spacing|diameter|depth|err)\b/i)
      : -1;
    const chshCol =
      tblHasChsh && !tblSuperquantum
        ? findCol(
            /^(?:S|\|S\||S_?CHSH|CHSH|bell\s+parameter)$/i,
            /\b(?:entropy|von\s+neumann|concurrence|negativity|err|σ|std|sd|se|sample|snr|signal)\b/i,
          )
        : -1;
    const eqeCol = findCol(
      /^(?:EQE|EQE_?(?:max|peak)?|external\s+quantum\s+efficiency)$/i,
      /\b(?:gain|ratio|change|enhance|improve|err|σ|wavelength|λ)\b/i,
    );
    const iqeCol = findCol(
      /^(?:IQE|IQE_?(?:max|peak)?|internal\s+quantum\s+efficiency)$/i,
      /\b(?:gain|ratio|change|enhance|improve|err|σ|wavelength|λ)\b/i,
    );

    const fidPctHdr = fidCol >= 0 && /%|percent/i.test(tbl.mergedHeaders[fidCol] ?? "");
    const purPctHdr = purCol >= 0 && /%|percent/i.test(tbl.mergedHeaders[purCol] ?? "");
    const eqeHdr = eqeCol >= 0 ? (tbl.mergedHeaders[eqeCol] ?? "") : "";
    const iqeHdr = iqeCol >= 0 ? (tbl.mergedHeaders[iqeCol] ?? "") : "";
    const eqeValsAll =
      eqeCol >= 0
        ? tbl.rows.map((row) => parseLeadingNum(row[eqeCol] ?? "")?.val).filter((v): v is number => v !== undefined)
        : [];
    const iqeValsAll =
      iqeCol >= 0
        ? tbl.rows.map((row) => parseLeadingNum(row[iqeCol] ?? "")?.val).filter((v): v is number => v !== undefined)
        : [];
    const eqePctCol = /%|percent/i.test(eqeHdr) || eqeValsAll.some((v) => v > 1.5);
    const iqePctCol = /%|percent/i.test(iqeHdr) || iqeValsAll.some((v) => v > 1.5);

    for (let r = 0; r < tbl.rows.length; r++) {
      const row = tbl.rows[r] ?? [];
      const rowLabel = (row[0] ?? "").trim() || `Row ${r + 1}`;
      if (SUMMARY_OR_STAT_ROW_RE.test(rowLabel)) continue;

      if (fidCol >= 0) {
        const meta = parseLeadingNumWithMeta(row[fidCol] ?? "");
        if (meta) {
          const isPct = meta.num.isPercent || fidPctHdr;
          const scale = isPct ? 0.01 : 1;
          const fVal = meta.num.val * scale;
          const fHalf = meta.num.halfUlp * scale;
          const fErr = (meta.err ?? 0) * scale;
          if (Math.abs(fVal) < 10 && (fVal - fHalf - 1.5 * fErr > 1.005 || fVal + fHalf + 1.5 * fErr < -0.005)) {
            pushFinding(`fid:${tbl.startLine}:${r}:${meta.num.raw}`, {
              id: `phys-q-fid-${findings.length + 1}`,
              detector: "phys_quantum_bounds",
              label: `Quantum fidelity outside [0, 1] (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `F = ${meta.num.raw}${isPct && !meta.num.isPercent ? "%" : ""}`,
              computed: isPct ? "Quantum fidelity requires 0% ≤ F ≤ 100%" : "Quantum fidelity requires 0 ≤ F ≤ 1",
              explanation: `Physical quantum state/process fidelity is bounded in [0, 1]; reported F = ${meta.num.raw}${isPct && !meta.num.isPercent ? "%" : ""} exceeds physical bounds beyond rounding and uncertainty.`,
              assumption: "Normalized physical quantum state or process fidelity F ∈ [0, 1].",
            });
          }
        }
      }

      if (purCol >= 0) {
        const meta = parseLeadingNumWithMeta(row[purCol] ?? "");
        if (meta) {
          const isPct = meta.num.isPercent || purPctHdr;
          const scale = isPct ? 0.01 : 1;
          const pVal = meta.num.val * scale;
          const pHalf = meta.num.halfUlp * scale;
          const pErr = (meta.err ?? 0) * scale;
          const rowDimMeta = dimCol >= 0 ? parseLeadingNumWithMeta(row[dimCol] ?? "") : null;
          const rowDim =
            rowDimMeta && Number.isInteger(rowDimMeta.num.val) && rowDimMeta.num.val >= 2
              ? rowDimMeta.num.val
              : (detectExplicitDimension(rowLabel) ?? tblDim);
          const minPur = rowDim !== null ? computeMinPurity(rowDim) : 0;

          if (Math.abs(pVal) < 10 && pVal - pHalf - 1.5 * pErr > 1.005) {
            pushFinding(`pur-hi:${tbl.startLine}:${r}:${meta.num.raw}`, {
              id: `phys-q-pur-${findings.length + 1}`,
              detector: "phys_quantum_bounds",
              label: `Quantum state purity Tr(ρ²) exceeds 1 (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `Tr(ρ²) = ${meta.num.raw}${isPct && !meta.num.isPercent ? "%" : ""}`,
              computed: "Physical density matrices require Tr(ρ²) ≤ 1",
              explanation: `For any physical quantum state ρ ≥ 0 with Tr(ρ) = 1, purity satisfies Tr(ρ²) ≤ 1; reported ${pVal.toFixed(4)} violates positivity.`,
              assumption: "Normalized physical quantum density operator ρ.",
            });
          } else if (Math.abs(pVal) < 10 && pVal + pHalf + 1.5 * pErr < minPur - 0.005) {
            pushFinding(`pur-lo:${tbl.startLine}:${r}:${meta.num.raw}:${rowDim ?? 0}`, {
              id: `phys-q-pur-${findings.length + 1}`,
              detector: "phys_quantum_bounds",
              label:
                rowDim !== null
                  ? `Quantum state purity Tr(ρ²) below 1/d = ${minPur.toFixed(4)} (${rowLabel})`
                  : `Quantum state purity Tr(ρ²) is negative (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `Tr(ρ²) = ${meta.num.raw}${rowDim !== null ? ` (d = ${rowDim})` : ""}`,
              computed:
                rowDim !== null
                  ? `Minimum purity for d = ${rowDim} is 1/d = ${minPur.toFixed(4)}`
                  : "Tr(ρ²) ≥ 0",
              explanation:
                rowDim !== null
                  ? `By Cauchy-Schwarz, any d = ${rowDim} density matrix satisfies Tr(ρ²) ≥ 1/d = ${minPur.toFixed(4)}; reported ${pVal.toFixed(4)} lies below the maximally mixed floor.`
                  : `Purity Tr(ρ²) cannot be negative (reported ${pVal.toFixed(4)}).`,
              assumption: rowDim !== null ? `Hilbert space dimension d = ${rowDim}.` : "Physical quantum density operator.",
            });
          }
        }
      }

      if (chshCol >= 0) {
        const meta = parseLeadingNumWithMeta(row[chshCol] ?? "");
        if (meta && !SUPERQUANTUM_CHSH_CUE.test(rowLabel)) {
          const sAbs = Math.abs(meta.num.val);
          const sHalf = meta.num.halfUlp;
          const sErr = meta.err ?? 0;
          if (sAbs < 20 && sAbs - sHalf - 2.0 * sErr > TSIRELSON_BOUND + 0.015) {
            pushFinding(`chsh:${tbl.startLine}:${r}:${meta.num.raw}`, {
              id: `phys-q-chsh-${findings.length + 1}`,
              detector: "phys_quantum_bounds",
              label: `Bell-CHSH parameter |S| exceeds Tsirelson ceiling 2√2 (${rowLabel})`,
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `S = ${meta.num.raw}${meta.err !== null ? ` ± ${meta.err}` : ""}`,
              computed: `Quantum Tsirelson ceiling |S| ≤ 2√2 ≈ ${TSIRELSON_BOUND.toFixed(4)}`,
              explanation: `For quantum correlations without post-selection or signaling, the CHSH parameter satisfies |S| ≤ 2√2 ≈ 2.8284; reported |S| = ${sAbs.toFixed(4)}${meta.err !== null ? ` ± ${meta.err}` : ""} exceeds Tsirelson's bound by more than 2σ.`,
              assumption: "Standard bipartite Bell-CHSH inequality under quantum mechanics (no post-selection or superquantum PR-box).",
            });
          }
        }
      }

      const eqeMeta = eqeCol >= 0 ? parseLeadingNumWithMeta(row[eqeCol] ?? "") : null;
      const iqeMeta = iqeCol >= 0 ? parseLeadingNumWithMeta(row[iqeCol] ?? "") : null;

      const eqeFrac = eqeMeta
        ? {
            val: eqeMeta.num.isPercent || eqePctCol ? eqeMeta.num.val / 100 : eqeMeta.num.val,
            half: eqeMeta.num.isPercent || eqePctCol ? eqeMeta.num.halfUlp / 100 : eqeMeta.num.halfUlp,
            err: (eqeMeta.err ?? 0) * (eqeMeta.num.isPercent || eqePctCol ? 0.01 : 1),
            isPct: eqeMeta.num.isPercent || eqePctCol,
            raw: eqeMeta.num.raw,
          }
        : null;
      const iqeFrac = iqeMeta
        ? {
            val: iqeMeta.num.isPercent || iqePctCol ? iqeMeta.num.val / 100 : iqeMeta.num.val,
            half: iqeMeta.num.isPercent || iqePctCol ? iqeMeta.num.halfUlp / 100 : iqeMeta.num.halfUlp,
            err: (iqeMeta.err ?? 0) * (iqeMeta.num.isPercent || iqePctCol ? 0.01 : 1),
            isPct: iqeMeta.num.isPercent || iqePctCol,
            raw: iqeMeta.num.raw,
          }
        : null;

      if (eqeFrac && iqeFrac && eqeFrac.val >= 0 && iqeFrac.val >= 0) {
        if (eqeFrac.val - eqeFrac.half - eqeFrac.err > iqeFrac.val + iqeFrac.half + iqeFrac.err + 0.008) {
          pushFinding(`eqe-iqe:${tbl.startLine}:${r}:${eqeFrac.raw}:${iqeFrac.raw}`, {
            id: `phys-q-qe-${findings.length + 1}`,
            detector: "phys_quantum_bounds",
            label: `External quantum efficiency exceeds internal quantum efficiency (${rowLabel})`,
            severity: "CRITICAL",
            excerpt: row.join(" | ").slice(0, 220),
            reported: `EQE = ${(eqeFrac.val * 100).toFixed(2)}%, IQE = ${(iqeFrac.val * 100).toFixed(2)}%`,
            computed: "Physical efficiency bound: EQE ≤ IQE",
            explanation: `Because optical outcoupling η_out ≤ 1 (emitters) and reflectance R ≥ 0 (detectors/PV), EQE cannot exceed IQE; reported EQE = ${(eqeFrac.val * 100).toFixed(2)}% > IQE = ${(iqeFrac.val * 100).toFixed(2)}%.`,
            assumption: "EQE and IQE measured on the same device and operating point.",
          });
        }
      }

      if (iqeFrac && !tblMegGain && iqeFrac.val - iqeFrac.half - 1.5 * iqeFrac.err > 1.008 && iqeFrac.val < 5) {
        pushFinding(`iqe-100:${tbl.startLine}:${r}:${iqeFrac.raw}`, {
          id: `phys-q-iqe-${findings.length + 1}`,
          detector: "phys_quantum_bounds",
          label: `Internal quantum efficiency exceeds 100% (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: row.join(" | ").slice(0, 220),
          reported: `IQE = ${(iqeFrac.val * 100).toFixed(2)}%`,
          computed: "Single-exciton bound: IQE ≤ 100%",
          explanation: `Without multi-exciton generation, down-conversion, or carrier multiplication, internal quantum efficiency cannot exceed 100% (reported ${(iqeFrac.val * 100).toFixed(2)}%).`,
          assumption: "Single-photon / single-exciton device without MEG, singlet fission, or photoconductive gain.",
        });
      }

      if (eqeFrac && !tblMegGain && eqeFrac.val - eqeFrac.half - 1.5 * eqeFrac.err > 1.008 && eqeFrac.val < 5) {
        pushFinding(`eqe-100:${tbl.startLine}:${r}:${eqeFrac.raw}`, {
          id: `phys-q-eqe-${findings.length + 1}`,
          detector: "phys_quantum_bounds",
          label: `External quantum efficiency exceeds 100% (${rowLabel})`,
          severity: "CRITICAL",
          excerpt: row.join(" | ").slice(0, 220),
          reported: `EQE = ${(eqeFrac.val * 100).toFixed(2)}%`,
          computed: "Single-exciton passive bound: EQE ≤ 100%",
          explanation: `Without multi-exciton generation, down-conversion, or photoconductive gain, external quantum efficiency cannot exceed 100% (reported ${(eqeFrac.val * 100).toFixed(2)}%).`,
          assumption: "Passive optoelectronic device without MEG, singlet fission, or internal gain.",
        });
      }
    }
  }

  const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
  for (const sent of sentences) {
    if (sent.length < 15 || sent.length > 550 || sent.includes("\t")) continue;

    if (/\b(?:CHSH|bell\s+(?:inequality|parameter|test|violation)|tsirelson)\b/i.test(sent) && !SUPERQUANTUM_CHSH_CUE.test(sent)) {
      const sRe =
        /\b(?:CHSH\s+(?:value|parameter|score)?\s*)?(?:\|S\||S(?:_?CHSH)?)\s*(?:=|of|was|is|reached)\s*([+-]?\d+(?:\.\d+)?)(?:\s*(?:±|\+\/-)\s*(\d+(?:\.\d+)?))?/g;
      for (const m of sent.matchAll(sRe)) {
        const sNum = parseSciOrDec(m[1] ?? "");
        if (!sNum) continue;
        const sAbs = Math.abs(sNum.val);
        const sErr = m[2] ? Number(m[2]) : 0;
        if (sAbs < 20 && sAbs - sNum.halfUlp - 2.0 * sErr > TSIRELSON_BOUND + 0.015) {
          pushFinding(`prose-chsh:${m[1]}:${m[2] ?? ""}`, {
            id: `phys-q-chsh-${findings.length + 1}`,
            detector: "phys_quantum_bounds",
            label: "Inline Bell-CHSH parameter |S| exceeds Tsirelson ceiling 2√2",
            severity: "CRITICAL",
            excerpt: sent.slice(0, 220),
            reported: `S = ${m[1]}${m[2] ? ` ± ${m[2]}` : ""}`,
            computed: `Quantum Tsirelson ceiling |S| ≤ 2√2 ≈ ${TSIRELSON_BOUND.toFixed(4)}`,
            explanation: `Quantum mechanics bounds the CHSH Bell parameter at |S| ≤ 2√2 ≈ 2.8284; reported |S| = ${sAbs.toFixed(4)}${m[2] ? ` ± ${m[2]}` : ""} exceeds Tsirelson's ceiling.`,
            assumption: "Standard quantum Bell-CHSH correlation (no post-selection or non-signaling PR-box).",
          });
        }
      }
    }

    if (/\b(?:quantum|qubit|qutrit|state|gate|process|bell|teleportation|tomography)\b/i.test(sent)) {
      const fidM = sent.match(
        /\b(?:state|gate|process|bell|quantum)?\s*fidelity\s*(?:F\s*)?(?:of|was|is|=|:)\s*([+-]?\d+(?:\.\d+)?)\s*(?:(?:±|\+\/-)\s*(\d+(?:\.\d+)?)\s*)?(%?)/i,
      );
      if (fidM?.[1] && !/\b(?:infidelity|gain|improve|enhance|increase|by)\b/i.test(sent.slice(Math.max(0, (fidM.index ?? 0) - 25), (fidM.index ?? 0) + 15))) {
        const isPct = Boolean(fidM[3]);
        const fNum = parseSciOrDec(fidM[1]);
        if (fNum) {
          const scale = isPct ? 0.01 : 1;
          const fVal = fNum.val * scale;
          const fHalf = fNum.halfUlp * scale;
          const fErr = (fidM[2] ? Number(fidM[2]) : 0) * scale;
          if (Math.abs(fVal) < 10 && (fVal - fHalf - 1.5 * fErr > 1.005 || fVal + fHalf + 1.5 * fErr < -0.005)) {
            pushFinding(`prose-fid:${fidM[1]}:${fidM[3] ?? ""}`, {
              id: `phys-q-fid-${findings.length + 1}`,
              detector: "phys_quantum_bounds",
              label: "Inline quantum fidelity outside [0, 1]",
              severity: "CRITICAL",
              excerpt: sent.slice(0, 220),
              reported: `F = ${fidM[1]}${fidM[2] ? ` ± ${fidM[2]}` : ""}${fidM[3] ?? ""}`,
              computed: isPct ? "0% ≤ F ≤ 100%" : "0 ≤ F ≤ 1",
              explanation: `Physical quantum fidelity must lie in [0, 1]; reported ${fidM[1]}${fidM[3] ?? ""} lies outside valid bounds.`,
              assumption: "Physical normalized quantum fidelity.",
            });
          }
        }
      }

      const purM = sent.match(
        /\b(?:state\s+purity|purity|Tr\s*\(\s*ρ\s*(?:2|²|\^2)\s*\))\s*(?:of|was|is|=|:)\s*([+-]?\d+(?:\.\d+)?)\s*(?:(?:±|\+\/-)\s*(\d+(?:\.\d+)?)\s*)?(%?)/i,
      );
      if (purM?.[1]) {
        const isPct = Boolean(purM[3]);
        const pNum = parseSciOrDec(purM[1]);
        if (pNum) {
          const scale = isPct ? 0.01 : 1;
          const pVal = pNum.val * scale;
          const pHalf = pNum.halfUlp * scale;
          const pErr = (purM[2] ? Number(purM[2]) : 0) * scale;
          const dim = detectExplicitDimension(sent);
          const minPur = dim !== null ? computeMinPurity(dim) : 0;
          if (Math.abs(pVal) < 10 && pVal - pHalf - 1.5 * pErr > 1.005) {
            pushFinding(`prose-pur-hi:${purM[1]}`, {
              id: `phys-q-pur-${findings.length + 1}`,
              detector: "phys_quantum_bounds",
              label: "Inline quantum state purity Tr(ρ²) exceeds 1",
              severity: "CRITICAL",
              excerpt: sent.slice(0, 220),
              reported: `Tr(ρ²) = ${purM[1]}${purM[2] ? ` ± ${purM[2]}` : ""}${purM[3] ?? ""}`,
              computed: "Tr(ρ²) ≤ 1",
              explanation: `Quantum state purity Tr(ρ²) cannot exceed 1; reported ${pVal.toFixed(4)} is non-physical.`,
              assumption: "Normalized physical density matrix ρ.",
            });
          } else if (Math.abs(pVal) < 10 && pVal + pHalf + 1.5 * pErr < minPur - 0.005) {
            pushFinding(`prose-pur-lo:${purM[1]}:${dim ?? 0}`, {
              id: `phys-q-pur-${findings.length + 1}`,
              detector: "phys_quantum_bounds",
              label:
                dim !== null
                  ? `Inline quantum state purity Tr(ρ²) below 1/d = ${minPur.toFixed(4)}`
                  : "Inline quantum state purity Tr(ρ²) is negative",
              severity: "CRITICAL",
              excerpt: sent.slice(0, 220),
              reported: `Tr(ρ²) = ${purM[1]}${dim !== null ? ` (d = ${dim})` : ""}`,
              computed: dim !== null ? `Tr(ρ²) ≥ 1/d = ${minPur.toFixed(4)}` : "Tr(ρ²) ≥ 0",
              explanation:
                dim !== null
                  ? `For Hilbert space dimension d = ${dim}, purity must satisfy Tr(ρ²) ≥ 1/d = ${minPur.toFixed(4)}; reported ${pVal.toFixed(4)} violates this floor.`
                  : `Quantum purity Tr(ρ²) cannot be negative.`,
              assumption: dim !== null ? `Explicit Hilbert space dimension d = ${dim}.` : "Physical quantum density matrix.",
            });
          }
        }
      }
    }

    if (/\b(?:EQE|IQE|external\s+quantum\s+efficiency|internal\s+quantum\s+efficiency)\b/i.test(sent)) {
      const sentMegGain = docMegGain || MEG_GAIN_QE_CUE.test(sent);
      const eqeM = sent.match(
        /\b(?:EQE|external\s+quantum\s+efficiency)\s*(?:of|was|is|=|:)\s*(\d+(?:\.\d+)?)\s*(?:(?:±|\+\/-)\s*(\d+(?:\.\d+)?)\s*)?(%?)/i,
      );
      const iqeM = sent.match(
        /\b(?:IQE|internal\s+quantum\s+efficiency)\s*(?:of|was|is|=|:)\s*(\d+(?:\.\d+)?)\s*(?:(?:±|\+\/-)\s*(\d+(?:\.\d+)?)\s*)?(%?)/i,
      );
      const eqeN = eqeM?.[1] ? parseSciOrDec(eqeM[1]) : null;
      const iqeN = iqeM?.[1] ? parseSciOrDec(iqeM[1]) : null;
      const eqeScale = eqeM?.[3] || (eqeN && eqeN.val > 1.5) ? 0.01 : 1;
      const iqeScale = iqeM?.[3] || (iqeN && iqeN.val > 1.5) ? 0.01 : 1;

      if (
        eqeN &&
        iqeN &&
        !/\b(?:vs\.?|versus|compared\s+to|whereas|respectively)\b/i.test(sent)
      ) {
        const eVal = eqeN.val * eqeScale;
        const iVal = iqeN.val * iqeScale;
        const eHalf = eqeN.halfUlp * eqeScale;
        const iHalf = iqeN.halfUlp * iqeScale;
        const eErr = (eqeM?.[2] ? Number(eqeM[2]) : 0) * eqeScale;
        const iErr = (iqeM?.[2] ? Number(iqeM[2]) : 0) * iqeScale;
        if (eVal - eHalf - eErr > iVal + iHalf + iErr + 0.008) {
          pushFinding(`prose-eqe-iqe:${eqeN.raw}:${iqeN.raw}`, {
            id: `phys-q-qe-${findings.length + 1}`,
            detector: "phys_quantum_bounds",
            label: "Inline EQE exceeds IQE",
            severity: "CRITICAL",
            excerpt: sent.slice(0, 220),
            reported: `EQE = ${(eVal * 100).toFixed(2)}%, IQE = ${(iVal * 100).toFixed(2)}%`,
            computed: "EQE ≤ IQE",
            explanation: `Reported external quantum efficiency (${(eVal * 100).toFixed(2)}%) exceeds internal quantum efficiency (${(iVal * 100).toFixed(2)}%).`,
            assumption: "Same device and operating point for EQE and IQE.",
          });
        }
      }

      if (iqeN && !sentMegGain) {
        const iVal = iqeN.val * iqeScale;
        const iHalf = iqeN.halfUlp * iqeScale;
        const iErr = (iqeM?.[2] ? Number(iqeM[2]) : 0) * iqeScale;
        if (iVal - iHalf - 1.5 * iErr > 1.008 && iVal < 5) {
          pushFinding(`prose-iqe-100:${iqeN.raw}`, {
            id: `phys-q-iqe-${findings.length + 1}`,
            detector: "phys_quantum_bounds",
            label: "Inline internal quantum efficiency exceeds 100%",
            severity: "CRITICAL",
            excerpt: sent.slice(0, 220),
            reported: `IQE = ${(iVal * 100).toFixed(2)}%`,
            computed: "IQE ≤ 100%",
            explanation: `Without multi-exciton generation or down-conversion, IQE cannot exceed 100% (reported ${(iVal * 100).toFixed(2)}%).`,
            assumption: "Single-exciton device without MEG, singlet fission, or carrier multiplication.",
          });
        }
      }
    }
  }

  return findings;
}

export function scanFieldPhysicsAstro(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 16) return [];
  return [
    ...scanPhysAstroDistanceParallax(text),
    ...scanPhysAstroStellarExoplanet(text),
    ...scanPhysOpticsPhotonics(text),
    ...scanPhysXrdCondensed(text),
    ...scanPhysParticleFitStats(text),
    ...scanPhysQuantumBounds(text),
  ];
}
