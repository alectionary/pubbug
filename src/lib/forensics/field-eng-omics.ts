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

interface ParsedTable {
  caption: string;
  headers: string[];
  rawHeaders: string[][];
  rows: string[][];
  lineIdx: number;
}

const SUMMARY_ROW_RE =
  /(?:^(?:mean|average|avg\.?|grand\s+mean|overall\s+mean|arithmetic\s+mean|min(?:imum)?|max(?:imum)?|median|sd|s\.d\.|std\.?\s*dev\.?|se|s\.e\.|iqr|range|cv|c\.v\.|summary|rank|count|n|q[123]|p25|p50|p75|skew(?:ness)?|kurt(?:osis)?|var(?:iance)?|training(?:\s+data)?|testing(?:\s+data)?|validation(?:\s+data)?|entropy|kl)\b|^(?:25|50|75)\s*%|^\(?q[123]\)?$|\b(?:%?\s*contribution|f[- ]?val(?:ue)?|p[- ]?val(?:ue)?)\b)/i;

const TOTAL_ROW_RE =
  /^(?:total(?:\s+(?:mass|weight|mix|amount|emission|emissions|gwp|energy|impact|ghg|carbon|share|percentage|composition))?|sum(?:\s+of\s+components)?|overall\s+total|grand\s+total|all\s+(?:stages?|sources?|sectors?))(?:\s*\([^)]*\))?$/i;

const NORM_CHAR_RE = /[\u00a0\u2009\u202f\u2010-\u2014]/;

function normalizeText(text: string): string {
  if (!NORM_CHAR_RE.test(text)) return text;
  return text
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-");
}

interface SharedOmicsContext {
  norm: string;
  tables?: ParsedTable[];
}

function getSharedTables(ctx: SharedOmicsContext): ParsedTable[] {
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
    .replace(/\b([pqf])\s*-\s*(val(?:ue)?s?)\b/gi, "$1-$2")
    .replace(/\b(p)\s*\.\s*(adj(?:ust(?:ed)?)?)\b/gi, "$1.$2")
    .replace(/\blog\s+2\s*(fc|fold)/gi, "log2 $1")
    .replace(/\b(log2?\s*fc|log2?\s*fold\s*change|p-?val(?:ue)?|padj|p\.?adjust|fdr|q-?val(?:ue)?)\s+[1-9]$/i, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function parseSciOrDec(raw: string): NumVal | null {
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "")
    .replace(/\s*[*†‡§]+$/i, "")
    .trim();
  if (!cleaned || /^[<>≤≥~≈]/.test(cleaned)) return null;

  const sciMul = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*[×xX*]\s*10\s*\^?\s*\(?\s*([+-]?\d+)\s*\)?$/,
  );
  if (sciMul?.[1] && sciMul[2]) {
    const mantStr = sciMul[1].replace(/^\+/, "");
    const exp = Number(sciMul[2]);
    const mant = Number(mantStr);
    if (!Number.isFinite(mant) || !Number.isFinite(exp) || Math.abs(exp) > 300) return null;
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
    };
  }

  const sciE = cleaned.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))[eE]([+-]?\d+)$/);
  if (sciE?.[1] && sciE[2]) {
    const mantStr = sciE[1].replace(/^\+/, "");
    const exp = Number(sciE[2]);
    const mant = Number(mantStr);
    if (!Number.isFinite(mant) || !Number.isFinite(exp) || Math.abs(exp) > 300) return null;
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
    };
  }

  const dec = cleaned.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(%?)?$/);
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
  };
}

function parseLeadingNum(raw: string): NumVal | null {
  const direct = parseSciOrDec(raw);
  if (direct) return direct;
  const cleaned = raw
    .trim()
    .replace(/[−–—‐‑]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!cleaned || /^[<>≤≥~≈]/.test(cleaned)) return null;
  const m = cleaned.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:(?:[eE][+-]?\d+)|(?:\s*[×xX*]\s*10\s*\^?\s*[+-]?\d+))?)(?:\s*(%))?(?:\s*[*†‡§]+)?\s*(?:[[(,;±]|\b(?:kg|g|mg|mpa|gpa|kpa|pa|v|mv|ma|mw|kw|w|mj|gj|kwh|k|°c|c)\b)/i,
  );
  if (!m?.[1]) return null;
  return parseSciOrDec(`${m[1]}${m[2] ?? ""}`);
}

function parseParenNum(raw: string): NumVal | null {
  const m = raw.match(/\(\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?\s*%?)\s*\)/);
  if (!m?.[1]) return null;
  return parseSciOrDec(m[1]);
}

function parseRatioFraction(raw: string): { num: number; den: number; raw: string } | null {
  const cleaned = raw.trim().replace(/(?<=\d),(?=\d{3}(?:\b|$))/g, "");
  const m = cleaned.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (!m?.[1] || !m[2]) return null;
  const num = Number(m[1]);
  const den = Number(m[2]);
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || den <= 0) return null;
  return { num, den, raw: `${num}/${den}` };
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

function parseTables(text: string): ParsedTable[] {
  const lines = text.split(/\r?\n/);
  const tables: ParsedTable[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) {
      i++;
      continue;
    }
    const startIdx = i;
    const captionLines: string[] = [];
    for (let k = Math.max(0, i - 4); k < i; k++) {
      const cl = (lines[k] ?? "").trim();
      if (cl && !cl.includes("\t") && cl.length < 360) captionLines.push(cl);
    }
    const block: string[][] = [];
    while (i < lines.length && (lines[i] ?? "").includes("\t")) {
      block.push((lines[i] ?? "").split("\t").map((c) => c.trim()));
      i++;
    }
    if (block.length < 2) continue;
    const first = block[0] ?? [];
    const second = block[1];
    let headers = first;
    let rawHeaders = [first];
    let dataStart = 1;
    if (second && block.length >= 3 && isLikelyHeaderRow(second)) {
      const mergedLen = Math.max(first.length, second.length);
      const merged: string[] = [];
      let carry = "";
      for (let c = 0; c < mergedLen; c++) {
        const h1 = (first[c] ?? "").trim();
        const h2 = (second[c] ?? "").trim();
        if (h1) carry = h1;
        if (h1 && h2 && h1.toLowerCase() !== h2.toLowerCase()) {
          merged.push(`${h1} ${h2}`);
        } else if (h2 && carry && c > 0 && !h1) {
          merged.push(`${carry} ${h2}`);
        } else {
          merged.push(h2 || h1);
        }
      }
      headers = merged;
      rawHeaders = [first, second];
      dataStart = 2;
    }
    tables.push({
      caption: captionLines.join(" ").slice(0, 480),
      headers,
      rawHeaders,
      rows: block.slice(dataStart),
      lineIdx: startIdx,
    });
  }
  return tables;
}

function erfcApprox(x: number): number {
  const ax = Math.abs(x);
  if (ax === 0) return 1;
  if (ax > 26) return x > 0 ? 0 : 2;
  const t = 1 / (1 + 0.5 * ax);
  const tau =
    t *
    Math.exp(
      -ax * ax -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t *
                                  (1.48851587 +
                                    t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? tau : 2 - tau;
}

export function computeWaterBinderRatio(water: number, cement: number, scmSum = 0): number {
  if (!Number.isFinite(water) || !Number.isFinite(cement) || !Number.isFinite(scmSum)) {
    return Number.NaN;
  }
  const binder = cement + scmSum;
  if (water < 0 || binder <= 0) return Number.NaN;
  return water / binder;
}

export function computeCarnotEfficiency(tColdK: number, tHotK: number): number {
  if (
    !Number.isFinite(tColdK) ||
    !Number.isFinite(tHotK) ||
    tColdK <= 0 ||
    tHotK <= tColdK
  ) {
    return Number.NaN;
  }
  return 1 - tColdK / tHotK;
}

export function computeCarnotCopHeating(tColdK: number, tHotK: number): number {
  if (
    !Number.isFinite(tColdK) ||
    !Number.isFinite(tHotK) ||
    tColdK <= 0 ||
    tHotK <= tColdK
  ) {
    return Number.NaN;
  }
  return tHotK / (tHotK - tColdK);
}

export function computeCarnotCopCooling(tColdK: number, tHotK: number): number {
  if (
    !Number.isFinite(tColdK) ||
    !Number.isFinite(tHotK) ||
    tColdK <= 0 ||
    tHotK <= tColdK
  ) {
    return Number.NaN;
  }
  return tColdK / (tHotK - tColdK);
}

export function computeSolarFillFactor(pMax: number, voc: number, jsc: number): number {
  if (
    !Number.isFinite(pMax) ||
    !Number.isFinite(voc) ||
    !Number.isFinite(jsc) ||
    voc <= 0 ||
    jsc <= 0 ||
    pMax < 0
  ) {
    return Number.NaN;
  }
  return pMax / (voc * jsc);
}

export function computeSolarPcePercent(
  vocV: number,
  jscMaCm2: number,
  ffFrac: number,
  pInMwCm2 = 100,
): number {
  if (
    !Number.isFinite(vocV) ||
    !Number.isFinite(jscMaCm2) ||
    !Number.isFinite(ffFrac) ||
    !Number.isFinite(pInMwCm2) ||
    pInMwCm2 <= 0 ||
    vocV < 0 ||
    jscMaCm2 < 0 ||
    ffFrac < 0
  ) {
    return Number.NaN;
  }
  return ((vocV * jscMaCm2 * ffFrac) / pInMwCm2) * 100;
}

export function computeSafetyFactor(allowableStress: number, maxStress: number): number {
  if (
    !Number.isFinite(allowableStress) ||
    !Number.isFinite(maxStress) ||
    allowableStress <= 0 ||
    maxStress <= 0
  ) {
    return Number.NaN;
  }
  return allowableStress / maxStress;
}

export function computeElasticModulus(stress: number, strain: number): number {
  if (!Number.isFinite(stress) || !Number.isFinite(strain) || strain === 0) {
    return Number.NaN;
  }
  return stress / strain;
}

export function computeFoldChangeFromLog2Fc(log2fc: number, signedLinear = false): number {
  if (!Number.isFinite(log2fc) || Math.abs(log2fc) > 100) return Number.NaN;
  if (signedLinear && log2fc < 0) {
    return -Math.pow(2, -log2fc);
  }
  return Math.pow(2, log2fc);
}

export function computeGwasNegLog10P(z: number): number {
  if (!Number.isFinite(z)) return Number.NaN;
  const az = Math.abs(z);
  if (az <= 6) {
    const p = erfcApprox(az / Math.SQRT2);
    return p > 0 ? -Math.log10(p) : Number.POSITIVE_INFINITY;
  }
  let cf = az;
  for (let k = 24; k >= 1; k--) {
    cf = az + k / cf;
  }
  const log10P = (-0.5 * az * az) / Math.LN10 + Math.log10(Math.sqrt(2 / Math.PI) / cf);
  return -log10P;
}

export function computeGwasWaldP(z: number): number {
  if (!Number.isFinite(z)) return Number.NaN;
  const negLog10 = computeGwasNegLog10P(z);
  if (!Number.isFinite(negLog10)) return 0;
  if (negLog10 > 308) return 0;
  return Math.pow(10, -negLog10);
}

export function computeOraFoldEnrichment(
  k: number,
  n: number,
  m: number,
  N: number,
): number {
  if (
    !Number.isFinite(k) ||
    !Number.isFinite(n) ||
    !Number.isFinite(m) ||
    !Number.isFinite(N) ||
    n <= 0 ||
    m <= 0 ||
    N <= 0 ||
    k < 0
  ) {
    return Number.NaN;
  }
  return (k / n) / (m / N);
}

const CONCRETE_DOC_RE =
  /\b(?:concrete|mortar|cement\s+paste|portland\s+cement|mix\s+proport|mix\s+design|water[- ]to[- ]cement|water[- ]to[- ]binder|w\s*\/\s*[cb]\s+ratio|compressive\s+strength|fly\s+ash|silica\s+fume|ggbs|ggbfs|superplasticizer)\b/i;

const GEOPOLYMER_RE =
  /\b(?:geopolymer|alkali[- ]?activat|naoh|na\s*2\s*sio\s*3|sodium\s+silicate|sodium\s+hydroxide|water\s+glass|alkaline\s+(?:activator|solution|liquid)|liquid[- ]to[- ]binder|l\s*\/\s*b|a\s*\/\s*b|ss\s*\/\s*sh)\b/i;

const MIX_WATER_HDR_RE =
  /^(?:water|free\s+water|mixing\s+water|tap\s+water|w)(?:\s*\([^)]*\))?$/i;

const MIX_CEMENT_HDR_RE =
  /^(?:cement|opc|portland\s+cement|ordinary\s+portland\s+cement|pc|cem\s*[i1v]+(?:\s*[a-z0-9./-]+)?|c)(?:\s*\([^)]*\))?$/i;

const MIX_BINDER_HDR_RE =
  /^(?:binder|total\s+binder|cementitious(?:\s+materials?)?|total\s+cementitious|b)(?:\s*\([^)]*\))?$/i;

const MIX_SCM_HDR_RE =
  /^(?:fly\s+ash|fa|slag|ggbs|ggbfs|blast\s+furnace\s+slag|silica\s+fume|sf|microsilica|metakaolin|mk|limestone(?:\s+powder)?|lp|pozzolan|rice\s+husk\s+ash|rha|calcined\s+clay|nano[- ]?silica|ns|nanosilica|mineral\s+admixture|scm|filler|gypsum|lime|wood\s+ash|volcanic\s+ash|glass\s+powder|gp|marble(?:\s+powder)?|ceramic(?:\s+powder)?|brick(?:\s+powder)?|cdw(?:\s*[- ]?[a-z]+)?|clay|zeolite|ash|powder|dust|sludge|tailings)(?:\s*\([^)]*\))?$/i;

const MIX_NON_BINDER_HDR_RE =
  /\b(?:aggregate|sand|gravel|stone|granite|basalt|pebble|grit|crushed|coarse|fine|fiber|fibre|steel|polypropylene|water|w\s*\/\s*[cb]|ratio|strength|slump|flow|density|unit\s+weight|air|porosity|cost|co2|temp|age|day|%|percent|index|factor|modulus|sp\b|superplasticizer|admixture|plasticizer|hrwr|water\s+reducer|cs\b|fc\b|mpa|gpa|kn\b|mm\b|cm\b|compressive|tensile|flexural)\b/i;

const MIX_SP_HDR_RE =
  /^(?:sp|hrwr|wr|superplasticizer|super[- ]?plasticizer|water\s+reducer|admixture|plasticizer|aea|air\s+entrainer)(?:\s*\([^)]*\))?$/i;

const MIX_WB_HDR_RE =
  /^(?:w\s*\/\s*[cb]|w\s*\/\s*cm|water\s*\/\s*(?:cement|binder)|water[- ]to[- ](?:cement|binder)(?:\s+ratio)?)(?:\s*\([^)]*\))?$/i;

const MIX_PCT_HDR_RE = /(?:\bwt\s*%|\bvol\s*%|\bweight\s*%|\bmass\s*%|\(\s*%\s*\)|%)/i;

const MIX_MASS_UNIT_RE =
  /\b(?:kg\s*\/\s*m\s*[³3]|kg\s*m\s*[-−–]\s*3|kg\b|g\b|lb\s*\/\s*yd|g\s*\/\s*l)\b/i;

function extractMassUnitTag(s: string): string | null {
  if (/kg\s*\/\s*m\s*[³3]|kg\s*m\s*[-−–]\s*3/i.test(s)) return "kg/m3";
  if (/lb\s*\/\s*yd/i.test(s)) return "lb/yd3";
  if (/\(\s*kg\s*\)/i.test(s)) return "kg";
  if (/\(\s*g\s*\)/i.test(s)) return "g";
  if (/\(\s*%\s*\)|wt\s*%|vol\s*%/i.test(s)) return "%";
  return null;
}

function scanConcreteMixClosureImpl(shared: SharedOmicsContext): AdvancedFinding[] {
  const norm = shared.norm;
  if (!CONCRETE_DOC_RE.test(norm)) return [];
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = getSharedTables(shared);

  for (const tbl of tables) {
    const cleanHdrs = tbl.headers.map(cleanHeader);
    const ctxStr = `${tbl.caption} ${cleanHdrs.join(" ")}`;
    if (GEOPOLYMER_RE.test(ctxStr)) continue;
    if (/\b(?:constant\s+parameters|descriptive\s+stat|statistical\s+summary|input\s+variables|dataset\s+statistics|sensitivity\s+analysis)\b/i.test(ctxStr)) {
      continue;
    }
    if (tbl.rows.some((r) => GEOPOLYMER_RE.test(r.join(" ")))) continue;

    const hasCoarseAggAbbr = cleanHdrs.some((h) => /^ca(?:\s*\([^)]*\))?$/i.test(h));

    let waterCol = -1;
    let cementCol = -1;
    let binderCol = -1;
    let wbCol = -1;
    let wbIsStrictWc = false;
    let totalCol = -1;
    const scmCols: number[] = [];
    const extraPowderCols: number[] = [];
    const spCols: number[] = [];
    let waterCount = 0;
    let cementCount = 0;
    let wbCount = 0;

    for (let c = 0; c < cleanHdrs.length; c++) {
      const h = cleanHdrs[c] ?? "";
      if (!h) continue;
      if (MIX_WB_HDR_RE.test(h)) {
        wbCol = c;
        wbCount++;
        wbIsStrictWc = /\bw\s*\/\s*c\b|water[- /]+(?:to[- ]+)?cement\b/i.test(h) && !/binder|cm/i.test(h);
      } else if (MIX_WATER_HDR_RE.test(h) && !MIX_PCT_HDR_RE.test(h)) {
        waterCol = c;
        waterCount++;
      } else if (MIX_CEMENT_HDR_RE.test(h) && !MIX_PCT_HDR_RE.test(h)) {
        cementCol = c;
        cementCount++;
      } else if (MIX_BINDER_HDR_RE.test(h) && !MIX_PCT_HDR_RE.test(h)) {
        binderCol = c;
      } else if (
        MIX_SCM_HDR_RE.test(h) &&
        !MIX_PCT_HDR_RE.test(h) &&
        !(hasCoarseAggAbbr && /^fa(?:\s*\([^)]*\))?$/i.test(h))
      ) {
        scmCols.push(c);
      } else if (MIX_SP_HDR_RE.test(h) && !MIX_PCT_HDR_RE.test(h)) {
        spCols.push(c);
      } else if (
        TOTAL_ROW_RE.test(h) &&
        !/density|unit\s+weight|strength|slump|cost|co2/i.test(h)
      ) {
        totalCol = c;
      } else if (c > 0 && !MIX_PCT_HDR_RE.test(h) && !MIX_NON_BINDER_HDR_RE.test(h)) {
        extraPowderCols.push(c);
      }
    }

    const wUnit = waterCol !== -1 ? extractMassUnitTag(cleanHdrs[waterCol] ?? "") : null;
    const cUnit = cementCol !== -1 ? extractMassUnitTag(cleanHdrs[cementCol] ?? "") : null;
    const bUnit = binderCol !== -1 ? extractMassUnitTag(cleanHdrs[binderCol] ?? "") : null;
    const unitsCompatible =
      (!wUnit || !cUnit || wUnit === cUnit) && (!wUnit || !bUnit || wUnit === bUnit);

    if (
      wbCol !== -1 &&
      wbCount === 1 &&
      waterCol !== -1 &&
      waterCount === 1 &&
      (cementCol !== -1 || binderCol !== -1) &&
      cementCount <= 1 &&
      unitsCompatible
    ) {
      const wbIsPctHdr = MIX_PCT_HDR_RE.test(cleanHdrs[wbCol] ?? "");
      const pending: Array<{ key: string; ratioOfRatios: number; finding: AdvancedFinding }> = [];
      let evaluated = 0;

      for (const row of tbl.rows) {
        const lbl0 = (row[0] ?? "").trim();
        const lbl1 = (row[1] ?? "").trim();
        const lbl = lbl0 || lbl1 || "Mix";
        if (
          SUMMARY_ROW_RE.test(lbl0) ||
          SUMMARY_ROW_RE.test(lbl1) ||
          TOTAL_ROW_RE.test(lbl0) ||
          TOTAL_ROW_RE.test(lbl1)
        ) {
          continue;
        }
        const wbNum = parseLeadingNum(row[wbCol] ?? "");
        const wNum = parseLeadingNum(row[waterCol] ?? "");
        const cNum = cementCol !== -1 ? parseLeadingNum(row[cementCol] ?? "") : null;
        const bNum = binderCol !== -1 ? parseLeadingNum(row[binderCol] ?? "") : null;
        if (!wbNum || !wNum) continue;
        if (!cNum && !bNum) continue;

        const isPct = wbNum.isPercent || wbIsPctHdr || (wbNum.val > 10 && wbNum.val <= 100);
        const wbVal = isPct ? wbNum.val / 100 : wbNum.val;
        const wbHalf = isPct ? wbNum.halfUlp / 100 : wbNum.halfUlp;

        if (wbVal <= 0 || wbVal > 3.0) {
          const key = `conc-wb-oob:${tbl.lineIdx}:${lbl}:${wbNum.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `eng-conc-oob-${findings.length + 1}`,
              detector: "eng_concrete_mix_closure",
              label: `Impossible concrete ${wbIsStrictWc ? "w/c" : "w/b"} ratio (${lbl})`,
              severity: "CRITICAL",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: ${wbIsStrictWc ? "w/c" : "w/b"} = ${wbNum.raw}`,
              computed: "0 < w/b ≤ 3.0",
              explanation: `Concrete water-to-binder ratio must be strictly positive and bounded below 3.0; reported ${wbNum.raw} is physically impossible.`,
              assumption: "Applies to standard cementitious mix-proportion tables.",
            });
          }
          continue;
        }

        if (wNum.val <= 0) continue;

        let scmSum = 0;
        let scmHalf = 0;
        for (const sc of scmCols) {
          const v = parseLeadingNum(row[sc] ?? "");
          if (v && v.val >= 0 && !v.isPercent) {
            scmSum += v.val;
            scmHalf += v.halfUlp;
          }
        }
        let extraSum = 0;
        let extraHalf = 0;
        const extraSingles: Array<{ v: number; h: number }> = [];
        for (const ec of extraPowderCols) {
          const v = parseLeadingNum(row[ec] ?? "");
          const refMass = cNum?.val ?? bNum?.val ?? 500;
          if (v && v.val > 0 && !v.isPercent && v.val <= Math.max(refMass * 2.5, 1000)) {
            extraSum += v.val;
            extraHalf += v.halfUlp;
            extraSingles.push({ v: v.val, h: v.halfUlp });
          }
        }
        let spSum = 0;
        let spHalf = 0;
        for (const spc of spCols) {
          const v = parseLeadingNum(row[spc] ?? "");
          if (v && v.val >= 0 && !v.isPercent && v.val < wNum.val * 0.5) {
            spSum += v.val;
            spHalf += v.halfUlp;
          }
        }

        const binderCandidates: Array<{ b: number; h: number; label: string }> = [];
        if (cNum && cNum.val > 0) {
          binderCandidates.push({ b: cNum.val, h: cNum.halfUlp, label: "Cement" });
          if (scmSum > 0) {
            binderCandidates.push({
              b: cNum.val + scmSum,
              h: cNum.halfUlp + scmHalf,
              label: "Cement + SCMs",
            });
          }
          if (extraSum > 0) {
            binderCandidates.push({
              b: cNum.val + scmSum + extraSum,
              h: cNum.halfUlp + scmHalf + extraHalf,
              label: "Cement + SCMs",
            });
            for (const es of extraSingles) {
              binderCandidates.push({
                b: cNum.val + scmSum + es.v,
                h: cNum.halfUlp + scmHalf + es.h,
                label: "Cement + SCMs",
              });
            }
          }
        }
        if (bNum && bNum.val > 0) {
          binderCandidates.push({ b: bNum.val, h: bNum.halfUlp, label: "Binder" });
          if (scmSum > 0) {
            binderCandidates.push({ b: bNum.val + scmSum, h: bNum.halfUlp + scmHalf, label: "Binder + SCMs" });
          }
          if (extraSum > 0) {
            binderCandidates.push({
              b: bNum.val + scmSum + extraSum,
              h: bNum.halfUlp + scmHalf + extraHalf,
              label: "Binder + SCMs",
            });
          }
        }
        if (binderCandidates.length === 0) continue;

        evaluated++;
        let bestGap = Number.POSITIVE_INFINITY;
        let bestRatio = Number.NaN;
        let bestDesc = "";
        let bestBand: [number, number] = [0, 0];

        const waterCandidates =
          spSum > 0
            ? [
                { wLo: Math.max(1e-6, wNum.val - wNum.halfUlp), wHi: wNum.val + wNum.halfUlp, wMid: wNum.val },
                {
                  wLo: Math.max(1e-6, wNum.val - wNum.halfUlp),
                  wHi: wNum.val + wNum.halfUlp + spSum + spHalf,
                  wMid: wNum.val + 0.65 * spSum,
                },
              ]
            : [{ wLo: Math.max(1e-6, wNum.val - wNum.halfUlp), wHi: wNum.val + wNum.halfUlp, wMid: wNum.val }];

        for (const bc of binderCandidates) {
          for (const wc of waterCandidates) {
            const rLo = wc.wLo / (bc.b + bc.h);
            const rHi = wc.wHi / Math.max(1e-6, bc.b - bc.h);
            const rMid = computeWaterBinderRatio(wc.wMid, bc.b, 0);
            const gap =
              wbVal + wbHalf < rLo
                ? rLo - (wbVal + wbHalf)
                : wbVal - wbHalf > rHi
                  ? wbVal - wbHalf - rHi
                  : 0;
            if (gap < bestGap) {
              bestGap = gap;
              bestRatio = rMid;
              bestDesc = bc.label;
              bestBand = [rLo, rHi];
            }
          }
        }

        const margin = Math.max(0.04, 0.09 * Math.max(bestRatio, wbVal));
        if (bestGap > margin) {
          const key = `conc-wb-replay:${tbl.lineIdx}:${lbl}:${wbNum.raw}:${wNum.raw}`;
          pending.push({
            key,
            ratioOfRatios: wbVal > 0 ? bestRatio / wbVal : 1,
            finding: {
              id: `eng-conc-wb-${findings.length + pending.length + 1}`,
              detector: "eng_concrete_mix_closure",
              label: `Concrete ${wbIsStrictWc ? "w/c" : "w/b"} ratio contradicts Water / ${bestDesc} (${lbl})`,
              severity: bestGap > Math.max(0.1, 0.2 * bestRatio) ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: Water = ${wNum.raw}, ${bestDesc} = ${(wNum.val / bestRatio).toFixed(1)}, ${wbIsStrictWc ? "w/c" : "w/b"} = ${wbNum.raw}`,
              computed: `Water / ${bestDesc} = ${bestRatio.toFixed(3)} (band [${bestBand[0].toFixed(3)}, ${bestBand[1].toFixed(3)}])`,
              explanation: `Dividing printed water mass (${wNum.raw}) by ${bestDesc.toLowerCase()} mass yields ${wbIsStrictWc ? "w/c" : "w/b"} = ${bestRatio.toFixed(3)}, contradicting reported ${wbNum.raw} beyond rounding and admixture tolerances.`,
              assumption: "Applies to concrete/mortar mix-proportion tables where Water and Cement/Binder share matching mass units.",
              proof: buildVerifiedProof("ratio", [wNum.val, wNum.val / bestRatio], wbNum.raw),
            },
          });
        }
      }

      const uniformScaleShift =
        evaluated >= 3 &&
        pending.length === evaluated &&
        Math.max(...pending.map((p) => p.ratioOfRatios)) - Math.min(...pending.map((p) => p.ratioOfRatios)) < 0.06;

      if (!uniformScaleShift && (evaluated < 4 || pending.length / evaluated < 0.65)) {
        for (const item of pending) {
          if (!seen.has(item.key)) {
            seen.add(item.key);
            findings.push(item.finding);
          }
        }
      }
    }

    if (
      totalCol !== -1 &&
      waterCol !== -1 &&
      (cementCol !== -1 || binderCol !== -1) &&
      MIX_MASS_UNIT_RE.test(ctxStr)
    ) {
      const sumCols: number[] = [];
      for (let c = 1; c < cleanHdrs.length; c++) {
        if (c === totalCol || c === wbCol) continue;
        const h = cleanHdrs[c] ?? "";
        if (
          /\b(?:strength|slump|flow|density|unit\s+weight|air|porosity|cost|co2|temp|age|day|ratio|%|percent|index|factor|modulus)\b/i.test(
            h,
          )
        ) {
          continue;
        }
        if (c === binderCol && cementCol !== -1) continue;
        sumCols.push(c);
      }
      if (sumCols.length >= 3) {
        let evalTot = 0;
        const pendingTot: Array<{ key: string; finding: AdvancedFinding }> = [];
        for (const row of tbl.rows) {
          const lbl = (row[0] ?? "").trim() || "Mix";
          if (SUMMARY_ROW_RE.test(lbl) || TOTAL_ROW_RE.test(lbl)) continue;
          const tot = parseLeadingNum(row[totalCol] ?? "");
          if (!tot || tot.val <= 100 || tot.isPercent) continue;
          let sum = 0;
          let sumH = 0;
          let parsed = 0;
          for (const sc of sumCols) {
            const v = parseLeadingNum(row[sc] ?? "");
            if (v && !v.isPercent && v.val >= 0) {
              sum += v.val;
              sumH += v.halfUlp;
              parsed++;
            }
          }
          if (parsed < 3) continue;
          evalTot++;
          const diff = Math.abs(sum - tot.val);
          const tol = sumH + tot.halfUlp + Math.max(20, 0.05 * tot.val);
          if (diff > tol) {
            const key = `conc-tot:${tbl.lineIdx}:${lbl}:${tot.raw}:${sum.toFixed(1)}`;
            pendingTot.push({
              key,
              finding: {
                id: `eng-conc-tot-${findings.length + pendingTot.length + 1}`,
                detector: "eng_concrete_mix_closure",
                label: `Concrete mix component sum contradicts printed Total (${lbl})`,
                severity: diff > 0.15 * tot.val ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: Total = ${tot.raw}`,
                computed: `Sum of ${parsed} mix ingredients = ${sum.toFixed(1)}`,
                explanation: `Summing the ${parsed} printed mix ingredient masses gives ${sum.toFixed(1)}, contradicting printed Total = ${tot.raw} (discrepancy ${diff.toFixed(1)}).`,
                assumption: "Applies when all concrete mix components share the same mass unit and Total is their exact sum.",
              },
            });
          }
        }
        if (evalTot < 4 || pendingTot.length / evalTot < 0.5) {
          for (const item of pendingTot) {
            if (!seen.has(item.key)) {
              seen.add(item.key);
              findings.push(item.finding);
            }
          }
        }
      }
    }

    let wRow = -1;
    let cRow = -1;
    let bRow = -1;
    let wbRow = -1;
    const scmRows: number[] = [];
    const extraPowderRows: number[] = [];
    const spRows: number[] = [];
    for (let r = 0; r < tbl.rows.length; r++) {
      const lbl = cleanHeader(tbl.rows[r]?.[0] ?? "");
      if (MIX_WB_HDR_RE.test(lbl)) wbRow = r;
      else if (MIX_WATER_HDR_RE.test(lbl) && !MIX_PCT_HDR_RE.test(lbl)) wRow = r;
      else if (MIX_CEMENT_HDR_RE.test(lbl) && !MIX_PCT_HDR_RE.test(lbl)) cRow = r;
      else if (MIX_BINDER_HDR_RE.test(lbl) && !MIX_PCT_HDR_RE.test(lbl)) bRow = r;
      else if (MIX_SCM_HDR_RE.test(lbl) && !MIX_PCT_HDR_RE.test(lbl)) scmRows.push(r);
      else if (MIX_SP_HDR_RE.test(lbl) && !MIX_PCT_HDR_RE.test(lbl)) spRows.push(r);
      else if (lbl && !MIX_PCT_HDR_RE.test(lbl) && !MIX_NON_BINDER_HDR_RE.test(lbl)) {
        extraPowderRows.push(r);
      }
    }

    if (wbRow !== -1 && wRow !== -1 && (cRow !== -1 || bRow !== -1)) {
      const maxCols = Math.max(
        tbl.rows[wbRow]?.length ?? 0,
        tbl.rows[wRow]?.length ?? 0,
      );
      const pendingT: Array<{ key: string; finding: AdvancedFinding }> = [];
      let evalT = 0;
      for (let col = 1; col < maxCols; col++) {
        const colLbl = cleanHdrs[col] || `Mix ${col}`;
        if (
          /^(?:unit|units|spec|standard|note|notes)$/i.test(colLbl) ||
          SUMMARY_ROW_RE.test(colLbl) ||
          /\b(?:entropy|kl\b|divergence|synthetic|quartile|percentile|skew|kurtosis|median|min|max|mean|std|sd)\b/i.test(
            colLbl,
          )
        ) {
          continue;
        }
        const wbNum = parseLeadingNum(tbl.rows[wbRow]?.[col] ?? "");
        const wNum = parseLeadingNum(tbl.rows[wRow]?.[col] ?? "");
        const cNum = cRow !== -1 ? parseLeadingNum(tbl.rows[cRow]?.[col] ?? "") : null;
        const bNum = bRow !== -1 ? parseLeadingNum(tbl.rows[bRow]?.[col] ?? "") : null;
        if (!wbNum || !wNum || wNum.val <= 0 || (!cNum && !bNum)) continue;
        const isPct = wbNum.isPercent || (wbNum.val > 10 && wbNum.val <= 100);
        const wbVal = isPct ? wbNum.val / 100 : wbNum.val;
        const wbHalf = isPct ? wbNum.halfUlp / 100 : wbNum.halfUlp;
        if (wbVal <= 0 || wbVal > 3.0) continue;

        let scmSum = 0;
        let scmHalf = 0;
        for (const sr of scmRows) {
          const v = parseLeadingNum(tbl.rows[sr]?.[col] ?? "");
          if (v && v.val >= 0 && !v.isPercent) {
            scmSum += v.val;
            scmHalf += v.halfUlp;
          }
        }
        let extraSum = 0;
        let extraHalf = 0;
        for (const er of extraPowderRows) {
          const v = parseLeadingNum(tbl.rows[er]?.[col] ?? "");
          const refMass = cNum?.val ?? bNum?.val ?? 500;
          if (v && v.val > 0 && !v.isPercent && v.val <= Math.max(refMass * 1.5, 500)) {
            extraSum += v.val;
            extraHalf += v.halfUlp;
          }
        }
        let spSum = 0;
        let spHalf = 0;
        for (const spr of spRows) {
          const v = parseLeadingNum(tbl.rows[spr]?.[col] ?? "");
          if (v && v.val >= 0 && !v.isPercent && v.val < wNum.val * 0.5) {
            spSum += v.val;
            spHalf += v.halfUlp;
          }
        }

        const cands: Array<{ b: number; h: number; label: string }> = [];
        if (cNum && cNum.val > 0) {
          cands.push({ b: cNum.val, h: cNum.halfUlp, label: "Cement" });
          if (scmSum > 0) cands.push({ b: cNum.val + scmSum, h: cNum.halfUlp + scmHalf, label: "Cement + SCMs" });
          if (extraSum > 0) {
            cands.push({
              b: cNum.val + scmSum + extraSum,
              h: cNum.halfUlp + scmHalf + extraHalf,
              label: "Cement + SCMs",
            });
          }
        }
        if (bNum && bNum.val > 0) {
          cands.push({ b: bNum.val, h: bNum.halfUlp, label: "Binder" });
          if (scmSum + extraSum > 0) {
            cands.push({
              b: bNum.val + scmSum + extraSum,
              h: bNum.halfUlp + scmHalf + extraHalf,
              label: "Binder + SCMs",
            });
          }
        }
        if (cands.length === 0) continue;

        evalT++;
        let bestGap = Number.POSITIVE_INFINITY;
        let bestRatio = Number.NaN;
        let bestDesc = "";
        for (const bc of cands) {
          const wLo = Math.max(1e-6, wNum.val - wNum.halfUlp);
          const wHi = wNum.val + wNum.halfUlp + spSum + spHalf;
          const rLo = wLo / (bc.b + bc.h);
          const rHi = wHi / Math.max(1e-6, bc.b - bc.h);
          const rMid = wNum.val / bc.b;
          const gap =
            wbVal + wbHalf < rLo
              ? rLo - (wbVal + wbHalf)
              : wbVal - wbHalf > rHi
                ? wbVal - wbHalf - rHi
                : 0;
          if (gap < bestGap) {
            bestGap = gap;
            bestRatio = rMid;
            bestDesc = bc.label;
          }
        }
        const margin = Math.max(0.04, 0.09 * Math.max(bestRatio, wbVal));
        if (bestGap > margin) {
          const key = `conc-wb-t:${tbl.lineIdx}:${colLbl}:${wbNum.raw}:${wNum.raw}`;
          pendingT.push({
            key,
            finding: {
              id: `eng-conc-wbt-${findings.length + pendingT.length + 1}`,
              detector: "eng_concrete_mix_closure",
              label: `Concrete w/b ratio contradicts Water / ${bestDesc} (${colLbl})`,
              severity: bestGap > Math.max(0.1, 0.2 * bestRatio) ? "CRITICAL" : "HIGH",
              excerpt: `${colLbl}: Water=${wNum.raw}, w/b=${wbNum.raw}`.slice(0, 220),
              reported: `${colLbl}: Water = ${wNum.raw}, w/b = ${wbNum.raw}`,
              computed: `Water / ${bestDesc} = ${bestRatio.toFixed(3)}`,
              explanation: `In this mix-proportion table, dividing Water (${wNum.raw}) by ${bestDesc} gives ${bestRatio.toFixed(3)}, contradicting reported w/b = ${wbNum.raw}.`,
              assumption: "Applies to transposed concrete mix-proportion tables with matching mass units.",
            },
          });
        }
      }
      if (evalT < 4 || pendingT.length / evalT < 0.65) {
        for (const item of pendingT) {
          if (!seen.has(item.key)) {
            seen.add(item.key);
            findings.push(item.finding);
          }
        }
      }
    }
  }

  return findings;
}

const SOLAR_DOC_RE =
  /\b(?:solar\s+cell|photovoltaic|\bPV\b|perovskite|dye[- ]sensitized|\bDSSC\b|organic\s+solar|\bOPV\b|power\s+conversion\s+efficiency|\bPCE\b|fill\s+factor|\bV\s*_?\s*oc\b|\bJ\s*_?\s*sc\b)\b/i;

const SOLAR_NON_AM15_RE =
  /\b(?:indoor|lux\b|\bLED\b|fluorescent|ambient\s+light|dim\s+light|low[- ]light|concentrat(?:ed|or)|multi[- ]?sun|\b(?:0\.\d+|[2-9]|[1-9]\d+)\s*suns?\b|under\s+(?:[1-9]\d?\s*mW|[2-9]\d{2}\s*mW)|irradiance\s*(?:of|=|:)?\s*(?!100\b|1,?000\b)\d+)/i;

const THERMAL_DOC_RE =
  /\b(?:thermal\s+efficiency|carnot|rankine|brayton|stirling|otto\s+cycle|diesel\s+cycle|heat\s+engine|heat\s+pump|coefficient\s+of\s+performance|\bCOP\b|refrigerat|chiller|power\s+cycle|organic\s+rankine|\bORC\b)\b/i;

const THERMAL_EFF_GUARD_RE =
  /\b(?:heat\s+pump|chiller|refrigerat|cop\b|eer\b|seer\b|hspf\b|spf\b|condensing\s+boiler|lower\s+heating\s+value|\blhv\b|cogeneration|\bchp\b|trigeneration|cchp|overall\s+energy\s+utilization|fuel\s+utilization|exergy\s+destruction)\b/i;

function parseTempKelvin(raw: string, hdrUnit: "K" | "C" | null): { k: number; halfUlp: number; raw: string } | null {
  const num = parseLeadingNum(raw);
  if (!num || num.isPercent) return null;
  const hasK = /\bK\b/.test(raw) && !/°\s*C/i.test(raw);
  const hasC = /°\s*C|\bdeg\s*C\b/i.test(raw);
  const unit = hasK ? "K" : hasC ? "C" : hdrUnit;
  if (!unit) return null;
  const k = unit === "C" ? num.val + 273.15 : num.val;
  if (!Number.isFinite(k) || k <= 1 || k > 20000) return null;
  return { k, halfUlp: num.halfUlp, raw: `${num.raw} ${unit === "C" ? "°C" : "K"}` };
}

function tempUnitFromHeader(h: string): "K" | "C" | null {
  if (/°\s*C|\(\s*C\s*\)|celsius/i.test(h)) return "C";
  if (/\(\s*K\s*\)|\bkelvin\b/i.test(h)) return "K";
  return null;
}

function scanThermalEnergyBoundsImpl(shared: SharedOmicsContext): AdvancedFinding[] {
  const norm = shared.norm;
  const hasSolar = SOLAR_DOC_RE.test(norm);
  const hasThermal = THERMAL_DOC_RE.test(norm);
  if (!hasSolar && !hasThermal) return [];

  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = getSharedTables(shared);
  const docNonAm15 = SOLAR_NON_AM15_RE.test(norm);
  const docHasAm15Cue =
    /(?:\bam\s*1\.5g?\b|100\s*mw\s*\/?\s*cm|1,?000\s*w\s*\/?\s*m|\bone[- ]?sun\b|\b1[- ]?sun\b)/i.test(
      norm,
    );

  for (const tbl of tables) {
    const cleanHdrs = tbl.headers.map(cleanHeader);
    const ctxStr = `${tbl.caption} ${cleanHdrs.join(" ")}`;

    if (hasSolar) {
      let vocCol = -1;
      let jscCol = -1;
      let ffCol = -1;
      let pceCol = -1;
      let pmaxCol = -1;
      let vocCount = 0;
      let jscCount = 0;
      let ffCount = 0;
      let pceCount = 0;
      let jscIsCurrentOnly = false;

      for (let c = 0; c < cleanHdrs.length; c++) {
        const h = cleanHdrs[c] ?? "";
        if (!h) continue;
        if (/\b(?:std|sd|error|loss|drop|change|diff|Δ|delta|ratio|retain|retention|initial|final|after|before)\b/i.test(h)) {
          continue;
        }
        if (/^(?:v\s*_?\s*oc|open[- ]?circuit\s+voltage)(?:\s*[[(][^)\]]*[\])])?$/i.test(h)) {
          vocCol = c;
          vocCount++;
        } else if (/^(?:j\s*_?\s*sc|short[- ]?circuit\s+current\s+density)(?:\s*[[(][^)\]]*[\])])?$/i.test(h)) {
          jscCol = c;
          jscCount++;
          jscIsCurrentOnly = false;
        } else if (/^(?:i\s*_?\s*sc|short[- ]?circuit\s+current)(?:\s*[[(][^)\]]*[\])])?$/i.test(h)) {
          if (jscCol === -1) {
            jscCol = c;
            jscCount++;
            jscIsCurrentOnly = !/cm|m\s*[-−–]\s*2|m\s*2|m²/i.test(h);
          }
        } else if (/^(?:ff|fill\s+factor)(?:\s*[[(][^)\]]*[\])])?$/i.test(h)) {
          ffCol = c;
          ffCount++;
        } else if (/^(?:pce|η|eta|eff\.?|efficiency|power\s+conversion\s+efficiency)(?:\s*[[(][^)\]]*[\])])?$/i.test(h)) {
          pceCol = c;
          pceCount++;
        } else if (/^(?:p\s*_?\s*max|p\s*_?\s*mpp|max(?:imum)?\s+power(?:\s+density)?)(?:\s*[[(][^)\]]*[\])])?$/i.test(h)) {
          pmaxCol = c;
        }
      }

      if (
        vocCol !== -1 &&
        jscCol !== -1 &&
        ffCol !== -1 &&
        vocCount === 1 &&
        jscCount === 1 &&
        ffCount === 1 &&
        pceCount <= 1
      ) {
        const vocHdr = cleanHdrs[vocCol] ?? "";
        const jscHdr = cleanHdrs[jscCol] ?? "";
        const ffHdr = cleanHdrs[ffCol] ?? "";
        const pceHdr = pceCol !== -1 ? (cleanHdrs[pceCol] ?? "") : "";
        const pmaxHdr = pmaxCol !== -1 ? (cleanHdrs[pmaxCol] ?? "") : "";

        const vocScale = /\bmv\b/i.test(vocHdr) ? 1e-3 : 1;
        const jscScale =
          /\b(?:μa|ua)\s*\/?\s*cm/i.test(jscHdr)
            ? 1e-3
            : /\ba\s*(?:\/\s*m\s*[²2]|m\s*[-−–]\s*2)/i.test(jscHdr)
              ? 0.1
              : /\ba\s*(?:\/\s*cm\s*[²2]|cm\s*[-−–]\s*2)/i.test(jscHdr)
                ? 1000
                : 1;
        const ffHdrPct = /%|percent/i.test(ffHdr);
        const pceHdrPct = /%|percent/i.test(pceHdr);
        const tblNonAm15 = SOLAR_NON_AM15_RE.test(ctxStr) || docNonAm15;

        const pcePending: Array<{ key: string; finding: AdvancedFinding }> = [];
        let pceEvaluated = 0;
        const firstHdrIsSolarMetric =
          vocCol === 0 || jscCol === 0 || ffCol === 0 || pceCol === 0 || pmaxCol === 0;

        for (const row of tbl.rows) {
          let colOff = 0;
          if (
            firstHdrIsSolarMetric &&
            row.length === cleanHdrs.length + 1 &&
            parseLeadingNum(row[0] ?? "") === null
          ) {
            colOff = 1;
          } else if (row.length !== cleanHdrs.length) {
            continue;
          }
          const lbl = (row[0] ?? "").trim() || (row[1] ?? "").trim() || (row[2] ?? "").trim() || "Device";
          if (SUMMARY_ROW_RE.test(lbl)) continue;

          const vocCell = row[vocCol + colOff] ?? "";
          const jscCell = row[jscCol + colOff] ?? "";
          const ffCell = row[ffCol + colOff] ?? "";
          const pceCell = pceCol !== -1 ? (row[pceCol + colOff] ?? "") : "";
          const pmaxCell = pmaxCol !== -1 ? (row[pmaxCol + colOff] ?? "") : "";

          const voc = parseLeadingNum(vocCell);
          const jsc = parseLeadingNum(jscCell);
          const ff = parseLeadingNum(ffCell);
          const pce = pceCol !== -1 ? parseLeadingNum(pceCell) : null;
          const pmax = pmaxCol !== -1 ? parseLeadingNum(pmaxCell) : null;

          if (ff) {
            const ffIsPct = ff.isPercent || (ffHdrPct && ff.val > 1.005) || ff.val > 1.5;
            const ffFrac = ffIsPct ? ff.val / 100 : ff.val;
            const nextAfterFf = parseLeadingNum(row[ffCol + colOff + 1] ?? "");
            const shiftedPowerCol =
              ff.val > 100 &&
              nextAfterFf !== null &&
              nextAfterFf.val > 0 &&
              nextAfterFf.val <= 1.0 &&
              /\b(?:p[_\s-]?mp|p[_\s-]?max|mw|w)\b/i.test(cleanHdrs[ffCol - 1] ?? "");
            if (shiftedPowerCol) continue;
            if (ffFrac <= 0 || ffFrac > 1.005) {
              const key = `pv-ff-oob:${tbl.lineIdx}:${lbl}:${ff.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `eng-pv-ff-${findings.length + 1}`,
                  detector: "eng_thermal_energy_bounds",
                  label: `Impossible solar cell Fill Factor outside (0, 100%] (${lbl})`,
                  severity: "CRITICAL",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${lbl}: FF = ${ff.raw}`,
                  computed: ffIsPct ? "0% < FF ≤ 100%" : "0 < FF ≤ 1.00",
                  explanation: `Photovoltaic Fill Factor FF = P_max / (V_oc · J_sc) is strictly bounded in (0, 1] (0%–100%); reported FF = ${ff.raw} is physically impossible.`,
                  assumption: "Applies to passive photovoltaic solar cell J–V parameters.",
                });
              }
              continue;
            }
          }

          if (pce && !tblNonAm15) {
            const pceIsPct = pce.isPercent || pceHdrPct || pce.val > 1.05;
            const pcePct = pceIsPct ? pce.val : pce.val * 100;
            if (pcePct < 0 || pcePct > 100.5) {
              const key = `pv-pce-oob:${tbl.lineIdx}:${lbl}:${pce.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `eng-pv-pceoob-${findings.length + 1}`,
                  detector: "eng_thermal_energy_bounds",
                  label: `Impossible solar cell PCE outside [0, 100%] (${lbl})`,
                  severity: "CRITICAL",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${lbl}: PCE = ${pce.raw}`,
                  computed: "0% ≤ PCE ≤ 100%",
                  explanation: `Solar cell power conversion efficiency PCE = P_max / P_in cannot exceed 100% or be negative; reported ${pce.raw} is impossible.`,
                  assumption: "Applies to photovoltaic power conversion efficiency.",
                });
              }
              continue;
            }
          }

          if (!voc || !jsc || !ff || voc.val <= 0 || jsc.val <= 0 || ff.val <= 0) continue;

          const ffIsPct = ff.isPercent || (ffHdrPct && ff.val > 1.005) || ff.val > 1.5;
          const ffFrac = ffIsPct ? ff.val / 100 : ff.val;
          const ffHalf = ffIsPct ? ff.halfUlp / 100 : ff.halfUlp;
          if (ffFrac <= 0 || ffFrac > 1.005) continue;

          const vocV = voc.val * vocScale;
          const vocH = voc.halfUlp * vocScale;
          const jscMa = jsc.val * jscScale;
          const jscH = jsc.halfUlp * jscScale;

          const pmaxMatchesJscUnit =
            (!jscIsCurrentOnly && /(?:mw|w)\s*(?:\/\s*cm|cm\s*[-−–]\s*2|\/\s*m\s*[²2]|m\s*[-−–]\s*2)/i.test(pmaxHdr)) ||
            (jscIsCurrentOnly && /\bm?w\b/i.test(pmaxHdr) && !/cm|m\s*[-−–]\s*2|m²/i.test(pmaxHdr));

          if (pmax && pmaxMatchesJscUnit && pmax.val > 0 && !pmax.isPercent) {
            const pmaxScale = /\b(?:μw|uw)\b/i.test(pmaxHdr) ? 1e-3 : /\bw\s*\/?\s*m\s*[²2]/i.test(pmaxHdr) ? 0.1 : 1;
            const pm = pmax.val * pmaxScale;
            const pmH = pmax.halfUlp * pmaxScale;
            const ffExp = computeSolarFillFactor(pm, vocV, jscMa);
            const ffLo = Math.max(0, pm - pmH) / ((vocV + vocH) * (jscMa + jscH));
            const ffHi = (pm + pmH) / Math.max(1e-9, Math.max(1e-6, vocV - vocH) * Math.max(1e-6, jscMa - jscH));
            const gap =
              ffFrac + ffHalf < ffLo
                ? ffLo - (ffFrac + ffHalf)
                : ffFrac - ffHalf > ffHi
                  ? ffFrac - ffHalf - ffHi
                  : 0;
            if (gap > Math.max(0.03, 0.08 * Math.max(ffExp, ffFrac)) && ffExp > 0.05 && ffExp < 1.5) {
              const key = `pv-ff-pmax:${tbl.lineIdx}:${lbl}:${ff.raw}:${pmax.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `eng-pv-ffpmax-${findings.length + 1}`,
                  detector: "eng_thermal_energy_bounds",
                  label: `Solar Fill Factor contradicts P_max / (V_oc · J_sc) (${lbl})`,
                  severity: gap > 0.1 ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${lbl}: V_oc = ${voc.raw}, J_sc = ${jsc.raw}, P_max = ${pmax.raw}, FF = ${ff.raw}`,
                  computed: `FF = P_max / (V_oc · J_sc) = ${ffIsPct ? `${(ffExp * 100).toFixed(2)}%` : ffExp.toFixed(4)}`,
                  explanation: `Regardless of incident irradiance, FF = P_max / (V_oc · J_sc) = ${ffIsPct ? `${(ffExp * 100).toFixed(2)}%` : ffExp.toFixed(4)}, contradicting reported FF = ${ff.raw}.`,
                  assumption: "Applies when V_oc, J_sc (or I_sc), P_max, and FF share consistent electrical units on the same J–V curve.",
                });
              }
            }
          }

          if (pce && !jscIsCurrentOnly && !tblNonAm15 && pce.val > 0) {
            if (/\b(?:tandem|top\s+cell|bottom\s+cell|subcell)\b/i.test(lbl)) continue;
            if (vocV > 50 || jscMa > 200) continue;

            const hasPm = /±/.test(vocCell) || /±/.test(jscCell) || /±/.test(ffCell) || /±/.test(pceCell);
            const pceIsPct = pce.isPercent || pceHdrPct || pce.val > 1.05 || (!pce.isPercent && vocV * jscMa * ffFrac > 1.5 && pce.val > 1.0);
            const pcePct = pceIsPct ? pce.val : pce.val * 100;
            const pceHalf = pceIsPct ? pce.halfUlp : pce.halfUlp * 100;
            if (pcePct <= 0.1 || pcePct > 100) continue;

            const expMid = computeSolarPcePercent(vocV, jscMa, ffFrac, 100);
            const expLo = computeSolarPcePercent(
              Math.max(1e-6, vocV - vocH),
              Math.max(1e-6, jscMa - jscH),
              Math.max(1e-6, ffFrac - ffHalf),
              100,
            );
            const expHi = computeSolarPcePercent(vocV + vocH, jscMa + jscH, ffFrac + ffHalf, 100);

            const pceAlt = parseParenNum(pceCell);
            const vocAlt = parseParenNum(vocCell);
            const jscAlt = parseParenNum(jscCell);
            const ffAlt = parseParenNum(ffCell);
            let matchedAlt = false;
            if (pceAlt) {
              const altPct = pceAlt.isPercent || pceIsPct ? pceAlt.val : pceAlt.val * 100;
              if (altPct >= expLo - Math.max(0.6, 0.06 * expMid) && altPct <= expHi + Math.max(0.6, 0.06 * expMid)) {
                matchedAlt = true;
              }
            }
            if (!matchedAlt && vocAlt && jscAlt && ffAlt) {
              const aVoc = vocAlt.val * vocScale;
              const aJsc = jscAlt.val * jscScale;
              const aFf = ffAlt.isPercent || ffIsPct || ffAlt.val > 1.5 ? ffAlt.val / 100 : ffAlt.val;
              const aExp = computeSolarPcePercent(aVoc, aJsc, aFf, 100);
              if (Math.abs(aExp - pcePct) <= Math.max(0.8, 0.08 * pcePct)) {
                matchedAlt = true;
              }
            }

            pceEvaluated++;
            if (matchedAlt) continue;

            const gap =
              pcePct + pceHalf < expLo
                ? expLo - (pcePct + pceHalf)
                : pcePct - pceHalf > expHi
                  ? pcePct - pceHalf - expHi
                  : 0;
            const relTol = hasPm ? 0.12 : 0.08;
            const absTol = hasPm ? 1.0 : 0.7;
            if (gap > Math.max(absTol, relTol * Math.max(expMid, pcePct))) {
              const key = `pv-pce:${tbl.lineIdx}:${lbl}:${voc.raw}:${jsc.raw}:${ff.raw}:${pce.raw}`;
              pcePending.push({
                key,
                finding: {
                  id: `eng-pv-pce-${findings.length + pcePending.length + 1}`,
                  detector: "eng_thermal_energy_bounds",
                  label: `Solar cell PCE contradicts V_oc · J_sc · FF (${lbl})`,
                  severity: gap > Math.max(2.0, 0.2 * expMid) ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${lbl}: V_oc = ${voc.raw}, J_sc = ${jsc.raw}, FF = ${ff.raw}, PCE = ${pce.raw}`,
                  computed: `V_oc · J_sc · FF = ${expMid.toFixed(2)}% (band [${expLo.toFixed(2)}%, ${expHi.toFixed(2)}%])`,
                  explanation: `Under AM1.5G (100 mW/cm²) illumination, PCE = V_oc · J_sc · FF = ${vocV.toFixed(3)} × ${jscMa.toFixed(2)} × ${ffFrac.toFixed(4)} = ${expMid.toFixed(2)}%, contradicting reported PCE = ${pce.raw} (gap ${gap.toFixed(2)} percentage points).`,
                  assumption: "Applies to single-sun AM1.5G (100 mW/cm²) photovoltaic J–V tables reporting V_oc, J_sc, FF, and PCE on the same device.",
                },
              });
            }
          }
        }

        if (pceEvaluated >= 3 && pcePending.length / pceEvaluated > 0.5) {
          continue;
        }
        if (pceEvaluated < 3 && !docHasAm15Cue) {
          continue;
        }
        for (const item of pcePending) {
          if (!seen.has(item.key)) {
            seen.add(item.key);
            findings.push(item.finding);
          }
        }
      }
    }

    if (hasThermal) {
      let etaCol = -1;
      let thCol = -1;
      let tcCol = -1;
      let copHCol = -1;
      let copCCol = -1;
      let copCol = -1;

      for (let c = 0; c < cleanHdrs.length; c++) {
        const h = cleanHdrs[c] ?? "";
        if (!h) continue;
        if (/^(?:thermal\s+efficiency|η\s*_?\s*(?:th|t|cycle|net|gross)?|cycle\s+efficiency|engine\s+efficiency)(?:\s*[[(][^)\]]*[\])])?$/i.test(h)) {
          etaCol = c;
        } else if (/^(?:t\s*_?\s*(?:h|hot|high|max|source|in|evap\s*out|cond)|hot\s+temp(?:erature)?|source\s+temp(?:erature)?|high\s+temp(?:erature)?)(?:\s*[[(][^)\]]*[\])])?$/i.test(h)) {
          thCol = c;
        } else if (/^(?:t\s*_?\s*(?:c|cold|low|min|sink|amb|ambient)|cold\s+temp(?:erature)?|sink\s+temp(?:erature)?|low\s+temp(?:erature)?|ambient\s+temp(?:erature)?)(?:\s*[[(][^)\]]*[\])])?$/i.test(h)) {
          tcCol = c;
        } else if (/^(?:cop\s*_?\s*h|heating\s+cop|cop\s*\(\s*heating\s*\)|cop\s+heating)$/i.test(h)) {
          copHCol = c;
        } else if (/^(?:cop\s*_?\s*c|cooling\s+cop|cop\s*\(\s*cooling\s*\)|cop\s+cooling)$/i.test(h)) {
          copCCol = c;
        } else if (/^(?:cop|coefficient\s+of\s+performance)(?:\s*[[(][^)\]]*[\])])?$/i.test(h)) {
          copCol = c;
        }
      }

      const thUnit = thCol !== -1 ? tempUnitFromHeader(cleanHdrs[thCol] ?? "") : null;
      const tcUnit = tcCol !== -1 ? tempUnitFromHeader(cleanHdrs[tcCol] ?? "") : null;

      const isCorrOrStatMatrix =
        /\b(?:correlation|pearson|spearman|kendall|matrix|covariance|sensitivity|feature\s+importance|shap|sobol|pyrolysis|tga|thermogram|pcb|mass\s+loss)\b/i.test(
          ctxStr,
        ) ||
        tbl.rows.some((r) => r.filter((c) => /^1(?:\.0+)?$/.test(c.trim())).length >= 1 && r.some((c) => /^-0\.\d+$/.test(c.trim())));

      if (etaCol !== -1 && !THERMAL_EFF_GUARD_RE.test(ctxStr) && !isCorrOrStatMatrix) {
        const etaIsPctHdr = /%|percent/i.test(cleanHdrs[etaCol] ?? "");
        const firstHdrIsThermalMetric =
          etaCol === 0 || thCol === 0 || tcCol === 0 || copHCol === 0 || copCCol === 0 || copCol === 0;
        for (const row of tbl.rows) {
          let colOff = 0;
          if (
            firstHdrIsThermalMetric &&
            row.length === cleanHdrs.length + 1 &&
            parseLeadingNum(row[0] ?? "") === null
          ) {
            colOff = 1;
          } else if (row.length !== cleanHdrs.length) {
            continue;
          }
          const lbl = (row[0] ?? "").trim() || "Cycle";
          if (SUMMARY_ROW_RE.test(lbl) || THERMAL_EFF_GUARD_RE.test(row.join(" "))) continue;
          const eta = parseLeadingNum(row[etaCol + colOff] ?? "");
          if (!eta) continue;
          if (
            eta.val < -5 &&
            /\b(?:tmin|tmax|t[_\s-]?min|t[_\s-]?max|°\s*c|celsius)\b/i.test(ctxStr)
          ) {
            const tailVal = parseLeadingNum(row[row.length - 1] ?? "");
            if (tailVal && tailVal.val > 0 && tailVal.val <= 100) continue;
          }
          const isPct = eta.isPercent || etaIsPctHdr || eta.val > 1.2;
          const etaFrac = isPct ? eta.val / 100 : eta.val;
          const etaHalf = isPct ? eta.halfUlp / 100 : eta.halfUlp;

          if (etaFrac < -0.005 || etaFrac > 1.005) {
            const key = `th-eta-oob:${tbl.lineIdx}:${lbl}:${eta.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `eng-th-eta-${findings.length + 1}`,
                detector: "eng_thermal_energy_bounds",
                label: `Heat-engine thermal efficiency outside [0, 100%] (${lbl})`,
                severity: "CRITICAL",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: η_th = ${eta.raw}`,
                computed: "0% ≤ η_th ≤ 100%",
                explanation: `By the First and Second Laws of Thermodynamics, heat-engine thermal efficiency η_th = W_net / Q_in cannot exceed 100% or be negative; reported ${eta.raw} is impossible.`,
                assumption: "Applies to heat-engine power cycles (excluding heat-pump COP, LHV condensing boilers, or CHP energy utilization).",
              });
            }
            continue;
          }

          if (thCol !== -1 && tcCol !== -1) {
            const th = parseTempKelvin(row[thCol + colOff] ?? "", thUnit);
            const tc = parseTempKelvin(row[tcCol + colOff] ?? "", tcUnit);
            if (th && tc && th.k > tc.k + 5) {
              const carnotHi = computeCarnotEfficiency(Math.max(1, tc.k - tc.halfUlp), th.k + th.halfUlp);
              const carnotMid = computeCarnotEfficiency(tc.k, th.k);
              if (Number.isFinite(carnotHi) && etaFrac - etaHalf > carnotHi + 0.02) {
                const key = `th-carnot:${tbl.lineIdx}:${lbl}:${eta.raw}:${th.raw}:${tc.raw}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `eng-th-carnot-${findings.length + 1}`,
                    detector: "eng_thermal_energy_bounds",
                    label: `Thermal efficiency exceeds Carnot limit 1 − T_c/T_h (${lbl})`,
                    severity: "CRITICAL",
                    excerpt: row.join(" | ").slice(0, 220),
                    reported: `${lbl}: T_h = ${th.raw}, T_c = ${tc.raw}, η_th = ${eta.raw}`,
                    computed: `η_Carnot = 1 − ${tc.k.toFixed(2)}/${th.k.toFixed(2)} = ${(carnotMid * 100).toFixed(2)}%`,
                    explanation: `Between reservoir temperatures T_h = ${th.k.toFixed(2)} K and T_c = ${tc.k.toFixed(2)} K, the Carnot upper bound is ${(carnotMid * 100).toFixed(2)}%; reported η_th = ${(etaFrac * 100).toFixed(2)}% violates the Second Law of Thermodynamics.`,
                    assumption: "Applies to heat engines operating strictly between reservoirs T_h and T_c.",
                  });
                }
              }
            }
          }
        }
      }

      if (copHCol !== -1 && copCCol !== -1 && !/\b(?:summer|winter|seasonal|ambient|heating\s+season|cooling\s+season)\b/i.test(ctxStr)) {
        for (const row of tbl.rows) {
          const lbl = (row[0] ?? "").trim() || "Operating point";
          if (SUMMARY_ROW_RE.test(lbl)) continue;
          const ch = parseLeadingNum(row[copHCol] ?? "");
          const cc = parseLeadingNum(row[copCCol] ?? "");
          if (!ch || !cc || ch.val <= 0 || cc.val <= 0) continue;
          if (ch.val + ch.halfUlp < cc.val - cc.halfUlp - 0.05) {
            const key = `th-cop-ord:${tbl.lineIdx}:${lbl}:${ch.raw}:${cc.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `eng-th-copord-${findings.length + 1}`,
                detector: "eng_thermal_energy_bounds",
                label: `Heating COP is less than Cooling COP on the same cycle (${lbl})`,
                severity: "CRITICAL",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: COP_h = ${ch.raw}, COP_c = ${cc.raw}`,
                computed: `COP_h = COP_c + 1 ≥ ${cc.raw} always`,
                explanation: `By energy conservation Q_h = Q_c + W, a heat pump's heating COP exceeds its cooling COP at the same operating state (ideally COP_h = COP_c + 1); reported COP_h (${ch.raw}) < COP_c (${cc.raw}) is impossible.`,
                assumption: "Applies when COP_heating and COP_cooling describe the same thermodynamic cycle and operating temperatures.",
              });
            }
          }
        }
      }

      if ((copHCol !== -1 || copCCol !== -1 || copCol !== -1) && thCol !== -1 && tcCol !== -1) {
        const isCoolingMode =
          copCCol !== -1 ||
          (/\b(?:refrigerat|chiller|cooling\s+cop|cooling\s+mode)\b/i.test(ctxStr) &&
            !/\bheat\s+pump\b/i.test(ctxStr));
        const activeCopCol = copHCol !== -1 ? copHCol : copCCol !== -1 ? copCCol : copCol;
        const useCoolingLimit = copHCol === -1 && isCoolingMode;

        for (const row of tbl.rows) {
          const lbl = (row[0] ?? "").trim() || "Cycle";
          if (SUMMARY_ROW_RE.test(lbl)) continue;
          const cop = parseLeadingNum(row[activeCopCol] ?? "");
          const th = parseTempKelvin(row[thCol] ?? "", thUnit);
          const tc = parseTempKelvin(row[tcCol] ?? "", tcUnit);
          if (!cop || !th || !tc || cop.val <= 0 || th.k <= tc.k + 2) continue;
          const dTMin = Math.max(1, th.k - th.halfUlp - (tc.k + tc.halfUlp));
          const maxCarnot = useCoolingLimit
            ? (tc.k + tc.halfUlp) / dTMin
            : (th.k + th.halfUlp) / dTMin;
          const exactCarnot = useCoolingLimit
            ? computeCarnotCopCooling(tc.k, th.k)
            : computeCarnotCopHeating(tc.k, th.k);
          if (cop.val - cop.halfUlp > maxCarnot * 1.05 + 0.15) {
            const key = `th-cop-carnot:${tbl.lineIdx}:${lbl}:${cop.raw}:${th.raw}:${tc.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `eng-th-copcarnot-${findings.length + 1}`,
                detector: "eng_thermal_energy_bounds",
                label: `COP exceeds Carnot thermodynamic ceiling (${lbl})`,
                severity: "CRITICAL",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: T_h = ${th.raw}, T_c = ${tc.raw}, COP = ${cop.raw}`,
                computed: `COP_Carnot = ${exactCarnot.toFixed(2)}`,
                explanation: `Between ${tc.k.toFixed(2)} K and ${th.k.toFixed(2)} K, the reversible Carnot ceiling is ${exactCarnot.toFixed(2)}; printed COP = ${cop.raw} violates the Second Law of Thermodynamics.`,
                assumption: "Applies to heat pumps and refrigeration cycles operating between T_c and T_h.",
              });
            }
          }
        }
      }
    }
  }

  return findings;
}

const MECH_DOC_RE =
  /\b(?:poisson['’]?s?\s+ratio|young['’]?s?\s+modulus|elastic\s+modulus|yield\s+strength|von\s+mises|safety\s+factor|factor\s+of\s+safety|ultimate\s+tensile|finite\s+element|\bFEA\b|\bFEM\b)\b/i;

const ANISOTROPIC_GUARD_RE =
  /\b(?:anisotrop|orthotrop|transversely\s+isotrop|composite|laminate|fiber[- ]?reinforc|fibre[- ]?reinforc|carbon\s+fiber|cfrp|gfrp|auxetic|metamaterial|honeycomb|lattice|cellular|monoclinic|triclinic|trigonal|tetragonal|hexagonal|cubic\s+crystal|single\s+crystal|wood|timber|bone|tendon|ligament|cartilage|soft\s+tissue|ν\s*_?\s*[123xyz]{2}|nu\s*_?\s*[123xyz]{2})\b/i;

const LCA_DOC_RE =
  /\b(?:life\s+cycle\s+assessment|\bLCA\b|global\s+warming\s+potential|\bGWP\b|co\s*2[- ]?eq|co2e|carbon\s+footprint|greenhouse\s+gas|\bGHG\b|energy\s+mix|electricity\s+generation|primary\s+energy\s+consumption|cradle[- ]to[- ](?:gate|grave))\b/i;

function pressureUnitToMpa(h: string): number | null {
  if (/\bgpa\b/i.test(h)) return 1000;
  if (/\bmpa\b/i.test(h)) return 1;
  if (/\bkpa\b/i.test(h)) return 1e-3;
  if (/\(\s*pa\s*\)|\bpa\b/i.test(h) && !/kpa|mpa|gpa/i.test(h)) return 1e-6;
  if (/\bksi\b/i.test(h)) return 6.89476;
  if (/\bpsi\b/i.test(h)) return 0.00689476;
  return null;
}

function scanMechanicalLcaClosureImpl(shared: SharedOmicsContext): AdvancedFinding[] {
  const norm = shared.norm;
  const hasMech = MECH_DOC_RE.test(norm);
  const hasLca = LCA_DOC_RE.test(norm);
  if (!hasMech && !hasLca) return [];

  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = getSharedTables(shared);
  const docAnisotropic = ANISOTROPIC_GUARD_RE.test(norm);

  for (const tbl of tables) {
    const cleanHdrs = tbl.headers.map(cleanHeader);
    const ctxStr = `${tbl.caption} ${cleanHdrs.join(" ")}`;

    if (hasMech) {
      const tblAnisotropic = docAnisotropic || ANISOTROPIC_GUARD_RE.test(ctxStr);
      let nuCol = -1;
      let yieldCol = -1;
      let utsCol = -1;
      let stressCol = -1;
      let fsCol = -1;
      let nuCount = 0;

      const tblHasMechMaterialCue =
        /\b(?:poisson|young|elastic\s+modulus|shear\s+modulus|bulk\s+modulus|gpa|mpa|tensile|yield\s+strength|density|material\s+propert|steel|aluminum|aluminium|titanium|concrete|epoxy|copper|alloy)\b/i.test(
          ctxStr,
        );

      for (let c = 0; c < cleanHdrs.length; c++) {
        const h = cleanHdrs[c] ?? "";
        if (!h) continue;
        if (
          /^(?:poisson['’]?s?\s+ratio)(?:\s*\([^)]*\))?$/i.test(h) ||
          (tblHasMechMaterialCue && /^(?:ν|υ|nu)(?:\s*\([^)]*\))?$/i.test(h))
        ) {
          nuCol = c;
          nuCount++;
        } else if (/^(?:yield\s+strength|yield\s+stress|σ\s*_?\s*y|sy|s_y|allowable\s+stress)(?:\s*[[(][^)\]]*[\])])?$/i.test(h)) {
          yieldCol = c;
        } else if (/^(?:uts|ultimate\s+tensile\s+strength|tensile\s+strength|σ\s*_?\s*u)(?:\s*[[(][^)\]]*[\])])?$/i.test(h)) {
          utsCol = c;
        } else if (/^(?:max(?:imum)?\s+(?:von\s+mises\s+|equivalent\s+|working\s+|applied\s+)?stress|von\s+mises\s+stress|σ\s*_?\s*max|peak\s+stress)(?:\s*[[(][^)\]]*[\])])?$/i.test(h)) {
          stressCol = c;
        } else if (/^(?:safety\s+factor|factor\s+of\s+safety|fs|fos|sf|min(?:imum)?\s+safety\s+factor)(?:\s*[[(][^)\]]*[\])])?$/i.test(h)) {
          fsCol = c;
        }
      }

      if (nuCol !== -1 && nuCount === 1 && !tblAnisotropic) {
        for (const row of tbl.rows) {
          const lbl = (row[0] ?? "").trim() || "Material";
          if (SUMMARY_ROW_RE.test(lbl) || ANISOTROPIC_GUARD_RE.test(row.join(" "))) continue;
          const nu = parseLeadingNum(row[nuCol] ?? "");
          if (!nu || nu.isPercent) continue;
          if ((nu.val - nu.halfUlp > 0.505 && nu.val < 5) || (nu.val + nu.halfUlp < -1.005 && nu.val > -5)) {
            const key = `mech-nu:${tbl.lineIdx}:${lbl}:${nu.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `eng-mech-nu-${findings.length + 1}`,
                detector: "eng_mechanical_lca_closure",
                label: `Isotropic Poisson's ratio outside (−1, 0.5] (${lbl})`,
                severity: "CRITICAL",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: ν = ${nu.raw}`,
                computed: "−1.0 < ν ≤ 0.50 for isotropic linear elastic solids",
                explanation: `Positive-definiteness of strain energy in a 3D isotropic linear elastic solid requires −1 < ν ≤ 0.5 (Timoshenko & Goodier); reported ν = ${nu.raw} violates thermodynamic stability.`,
                assumption: "Applies to homogeneous isotropic 3D elastic materials (excluding anisotropic, orthotropic, composite, or metamaterial tensors).",
              });
            }
          }
        }
      }

      if (fsCol !== -1 && stressCol !== -1 && (yieldCol !== -1 || utsCol !== -1)) {
        const sUnit = pressureUnitToMpa(cleanHdrs[stressCol] ?? "");
        const yUnit = yieldCol !== -1 ? pressureUnitToMpa(cleanHdrs[yieldCol] ?? "") : null;
        const uUnit = utsCol !== -1 ? pressureUnitToMpa(cleanHdrs[utsCol] ?? "") : null;

        for (const row of tbl.rows) {
          const lbl = (row[0] ?? "").trim() || "Load case";
          if (SUMMARY_ROW_RE.test(lbl)) continue;
          const fs = parseLeadingNum(row[fsCol] ?? "");
          const st = parseLeadingNum(row[stressCol] ?? "");
          const ys = yieldCol !== -1 ? parseLeadingNum(row[yieldCol] ?? "") : null;
          const us = utsCol !== -1 ? parseLeadingNum(row[utsCol] ?? "") : null;
          if (!fs || !st || fs.isPercent || st.val <= 0) continue;
          if (fs.val <= 0) {
            const key = `mech-fs-neg:${tbl.lineIdx}:${lbl}:${fs.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `eng-mech-fsneg-${findings.length + 1}`,
                detector: "eng_mechanical_lca_closure",
                label: `Non-positive structural safety factor (${lbl})`,
                severity: "CRITICAL",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: FS = ${fs.raw}`,
                computed: "FS = σ_allow / σ_max > 0",
                explanation: `Structural factor of safety must be strictly positive; reported FS = ${fs.raw} is impossible.`,
                assumption: "Applies to static structural strength safety factors.",
              });
            }
            continue;
          }

          const strengthCands: Array<{ val: number; h: number; name: string }> = [];
          if (ys && ys.val > 0) {
            const scale = sUnit && yUnit ? yUnit / sUnit : 1;
            strengthCands.push({ val: ys.val * scale, h: ys.halfUlp * scale, name: "σ_y" });
            strengthCands.push({ val: (ys.val * scale) / Math.sqrt(3), h: (ys.halfUlp * scale) / Math.sqrt(3), name: "σ_y/√3" });
          }
          if (us && us.val > 0) {
            const scale = sUnit && uUnit ? uUnit / sUnit : 1;
            strengthCands.push({ val: us.val * scale, h: us.halfUlp * scale, name: "UTS" });
          }
          if (strengthCands.length === 0) continue;

          let bestGap = Number.POSITIVE_INFINITY;
          let bestFs = Number.NaN;
          let bestName = "";
          for (const sc of strengthCands) {
            const fLo = Math.max(0, sc.val - sc.h) / (st.val + st.halfUlp);
            const fHi = (sc.val + sc.h) / Math.max(1e-6, st.val - st.halfUlp);
            const fMid = computeSafetyFactor(sc.val, st.val);
            const gap =
              fs.val + fs.halfUlp < fLo
                ? fLo - (fs.val + fs.halfUlp)
                : fs.val - fs.halfUlp > fHi
                  ? fs.val - fs.halfUlp - fHi
                  : 0;
            if (gap < bestGap) {
              bestGap = gap;
              bestFs = fMid;
              bestName = sc.name;
            }
          }
          if (bestGap > Math.max(0.2, 0.12 * Math.max(bestFs, fs.val))) {
            const key = `mech-fs:${tbl.lineIdx}:${lbl}:${fs.raw}:${st.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `eng-mech-fs-${findings.length + 1}`,
                detector: "eng_mechanical_lca_closure",
                label: `Safety factor contradicts ${bestName} / σ_max (${lbl})`,
                severity: bestGap > 0.25 * Math.max(1, bestFs) ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: σ_max = ${st.raw}, FS = ${fs.raw}`,
                computed: `${bestName} / σ_max = ${bestFs.toFixed(2)}`,
                explanation: `Computing the static factor of safety ${bestName} / σ_max gives ${bestFs.toFixed(2)}, contradicting printed FS = ${fs.raw}.`,
                assumption: "Applies to static strength safety factors computed from co-reported yield/UTS and maximum stress.",
                proof: buildVerifiedProof("ratio", [bestFs * st.val, st.val], fs.raw),
              });
            }
          }
        }
      }
    }

    if (hasLca && LCA_DOC_RE.test(ctxStr)) {
      const totalRowIdx = tbl.rows.findIndex((r) => TOTAL_ROW_RE.test(cleanHeader(r[0] ?? "")));
      if (totalRowIdx >= 3) {
        const hasSubtotals = tbl.rows
          .slice(0, totalRowIdx)
          .some((r) => /\b(?:subtotal|sub[- ]?total|total\b|net\s+total|summary)\b/i.test(r[0] ?? ""));
        if (!hasSubtotals) {
          for (let c = 1; c < cleanHdrs.length; c++) {
            const h = cleanHdrs[c] ?? "";
            if (
              !/%|share|contribution|gwp|co\s*2|ghg|carbon|energy|mj|gj|kwh|mwh|twh|kg\s*co|tco|emission/i.test(
                h,
              )
            ) {
              continue;
            }
            if (/\b(?:per\s+unit|intensity|factor|ratio|rate|efficiency|change|reduction|saving|mean|sd)\b/i.test(h)) {
              continue;
            }
            const totNum = parseLeadingNum(tbl.rows[totalRowIdx]?.[c] ?? "");
            if (!totNum || totNum.val <= 0) continue;
            const isPctCol = /%|share|contribution/i.test(h) || totNum.isPercent;

            let sum = 0;
            let sumHalf = 0;
            let cnt = 0;
            let hasMissing = false;
            for (let r = 0; r < totalRowIdx; r++) {
              const row = tbl.rows[r];
              if (!row) continue;
              const rLbl = (row[0] ?? "").trim();
              if (!rLbl || SUMMARY_ROW_RE.test(rLbl)) continue;
              const cell = (row[c] ?? "").trim();
              if (!cell || /^[-–—n/a]+$/i.test(cell)) {
                hasMissing = true;
                continue;
              }
              const v = parseLeadingNum(cell);
              if (!v) {
                hasMissing = true;
                continue;
              }
              sum += v.val;
              sumHalf += v.halfUlp;
              cnt++;
            }
            if (cnt < 3 || hasMissing) continue;

            const diff = Math.abs(sum - totNum.val);
            const tol = isPctCol
              ? sumHalf + totNum.halfUlp + 3.0
              : sumHalf + totNum.halfUlp + Math.max(2.0, 0.05 * Math.abs(totNum.val));
            if (diff > tol) {
              const key = `lca-sum:${tbl.lineIdx}:${c}:${totNum.raw}:${sum.toFixed(2)}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `eng-lca-sum-${findings.length + 1}`,
                  detector: "eng_mechanical_lca_closure",
                  label: `LCA / energy breakdown contradicts printed Total (${h || `Col ${c}`})`,
                  severity: diff > (isPctCol ? 8.0 : 0.15 * Math.abs(totNum.val)) ? "CRITICAL" : "HIGH",
                  excerpt: `${tbl.caption || "LCA Table"} | ${h}: Total = ${totNum.raw}`.slice(0, 220),
                  reported: `${h}: Total = ${totNum.raw} (${cnt} component rows)`,
                  computed: `Sum of ${cnt} rows = ${sum.toFixed(2)}${isPctCol ? "%" : ""}`,
                  explanation: `Summing the ${cnt} component rows in column '${h}' gives ${sum.toFixed(2)}${isPctCol ? "%" : ""}, contradicting the printed Total of ${totNum.raw} by ${diff.toFixed(2)}.`,
                  assumption: "Applies to additive LCA/GHG/energy breakdown tables with a non-nested exhaustive Total row.",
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

const DEG_DOC_RE =
  /\b(?:differential(?:ly)?\s+express|rna[- ]?seq|deseq2?|limma|edger|microarray|transcriptom|proteom|metabolom|log\s*2\s*fc|log2\s*\(\s*fc\s*\)|logfc|fold[- ]?change|false\s+discovery\s+rate|\bfdr\b|padj|adj\.?\s*p\.?\s*val)\b/i;

const ORA_TABLE_CUE_RE =
  /\b(?:generatio|bgratio|gene\s+ratio|bg\s+ratio|fold\s+enrichment|enrichment\s+(?:ratio|score|factor)|rich\s+factor|go\s+term|kegg|pathway\s+(?:id|name|term)|biological\s+process|molecular\s+function|cellular\s+component|pop\s+hits|list\s+total)\b/i;

const STOREY_Q_GUARD_RE =
  /\b(?:storey|qvalue\s+package|q[- ]?value\s+package|π\s*_?\s*0|pi\s*_?\s*0|local\s+fdr|\blfdr\b|independent\s+hypothesis\s+weighting|\bihw\b|adaptive\s+fdr|empirical\s+bayes\s+fdr|\bppde\b)\b/i;

const SHRUNK_LFC_RE =
  /\b(?:lfcshrink|apeglm|ashr|shrunk(?:en)?\s+(?:log|lfc|fold)|shrinkage|moderated\s+log)\b/i;

function isRawPHeader(h: string): boolean {
  if (/adj|fdr|q[- _.]?val|bonf|holm|bh|corr|log\s*10|-log|perm|emp|meta/i.test(h)) return false;
  return /^(?:p|p[- _.]?val(?:ue)?s?|pval|raw\s+p(?:[- ]?val(?:ue)?)?|nominal\s+p(?:[- ]?val(?:ue)?)?|unadjusted\s+p(?:[- ]?val(?:ue)?)?|pr\s*\(\s*>\s*\|[tz]\|\s*\))(?:\s*\([^)]*\))?$/i.test(
    h.trim(),
  );
}

function isAdjPHeader(h: string): boolean {
  if (/log\s*10|-log|threshold|cutoff/i.test(h)) return false;
  return /^(?:p[- _.]?adj(?:usted)?|padj|adj(?:usted)?\.?\s*p(?:[- _.]?val(?:ue)?s?)?|p\.?\s*adjust|p[- _.]?(?:bh|holm|bonf(?:erroni)?|fdr)|enrichment\s+fdr|fdr(?:\s*p[- _.]?val(?:ue)?|\s*q[- _.]?val(?:ue)?)?|bh(?:\s*(?:fdr|p[- _.]?val(?:ue)?|adjusted|adj))?|bonf(?:erroni)?(?:\s*(?:p[- _.]?val(?:ue)?|adjusted|adj))?|holm(?:[- ]?bonferroni)?(?:\s*(?:p[- _.]?val(?:ue)?|adjusted|adj))?|q[- _.]?val(?:ue)?s?|qval)(?:\s*\([^)]*\))?$/i.test(
    h.trim(),
  );
}

function isStrictBhOrBonfHeader(h: string): boolean {
  return /\b(?:padj|p[- _.]?adj|adj(?:usted)?\.?\s*p|p\.?\s*adjust|p[- _.]?(?:bh|holm|bonf(?:erroni)?)|bh|benjamini|bonf(?:erroni)?|holm)\b/i.test(
    h,
  );
}

function isLog2FcHeader(h: string): { isLogFc: boolean; explicitBase2: boolean } {
  const t = h.trim();
  if (/se|std|err|ci|lower|upper|p[- ]?val|fdr|stat|rank/i.test(t)) {
    return { isLogFc: false, explicitBase2: false };
  }
  if (/^(?:log\s*_?\s*2\s*(?:fc|fold\s*[- ]?\s*change|\(\s*fc\s*\)|\(\s*fold\s*[- ]?\s*change\s*\)|ratio)|lfc|log2fc|log2foldchange)(?:\s*\([^)]*\))?$/i.test(t)) {
    return { isLogFc: true, explicitBase2: !/^lfc$/i.test(t) };
  }
  if (/^(?:log\s*fc|log\s*fold\s*[- ]?\s*change|logfoldchange)(?:\s*\([^)]*\))?$/i.test(t)) {
    return { isLogFc: true, explicitBase2: false };
  }
  return { isLogFc: false, explicitBase2: false };
}

function isLinearFcHeader(h: string): boolean {
  const t = h.trim();
  if (/log|ln|se|std|err|ci|p[- ]?val|fdr|stat|rank|enrichment|change\s*\(%\)/i.test(t)) return false;
  return /^(?:fc|fold\s*[- ]?\s*change|linear\s+fc|linear\s+fold\s*[- ]?\s*change|ratio)(?:\s*\([^)]*\))?$/i.test(t);
}

function checkPValueHierarchy(
  pRaw: NumVal,
  pAdj: NumVal,
  adjHdr: string,
  docUsesStorey: boolean,
): { violation: boolean; label: string; severity: "CRITICAL" | "HIGH"; reason: string } | null {
  if (pRaw.isPercent || pAdj.isPercent) return null;
  if (pRaw.val < 0 || pRaw.val > 1 || pAdj.val < 0 || pAdj.val > 1) return null;
  if (pRaw.val <= 0) return null;

  const isQOnly = /\bq[- _.]?val|\bqval\b/i.test(adjHdr) && !isStrictBhOrBonfHeader(adjHdr);
  if (docUsesStorey && !isStrictBhOrBonfHeader(adjHdr)) return null;
  if (isQOnly && pRaw.val >= 0.05) return null;

  const rawLo = Math.max(0, pRaw.val - pRaw.halfUlp);
  const adjHi = pAdj.val + pAdj.halfUlp;
  const relLimit = isQOnly ? 0.5 : 0.85;
  if (adjHi < rawLo - 1e-4 && pAdj.val < relLimit * pRaw.val) {
    const sev = pAdj.val < 0.05 && pRaw.val >= 0.05 ? "CRITICAL" : pAdj.val < 0.5 * pRaw.val ? "CRITICAL" : "HIGH";
    return {
      violation: true,
      severity: sev,
      label: `Adjusted p-value / FDR (${pAdj.raw}) is smaller than raw p-value (${pRaw.raw})`,
      reason: `Under Benjamini–Hochberg, Benjamini–Yekutieli, Holm, and Bonferroni multiple-testing adjustment, p_adj ≥ p_raw holds strictly for every feature. Printed ${adjHdr} = ${pAdj.raw} < raw p = ${pRaw.raw} is mathematically impossible.`,
    };
  }
  return null;
}

function scanOmicsDegFdrClosureImpl(shared: SharedOmicsContext): AdvancedFinding[] {
  const norm = shared.norm;
  const isDegDoc = DEG_DOC_RE.test(norm);

  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = getSharedTables(shared);
  const docUsesStorey = STOREY_Q_GUARD_RE.test(norm);
  const docUsesShrunkLfc = SHRUNK_LFC_RE.test(norm);

  for (const tbl of tables) {
    const cleanHdrs = tbl.headers.map(cleanHeader);
    const ctxStr = `${tbl.caption} ${cleanHdrs.join(" ")}`;
    if (ORA_TABLE_CUE_RE.test(ctxStr)) continue;

    let logCol = -1;
    let logExplicit2 = false;
    let fcCol = -1;
    let logCount = 0;
    let fcCount = 0;
    let pRawCol = -1;
    let pAdjCol = -1;
    let pRawCount = 0;
    let pAdjCount = 0;
    let hasDirectionCol = false;

    for (let c = 0; c < cleanHdrs.length; c++) {
      const h = cleanHdrs[c] ?? "";
      if (!h) continue;
      const lf = isLog2FcHeader(h);
      if (lf.isLogFc) {
        logCol = c;
        logExplicit2 = lf.explicitBase2;
        logCount++;
      } else if (isLinearFcHeader(h)) {
        fcCol = c;
        fcCount++;
      } else if (isRawPHeader(h)) {
        pRawCol = c;
        pRawCount++;
      } else if (isAdjPHeader(h)) {
        pAdjCol = c;
        pAdjCount++;
      } else if (/^(?:regulation|direction|change|trend|state|status|up\/down)$/i.test(h)) {
        hasDirectionCol = true;
      }
    }

    if (
      isDegDoc &&
      logCol !== -1 &&
      fcCol !== -1 &&
      logCount === 1 &&
      fcCount === 1 &&
      !SHRUNK_LFC_RE.test(ctxStr) &&
      !docUsesShrunkLfc
    ) {
      let negLogPosFcMatchingUnsigned = 0;
      let negLogCount = 0;
      for (const row of tbl.rows) {
        const lVal = parseLeadingNum(row[logCol] ?? "");
        const fVal = parseLeadingNum(row[fcCol] ?? "");
        if (!lVal || !fVal || lVal.isPercent || fVal.isPercent) continue;
        if (lVal.val < -0.15) {
          negLogCount++;
          const absPow2 = Math.pow(2, Math.abs(lVal.val));
          if (fVal.val > 1 && Math.abs(fVal.val - absPow2) / absPow2 < 0.12) {
            negLogPosFcMatchingUnsigned++;
          }
        }
      }
      const tableUsesUnsignedFc =
        hasDirectionCol || (negLogCount >= 2 && negLogPosFcMatchingUnsigned / negLogCount >= 0.5);

      const fcPending: Array<{ key: string; finding: AdvancedFinding }> = [];
      let fcEval = 0;

      for (const row of tbl.rows) {
        const lbl = (row[0] ?? "").trim() || "Gene";
        if (SUMMARY_ROW_RE.test(lbl)) continue;
        const lVal = parseLeadingNum(row[logCol] ?? "");
        const fVal = parseLeadingNum(row[fcCol] ?? "");
        if (!lVal || !fVal || lVal.isPercent || fVal.isPercent) continue;
        if (Math.abs(lVal.val) > 30 || Math.abs(fVal.val) > 1e9) continue;

        const bases = logExplicit2 ? [2] : [2, Math.E, 10];
        let matched = false;
        const lLo = lVal.val - lVal.halfUlp;
        const lHi = lVal.val + lVal.halfUlp;

        for (const base of bases) {
          const pLo = Math.pow(base, lLo);
          const pHi = Math.pow(base, lHi);
          if (fVal.val + fVal.halfUlp >= pLo * 0.92 - 0.02 && fVal.val - fVal.halfUlp <= pHi * 1.08 + 0.02) {
            matched = true;
            break;
          }
          if (lVal.val < 0) {
            const sLo = -Math.pow(base, -lLo);
            const sHi = -Math.pow(base, -lHi);
            if (fVal.val + fVal.halfUlp >= sLo * 1.08 - 0.02 && fVal.val - fVal.halfUlp <= sHi * 0.92 + 0.02) {
              matched = true;
              break;
            }
            if (tableUsesUnsignedFc) {
              const uLo = Math.pow(base, -lHi);
              const uHi = Math.pow(base, -lLo);
              if (fVal.val + fVal.halfUlp >= uLo * 0.92 - 0.02 && fVal.val - fVal.halfUlp <= uHi * 1.08 + 0.02) {
                matched = true;
                break;
              }
            }
          }
        }

        fcEval++;
        if (!matched) {
          const expRatio = computeFoldChangeFromLog2Fc(lVal.val, false);
          const expSigned = computeFoldChangeFromLog2Fc(lVal.val, true);
          const key = `deg-fc:${tbl.lineIdx}:${lbl}:${lVal.raw}:${fVal.raw}`;
          fcPending.push({
            key,
            finding: {
              id: `omics-deg-fc-${findings.length + fcPending.length + 1}`,
              detector: "omics_deg_fdr_closure",
              label: `Fold-change contradicts 2^(log2FC) (${lbl})`,
              severity: "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: log2FC = ${lVal.raw}, FC = ${fVal.raw}`,
              computed:
                lVal.val < 0
                  ? `2^(${lVal.raw}) = ${expRatio.toFixed(3)} (or signed linear ${expSigned.toFixed(3)})`
                  : `2^(${lVal.raw}) = ${expRatio.toFixed(3)}`,
              explanation: `From log2FC = ${lVal.raw}, exact linear fold-change is ${expRatio.toFixed(3)}${lVal.val < 0 ? ` (or ${expSigned.toFixed(3)} under signed linear convention)` : ""}, contradicting printed FC = ${fVal.raw}.`,
              assumption: "Applies when FC and log2FC represent the same unshrunk expression contrast.",
              proof: buildVerifiedProof("log2FoldChange", [lVal.val], fVal.raw),
            },
          });
        }
      }

      if (fcEval < 4 || fcPending.length / fcEval < 0.65) {
        for (const item of fcPending) {
          if (!seen.has(item.key)) {
            seen.add(item.key);
            findings.push(item.finding);
          }
        }
      }
    }

    if (pRawCol !== -1 && pAdjCol !== -1 && pRawCount === 1 && pAdjCount === 1 && Math.abs(pAdjCol - pRawCol) <= 3) {
      const adjHdr = cleanHdrs[pAdjCol] ?? "FDR";
      const hasExplicitMtHeader =
        /\b(?:fdr|q[- _.]?val(?:ue)?|qval|bh|benjamini|holm|bonf\w*)\b/i.test(adjHdr);
      const isCovariateRegressionTable =
        /\b(?:crude|unadjusted|univariate|univariable|multivariable|multivariate|adjusted\s+(?:or|hr|rr|irr|pr|beta|coef|model)|aor|ahr|arr|95\s*%\s*ci|odds\s+ratio|hazard\s+ratio|risk\s+ratio)\b/i.test(
          ctxStr,
        );
      if (isCovariateRegressionTable && !hasExplicitMtHeader) continue;
      const tblStorey = docUsesStorey || STOREY_Q_GUARD_RE.test(ctxStr);
      const isMonotoneAdjOutsideDeg =
        isStrictBhOrBonfHeader(adjHdr) ||
        (/\bfdr\b/i.test(adjHdr) && !tblStorey) ||
        (/\b(?:holm|bonferroni|benjamini[- ]?hochberg)\b/i.test(ctxStr) && !tblStorey);
      if (!isDegDoc && !isMonotoneAdjOutsideDeg) continue;

      for (const row of tbl.rows) {
        const lbl = (row[0] ?? "").trim() || "Feature";
        if (SUMMARY_ROW_RE.test(lbl)) continue;
        const pRaw = parseLeadingNum(row[pRawCol] ?? "");
        const pAdj = parseLeadingNum(row[pAdjCol] ?? "");

        if (isDegDoc) {
          for (const [tag, pv] of [["p-value", pRaw] as const, [adjHdr, pAdj] as const]) {
            if (pv && !pv.isPercent && (pv.val < -1e-6 || pv.val > 1.005) && pv.val < 10) {
              const key = `deg-poob:${tbl.lineIdx}:${lbl}:${tag}:${pv.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `omics-deg-poob-${findings.length + 1}`,
                  detector: "omics_deg_fdr_closure",
                  label: `Differential expression ${tag} outside [0, 1] (${lbl})`,
                  severity: "CRITICAL",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${lbl}: ${tag} = ${pv.raw}`,
                  computed: "0 ≤ p ≤ 1 always",
                  explanation: `Reported ${tag} = ${pv.raw} lies outside the valid probability interval [0, 1].`,
                  assumption: "Applies to probability-scale p-values and FDR/adjusted p-values (not −log10(p)).",
                });
              }
            }
          }
        }

        if (pRaw && pAdj) {
          const chk = checkPValueHierarchy(pRaw, pAdj, adjHdr, tblStorey);
          if (chk) {
            const key = `deg-fdr:${tbl.lineIdx}:${lbl}:${pRaw.raw}:${pAdj.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `omics-deg-fdr-${findings.length + 1}`,
                detector: "omics_deg_fdr_closure",
                label: `${chk.label} (${lbl})`,
                severity: chk.severity,
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: p = ${pRaw.raw}, ${adjHdr} = ${pAdj.raw}`,
                computed: `${adjHdr} ≥ p_raw = ${pRaw.raw} always`,
                explanation: chk.reason,
                assumption: "Applies to Benjamini–Hochberg, BY, Holm, or Bonferroni multiple-testing corrections on the same feature contrast.",
              });
            }
          }
        }
      }
    }
  }

  const rawLines = norm.split(/\r?\n/);
  const spacePairHdrRe =
    /(?:^|\s)(p(?:[- _.]?val(?:ue)?s?)?|raw\s+p(?:[- ]?val(?:ue)?)?|unadjusted\s+p(?:[- ]?val(?:ue)?)?)\s+(p[- _.]?adj(?:usted)?|padj|adj(?:usted)?\.?\s*p(?:[- _.]?val(?:ue)?s?)?|p\.?\s*adjust|p[- _.]?(?:bh|holm|bonf(?:erroni)?)|holm(?:[- ]?bonferroni)?(?:\s*p(?:[- _.]?val(?:ue)?)?)?|bonf(?:erroni)?(?:\s*p(?:[- _.]?val(?:ue)?)?)?|bh(?:\s*(?:fdr|p[- _.]?val(?:ue)?|adjusted|adj))?|fdr(?:\s*p[- _.]?val(?:ue)?)?)\s*$/i;
  const spaceProseExcludeRe =
    /\b(?:is|are|was|were|that|which|from|with|using|between|across|where|when|this|these|those|been|have|has)\b/i;
  const trailingProbPairRe =
    /^(.+?)\s+((?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)\s+((?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)\s*[*†‡§]*$/;

  for (let i = 0; i < rawLines.length; i++) {
    const hdrLine = (rawLines[i] ?? "").trim();
    if (!hdrLine || hdrLine.includes("\t") || hdrLine.length > 160) continue;
    if (/\.{3,}/.test(hdrLine) || /[.?!]\s*$/.test(hdrLine)) continue;
    const hm = hdrLine.match(spacePairHdrRe);
    if (!hm?.[1] || !hm[2]) continue;
    const prefix = hdrLine.slice(0, hm.index ?? 0).trim();
    if (!prefix || spaceProseExcludeRe.test(prefix)) continue;

    const adjHdr = hm[2].trim();
    const ctxWindow = rawLines
      .slice(Math.max(0, i - 8), Math.min(rawLines.length, i + 4))
      .join(" ");
    const tblStorey = docUsesStorey || STOREY_Q_GUARD_RE.test(ctxWindow);
    if (tblStorey && !isStrictBhOrBonfHeader(adjHdr)) continue;

    interface SpacePRow {
      lbl: string;
      excerpt: string;
      pRaw: NumVal;
      pAdj: NumVal;
    }
    const parsedRows: SpacePRow[] = [];
    let blankStreak = 0;

    for (let r = i + 1; r < Math.min(rawLines.length, i + 70); r++) {
      const rowLn = (rawLines[r] ?? "").trim();
      if (!rowLn) {
        blankStreak++;
        if (blankStreak >= 2) break;
        continue;
      }
      if (/^(?:table|figure)\s+[a-z0-9]/i.test(rowLn)) break;
      blankStreak = 0;
      const pm = rowLn.match(trailingProbPairRe);
      if (!pm?.[1] || !pm[2] || !pm[3]) continue;
      if (/[<>≤≥]/.test(pm[1].slice(-4))) continue;
      const pRaw = parseSciOrDec(pm[2]);
      const pAdj = parseSciOrDec(pm[3]);
      if (!pRaw || !pAdj || pRaw.isPercent || pAdj.isPercent) continue;
      if (pRaw.val < 0 || pRaw.val > 1 || pAdj.val < 0 || pAdj.val > 1) continue;
      if (SUMMARY_ROW_RE.test(pm[1].trim())) continue;
      parsedRows.push({
        lbl: pm[1].trim().slice(0, 60),
        excerpt: rowLn,
        pRaw,
        pAdj,
      });
    }

    const monotoneOk = parsedRows.filter(
      (r) => r.pAdj.val + r.pAdj.halfUlp >= r.pRaw.val - r.pRaw.halfUlp - 1e-4,
    ).length;
    if (monotoneOk < 2 || monotoneOk / parsedRows.length < 0.5) continue;

    for (const r of parsedRows) {
      const chk = checkPValueHierarchy(r.pRaw, r.pAdj, adjHdr, tblStorey);
      if (chk) {
        const key = `space-fdr:${i}:${r.lbl}:${r.pRaw.raw}:${r.pAdj.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `omics-deg-fdr-${findings.length + 1}`,
            detector: "omics_deg_fdr_closure",
            label: `${chk.label} (${r.lbl})`,
            severity: chk.severity,
            excerpt: r.excerpt.slice(0, 220),
            reported: `${r.lbl}: p = ${r.pRaw.raw}, ${adjHdr} = ${r.pAdj.raw}`,
            computed: `${adjHdr} ≥ p_raw = ${r.pRaw.raw} always`,
            explanation: chk.reason,
            assumption: "Applies to Benjamini–Hochberg, BY, Holm, or Bonferroni multiple-testing corrections on the same hypothesis test.",
          });
        }
      }
    }
  }

  return findings;
}

const GWAS_DOC_RE =
  /\b(?:gwas|genome[- ]?wide\s+association|mendelian\s+randomi[sz]ation|\beQTL\b|\bpQTL\b|\bmQTL\b|\bTWAS\b|\bSNP\b|single\s+nucleotide\s+polymorphism|rs\d{3,}|effect\s+allele|minor\s+allele\s+frequency|\bEAF\b|\bMAF\b|plink|metal\b|bolt[- ]lmm|saige|regenie|gcta)\b/i;

const GWAS_NON_WALD_P_RE =
  /\b(?:genomic\s+control|λ\s*_?\s*gc|lambda\s*_?\s*gc|spa\b|saddlepoint|firth|permutation|empirical\s+p|bonferroni|fdr\s+p|adjusted\s+p|q[- ]?value)\b/i;

function scanOmicsGwasZPReplayImpl(shared: SharedOmicsContext): AdvancedFinding[] {
  const norm = shared.norm;
  if (!GWAS_DOC_RE.test(norm)) return [];

  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = getSharedTables(shared);

  for (const tbl of tables) {
    const cleanHdrs = tbl.headers.map(cleanHeader);
    const ctxStr = `${tbl.caption} ${cleanHdrs.join(" ")}`;
    const hasSnpRows = tbl.rows.some((r) => /\brs\d{3,}\b/i.test(r.join(" ")));
    if (!GWAS_DOC_RE.test(ctxStr) && !hasSnpRows) continue;

    let betaCol = -1;
    let seCol = -1;
    let zCol = -1;
    let chi2Col = -1;
    let pCol = -1;
    let negLogPCol = -1;
    let eafCol = -1;
    let oafCol = -1;
    let mafCol = -1;
    let betaCount = 0;
    let seCount = 0;
    let zCount = 0;
    let pCount = 0;
    let negLogPCount = 0;

    for (let c = 0; c < cleanHdrs.length; c++) {
      const h = cleanHdrs[c] ?? "";
      if (!h) continue;
      if (/^(?:beta|β|b|effect(?:\s+size)?|slope|log\s*\(?or\)?|ln\s*\(?or\)?)(?:\s*\([^)]*\))?$/i.test(h)) {
        betaCol = c;
        betaCount++;
      } else if (/^(?:se|s\.e\.|std\.?\s*err(?:or)?|standard\s+error)(?:\s*\([^)]*\))?$/i.test(h)) {
        seCol = c;
        seCount++;
      } else if (/^(?:z|z[- ]?score|z[- ]?stat(?:istic)?|z[- ]?val(?:ue)?)(?:\s*\([^)]*\))?$/i.test(h)) {
        zCol = c;
        zCount++;
      } else if (/^(?:χ\s*[²2]|chi\s*[²2]|chi[- ]?square|wald\s*χ\s*[²2])(?:\s*\([^)]*\))?$/i.test(h)) {
        chi2Col = c;
      } else if (/^(?:[-−–]\s*log\s*_?\s*10\s*\(?\s*p(?:\s*[- ]?val(?:ue)?)?\s*\)?|neglog10p|mlog10p)$/i.test(h)) {
        negLogPCol = c;
        negLogPCount++;
      } else if (isRawPHeader(h)) {
        pCol = c;
        pCount++;
      } else if (/^(?:eaf|effect\s+allele\s+freq(?:uency)?|a1\s+freq(?:uency)?|freq\s*a1|af)(?:\s*\([^)]*\))?$/i.test(h)) {
        eafCol = c;
      } else if (/^(?:oaf|other\s+allele\s+freq(?:uency)?|a2\s+freq(?:uency)?|ref(?:erence)?\s+allele\s+freq(?:uency)?)(?:\s*\([^)]*\))?$/i.test(h)) {
        oafCol = c;
      } else if (/^(?:maf|minor\s+allele\s+freq(?:uency)?)(?:\s*\([^)]*\))?$/i.test(h)) {
        mafCol = c;
      }
    }

    if (pCol !== -1 && negLogPCol !== -1 && pCount === 1 && negLogPCount === 1) {
      for (const row of tbl.rows) {
        const lbl = (row[0] ?? "").trim() || "SNP";
        if (SUMMARY_ROW_RE.test(lbl)) continue;
        const pv = parseLeadingNum(row[pCol] ?? "");
        const nlp = parseLeadingNum(row[negLogPCol] ?? "");
        if (!pv || !nlp || pv.val <= 0 || pv.val > 1 || nlp.val < 0 || pv.isPercent || nlp.isPercent) {
          continue;
        }
        const pLo = Math.max(1e-300, pv.val - pv.halfUlp);
        const pHi = Math.min(1, pv.val + pv.halfUlp);
        const nlpLo = -Math.log10(pHi);
        const nlpHi = -Math.log10(pLo);
        const exactNlp = -Math.log10(pv.val);
        const gap =
          nlp.val + nlp.halfUlp < nlpLo
            ? nlpLo - (nlp.val + nlp.halfUlp)
            : nlp.val - nlp.halfUlp > nlpHi
              ? nlp.val - nlp.halfUlp - nlpHi
              : 0;
        if (gap > Math.max(0.2, 0.05 * Math.max(exactNlp, nlp.val))) {
          const key = `gwas-nlp:${tbl.lineIdx}:${lbl}:${pv.raw}:${nlp.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `omics-gwas-nlp-${findings.length + 1}`,
              detector: "omics_gwas_z_p_replay",
              label: `GWAS −log10(P) contradicts printed P-value (${lbl})`,
              severity: gap > 1.0 ? "CRITICAL" : "HIGH",
              excerpt: row.join(" | ").slice(0, 220),
              reported: `${lbl}: P = ${pv.raw}, −log10(P) = ${nlp.raw}`,
              computed: `−log10(${pv.raw}) = ${exactNlp.toFixed(2)} (band [${nlpLo.toFixed(2)}, ${nlpHi.toFixed(2)}])`,
              explanation: `Taking −log10 of printed P = ${pv.raw} yields ${exactNlp.toFixed(2)}, contradicting printed −log10(P) = ${nlp.raw}.`,
              assumption: "Applies to exact base-10 logarithm conversion of the co-reported P-value.",
            });
          }
        }
      }
    }

    if (betaCol !== -1 && seCol !== -1 && betaCount === 1 && seCount === 1) {
      if (zCol !== -1 && zCount === 1) {
        let unsignedZCount = 0;
        let negBetaCount = 0;
        for (const row of tbl.rows) {
          const b = parseLeadingNum(row[betaCol] ?? "");
          const z = parseLeadingNum(row[zCol] ?? "");
          if (b && z && b.val < -1e-6) {
            negBetaCount++;
            if (z.val > 0) unsignedZCount++;
          }
        }
        const zIsUnsigned = negBetaCount >= 2 && unsignedZCount === negBetaCount;
        const zPending: Array<{ key: string; finding: AdvancedFinding }> = [];
        let zEval = 0;

        for (const row of tbl.rows) {
          const lbl = (row[0] ?? "").trim() || "SNP";
          if (SUMMARY_ROW_RE.test(lbl)) continue;
          const b = parseLeadingNum(row[betaCol] ?? "");
          const se = parseLeadingNum(row[seCol] ?? "");
          const z = parseLeadingNum(row[zCol] ?? "");
          if (!b || !se || !z || se.val <= 0 || b.isPercent || se.isPercent || z.isPercent) continue;
          const seLo = Math.max(1e-9, se.val - se.halfUlp);
          const seHi = se.val + se.halfUlp;
          const absB = Math.abs(b.val);
          const absBLo = Math.max(0, absB - b.halfUlp);
          const absBHi = absB + b.halfUlp;
          const absZLo = absBLo / seHi;
          const absZHi = absBHi / seLo;
          const exactZ = b.val / se.val;
          const absZ = Math.abs(z.val);

          zEval++;
          const signFlip = !zIsUnsigned && Math.abs(exactZ) > 1.5 && absZ > 1.5 && b.val * z.val < 0;
          const magGap =
            absZ + z.halfUlp < absZLo
              ? absZLo - (absZ + z.halfUlp)
              : absZ - z.halfUlp > absZHi
                ? absZ - z.halfUlp - absZHi
                : 0;

          if (signFlip || magGap > Math.max(0.4, 0.12 * Math.max(Math.abs(exactZ), absZ))) {
            const key = `gwas-z:${tbl.lineIdx}:${lbl}:${b.raw}:${se.raw}:${z.raw}`;
            zPending.push({
              key,
              finding: {
                id: `omics-gwas-z-${findings.length + zPending.length + 1}`,
                detector: "omics_gwas_z_p_replay",
                label: signFlip
                  ? `GWAS Z-score sign contradicts β / SE (${lbl})`
                  : `GWAS Z-score contradicts β / SE (${lbl})`,
                severity: signFlip || magGap > 1.5 ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: β = ${b.raw}, SE = ${se.raw}, Z = ${z.raw}`,
                computed: `β / SE = ${exactZ.toFixed(2)} (|Z| band [${absZLo.toFixed(2)}, ${absZHi.toFixed(2)}])`,
                explanation: `Dividing β (${b.raw}) by SE (${se.raw}) yields Wald Z = ${exactZ.toFixed(2)}, contradicting printed Z = ${z.raw}.`,
                assumption: "Applies to GWAS/eQTL/MR summary rows reporting linear-scale β, SE, and Wald Z on the same contrast.",
              },
            });
          }
        }
        if (zEval < 4 || zPending.length / zEval < 0.6) {
          for (const item of zPending) {
            if (!seen.has(item.key)) {
              seen.add(item.key);
              findings.push(item.finding);
            }
          }
        }
      }

      if (chi2Col !== -1) {
        for (const row of tbl.rows) {
          const lbl = (row[0] ?? "").trim() || "SNP";
          if (SUMMARY_ROW_RE.test(lbl)) continue;
          const b = parseLeadingNum(row[betaCol] ?? "");
          const se = parseLeadingNum(row[seCol] ?? "");
          const chi2 = parseLeadingNum(row[chi2Col] ?? "");
          if (!b || !se || !chi2 || se.val <= 0 || chi2.val < 0) continue;
          const seLo = Math.max(1e-9, se.val - se.halfUlp);
          const seHi = se.val + se.halfUlp;
          const absBLo = Math.max(0, Math.abs(b.val) - b.halfUlp);
          const absBHi = Math.abs(b.val) + b.halfUlp;
          const cLo = (absBLo / seHi) ** 2;
          const cHi = (absBHi / seLo) ** 2;
          const exactC = (b.val / se.val) ** 2;
          const gap =
            chi2.val + chi2.halfUlp < cLo
              ? cLo - (chi2.val + chi2.halfUlp)
              : chi2.val - chi2.halfUlp > cHi
                ? chi2.val - chi2.halfUlp - cHi
                : 0;
          if (gap > Math.max(1.5, 0.15 * Math.max(exactC, chi2.val))) {
            const key = `gwas-chi2:${tbl.lineIdx}:${lbl}:${b.raw}:${se.raw}:${chi2.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `omics-gwas-chi2-${findings.length + 1}`,
                detector: "omics_gwas_z_p_replay",
                label: `GWAS χ² contradicts (β / SE)² (${lbl})`,
                severity: gap > 5 ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: β = ${b.raw}, SE = ${se.raw}, χ² = ${chi2.raw}`,
                computed: `(β / SE)² = ${exactC.toFixed(2)} (band [${cLo.toFixed(2)}, ${cHi.toFixed(2)}])`,
                explanation: `Squaring β/SE = ${(b.val / se.val).toFixed(2)} yields Wald χ² = ${exactC.toFixed(2)}, contradicting reported χ² = ${chi2.raw}.`,
                assumption: "Applies to 1-df Wald GWAS statistics χ² = (β/SE)².",
              });
            }
          }
        }
      }

      if (pCol !== -1 && pCount === 1) {
        const hasNonWaldCue = GWAS_NON_WALD_P_RE.test(ctxStr);
        const pPending: Array<{ key: string; finding: AdvancedFinding }> = [];
        let pEval = 0;

        for (const row of tbl.rows) {
          const lbl = (row[0] ?? "").trim() || "SNP";
          if (SUMMARY_ROW_RE.test(lbl)) continue;
          const b = parseLeadingNum(row[betaCol] ?? "");
          const se = parseLeadingNum(row[seCol] ?? "");
          const pv = parseLeadingNum(row[pCol] ?? "");
          if (!b || !se || !pv || se.val <= 0 || pv.val <= 0 || pv.val > 1 || pv.isPercent) continue;
          if (b.isPercent || se.isPercent) continue;

          const seLo = Math.max(1e-9, se.val - se.halfUlp);
          const seHi = se.val + se.halfUlp;
          const absBLo = Math.max(0, Math.abs(b.val) - b.halfUlp);
          const absBHi = Math.abs(b.val) + b.halfUlp;
          const zLo = absBLo / seHi;
          const zHi = absBHi / seLo;
          const zMid = Math.abs(b.val) / se.val;
          if (zHi > 60) continue;

          const nlpMin = computeGwasNegLog10P(zLo);
          const nlpMax = computeGwasNegLog10P(zHi);
          const nlpMid = computeGwasNegLog10P(zMid);
          const repNlpLo = -Math.log10(Math.min(1, pv.val + pv.halfUlp));
          const repNlpHi = -Math.log10(Math.max(1e-300, pv.val - pv.halfUlp));
          const repNlp = -Math.log10(pv.val);

          pEval++;
          const impossiblyTooSig =
            repNlpLo > nlpMax + Math.max(1.2, 0.25 * Math.max(nlpMax, 1));
          const massivelyTooNonSig =
            !hasNonWaldCue &&
            repNlpHi < nlpMin - Math.max(2.0, 0.35 * Math.max(nlpMin, 1)) &&
            zLo > 3.0;

          if (impossiblyTooSig || massivelyTooNonSig) {
            const pExact = computeGwasWaldP(zMid);
            const pFmt = pExact < 1e-4 ? pExact.toExponential(2) : pExact.toFixed(4);
            const key = `gwas-p:${tbl.lineIdx}:${lbl}:${b.raw}:${se.raw}:${pv.raw}`;
            pPending.push({
              key,
              finding: {
                id: `omics-gwas-p-${findings.length + pPending.length + 1}`,
                detector: "omics_gwas_z_p_replay",
                label: impossiblyTooSig
                  ? `GWAS P-value far more significant than β / SE supports (${lbl})`
                  : `GWAS P-value contradicts Wald β / SE (${lbl})`,
                severity: impossiblyTooSig || Math.abs(repNlp - nlpMid) > 3 ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: β = ${b.raw}, SE = ${se.raw}, P = ${pv.raw}`,
                computed: `|Z| = ${zMid.toFixed(2)} (band [${zLo.toFixed(2)}, ${zHi.toFixed(2)}]) ⇒ Wald P = ${pFmt} (−log10 P ≈ ${nlpMid.toFixed(2)})`,
                explanation: `From β = ${b.raw} and SE = ${se.raw}, |β|/SE lies in [${zLo.toFixed(2)}, ${zHi.toFixed(2)}] (two-sided Wald −log10 P ∈ [${nlpMin.toFixed(2)}, ${nlpMax.toFixed(2)}]), contradicting printed P = ${pv.raw} (−log10 P = ${repNlp.toFixed(2)}).`,
                assumption: "Applies to GWAS/eQTL/MR rows where β, SE, and P come from the same linear-scale association test (genomic control λ_GC ≥ 1 and small-df t-tests only increase P).",
              },
            });
          }
        }

        if (pEval < 4 || pPending.length / pEval < 0.5) {
          for (const item of pPending) {
            if (!seen.has(item.key)) {
              seen.add(item.key);
              findings.push(item.finding);
            }
          }
        }
      }
    }

    if (eafCol !== -1 || mafCol !== -1) {
      const eafIsPctHdr = eafCol !== -1 && /%|percent/i.test(cleanHdrs[eafCol] ?? "");
      const oafIsPctHdr = oafCol !== -1 && /%|percent/i.test(cleanHdrs[oafCol] ?? "");
      const mafIsPctHdr = mafCol !== -1 && /%|percent/i.test(cleanHdrs[mafCol] ?? "");
      const isQcCountTable =
        /\b(?:qc|quality\s+control|filter(?:ed|ing)?|snps?\s+remaining|variants?\s+remaining|number\s+of\s+snps?|call\s+rate)\b/i.test(
          ctxStr,
        ) ||
        (mafCol !== -1 &&
          tbl.rows.filter((r) => {
            const v = parseLeadingNum(r[mafCol] ?? "");
            return v !== null && v.decimals === 0 && v.val > 100;
          }).length >= 2);

      for (const row of tbl.rows) {
        const lbl = (row[0] ?? "").trim() || "SNP";
        if (SUMMARY_ROW_RE.test(lbl) || isQcCountTable) continue;
        const eaf = eafCol !== -1 ? parseLeadingNum(row[eafCol] ?? "") : null;
        const oaf = oafCol !== -1 ? parseLeadingNum(row[oafCol] ?? "") : null;
        const maf = mafCol !== -1 ? parseLeadingNum(row[mafCol] ?? "") : null;

        if (eaf && !(eaf.decimals === 0 && eaf.val > 100 && !eafIsPctHdr)) {
          const isPct = eaf.isPercent || eafIsPctHdr || (eaf.val > 1.5 && eaf.val <= 100);
          const v = isPct ? eaf.val / 100 : eaf.val;
          if (v < -0.005 || v > 1.005) {
            const key = `gwas-eaf-oob:${tbl.lineIdx}:${lbl}:${eaf.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `omics-gwas-eaf-${findings.length + 1}`,
                detector: "omics_gwas_z_p_replay",
                label: `Effect allele frequency (EAF) outside [0, 1] (${lbl})`,
                severity: "CRITICAL",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: EAF = ${eaf.raw}`,
                computed: "0 ≤ EAF ≤ 1.0 (0%–100%)",
                explanation: `Allele frequency must lie within [0, 1] (0%–100%); reported EAF = ${eaf.raw} is impossible.`,
                assumption: "Applies to GWAS allele frequencies.",
              });
            }
          }
        }

        if (maf && !(maf.decimals === 0 && maf.val > 100 && !mafIsPctHdr)) {
          const isPct = maf.isPercent || mafIsPctHdr || (maf.val > 1.5 && maf.val <= 100);
          const v = isPct ? maf.val / 100 : maf.val;
          if (v < -0.005 || v > 1.005) {
            const key = `gwas-maf-oob:${tbl.lineIdx}:${lbl}:${maf.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `omics-gwas-maf-${findings.length + 1}`,
                detector: "omics_gwas_z_p_replay",
                label: `Minor allele frequency (MAF) outside [0, 1] (${lbl})`,
                severity: "CRITICAL",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: MAF = ${maf.raw}`,
                computed: "0 ≤ MAF ≤ 0.50 (strictly ≤ 1.0)",
                explanation: `Allele frequency cannot be negative or exceed 1.0 (100%); reported MAF = ${maf.raw} is impossible.`,
                assumption: "Applies to GWAS minor allele frequencies.",
              });
            }
          }
        }

        if (eaf && oaf) {
          const ePct = eaf.isPercent || eafIsPctHdr || (eaf.val > 1.5 && eaf.val <= 100);
          const oPct = oaf.isPercent || oafIsPctHdr || (oaf.val > 1.5 && oaf.val <= 100);
          const ev = ePct ? eaf.val / 100 : eaf.val;
          const ov = oPct ? oaf.val / 100 : oaf.val;
          const eh = ePct ? eaf.halfUlp / 100 : eaf.halfUlp;
          const oh = oPct ? oaf.halfUlp / 100 : oaf.halfUlp;
          if (ev >= 0 && ev <= 1 && ov >= 0 && ov <= 1) {
            const sum = ev + ov;
            if (Math.abs(sum - 1) > eh + oh + 0.04) {
              const key = `gwas-af-sum:${tbl.lineIdx}:${lbl}:${eaf.raw}:${oaf.raw}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `omics-gwas-afsum-${findings.length + 1}`,
                  detector: "omics_gwas_z_p_replay",
                  label: `Biallelic EAF + OAF contradicts 1.0 (${lbl})`,
                  severity: Math.abs(sum - 1) > 0.1 ? "CRITICAL" : "HIGH",
                  excerpt: row.join(" | ").slice(0, 220),
                  reported: `${lbl}: EAF = ${eaf.raw}, OAF = ${oaf.raw}`,
                  computed: `EAF + OAF = ${sum.toFixed(3)} ≠ 1.000`,
                  explanation: `For a biallelic SNP, effect and other allele frequencies must sum to 1.000; printed values sum to ${sum.toFixed(3)}.`,
                  assumption: "Applies to biallelic SNP frequency tables.",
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

const ORA_DOC_RE =
  /\b(?:gene\s+ontology|\bGO\b|\bKEGG\b|reactome|pathway\s+enrichment|over[- ]?representation|\bORA\b|clusterprofiler|david\b|panther\b|webgestalt|shinygo|g:profiler|generatio|bgratio|fold\s+enrichment|rich\s+factor)\b/i;

function scanOmicsOraEnrichmentImpl(shared: SharedOmicsContext): AdvancedFinding[] {
  const norm = shared.norm;
  if (!ORA_DOC_RE.test(norm)) return [];

  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const tables = getSharedTables(shared);
  const docUsesStorey = STOREY_Q_GUARD_RE.test(norm);

  for (const tbl of tables) {
    const cleanHdrs = tbl.headers.map(cleanHeader);
    const ctxStr = `${tbl.caption} ${cleanHdrs.join(" ")}`;
    if (!ORA_TABLE_CUE_RE.test(ctxStr)) continue;

    let geneRatioCol = -1;
    let bgRatioCol = -1;
    let countCol = -1;
    let listTotCol = -1;
    let popHitsCol = -1;
    let popTotCol = -1;
    let obsCol = -1;
    let expCol = -1;
    let feCol = -1;
    let feIsLog = false;
    let richCol = -1;
    let pRawCol = -1;
    let pAdjCol = -1;
    let pRawCount = 0;
    let pAdjCount = 0;

    for (let c = 0; c < cleanHdrs.length; c++) {
      const h = cleanHdrs[c] ?? "";
      if (!h) continue;
      if (/^(?:gene\s*ratio|study\s*ratio|query\s*ratio)(?:\s*\([^)]*\))?$/i.test(h)) {
        geneRatioCol = c;
      } else if (/^(?:bg\s*ratio|background\s*ratio|pop(?:ulation)?\s*ratio)(?:\s*\([^)]*\))?$/i.test(h)) {
        bgRatioCol = c;
      } else if (/^(?:count|genes?\s*count|ngenes|hit\s*genes?|hits|overlap|k|n\s*genes?)(?:\s*\([^)]*\))?$/i.test(h)) {
        countCol = c;
      } else if (/^(?:list\s*total|query\s*size|input\s*genes?)(?:\s*\([^)]*\))?$/i.test(h)) {
        listTotCol = c;
      } else if (/^(?:pop\s*hits|pathway\s*(?:size|genes?)|term\s*size|set\s*size|setsize|background\s*hits)(?:\s*\([^)]*\))?$/i.test(h)) {
        popHitsCol = c;
      } else if (/^(?:pop\s*total|background\s*total|universe\s*size)(?:\s*\([^)]*\))?$/i.test(h)) {
        popTotCol = c;
      } else if (/^(?:observed|obs\.?)(?:\s*\([^)]*\))?$/i.test(h)) {
        obsCol = c;
      } else if (/^(?:expected|exp\.?)(?:\s*\([^)]*\))?$/i.test(h)) {
        expCol = c;
      } else if (/^(?:(?:log\s*2\s*)?fold\s+enrichment|enrichment\s+(?:ratio|fold|factor)|fe)(?:\s*\([^)]*\))?$/i.test(h)) {
        feCol = c;
        feIsLog = /log\s*2/i.test(h);
      } else if (/^(?:rich\s*factor|gene\s+rich\s+factor)(?:\s*\([^)]*\))?$/i.test(h)) {
        richCol = c;
      } else if (isRawPHeader(h)) {
        pRawCol = c;
        pRawCount++;
      } else if (isAdjPHeader(h)) {
        pAdjCol = c;
        pAdjCount++;
      }
    }

    const fePending: Array<{ key: string; finding: AdvancedFinding }> = [];
    let feEval = 0;

    for (const row of tbl.rows) {
      const lbl = (row[0] ?? "").trim() || "Pathway";
      if (SUMMARY_ROW_RE.test(lbl)) continue;

      const gr = geneRatioCol !== -1 ? parseRatioFraction(row[geneRatioCol] ?? "") : null;
      const br = bgRatioCol !== -1 ? parseRatioFraction(row[bgRatioCol] ?? "") : null;
      const cntNum = countCol !== -1 ? parseLeadingNum(row[countCol] ?? "") : null;
      const listTotNum = listTotCol !== -1 ? parseLeadingNum(row[listTotCol] ?? "") : null;
      const popHitsNum = popHitsCol !== -1 ? parseLeadingNum(row[popHitsCol] ?? "") : null;
      const popTotNum = popTotCol !== -1 ? parseLeadingNum(row[popTotCol] ?? "") : null;

      const k = gr?.num ?? (cntNum && Number.isInteger(cntNum.val) && !cntNum.isPercent ? cntNum.val : null);
      const n = gr?.den ?? (listTotNum && Number.isInteger(listTotNum.val) && !listTotNum.isPercent ? listTotNum.val : null);
      const m = br?.num ?? (popHitsNum && Number.isInteger(popHitsNum.val) && !popHitsNum.isPercent ? popHitsNum.val : null);
      const N = br?.den ?? (popTotNum && Number.isInteger(popTotNum.val) && !popTotNum.isPercent ? popTotNum.val : null);

      if (gr && cntNum && Number.isInteger(cntNum.val) && !cntNum.isPercent && cntNum.val !== gr.num) {
        const key = `ora-cnt-gr:${tbl.lineIdx}:${lbl}:${cntNum.raw}:${gr.raw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `omics-ora-cnt-${findings.length + 1}`,
            detector: "omics_ora_enrichment",
            label: `ORA Count contradicts GeneRatio numerator (${lbl})`,
            severity: "CRITICAL",
            excerpt: row.join(" | ").slice(0, 220),
            reported: `${lbl}: Count = ${cntNum.raw}, GeneRatio = ${gr.raw}`,
            computed: `GeneRatio numerator k = ${gr.num} ≠ Count = ${cntNum.raw}`,
            explanation: `In an over-representation analysis table, GeneRatio = k/n uses the pathway hit count k (${gr.num}) as numerator, contradicting printed Count = ${cntNum.raw}.`,
            assumption: "Applies to clusterProfiler / ORA tables co-reporting Count and GeneRatio = k/n.",
          });
        }
      }

      if (k !== null && n !== null && k > n) {
        const key = `ora-k-gt-n:${tbl.lineIdx}:${lbl}:${k}:${n}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `omics-ora-kn-${findings.length + 1}`,
            detector: "omics_ora_enrichment",
            label: `Impossible ORA counts: hit count k exceeds list total n (${lbl})`,
            severity: "CRITICAL",
            excerpt: row.join(" | ").slice(0, 220),
            reported: `${lbl}: k = ${k}, n = ${n}`,
            computed: "k ≤ n always",
            explanation: `The number of differentially expressed genes in a pathway (k = ${k}) cannot exceed total input genes (n = ${n}).`,
            assumption: "Applies to hypergeometric ORA tables.",
          });
        }
      }

      if (k !== null && m !== null && k > m) {
        const key = `ora-k-gt-m:${tbl.lineIdx}:${lbl}:${k}:${m}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `omics-ora-km-${findings.length + 1}`,
            detector: "omics_ora_enrichment",
            label: `Impossible ORA counts: hit count k exceeds pathway size M (${lbl})`,
            severity: "CRITICAL",
            excerpt: row.join(" | ").slice(0, 220),
            reported: `${lbl}: k = ${k}, M = ${m}`,
            computed: "k ≤ M always",
            explanation: `The number of observed pathway hits (k = ${k}) cannot exceed the total number of background genes in that pathway (M = ${m}).`,
            assumption: "Applies to hypergeometric ORA tables with matching gene-ID namespace.",
          });
        }
      }

      if (m !== null && N !== null && m > N) {
        const key = `ora-m-gt-N:${tbl.lineIdx}:${lbl}:${m}:${N}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `omics-ora-mN-${findings.length + 1}`,
            detector: "omics_ora_enrichment",
            label: `Impossible ORA counts: pathway size M exceeds background universe N (${lbl})`,
            severity: "CRITICAL",
            excerpt: row.join(" | ").slice(0, 220),
            reported: `${lbl}: M = ${m}, N = ${N}`,
            computed: "M ≤ N always",
            explanation: `Pathway background gene count (M = ${m}) cannot exceed the total background gene universe (N = ${N}).`,
            assumption: "Applies to hypergeometric ORA tables.",
          });
        }
      }

      if (feCol !== -1 && !feIsLog && k !== null && n !== null && m !== null && N !== null && k > 0 && k <= n && k <= m && m <= N) {
        const fe = parseLeadingNum(row[feCol] ?? "");
        if (fe && !fe.isPercent && fe.val > 0) {
          const exactFe = computeOraFoldEnrichment(k, n, m, N);
          const richVal = k / m;
          const matchesRich = Math.abs(fe.val - richVal) <= fe.halfUlp + Math.max(0.03, 0.08 * richVal);
          feEval++;
          const tol = fe.halfUlp + Math.max(0.15, 0.08 * Math.max(exactFe, fe.val));
          if (!matchesRich && Math.abs(fe.val - exactFe) > tol) {
            const key = `ora-fe-ratio:${tbl.lineIdx}:${lbl}:${k}/${n}:${m}/${N}:${fe.raw}`;
            fePending.push({
              key,
              finding: {
                id: `omics-ora-fe-${findings.length + fePending.length + 1}`,
                detector: "omics_ora_enrichment",
                label: `ORA Fold Enrichment contradicts (k/n)/(M/N) (${lbl})`,
                severity: Math.abs(fe.val - exactFe) > 0.25 * Math.max(1, exactFe) ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: GeneRatio = ${k}/${n}, BgRatio = ${m}/${N}, Fold Enrichment = ${fe.raw}`,
                computed: `(k/n) / (M/N) = ${exactFe.toFixed(3)}`,
                explanation: `Exact over-representation Fold Enrichment is (${k}/${n}) / (${m}/${N}) = ${exactFe.toFixed(3)}, contradicting printed ${fe.raw}.`,
                assumption: "Applies to hypergeometric ORA tables reporting GeneRatio = k/n, BgRatio = M/N, and Fold Enrichment.",
              },
            });
          }
        }
      }

      if (feCol !== -1 && !feIsLog && obsCol !== -1 && expCol !== -1) {
        const obs = parseLeadingNum(row[obsCol] ?? "");
        const exp = parseLeadingNum(row[expCol] ?? "");
        const fe = parseLeadingNum(row[feCol] ?? "");
        if (obs && exp && fe && obs.val > 0 && exp.val > 0 && fe.val > 0 && !fe.isPercent) {
          const feLo = Math.max(0, obs.val - obs.halfUlp) / (exp.val + exp.halfUlp);
          const feHi = (obs.val + obs.halfUlp) / Math.max(1e-6, exp.val - exp.halfUlp);
          const exactFe = obs.val / exp.val;
          const gap =
            fe.val + fe.halfUlp < feLo
              ? feLo - (fe.val + fe.halfUlp)
              : fe.val - fe.halfUlp > feHi
                ? fe.val - fe.halfUlp - feHi
                : 0;
          feEval++;
          if (gap > Math.max(0.15, 0.08 * Math.max(exactFe, fe.val))) {
            const key = `ora-fe-oe:${tbl.lineIdx}:${lbl}:${obs.raw}:${exp.raw}:${fe.raw}`;
            fePending.push({
              key,
              finding: {
                id: `omics-ora-feoe-${findings.length + fePending.length + 1}`,
                detector: "omics_ora_enrichment",
                label: `ORA Fold Enrichment contradicts Observed / Expected (${lbl})`,
                severity: gap > 0.25 * Math.max(1, exactFe) ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: Observed = ${obs.raw}, Expected = ${exp.raw}, Fold Enrichment = ${fe.raw}`,
                computed: `Observed / Expected = ${exactFe.toFixed(3)} (band [${feLo.toFixed(3)}, ${feHi.toFixed(3)}])`,
                explanation: `Dividing Observed (${obs.raw}) by Expected (${exp.raw}) yields Fold Enrichment = ${exactFe.toFixed(3)}, contradicting printed ${fe.raw}.`,
                assumption: "Applies to PANTHER/WebGestalt/DAVID ORA tables reporting Observed, Expected, and Fold Enrichment.",
              },
            });
          }
        }
      }

      if (richCol !== -1 && k !== null && m !== null && k > 0 && m > 0 && k <= m) {
        const rf = parseLeadingNum(row[richCol] ?? "");
        if (rf && !rf.isPercent && rf.val > 0) {
          const exactRf = k / m;
          const altFe = n !== null && N !== null && n > 0 && N > 0 ? computeOraFoldEnrichment(k, n, m, N) : null;
          const matchesFe = altFe !== null && Math.abs(rf.val - altFe) <= rf.halfUlp + Math.max(0.1, 0.08 * altFe);
          if (!matchesFe && Math.abs(rf.val - exactRf) > rf.halfUlp + Math.max(0.04, 0.08 * Math.max(exactRf, rf.val))) {
            const key = `ora-rf:${tbl.lineIdx}:${lbl}:${k}:${m}:${rf.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `omics-ora-rf-${findings.length + 1}`,
                detector: "omics_ora_enrichment",
                label: `ORA Rich Factor contradicts k / M (${lbl})`,
                severity: Math.abs(rf.val - exactRf) > 0.15 ? "CRITICAL" : "HIGH",
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: k = ${k}, M = ${m}, Rich Factor = ${rf.raw}`,
                computed: `k / M = ${exactRf.toFixed(4)}`,
                explanation: `By definition, Rich Factor = k / M = ${k} / ${m} = ${exactRf.toFixed(4)}, contradicting printed ${rf.raw}.`,
                assumption: "Applies to ORA tables reporting Rich Factor = (pathway hit count) / (pathway total genes).",
              });
            }
          }
        }
      }

      if (pRawCol !== -1 && pAdjCol !== -1 && pRawCount === 1 && pAdjCount === 1 && Math.abs(pAdjCol - pRawCol) <= 3) {
        const pRaw = parseLeadingNum(row[pRawCol] ?? "");
        const pAdj = parseLeadingNum(row[pAdjCol] ?? "");
        const adjHdr = cleanHdrs[pAdjCol] ?? "FDR";
        if (pRaw && pAdj) {
          const chk = checkPValueHierarchy(pRaw, pAdj, adjHdr, docUsesStorey || STOREY_Q_GUARD_RE.test(ctxStr));
          if (chk) {
            const key = `ora-fdr:${tbl.lineIdx}:${lbl}:${pRaw.raw}:${pAdj.raw}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `omics-ora-fdr-${findings.length + 1}`,
                detector: "omics_ora_enrichment",
                label: `ORA ${chk.label} (${lbl})`,
                severity: chk.severity,
                excerpt: row.join(" | ").slice(0, 220),
                reported: `${lbl}: p = ${pRaw.raw}, ${adjHdr} = ${pAdj.raw}`,
                computed: `${adjHdr} ≥ p_raw = ${pRaw.raw} always`,
                explanation: chk.reason,
                assumption: "Applies to BH/BY/Bonferroni multiple-testing corrections on pathway enrichment rows.",
              });
            }
          }
        }
      }
    }

    if (feEval < 4 || fePending.length / feEval < 0.65) {
      for (const item of fePending) {
        if (!seen.has(item.key)) {
          seen.add(item.key);
          findings.push(item.finding);
        }
      }
    }
  }

  return findings;
}

export function scanConcreteMixClosure(text: string): AdvancedFinding[] {
  return scanConcreteMixClosureImpl({ norm: normalizeText(text) });
}

export function scanThermalEnergyBounds(text: string): AdvancedFinding[] {
  return scanThermalEnergyBoundsImpl({ norm: normalizeText(text) });
}

export function scanMechanicalLcaClosure(text: string): AdvancedFinding[] {
  return scanMechanicalLcaClosureImpl({ norm: normalizeText(text) });
}

export function scanOmicsDegFdrClosure(text: string): AdvancedFinding[] {
  return scanOmicsDegFdrClosureImpl({ norm: normalizeText(text) });
}

export function scanOmicsGwasZPReplay(text: string): AdvancedFinding[] {
  return scanOmicsGwasZPReplayImpl({ norm: normalizeText(text) });
}

export function scanOmicsOraEnrichment(text: string): AdvancedFinding[] {
  return scanOmicsOraEnrichmentImpl({ norm: normalizeText(text) });
}

export function scanFieldEngOmics(text: string): AdvancedFinding[] {
  if (!text || text.trim().length < 20) return [];
  const shared: SharedOmicsContext = { norm: normalizeText(text) };
  return [
    ...scanConcreteMixClosureImpl(shared),
    ...scanThermalEnergyBoundsImpl(shared),
    ...scanMechanicalLcaClosureImpl(shared),
    ...scanOmicsDegFdrClosureImpl(shared),
    ...scanOmicsGwasZPReplayImpl(shared),
    ...scanOmicsOraEnrichmentImpl(shared),
  ];
}
