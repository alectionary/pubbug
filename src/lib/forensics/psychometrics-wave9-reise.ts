import type { AdvancedFinding } from "./advanced";

interface NumVal {
  val: number;
  raw: string;
  decimals: number;
  halfUlp: number;
  isPercent: boolean;
}

interface LoadingItemRow {
  rowIndex: number;
  label: string;
  g: NumVal;
  specifics: Array<NumVal | null>;
  iecv: NumVal | null;
  h2: NumVal | null;
  excerpt: string;
}

interface FooterIndexValues {
  ecv: Map<number, NumVal>;
  ecvSs: Map<number, NumVal>;
  ecvSg: Map<number, NumVal>;
  puc: NumVal | null;
  h: Map<number, NumVal>;
  omega: Map<number, NumVal>;
  omegaH: Map<number, NumVal>;
  excerpts: Map<string, string>;
}

interface BifactorLoadingTable {
  tableIdx: number;
  headerLine: number;
  endLine: number;
  caption: string;
  note: string;
  gCol: number;
  sCols: number[];
  sNames: string[];
  iecvCol: number;
  h2Col: number;
  items: LoadingItemRow[];
  isIndependentCluster: boolean;
  hasCrossLoadings: boolean;
  isEsemOrEfa: boolean;
  isOblique: boolean;
  hasSuppressed: boolean;
  hasCorrelatedResiduals: boolean;
  isPartialTable: boolean;
  isCategoricalEstimator: boolean;
  hasCommunalityMismatch: boolean;
  groupSizes: number[];
  ungroupedCount: number;
  footer: FooterIndexValues;
}

interface CompanionMetric {
  kind: "puc" | "ecv" | "ecv_ss" | "ecv_sg" | "h" | "omega" | "omega_h" | "omega_s" | "omega_hs";
  factorLabel: string;
  isGeneral: boolean;
  val: NumVal;
  excerpt: string;
  context: string;
  source: "table" | "prose";
  statedItemCount: number | null;
  isObliqueOrEsem: boolean;
  isCategoricalOmega: boolean;
}

function normalizeText(text: string): string {
  return text
    .replace(/[\u00a0\u2009\u202f]/g, " ")
    .replace(/(?<=[A-Za-z])[\u2010-\u2014](?=[A-Za-z])/g, "-");
}

function stripTrailingEmpty(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === "") end--;
  return cells.slice(0, end);
}

function parseStrictNum(raw: string): NumVal | null {
  const trimmed = raw
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/(?<=\d),(?=\d{3}(?:\b|\.|$))/g, "");
  if (!trimmed || /^[<>≤≥≈~]/.test(trimmed) || /^[-–—]+$/.test(trimmed)) return null;
  const m = trimmed.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡°a-d]+)?$/i);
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
  const direct = parseStrictNum(raw);
  if (direct) return direct;
  const trimmed = raw.trim().replace(/[−–—]/g, "-");
  if (!trimmed || /^[<>≤≥≈~]/.test(trimmed)) return null;
  const m = trimmed.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(\s*%)?(?:\s*[*†‡°]+)?\s*[[(]/);
  if (!m?.[1]) return null;
  return parseStrictNum(`${m[1]}${m[2] ?? ""}`);
}

function normalizeProportion(n: NumVal, headerIsPercent = false): { val: number; halfUlp: number; isPct: boolean } | null {
  const isPct = n.isPercent || headerIsPercent || (n.val > 1.05 && n.val <= 100.5);
  const val = isPct ? n.val / 100 : n.val;
  const halfUlp = isPct ? n.halfUlp / 100 : n.halfUlp;
  if (!Number.isFinite(val) || val < -0.02 || val > 1.05) return null;
  return { val, halfUlp, isPct };
}

export function computeBifactorPuc(totalItems: number, groupSizes: number[]): number {
  if (!Number.isInteger(totalItems) || totalItems < 3 || groupSizes.length === 0) {
    return Number.NaN;
  }
  let sumK = 0;
  let contam = 0;
  for (const k of groupSizes) {
    if (!Number.isInteger(k) || k < 1) return Number.NaN;
    sumK += k;
    contam += (k * (k - 1)) / 2;
  }
  if (sumK > totalItems) return Number.NaN;
  const totalPairs = (totalItems * (totalItems - 1)) / 2;
  return (totalPairs - contam) / totalPairs;
}

export function computeItemEcv(lambdaG: number, specificLoadings: number[]): number {
  if (!Number.isFinite(lambdaG)) return Number.NaN;
  const g2 = lambdaG * lambdaG;
  let s2 = 0;
  for (const s of specificLoadings) {
    if (!Number.isFinite(s)) return Number.NaN;
    s2 += s * s;
  }
  const denom = g2 + s2;
  if (denom <= 0) return Number.NaN;
  return g2 / denom;
}

export function computeScaleEcv(generalLoadings: number[], specificLoadingsPerItem: number[][]): number {
  if (generalLoadings.length === 0 || generalLoadings.length !== specificLoadingsPerItem.length) {
    return Number.NaN;
  }
  let sumG2 = 0;
  let sumS2 = 0;
  for (let i = 0; i < generalLoadings.length; i++) {
    const g = generalLoadings[i] ?? Number.NaN;
    if (!Number.isFinite(g)) return Number.NaN;
    sumG2 += g * g;
    for (const s of specificLoadingsPerItem[i] ?? []) {
      if (!Number.isFinite(s)) return Number.NaN;
      sumS2 += s * s;
    }
  }
  const denom = sumG2 + sumS2;
  if (denom <= 0) return Number.NaN;
  return sumG2 / denom;
}

export function computeSpecificEcvSs(items: Array<{ g: number; s: number }>): number {
  if (items.length === 0) return Number.NaN;
  let sumG2 = 0;
  let sumS2 = 0;
  for (const it of items) {
    if (!Number.isFinite(it.g) || !Number.isFinite(it.s)) return Number.NaN;
    sumG2 += it.g * it.g;
    sumS2 += it.s * it.s;
  }
  const denom = sumG2 + sumS2;
  if (denom <= 0) return Number.NaN;
  return sumS2 / denom;
}

export function computeSpecificEcvSg(specificLoadings: number[], totalCommonVariance: number): number {
  if (specificLoadings.length === 0 || !Number.isFinite(totalCommonVariance) || totalCommonVariance <= 0) {
    return Number.NaN;
  }
  let sumS2 = 0;
  for (const s of specificLoadings) {
    if (!Number.isFinite(s)) return Number.NaN;
    sumS2 += s * s;
  }
  return sumS2 / totalCommonVariance;
}

export function computeHancockH(loadings: number[]): number {
  if (loadings.length === 0) return Number.NaN;
  let sumRatio = 0;
  for (const l of loadings) {
    if (!Number.isFinite(l) || Math.abs(l) >= 1) return Number.NaN;
    const l2 = l * l;
    sumRatio += l2 / (1 - l2);
  }
  if (sumRatio <= 0) return 0;
  return 1 / (1 + 1 / sumRatio);
}

export function computeBifactorOmega(
  generalLoadings: number[],
  specificColumns: number[][],
): { omega: number; omegaH: number; totalVariance: number } {
  const k = generalLoadings.length;
  if (k === 0) {
    return { omega: Number.NaN, omegaH: Number.NaN, totalVariance: Number.NaN };
  }
  let sumG = 0;
  let sumE = 0;
  for (let i = 0; i < k; i++) {
    const g = generalLoadings[i] ?? Number.NaN;
    if (!Number.isFinite(g)) {
      return { omega: Number.NaN, omegaH: Number.NaN, totalVariance: Number.NaN };
    }
    sumG += g;
    let h2 = g * g;
    for (const col of specificColumns) {
      const s = col[i] ?? 0;
      if (!Number.isFinite(s)) {
        return { omega: Number.NaN, omegaH: Number.NaN, totalVariance: Number.NaN };
      }
      h2 += s * s;
    }
    sumE += Math.max(0, 1 - h2);
  }
  const varG = sumG * sumG;
  let varS = 0;
  for (const col of specificColumns) {
    let sumS = 0;
    for (let i = 0; i < k; i++) {
      sumS += col[i] ?? 0;
    }
    varS += sumS * sumS;
  }
  const totalVariance = varG + varS + sumE;
  if (totalVariance <= 0) {
    return { omega: Number.NaN, omegaH: Number.NaN, totalVariance: Number.NaN };
  }
  return {
    omega: (varG + varS) / totalVariance,
    omegaH: varG / totalVariance,
    totalVariance,
  };
}

export function computeSubscaleOmega(
  items: Array<{ g: number; s: number }>,
): { omegaS: number; omegaHs: number } {
  if (items.length === 0) return { omegaS: Number.NaN, omegaHs: Number.NaN };
  let sumG = 0;
  let sumS = 0;
  let sumE = 0;
  for (const it of items) {
    if (!Number.isFinite(it.g) || !Number.isFinite(it.s)) {
      return { omegaS: Number.NaN, omegaHs: Number.NaN };
    }
    sumG += it.g;
    sumS += it.s;
    sumE += Math.max(0, 1 - it.g * it.g - it.s * it.s);
  }
  const varG = sumG * sumG;
  const varS = sumS * sumS;
  const total = varG + varS + sumE;
  if (total <= 0) return { omegaS: Number.NaN, omegaHs: Number.NaN };
  return {
    omegaS: (varG + varS) / total,
    omegaHs: varS / total,
  };
}

const GENERAL_HDR_RE =
  /^(?:g|gf|g[\s-]*factor|general(?:\s*(?:factor|dimension|construct|loading|loadings))?(?:\s*\([^)]*\))?|general\s+factor\s+[a-z0-9]+|global(?:\s*factor)?(?:\s*\([^)]*\))?|λ\s*_?\s*g(?:en(?:eral)?)?|p[\s-]*factor)(?:\s*\([^)]*\))?$/i;

const IECV_HDR_RE = /^(?:i[\s-]*ecv|item[\s-]*ecv|item[\s-]*level\s*ecv)(?:\s*\([^)]*\))?$/i;

const H2_HDR_RE = /^(?:h\s*2|h²|comm(?:unality|unalities|\.)?|r\s*2|r²)(?:\s*\([^)]*\))?$/i;

const NON_FACTOR_HDR_RE =
  /^(?:item(?:\s*(?:no|#|key|id|number|text|content|description|label|name|stem|wording))?s?|no\.?|#|indicator|subscale|sub-scale|scale|domain|dimension|theoretical\s*domain|target[\s-]*specific\s*factor|uni(?:dimensional)?(?:\s*(?:cfa|model|factor|loading))?|1[\s-]*factor|single[\s-]*factor|h\s*2|h²|comm(?:unality|unalities|\.)?|u\s*2|u²|uniq(?:ueness|uenesses|\.)?|err(?:or)?(?:\s*var(?:iance)?)?|res(?:idual)?(?:\s*var(?:iance)?)?|r\s*2|r²|r-?sq(?:uared)?|s\s+2|s²|λ\s*2|λ²|squared\s*loading|proportion\s*explained\s*variance|variance\s*explained|i[\s-]*ecv|item[\s-]*ecv|mean\s*i[\s-]*ecv|s[\s-]*ecv|ecv(?:[\s_-]*(?:ss|sg|g|s))?|puc|arpb|i[\s-]*arpb|rpb|se|s\.?e\.?|std\.?\s*err(?:or)?|t|z|p|p[\s-]*val(?:ue)?|mean|m|s\.d\.|skew(?:ness)?|kurt(?:osis)?|total|citc|item[\s-]*total|pc|α|alpha|ω|omega|h|fd|c|f|fmet|fcong|fmod|λ\s*1|b|β|est|estimate)$/i;

const FOOTER_ROW_RE =
  /^(?:ecv(?:[\s_-]*(?:ss|sg|g|s|new))?|explained\s*common\s*variance|puc|pcu|percent(?:age)?\s*of\s*uncontaminated|h(?:\s*index|\s*-?\s*index)?|construct\s*replicability|fd|factor\s*determinacy|ω(?:\s*_?\s*(?:h|hs|s|t|total))?|omega(?:\s*_?\s*(?:h|hs|s|t|total|hierarchical))?|relative\s*(?:ω|omega)|arpb|mean|sum|total|ss\s*loadings|proportion\s*var|cumulative\s*var|%\s*variance|eigenvalue|note[:.]?|interfactor\s*corr|factor\s*corr|fit\s*ind(?:ex|ices)|model\s*fit|ancillary\s*stat|statistical\s*ind(?:ex|ices)|χ\s*2|chi[\s-]*sq|srmr|rmsea|cfi|tli|aic|bic|ϕ|φ|θ\s*\d)/i;

const INDEX_TABLE_ROW_RE =
  /^(?:ecv|puc|pcu|omega|ω|relative\s*(?:ω|omega)|h\b|fd\b|arpb|alpha|α|cfi|tli|rmsea|srmr|aic|bic|χ\s*2|construct\s*replicability|factor\s*determinacy|explained\s*common\s*variance)/i;

const OBLIQUE_RE =
  /\boblique\b|correlated\s+(?:specific|group|sub|secondary|domain)\s+factors?|inter-?factor\s+correlations?\s+(?:between|among)\s+specific|bifactor\s+oblique|oblique\s+bifactor/i;

const ESEM_EFA_RE =
  /\b(?:b-?esem|bifactor[\s-]*esem|esem|exploratory\s+bifactor|exploratory\s+factor|schmid[\s-]*leiman|bi-?geomin|target\s+rotation|geomin|oblimin|promax|varimax|pattern\s+matrix)\b/i;

const SUPPRESSED_RE =
  /(?:loadings?\s*(?:<|below|less\s+than|under)\s*\.?\d|suppressed|omitted|only\s+(?:statistically\s+)?significant|non-?significant\s+loadings?\s+(?:were\s+)?(?:omitted|suppressed|blank|not\s+shown|fixed))/i;

const CORR_RESID_RE =
  /(?:correlated\s+(?:error|residual)s?|(?:error|residual)\s+(?:covariance|correlation)s?|freely\s+estimated\s+residual|modification\s+ind(?:ex|ices)|θ\s*\d+[.,]\d+)/i;

const UNSTD_RE =
  /\bunstandardized\b|\braw\s+loadings?\b|\birt\s+(?:slope|discrimination)\b|\bdiscrimination\s+parameter/i;

const PARTIAL_TABLE_RE =
  /\b(?:selected\s+items|example\s+items|sample\s+items|abbreviated|subset\s+of\s+items|top\s+\d+\s+items|highest\s+loading\s+items)\b/i;

const CATEGORICAL_OMEGA_RE =
  /\b(?:green\s*(?:&|and|-)\s*yang|categorical\s+omega|ordinal\s+omega|threshold-?aware|compRelSEM|semTools|polychoric\s+omega)\b/i;

const ORDINAL_ESTIMATOR_RE =
  /\b(?:wlsmv|dwls|ulsmv|polychoric|tetrachoric|diagonally\s+weighted\s+least\s+squares|weighted\s+least\s+squares?\s+means?\s+and\s+variance|unweighted\s+least\s+squares)\b/i;

const SENSITIVITY_PROSE_RE =
  /\b(?:controlling\s+for\s+these\s+items|excluding|removing|dropping|deleting|without\s+(?:these\s+)?items?|after\s+removing|after\s+deleting|after\s+excluding|reduced\s+(?:version|scale|model)|shortened|refined\s+model|sensitivity\s+analysis)\b/i;

function isFooterStopLabel(cell0: string): boolean {
  const c = cell0.trim();
  if (!c) return false;
  return FOOTER_ROW_RE.test(c);
}

function makeEmptyFooter(): FooterIndexValues {
  return {
    ecv: new Map(),
    ecvSs: new Map(),
    ecvSg: new Map(),
    puc: null,
    h: new Map(),
    omega: new Map(),
    omegaH: new Map(),
    excerpts: new Map(),
  };
}

function parseFooterRow(
  cells: string[],
  gCol: number,
  sCols: number[],
  footer: FooterIndexValues,
  rawLine: string,
): void {
  const lbl = (cells[0] ?? "").trim();
  if (!lbl) return;
  const cleanLbl = lbl
    .replace(/\\documentclass[\s\S]*?\\end\{document\}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const excerpt = rawLine
    .replace(/\\documentclass[\s\S]*?\\end\{document\}/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 190);
  const colIndices = [gCol, ...sCols];

  const storeByCols = (target: Map<number, NumVal>, tag: string) => {
    const allNumsInRow: Array<{ col: number; val: NumVal }> = [];
    for (let c = 1; c < cells.length; c++) {
      const n = parseLeadingNum(cells[c] ?? "");
      if (n) allNumsInRow.push({ col: c, val: n });
    }
    if (allNumsInRow.length === 1 && allNumsInRow[0]) {
      target.set(gCol, allNumsInRow[0].val);
      footer.excerpts.set(`${tag}:${gCol}`, excerpt);
      return;
    }
    for (const c of colIndices) {
      const n = parseLeadingNum(cells[c] ?? "");
      if (n) {
        target.set(c, n);
        footer.excerpts.set(`${tag}:${c}`, excerpt);
      }
    }
  };

  if (/^(?:puc|pcu|percent(?:age)?\s*of\s*uncontaminated)/i.test(cleanLbl)) {
    const firstNum = cells.slice(1).map((x) => parseLeadingNum(x)).find((x): x is NumVal => x !== null);
    if (firstNum) {
      footer.puc = firstNum;
      footer.excerpts.set("puc", excerpt);
    }
    return;
  }
  if (/^(?:ecv[\s_-]*ss|ecv\s*\(\s*ss\s*\))$/i.test(cleanLbl)) {
    storeByCols(footer.ecvSs, "ecvSs");
    return;
  }
  if (/^(?:ecv[\s_-]*(?:sg|new)|ecv\s*\(\s*sg\s*\))$/i.test(cleanLbl)) {
    storeByCols(footer.ecvSg, "ecvSg");
    return;
  }
  if (/^(?:ecv|explained\s*common\s*variance)(?:\s*\/?\s*ecv[\s_-]*(?:ss|sg))?(?:\s*\([^)]*\))?$/i.test(cleanLbl)) {
    storeByCols(footer.ecv, "ecv");
    return;
  }
  if (/^(?:h(?:\s*-?\s*index)?|construct\s*replicability(?:\s*\(\s*h\s*\))?)$/i.test(cleanLbl)) {
    storeByCols(footer.h, "h");
    return;
  }
  if (/(?:^|\b)(?:ω\s*_?\s*h(?:s)?|omega\s*_?\s*h(?:s)?|omega\s*hierarchical)(?:\s*(?:for\s+general\s+factor|and\s+subscales|\/\s*(?:ω|omega)\s*_?\s*h?s|\([^)]*\)))*/i.test(cleanLbl) && !/rel|prv|\/\s*ω\s*$/i.test(cleanLbl)) {
    storeByCols(footer.omegaH, "omegaH");
    return;
  }
  if (/^(?:ω|omega)(?:\s*(?:total|t|s|\(ω\)))?(?:\s*\/\s*(?:ω|omega)\s*(?:subscale|_?\s*s)(?:\s*\([^)]*\))?)?$/i.test(cleanLbl) && !/rel|prv|hier/i.test(cleanLbl)) {
    storeByCols(footer.omega, "omega");
  }
}

function buildTableObject(
  tableIdx: number,
  hdrRowIdx: number,
  endLine: number,
  captionLines: string,
  noteLines: string,
  tableCtx: string,
  mergedHdr: string[],
  gCol: number,
  sCols: number[],
  iecvCol: number,
  h2Col: number,
  items: LoadingItemRow[],
  footer: FooterIndexValues,
  suppressedCellFound: boolean,
): BifactorLoadingTable | null {
  if (items.length < 4) return null;

  let indexLikeRows = 0;
  for (const row of items) {
    if (INDEX_TABLE_ROW_RE.test(row.label.trim())) indexLikeRows++;
  }
  if (indexLikeRows >= 2 || indexLikeRows / items.length >= 0.35) return null;

  const colNonZeroCounts = sCols.map(() => 0);
  let multiSpecificRows = 0;
  let zeroSpecificRows = 0;
  let h2MismatchRows = 0;
  let h2CheckedRows = 0;

  for (const row of items) {
    let nz = 0;
    let sumS2 = 0;
    for (let idx = 0; idx < row.specifics.length; idx++) {
      const sv = row.specifics[idx];
      if (sv && Math.abs(sv.val) > 1e-6) {
        nz++;
        colNonZeroCounts[idx] = (colNonZeroCounts[idx] ?? 0) + 1;
        sumS2 += sv.val * sv.val;
      }
    }
    if (nz >= 2) multiSpecificRows++;
    if (nz === 0) zeroSpecificRows++;
    if (row.h2 && row.h2.val >= 0 && row.h2.val <= 1.05) {
      h2CheckedRows++;
      const expH2 = row.g.val * row.g.val + sumS2;
      if (Math.abs(row.h2.val - expH2) > 0.04) {
        h2MismatchRows++;
      }
    }
  }

  const activeGroupSizes = colNonZeroCounts.filter((cnt) => cnt >= 1);
  const isIndependentCluster = multiSpecificRows === 0 && activeGroupSizes.length >= 2;
  const hasCrossLoadings = multiSpecificRows > 0;
  const explicitBifactorCfa =
    /\bbifactor\s*cfa\b|\bconfirmatory\s*bifactor\b/i.test(tableCtx) &&
    !/\b(?:b-?esem|bifactor[\s-]*esem|exploratory\s+bifactor|schmid[\s-]*leiman)\b/i.test(tableCtx);
  const isEsemOrEfa = ESEM_EFA_RE.test(tableCtx) && !(isIndependentCluster && explicitBifactorCfa);
  const isOblique = OBLIQUE_RE.test(tableCtx);
  const hasSuppressed = suppressedCellFound || SUPPRESSED_RE.test(tableCtx);
  const hasCorrelatedResiduals = CORR_RESID_RE.test(tableCtx);
  const isPartialTable = PARTIAL_TABLE_RE.test(tableCtx);
  const isCategoricalEstimator =
    CATEGORICAL_OMEGA_RE.test(tableCtx) ||
    /\b(?:wlsmv|dwls|uls|ulsmv|polychoric|tetrachoric|categorical)\b/i.test(tableCtx);
  const hasCommunalityMismatch = h2CheckedRows >= 3 && h2MismatchRows / h2CheckedRows > 0.25;

  return {
    tableIdx,
    headerLine: hdrRowIdx,
    endLine,
    caption: captionLines.slice(-260),
    note: noteLines.slice(0, 320),
    gCol,
    sCols,
    sNames: sCols.map((c) => mergedHdr[c] ?? `S${c}`),
    iecvCol,
    h2Col,
    items,
    isIndependentCluster,
    hasCrossLoadings,
    isEsemOrEfa,
    isOblique,
    hasSuppressed,
    hasCorrelatedResiduals,
    isPartialTable,
    isCategoricalEstimator,
    hasCommunalityMismatch,
    groupSizes: activeGroupSizes,
    ungroupedCount: zeroSpecificRows,
    footer,
  };
}

function extractBifactorTables(norm: string): BifactorLoadingTable[] {
  const tables: BifactorLoadingTable[] = [];
  const lines = norm.split(/\r?\n/);

  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) {
      i++;
      continue;
    }

    let tableEnd = i;
    while (tableEnd + 1 < lines.length && (lines[tableEnd + 1] ?? "").includes("\t")) {
      tableEnd++;
    }
    if (tableEnd - i < 4) {
      i = tableEnd + 1;
      continue;
    }

    const captionLines = lines.slice(Math.max(0, i - 4), i).join(" ");
    const noteLines = lines.slice(tableEnd + 1, Math.min(lines.length, tableEnd + 5)).join(" ");
    const tableRawHeaderPreview = lines.slice(i, Math.min(tableEnd + 1, i + 3)).join(" ");
    const tableCtx = `${captionLines} ${tableRawHeaderPreview} ${noteLines}`;

    if (!/\bbifactor\b|\bbi-?factor\b|\bgeneral\s*factor\b|\bi-?ecv\b|\bitem-?ecv\b/i.test(tableCtx)) {
      i = tableEnd + 1;
      continue;
    }
    if (UNSTD_RE.test(tableCtx)) {
      i = tableEnd + 1;
      continue;
    }

    let hdrRowIdx = -1;
    let mergedHdr: string[] = [];
    let dataStart = -1;

    for (let h = i; h <= Math.min(tableEnd - 3, i + 2); h++) {
      const r1 = stripTrailingEmpty((lines[h] ?? "").split("\t").map((c) => c.trim()));
      const r2 = h + 1 <= tableEnd ? stripTrailingEmpty((lines[h + 1] ?? "").split("\t").map((c) => c.trim())) : [];
      const r2HasNums = r2.filter((c) => parseLeadingNum(c) !== null).length >= 2;
      const r1HasG = r1.some((c) => GENERAL_HDR_RE.test(c));
      const r2HasG = !r2HasNums && r2.some((c) => GENERAL_HDR_RE.test(c));

      if (r1HasG) {
        if (
          !r2HasNums &&
          r2.length >= 2 &&
          r2.some((c) => c.length > 0 && !parseLeadingNum(c)) &&
          r1.some((c, idx) => c === "" && (r2[idx] ?? "").length > 0)
        ) {
          const maxLen = Math.max(r1.length, r2.length);
          const r2IsSubMetric = r2.some((c) => /^(?:s\s+2|s²|se|std\.?\s*err|standardized\s+loading)/i.test(c));
          mergedHdr = Array.from({ length: maxLen }, (_, idx) => {
            const a = r1[idx] ?? "";
            const b = r2[idx] ?? "";
            if (r2IsSubMetric) {
              if (/^(?:s\s+2|s²|se|std\.?\s*err|p|t|z|h\s*2|h²)$/i.test(b)) return b;
              return a || b;
            }
            if (b && !a) return b;
            if (b && /^(?:bifactor|specific(?:\s*factors?)?|group(?:\s*factors?)?|factors?)$/i.test(a)) return b;
            return a || b;
          });
          hdrRowIdx = h;
          dataStart = h + 2;
        } else {
          mergedHdr = r1;
          hdrRowIdx = h;
          dataStart = h + 1;
        }
        break;
      } else if (r2HasG) {
        const maxLen = Math.max(r1.length, r2.length);
        mergedHdr = Array.from({ length: maxLen }, (_, idx) => {
          const a = r1[idx] ?? "";
          const b = r2[idx] ?? "";
          return b || a;
        });
        hdrRowIdx = h + 1;
        dataStart = h + 2;
        break;
      }
    }

    if (hdrRowIdx === -1 || dataStart > tableEnd) {
      i = tableEnd + 1;
      continue;
    }

    const gCols: number[] = [];
    for (let c = 0; c < mergedHdr.length; c++) {
      if (GENERAL_HDR_RE.test(mergedHdr[c] ?? "")) {
        gCols.push(c);
      }
    }

    if (gCols.length !== 1) {
      i = tableEnd + 1;
      continue;
    }
    const gCol = gCols[0] ?? -1;

    const hasMeanCol = mergedHdr.some((h) => /^(?:mean|m)$/i.test(h));
    const sCols: number[] = [];
    let iecvCol = -1;
    let h2Col = -1;

    for (let c = gCol + 1; c < mergedHdr.length; c++) {
      const colName = mergedHdr[c] ?? "";
      if (IECV_HDR_RE.test(colName)) {
        if (iecvCol === -1) iecvCol = c;
        continue;
      }
      if (H2_HDR_RE.test(colName)) {
        if (h2Col === -1) h2Col = c;
        continue;
      }
      if (iecvCol !== -1) break;
      if (!colName) continue;
      if (/^sd$/i.test(colName) && hasMeanCol) {
        if (sCols.length >= 2) break;
        continue;
      }
      if (NON_FACTOR_HDR_RE.test(colName)) {
        if (/^(?:s\s+2|s²|se|std\.?\s*err)$/i.test(colName)) continue;
        if (sCols.length >= 2) break;
        continue;
      }
      if (/^(?:mean\s*i-?ecv|proportion\s*explained|item\s*ecv|i-?ecv|i-?arpb|arpb|se\b|std\.?\s*err)/i.test(colName)) {
        if (sCols.length >= 2) break;
        continue;
      }
      sCols.push(c);
    }

    if (sCols.length < 2) {
      sCols.length = 0;
      for (let c = 0; c < gCol; c++) {
        const colName = mergedHdr[c] ?? "";
        if (!colName || NON_FACTOR_HDR_RE.test(colName)) continue;
        if (/^sd$/i.test(colName) && hasMeanCol) continue;
        if (/^(?:item|no\.?|#|scale|subscale|domain|description|content|text|uni|1-?factor)/i.test(colName)) continue;
        sCols.push(c);
      }
    }

    if (sCols.length < 2) {
      i = tableEnd + 1;
      continue;
    }

    const hasScaleCol = /^scale$/i.test(mergedHdr[0] ?? "");
    let firstScaleName = "";

    let items: LoadingItemRow[] = [];
    let footer = makeEmptyFooter();
    let inFooter = false;
    let unstdCount = 0;
    let suppressedCellFound = false;
    let parenSecondNumberLooksStd = 0;
    let panelStart = hdrRowIdx;

    const flushPanel = (panelEnd: number) => {
      if (unstdCount === 0 && parenSecondNumberLooksStd === 0 && items.length >= 4) {
        const built = buildTableObject(
          tables.length,
          panelStart,
          panelEnd,
          captionLines,
          noteLines,
          tableCtx,
          mergedHdr,
          gCol,
          sCols,
          iecvCol,
          h2Col,
          items,
          footer,
          suppressedCellFound,
        );
        if (built) tables.push(built);
      }
      items = [];
      footer = makeEmptyFooter();
      inFooter = false;
      unstdCount = 0;
      suppressedCellFound = false;
      parenSecondNumberLooksStd = 0;
    };

    for (let r = dataStart; r <= tableEnd; r++) {
      const rl = lines[r] ?? "";
      const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
      const c0 = cells[0] ?? "";

      if (hasScaleCol && c0 && !firstScaleName && items.length === 0) {
        firstScaleName = c0;
      }

      if (inFooter) {
        if (isFooterStopLabel(c0) || /^note[:.]?/i.test(c0)) {
          parseFooterRow(cells, gCol, sCols, footer, rl);
          continue;
        }
        const maybeG = parseLeadingNum(cells[gCol] ?? "");
        const maybeS = sCols.some((sc) => parseLeadingNum(cells[sc] ?? "") !== null);
        if (!maybeG && !maybeS) {
          if (items.length >= 4 && (footer.ecv.size > 0 || footer.puc !== null || footer.omega.size > 0 || footer.omegaH.size > 0 || footer.h.size > 0)) {
            flushPanel(r - 1);
            panelStart = r;
          }
          continue;
        }
        if (items.length >= 4 && (footer.ecv.size > 0 || footer.puc !== null || footer.omega.size > 0 || footer.omegaH.size > 0 || footer.h.size > 0)) {
          flushPanel(r - 1);
          panelStart = r;
        } else {
          continue;
        }
      }

      if (items.length >= 4 && isFooterStopLabel(c0)) {
        inFooter = true;
        parseFooterRow(cells, gCol, sCols, footer, rl);
        continue;
      }

      const rawG = cells[gCol] ?? "";
      if (/^(?:n\.?s\.?|< ?\.?\d)/i.test(rawG)) {
        suppressedCellFound = true;
      }
      let gNum = parseLeadingNum(rawG);

      const specifics: Array<NumVal | null> = [];
      let rowUnstd = false;
      let anySpecNum = false;
      for (const sc of sCols) {
        const rawS = cells[sc] ?? "";
        if (/^(?:n\.?s\.?|< ?\.?\d)/i.test(rawS)) {
          suppressedCellFound = true;
        }
        const sNum = parseLeadingNum(rawS);
        if (sNum) {
          if (Math.abs(sNum.val) > 1.05) {
            rowUnstd = true;
            unstdCount++;
            break;
          }
          anySpecNum = true;
        }
        specifics.push(sNum);
      }
      if (rowUnstd) continue;

      if (!gNum) {
        if (anySpecNum && (c0 || cells[1]) && /^[-–—]?$/.test(rawG)) {
          gNum = { val: 0, raw: "0", decimals: 2, halfUlp: 0, isPercent: false };
        } else {
          continue;
        }
      }

      if (hasScaleCol && firstScaleName && c0 && c0 !== firstScaleName && !anySpecNum && items.length >= 4) {
        break;
      }

      if (Math.abs(gNum.val) > 1.05) {
        unstdCount++;
        continue;
      }
      const parenM = rawG.match(/^(-?\d+(?:\.\d+)?)\s*\(\s*(-?\d?\.\d+)\s*\)$/);
      if (parenM && Math.abs(Number(parenM[1])) > 1.0) {
        parenSecondNumberLooksStd++;
      }

      const iecv = iecvCol !== -1 ? parseLeadingNum(cells[iecvCol] ?? "") : null;
      const h2 = h2Col !== -1 ? parseLeadingNum(cells[h2Col] ?? "") : null;
      const label =
        (hasScaleCol ? cells[2] || cells[1] || c0 : c0 || cells[1]) || `Item ${items.length + 1}`;
      items.push({
        rowIndex: r,
        label,
        g: gNum,
        specifics,
        iecv,
        h2,
        excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 190),
      });
    }

    flushPanel(tableEnd);
    i = tableEnd + 1;
  }

  return tables;
}

function extractStatedItemCount(ctx: string): number | null {
  const matches = [...ctx.matchAll(/\b(\d{1,3})[\s-]*items?\b/gi)];
  const counts = new Set<number>();
  for (const m of matches) {
    const n = Number(m[1]);
    if (n >= 4 && n <= 300) counts.add(n);
  }
  if (counts.size === 1) {
    return [...counts][0] ?? null;
  }
  return null;
}

function classifyCompanionCol(h: string): CompanionMetric["kind"] | null {
  const t = h.trim();
  if (/^(?:puc|percent(?:age)?\s*of\s*uncontaminated(?:\s*correlations)?)(?:\s*\([^)]*\))?(?:\s*\[[^\]]*\])?$/i.test(t)) {
    return "puc";
  }
  if (/^(?:ecv[\s_-]*ss|ecv\s*\(ss\))(?:\s*\[[^\]]*\])?$/i.test(t)) {
    return "ecv_ss";
  }
  if (/^(?:ecv[\s_-]*(?:sg|new)|ecv\s*\(sg\))(?:\s*\[[^\]]*\])?$/i.test(t)) {
    return "ecv_sg";
  }
  if (/^(?:ecv(?:\s*\(g(?:eneral)?\))?|ecv[\s_-]*g|explained\s*common\s*variance)(?:\s*\[[^\]]*\])?$/i.test(t)) {
    return "ecv";
  }
  if (/^(?:h(?:\s*-?\s*index)?|construct\s*replicability(?:\s*\(h\))?|hancock(?:\s*h)?)(?:\s*\[[^\]]*\])?$/i.test(t)) {
    return "h";
  }
  if (/^(?:ω\s*_?\s*hs|omega\s*_?\s*hs|omega\s*hierarchical\s*subscale)(?:\s*\([^)]*\))?(?:\s*\[[^\]]*\])?$/i.test(t)) {
    return "omega_hs";
  }
  if (/^(?:ω\s*_?\s*h|omega\s*_?\s*h|omega\s*hierarchical)(?:\s*\(g(?:eneral)?\))?(?:\s*\/?\s*(?:ω|omega)\s*_?\s*hs)?(?:\s*\[[^\]]*\])?$/i.test(t)) {
    return "omega_h";
  }
  if (/^(?:ω\s*_?\s*s|omega\s*_?\s*s|omega\s*subscale)(?:\s*\[[^\]]*\])?$/i.test(t)) {
    return "omega_s";
  }
  if (/^(?:ω|omega)(?:\s*(?:total|t|\(total\)|\(g\)))?(?:\s*\/?\s*(?:ω|omega)\s*_?\s*s)?(?:\s*\[[^\]]*\])?$/i.test(t) && !/rel|prv|hier/i.test(t)) {
    return "omega";
  }
  return null;
}

function extractCompanionMetrics(norm: string): CompanionMetric[] {
  const metrics: CompanionMetric[] = [];
  const lines = norm.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = stripTrailingEmpty(line.split("\t").map((c) => c.trim()));
    if (hdr.length < 2) continue;

    const colKinds: Array<{ col: number; kind: CompanionMetric["kind"]; isPct: boolean }> = [];
    for (let c = 0; c < hdr.length; c++) {
      const k = classifyCompanionCol(hdr[c] ?? "");
      if (k) colKinds.push({ col: c, kind: k, isPct: /%|percent/i.test(hdr[c] ?? "") });
    }

    if (colKinds.length >= 2) {
      const ctx = lines.slice(Math.max(0, i - 3), Math.min(lines.length, i + 12)).join(" ");
      if (!/bifactor|ecv|puc|omega\s*hierarchical|ω\s*_?\s*h/i.test(ctx)) continue;
      for (let r = i + 1; r < Math.min(lines.length, i + 40); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = stripTrailingEmpty(rl.split("\t").map((c) => c.trim()));
        const rowLbl = cells[0] ?? "";
        if (!rowLbl || /cut-?off|threshold|criterion|recommended|benchmark|note/i.test(rowLbl)) continue;
        const rowCtx = `${ctx} ${rl}`;
        const isGen =
          /^(?:general(?:\s*factor)?|g|global|total(?:\s*scale)?|full\s*scale|overall|bifactor(?:\s*(?:cfa|model))?|orthogonal|mlr|ml|wlsmv|sample|study)/i.test(
            rowLbl,
          ) || !/^(?:s\d|f\d|specific|group|subscale)/i.test(rowLbl);
        const rowIsExplicitGeneral = /^(?:general(?:\s*factor)?|g|global(?:\s*factor)?|total(?:\s*scale)?|overall|bifactor(?:\s*(?:cfa|model))?|orthogonal)$/i.test(rowLbl);
        for (const ck of colKinds) {
          const n = parseLeadingNum(cells[ck.col] ?? "");
          if (!n) continue;
          const isGeneralMetric =
            ck.kind === "puc" ||
            rowIsExplicitGeneral ||
            (isGen && (ck.kind === "ecv" || ck.kind === "omega" || ck.kind === "omega_h" || ck.kind === "h") && r === i + 1);
          metrics.push({
            kind: ck.kind,
            factorLabel: rowLbl,
            isGeneral: isGeneralMetric,
            val: n,
            excerpt: rl.replace(/\s+/g, " ").trim().slice(0, 190),
            context: rowCtx,
            source: "table",
            statedItemCount: extractStatedItemCount(`${rowLbl} ${lines.slice(Math.max(0, i - 3), i + 1).join(" ")}`),
            isObliqueOrEsem: OBLIQUE_RE.test(rowCtx) || ESEM_EFA_RE.test(rowCtx),
            isCategoricalOmega: CATEGORICAL_OMEGA_RE.test(rowCtx),
          });
        }
      }
      continue;
    }

    const rowKind = classifyCompanionCol(hdr[0] ?? "");
    if (rowKind && hdr.length >= 2) {
      let colHdrs: string[] = [];
      for (let h = i - 1; h >= Math.max(0, i - 10); h--) {
        const hl = lines[h] ?? "";
        if (!hl.includes("\t")) break;
        const hc = stripTrailingEmpty(hl.split("\t").map((c) => c.trim()));
        if (hc.length >= 2 && hc.slice(1).some((x) => /[a-z]/i.test(x) && !parseLeadingNum(x))) {
          colHdrs = hc;
          break;
        }
      }
      const ctx = lines.slice(Math.max(0, i - 6), Math.min(lines.length, i + 6)).join(" ");
      if (!/bifactor|ecv|puc|omega\s*hierarchical|ω\s*_?\s*h/i.test(ctx)) continue;
      const skipColRe =
        /\b(?:diff(?:erence)?|delta|change|bias|se|sd|p[- ]?val|threshold|cut[- ]?off|criterion|benchmark|recommended|target|min|max|note)\b|[Δ∆△]/i;
      for (let c = 1; c < hdr.length; c++) {
        const ch = colHdrs[c] ?? "";
        if (ch && skipColRe.test(ch)) continue;
        const n = parseLeadingNum(hdr[c] ?? "");
        if (!n) continue;
        const isGen =
          rowKind === "puc" ||
          /^(?:general(?:\s*factor)?|g|global|total|overall|bifactor(?:\s*cfa)?|full\s*scale|value|estimate|index)$/i.test(ch) ||
          (c === 1 && !ch);
        metrics.push({
          kind: rowKind,
          factorLabel: ch || `Col ${c}`,
          isGeneral: isGen,
          val: n,
          excerpt: line.replace(/\s+/g, " ").trim().slice(0, 190),
          context: `${ctx} ${ch}`,
          source: "table",
          statedItemCount: extractStatedItemCount(`${ch} ${ctx}`),
          isObliqueOrEsem: OBLIQUE_RE.test(`${ctx} ${ch}`) || ESEM_EFA_RE.test(`${ctx} ${ch}`),
          isCategoricalOmega: CATEGORICAL_OMEGA_RE.test(`${ctx} ${ch}`),
        });
      }
    }
  }

  const prosePatterns: Array<{ kind: CompanionMetric["kind"]; re: RegExp }> = [
    {
      kind: "puc",
      re: /\b(?:PUC|percent(?:age)?\s+of\s+uncontaminated\s+correlations(?:\s*\(PUC\))?)\s*(?:=|was|of|:)\s*(\d?\.\d+|\d{2}(?:\.\d+)?\s*%)/gi,
    },
    {
      kind: "ecv",
      re: /\b(?:general[\s-]*(?:factor\s+)?ECV|ECV\s*(?:for\s+the\s+general\s+factor|of\s+the\s+general\s+factor|_?G)?)\s*(?:=|was|of|:)\s*(\d?\.\d+|\d{2}(?:\.\d+)?\s*%)/gi,
    },
    {
      kind: "h",
      re: /\b(?:Hancock(?:'s)?\s+H|construct\s+replicability(?:\s*\(H\))?|H[\s-]*index(?:\s+for\s+the\s+general\s+factor)?)\s*(?:=|was|of|:)\s*(\d?\.\d+)/gi,
    },
    {
      kind: "omega_h",
      re: /(?:^|[\s(,;:])(?:ω\s*_?\s*h|omega\s*_?\s*h|omega\s+hierarchical(?:\s*\(ω\s*_?\s*h\))?)\s*(?:=|was|of|:)\s*(\d?\.\d+)/gi,
    },
    {
      kind: "omega",
      re: /(?:^|[\s(,;:])(?:ω\s*_?\s*t(?:otal)?|omega\s+total|total\s+omega)\s*(?:=|was|of|:)\s*(\d?\.\d+)/gi,
    },
  ];

  const sentences = norm.split(/(?<=[.!?])\s+|\n+/);
  for (const sent of sentences) {
    if (sent.length > 500 || sent.includes("\t")) continue;
    if (!/bifactor|ecv|puc|omega|ω|hancock|replicability/i.test(sent)) continue;
    if (
      /\b(?:cutoff|cut-?off|threshold|criterion|criteria|recommended|rule\s+of\s+thumb|suggested|should\s+be|exceeding|greater\s+than|above|below|when\s+PUC|if\s+PUC|values?\s*(?:>|≥|<|≤)|range[ds]?\s+from)\b/i.test(
        sent,
      )
    ) {
      continue;
    }
    if (SENSITIVITY_PROSE_RE.test(sent)) continue;
    for (const pat of prosePatterns) {
      for (const m of sent.matchAll(pat.re)) {
        const val = parseStrictNum(m[1] ?? "");
        if (!val) continue;
        const pre = sent.slice(Math.max(0, (m.index ?? 0) - 25), m.index ?? 0);
        if (/[<>≤≥]\s*$/.test(pre)) continue;
        if (pat.kind === "ecv" && /I-?ECV|item[\s-]*ecv|specific|subscale|S\d/i.test(pre)) continue;
        metrics.push({
          kind: pat.kind,
          factorLabel: "General",
          isGeneral: true,
          val,
          excerpt: sent.trim().slice(0, 190),
          context: sent,
          source: "prose",
          statedItemCount: extractStatedItemCount(sent),
          isObliqueOrEsem: OBLIQUE_RE.test(sent) || ESEM_EFA_RE.test(sent),
          isCategoricalOmega: CATEGORICAL_OMEGA_RE.test(sent),
        });
      }
    }
  }

  return metrics;
}

function canBindCompanionToSingleTable(
  tables: BifactorLoadingTable[],
  table: BifactorLoadingTable,
  metric: CompanionMetric,
  normText: string,
): boolean {
  if (tables.length !== 1) return false;
  if (table.isPartialTable) return false;
  if (metric.statedItemCount !== null && metric.statedItemCount !== table.items.length) {
    return false;
  }
  const distinctItemCounts = new Set<number>();
  for (const m of normText.matchAll(/\b(\d{1,3})[\s-]*item\s+(?:version|form|scale|short|brief|original|bifactor)/gi)) {
    const n = Number(m[1]);
    if (n >= 4 && n <= 200) distinctItemCounts.add(n);
  }
  if (distinctItemCounts.size >= 2 && metric.statedItemCount === null) {
    return false;
  }
  if (metric.isObliqueOrEsem) return false;
  return true;
}

function matchSpecificFactorIndex(factorLabel: string, sNames: string[]): number {
  const normLbl = factorLabel.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (!normLbl || /^(?:general|g|total|overall|bifactor)$/.test(normLbl)) return -1;
  let matched = -1;
  for (let idx = 0; idx < sNames.length; idx++) {
    const sn = (sNames[idx] ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (!sn) continue;
    if (sn === normLbl || sn.includes(normLbl) || normLbl.includes(sn)) {
      if (matched !== -1) return -1;
      matched = idx;
    }
  }
  return matched;
}

function hasCompetingBifactorModels(norm: string): boolean {
  const modelMentions = new Set<string>();
  for (const m of norm.matchAll(/\b(bifactor[\s-]*esem|bifactor[\s-]*s-?1|incomplete\s+bifactor|oblique\s+bifactor|schmid[\s-]*leiman)\b/gi)) {
    modelMentions.add((m[1] ?? "").toLowerCase().replace(/\s+/g, " "));
  }
  return modelMentions.size >= 2;
}

export function scanBifactorPuc(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/\bPUC\b|\bPCU\b|uncontaminated\s+correlations/i.test(norm)) return findings;

  const tables = extractBifactorTables(norm);
  const companions = extractCompanionMetrics(norm).filter((m) => m.kind === "puc");
  const multiModelDoc = hasCompetingBifactorModels(norm);

  const checkPucValue = (
    totalItems: number,
    groupSizes: number[],
    ungrouped: number,
    repNum: NumVal,
    excerpt: string,
    ctxLabel: string,
  ): void => {
    const normRep = normalizeProportion(repNum);
    if (!normRep || normRep.val <= 0 || normRep.val >= 1) return;
    const exact = computeBifactorPuc(totalItems, groupSizes);
    if (!Number.isFinite(exact)) return;

    const tol = Math.max(normRep.halfUlp, 0.005) + 0.025;
    if (Math.abs(normRep.val - exact) <= tol) return;

    if (ungrouped >= 2) {
      const altWithRef = computeBifactorPuc(totalItems, [...groupSizes, ungrouped]);
      if (Number.isFinite(altWithRef) && Math.abs(normRep.val - altWithRef) <= tol) return;
    }

    const key = `puc:${ctxLabel}:${totalItems}:${groupSizes.join(",")}:${repNum.raw}`;
    if (seen.has(key)) return;
    seen.add(key);

    const diff = Math.abs(normRep.val - exact);
    const totalPairs = (totalItems * (totalItems - 1)) / 2;
    const contamPairs = groupSizes.reduce((acc, k) => acc + (k * (k - 1)) / 2, 0);
    findings.push({
      id: `psych-bifactor-puc-${findings.length + 1}`,
      detector: "psych_bifactor_puc",
      label: `Bifactor PUC contradicts item-partition combinatorics (${ctxLabel})`,
      severity: diff > 0.05 ? "CRITICAL" : "HIGH",
      excerpt: excerpt.slice(0, 190),
      reported: `PUC = ${repNum.raw}${normRep.isPct ? "%" : ""} (K = ${totalItems}, group sizes = [${groupSizes.join(", ")}]${ungrouped > 0 ? `, ${ungrouped} ungrouped` : ""})`,
      computed: `PUC = (${totalPairs} − ${contamPairs}) / ${totalPairs} = ${exact.toFixed(3)}`,
      explanation: `By Reise et al. (2013) and Rodriguez et al. (2016), PUC is a purely combinatorial function of item counts: for K = ${totalItems} items across group sizes [${groupSizes.join(", ")}], exact PUC = (${totalPairs} − ${contamPairs}) / ${totalPairs} = ${exact.toFixed(3)}, contradicting reported ${repNum.raw}${normRep.isPct ? "%" : ""}.`,
      assumption:
        "Applies to orthogonal independent-cluster bifactor partitions where PUC = [K(K−1)/2 − Σ k_s(k_s−1)/2] / [K(K−1)/2] on the same item set.",
    });
  };

  for (const tbl of tables) {
    if (!tbl.isIndependentCluster || tbl.isPartialTable || tbl.isEsemOrEfa) continue;
    const K = tbl.items.length;
    const validGroups = tbl.groupSizes.filter((k) => k >= 1);
    if (validGroups.length < 2) continue;

    if (tbl.footer.puc) {
      checkPucValue(
        K,
        validGroups,
        tbl.ungroupedCount,
        tbl.footer.puc,
        tbl.footer.excerpts.get("puc") ?? tbl.caption,
        `Table (${K} items)`,
      );
      continue;
    }

    if (!multiModelDoc && tables.length === 1) {
      for (const cm of companions) {
        if (!canBindCompanionToSingleTable(tables, tbl, cm, norm)) continue;
        checkPucValue(
          K,
          validGroups,
          tbl.ungroupedCount,
          cm.val,
          cm.excerpt,
          `${cm.source === "table" ? cm.factorLabel : "Prose"} (${K} items)`,
        );
      }
    }
  }

  const wordNum: Record<string, number> = {
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
  };
  const parseSmallInt = (s: string): number | null => {
    const low = s.trim().toLowerCase();
    if (wordNum[low] !== undefined) return wordNum[low];
    const n = Number(low);
    return Number.isInteger(n) && n >= 2 && n <= 30 ? n : null;
  };

  const blocks = norm.split(/\n{1,2}/);
  for (const block of blocks) {
    if (block.length > 900 || !/\bPUC\b/i.test(block)) continue;
    if (/\b(?:cutoff|cut-?off|threshold|criterion|criteria|recommended|when\s+PUC|if\s+PUC|for\s+example|e\.g\.)\b/i.test(block)) {
      continue;
    }
    if (SENSITIVITY_PROSE_RE.test(block)) continue;
    const pucMatches = [
      ...block.matchAll(/\bPUC\s*(?:=|was|of|:)\s*(\d?\.\d+|\d{2}(?:\.\d+)?\s*%)/gi),
    ];
    if (pucMatches.length !== 1) continue;
    const pucNum = parseStrictNum(pucMatches[0]?.[1] ?? "");
    if (!pucNum) continue;

    const eqM = block.match(
      /\b(\d{1,3})[\s-]*items?\b[^.\n]{0,90}?\b(two|three|four|five|six|seven|eight|nine|ten|\d{1,2})\s+(?:specific|group|subscale|domain)?\s*(?:factors?|subscales?|dimensions?)\s+(?:of|with)\s+(\d{1,2})\s+items?\s+each\b/i,
    );
    if (eqM?.[1] && eqM[2] && eqM[3]) {
      const K = Number(eqM[1]);
      const m = parseSmallInt(eqM[2]);
      const kEach = Number(eqM[3]);
      if (m && Number.isInteger(K) && Number.isInteger(kEach) && m * kEach === K) {
        checkPucValue(K, Array.from({ length: m }, () => kEach), 0, pucNum, block.trim(), `Prose (${K} items)`);
        continue;
      }
    }

    const listM = block.match(
      /\b(\d{1,3})[\s-]*items?\b[^.\n]{0,110}?\b(?:group|specific|subscale)\s+(?:factors?|sizes?)\s*(?:of|with|:|\()\s*(\d{1,2}(?:\s*,\s*\d{1,2})+(?:\s*,?\s*(?:and|&)\s*\d{1,2})?)\s*(?:items?)?/i,
    );
    if (listM?.[1] && listM[2]) {
      const K = Number(listM[1]);
      const sizes = listM[2]
        .split(/[\s,]+|and|&/i)
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isInteger(n) && n >= 1);
      const sumS = sizes.reduce((a, b) => a + b, 0);
      if (sizes.length >= 2 && sumS <= K && sumS >= K - 5) {
        checkPucValue(K, sizes, K - sumS, pucNum, block.trim(), `Prose (${K} items)`);
      }
    }
  }

  return findings;
}

export function scanBifactorEcvReplay(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/\b(?:ECV|I-?ECV|item[\s-]*ecv|explained\s+common\s+variance)\b/i.test(norm)) {
    return findings;
  }

  const tables = extractBifactorTables(norm);
  const companions = extractCompanionMetrics(norm).filter(
    (m) => m.kind === "ecv" || m.kind === "ecv_ss" || m.kind === "ecv_sg",
  );
  const multiModelDoc = hasCompetingBifactorModels(norm);

  for (const tbl of tables) {
    if (tbl.isOblique) continue;

    if (tbl.iecvCol !== -1) {
      const rowMismatches: Array<{
        row: LoadingItemRow;
        rep: { val: number; halfUlp: number; isPct: boolean };
        cmp: number;
        lo: number;
        hi: number;
        diff: number;
      }> = [];

      const hasBlankSpecificCells = tbl.items.some((r) => r.specifics.some((s) => s === null));
      const mayHaveOmittedCross = tbl.isEsemOrEfa || tbl.hasSuppressed;

      for (const row of tbl.items) {
        if (!row.iecv) continue;
        const rep = normalizeProportion(row.iecv);
        if (!rep) continue;

        const gAbs = Math.abs(row.g.val);
        const gLo = Math.max(0, gAbs - row.g.halfUlp);
        const gHi = gAbs + row.g.halfUlp;

        let s2Mid = 0;
        let s2Lo = 0;
        let s2Hi = 0;
        for (const sv of row.specifics) {
          if (!sv) continue;
          const sAbs = Math.abs(sv.val);
          const sl = Math.max(0, sAbs - sv.halfUlp);
          const sh = sAbs + sv.halfUlp;
          s2Mid += sAbs * sAbs;
          s2Lo += sl * sl;
          s2Hi += sh * sh;
        }

        const denom = gAbs * gAbs + s2Mid;
        if (denom < 0.04) continue;

        const cmp = (gAbs * gAbs) / denom;
        const lo = gLo * gLo + s2Hi > 0 ? (gLo * gLo) / (gLo * gLo + s2Hi) : 0;
        const hi = gHi * gHi + s2Lo > 0 ? (gHi * gHi) / (gHi * gHi + s2Lo) : 1;

        const tooHigh = rep.val - rep.halfUlp > hi + 0.03;
        const tooLow = rep.val + rep.halfUlp < lo - 0.03;

        if (mayHaveOmittedCross && hasBlankSpecificCells) {
          if (tooHigh) {
            rowMismatches.push({ row, rep, cmp, lo, hi, diff: Math.abs(rep.val - cmp) });
          }
        } else if (tooHigh || tooLow) {
          rowMismatches.push({ row, rep, cmp, lo, hi, diff: Math.abs(rep.val - cmp) });
        }
      }

      rowMismatches.sort((a, b) => b.diff - a.diff);
      const top = rowMismatches.slice(0, 3);
      for (const mm of top) {
        const key = `iecv:${tbl.tableIdx}:${mm.row.label}:${mm.row.iecv?.raw}:${mm.cmp.toFixed(3)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const sStr = mm.row.specifics
          .filter((x): x is NumVal => x !== null && Math.abs(x.val) > 1e-6)
          .map((x) => x.raw)
          .join(", ");
        const extraNote =
          rowMismatches.length > 3 ? ` (${rowMismatches.length} mismatched I-ECV rows in table)` : "";
        findings.push({
          id: `psych-bifactor-iecv-${findings.length + 1}`,
          detector: "psych_bifactor_ecv_replay",
          label: `Item I-ECV contradicts printed bifactor loadings (${mm.row.label})${extraNote}`,
          severity: mm.diff > 0.08 ? "CRITICAL" : "HIGH",
          excerpt: mm.row.excerpt,
          reported: `λ_G = ${mm.row.g.raw}, λ_S = [${sStr || "0"}], I-ECV = ${mm.row.iecv?.raw}${mm.rep.isPct ? "%" : ""}`,
          computed: `I-ECV = λ_G² / (λ_G² + Σλ_S²) = ${mm.cmp.toFixed(3)} (rounding interval [${mm.lo.toFixed(3)}, ${mm.hi.toFixed(3)}])`,
          explanation: `From the same row's standardized loadings (λ_G = ${mm.row.g.raw}, λ_S = [${sStr || "0"}]), exact I-ECV = ${mm.cmp.toFixed(3)}, outside rounding bounds of printed ${mm.row.iecv?.raw}${mm.rep.isPct ? "%" : ""}.`,
          assumption:
            "Applies to orthogonal bifactor standardized loadings in the same table row without suppressed nonzero cross-loadings.",
        });
      }
    }

    if (tbl.isPartialTable || tbl.hasSuppressed || tbl.hasCommunalityMismatch || tbl.isEsemOrEfa) continue;
    const hasCompleteLoadings =
      tbl.isIndependentCluster ||
      tbl.items.every((r) => r.specifics.every((s) => s !== null));
    if (!hasCompleteLoadings) continue;

    let sumG2 = 0;
    let sumG2Lo = 0;
    let sumG2Hi = 0;
    let sumS2 = 0;
    let sumS2Lo = 0;
    let sumS2Hi = 0;

    const perSpec = tbl.sCols.map(() => ({
      s2: 0,
      s2Lo: 0,
      s2Hi: 0,
      g2Sub: 0,
      g2SubLo: 0,
      g2SubHi: 0,
      count: 0,
    }));

    for (const row of tbl.items) {
      const gAbs = Math.abs(row.g.val);
      const gLo = Math.max(0, gAbs - row.g.halfUlp);
      const gHi = gAbs + row.g.halfUlp;
      sumG2 += gAbs * gAbs;
      sumG2Lo += gLo * gLo;
      sumG2Hi += gHi * gHi;

      for (let idx = 0; idx < row.specifics.length; idx++) {
        const sv = row.specifics[idx];
        if (!sv || Math.abs(sv.val) <= 1e-6) continue;
        const sAbs = Math.abs(sv.val);
        const sLo = Math.max(0, sAbs - sv.halfUlp);
        const sHi = sAbs + sv.halfUlp;
        sumS2 += sAbs * sAbs;
        sumS2Lo += sLo * sLo;
        sumS2Hi += sHi * sHi;
        const ps = perSpec[idx];
        if (ps) {
          ps.s2 += sAbs * sAbs;
          ps.s2Lo += sLo * sLo;
          ps.s2Hi += sHi * sHi;
          ps.g2Sub += gAbs * gAbs;
          ps.g2SubLo += gLo * gLo;
          ps.g2SubHi += gHi * gHi;
          ps.count++;
        }
      }
    }

    const totalCommon = sumG2 + sumS2;
    if (totalCommon < 0.25) continue;
    const ecvMid = sumG2 / totalCommon;
    const ecvLo = sumG2Lo / (sumG2Lo + sumS2Hi);
    const ecvHi = sumG2Hi / (sumG2Hi + sumS2Lo);

    const checkGeneralEcv = (repNum: NumVal, excerpt: string, ctxLabel: string) => {
      const rep = normalizeProportion(repNum);
      if (!rep) return;
      if (rep.val + rep.halfUlp >= ecvLo - 0.03 && rep.val - rep.halfUlp <= ecvHi + 0.03) return;
      const key = `ecv-g:${tbl.tableIdx}:${ctxLabel}:${repNum.raw}`;
      if (seen.has(key)) return;
      seen.add(key);
      const diff = Math.abs(rep.val - ecvMid);
      findings.push({
        id: `psych-bifactor-ecv-${findings.length + 1}`,
        detector: "psych_bifactor_ecv_replay",
        label: `Scale ECV contradicts printed bifactor loading matrix (${ctxLabel})`,
        severity: diff > 0.08 ? "CRITICAL" : "HIGH",
        excerpt: excerpt.slice(0, 190),
        reported: `ECV = ${repNum.raw}${rep.isPct ? "%" : ""} (${tbl.items.length} items)`,
        computed: `ECV = Σλ_G² / (Σλ_G² + Σλ_S²) = ${sumG2.toFixed(3)} / ${totalCommon.toFixed(3)} = ${ecvMid.toFixed(3)} (interval [${ecvLo.toFixed(3)}, ${ecvHi.toFixed(3)}])`,
        explanation: `Replaying ECV directly from the ${tbl.items.length} standardized loadings yields ECV = ${ecvMid.toFixed(3)}, contradicting reported ECV = ${repNum.raw}${rep.isPct ? "%" : ""}.`,
        assumption:
          "Applies to complete orthogonal bifactor standardized loading tables without omitted cross-loadings.",
      });
    };

    const checkSpecificEcv = (
      specIdx: number,
      kind: "ecv" | "ecv_ss" | "ecv_sg",
      repNum: NumVal,
      excerpt: string,
      ctxLabel: string,
    ) => {
      const ps = perSpec[specIdx];
      if (!ps || ps.count < 2 || ps.g2Sub + ps.s2 < 0.1) return;
      const rep = normalizeProportion(repNum);
      if (!rep) return;
      const ssMid = ps.s2 / (ps.g2Sub + ps.s2);
      const ssLo = ps.s2Lo / (ps.g2SubHi + ps.s2Lo);
      const ssHi = ps.s2Hi / (ps.g2SubLo + ps.s2Hi);
      const sgMid = ps.s2 / totalCommon;
      const sgLo = ps.s2Lo / (sumG2Hi + sumS2Hi);
      const sgHi = ps.s2Hi / Math.max(0.05, sumG2Lo + sumS2Lo);
      const gsLo = 1 - ssHi;
      const gsHi = 1 - ssLo;

      const fitsSs = rep.val + rep.halfUlp >= ssLo - 0.03 && rep.val - rep.halfUlp <= ssHi + 0.03;
      const fitsSg = rep.val + rep.halfUlp >= sgLo - 0.03 && rep.val - rep.halfUlp <= sgHi + 0.03;
      const fitsGs = rep.val + rep.halfUlp >= gsLo - 0.03 && rep.val - rep.halfUlp <= gsHi + 0.03;

      if (kind === "ecv_ss" && fitsSs) return;
      if (kind === "ecv_sg" && fitsSg) return;
      if (kind === "ecv" && (fitsSs || fitsSg || fitsGs)) return;

      const key = `ecv-s:${tbl.tableIdx}:${specIdx}:${kind}:${repNum.raw}`;
      if (seen.has(key)) return;
      seen.add(key);
      const targetMid = kind === "ecv_ss" ? ssMid : kind === "ecv_sg" ? sgMid : Math.abs(rep.val - ssMid) < Math.abs(rep.val - sgMid) ? ssMid : sgMid;
      findings.push({
        id: `psych-bifactor-ecv-s-${findings.length + 1}`,
        detector: "psych_bifactor_ecv_replay",
        label: `Specific-factor ECV contradicts bifactor loadings (${ctxLabel})`,
        severity: Math.abs(rep.val - targetMid) > 0.08 ? "CRITICAL" : "HIGH",
        excerpt: excerpt.slice(0, 190),
        reported: `${kind.toUpperCase()} (${ctxLabel}) = ${repNum.raw}${rep.isPct ? "%" : ""}`,
        computed: `ECV_SS = ${ssMid.toFixed(3)}, ECV_SG = ${sgMid.toFixed(3)}`,
        explanation: `From the printed loadings for ${ctxLabel}, specific-factor ECV_SS = ${ssMid.toFixed(3)} and ECV_SG = ${sgMid.toFixed(3)}, contradicting reported ${repNum.raw}${rep.isPct ? "%" : ""}.`,
        assumption:
          "Applies to complete orthogonal bifactor standardized loadings on the matched specific factor.",
      });
    };

    const footerGenEcv = tbl.footer.ecv.get(tbl.gCol);
    if (footerGenEcv) {
      checkGeneralEcv(footerGenEcv, tbl.footer.excerpts.get(`ecv:${tbl.gCol}`) ?? tbl.caption, "Table footer");
    }
    for (let idx = 0; idx < tbl.sCols.length; idx++) {
      const col = tbl.sCols[idx] ?? -1;
      const sn = tbl.sNames[idx] ?? `S${idx + 1}`;
      const fSs = tbl.footer.ecvSs.get(col);
      if (fSs) checkSpecificEcv(idx, "ecv_ss", fSs, tbl.footer.excerpts.get(`ecvSs:${col}`) ?? tbl.caption, sn);
      const fSg = tbl.footer.ecvSg.get(col);
      if (fSg) checkSpecificEcv(idx, "ecv_sg", fSg, tbl.footer.excerpts.get(`ecvSg:${col}`) ?? tbl.caption, sn);
      const fGen = tbl.footer.ecv.get(col);
      if (fGen) checkSpecificEcv(idx, "ecv", fGen, tbl.footer.excerpts.get(`ecv:${col}`) ?? tbl.caption, sn);
    }

    if (!footerGenEcv && !multiModelDoc && tables.length === 1) {
      for (const cm of companions) {
        if (!canBindCompanionToSingleTable(tables, tbl, cm, norm)) continue;
        if (cm.isGeneral && cm.kind === "ecv") {
          checkGeneralEcv(cm.val, cm.excerpt, cm.source === "table" ? cm.factorLabel : "Prose");
        } else if (!cm.isGeneral) {
          const sIdx = matchSpecificFactorIndex(cm.factorLabel, tbl.sNames);
          if (sIdx !== -1 && (cm.kind === "ecv" || cm.kind === "ecv_ss" || cm.kind === "ecv_sg")) {
            checkSpecificEcv(sIdx, cm.kind, cm.val, cm.excerpt, cm.factorLabel);
          }
        }
      }
    }
  }

  return findings;
}

export function scanHancockHReplay(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/\bbifactor\b|construct\s+replicability|\bhancock\b|\bECV\b|\bPUC\b/i.test(norm)) {
    return findings;
  }

  const tables = extractBifactorTables(norm);
  const companions = extractCompanionMetrics(norm).filter((m) => m.kind === "h");
  const multiModelDoc = hasCompetingBifactorModels(norm);

  const checkFactorH = (
    loadings: NumVal[],
    repNum: NumVal,
    excerpt: string,
    ctxLabel: string,
    tableIdx: number,
  ) => {
    if (loadings.length < 2) return;
    const rep = normalizeProportion(repNum);
    if (!rep) return;

    let sumMid = 0;
    let sumLo = 0;
    let sumHi = 0;
    for (const l of loadings) {
      const a = Math.abs(l.val);
      const lo = Math.max(0, a - l.halfUlp);
      const hi = a + l.halfUlp;
      if (hi >= 0.985) return;
      sumMid += (a * a) / (1 - a * a);
      sumLo += (lo * lo) / (1 - lo * lo);
      sumHi += (hi * hi) / (1 - hi * hi);
    }

    const hMid = sumMid > 0 ? sumMid / (1 + sumMid) : 0;
    const hLo = sumLo > 0 ? sumLo / (1 + sumLo) : 0;
    const hHi = sumHi > 0 ? sumHi / (1 + sumHi) : 0;

    if (rep.val + rep.halfUlp >= hLo - 0.03 && rep.val - rep.halfUlp <= hHi + 0.03) return;

    const key = `hancock-h:${tableIdx}:${ctxLabel}:${repNum.raw}`;
    if (seen.has(key)) return;
    seen.add(key);

    const diff = Math.abs(rep.val - hMid);
    findings.push({
      id: `psych-hancock-h-${findings.length + 1}`,
      detector: "psych_hancock_h_replay",
      label: `Hancock–Mueller H contradicts printed factor loadings (${ctxLabel})`,
      severity: diff > 0.08 ? "CRITICAL" : "HIGH",
      excerpt: excerpt.slice(0, 190),
      reported: `H = ${repNum.raw} (${loadings.length} loadings)`,
      computed: `H = 1 / [1 + 1 / Σ(λ²/(1−λ²))] = ${hMid.toFixed(3)} (interval [${hLo.toFixed(3)}, ${hHi.toFixed(3)}])`,
      explanation: `By Hancock & Mueller (2001) and Rodriguez et al. (2016), replaying H from the ${loadings.length} standardized loadings for ${ctxLabel} gives H = ${hMid.toFixed(3)}, outside rounding bounds of printed H = ${repNum.raw}.`,
      assumption:
        "Applies to standardized factor loadings with |λ_i| < 0.985 in an orthogonal bifactor model without omitted cross-loadings.",
    });
  };

  for (const tbl of tables) {
    if (tbl.isOblique || tbl.isEsemOrEfa || tbl.hasSuppressed || tbl.isPartialTable || tbl.hasCommunalityMismatch) {
      continue;
    }
    if (!tbl.isIndependentCluster) continue;

    const gLoads = tbl.items.map((r) => r.g).filter((x) => Math.abs(x.val) > 1e-6);
    const sLoadsList = tbl.sCols.map((_, idx) =>
      tbl.items
        .map((r) => r.specifics[idx])
        .filter((x): x is NumVal => x !== null && x !== undefined && Math.abs(x.val) > 1e-6),
    );

    const fHGen = tbl.footer.h.get(tbl.gCol);
    if (fHGen) {
      checkFactorH(gLoads, fHGen, tbl.footer.excerpts.get(`h:${tbl.gCol}`) ?? tbl.caption, "General (footer)", tbl.tableIdx);
    }
    for (let idx = 0; idx < tbl.sCols.length; idx++) {
      const col = tbl.sCols[idx] ?? -1;
      const fHS = tbl.footer.h.get(col);
      if (fHS) {
        checkFactorH(
          sLoadsList[idx] ?? [],
          fHS,
          tbl.footer.excerpts.get(`h:${col}`) ?? tbl.caption,
          tbl.sNames[idx] ?? `S${idx + 1}`,
          tbl.tableIdx,
        );
      }
    }

    if (!fHGen && !multiModelDoc && tables.length === 1) {
      for (const cm of companions) {
        if (!canBindCompanionToSingleTable(tables, tbl, cm, norm)) continue;
        if (cm.isGeneral) {
          checkFactorH(gLoads, cm.val, cm.excerpt, cm.source === "table" ? cm.factorLabel : "General (prose)", tbl.tableIdx);
        } else {
          const sIdx = matchSpecificFactorIndex(cm.factorLabel, tbl.sNames);
          if (sIdx !== -1) {
            checkFactorH(sLoadsList[sIdx] ?? [], cm.val, cm.excerpt, cm.factorLabel, tbl.tableIdx);
          }
        }
      }
    }
  }

  return findings;
}

export function scanBifactorOmegaReplay(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = normalizeText(text);
  if (!/\bbifactor\b|omega\s*hierarchical|ω\s*_?\s*h\b/i.test(norm)) {
    return findings;
  }

  const tables = extractBifactorTables(norm);
  const companions = extractCompanionMetrics(norm).filter(
    (m) => m.kind === "omega" || m.kind === "omega_h" || m.kind === "omega_s" || m.kind === "omega_hs",
  );
  const multiModelDoc = hasCompetingBifactorModels(norm);
  const docUsesCategoricalOmega = CATEGORICAL_OMEGA_RE.test(norm);
  const docUsesOrdinalEstimator = ORDINAL_ESTIMATOR_RE.test(norm);

  for (const tbl of tables) {
    const tblMeta = `${tbl.caption} ${tbl.note}`;
    const tableExplicitMl =
      /\b(?:mlr|mlm|fiml|maximum\s+likelihood)\b/i.test(tblMeta) && !ORDINAL_ESTIMATOR_RE.test(tblMeta);
    if (
      !tbl.isIndependentCluster ||
      tbl.isOblique ||
      tbl.isEsemOrEfa ||
      tbl.hasSuppressed ||
      tbl.hasCorrelatedResiduals ||
      tbl.isPartialTable ||
      tbl.hasCommunalityMismatch ||
      tbl.isCategoricalEstimator ||
      docUsesCategoricalOmega ||
      (docUsesOrdinalEstimator && !tableExplicitMl)
    ) {
      continue;
    }

    let hasHeywood = false;
    for (const row of tbl.items) {
      let h2 = row.g.val * row.g.val;
      for (const sv of row.specifics) {
        if (sv) h2 += sv.val * sv.val;
      }
      if (h2 > 1.03) {
        hasHeywood = true;
        break;
      }
    }
    if (hasHeywood) continue;

    const gVals = tbl.items.map((r) => r.g.val);
    const sColsVals = tbl.sCols.map((_, idx) => tbl.items.map((r) => r.specifics[idx]?.val ?? 0));
    const exactAll = computeBifactorOmega(gVals, sColsVals);
    if (!Number.isFinite(exactAll.omega) || !Number.isFinite(exactAll.omegaH)) continue;

    const gSign = gVals.reduce((a, b) => a + b, 0) >= 0 ? 1 : -1;
    const gUp = tbl.items.map((r) => r.g.val + gSign * r.g.halfUlp);
    const gDn = tbl.items.map((r) => r.g.val - gSign * r.g.halfUlp);
    const sSigns = sColsVals.map((col) => (col.reduce((a, b) => a + b, 0) >= 0 ? 1 : -1));
    const sUp = tbl.sCols.map((_, idx) =>
      tbl.items.map((r) => {
        const sv = r.specifics[idx];
        return sv ? sv.val + (sSigns[idx] ?? 1) * sv.halfUlp : 0;
      }),
    );
    const sDn = tbl.sCols.map((_, idx) =>
      tbl.items.map((r) => {
        const sv = r.specifics[idx];
        return sv ? sv.val - (sSigns[idx] ?? 1) * sv.halfUlp : 0;
      }),
    );

    const omegaCorners = [
      computeBifactorOmega(gUp, sUp),
      computeBifactorOmega(gDn, sDn),
      computeBifactorOmega(gUp, sDn),
      computeBifactorOmega(gDn, sUp),
    ];
    const wLo = Math.min(exactAll.omega, ...omegaCorners.map((x) => x.omega));
    const wHi = Math.max(exactAll.omega, ...omegaCorners.map((x) => x.omega));
    const whLo = Math.min(exactAll.omegaH, ...omegaCorners.map((x) => x.omegaH));
    const whHi = Math.max(exactAll.omegaH, ...omegaCorners.map((x) => x.omegaH));

    const checkGeneralOmega = (
      kind: "omega" | "omega_h",
      repNum: NumVal,
      excerpt: string,
      ctxLabel: string,
    ) => {
      const rep = normalizeProportion(repNum);
      if (!rep) return;
      const lo = kind === "omega" ? wLo : whLo;
      const hi = kind === "omega" ? wHi : whHi;
      const mid = kind === "omega" ? exactAll.omega : exactAll.omegaH;
      if (rep.val + rep.halfUlp >= lo - 0.035 && rep.val - rep.halfUlp <= hi + 0.035) return;

      const key = `omega-${kind}:${tbl.tableIdx}:${ctxLabel}:${repNum.raw}`;
      if (seen.has(key)) return;
      seen.add(key);

      const sym = kind === "omega" ? "ω" : "ω_H";
      const diff = Math.abs(rep.val - mid);
      findings.push({
        id: `psych-bifactor-omega-replay-${findings.length + 1}`,
        detector: "psych_bifactor_omega_replay",
        label: `Bifactor ${sym} contradicts printed standardized loading matrix (${ctxLabel})`,
        severity: diff > 0.08 ? "CRITICAL" : "HIGH",
        excerpt: excerpt.slice(0, 190),
        reported: `${sym} = ${repNum.raw} (${tbl.items.length} items)`,
        computed: `Loading-replayed ${sym} = ${mid.toFixed(3)} (interval [${lo.toFixed(3)}, ${hi.toFixed(3)}])`,
        explanation: `Under McDonald's (1999) and Reise et al.'s (2013) orthogonal bifactor formula with unit item variances, the ${tbl.items.length} standardized loadings yield ${sym} = ${mid.toFixed(3)}, contradicting printed ${sym} = ${repNum.raw}.`,
        assumption:
          "Applies to complete orthogonal continuous-loading bifactor CFA models without correlated residuals or Green–Yang threshold-adjusted categorical omega.",
      });
    };

    const checkSubscaleOmega = (
      specIdx: number,
      kind: "omega_s" | "omega_hs",
      repNum: NumVal,
      excerpt: string,
      ctxLabel: string,
    ) => {
      const subRows: Array<{ g: NumVal; s: NumVal }> = [];
      for (const row of tbl.items) {
        const sv = row.specifics[specIdx];
        if (sv && Math.abs(sv.val) > 1e-6) {
          subRows.push({ g: row.g, s: sv });
        }
      }
      if (subRows.length < 2) return;
      const rep = normalizeProportion(repNum);
      if (!rep) return;

      const exactSub = computeSubscaleOmega(subRows.map((x) => ({ g: x.g.val, s: x.s.val })));
      const subGSign = subRows.reduce((a, b) => a + b.g.val, 0) >= 0 ? 1 : -1;
      const subSSign = subRows.reduce((a, b) => a + b.s.val, 0) >= 0 ? 1 : -1;
      const corners = [
        computeSubscaleOmega(subRows.map((x) => ({ g: x.g.val + subGSign * x.g.halfUlp, s: x.s.val + subSSign * x.s.halfUlp }))),
        computeSubscaleOmega(subRows.map((x) => ({ g: x.g.val - subGSign * x.g.halfUlp, s: x.s.val - subSSign * x.s.halfUlp }))),
        computeSubscaleOmega(subRows.map((x) => ({ g: x.g.val + subGSign * x.g.halfUlp, s: x.s.val - subSSign * x.s.halfUlp }))),
        computeSubscaleOmega(subRows.map((x) => ({ g: x.g.val - subGSign * x.g.halfUlp, s: x.s.val + subSSign * x.s.halfUlp }))),
      ];
      const lo = Math.min(
        kind === "omega_s" ? exactSub.omegaS : exactSub.omegaHs,
        ...corners.map((c) => (kind === "omega_s" ? c.omegaS : c.omegaHs)),
      );
      const hi = Math.max(
        kind === "omega_s" ? exactSub.omegaS : exactSub.omegaHs,
        ...corners.map((c) => (kind === "omega_s" ? c.omegaS : c.omegaHs)),
      );
      const mid = kind === "omega_s" ? exactSub.omegaS : exactSub.omegaHs;
      if (!Number.isFinite(mid)) return;
      if (rep.val + rep.halfUlp >= lo - 0.035 && rep.val - rep.halfUlp <= hi + 0.035) return;

      const key = `omega-sub:${tbl.tableIdx}:${specIdx}:${kind}:${repNum.raw}`;
      if (seen.has(key)) return;
      seen.add(key);

      const sym = kind === "omega_s" ? "ω_S" : "ω_HS";
      const diff = Math.abs(rep.val - mid);
      findings.push({
        id: `psych-bifactor-omega-sub-${findings.length + 1}`,
        detector: "psych_bifactor_omega_replay",
        label: `Subscale ${sym} contradicts printed bifactor loadings (${ctxLabel})`,
        severity: diff > 0.08 ? "CRITICAL" : "HIGH",
        excerpt: excerpt.slice(0, 190),
        reported: `${sym} (${ctxLabel}) = ${repNum.raw} (${subRows.length} items)`,
        computed: `Loading-replayed ${sym} = ${mid.toFixed(3)} (interval [${lo.toFixed(3)}, ${hi.toFixed(3)}])`,
        explanation: `Replaying McDonald's subscale reliability from the ${subRows.length} standardized loadings for ${ctxLabel} yields ${sym} = ${mid.toFixed(3)}, contradicting printed ${repNum.raw}.`,
        assumption:
          "Applies to orthogonal continuous-loading bifactor subscales without correlated residuals or threshold-adjusted categorical omega.",
      });
    };

    const fW = tbl.footer.omega.get(tbl.gCol);
    if (fW) {
      checkGeneralOmega("omega", fW, tbl.footer.excerpts.get(`omega:${tbl.gCol}`) ?? tbl.caption, "Table footer");
    }
    const fWh = tbl.footer.omegaH.get(tbl.gCol);
    if (fWh) {
      checkGeneralOmega("omega_h", fWh, tbl.footer.excerpts.get(`omegaH:${tbl.gCol}`) ?? tbl.caption, "Table footer");
    }
    for (let idx = 0; idx < tbl.sCols.length; idx++) {
      const col = tbl.sCols[idx] ?? -1;
      const sn = tbl.sNames[idx] ?? `S${idx + 1}`;
      const fWs = tbl.footer.omega.get(col);
      if (fWs) checkSubscaleOmega(idx, "omega_s", fWs, tbl.footer.excerpts.get(`omega:${col}`) ?? tbl.caption, sn);
      const fWhs = tbl.footer.omegaH.get(col);
      if (fWhs) checkSubscaleOmega(idx, "omega_hs", fWhs, tbl.footer.excerpts.get(`omegaH:${col}`) ?? tbl.caption, sn);
    }

    if (!fW && !fWh && !multiModelDoc && tables.length === 1) {
      for (const cm of companions) {
        if (cm.isCategoricalOmega || !canBindCompanionToSingleTable(tables, tbl, cm, norm)) continue;
        if (cm.isGeneral && (cm.kind === "omega" || cm.kind === "omega_h")) {
          checkGeneralOmega(cm.kind, cm.val, cm.excerpt, cm.source === "table" ? cm.factorLabel : "Prose");
        } else if (!cm.isGeneral) {
          const sIdx = matchSpecificFactorIndex(cm.factorLabel, tbl.sNames);
          if (sIdx !== -1) {
            if (cm.kind === "omega" || cm.kind === "omega_s") {
              checkSubscaleOmega(sIdx, "omega_s", cm.val, cm.excerpt, cm.factorLabel);
            } else if (cm.kind === "omega_h" || cm.kind === "omega_hs") {
              checkSubscaleOmega(sIdx, "omega_hs", cm.val, cm.excerpt, cm.factorLabel);
            }
          }
        }
      }
    }
  }

  return findings;
}

export function scanPsychometricsWave9Reise(text: string): AdvancedFinding[] {
  return [
    ...scanBifactorPuc(text),
    ...scanBifactorEcvReplay(text),
    ...scanHancockHReplay(text),
    ...scanBifactorOmegaReplay(text),
  ];
}
