import {
  scanPartialSeriesReuse,
  type NumericRunInput,
  type PartialSeriesMatch,
} from "./partial-series";
import {
  calibratedLastDigitTest,
  rozenasCoarseFractionTest,
} from "./count-forensics";

export interface SheetCell {
  ref: string;
  row: number;
  col: number;
  value: string;
  num: number | null;
  formula?: string;
  comment?: string;
  flags: string[];
}

export interface ParsedSheet {
  name: string;
  state: "visible" | "hidden" | "veryHidden";
  rowCount: number;
  colCount: number;
  headers: string[];
  rows: SheetCell[][];
}

export interface SpreadsheetAnomaly {
  id: string;
  kind:
    | "random_formula"
    | "hidden_sheet"
    | "cloned_column"
    | "shifted_column"
    | "tweaked_formula"
    | "suspicious_comment"
    | "repeated_block"
    | "partial_reuse"
    | "terminal_digit"
    | "constant_ratio"
    | "constant_row_shares"
    | "keyboard_digit_run"
    | "fixed_triplet_ratios"
    | "half_split_template"
    | "simplex_mixture"
    | "constant_group_sd"
    | "exact_sum_modulus"
    | "backcalc_formula"
    | "constant_multiplier_formula"
    | "adjacent_key_walk"
    | "shared_decimal_tails"
    | "joule_power_mismatch"
    | "exact_divisor_pattern"
    | "recursive_row_drag"
    | "duplicate_data_rows"
    | "contradictory_feature_labels"
    | "coarse_fraction_spike";
  severity: "CRITICAL" | "HIGH" | "MEDIUM";
  sheet: string;
  location: string;
  title: string;
  detail: string;
  cells: string[];
  meta?: {
    crossSheet?: boolean;
    rowShifted?: boolean;
    beforeDisagrees?: boolean;
    afterDisagrees?: boolean;
    possibleAxis?: boolean;
    literalOnly?: boolean;
    excelFormula?: string;
    withinGroup?: boolean;
    groupLabel?: string;
    groupRawN?: number;
    groupDedupN?: number;
    groupRawMean?: number;
    groupDedupMean?: number;
    groupMeanShift?: number;
  };
}

export interface WorkbookMeta {
  hasCalcChain: boolean;
  calcChainCount: number;
  creator?: string | undefined;
  lastModifiedBy?: string | undefined;
  created?: string | undefined;
  modified?: string | undefined;
}

export interface SpreadsheetReport {
  filename: string;
  format: "xlsx" | "xls" | "csv";
  sheets: ParsedSheet[];
  anomalies: SpreadsheetAnomaly[];
  partialMatches: PartialSeriesMatch[];
  workbookMeta?: WorkbookMeta | undefined;
  summary: {
    sheetCount: number;
    hiddenSheetCount: number;
    formulaCount: number;
    numericCellCount: number;
    anomalyCount: number;
    partialReuseCount: number;
  };
}

const PHYSICAL_AXIS_HEADER_RE =
  /(?:\b(?:raman\s*shift|wavenumber|wave\s*number|wavelength|binding\s*energy|photon\s*energy|kinetic\s*energy|excitation\s*energy|2\s*theta|diffraction\s*angle|scattering\s*angle|retention\s*time|elution\s*time|potential|voltage|m\/z|mass[\s/-]*to[\s/-]*charge|relative\s+pressure|p\s*\/\s*p\s*[0o₀]|dgooh|dgoh|dgo|dgh)\b|\benergy\s*\(\s*(?:eV|keV|meV)\s*\)|(?:^|[\s_·-])time\s*\(\s*(?:h|hr|hrs|hour|hours|min|mins|sec|s|ms|us|ns|day|days)\s*\)|\b1000\s*\/\s*t\b|\btemp(?:erature)?\.?\s*\(\s*(?:°?\s*c|k|°?\s*f)\s*\)|\bp\s*\(\s*(?:m?w\s*\/\s*cm\s*[²2]|w\s*cm\s*[-−]?\s*2)\s*\)|\bchannel\s+length\s*\(\s*(?:u|µ|μ|n|m)?m\s*\)|\bvs\.?\s*(?:rhe|she|sce|nhe|ag\/agcl|hg\/hgo|hg\/hg2so4|li\/li\+?)|\bcm\s*[-−–]?\s*1\b|cm⁻¹|Å\s*[-−–]?\s*1|Å⁻¹|\bR\s*\+\s*[αa]\s*\(?\s*Å|[κk]\s*\(\s*Å|h[νv]\s*\(\s*eV\s*\)|(?:^|[\s_·-])(?:E\s*\/\s*eV|(?:time|t)\s*(?:\(|\/)\s*(?:h|hr|hrs|hour|hours|min|mins|sec|s|ms|us|ns|day|days)\s*\)?|area(?:\s+dose)?\s*\(\s*(?:u|µ|μ|n|m|c)?(?:c\/cm2|m2|m²)\s*\))|2θ)/i;

const GENOMIC_START_HEADER_RE =
  /^(?:start|chromstart|txstart|peak_?start|pos_?start)$/i;
const GENOMIC_END_HEADER_RE =
  /^(?:end|stop|chromend|txend|peak_?end|pos_?end)$/i;
const JOULE_I_HEADER_RE = /\bcurrent\s*density\b/i;
const JOULE_V_HEADER_RE = /\b(?:cell\s+)?(?:voltage|potential)\b/i;
const JOULE_P_HEADER_RE = /\bpower\s*density\b/i;
const JOULE_POW10_SCALES = [1e-6, 1e-3, 1, 1e3, 1e6];
const TABULAR_TARGET_HEADER_RE =
  /^(?:target|label|class|outcome|diagnosis|disease|y|status)$/i;
const COUNT_FORENSICS_SKIP_HEADER_RE =
  /(?:^|[\s_·-])(?:id|row|index|year|date|time|start|end|pos|chr|coord|zip|code|serial|sample_?id|subject_?id|patient_?id|age|wavelength|wavenumber|temp|temperature|voltage|current|mass|mz|p_?value|padj|fdr|log2?fc)(?:$|[\s_·-])/i;

function gcdPositiveInt(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const r = x % y;
    x = y;
    y = r;
  }
  return x;
}

function isGenomicCoordIntervalPair(
  headerA: string,
  headerB: string,
  xs: number[],
  ys: number[],
): boolean {
  const leafA = (headerA.split("·").pop() ?? "").trim();
  const leafB = (headerB.split("·").pop() ?? "").trim();
  const aIsStart =
    GENOMIC_START_HEADER_RE.test(leafA) && GENOMIC_END_HEADER_RE.test(leafB);
  const bIsStart =
    GENOMIC_END_HEADER_RE.test(leafA) && GENOMIC_START_HEADER_RE.test(leafB);
  if (!aIsStart && !bIsStart) return false;
  return xs.every((x, idx) => {
    const y = ys[idx] ?? 0;
    if (x < 0 || y < 0) return false;
    if (Math.abs(x - Math.round(x)) > 1e-6 || Math.abs(y - Math.round(y)) > 1e-6) {
      return false;
    }
    return aIsStart ? y >= x : x >= y;
  });
}

const SD_HEADER_RE =
  /\b(?:sd|std|stdev|s\.?d\.?|std\.?\s*dev(?:iation)?)\b/i;
const SEM_HEADER_RE =
  /\b(?:sem|s\.?e\.?m\.?|se|std\.?\s*err(?:or)?|error|err)\b/i;
const EXPERIMENTAL_ARM_RE =
  /\b(?:ctrl|control|treat(?:ed|ment)?|group|arm|wt|ko|mut(?:ant)?|vehicle|veh|pbs|drug|dose|rep(?:licate)?|sample|mouse|mice|donor|patient|lnp|ipm|fapi|day|week|hour|mean|avg|average)\b/i;

const DESCRIPTIVE_STATS_LABEL_RE =
  /^(?:mean|standard\s+error|median|mode|standard\s+deviation|sample\s+variance|variance|pooled\s+variance|observations|hypothesized\s+mean\s+difference|df|t\s+stat|p\(t<=t\)\s+(?:one|two)-tail|t\s+critical\s+(?:one|two)-tail|f\s+critical\s+one-tail|kurtosis|skewness|range|minimum|maximum|sum|count|confidence\s+level\s*\(\s*\d+(?:\.\d+)?%\s*\))$/i;
const DESCRIPTIVE_STATS_SIGNATURE_RE =
  /^(?:standard\s+error|standard\s+deviation|sample\s+variance|pooled\s+variance|hypothesized\s+mean\s+difference|t\s+stat|p\(t<=t\)\s+(?:one|two)-tail|t\s+critical\s+(?:one|two)-tail|f\s+critical\s+one-tail|kurtosis|skewness|confidence\s+level\s*\(\s*\d+(?:\.\d+)?%\s*\))$/i;
const BARE_MONOTONIC_AXIS_RE =
  /^(?:time|timepoint|time\s*point|weeks?|days?|hours?|hrs?|mins?|minutes?|secs?|seconds?|energy|temperature|temp\.?|wavenumber|wavelength|potential|voltage|frequency|s\.?\s*no\.?|sample\s*no\.?|index|no\.?)$/i;
const SIGNED_PREFIX_RE = /(?:^|[\s(·])[-−–]\s*[A-Za-z]/;
const MPPT_CURRENT_RE = /\b(?:j(?:sc|mpp)?|current\s*density)\b/i;
const MPPT_EFF_RE = /\b(?:pce|spo|efficiency|power(?:\s*density)?)\b/i;

function hasToolpakLabelsInCol(sheet: ParsedSheet, labelCol: number): boolean {
  if (labelCol < 0) return false;
  const matched = new Set<string>();
  let hasSignature = false;
  for (let r = 0; r < sheet.rowCount; r++) {
    const label = sheet.rows[r]?.[labelCol]?.value?.trim();
    if (!label) continue;
    if (DESCRIPTIVE_STATS_LABEL_RE.test(label)) {
      const norm = label.toLowerCase().replace(/\s+/g, " ");
      matched.add(norm);
      if (DESCRIPTIVE_STATS_SIGNATURE_RE.test(label)) hasSignature = true;
    }
  }
  return hasSignature && matched.size >= 4;
}

function isDescriptiveStatsColumn(sheet: ParsedSheet, col: number): boolean {
  if (col <= 0) return false;
  if (hasToolpakLabelsInCol(sheet, col - 1)) return true;
  if (col >= 2 && hasToolpakLabelsInCol(sheet, col - 2)) {
    let prevHasNumeric = false;
    for (let r = 0; r < sheet.rowCount; r++) {
      const lbl = sheet.rows[r]?.[col - 2]?.value?.trim();
      if (lbl && DESCRIPTIVE_STATS_LABEL_RE.test(lbl)) {
        if (sheet.rows[r]?.[col - 1]?.num !== null && sheet.rows[r]?.[col]?.num !== null) {
          prevHasNumeric = true;
          break;
        }
      }
    }
    if (prevHasNumeric) return true;
  }
  return false;
}

function isGeometricGrid(vals: number[]): boolean {
  if (vals.length < 8) return false;
  for (let k = 0; k < vals.length; k++) {
    if ((vals[k] ?? 0) <= 0) return false;
  }
  const logVals = vals.map((v) => Math.log(v));
  const diffs = logVals.slice(1).map((v, i) => v - (logVals[i] ?? 0));
  const nonDec = diffs.every((d) => d >= -1e-9);
  const nonInc = diffs.every((d) => d <= 1e-9);
  if (!nonDec && !nonInc) return false;
  const n = logVals.length;
  const mx = (n - 1) / 2;
  const my = logVals.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let k = 0; k < n; k++) {
    const dx = k - mx;
    const dy = (logVals[k] ?? 0) - my;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  if (denX <= 0 || denY <= 0) return false;
  const r = num / Math.sqrt(denX * denY);
  if (Math.abs(r) <= 0.99999) return false;
  const slope = num / denX;
  if (Math.abs(slope) < Math.log(1.01)) return false;
  const intercept = my - slope * mx;
  let maxRes = 0;
  let minLog = logVals[0] ?? 0;
  let maxLog = logVals[0] ?? 0;
  for (let k = 0; k < n; k++) {
    const lv = logVals[k] ?? 0;
    if (lv < minLog) minLog = lv;
    if (lv > maxLog) maxLog = lv;
    const res = Math.abs(lv - (slope * k + intercept));
    if (res > maxRes) maxRes = res;
  }
  const spanLog = maxLog - minLog;
  return spanLog > 1e-6 && maxRes / spanLog < 5e-4;
}

function isMonotonicTimeAxis(col: {
  header: string;
  rows: number[];
  vals: number[];
}): boolean {
  const leaf = (
    col.header.includes("·")
      ? (col.header.split("·").pop() ?? col.header)
      : col.header
  ).trim();
  if (!BARE_MONOTONIC_AXIS_RE.test(leaf)) return false;
  if (col.vals.length < 4) return false;
  let inc = 0;
  let dec = 0;
  let adj = 0;
  for (let k = 1; k < col.vals.length; k++) {
    if ((col.rows[k] ?? -2) === (col.rows[k - 1] ?? -1) + 1) {
      adj++;
      const d = (col.vals[k] ?? 0) - (col.vals[k - 1] ?? 0);
      if (d > 1e-12) inc++;
      else if (d < -1e-12) dec++;
      else return false;
    }
  }
  return adj >= 3 && (inc === adj || dec === adj);
}

function isBenignElectrochemMirrorOrPowerPair(
  headerA: string,
  headerB: string,
  slope: number,
  intercept = 0,
  spanB = 1,
): boolean {
  if (Math.abs(intercept) > Math.max(1e-4, Math.abs(spanB) * 1e-4)) {
    return false;
  }
  if (
    Math.abs(slope + 1) < 1e-4 &&
    (SIGNED_PREFIX_RE.test(headerA) ||
      SIGNED_PREFIX_RE.test(headerB) ||
      /\b(?:inverted|negat(?:ed|ive))\b/i.test(headerA) ||
      /\b(?:inverted|negat(?:ed|ive))\b/i.test(headerB))
  ) {
    return true;
  }
  if (
    (MPPT_CURRENT_RE.test(headerA) && MPPT_EFF_RE.test(headerB)) ||
    (MPPT_EFF_RE.test(headerA) && MPPT_CURRENT_RE.test(headerB))
  ) {
    return true;
  }
  return false;
}

const MAXQUANT_REDUNDANT_PAIRS: Array<[string, string]> = [
  ["peptide counts (all)", "peptides"],
  ["peptide counts (razor+unique)", "razor + unique peptides"],
  ["peptide counts (unique)", "unique peptides"],
  ["sequence length", "sequence lengths"],
];

function isMaxQuantRedundantPair(headerA: string, headerB: string): boolean {
  const a = (headerA.split("·").pop() ?? headerA).trim().toLowerCase();
  const b = (headerB.split("·").pop() ?? headerB).trim().toLowerCase();
  return MAXQUANT_REDUNDANT_PAIRS.some(
    ([x, y]) => (a === x && b === y) || (a === y && b === x),
  );
}

export function isPhysicalAxisHeader(header: string): boolean {
  return PHYSICAL_AXIS_HEADER_RE.test(header);
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a === b) return true;
  let i = 0;
  let j = 0;
  let diffs = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      diffs++;
      if (diffs > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  return diffs + (a.length - i) + (b.length - j) <= 1;
}

function isSqrtIntegerRatio(slope: number): boolean {
  if (!Number.isFinite(slope) || slope <= 0) return false;
  const r = slope < 1 ? 1 / slope : slope;
  const n = Math.round(r * r);
  if (n < 2 || n > 100) return false;
  return Math.abs(r - Math.sqrt(n)) / r < 1e-4;
}

export function isBenignSdSemPair(
  headerA: string,
  headerB: string,
  slope: number,
  intercept = 0,
  colDist = 1,
  spanB = 1,
): boolean {
  if (!isSqrtIntegerRatio(slope)) return false;
  if (Math.abs(intercept) > Math.max(1e-5, Math.abs(spanB) * 1e-4)) {
    return false;
  }
  const aIsSd = SD_HEADER_RE.test(headerA);
  const bIsSd = SD_HEADER_RE.test(headerB);
  const aIsSem = SEM_HEADER_RE.test(headerA);
  const bIsSem = SEM_HEADER_RE.test(headerB);
  if (colDist <= 4 && ((aIsSd && bIsSem) || (bIsSd && aIsSem))) {
    return true;
  }
  if (colDist <= 2 && (aIsSd !== bIsSd)) {
    const otherRaw = aIsSd ? headerB : headerA;
    if (EXPERIMENTAL_ARM_RE.test(otherRaw)) return false;
    const leaf = (otherRaw.split(/[·/:]/).pop() ?? otherRaw)
      .replace(/[^a-z]/gi, "")
      .toLowerCase();
    if (
      leaf.length <= 1 ||
      editDistanceAtMostOne(leaf, "sem") ||
      editDistanceAtMostOne(leaf, "se")
    ) {
      return true;
    }
  }
  return false;
}

const METADATA_FOOTER_ROW_RE =
  /\b(?:lloq|uloq|plate\s+lod|lowest\s+quantifiable|upper\s+limit|lower\s+limit|missing\s+data\s+freq|assay\s+warning|normalization|limit\s+of\s+detection|limit\s+of\s+quantification)\b/i;

function isMetadataFooterRow(sheet: ParsedSheet, r: number): boolean {
  const row = sheet.rows[r];
  if (!row) return false;
  for (let c = 0; c < Math.min(3, row.length); c++) {
    const val = row[c]?.value?.trim();
    if (val && METADATA_FOOTER_ROW_RE.test(val)) return true;
  }
  return false;
}

function localBlockHeader(
  sheet: ParsedSheet,
  col: number,
  firstDataRow: number | undefined,
): string | null {
  if (firstDataRow === undefined || firstDataRow <= 0) return null;
  for (let delta = 1; delta <= 2; delta++) {
    const r = firstDataRow - delta;
    if (r < 0) break;
    const cell = sheet.rows[r]?.[col];
    if (cell && cell.num === null) {
      const txt = cell.value.trim();
      if (txt) return txt;
    }
  }
  return null;
}

function isNormalizedSiblingPair(
  a: { col: number; header: string },
  b: { col: number; header: string },
  sheet?: ParsedSheet,
  firstDataRow?: number,
): boolean {
  if (Math.abs(b.col - a.col) !== 1) return false;
  const normRe = /\bnormali[zs]ed\b/i;
  const checkPair = (hdrA: string, hdrB: string): boolean => {
    const aNorm = normRe.test(hdrA);
    const bNorm = normRe.test(hdrB);
    if (aNorm === bNorm) return false;
    const prefA = hdrA.includes("·")
      ? hdrA.split("·")[0]?.trim().toLowerCase()
      : "";
    const prefB = hdrB.includes("·")
      ? hdrB.split("·")[0]?.trim().toLowerCase()
      : "";
    if (prefA && prefB) return prefA === prefB;
    return true;
  };
  if (checkPair(a.header, b.header)) return true;
  if (sheet && firstDataRow !== undefined) {
    const locA = localBlockHeader(sheet, a.col, firstDataRow);
    const locB = localBlockHeader(sheet, b.col, firstDataRow);
    if (locA && locB && checkPair(locA, locB)) return true;
  }
  return false;
}

function solve3x3(A: number[][], rhs: number[]): number[] | null {
  const M: number[][] = [
    [A[0]?.[0] ?? 0, A[0]?.[1] ?? 0, A[0]?.[2] ?? 0, rhs[0] ?? 0],
    [A[1]?.[0] ?? 0, A[1]?.[1] ?? 0, A[1]?.[2] ?? 0, rhs[1] ?? 0],
    [A[2]?.[0] ?? 0, A[2]?.[1] ?? 0, A[2]?.[2] ?? 0, rhs[2] ?? 0],
  ];
  for (let col = 0; col < 3; col++) {
    let piv = col;
    for (let r = col + 1; r < 3; r++) {
      if (Math.abs(M[r]?.[col] ?? 0) > Math.abs(M[piv]?.[col] ?? 0)) piv = r;
    }
    const pivVal = M[piv]?.[col] ?? 0;
    if (Math.abs(pivVal) < 1e-12) return null;
    if (piv !== col) {
      const colRow = M[col];
      const pivRow = M[piv];
      if (!colRow || !pivRow) return null;
      M[col] = pivRow;
      M[piv] = colRow;
    }
    const pivotRow = M[col];
    if (!pivotRow) return null;
    for (let r = col + 1; r < 3; r++) {
      const targetRow = M[r];
      if (!targetRow) return null;
      const fac = (targetRow[col] ?? 0) / (pivotRow[col] ?? 1);
      for (let j = col; j < 4; j++) {
        targetRow[j] = (targetRow[j] ?? 0) - fac * (pivotRow[j] ?? 0);
      }
    }
  }
  const w = [0, 0, 0];
  for (let i = 2; i >= 0; i--) {
    let sum = M[i]?.[3] ?? 0;
    for (let j = i + 1; j < 3; j++) sum -= (M[i]?.[j] ?? 0) * (w[j] ?? 0);
    w[i] = sum / (M[i]?.[i] ?? 1);
  }
  return w.every((v) => Number.isFinite(v)) ? w : null;
}

function fit3Basis(
  y: number[],
  basis: [number[], number[], number[]],
): { w: number[]; r2: number } | null {
  const m = y.length;
  if (m < 6) return null;
  const A: number[][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const rhs = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const bi = basis[i];
    const rowA = A[i];
    if (!bi || !rowA) return null;
    for (let j = 0; j < 3; j++) {
      const bj = basis[j];
      if (!bj) return null;
      let s = 0;
      for (let k = 0; k < m; k++) s += (bi[k] ?? 0) * (bj[k] ?? 0);
      rowA[j] = s;
    }
    let ry = 0;
    for (let k = 0; k < m; k++) ry += (bi[k] ?? 0) * (y[k] ?? 0);
    rhs[i] = ry;
  }
  const w = solve3x3(A, rhs);
  if (!w) return null;
  const meanY = y.reduce((s, v) => s + v, 0) / m;
  let ssTot = 0;
  let ssRes = 0;
  for (let k = 0; k < m; k++) {
    const yk = y[k] ?? 0;
    const pred =
      (w[0] ?? 0) * (basis[0][k] ?? 0) +
      (w[1] ?? 0) * (basis[1][k] ?? 0) +
      (w[2] ?? 0) * (basis[2][k] ?? 0);
    ssTot += (yk - meanY) * (yk - meanY);
    ssRes += (yk - pred) * (yk - pred);
  }
  if (ssTot <= 1e-12) return null;
  return { w, r2: 1 - ssRes / ssTot };
}

function longestContiguousRun(rows: number[]): number[] {
  if (rows.length === 0) return [];
  const sorted = [...rows].toSorted((x, y) => x - y);
  let bestStart = 0;
  let bestLen = 1;
  let curStart = 0;
  for (let k = 1; k < sorted.length; k++) {
    if ((sorted[k] ?? 0) !== (sorted[k - 1] ?? 0) + 1) {
      if (k - curStart >= bestLen) {
        bestStart = curStart;
        bestLen = k - curStart;
      }
      curStart = k;
    }
  }
  if (sorted.length - curStart >= bestLen) {
    bestStart = curStart;
    bestLen = sorted.length - curStart;
  }
  return sorted.slice(bestStart, bestStart + bestLen);
}

function colToIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function indexToCol(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function decodeXmlEntities(s: string): string {
  return s
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("Browser DecompressionStream API is required to unpack .xlsx workbooks.");
  }
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  void writer.write(copy).then(() => writer.close());
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function unzipEntries(buffer: ArrayBuffer): Promise<Map<string, string>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) {
    throw new Error("Invalid XLSX archive (missing ZIP directory).");
  }
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  const entries = new Map<string, string>();
  const decoder = new TextDecoder("utf-8");

  let ptr = cdOffset;
  const end = cdOffset + cdSize;
  let count = 0;
  while (ptr < end && count < 250) {
    count++;
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (
      !name.endsWith(".xml") &&
      !name.endsWith(".rels")
    ) {
      continue;
    }
    if (compSize > 12_000_000) continue;

    if (view.getUint32(localOffset, true) !== 0x04034b50) continue;
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const slice = bytes.subarray(dataStart, dataStart + compSize);

    try {
      const raw =
        method === 0
          ? slice
          : method === 8
            ? await inflateRaw(slice)
            : null;
      if (raw) {
        entries.set(name, decoder.decode(raw));
      }
    } catch {}
  }
  return entries;
}

function parseSharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const out: string[] = [];
  for (const m of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    const siInner = m[1] ?? "";
    const parts = [...siInner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) =>
      decodeXmlEntities(t[1] ?? ""),
    );
    out.push(parts.join(""));
  }
  return out;
}

function parseComments(xml: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (!xml) return map;
  for (const m of xml.matchAll(/<comment\b[^>]*ref="([^"]+)"[^>]*>([\s\S]*?)<\/comment>/g)) {
    const ref = m[1];
    const body = m[2] ?? "";
    if (!ref) continue;
    const parts = [...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) =>
      decodeXmlEntities(t[1] ?? ""),
    );
    const text = parts.join("").trim();
    if (text) map.set(ref, text);
  }
  return map;
}

function shiftFormulaRefs(expr: string, dRow: number, dCol: number): string {
  if (dRow === 0 && dCol === 0) return expr;
  return expr.replace(
    /(?<![A-Za-z0-9_])(\$?)([A-Z]{1,3})(\$?)(\d+)(?!\s*\()/g,
    (full, absCol: string, colLetters: string, absRow: string, rowDigits: string) => {
      const colIdx = colToIndex(colLetters);
      const rowNum = parseInt(rowDigits, 10);
      if (colIdx > 255 || rowNum < 1 || rowNum > 1048576) return full;
      const nextCol = absCol ? colIdx : colIdx + dCol;
      const nextRow = absRow ? rowNum : rowNum + dRow;
      if (nextCol < 0 || nextRow < 1) return full;
      return `${absCol}${indexToCol(nextCol)}${absRow}${nextRow}`;
    },
  );
}

function isUnlabelledMonotonicAxis(
  col: { col: number; letter: string; header: string; rows: number[]; vals: number[] },
  sheet: ParsedSheet,
): boolean {
  const firstRow = col.rows[0];
  if (firstRow === undefined || firstRow > 2) return false;
  const firstCell = sheet.rows[firstRow]?.[col.col];
  if (!firstCell || firstCell.num === null) return false;
  if (col.header !== col.letter && col.header !== firstCell.value.trim()) return false;
  if (col.vals.length < 6) return false;
  let pos = 0;
  let neg = 0;
  let minAbs = Infinity;
  let maxAbs = 0;
  let prevAbs = 0;
  let smoothSteps = true;
  for (let k = 1; k < col.vals.length; k++) {
    const d = (col.vals[k] ?? 0) - (col.vals[k - 1] ?? 0);
    if (d > 1e-12) pos++;
    else if (d < -1e-12) neg++;
    else return false;
    const ad = Math.abs(d);
    if (ad < minAbs) minAbs = ad;
    if (ad > maxAbs) maxAbs = ad;
    if (prevAbs > 0 && Math.max(ad / prevAbs, prevAbs / ad) > 1.15) {
      smoothSteps = false;
    }
    prevAbs = ad;
  }
  const nDiffs = col.vals.length - 1;
  if (pos !== nDiffs && neg !== nDiffs) return false;
  if (minAbs <= 1e-12) return false;
  if (maxAbs / minAbs <= 1.25) return true;
  return col.vals.length >= 50 && smoothSteps && maxAbs / minAbs <= 2.5;
}

const SIMPLE_FRACTION_DENOMS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 25, 50, 100];

function hasGenuineFourDecimals(val: number, rawStr: string): boolean {
  const s = rawStr.trim();
  if (!/^-?\d+\.(\d{4,})$/.test(s)) return false;
  if (Math.abs(val * 1000 - Math.round(val * 1000)) <= 2e-3) return false;
  for (const d of SIMPLE_FRACTION_DENOMS) {
    if (Math.abs(val * d - Math.round(val * d)) < 1e-4) return false;
  }
  return true;
}

function parseWorksheet(
  name: string,
  state: ParsedSheet["state"],
  xml: string,
  sharedStrings: string[],
  comments: Map<string, string>,
): ParsedSheet {
  const cellMap = new Map<string, SheetCell>();
  const sharedFormulas = new Map<string, { expr: string; baseRow: number; baseCol: number }>();
  const pendingShared: Array<{ cell: SheetCell; si: string }> = [];
  let maxRow = 0;
  let maxCol = 0;

  for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = m[1] ?? "";
    const inner = m[2];
    if (inner === undefined) continue;
    const refM = attrs.match(/\br="([A-Z]+)(\d+)"/);
    const colLetters = refM?.[1];
    const rowDigits = refM?.[2];
    if (!colLetters || !rowDigits) continue;
    const col = colToIndex(colLetters);
    const row = parseInt(rowDigits, 10) - 1;
    if (row > 2000 || col > 80) continue;
    const ref = colLetters + rowDigits;
    const type = attrs.match(/\bt="([^"]+)"/)?.[1] || "";
    const formulaMatch = inner.match(/<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/);
    const formulaRaw = formulaMatch?.[2];
    const formulaAttrs = formulaMatch?.[1] ?? "";
    const sharedSi = formulaAttrs.match(/\bsi="([^"]+)"/)?.[1];
    const valText = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
    const isText = inner.match(/<is>([\s\S]*?)<\/is>/)?.[1];

    let value = "";
    if (type === "s" && valText !== undefined) {
      const idx = parseInt(valText, 10);
      value = sharedStrings[idx] ?? "";
    } else if (type === "inlineStr" && isText !== undefined) {
      value = [...isText.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
        .map((t) => decodeXmlEntities(t[1] ?? ""))
        .join("");
    } else if (valText !== undefined) {
      value = decodeXmlEntities(valText);
    }
    const decodedFormula = formulaRaw !== undefined ? decodeXmlEntities(formulaRaw).trim() : "";
    let formula: string | undefined;
    let unresolvedSi: string | undefined;
    if (decodedFormula) {
      formula = decodedFormula;
      if (sharedSi !== undefined) {
        sharedFormulas.set(sharedSi, { expr: decodedFormula, baseRow: row, baseCol: col });
      }
    } else if (formulaMatch) {
      if (sharedSi !== undefined) {
        const root = sharedFormulas.get(sharedSi);
        if (root) {
          formula = shiftFormulaRefs(root.expr, row - root.baseRow, col - root.baseCol);
        } else {
          formula = `=SHARED(${sharedSi})`;
          unresolvedSi = sharedSi;
        }
      } else {
        formula = "=FORMULA";
      }
    }
    const num =
      value !== "" && type !== "s" && type !== "inlineStr" && Number.isFinite(Number(value))
        ? Number(value)
        : null;

    if (row + 1 > maxRow) maxRow = row + 1;
    if (col + 1 > maxCol) maxCol = col + 1;

    const comment = comments.get(ref);
    const cell: SheetCell = {
      ref,
      row,
      col,
      value,
      num,
      flags: [],
    };
    if (formula !== undefined) cell.formula = formula;
    if (comment !== undefined) cell.comment = comment;
    if (unresolvedSi !== undefined) pendingShared.push({ cell, si: unresolvedSi });
    cellMap.set(`${row}:${col}`, cell);
  }

  for (const item of pendingShared) {
    const root = sharedFormulas.get(item.si);
    if (root) {
      item.cell.formula = shiftFormulaRefs(
        root.expr,
        item.cell.row - root.baseRow,
        item.cell.col - root.baseCol,
      );
    }
  }

  return buildParsedSheet(name, state, cellMap, maxRow, maxCol, xml);
}

function buildParsedSheet(
  name: string,
  state: ParsedSheet["state"],
  cellMap: Map<string, SheetCell>,
  maxRow: number,
  maxCol: number,
  mergeXml = "",
): ParsedSheet {
  const rows: SheetCell[][] = [];
  for (let r = 0; r < maxRow; r++) {
    const rowCells: SheetCell[] = [];
    for (let c = 0; c < maxCol; c++) {
      const existing = cellMap.get(`${r}:${c}`);
      rowCells.push(
        existing || {
          ref: `${indexToCol(c)}${r + 1}`,
          row: r,
          col: c,
          value: "",
          num: null,
          flags: [],
        },
      );
    }
    rows.push(rowCells);
  }

  const headerGrid: string[][] = Array.from(
    { length: Math.min(6, maxRow) },
    (_, r) =>
      Array.from({ length: maxCol }, (_col, c) => {
        const cell = rows[r]?.[c];
        return cell && cell.num === null ? cell.value.trim() : "";
      }),
  );
  if (mergeXml) {
    for (const mm of mergeXml.matchAll(/<mergeCell\b[^>]*\bref="([A-Z]+)(\d+):([A-Z]+)(\d+)"/g)) {
      const c1 = colToIndex(mm[1] ?? "A");
      const r1 = parseInt(mm[2] ?? "1", 10) - 1;
      const c2 = Math.min(colToIndex(mm[3] ?? "A"), maxCol - 1);
      const r2 = Math.min(parseInt(mm[4] ?? "1", 10) - 1, headerGrid.length - 1);
      if (r1 < 0 || r1 >= headerGrid.length || c1 >= maxCol || c2 - c1 > 6) continue;
      const anchor = headerGrid[r1]?.[c1] ?? "";
      if (!anchor) continue;
      for (let rr = r1; rr <= r2; rr++) {
        const hRow = headerGrid[rr];
        if (!hRow) continue;
        for (let cc = c1; cc <= c2; cc++) {
          if (!hRow[cc]) hRow[cc] = anchor;
        }
      }
    }
  }

  const colFirstNumRow: number[] = Array(maxCol).fill(-1);
  const colHasContent: boolean[] = Array(maxCol).fill(false);
  for (let c = 0; c < maxCol; c++) {
    for (let r = 0; r < maxRow; r++) {
      const cell = rows[r]?.[c];
      if (!cell) continue;
      if (cell.num !== null) {
        colHasContent[c] = true;
        if ((colFirstNumRow[c] ?? -1) < 0) colFirstNumRow[c] = r;
      } else if (r < 6 && cell.value.trim()) {
        colHasContent[c] = true;
      }
    }
  }

  for (let r = 0; r < headerGrid.length; r++) {
    const hRow = headerGrid[r];
    if (!hRow) continue;
    const labelCols: number[] = [];
    for (let c = 0; c < maxCol; c++) {
      const firstNum = colFirstNumRow[c] ?? -1;
      if (hRow[c] && (firstNum < 0 || r < firstNum)) labelCols.push(c);
    }
    if (labelCols.length < 2 || labelCols.length >= maxCol) continue;
    if (
      r === 0 &&
      labelCols.length <= 2 &&
      labelCols[0] === 0 &&
      /^(?:extended\s+data\s+|supplementary\s+)?fig(?:ure)?\.?\s*\d/i.test(hRow[0] ?? "")
    ) {
      continue;
    }
    let active = "";
    for (let c = 0; c < maxCol; c++) {
      if (!colHasContent[c]) {
        active = "";
        continue;
      }
      const firstNum = colFirstNumRow[c] ?? -1;
      if (hRow[c] && (firstNum < 0 || r < firstNum)) {
        active = hRow[c] ?? "";
      } else if (active && firstNum >= 0 && r < firstNum) {
        hRow[c] = active;
      }
    }
  }

  const headers: string[] = [];
  for (let c = 0; c < maxCol; c++) {
    const firstNum = colFirstNumRow[c] ?? -1;
    const parts: string[] = [];
    const limit = firstNum >= 0 ? Math.min(firstNum, headerGrid.length) : Math.min(1, headerGrid.length);
    for (let r = 0; r < limit; r++) {
      const txt = headerGrid[r]?.[c] ?? "";
      if (
        !txt ||
        (r === 0 &&
          c === 0 &&
          limit > 1 &&
          /^(?:extended\s+data\s+|supplementary\s+)?fig(?:ure)?\.?\s*\d/i.test(txt))
      ) {
        continue;
      }
      if (!parts.includes(txt)) parts.push(txt);
    }
    headers.push(parts.join(" · ") || indexToCol(c));
  }

  return {
    name,
    state,
    rowCount: maxRow,
    colCount: maxCol,
    headers,
    rows,
  };
}

function parseCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseCsvToSheet(text: string, name = "Sheet1"): ParsedSheet {
  const lines = text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((l) => l.trim().length > 0)
    .slice(0, 2000);
  const first = lines[0] || "";
  const sep =
    first.split("\t").length > first.split(",").length
      ? "\t"
      : first.split(";").length > first.split(",").length
        ? ";"
        : ",";

  const rawRows = lines.map((l) => parseCsvLine(l, sep));
  const maxCol = Math.min(
    80,
    rawRows.reduce((m, r) => Math.max(m, r.length), 0),
  );
  const rows: SheetCell[][] = rawRows.map((vals, r) =>
    Array.from({ length: maxCol }, (_, c) => {
      const value = vals[c] ?? "";
      const formula = value.startsWith("=") ? value.slice(1) : undefined;
      const num =
        !formula && value !== "" && Number.isFinite(Number(value))
          ? Number(value)
          : null;
      const cell: SheetCell = {
        ref: `${indexToCol(c)}${r + 1}`,
        row: r,
        col: c,
        value,
        num,
        flags: [],
      };
      if (formula !== undefined) cell.formula = formula;
      return cell;
    }),
  );

  const headers =
    rows[0]?.map((cell, i) => cell.value.trim() || indexToCol(i)) || [];
  return {
    name,
    state: "visible",
    rowCount: rows.length,
    colCount: maxCol,
    headers,
    rows,
  };
}

function isPowerOfTen(val: number): boolean {
  if (!Number.isFinite(val) || val <= 0) return false;
  const log10 = Math.log10(val);
  return Math.abs(log10 - Math.round(log10)) < 1e-9;
}

function countDirectionReversals(vals: number[]): number {
  let prevSign = 0;
  let reversals = 0;
  for (let k = 1; k < vals.length; k++) {
    const diff = (vals[k] ?? 0) - (vals[k - 1] ?? 0);
    if (Math.abs(diff) <= 1e-12) continue;
    const sign = diff > 0 ? 1 : -1;
    if (prevSign !== 0 && sign !== prevSign) reversals++;
    prevSign = sign;
  }
  return reversals;
}

const BENIGN_MODEL_FIT_HEADER_RE =
  /(?:^|[\s_./()-])(?:fit|fitted|fitting|model|modeled|modelled|predicted|theoretical|simulated|simulation|calibrat(?:ed|ion))(?=$|[\s_./()-])/i;
const SPIN_DOS_HEADER_RE = /\b(?:dos|pdos|tdos|ldos|density\s+of\s+states)\b/i;
const SPIN_DIR_HEADER_RE = /\b(?:up|down|alpha|beta|majority|minority)\b/i;
const CALORIE_ENERGY_HEADER_RE =
  /\b(?:cal(?:orie)?s?|kcal|kj|joule|energy|carlorie)\b/i;
const HORIZ_SKIP_ROW_LABEL_RE =
  /\b(?:lloq|uloq|lod|limit\s+of\s+(?:quantif|detect)|lowest\s+quantifiable|control|ctrl|blank|background|reference|ref|mean|average|avg|median|std|stdev|sd|sem|se|min|max|iqr|sum|total|count|n\b|p[\s_-]?val|fdr|padj|pearson'?s?\s*r|overlap\s*r|k1|k2|r[\s_-]?squared|time|wavelength|wavenumber|energy|potential|voltage|temperature|frequency|index|rank|dose|concentration)\b/i;

function isBenignModelFitOrPhysicalTransformPair(
  headerA: string,
  headerB: string,
  slope: number,
  intercept: number,
  ySpan: number,
): boolean {
  if (
    BENIGN_MODEL_FIT_HEADER_RE.test(headerA) ||
    BENIGN_MODEL_FIT_HEADER_RE.test(headerB)
  ) {
    return true;
  }
  if (
    (SPIN_DOS_HEADER_RE.test(headerA) || SPIN_DOS_HEADER_RE.test(headerB)) &&
    SPIN_DIR_HEADER_RE.test(headerA) &&
    SPIN_DIR_HEADER_RE.test(headerB) &&
    Math.abs(slope + 1) < 0.02 &&
    Math.abs(intercept) <= Math.max(0.05, ySpan * 0.01)
  ) {
    return true;
  }
  if (
    (CALORIE_ENERGY_HEADER_RE.test(headerA) ||
      CALORIE_ENERGY_HEADER_RE.test(headerB)) &&
    (Math.abs(slope - 4.184) < 0.01 || Math.abs(slope - 1 / 4.184) < 0.002)
  ) {
    return true;
  }
  return false;
}

function findHorizontalAxisHeaderRows(sheet: ParsedSheet): Set<number> {
  const axisRows = new Set<number>();
  if (sheet.colCount < 7 || sheet.rowCount < 2) return axisRows;
  const maxCols = Math.min(sheet.colCount, 120);
  const rowNumericCounts = Array.from({ length: sheet.rowCount }, () => 0);
  for (let r = 0; r < sheet.rowCount; r++) {
    const row = sheet.rows[r];
    if (!row) continue;
    let cnt = 0;
    for (let c = 0; c < maxCols; c++) {
      if (row[c]?.num !== null && row[c]?.num !== undefined) cnt++;
    }
    rowNumericCounts[r] = cnt;
  }
  for (let r = 0; r < sheet.rowCount; r++) {
    const row = sheet.rows[r];
    if (!row || (rowNumericCounts[r] ?? 0) < 6) continue;
    const prevSparse = r === 0 || (rowNumericCounts[r - 1] ?? 0) <= 2;
    if (!prevSparse) continue;
    const c0 = row[0];
    const c0IsLabelOrEmpty = !c0 || c0.num === null;
    if (!c0IsLabelOrEmpty) continue;
    const vals: number[] = [];
    for (let c = 1; c < maxCols; c++) {
      const cell = row[c];
      if (cell && cell.num !== null && !cell.formula) {
        vals.push(cell.num);
      }
    }
    if (vals.length < 6) continue;
    let strictlyInc = true;
    let strictlyDec = true;
    for (let k = 1; k < vals.length; k++) {
      const cur = vals[k] ?? 0;
      const prev = vals[k - 1] ?? 0;
      if (cur <= prev + 1e-12) strictlyInc = false;
      if (cur >= prev - 1e-12) strictlyDec = false;
    }
    if (strictlyInc || strictlyDec) {
      axisRows.add(r);
    }
  }
  return axisRows;
}

const BACKCALC_RE =
  /(?:(?:\$?[A-Z]{1,3}\$?\d+)\s*\*\s*([3-9])|([3-9])\s*\*\s*(?:\$?[A-Z]{1,3}\$?\d+))\s*-\s*\(?\s*\$?[A-Z]{1,3}\$?\d+\s*[+-]\s*\$?[A-Z]{1,3}\$?\d+/i;
const CONST_MULT_RE =
  /^(?:\$?([A-Z]{1,3})\$?(\d+)\*(\d+\.\d+)|(\d+\.\d+)\*\$?([A-Z]{1,3})\$?(\d+))$/i;
const RAND_FORMULA_RE =
  /\b(?:RAND|RANDBETWEEN|RANDARRAY|NORM\.?INV|NORMSINV)\s*\(/i;
const AVG_ADD_RE =
  /\b(?:AVERAGE|MEAN|MEDIAN|STDEV(?:\.[SP])?)\s*\([^)]+\)\s*([+-])\s*(\d+(?:\.\d+)?)/i;
const AVG_MUL_RE =
  /\b(?:AVERAGE|MEAN|MEDIAN)\s*\([^)]+\)\s*([*/])\s*(\d+(?:\.\d+)?)/i;
const SUSPICIOUS_COMMENT_RE =
  /\b(?:fake|adjust|tweak|change|fix|swap|copy|replace|reviewer|make\s+sig|p\s*<)/i;
const SYNTHETIC_CV_RE = /\b(?:sd|std|stdev|sem|se|err|error|cv)\b/i;
const ADJ_WALK_FRAC_RE = /^-?\d+\.(\d{4,10})$/;
const ADJ_WALK_REPEAT_RE = /(\d)\1{3,}$/;
const DECONV_ENVELOPE_RE =
  /\b(?:envelope|backg(?:roun)?d|baseline|fit\s*sum|total\s*fit|residual)\b/i;
const INT_EXP_RE = /[.eE]/;
const NON_DIGIT_RE = /[^0-9]/g;
const LEADING_ZERO_RE = /^0+/;
const LEADING_EQ_RE = /^=+/;
const WHITESPACE_RE = /\s+/g;
const PREFIX_TRAIL_RE = /[-_\s#]*\d+\s*$/;
const MULTI_DEC_RE = /^-?\d+\.(\d+)$/;

function analyzeSheets(
  filename: string,
  format: "xlsx" | "xls" | "csv",
  sheets: ParsedSheet[],
): SpreadsheetReport {
  const anomalies: SpreadsheetAnomaly[] = [];
  let formulaCount = 0;
  let numericCellCount = 0;
  let hiddenSheetCount = 0;
  const sheetByName = new Map<string, ParsedSheet>();
  const literalRuns: NumericRunInput[] = [];
  const fullColumnCloneKeys = new Set<string>();
  const unlabelledAxisColKeys = new Set<string>();
  const monotonicTimeAxisColKeys = new Set<string>();

  for (const sheet of sheets) {
    if (sheet.state !== "visible") {
      hiddenSheetCount++;
      anomalies.push({
        id: `hidden-${sheet.name}`,
        kind: "hidden_sheet",
        severity: sheet.state === "veryHidden" ? "CRITICAL" : "HIGH",
        sheet: sheet.name,
        location: `Worksheet "${sheet.name}"`,
        title: `${sheet.state === "veryHidden" ? "VeryHidden" : "Hidden"} worksheet exposed`,
        detail: `Workbook contains a ${sheet.state} sheet ("${sheet.name}") with ${sheet.rowCount} rows × ${sheet.colCount} columns. Hidden sheets sometimes hold original unedited data or generation formulas.`,
        cells: [],
      });
    }

    sheetByName.set(sheet.name, sheet);
    const backcalcHits: Array<{ ref: string; formula: string }> = [];
    const constMultHits: Array<{ ref: string; formula: string; factor: string }> = [];

    for (const row of sheet.rows) {
      for (const cell of row) {
        if (cell.formula) formulaCount++;
        if (cell.num !== null) numericCellCount++;

        if (cell.formula) {
          const normF = cell.formula.replace(LEADING_EQ_RE, "").trim();
          if (BACKCALC_RE.test(normF)) {
            cell.flags.push("backcalc_formula");
            backcalcHits.push({ ref: cell.ref, formula: normF });
          } else {
            const compactF = normF.replace(WHITESPACE_RE, "");
            const cm = CONST_MULT_RE.exec(compactF);
            if (cm) {
              const refCol = (cm[1] ?? cm[5] ?? "").toUpperCase();
              const refRow = parseInt(cm[2] ?? cm[6] ?? "0", 10);
              const factorStr = cm[3] ?? cm[4] ?? "";
              const k = Number(factorStr);
              const selfCol = indexToCol(cell.col);
              const isQuarterMult = Math.abs(k - Math.round(k * 4) / 4) < 1e-6;
              if (
                refRow === cell.row + 1 &&
                refCol !== selfCol &&
                Number.isFinite(k) &&
                k >= 0.25 &&
                k <= 1.99 &&
                Math.abs(k - 1) >= 0.005 &&
                !isQuarterMult
              ) {
                cell.flags.push("constant_multiplier_formula");
                constMultHits.push({ ref: cell.ref, formula: compactF, factor: factorStr });
              }
            }
          }
        }

        if (cell.formula && RAND_FORMULA_RE.test(cell.formula)) {
          cell.flags.push("random_formula");
          anomalies.push({
            id: `rand-${sheet.name}-${cell.ref}`,
            kind: "random_formula",
            severity: "CRITICAL",
            sheet: sheet.name,
            location: `${sheet.name}!${cell.ref}`,
            title: "Live random number generator formula",
            detail: `Cell ${cell.ref} contains live random formula =${cell.formula} (cached value: ${cell.value || "none"}).`,
            cells: [cell.ref],
          });
        }

        if (cell.formula) {
          const avgAdd = AVG_ADD_RE.exec(cell.formula);
          const avgMul = AVG_MUL_RE.exec(cell.formula);
          if (avgAdd && Number(avgAdd[2]) !== 0) {
            cell.flags.push("tweaked_formula");
            anomalies.push({
              id: `tweak-${sheet.name}-${cell.ref}`,
              kind: "tweaked_formula",
              severity: "CRITICAL",
              sheet: sheet.name,
              location: `${sheet.name}!${cell.ref}`,
              title: "Additive constant applied to summary formula",
              detail: `Cell ${cell.ref} adds or subtracts a constant on a summary statistic: =${cell.formula}.`,
              cells: [cell.ref],
            });
          } else if (
            avgMul &&
            Number(avgMul[2]) !== 1 &&
            !isPowerOfTen(Number(avgMul[2]))
          ) {
            cell.flags.push("tweaked_formula");
            anomalies.push({
              id: `tweak-${sheet.name}-${cell.ref}`,
              kind: "tweaked_formula",
              severity: "HIGH",
              sheet: sheet.name,
              location: `${sheet.name}!${cell.ref}`,
              title: "Non-decimal multiplier on summary formula",
              detail: `Cell ${cell.ref} scales a summary statistic by ${avgMul[2]}: =${cell.formula}. Verify whether this is a documented unit conversion.`,
              cells: [cell.ref],
            });
          }
        }

        if (cell.comment) {
          cell.flags.push("comment");
          if (SUSPICIOUS_COMMENT_RE.test(cell.comment)) {
            anomalies.push({
              id: `comment-${sheet.name}-${cell.ref}`,
              kind: "suspicious_comment",
              severity: "HIGH",
              sheet: sheet.name,
              location: `${sheet.name}!${cell.ref}`,
              title: "Workbook comment to review",
              detail: `Comment at ${cell.ref}: "${cell.comment.slice(0, 180)}"`,
              cells: [cell.ref],
            });
          }
        }
      }
    }

    if (backcalcHits.length >= 1) {
      const sample = backcalcHits
        .slice(0, 4)
        .map((h) => `${h.ref}: =${h.formula}`)
        .join("; ");
      anomalies.push({
        id: `backcalc-${sheet.name}`,
        kind: "backcalc_formula",
        severity: "CRITICAL",
        sheet: sheet.name,
        location: `${sheet.name}!${backcalcHits[0]?.ref ?? "A1"} (${backcalcHits.length} cell${backcalcHits.length === 1 ? "" : "s"})`,
        title: `Live replicate back-calculation formula (${backcalcHits.length} cell${backcalcHits.length === 1 ? "" : "s"})`,
        detail: `Worksheet "${sheet.name}" contains ${backcalcHits.length} live formula cell${backcalcHits.length === 1 ? "" : "s"} computing a value as N × target − (other cells) (e.g. ${sample}), consistent with back-calculating a replicate to hit a chosen mean.`,
        cells: backcalcHits.slice(0, 40).map((h) => h.ref),
      });
    }

    if (constMultHits.length >= 3) {
      const distinctFactors = [...new Set(constMultHits.map((h) => h.factor))].slice(0, 6);
      const sample = constMultHits
        .slice(0, 4)
        .map((h) => `${h.ref}: =${h.formula}`)
        .join("; ");
      anomalies.push({
        id: `const-mult-formula-${sheet.name}`,
        kind: "constant_multiplier_formula",
        severity: "CRITICAL",
        sheet: sheet.name,
        location: `${sheet.name}!${constMultHits[0]?.ref ?? "A1"} (${constMultHits.length} cells)`,
        title: `Live constant-multiplier scaling formulas (${constMultHits.length} cells; ×${distinctFactors.join(", ×")})`,
        detail: `Worksheet "${sheet.name}" contains ${constMultHits.length} live formulas scaling a same-row cell by a non-unit constant multiplier (e.g. ${sample}). Check the units, normalization and sample labels before counting the columns as independent measurements.`,
        cells: constMultHits.slice(0, 40).map((h) => h.ref),
      });
    }

    const numericCols: Array<{
      col: number;
      letter: string;
      header: string;
      rows: number[];
      vals: number[];
      rowToVal: Map<number, number>;
      hasFormula: boolean[];
      minRow: number;
      maxRow: number;
      isAxis: boolean;
      unlabelledAxis: boolean;
      monotonicTimeAxis: boolean;
    }> = [];

    const horizontalAxisRows = findHorizontalAxisHeaderRows(sheet);
    const metaFooterRows = new Uint8Array(sheet.rowCount);
    for (let r = 0; r < sheet.rowCount; r++) {
      if (isMetadataFooterRow(sheet, r)) metaFooterRows[r] = 1;
    }
    const colIsAxisHeader = new Uint8Array(sheet.colCount);
    const colIsToolpak = new Uint8Array(sheet.colCount);
    for (let c = 0; c < sheet.colCount; c++) {
      if (isPhysicalAxisHeader(sheet.headers[c] ?? "")) colIsAxisHeader[c] = 1;
      if (isDescriptiveStatsColumn(sheet, c)) colIsToolpak[c] = 1;
    }

    for (let c = 0; c < sheet.colCount; c++) {
      if (colIsToolpak[c] === 1) continue;
      const colLetterStr = indexToCol(c);
      const colHeaderStr = sheet.headers[c] || colLetterStr;
      const rIdx: number[] = [];
      const vals: number[] = [];
      const hasFormula: boolean[] = [];
      const rowToVal = new Map<number, number>();
      let runStart = -1;
      let runVals: number[] = [];
      const flushRun = () => {
        if (runVals.length >= 16 && !isGeometricGrid(runVals)) {
          literalRuns.push({
            sheet: sheet.name,
            colLetter: colLetterStr,
            header: colHeaderStr,
            startRow: runStart + 1,
            values: runVals,
            hasFormulaCells: false,
          });
        }
        runStart = -1;
        runVals = [];
      };
      for (let r = 0; r < sheet.rowCount; r++) {
        if (metaFooterRows[r] === 1 || horizontalAxisRows.has(r)) {
          flushRun();
          continue;
        }
        const cell = sheet.rows[r]?.[c];
        if (cell && cell.num !== null) {
          rIdx.push(r);
          vals.push(cell.num);
          hasFormula.push(Boolean(cell.formula));
          rowToVal.set(r, cell.num);
          if (!cell.formula) {
            if (runStart < 0) runStart = r;
            runVals.push(cell.num);
          } else {
            flushRun();
          }
        } else {
          flushRun();
        }
      }
      flushRun();
      if (vals.length >= 6) {
        const seenUniq = new Set<number>();
        let hasFiveUniq = false;
        for (let k = 0; k < vals.length; k++) {
          const rounded = Math.round((vals[k] ?? 0) * 1e6);
          seenUniq.add(rounded);
          if (seenUniq.size >= 5) {
            hasFiveUniq = true;
            break;
          }
        }
        if (!hasFiveUniq) continue;
        const firstDiff = (vals[1] ?? 0) - (vals[0] ?? 0);
        let exactUniformGrid = true;
        let nonDec = firstDiff >= -1e-9;
        let nonInc = firstDiff <= 1e-9;
        for (let k = 2; k < vals.length; k++) {
          const d = (vals[k] ?? 0) - (vals[k - 1] ?? 0);
          if (Math.abs(d - firstDiff) >= 1e-6) exactUniformGrid = false;
          if (d < -1e-9) nonDec = false;
          if (d > 1e-9) nonInc = false;
        }
        if (exactUniformGrid) continue;
        let roundedLinearAxis = false;
        if (vals.length >= 10 && (nonDec || nonInc)) {
          const nPts = vals.length;
          const mx = (nPts - 1) / 2;
          let sumV = 0;
          for (let k = 0; k < nPts; k++) sumV += vals[k] ?? 0;
          const my = sumV / nPts;
          let numI = 0;
          let denI = 0;
          let denV = 0;
          for (let k = 0; k < nPts; k++) {
            const di = k - mx;
            const dv = (vals[k] ?? 0) - my;
            numI += di * dv;
            denI += di * di;
            denV += dv * dv;
          }
          const linR = denI > 0 && denV > 0 ? numI / Math.sqrt(denI * denV) : 0;
          if (Math.abs(linR) > 0.99999) {
            const sl = numI / denI;
            const ic = my - sl * mx;
            let maxRes = 0;
            let minV = vals[0] ?? 0;
            let maxV = vals[0] ?? 0;
            for (let k = 0; k < nPts; k++) {
              const v = vals[k] ?? 0;
              if (v < minV) minV = v;
              if (v > maxV) maxV = v;
              const res = Math.abs(v - (sl * k + ic));
              if (res > maxRes) maxRes = res;
            }
            const spanV = maxV - minV;
            if (spanV > 1e-9 && maxRes / spanV < 5e-4) {
              roundedLinearAxis = true;
            }
          }
        }
        if (roundedLinearAxis) continue;
        let segmentedUniformGrid = false;
        const diffLen = vals.length - 1;
        if (diffLen >= 15 && (nonDec || nonInc)) {
          const stepCounts = new Map<number, number>();
          let bestCount = 0;
          for (let k = 1; k < vals.length; k++) {
            const d = (vals[k] ?? 0) - (vals[k - 1] ?? 0);
            if (Math.abs(d) <= 1e-9) continue;
            const key = Math.round(d * 1e5);
            const cnt = (stepCounts.get(key) ?? 0) + 1;
            stepCounts.set(key, cnt);
            if (cnt > bestCount) bestCount = cnt;
          }
          if (bestCount / diffLen >= 0.98) {
            segmentedUniformGrid = true;
          }
        }
        if (segmentedUniformGrid) continue;
        if (isGeometricGrid(vals)) continue;
        {
          const candidateCol = {
            col: c,
            letter: colLetterStr,
            header: colHeaderStr,
            rows: rIdx,
            vals,
          };
          const unlabelledAxis = isUnlabelledMonotonicAxis(candidateCol, sheet);
          const monotonicTimeAxis = isMonotonicTimeAxis(candidateCol);
          if (unlabelledAxis) {
            unlabelledAxisColKeys.add(`${sheet.name}:${candidateCol.letter}`);
          }
          if (monotonicTimeAxis) {
            monotonicTimeAxisColKeys.add(`${sheet.name}:${candidateCol.letter}`);
          }
          const header = sheet.headers[c] || indexToCol(c);
          numericCols.push({
            ...candidateCol,
            rowToVal,
            hasFormula,
            minRow: rIdx[0] ?? 0,
            maxRow: rIdx[rIdx.length - 1] ?? 0,
            isAxis: isPhysicalAxisHeader(header),
            unlabelledAxis,
            monotonicTimeAxis,
          });
        }
      }
    }

    const sheetExactClones: Array<{
      a: (typeof numericCols)[number];
      b: (typeof numericCols)[number];
      sharedRows: number[];
      flaggedCells: string[];
      n: number;
    }> = [];

    const sharedRowsBuf: number[] = [];
    const xsBuf: number[] = [];
    const ysBuf: number[] = [];

    for (let i = 0; i < numericCols.length; i++) {
      const a = numericCols[i];
      if (!a) continue;
      for (let j = i + 1; j < numericCols.length; j++) {
        const b = numericCols[j];
        if (!b) continue;
        if (a.maxRow < b.minRow || b.maxRow < a.minRow) continue;
        const ovStart = a.minRow > b.minRow ? a.minRow : b.minRow;
        const ovEnd = a.maxRow < b.maxRow ? a.maxRow : b.maxRow;
        if (ovEnd - ovStart + 1 < 6) continue;
        if (
          (a.isAxis && b.isAxis) ||
          (a.monotonicTimeAxis && b.monotonicTimeAxis)
        ) {
          continue;
        }
        const aRows = a.rows;
        const aVals = a.vals;
        const aHasF = a.hasFormula;
        const bRows = b.rows;
        const bVals = b.vals;
        const bHasF = b.hasFormula;
        sharedRowsBuf.length = 0;
        xsBuf.length = 0;
        ysBuf.length = 0;
        let exactMatches = 0;
        let formulaCellsA = 0;
        let formulaCellsB = 0;
        let sumDiff = 0;
        let sumX = 0;
        let sumY = 0;
        let minX = Infinity;
        let maxX = -Infinity;
        let pa = 0;
        let pb = 0;
        while (pa < aRows.length && pb < bRows.length) {
          const ra = aRows[pa] ?? -1;
          const rb = bRows[pb] ?? -1;
          if (ra === rb) {
            const av = aVals[pa] ?? 0;
            const bv = bVals[pb] ?? 0;
            sharedRowsBuf.push(ra);
            xsBuf.push(av);
            ysBuf.push(bv);
            const d = bv - av;
            if (Math.abs(d) < 1e-7) exactMatches++;
            sumDiff += d;
            sumX += av;
            sumY += bv;
            if (av < minX) minX = av;
            if (av > maxX) maxX = av;
            if (aHasF[pa]) formulaCellsA++;
            if (bHasF[pb]) formulaCellsB++;
            pa++;
            pb++;
          } else if (ra < rb) {
            pa++;
          } else {
            pb++;
          }
        }
        const nShared = xsBuf.length;
        if (nShared < 6) continue;
        const sharedRows = sharedRowsBuf;
        const xs = xsBuf;
        const ys = ysBuf;

        const buildFlaggedCells = () => {
          const out: string[] = [];
          const limit = Math.min(40, sharedRows.length);
          for (let k = 0; k < limit; k++) {
            const r = sharedRows[k] ?? 0;
            out.push(`${a.letter}${r + 1}`, `${b.letter}${r + 1}`);
          }
          return out;
        };

        const pushPairFlag = (flag: string) => {
          const limit = Math.min(40, sharedRows.length);
          for (let k = 0; k < limit; k++) {
            const r = sharedRows[k] ?? 0;
            sheet.rows[r]?.[a.col]?.flags.push(flag);
            sheet.rows[r]?.[b.col]?.flags.push(flag);
          }
        };

        if (exactMatches === nShared) {
          const aAxis = a.isAxis;
          const bAxis = b.isAxis;
          if (
            (aAxis && bAxis) ||
            (aAxis && b.header === b.letter) ||
            (bAxis && a.header === a.letter) ||
            (a.monotonicTimeAxis && b.monotonicTimeAxis) ||
            (a.unlabelledAxis && b.unlabelledAxis && Math.abs(b.col - a.col) >= 2) ||
            isMaxQuantRedundantPair(a.header, b.header)
          ) {
            continue;
          }
          const flaggedCells = buildFlaggedCells();
          pushPairFlag("cloned_column");
          fullColumnCloneKeys.add(`${sheet.name}:${a.letter}:${b.letter}`);
          sheetExactClones.push({
            a,
            b,
            sharedRows: sharedRows.slice(),
            flaggedCells,
            n: nShared,
          });
          continue;
        }

        const pairHasFormulas =
          formulaCellsA >= nShared * 0.5 ||
          formulaCellsB >= nShared * 0.5;

        const meanDiff = sumDiff / nShared;
        let maxShiftErr = 0;
        for (let k = 0; k < nShared; k++) {
          const err = Math.abs((ys[k] ?? 0) - (xs[k] ?? 0) - meanDiff);
          if (err > maxShiftErr) maxShiftErr = err;
        }
        const span = maxX - minX;
        if (span > 1e-6 && maxShiftErr < Math.min(1e-5, span * 1e-4)) {
          if (
            pairHasFormulas ||
            (a.isAxis && b.isAxis) ||
            (a.monotonicTimeAxis && b.monotonicTimeAxis) ||
            (a.unlabelledAxis && b.unlabelledAxis && Math.abs(b.col - a.col) >= 2) ||
            isGenomicCoordIntervalPair(a.header, b.header, xs, ys)
          ) {
            continue;
          }
          const flaggedCells = buildFlaggedCells();
          fullColumnCloneKeys.add(`${sheet.name}:${a.letter}:${b.letter}`);
          pushPairFlag("shifted_column");
          anomalies.push({
            id: `shift-${sheet.name}-${a.letter}-${b.letter}`,
            kind: "shifted_column",
            severity: "CRITICAL",
            sheet: sheet.name,
            location: `${sheet.name}!${a.letter}:${a.letter} & ${b.letter}:${b.letter}`,
            title: `Constant-shifted column (${b.header} = ${a.header} + ${meanDiff.toFixed(4)})`,
            detail: `Every value in ${b.letter} equals ${a.letter} shifted by constant ${meanDiff >= 0 ? "+" : ""}${meanDiff.toFixed(4)} across ${nShared} rows (max residual ${maxShiftErr.toExponential(2)}).`,
            cells: flaggedCells,
          });
          continue;
        }

        const meanX = sumX / nShared;
        const meanY = sumY / nShared;
        let num = 0;
        let denX = 0;
        let denY = 0;
        for (let k = 0; k < nShared; k++) {
          const dx = (xs[k] ?? 0) - meanX;
          const dy = (ys[k] ?? 0) - meanY;
          num += dx * dy;
          denX += dx * dx;
          denY += dy * dy;
        }
        const r = denX > 0 && denY > 0 ? num / Math.sqrt(denX * denY) : 0;
        if (
          Math.abs(r) > 0.99995 &&
          xs.length >= 10 &&
          !isNormalizedSiblingPair(a, b, sheet, sharedRows[0])
        ) {
          let maxLevIdx = 0;
          let maxLev = -1;
          for (let k = 0; k < xs.length; k++) {
            const dx = (xs[k] ?? 0) - meanX;
            const dy = (ys[k] ?? 0) - meanY;
            const lev = (dx * dx) / denX + (dy * dy) / denY;
            if (lev > maxLev) {
              maxLev = lev;
              maxLevIdx = k;
            }
          }
          let rLoo = r;
          if (xs.length >= 11) {
            const nLoo = xs.length - 1;
            const mxLoo = (meanX * xs.length - (xs[maxLevIdx] ?? 0)) / nLoo;
            const myLoo = (meanY * ys.length - (ys[maxLevIdx] ?? 0)) / nLoo;
            let numL = 0;
            let dxL = 0;
            let dyL = 0;
            for (let k = 0; k < xs.length; k++) {
              if (k === maxLevIdx) continue;
              const u = (xs[k] ?? 0) - mxLoo;
              const v = (ys[k] ?? 0) - myLoo;
              numL += u * v;
              dxL += u * u;
              dyL += v * v;
            }
            rLoo = dxL > 0 && dyL > 0 ? numL / Math.sqrt(dxL * dyL) : 0;
          }
          if (
            Math.abs(rLoo) <= 0.99 ||
            (maxLev > 0.9 && Math.abs(rLoo) <= 0.99995)
          ) {
            continue;
          }
          const d2x: number[] = [];
          const d2y: number[] = [];
          for (let k = 1; k < xs.length - 1; k++) {
            d2x.push((xs[k + 1] ?? 0) - 2 * (xs[k] ?? 0) + (xs[k - 1] ?? 0));
            d2y.push((ys[k + 1] ?? 0) - 2 * (ys[k] ?? 0) + (ys[k - 1] ?? 0));
          }
          let signChanges = 0;
          for (let k = 1; k < d2x.length; k++) {
            const cur = d2x[k] ?? 0;
            const prev = d2x[k - 1] ?? 0;
            if ((cur > 0 && prev < 0) || (cur < 0 && prev > 0)) {
              signChanges++;
            }
          }
          const m2x = d2x.reduce((s, v) => s + v, 0) / d2x.length;
          const m2y = d2y.reduce((s, v) => s + v, 0) / d2y.length;
          let num2 = 0;
          let den2x = 0;
          let den2y = 0;
          for (let k = 0; k < d2x.length; k++) {
            const ux = (d2x[k] ?? 0) - m2x;
            const uy = (d2y[k] ?? 0) - m2y;
            num2 += ux * uy;
            den2x += ux * ux;
            den2y += uy * uy;
          }
          const r2Raw =
            den2x > 1e-12 && den2y > 1e-12
              ? num2 / Math.sqrt(den2x * den2y)
              : 0;
          let r2 = r2Raw;
          if (
            d2x.length >= 8 &&
            Math.abs(r2Raw) > 0.85 &&
            den2x > 1e-12 &&
            den2y > 1e-12
          ) {
            let maxD2LevIdx = 0;
            let maxD2Lev = -1;
            for (let k = 0; k < d2x.length; k++) {
              const ux = (d2x[k] ?? 0) - m2x;
              const uy = (d2y[k] ?? 0) - m2y;
              const lev = (ux * ux) / den2x + (uy * uy) / den2y;
              if (lev > maxD2Lev) {
                maxD2Lev = lev;
                maxD2LevIdx = k;
              }
            }
            const n2Loo = d2x.length - 1;
            const m2xLoo =
              (m2x * d2x.length - (d2x[maxD2LevIdx] ?? 0)) / n2Loo;
            const m2yLoo =
              (m2y * d2y.length - (d2y[maxD2LevIdx] ?? 0)) / n2Loo;
            let num2L = 0;
            let dx2L = 0;
            let dy2L = 0;
            for (let k = 0; k < d2x.length; k++) {
              if (k === maxD2LevIdx) continue;
              const ux = (d2x[k] ?? 0) - m2xLoo;
              const uy = (d2y[k] ?? 0) - m2yLoo;
              num2L += ux * uy;
              dx2L += ux * ux;
              dy2L += uy * uy;
            }
            const r2Loo =
              dx2L > 1e-12 && dy2L > 1e-12
                ? num2L / Math.sqrt(dx2L * dy2L)
                : 0;
            if (Math.abs(r2Loo) < Math.abs(r2)) r2 = r2Loo;
          }
          const slope = num / denX;
          const intercept = meanY - slope * meanX;
          let maxAffineRes = 0;
          let minY = ys[0] ?? 0;
          let maxY = ys[0] ?? 0;
          let xNonDec = true;
          let xNonInc = true;
          for (let k = 0; k < xs.length; k++) {
            const xk = xs[k] ?? 0;
            const yk = ys[k] ?? 0;
            if (yk < minY) minY = yk;
            if (yk > maxY) maxY = yk;
            const res = Math.abs(yk - (slope * xk + intercept));
            if (res > maxAffineRes) maxAffineRes = res;
            if (k > 0) {
              const prevX = xs[k - 1] ?? 0;
              if (xk < prevX - 1e-9) xNonDec = false;
              if (xk > prevX + 1e-9) xNonInc = false;
            }
          }
          const ySpan = maxY - minY;
          const xSpan = maxX - minX;
          const relMaxResidual = ySpan > 1e-12 ? maxAffineRes / ySpan : 1;
          const qTolX = Math.max(0.025, xSpan * 2e-3);
          const qTolY = Math.max(0.025, ySpan * 2e-3);
          let flatCountX = 0;
          let flatCountY = 0;
          const distinctSmallX = new Set<string>();
          const distinctSmallY = new Set<string>();
          for (let k = 0; k < d2x.length; k++) {
            const vx = d2x[k] ?? 0;
            const vy = d2y[k] ?? 0;
            if (Math.abs(vx) <= qTolX) {
              flatCountX++;
              distinctSmallX.add(vx.toFixed(4));
            }
            if (Math.abs(vy) <= qTolY) {
              flatCountY++;
              distinctSmallY.add(vy.toFixed(4));
            }
          }
          const isPiecewiseLinearRamp =
            d2x.length >= 20 &&
            flatCountX / d2x.length >= 0.9 &&
            flatCountY / d2y.length >= 0.9 &&
            distinctSmallX.size <= 5 &&
            distinctSmallY.size <= 5;
          const revX = countDirectionReversals(xs);
          const revY = countDirectionReversals(ys);
          const hasOscillation = revX >= 3 && revY >= 3;
          const exactMonotonicAffineLock =
            !isPiecewiseLinearRamp &&
            Math.abs(r) > 0.999999 &&
            Math.abs(r2) > 0.9999 &&
            relMaxResidual < 1e-5 &&
            xs.length >= 20 &&
            !a.monotonicTimeAxis &&
            !b.monotonicTimeAxis &&
            !isPhysicalAxisHeader(a.header) &&
            !isPhysicalAxisHeader(b.header);
          const noisyMatch =
            !isPiecewiseLinearRamp &&
            (hasOscillation || exactMonotonicAffineLock) &&
            signChanges >= Math.max(3, Math.floor(d2x.length * 0.25)) &&
            Math.abs(r2) > 0.9;
          const oversampledExactMatch =
            !isPiecewiseLinearRamp &&
            hasOscillation &&
            !xNonDec &&
            !xNonInc &&
            signChanges >= Math.max(3, Math.floor(d2x.length * 0.05)) &&
            Math.abs(r2) > 0.995 &&
            relMaxResidual < 1e-3;
          if (noisyMatch || oversampledExactMatch) {
            if (pairHasFormulas) {
              continue;
            }
            if (
              (isPhysicalAxisHeader(a.header) && isPhysicalAxisHeader(b.header)) ||
              (a.monotonicTimeAxis && b.monotonicTimeAxis) ||
              isGenomicCoordIntervalPair(a.header, b.header, xs, ys)
            ) {
              continue;
            }
            if (
              isBenignSdSemPair(
                a.header,
                b.header,
                slope,
                intercept,
                Math.abs(b.col - a.col),
                ySpan,
              ) ||
              isBenignElectrochemMirrorOrPowerPair(
                a.header,
                b.header,
                slope,
                intercept,
                ySpan,
              ) ||
              isBenignModelFitOrPhysicalTransformPair(
                a.header,
                b.header,
                slope,
                intercept,
                ySpan,
              )
            ) {
              continue;
            }
            const isExactLock =
              Math.abs(r2) > 0.999 && relMaxResidual < 1e-4 && xs.length >= 20;
            const flaggedCells = buildFlaggedCells();
            pushPairFlag("shifted_column");
            anomalies.push({
              id: `affine-${sheet.name}-${a.letter}-${b.letter}`,
              kind: "shifted_column",
              severity: isExactLock ? "CRITICAL" : "HIGH",
              sheet: sheet.name,
              location: `${sheet.name}!${a.letter}:${a.letter} & ${b.letter}:${b.letter}`,
              title: `Affine-scaled noisy column pair (r = ${r.toFixed(6)}, r₂ = ${r2.toFixed(4)})`,
              detail: `Column ${b.letter} ("${b.header}") tracks ${slope.toFixed(4)} × ${a.letter} + ${intercept.toFixed(4)} across ${xs.length} rows with raw r = ${r.toFixed(6)}, 2nd-difference noise correlation r₂ = ${r2.toFixed(4)}, and relMaxResidual = ${relMaxResidual.toExponential(2)}.`,
              cells: flaggedCells,
            });
          }
        }
      }
    }

    const literalCols = numericCols.filter((nc) =>
      nc.rows.every((r) => !sheet.rows[r]?.[nc.col]?.formula),
    );
    const coveredShareCols = new Set<number>();
    for (let start = 0; start < literalCols.length; start++) {
      const startCol = literalCols[start];
      if (!startCol || coveredShareCols.has(startCol.col)) continue;
      for (const width of [6, 5, 4, 3]) {
        if (start + width > literalCols.length) continue;
        const grp = literalCols.slice(start, start + width);
        if (grp.some((g) => coveredShareCols.has(g.col))) continue;
        const firstCol = grp[0];
        const lastCol = grp[grp.length - 1];
        if (!firstCol || !lastCol) continue;
        if (lastCol.col - firstCol.col !== width - 1) continue;
        const rowMaps = grp.map((g) => {
          const m = new Map<number, number>();
          for (let k = 0; k < g.rows.length; k++) {
            const rv = g.rows[k];
            const vv = g.vals[k];
            if (rv !== undefined && vv !== undefined) m.set(rv, vv);
          }
          return m;
        });
        const rawCommonRows = firstCol.rows.filter((r) =>
          rowMaps.every((m) => {
            const v = m.get(r);
            return v !== undefined && v > 0;
          }),
        );
        const commonRows = longestContiguousRun(rawCommonRows);
        if (commonRows.length < 5) continue;
        const rowSums = commonRows.map((r) =>
          rowMaps.reduce((s, m) => s + (m.get(r) ?? 0), 0),
        );
        const meanSum = rowSums.reduce((s, v) => s + v, 0) / rowSums.length;
        let minSum = Infinity;
        let maxSum = -Infinity;
        for (let k = 0; k < rowSums.length; k++) {
          const sv = rowSums[k] ?? 0;
          if (sv < minSum) minSum = sv;
          if (sv > maxSum) maxSum = sv;
        }
        const sumSpan = maxSum - minSum;
        if (meanSum < 1e-9 || sumSpan / meanSum < 0.01) continue;
        const shareMeans: number[] = [];
        let maxShareSpread = 0;
        for (let ci = 0; ci < width; ci++) {
          const m = rowMaps[ci];
          if (!m) continue;
          const shares = commonRows.map(
            (r, ri) => (m.get(r) ?? 0) / (rowSums[ri] ?? 1),
          );
          const sm = shares.reduce((s, v) => s + v, 0) / shares.length;
          shareMeans.push(sm);
          let spread = 0;
          for (let k = 0; k < shares.length; k++) {
            const d = Math.abs((shares[k] ?? 0) - sm);
            if (d > spread) spread = d;
          }
          if (spread > maxShareSpread) maxShareSpread = spread;
        }
        if (
          maxShareSpread < 1e-3 &&
          shareMeans.every((sm) => sm > 0.01 && sm < 0.98)
        ) {
          for (const g of grp) coveredShareCols.add(g.col);
          const pctLabel = shareMeans
            .map((sm) => `${(sm * 100).toFixed(1)}%`)
            .join(" / ");
          const flaggedRowsSlice = commonRows.slice(0, 20);
          const flaggedCells = flaggedRowsSlice.flatMap((r) =>
            grp.map((g) => `${g.letter}${r + 1}`),
          );
          for (const r of flaggedRowsSlice) {
            const row = sheet.rows[r];
            if (!row) continue;
            for (const g of grp) {
              row[g.col]?.flags.push("constant_row_shares");
            }
          }
          anomalies.push({
            id: `const-shares-${sheet.name}-${firstCol.letter}-${lastCol.letter}`,
            kind: "constant_row_shares",
            severity: maxShareSpread < 1e-4 ? "CRITICAL" : "HIGH",
            sheet: sheet.name,
            location: `${sheet.name}!${firstCol.letter}:${lastCol.letter}`,
            title: `Fixed literal row shares across ${commonRows.length} rows (${pctLabel})`,
            detail: `Literal columns ${firstCol.letter}:${lastCol.letter} split each row's total into identical fixed proportions (${pctLabel}) across ${commonRows.length} rows with 0 formulas (max share spread ${maxShareSpread.toExponential(2)}), despite varying row sums. Check whether an undisclosed proportional allocation replaced independent layer/component measurements.`,
            cells: flaggedCells,
            meta: { literalOnly: true },
          });
          break;
        }
      }
    }

    for (let i = 0; i < numericCols.length; i++) {
      const a = numericCols[i];
      if (!a) continue;
      const mapA = a.rowToVal;
      for (let j = i + 1; j < numericCols.length; j++) {
        const b = numericCols[j];
        if (!b || Math.abs(b.col - a.col) > 6) continue;
        if (a.maxRow < b.minRow || b.maxRow < a.minRow) continue;
        const ovStart = a.minRow > b.minRow ? a.minRow : b.minRow;
        const ovEnd = a.maxRow < b.maxRow ? a.maxRow : b.maxRow;
        if (ovEnd - ovStart + 1 < 5) continue;
        if (a.isAxis && b.isAxis) continue;
        if (isNormalizedSiblingPair(a, b)) continue;
        if (coveredShareCols.has(a.col) && coveredShareCols.has(b.col)) continue;
        if (fullColumnCloneKeys.has(`${sheet.name}:${a.letter}:${b.letter}`)) continue;
        const mapB = b.rowToVal;
        const allShared: number[] = [];
        for (const br of b.rows) {
          const av = mapA.get(br);
          if (av !== undefined && Math.abs(av) >= 1e-9) allShared.push(br);
        }
        const sharedRows = longestContiguousRun(allShared);
        if (sharedRows.length < 5) continue;
        if (isNormalizedSiblingPair(a, b, sheet, sharedRows[0])) continue;
        const ratios: number[] = [];
        const xs: number[] = [];
        const ys: number[] = [];
        let hasFormula = false;
        let maxDecimalsB = 0;
        for (const r of sharedRows) {
          const cellA = sheet.rows[r]?.[a.col];
          const cellB = sheet.rows[r]?.[b.col];
          if (cellA?.formula || cellB?.formula) {
            hasFormula = true;
            break;
          }
          const av = mapA.get(r) ?? 0;
          const bv = mapB.get(r) ?? 0;
          xs.push(av);
          ys.push(bv);
          ratios.push(bv / av);
          const rawB = cellB?.value ?? "";
          const dotIdx = rawB.indexOf(".");
          if (dotIdx >= 0) {
            const dec = rawB.length - dotIdx - 1;
            if (dec > maxDecimalsB) maxDecimalsB = dec;
          }
        }
        if (hasFormula || sharedRows.length < 5) continue;
        let minXV = Infinity;
        let maxXV = -Infinity;
        let sumAbsX = 0;
        let minYV = Infinity;
        let maxYV = -Infinity;
        let sumR = 0;
        for (let k = 0; k < xs.length; k++) {
          const xv = xs[k] ?? 0;
          const yv = ys[k] ?? 0;
          if (xv < minXV) minXV = xv;
          if (xv > maxXV) maxXV = xv;
          sumAbsX += Math.abs(xv);
          if (yv < minYV) minYV = yv;
          if (yv > maxYV) maxYV = yv;
          sumR += ratios[k] ?? 0;
        }
        const xSpan = maxXV - minXV;
        const xMeanAbs = sumAbsX / xs.length;
        if (xMeanAbs < 1e-9 || xSpan / xMeanAbs < 0.01) continue;
        const meanR = sumR / ratios.length;
        if (Math.abs(meanR) < 1e-6 || Math.abs(meanR - 1) < 1e-3) continue;
        const ySpan = maxYV - minYV;
        if (
          isBenignSdSemPair(
            a.header,
            b.header,
            meanR,
            0,
            Math.abs(b.col - a.col),
            ySpan,
          ) ||
          isBenignElectrochemMirrorOrPowerPair(
            a.header,
            b.header,
            meanR,
            0,
            ySpan,
          )
        ) {
          continue;
        }
        let maxDev = 0;
        for (let k = 0; k < ratios.length; k++) {
          const d = Math.abs((ratios[k] ?? 0) - meanR);
          if (d > maxDev) maxDev = d;
        }
        const relSpread = maxDev / Math.abs(meanR);
        let roundedExactK: number | null = null;
        if (
          relSpread >= 1e-3 &&
          relSpread < 0.015 &&
          sharedRows.length >= 12 &&
          maxDecimalsB <= 2 &&
          xSpan / xMeanAbs >= 0.05
        ) {
          const scale = 10 ** maxDecimalsB;
          const candK = Math.round(meanR * 100) / 100;
          if (
            Math.abs(candK - 1) >= 0.005 &&
            xs.every((xv, idx) => {
              const expected = Math.round(candK * xv * scale) / scale;
              return Math.abs((ys[idx] ?? 0) - expected) <= 1e-9;
            })
          ) {
            roundedExactK = candK;
          }
        }
        const withinExactColLimit = Math.abs(b.col - a.col) <= 4;
        if ((withinExactColLimit && relSpread < 1e-3) || roundedExactK !== null) {
          const displayK = roundedExactK ?? meanR;
          const isSyntheticCv =
            roundedExactK === null &&
            Math.abs(meanR) <= 0.25 &&
            (SYNTHETIC_CV_RE.test(b.header) || relSpread < 1e-4);
          const flaggedRowsSlice = sharedRows.slice(0, 40);
          const flaggedCells = flaggedRowsSlice.flatMap((r) => [
            `${a.letter}${r + 1}`,
            `${b.letter}${r + 1}`,
          ]);
          for (const r of flaggedRowsSlice) {
            sheet.rows[r]?.[a.col]?.flags.push("constant_ratio");
            sheet.rows[r]?.[b.col]?.flags.push("constant_ratio");
          }
          anomalies.push({
            id: `const-ratio-${sheet.name}-${a.letter}-${b.letter}`,
            kind: "constant_ratio",
            severity: isSyntheticCv ? "CRITICAL" : "HIGH",
            sheet: sheet.name,
            location: `${sheet.name}!${a.letter}:${a.letter} → ${b.letter}:${b.letter}`,
            title: isSyntheticCv
              ? `Exact constant dispersion ratio (${b.header} = ${(meanR * 100).toFixed(2)}% × ${a.header})`
              : roundedExactK !== null
                ? `Exact rounded literal ratio (${b.letter} = round(${roundedExactK.toFixed(2)} × ${a.letter}, ${maxDecimalsB}))`
                : `Exact constant literal ratio (${b.letter} / ${a.letter} = ${meanR.toFixed(6)})`,
            detail:
              roundedExactK !== null
                ? `All ${sharedRows.length}/${sharedRows.length} literal values in ${b.letter} ("${b.header}") equal round(${roundedExactK.toFixed(2)} × ${a.letter} ("${a.header}"), ${maxDecimalsB}) with 0 formulas (relative spread ${relSpread.toExponential(2)}). Check whether one arm was scaled from another rather than measured independently.`
                : `Every literal value in ${b.letter} ("${b.header}") equals ${displayK.toFixed(6)} × ${a.letter} ("${a.header}") across ${sharedRows.length} rows with 0 formulas (relative spread ${relSpread.toExponential(2)}). Check whether an undisclosed constant CV or scaling factor was used instead of measured replicates.`,
            cells: flaggedCells,
            meta: { literalOnly: true },
          });
        }
      }
    }

    let walkCells = 0;
    let walkTotalPairs = 0;
    let walkAdjPairs = 0;
    const walkRefs: string[] = [];
    const walkCellObjs: SheetCell[] = [];
    const walkSamples: string[] = [];
    const sheetAxisCols = new Set(
      numericCols
        .filter((nc) => nc.isAxis || nc.unlabelledAxis)
        .map((nc) => nc.col),
    );
    for (let r = 0; r < sheet.rowCount; r++) {
      if (metaFooterRows[r] === 1) continue;
      const row = sheet.rows[r];
      if (!row) continue;
      for (let c = 0; c < row.length; c++) {
        if (sheetAxisCols.has(c) || colIsAxisHeader[c] === 1) continue;
        const cell = row[c];
        if (!cell || cell.num === null || cell.formula) continue;
        const raw = cell.value.trim();
        const fm = ADJ_WALK_FRAC_RE.exec(raw);
        const frac = fm?.[1];
        if (!frac) continue;
        if (frac.length >= 6 && ADJ_WALK_REPEAT_RE.test(frac)) continue;
        walkCells++;
        if (walkRefs.length < 40) {
          walkRefs.push(cell.ref);
          walkCellObjs.push(cell);
        }
        let cellAdj = 0;
        for (let k = 0; k < frac.length - 1; k++) {
          walkTotalPairs++;
          if (Math.abs(frac.charCodeAt(k + 1) - frac.charCodeAt(k)) === 1) {
            walkAdjPairs++;
            cellAdj++;
          }
        }
        if (cellAdj >= 2 && walkSamples.length < 5) {
          walkSamples.push(`${cell.ref}=${raw}`);
        }
      }
    }
    if (walkCells >= 5 && walkTotalPairs >= 20) {
      const walkRate = walkAdjPairs / walkTotalPairs;
      const walkZ =
        (walkAdjPairs - 0.18 * walkTotalPairs) /
        Math.sqrt(walkTotalPairs * 0.18 * 0.82);
      if (walkRate >= 0.38 && walkZ >= 4.2) {
        for (const cell of walkCellObjs) {
          cell.flags.push("adjacent_key_walk");
        }
        anomalies.push({
          id: `adj-walk-${sheet.name}`,
          kind: "adjacent_key_walk",
          severity: walkZ >= 6.0 && walkRate >= 0.45 ? "CRITICAL" : "HIGH",
          sheet: sheet.name,
          location: `${sheet.name}!${walkRefs[0] ?? "A1"} (${walkCells} cells)`,
          title: `Sheet-wide adjacent-key decimal walk (${(walkRate * 100).toFixed(1)}% vs 18.0% null, z = ${walkZ.toFixed(1)})`,
          detail: `Across ${walkCells} literal 4–10 dp cells on "${sheet.name}", ${walkAdjPairs}/${walkTotalPairs} (${(walkRate * 100).toFixed(1)}%) consecutive fractional digit pairs differ by 1 vs 18.0% uniform expectation (z = ${walkZ.toFixed(2)}; e.g. ${walkSamples.join(", ")}).`,
          cells: walkRefs,
          meta: { literalOnly: true },
        });
      }
    }

    const tailCandidates = literalCols.filter(
      (nc) =>
        nc.vals.length >= 6 &&
        nc.vals.length <= 400 &&
        !nc.isAxis &&
        !nc.unlabelledAxis,
    );
    for (let i = 0; i < tailCandidates.length; i++) {
      const a = tailCandidates[i];
      if (!a) continue;
      const mapA = new Map<number, { val: number; raw: string }>();
      for (let k = 0; k < a.rows.length; k++) {
        const rv = a.rows[k];
        const vv = a.vals[k];
        if (rv === undefined || vv === undefined) continue;
        const cell = sheet.rows[rv]?.[a.col];
        if (cell && !cell.formula && hasGenuineFourDecimals(vv, cell.value)) {
          mapA.set(rv, { val: vv, raw: cell.value });
        }
      }
      if (mapA.size < 6) continue;
      for (let j = i + 1; j < tailCandidates.length; j++) {
        const b = tailCandidates[j];
        if (!b) continue;
        if (a.maxRow < b.minRow || b.maxRow < a.minRow) continue;
        const ovStart = a.minRow > b.minRow ? a.minRow : b.minRow;
        const ovEnd = a.maxRow < b.maxRow ? a.maxRow : b.maxRow;
        if (ovEnd - ovStart + 1 < 6) continue;
        if (fullColumnCloneKeys.has(`${sheet.name}:${a.letter}:${b.letter}`)) continue;
        const matchedRows: number[] = [];
        const diffsByRow = new Map<number, number>();
        const tailsByRow = new Map<number, number>();
        for (let k = 0; k < b.rows.length; k++) {
          const rv = b.rows[k];
          const bv = b.vals[k];
          if (rv === undefined || bv === undefined) continue;
          const entryA = mapA.get(rv);
          if (!entryA) continue;
          const cellB = sheet.rows[rv]?.[b.col];
          if (!cellB || cellB.formula || !hasGenuineFourDecimals(bv, cellB.value)) continue;
          const diff = bv - entryA.val;
          if (Math.abs(diff) <= 1e-6) continue;
          const scaledDiff = diff * 100;
          if (Math.abs(scaledDiff - Math.round(scaledDiff)) < 2e-3) {
            matchedRows.push(rv);
            diffsByRow.set(rv, Math.round(scaledDiff));
            tailsByRow.set(rv, Math.round((Math.abs(entryA.val) * 100000) % 1000));
          }
        }
        const run = longestContiguousRun(matchedRows);
        if (run.length < 6) continue;
        const distinctShifts = new Set(run.map((r) => diffsByRow.get(r))).size;
        const distinctTails = new Set(run.map((r) => tailsByRow.get(r))).size;
        if (distinctShifts < 3 || distinctTails < 5) continue;
        const allIntegerShifts = run.every((r) => ((diffsByRow.get(r) ?? 0) % 100) === 0);
        const modLabel = allIntegerShifts ? "1.0 (integer)" : "0.01";
        const firstRow = (run[0] ?? 0) + 1;
        const lastRow = (run[run.length - 1] ?? 0) + 1;
        const runSlice = run.slice(0, 40);
        const flaggedCells = runSlice.flatMap((r) => [
          `${a.letter}${r + 1}`,
          `${b.letter}${r + 1}`,
        ]);
        for (const r of runSlice) {
          sheet.rows[r]?.[a.col]?.flags.push("shared_decimal_tails");
          sheet.rows[r]?.[b.col]?.flags.push("shared_decimal_tails");
        }
        const shiftSample = run
          .slice(0, 4)
          .map((r) => {
            const s = (diffsByRow.get(r) ?? 0) / 100;
            return `${s >= 0 ? "+" : ""}${allIntegerShifts ? s.toFixed(0) : s.toFixed(2)}`;
          })
          .join(", ");
        anomalies.push({
          id: `shared-tails-${sheet.name}-${a.letter}-${b.letter}`,
          kind: "shared_decimal_tails",
          severity: "CRITICAL",
          sheet: sheet.name,
          location: `${sheet.name}!${a.letter}${firstRow}:${a.letter}${lastRow} & ${b.letter}${firstRow}:${b.letter}${lastRow}`,
          title: `Shared ≥4-dp decimal tails modulo ${modLabel} across ${run.length} contiguous rows`,
          detail: `Literal columns ${a.letter} ("${a.header}") and ${b.letter} ("${b.header}") differ by exact multiples of ${modLabel} across ${run.length} contiguous rows (${distinctShifts} distinct shifts: ${shiftSample}; ${distinctTails} distinct 3-digit tails, 0 formulas), indicating shared fractional tails with hand-edited leading digits.`,
          cells: flaggedCells,
          meta: { literalOnly: true },
        });
      }
    }

    for (const col of literalCols) {
      if (col.isAxis) continue;
      let hiPrecCount = 0;
      let totalPairs = 0;
      let adj1Pairs = 0;
      let longRunCells = 0;
      const runSampleVals: string[] = [];
      const hiPrecCells: SheetCell[] = [];
      for (const r of col.rows) {
        const cell = sheet.rows[r]?.[col.col];
        if (!cell || cell.formula) continue;
        let digits = cell.value.replace(NON_DIGIT_RE, "").replace(LEADING_ZERO_RE, "");
        if (digits.length >= 15) digits = digits.slice(0, digits.length - 2);
        if (digits.length < 8) continue;
        hiPrecCount++;
        if (hiPrecCells.length < 40) hiPrecCells.push(cell);
        let run = 1;
        let maxRun = 1;
        for (let k = 0; k < digits.length - 1; k++) {
          totalPairs++;
          if (Math.abs(digits.charCodeAt(k + 1) - digits.charCodeAt(k)) === 1) {
            adj1Pairs++;
            run++;
            if (run > maxRun) maxRun = run;
          } else {
            run = 1;
          }
        }
        if (maxRun >= 5) {
          longRunCells++;
          if (runSampleVals.length < 3) runSampleVals.push(cell.value);
        }
      }
      if (hiPrecCount < 8 || totalPairs < 80 || longRunCells < 2) continue;
      const adjRate = adj1Pairs / totalPairs;
      const zScore =
        (adj1Pairs - 0.18 * totalPairs) / Math.sqrt(totalPairs * 0.18 * 0.82);
      if (adjRate >= 0.27 && zScore >= 4.0) {
        const flaggedCells = hiPrecCells.map((cell) => cell.ref);
        for (const cell of hiPrecCells) {
          cell.flags.push("keyboard_digit_run");
        }
        anomalies.push({
          id: `kbd-run-${sheet.name}-${col.letter}`,
          kind: "keyboard_digit_run",
          severity: "MEDIUM",
          sheet: sheet.name,
          location: `${sheet.name}!${col.letter}:${col.letter}`,
          title: `Excess sequential adjacent digits in ${col.header} (${(adjRate * 100).toFixed(1)}%)`,
          detail: `Column ${col.letter} ("${col.header}") has ${adj1Pairs}/${totalPairs} adjacent digit pairs differing by 1 (${(adjRate * 100).toFixed(1)}%) across ${hiPrecCount} high-precision literal cells, with ${longRunCells} cells containing ≥5-digit sequential runs (e.g. ${runSampleVals.join(", ")}).`,
          cells: flaggedCells,
          meta: { literalOnly: true },
        });
      }
    }

    for (let start = 0; start + 2 < literalCols.length; start++) {
      const c1 = literalCols[start];
      const c2 = literalCols[start + 1];
      const c3 = literalCols[start + 2];
      if (!c1 || !c2 || !c3) continue;
      if (c2.col !== c1.col + 1 || c3.col !== c2.col + 1) continue;
      if (
        isPhysicalAxisHeader(c1.header) ||
        isPhysicalAxisHeader(c2.header) ||
        isPhysicalAxisHeader(c3.header)
      ) {
        continue;
      }
      const m1 = new Map<number, number>();
      const m2 = new Map<number, number>();
      const m3 = new Map<number, number>();
      for (let k = 0; k < c1.rows.length; k++) {
        const rv = c1.rows[k];
        const vv = c1.vals[k];
        if (rv !== undefined && vv !== undefined) m1.set(rv, vv);
      }
      for (let k = 0; k < c2.rows.length; k++) {
        const rv = c2.rows[k];
        const vv = c2.vals[k];
        if (rv !== undefined && vv !== undefined) m2.set(rv, vv);
      }
      for (let k = 0; k < c3.rows.length; k++) {
        const rv = c3.rows[k];
        const vv = c3.vals[k];
        if (rv !== undefined && vv !== undefined) m3.set(rv, vv);
      }
      const templateCounts = new Map<string, number[]>();
      const validRows: number[] = [];
      const r1Vals: number[] = [];
      for (const r of c1.rows) {
        const v1 = m1.get(r);
        const v2 = m2.get(r);
        const v3 = m3.get(r);
        if (
          v1 === undefined ||
          v2 === undefined ||
          v3 === undefined ||
          Math.abs(v1) < 1e-6
        ) {
          continue;
        }
        const q2 = v2 / v1;
        const q3 = v3 / v1;
        if (!Number.isFinite(q2) || !Number.isFinite(q3)) continue;
        validRows.push(r);
        r1Vals.push(v1);
        if (
          Math.abs(q2 - 1) < 0.025 ||
          Math.abs(q3 - 1) < 0.025 ||
          Math.abs(q2 - q3) < 0.05 ||
          (q2 - 1) * (q3 - 1) >= 0 ||
          Math.abs((q2 + q3) / 2 - 1) > 0.025
        ) {
          continue;
        }
        const k2 = (Math.round(q2 * 100) / 100).toFixed(2);
        const k3 = (Math.round(q3 * 100) / 100).toFixed(2);
        const key = `${k2}/${k3}`;
        const list = templateCounts.get(key) ?? [];
        list.push(r);
        templateCounts.set(key, list);
      }
      if (validRows.length < 10) continue;
      let minR1 = Infinity;
      let maxR1 = -Infinity;
      let sumAbsR1 = 0;
      for (let k = 0; k < r1Vals.length; k++) {
        const rv = r1Vals[k] ?? 0;
        if (rv < minR1) minR1 = rv;
        if (rv > maxR1) maxR1 = rv;
        sumAbsR1 += Math.abs(rv);
      }
      const r1Span = maxR1 - minR1;
      const r1Mean = sumAbsR1 / r1Vals.length;
      if (r1Mean < 1e-9 || r1Span / r1Mean < 0.1) continue;
      const ranked = [...templateCounts.entries()].toSorted(
        (u, v) => v[1].length - u[1].length,
      );
      const top3 = ranked.slice(0, 3).filter(([, rows]) => rows.length >= 3);
      const top3Matched = top3.reduce((s, [, rows]) => s + rows.length, 0);
      const top1Count = top3[0]?.[1].length ?? 0;
      const coverage = top3Matched / validRows.length;
      if (
        (top3Matched >= 8 && top1Count >= 4 && coverage >= 0.55) ||
        (top1Count >= 8 && top3Matched >= 14 && coverage >= 0.35)
      ) {
        const matchedRows = top3.flatMap(([, rows]) => rows).slice(0, 20);
        const flaggedCells = matchedRows.flatMap((r) => [
          `${c1.letter}${r + 1}`,
          `${c2.letter}${r + 1}`,
          `${c3.letter}${r + 1}`,
        ]);
        for (const r of matchedRows) {
          const row = sheet.rows[r];
          if (!row) continue;
          row[c1.col]?.flags.push("fixed_triplet_ratios");
          row[c2.col]?.flags.push("fixed_triplet_ratios");
          row[c3.col]?.flags.push("fixed_triplet_ratios");
        }
        const tplSummary = top3
          .map(([key, rows]) => `(${key.replace("/", ", ")}) ×${rows.length}`)
          .join(", ");
        anomalies.push({
          id: `triplet-ratio-${sheet.name}-${c1.letter}-${c3.letter}`,
          kind: "fixed_triplet_ratios",
          severity: "MEDIUM",
          sheet: sheet.name,
          location: `${sheet.name}!${c1.letter}:${c3.letter}`,
          title: `Repeating fixed-ratio replicate triplets (${top3Matched}/${validRows.length} rows match top ${top3.length} templates)`,
          detail: `Literal triplet block ${c1.letter}:${c3.letter} ("${c1.header}") repeats fixed (rep2/rep1, rep3/rep1) ratio templates across ${top3Matched}/${validRows.length} rows (${(coverage * 100).toFixed(1)}%, 0 formulas): ${tplSummary}. Check whether replicates were generated via fixed multipliers around replicate 1.`,
          cells: flaggedCells,
          meta: { literalOnly: true },
        });
        start += 2;
      }
    }

    const halfSplitByLen = new Map<
      number,
      Array<{
        col: (typeof literalCols)[number];
        rows: number[];
        topVals: number[];
        ratios: number[];
      }>
    >();
    for (const nc of literalCols) {
      if (isPhysicalAxisHeader(nc.header)) continue;
      const runRows = longestContiguousRun(nc.rows);
      if (runRows.length < 16 || runRows.length > 100 || runRows.length % 2 !== 0) continue;
      const half = runRows.length / 2;
      const valByRow = new Map<number, number>();
      for (let k = 0; k < nc.rows.length; k++) {
        const rv = nc.rows[k];
        const vv = nc.vals[k];
        if (rv !== undefined && vv !== undefined) valByRow.set(rv, vv);
      }
      const vs = runRows.map((r) => valByRow.get(r) ?? 0);
      let nonDec = true;
      let nonInc = true;
      for (let k = 1; k < vs.length; k++) {
        if ((vs[k] ?? 0) < (vs[k - 1] ?? 0) - 1e-9) nonDec = false;
        if ((vs[k] ?? 0) > (vs[k - 1] ?? 0) + 1e-9) nonInc = false;
      }
      if (nonDec || nonInc) continue;
      const topVals = vs.slice(0, half);
      if (topVals.some((v) => Math.abs(v) < 1e-9)) continue;
      const ratios = topVals.map((v, idx) =>
        Math.round(((vs[half + idx] ?? 0) / v) * 1000) / 1000,
      );
      const nonUnitCount = ratios.filter((rv) => rv >= 0.5 && rv <= 2.0 && Math.abs(rv - 1) > 0.003).length;
      if (new Set(ratios).size < 3 || nonUnitCount < half * 0.5) continue;
      const bucket = halfSplitByLen.get(half) ?? [];
      bucket.push({ col: nc, rows: runRows, topVals, ratios });
      halfSplitByLen.set(half, bucket);
    }

    for (const [half, grp] of halfSplitByLen.entries()) {
      if (grp.length < 3) continue;
      const topAbsRs: number[] = [];
      for (let i = 0; i < grp.length; i++) {
        const gi = grp[i];
        if (!gi) continue;
        for (let j = i + 1; j < grp.length; j++) {
          const gj = grp[j];
          if (!gj) continue;
          const xs = gi.topVals;
          const ys = gj.topVals;
          const mx = xs.reduce((s, v) => s + v, 0) / xs.length;
          const my = ys.reduce((s, v) => s + v, 0) / ys.length;
          let num = 0;
          let dx = 0;
          let dy = 0;
          for (let k = 0; k < xs.length; k++) {
            const u = (xs[k] ?? 0) - mx;
            const v = (ys[k] ?? 0) - my;
            num += u * v;
            dx += u * u;
            dy += v * v;
          }
          topAbsRs.push(dx > 1e-12 && dy > 1e-12 ? Math.abs(num / Math.sqrt(dx * dy)) : 1);
        }
      }
      topAbsRs.sort((u, v) => u - v);
      const medianTopR = topAbsRs[Math.floor(topAbsRs.length / 2)] ?? 1;
      if (medianTopR >= 0.85) continue;

      const modal: number[] = [];
      for (let i = 0; i < half; i++) {
        const counts = new Map<number, number>();
        for (const item of grp) {
          const rv = item.ratios[i] ?? 1;
          counts.set(rv, (counts.get(rv) ?? 0) + 1);
        }
        let bestVal = 1;
        let bestCnt = -1;
        for (const [rv, cnt] of counts.entries()) {
          if (cnt > bestCnt) {
            bestCnt = cnt;
            bestVal = rv;
          }
        }
        modal.push(bestVal);
      }
      if (new Set(modal).size < 3) continue;
      let matched = 0;
      const totalCells = grp.length * half;
      for (const item of grp) {
        for (let i = 0; i < half; i++) {
          if (Math.abs((item.ratios[i] ?? 0) - (modal[i] ?? 0)) <= 0.0025) matched++;
        }
      }
      if (matched / totalCells >= 0.72) {
        const firstCol = grp[0]?.col.letter ?? "";
        const lastCol = grp[grp.length - 1]?.col.letter ?? "";
        const grpSlice = grp.slice(0, 6);
        const flaggedCells = grpSlice.flatMap((item) =>
          item.rows.slice(half, half + 6).map((r) => `${item.col.letter}${r + 1}`),
        );
        for (const item of grpSlice) {
          const rSlice = item.rows.slice(half, half + 6);
          for (const r of rSlice) {
            sheet.rows[r]?.[item.col.col]?.flags.push("half_split_template");
          }
        }
        anomalies.push({
          id: `half-split-${sheet.name}-${firstCol}-${lastCol}-${half}`,
          kind: "half_split_template",
          severity: "CRITICAL",
          sheet: sheet.name,
          location: `${sheet.name}!${firstCol}:${lastCol}`,
          title: `Within-column half-split shared multiplier template (${matched}/${totalCells} bottom-half cells across ${grp.length} columns)`,
          detail: `Across ${grp.length} distinct literal columns (median top-half |r| = ${medianTopR.toFixed(2)}, 0 formulas), ${matched}/${totalCells} (${((matched / totalCells) * 100).toFixed(1)}%) bottom-half rows match top-half rows scaled by one shared ${half}-element multiplier template (${modal.slice(0, 6).join(", ")}…).`,
          cells: flaggedCells,
          meta: { literalOnly: true },
        });
      }
    }

    const rowSdEntries: Array<{
      r: number;
      sd: number;
      sdKey: string;
      mean: number;
      refs: string[];
      cells: SheetCell[];
    }> = [];
    const rowSumModEntries: Array<{
      r: number;
      sum: number;
      dist: number;
      refs: string[];
      cells: SheetCell[];
    }> = [];
    let eligibleSumModRows = 0;

    if (sheet.rowCount <= 120) {
      for (let r = 1; r < sheet.rowCount; r++) {
        if (isMetadataFooterRow(sheet, r)) continue;
        const row = sheet.rows[r];
        if (!row) continue;
        const litNums: Array<{ col: number; val: number; ref: string; cell: SheetCell }> = [];
        for (let c = 1; c < row.length; c++) {
          const cell = row[c];
          if (cell && cell.num !== null && !cell.formula) {
            litNums.push({ col: c, val: cell.num, ref: cell.ref, cell });
          }
        }
        if (litNums.length >= 4) {
          const first4 = litNums.slice(0, 4);
          const hasHighPrec = first4.some(
            (x) => Math.abs(x.val * 100 - Math.round(x.val * 100)) > 1e-4,
          );
          if (hasHighPrec) {
            const m4 = first4.reduce((s, x) => s + x.val, 0) / 4;
            const sd4 = Math.sqrt(
              first4.reduce((s, x) => s + (x.val - m4) * (x.val - m4), 0) / 4,
            );
            if (sd4 > 0.001) {
              rowSdEntries.push({
                r,
                sd: sd4,
                sdKey: sd4.toFixed(4),
                mean: m4,
                refs: first4.map((x) => x.ref),
                cells: first4.map((x) => x.cell),
              });
            }
          }
        }
        if (litNums.length >= 12) {
          const tail8 = litNums.slice(-8);
          const hasHighPrec = tail8.some(
            (x) => Math.abs(x.val * 100 - Math.round(x.val * 100)) > 1e-4,
          );
          if (hasHighPrec) {
            eligibleSumModRows++;
            const s8 = tail8.reduce((s, x) => s + x.val, 0);
            const dist = Math.abs(s8 * 10 - Math.round(s8 * 10));
            if (dist <= 0.002) {
              rowSumModEntries.push({
                r,
                sum: s8,
                dist,
                refs: tail8.map((x) => x.ref),
                cells: tail8.map((x) => x.cell),
              });
            }
          }
        }
      }
    }

    if (rowSdEntries.length >= 3 && rowSdEntries.length <= 20) {
      const byKey = new Map<string, typeof rowSdEntries>();
      for (const e of rowSdEntries) {
        const list = byKey.get(e.sdKey) ?? [];
        list.push(e);
        byKey.set(e.sdKey, list);
      }
      for (const [sdKey, grp] of byKey.entries()) {
        if (grp.length < 3) continue;
        let minSd = Infinity;
        let maxSd = -Infinity;
        for (let k = 0; k < grp.length; k++) {
          const sv = grp[k]?.sd ?? 0;
          if (sv < minSd) minSd = sv;
          if (sv > maxSd) maxSd = sv;
        }
        const spread = maxSd - minSd;
        if (spread < 5e-5) {
          const cellsSlice = grp.flatMap((x) => x.cells).slice(0, 40);
          const refs = cellsSlice.map((cell) => cell.ref);
          for (const cell of cellsSlice) {
            cell.flags.push("constant_group_sd");
          }
          anomalies.push({
            id: `const-sd-${sheet.name}-${sdKey}`,
            kind: "constant_group_sd",
            severity: "MEDIUM",
            sheet: sheet.name,
            location: `${sheet.name}!rows ${grp.map((x) => x.r + 1).join(",")}`,
            title: `Similar population SD for the first four values (${sdKey}) across ${grp.length}/${rowSdEntries.length} rows`,
            detail: `${grp.length} of ${rowSdEntries.length} rows have a population SD for their first four numeric literals near ${sdKey} (spread ${spread.toExponential(2)}; means ${grp.map((x) => x.mean.toFixed(4)).join(", ")}). Check whether these columns represent replicates and whether normalization explains the pattern.`,
            cells: refs,
            meta: { literalOnly: true },
          });
          break;
        }
      }
    }

    if (
      rowSumModEntries.length >= 4 &&
      eligibleSumModRows > 0 &&
      rowSumModEntries.length / eligibleSumModRows >= 0.75
    ) {
      const cellsSlice = rowSumModEntries.flatMap((x) => x.cells).slice(0, 48);
      const refs = cellsSlice.map((cell) => cell.ref);
      for (const cell of cellsSlice) {
        cell.flags.push("exact_sum_modulus");
      }
      anomalies.push({
        id: `sum-mod-${sheet.name}`,
        kind: "exact_sum_modulus",
        severity: "MEDIUM",
        sheet: sheet.name,
        location: `${sheet.name}!rows ${rowSumModEntries.map((x) => x.r + 1).join(",")}`,
        title: `Sums near multiples of 0.1 across ${rowSumModEntries.length}/${eligibleSumModRows} rows`,
        detail: `${rowSumModEntries.length} of ${eligibleSumModRows} eligible rows have a sum within 0.0002 of a multiple of 0.1 for their last eight numeric literals (${rowSumModEntries.map((x) => x.sum.toFixed(4)).join(", ")}). Check the column definitions, rounding and normalization before interpreting this pattern.`,
        cells: refs,
        meta: { literalOnly: true },
      });
    }

    if (sheet.rowCount >= 10 && sheet.colCount >= 12 && sheet.rowCount <= 400) {
      const prefixGroups = new Map<
        string,
        Array<{ r: number; label: string }>
      >();
      for (let r = 1; r < sheet.rowCount; r++) {
        if (isMetadataFooterRow(sheet, r)) continue;
        const row = sheet.rows[r];
        if (!row) continue;
        const rawLabel =
          (row[0]?.num === null && row[0]?.value.trim()) ||
          (row[1]?.num === null && row[1]?.value.trim()) ||
          "";
        if (!rawLabel || rawLabel.length > 48) continue;
        const prefix = rawLabel
          .replace(PREFIX_TRAIL_RE, "")
          .trim()
          .toLowerCase();
        if (prefix.length < 2) continue;
        const grp = prefixGroups.get(prefix) ?? [];
        grp.push({ r, label: rawLabel });
        prefixGroups.set(prefix, grp);
      }

      for (const [prefix, entries] of prefixGroups.entries()) {
        if (entries.length < 8 || entries.length > 60) continue;
        const featureCols: number[] = [];
        for (let c = 1; c < sheet.colCount; c++) {
          const vals: number[] = [];
          let ok = true;
          for (const e of entries) {
            const cell = sheet.rows[e.r]?.[c];
            if (!cell || cell.num === null || cell.formula) {
              ok = false;
              break;
            }
            vals.push(cell.num);
          }
          if (!ok) continue;
          const uniq = new Set(vals.map((v) => v.toFixed(5))).size;
          if (uniq >= Math.min(6, Math.floor(entries.length * 0.6))) {
            featureCols.push(c);
          }
        }
        if (featureCols.length < 10) continue;

        const rawMatrix = entries.map((e) =>
          featureCols.map((c) => sheet.rows[e.r]?.[c]?.num ?? 0),
        );
        const colScales = featureCols.map((_, j) => {
          let mx = 0;
          for (let k = 0; k < rawMatrix.length; k++) {
            const av = Math.abs(rawMatrix[k]?.[j] ?? 0);
            if (av > mx) mx = av;
          }
          return mx > 1e-12 ? mx : 1;
        });
        const normMatrix = rawMatrix.map((row) =>
          row.map((v, j) => v / (colScales[j] ?? 1)),
        );

        const nRows = entries.length;
        const candidateBases: Array<[number, number, number]> = [
          [nRows - 3, nRows - 2, nRows - 1],
          [0, 1, 2],
        ];
        const dist2 = (i: number, j: number) => {
          const a = normMatrix[i];
          const b = normMatrix[j];
          if (!a || !b) return 0;
          let s = 0;
          for (let k = 0; k < a.length; k++) {
            const d = (a[k] ?? 0) - (b[k] ?? 0);
            s += d * d;
          }
          return s;
        };
        let v1 = 0;
        let v2 = 1;
        let bestD = -1;
        for (let i = 0; i < nRows; i++) {
          for (let j = i + 1; j < nRows; j++) {
            const d = dist2(i, j);
            if (d > bestD) {
              bestD = d;
              v1 = i;
              v2 = j;
            }
          }
        }
        let v3 = 0;
        let bestMinD = -1;
        for (let i = 0; i < nRows; i++) {
          if (i === v1 || i === v2) continue;
          const md = Math.min(dist2(i, v1), dist2(i, v2));
          if (md > bestMinD) {
            bestMinD = md;
            v3 = i;
          }
        }
        candidateBases.push([v1, v2, v3]);

        let bestHit: {
          basisIdx: [number, number, number];
          mixedIdx: number[];
          medNormR2: number;
          minRawR2: number;
          minWSum: number;
          maxWSum: number;
        } | null = null;

        for (const basisIdx of candidateBases) {
          const [b0, b1, b2] = basisIdx;
          const bSet = new Set(basisIdx);
          const r0 = rawMatrix[b0];
          const r1 = rawMatrix[b1];
          const r2 = rawMatrix[b2];
          const n0 = normMatrix[b0];
          const n1 = normMatrix[b1];
          const n2 = normMatrix[b2];
          if (!r0 || !r1 || !r2 || !n0 || !n1 || !n2) continue;
          const rawBasis: [number[], number[], number[]] = [r0, r1, r2];
          const normBasis: [number[], number[], number[]] = [n0, n1, n2];
          const mixedIdx: number[] = [];
          const normR2s: number[] = [];
          const rawR2s: number[] = [];
          const wSums: number[] = [];
          for (let i = 0; i < nRows; i++) {
            if (bSet.has(i)) continue;
            const rawRow = rawMatrix[i];
            const normRow = normMatrix[i];
            if (!rawRow || !normRow) continue;
            const rawFit = fit3Basis(rawRow, rawBasis);
            const normFit = fit3Basis(normRow, normBasis);
            if (!rawFit || !normFit) continue;
            let minW = Infinity;
            let maxW = -Infinity;
            let wSum = 0;
            for (let k = 0; k < normFit.w.length; k++) {
              const wv = normFit.w[k] ?? 0;
              wSum += wv;
              if (wv < minW) minW = wv;
              if (wv > maxW) maxW = wv;
            }
            if (
              rawFit.r2 >= 0.985 &&
              normFit.r2 >= 0.78 &&
              minW >= -0.06 &&
              wSum >= 0.85 &&
              wSum <= 1.15 &&
              maxW < 0.95
            ) {
              mixedIdx.push(i);
              normR2s.push(normFit.r2);
              rawR2s.push(rawFit.r2);
              wSums.push(wSum);
            }
          }
          if (mixedIdx.length >= 5 && mixedIdx.length >= Math.floor((nRows - 3) * 0.7)) {
            const sortedNorm = [...normR2s].toSorted((x, y) => x - y);
            const medNormR2 = sortedNorm[Math.floor(sortedNorm.length / 2)] ?? 0;
            if (!bestHit || mixedIdx.length > bestHit.mixedIdx.length || medNormR2 > bestHit.medNormR2) {
              let minRawR2 = Infinity;
              for (let k = 0; k < rawR2s.length; k++) {
                const rv = rawR2s[k] ?? 0;
                if (rv < minRawR2) minRawR2 = rv;
              }
              let minWSum = Infinity;
              let maxWSum = -Infinity;
              for (let k = 0; k < wSums.length; k++) {
                const wv = wSums[k] ?? 0;
                if (wv < minWSum) minWSum = wv;
                if (wv > maxWSum) maxWSum = wv;
              }
              bestHit = {
                basisIdx,
                mixedIdx,
                medNormR2,
                minRawR2,
                minWSum,
                maxWSum,
              };
            }
          }
        }

        if (bestHit) {
          const basisLabels = bestHit.basisIdx.map(
            (idx) => entries[idx]?.label ?? `Row ${idx + 1}`,
          );
          const mixedSlice = bestHit.mixedIdx.slice(0, 12);
          const colSlice = featureCols.slice(0, 4);
          const flaggedRefs: string[] = [];
          for (const idx of mixedSlice) {
            const r = entries[idx]?.r ?? 0;
            const row = sheet.rows[r];
            for (const c of colSlice) {
              const cell = row?.[c];
              if (cell) {
                cell.flags.push("simplex_mixture");
                flaggedRefs.push(cell.ref);
              } else {
                flaggedRefs.push(`${indexToCol(c)}${r + 1}`);
              }
            }
          }
          const firstLbl = entries[0]?.label ?? "Row 1";
          const lastLbl = entries[entries.length - 1]?.label ?? `Row ${nRows}`;
          anomalies.push({
            id: `simplex-${sheet.name}-${prefix.replace(/[^a-z0-9]+/g, "-")}`,
            kind: "simplex_mixture",
            severity: "CRITICAL",
            sheet: sheet.name,
            location: `${sheet.name}!${firstLbl}..${lastLbl}`,
            title: `Convex 3-sample linear mixture (${bestHit.mixedIdx.length}/${nRows} "${prefix}" rows lie in 2-simplex)`,
            detail: `${bestHit.mixedIdx.length} of ${nRows} "${prefix}" samples across ${featureCols.length} literal features are non-negative convex combinations of [${basisLabels.join(", ")}] (uncentered R² ≥ ${bestHit.minRawR2.toFixed(4)}, median per-feature normalized R² = ${bestHit.medNormR2.toFixed(4)}, weight sums ${bestHit.minWSum.toFixed(2)}–${bestHit.maxWSum.toFixed(2)}). Check whether pooled or linearly mixed aliquots reduced effective independent n to 3.`,
            cells: flaggedRefs,
            meta: { literalOnly: true },
          });
        }
      }
    }

    const dupColSetByGroup = new Map<string, Set<number>>();
    for (const cl of sheetExactClones) {
      const hA = cl.a.header.trim();
      const hB = cl.b.header.trim();
      if (
        hA &&
        hA !== cl.a.letter &&
        hB !== cl.b.letter &&
        hA.toLowerCase() === hB.toLowerCase()
      ) {
        const key = hA.toLowerCase();
        const set = dupColSetByGroup.get(key) ?? new Set<number>();
        set.add(cl.b.col);
        dupColSetByGroup.set(key, set);
      }
    }

    for (const cl of sheetExactClones) {
      const { a, b, sharedRows, flaggedCells, n } = cl;
      const hA = a.header.trim();
      const hB = b.header.trim();
      const withinGroup =
        Boolean(hA) &&
        hA !== a.letter &&
        hB !== b.letter &&
        hA.toLowerCase() === hB.toLowerCase();

      if (withinGroup) {
        const groupKey = hA.toLowerCase();
        const rowSet = new Set(sharedRows);
        const groupCols = numericCols.filter(
          (col) => col.header.trim().toLowerCase() === groupKey,
        );
        const dupCols = dupColSetByGroup.get(groupKey) ?? new Set<number>();
        const colMeans: Array<{ col: number; mean: number }> = [];
        for (const col of groupCols) {
          let sum = 0;
          let count = 0;
          for (let k = 0; k < col.rows.length; k++) {
            const rv = col.rows[k];
            const vv = col.vals[k];
            if (rv !== undefined && vv !== undefined && rowSet.has(rv)) {
              sum += vv;
              count++;
            }
          }
          if (count > 0) colMeans.push({ col: col.col, mean: sum / count });
        }
        const rawN = colMeans.length;
        const dedupMeans = colMeans.filter((entry) => !dupCols.has(entry.col));
        const dedupN = dedupMeans.length;
        const rawMean =
          rawN > 0 ? colMeans.reduce((s, e) => s + e.mean, 0) / rawN : 0;
        const dedupMean =
          dedupN > 0 ? dedupMeans.reduce((s, e) => s + e.mean, 0) / dedupN : rawMean;
        const meanShift = dedupMean - rawMean;
        const dirText =
          Math.abs(meanShift) < 1e-6
            ? "negligible group mean change"
            : meanShift > 0
              ? `duplicates lowered the reported group mean (removing them raises mean by +${meanShift.toFixed(3)})`
              : `duplicates raised the reported group mean (removing them lowers mean by ${meanShift.toFixed(3)})`;

        anomalies.push({
          id: `clone-${sheet.name}-${a.letter}-${b.letter}`,
          kind: "cloned_column",
          severity: "HIGH",
          sheet: sheet.name,
          location: `${sheet.name}!${a.letter}:${a.letter} & ${b.letter}:${b.letter}`,
          title: `Within-group duplicate replicate (${a.letter} ≡ ${b.letter} in ${hA})`,
          detail: `Columns ${a.letter} and ${b.letter} inside "${hA}" have ${n}/${n} identical numeric values (max diff = 0). Deduplicating "${hA}" reduces n from ${rawN} to ${dedupN} and shifts the group column mean from ${rawMean.toFixed(3)} to ${dedupMean.toFixed(3)} (${dirText}). Re-run the paper's statistical test without duplicates to check whether conclusions move.`,
          cells: flaggedCells,
          meta: {
            withinGroup: true,
            groupLabel: hA,
            groupRawN: rawN,
            groupDedupN: dedupN,
            groupRawMean: Number(rawMean.toFixed(6)),
            groupDedupMean: Number(dedupMean.toFixed(6)),
            groupMeanShift: Number(meanShift.toFixed(6)),
          },
        });
      } else {
        anomalies.push({
          id: `clone-${sheet.name}-${a.letter}-${b.letter}`,
          kind: "cloned_column",
          severity: "CRITICAL",
          sheet: sheet.name,
          location: `${sheet.name}!${a.letter}:${a.letter} & ${b.letter}:${b.letter}`,
          title: `Identical column values (${a.header} ≡ ${b.header})`,
          detail: `Columns ${a.letter} ("${a.header}") and ${b.letter} ("${b.header}") have ${n}/${n} identical numeric values (max diff = 0).`,
          cells: flaggedCells,
          meta: {
            withinGroup: false,
          },
        });
      }
    }

    const eligibleIntCols: Array<{
      col: (typeof numericCols)[number];
      intMap: Map<number, number>;
      intVals: number[];
      intCells: SheetCell[];
      distinctCount: number;
    }> = [];

    for (const col of numericCols) {
      if (
        col.unlabelledAxis ||
        col.monotonicTimeAxis ||
        col.isAxis ||
        colIsToolpak[col.col] === 1 ||
        COUNT_FORENSICS_SKIP_HEADER_RE.test(col.header.trim())
      ) {
        continue;
      }
      const intMap = new Map<number, number>();
      const intVals: number[] = [];
      const intCells: SheetCell[] = [];
      for (let k = 0; k < col.rows.length; k++) {
        const r = col.rows[k];
        const v = col.vals[k];
        if (r === undefined || v === undefined) continue;
        const cell = sheet.rows[r]?.[col.col];
        if (!cell || cell.formula) continue;
        if (Number.isInteger(v) && v >= 0 && !INT_EXP_RE.test(cell.value.trim())) {
          intMap.set(r, v);
          intVals.push(v);
          if (intCells.length < 40) intCells.push(cell);
        }
      }
      if (intVals.length < 50 || intVals.length < 0.85 * col.vals.length) {
        continue;
      }
      let nonDec = true;
      let nonInc = true;
      for (let k = 1; k < intVals.length; k++) {
        const prev = intVals[k - 1] ?? 0;
        const curr = intVals[k] ?? 0;
        if (curr < prev) nonDec = false;
        if (curr > prev) nonInc = false;
      }
      if (nonDec || nonInc) continue;
      eligibleIntCols.push({
        col,
        intMap,
        intVals,
        intCells,
        distinctCount: new Set(intVals).size,
      });
    }

    for (const entry of eligibleIntCols) {
      if (entry.distinctCount < 15) continue;
      const lastRes = calibratedLastDigitTest(entry.intVals, {
        position: "last",
        minValue: 10,
        minExpected: 5,
      });
      if (lastRes && lastRes.nullValid && lastRes.n >= 50 && lastRes.pValue < 1e-4) {
        const flagged = entry.intCells.map((cell) => cell.ref);
        for (const cell of entry.intCells) {
          cell.flags.push("terminal_digit");
        }
        const deffNote =
          lastRes.designEffect > 1.05
            ? `, N_eff=${lastRes.effectiveN.toFixed(1)}, DEFF=${lastRes.designEffect.toFixed(2)}`
            : "";
        anomalies.push({
          id: `digit-last-${sheet.name}-${entry.col.letter}`,
          kind: "terminal_digit",
          severity: lastRes.pValue < 1e-6 ? "HIGH" : "MEDIUM",
          sheet: sheet.name,
          location: `${sheet.name}!${entry.col.letter}:${entry.col.letter}`,
          title: `Non-uniform last digits in count column "${entry.col.header}" (χ²=${lastRes.chi2.toFixed(1)}, p=${lastRes.pValue.toExponential(2)})`,
          detail: `Across n=${lastRes.n} literal integer counts (SD=${lastRes.sd.toFixed(1)} ≥ 40, span=${lastRes.ordersOfMagnitude.toFixed(2)} decades${deffNote}) in column ${entry.col.letter} ("${entry.col.header}"), terminal digits deviate sharply from uniformity (Beber–Scacco calibrated χ²(9)=${lastRes.chi2.toFixed(2)}, p=${lastRes.pValue.toExponential(2)}, 0/5 share=${(lastRes.freq05 * 100).toFixed(1)}% vs 20% expected). Verify whether counts were rounded, heaped, or hand-entered.`,
          cells: flagged,
          meta: { literalOnly: true },
        });
        continue;
      }

      const penultRes = calibratedLastDigitTest(entry.intVals, {
        position: "penultimate",
        minValue: 100,
        minExpected: 5,
      });
      if (
        penultRes &&
        penultRes.nullValid &&
        penultRes.n >= 50 &&
        penultRes.pValue < 1e-4
      ) {
        const flagged = entry.intCells.map((cell) => cell.ref);
        for (const cell of entry.intCells) {
          cell.flags.push("terminal_digit");
        }
        const deffNote =
          penultRes.designEffect > 1.05
            ? `, N_eff=${penultRes.effectiveN.toFixed(1)}, DEFF=${penultRes.designEffect.toFixed(2)}`
            : "";
        anomalies.push({
          id: `digit-penult-${sheet.name}-${entry.col.letter}`,
          kind: "terminal_digit",
          severity: penultRes.pValue < 1e-6 ? "HIGH" : "MEDIUM",
          sheet: sheet.name,
          location: `${sheet.name}!${entry.col.letter}:${entry.col.letter}`,
          title: `Non-uniform penultimate digits in count column "${entry.col.header}" (χ²=${penultRes.chi2.toFixed(1)}, p=${penultRes.pValue.toExponential(2)})`,
          detail: `Across n=${penultRes.n} literal integer counts spanning ${penultRes.ordersOfMagnitude.toFixed(2)} decades (≥ 2.0${deffNote}) in column ${entry.col.letter} ("${entry.col.header}"), penultimate digits deviate sharply from uniformity (Beber–Scacco calibrated χ²(9)=${penultRes.chi2.toFixed(2)}, p=${penultRes.pValue.toExponential(2)}).`,
          cells: flagged,
          meta: { literalOnly: true },
        });
      }
    }

    let rozenasPairsEvaluated = 0;
    for (let i = 0; i < eligibleIntCols.length && rozenasPairsEvaluated < 20; i++) {
      const numEntry = eligibleIntCols[i];
      if (!numEntry) continue;
      for (let j = 0; j < eligibleIntCols.length && rozenasPairsEvaluated < 20; j++) {
        if (i === j) continue;
        const denEntry = eligibleIntCols[j];
        if (!denEntry) continue;

        const counts: number[] = [];
        const totals: number[] = [];
        const sharedRefs: string[] = [];
        const sharedRowIdx: number[] = [];
        let allWithinBounds = true;
        let interiorCount = 0;
        let coarseHits = 0;
        const distinctTotals = new Set<number>();

        for (const [r, y] of numEntry.intMap.entries()) {
          const n = denEntry.intMap.get(r);
          if (n === undefined) continue;
          if (y < 0 || y > n) {
            allWithinBounds = false;
            break;
          }
          if (n < 10) continue;
          counts.push(y);
          totals.push(n);
          distinctTotals.add(n);
          if (sharedRefs.length < 40) {
            sharedRefs.push(`${numEntry.col.letter}${r + 1}`);
            sharedRowIdx.push(r);
          }
          if (y > 0 && y < n) {
            interiorCount += 1;
            const g = gcdPositiveInt(y, n);
            if (g > 0 && n / g <= 10) {
              coarseHits += 1;
            }
          }
        }

        if (!allWithinBounds || counts.length < 50) continue;
        if (distinctTotals.size < 3 || interiorCount < 0.5 * counts.length) continue;
        const sortedTotals = totals.toSorted((a, b) => a - b);
        const medianN = sortedTotals[Math.floor(sortedTotals.length / 2)] ?? 0;
        if (medianN < 20) continue;
        if (coarseHits < 10 || coarseHits / counts.length < 0.15) continue;

        rozenasPairsEvaluated += 1;
        const res = rozenasCoarseFractionTest(counts, totals, {
          maxDenom: 10,
          replicates: 499,
          seed: 201701,
        });
        if (!res || res.pValue > 0.005 || res.zScore < 4.0 || res.totalObserved < 10) {
          continue;
        }
        const sigFracs = res.perFraction
          .filter((f) => f.observed >= 5 && f.qValue <= 0.1 && f.zScore >= 4.0)
          .toSorted((a, b) => b.zScore - a.zScore);
        if (sigFracs.length === 0) continue;

        for (const r of sharedRowIdx) {
          sheet.rows[r]?.[numEntry.col.col]?.flags.push("coarse_fraction_spike");
        }
        const topSummary = sigFracs
          .slice(0, 4)
          .map((f) => `${f.fraction} (obs=${f.observed} vs null=${f.nullMean.toFixed(1)}, q=${f.qValue.toFixed(4)})`)
          .join("; ");
        anomalies.push({
          id: `rozenas-${sheet.name}-${numEntry.col.letter}-${denEntry.col.letter}`,
          kind: "coarse_fraction_spike",
          severity: res.zScore >= 6 ? "HIGH" : "MEDIUM",
          sheet: sheet.name,
          location: `${sheet.name}!${numEntry.col.letter}:${numEntry.col.letter} / ${denEntry.col.letter}:${denEntry.col.letter}`,
          title: `Excess exact coarse fractions in "${numEntry.col.header}" / "${denEntry.col.header}" (z=${res.zScore.toFixed(1)}, p=${res.pValue.toFixed(4)})`,
          detail: `Across ${res.m} paired integer rows (median denominator=${medianN}), ${res.totalObserved} exact coarse fractions (denominator ≤ 10) occur vs ${res.nullMeanTotal.toFixed(1)} ± ${res.nullSdTotal.toFixed(1)} expected under Rozenas (2017) logit-kernel bootstrap (z=${res.zScore.toFixed(2)}, p=${res.pValue.toFixed(4)}). Top spikes: ${topSummary}.`,
          cells: sharedRefs,
          meta: { literalOnly: true },
        });
      }
    }
  }

  const partialReport = scanPartialSeriesReuse(literalRuns, { maxMatches: 30 });
  const partialMatches = partialReport.matches.filter((m) => {
    if (!m.crossSheet && !m.rowShifted && !m.beforeDisagrees && !m.afterDisagrees) {
      const k1 = `${m.a.sheet}:${m.a.colLetter}:${m.b.colLetter}`;
      const k2 = `${m.a.sheet}:${m.b.colLetter}:${m.a.colLetter}`;
      if (fullColumnCloneKeys.has(k1) || fullColumnCloneKeys.has(k2)) return false;
    }
    if (
      !m.crossSheet &&
      !m.rowShifted &&
      (DECONV_ENVELOPE_RE.test(m.a.header) || DECONV_ENVELOPE_RE.test(m.b.header))
    ) {
      return false;
    }
    if (
      (m.possibleAxis &&
        isPhysicalAxisHeader(m.a.header) &&
        isPhysicalAxisHeader(m.b.header)) ||
      (monotonicTimeAxisColKeys.has(`${m.a.sheet}:${m.a.colLetter}`) &&
        monotonicTimeAxisColKeys.has(`${m.b.sheet}:${m.b.colLetter}`)) ||
      (unlabelledAxisColKeys.has(`${m.a.sheet}:${m.a.colLetter}`) &&
        unlabelledAxisColKeys.has(`${m.b.sheet}:${m.b.colLetter}`))
    ) {
      return false;
    }
    if (
      !m.crossSheet &&
      !m.rowShifted &&
      (isBenignSdSemPair(
        m.a.header,
        m.b.header,
        m.slope,
        m.offset,
        Math.abs(colToIndex(m.b.colLetter) - colToIndex(m.a.colLetter)),
        1,
      ) ||
        isBenignElectrochemMirrorOrPowerPair(
          m.a.header,
          m.b.header,
          m.slope,
          m.offset,
          1,
        ))
    ) {
      return false;
    }
    return true;
  });

  for (const m of partialMatches) {
    const sheetA = sheetByName.get(m.a.sheet);
    const sheetB = sheetByName.get(m.b.sheet);
    const colA = colToIndex(m.a.colLetter);
    const colB = colToIndex(m.b.colLetter);
    const flaggedRefs: string[] = [];
    for (let r = m.a.startRow; r <= Math.min(m.a.endRow, m.a.startRow + 39); r++) {
      const ref = `${m.a.colLetter}${r}`;
      sheetA?.rows[r - 1]?.[colA]?.flags.push("partial_reuse");
      flaggedRefs.push(ref);
    }
    for (let r = m.b.startRow; r <= Math.min(m.b.endRow, m.b.startRow + 39); r++) {
      const ref = `${m.b.colLetter}${r}`;
      sheetB?.rows[r - 1]?.[colB]?.flags.push("partial_reuse");
      if (m.b.sheet === m.a.sheet) flaggedRefs.push(ref);
    }

    const scopeLabel = m.crossSheet
      ? "Cross-sheet partial match"
      : m.rowShifted
        ? "Row-shifted partial match"
        : "Partial range reuse";
    const severity: SpreadsheetAnomaly["severity"] = m.possibleAxis
      ? "MEDIUM"
      : m.crossSheet || m.beforeDisagrees || m.afterDisagrees
        ? "CRITICAL"
        : "HIGH";
    anomalies.push({
      id: m.id,
      kind: "partial_reuse",
      severity,
      sheet: m.a.sheet,
      location: `${m.a.sheet}!${m.a.cells} ↔ ${m.b.sheet}!${m.b.cells}`,
      title: `${scopeLabel} (${m.n} literal cells${m.possibleAxis ? " · possible axis" : ""})`,
      detail: `${m.summary} Excel check: ${m.excelFormula}`,
      cells: flaggedRefs,
      meta: {
        crossSheet: m.crossSheet,
        rowShifted: m.rowShifted,
        beforeDisagrees: m.beforeDisagrees,
        afterDisagrees: m.afterDisagrees,
        possibleAxis: m.possibleAxis,
        literalOnly: true,
        excelFormula: m.excelFormula,
      },
    });
  }

  for (const sheet of sheets) {
    for (let c = 0; c + 2 < sheet.colCount; c++) {
      const h1 = sheet.headers[c] ?? "";
      const h2 = sheet.headers[c + 1] ?? "";
      const h3 = sheet.headers[c + 2] ?? "";
      if (
        !JOULE_I_HEADER_RE.test(h1) ||
        !JOULE_V_HEADER_RE.test(h2) ||
        !JOULE_P_HEADER_RE.test(h3)
      ) {
        continue;
      }
      const rats: number[] = [];
      const rowRefs: string[] = [];
      const rowCells: SheetCell[] = [];
      let hasFormula = false;
      for (let r = 0; r < sheet.rowCount; r++) {
        const c1 = sheet.rows[r]?.[c];
        const c2 = sheet.rows[r]?.[c + 1];
        const c3 = sheet.rows[r]?.[c + 2];
        if (c1?.formula || c2?.formula || c3?.formula) {
          hasFormula = true;
          break;
        }
        const iVal = c1?.num;
        const vVal = c2?.num;
        const pVal = c3?.num;
        if (
          iVal !== null &&
          iVal !== undefined &&
          vVal !== null &&
          vVal !== undefined &&
          pVal !== null &&
          pVal !== undefined &&
          iVal > 0.05 &&
          vVal > 0.05 &&
          pVal > 0
        ) {
          rats.push(pVal / (iVal * vVal));
          if (c3) {
            rowRefs.push(c3.ref);
            if (rowCells.length < 40) rowCells.push(c3);
          }
        }
      }
      if (hasFormula || rats.length < 10) continue;
      const sorted = rats.toSorted((x, y) => x - y);
      const med = sorted[Math.floor(sorted.length / 2)] ?? 1;
      let scale = 1;
      let bestDist = Infinity;
      for (const p10 of JOULE_POW10_SCALES) {
        const d = Math.abs(Math.log10(med / p10));
        if (d < bestDist) {
          bestDist = d;
          scale = p10;
        }
      }
      const normRats = rats.map((x) => x / scale);
      const normMed = med / scale;
      const bad = normRats.filter((x) => Math.abs(x - 1) > 0.025).length;
      if (
        bad / normRats.length >= 0.75 &&
        Math.abs(normMed - 1) > 0.025 &&
        normMed > 0.5 &&
        normMed < 2.0
      ) {
        const colA = indexToCol(c);
        const colC = indexToCol(c + 2);
        const flagged = rowRefs.slice(0, 40);
        for (const cell of rowCells) {
          cell.flags.push("joule_power_mismatch");
        }
        anomalies.push({
          id: `joule-${sheet.name}-${colA}-${colC}`,
          kind: "joule_power_mismatch",
          severity: "CRITICAL",
          sheet: sheet.name,
          location: `${sheet.name}!${colA}:${colC}`,
          title: `Power-density triplet violates P = I·V (${bad}/${normRats.length} points, median ratio ${normMed.toFixed(4)})`,
          detail: `Across ${normRats.length} literal rows with I > 0.05 and V > 0.05 in ${sheet.name}!${colA}:${colC} (${h1} × ${h2} vs ${h3}), ${bad}/${normRats.length} points deviate from P = I·V by >2.5% after power-of-10 unit normalization (scale ${scale}, median P/(I·V) = ${normMed.toFixed(5)}).`,
          cells: flagged,
          meta: { literalOnly: true },
        });
      }
    }

    const multiDecRefs: string[] = [];
    const multiDecCells: SheetCell[] = [];
    let multiDecDiv3 = 0;
    let multiDecDiv5 = 0;
    let sheetHasFormula = false;
    for (let r = 0; r < Math.min(sheet.rowCount, 120); r++) {
      for (let c = 0; c < Math.min(sheet.colCount, 40); c++) {
        const cell = sheet.rows[r]?.[c];
        if (!cell) continue;
        if (cell.formula) sheetHasFormula = true;
        if (
          cell.num !== null &&
          Math.abs(cell.num) > 1e-4 &&
          Math.abs(cell.num) < 1e4
        ) {
          const clean = Number(cell.num.toPrecision(10));
          const s = String(clean);
          const decMatch = MULTI_DEC_RE.exec(s);
          if (decMatch?.[1] && decMatch[1].length >= 5) {
            let dsum = 0;
            for (const ch of s) {
              const code = ch.charCodeAt(0) - 48;
              if (code >= 0 && code <= 9) dsum += code;
            }
            if (dsum % 3 === 0) multiDecDiv3++;
            const lastDigit = decMatch[1].charAt(decMatch[1].length - 1);
            if (lastDigit === "0" || lastDigit === "5") multiDecDiv5++;
            multiDecRefs.push(cell.ref);
            if (multiDecCells.length < 40) multiDecCells.push(cell);
          }
        }
      }
    }
    if (
      !sheetHasFormula &&
      sheet.rowCount <= 500 &&
      multiDecRefs.length >= 18 &&
      multiDecRefs.length <= 200 &&
      multiDecDiv3 === multiDecRefs.length &&
      multiDecDiv5 < multiDecRefs.length
    ) {
      const flagged = multiDecRefs.slice(0, 40);
      for (const cell of multiDecCells) {
        cell.flags.push("exact_divisor_pattern");
      }
      anomalies.push({
        id: `div3-${sheet.name}`,
        kind: "exact_divisor_pattern",
        severity: "CRITICAL",
        sheet: sheet.name,
        location: `${sheet.name}!${flagged[0] ?? "A1"}:${flagged[flagged.length - 1] ?? "A1"}`,
        title: `All ${multiDecDiv3}/${multiDecRefs.length} multi-decimal literals are exact multiples of 3`,
        detail: `Across ${multiDecRefs.length} literal numbers with >=5 decimal places in ${sheet.name}, every single value has a digit sum divisible by 3 (null probability (1/3)^${multiDecRefs.length} = ${(3 ** -multiDecRefs.length).toExponential(2)}), consistent with uniform scalar rescaling by a multiple of 3.`,
        cells: flagged,
        meta: { literalOnly: true },
      });
    }

    for (let r = 0; r + 2 < Math.min(sheet.rowCount, 30); r++) {
      const r12: number[] = [];
      const r23: number[] = [];
      const dragRefs: string[] = [];
      const dragCells: SheetCell[] = [];
      let rowHasFormula = false;
      for (let c = 0; c < Math.min(sheet.colCount, 40); c++) {
        const c0 = sheet.rows[r]?.[c];
        const c1 = sheet.rows[r + 1]?.[c];
        const c2 = sheet.rows[r + 2]?.[c];
        if (c0?.formula || c1?.formula || c2?.formula) {
          rowHasFormula = true;
          break;
        }
        const v0 = c0?.num;
        const v1 = c1?.num;
        const v2 = c2?.num;
        if (
          v0 !== null &&
          v0 !== undefined &&
          v1 !== null &&
          v1 !== undefined &&
          v2 !== null &&
          v2 !== undefined &&
          v0 > 1 &&
          v1 > 10 &&
          v2 > 100
        ) {
          const k1 = v1 / v0;
          const k2 = v2 / v1;
          if (
            k1 > 5 &&
            Math.abs(k1 - Math.round(k1)) > 1e-3 &&
            Math.abs(k1 - k2) / k1 < 0.002
          ) {
            r12.push(k1);
            r23.push(k2);
            if (c1) {
              dragRefs.push(c1.ref);
              if (dragCells.length < 40) dragCells.push(c1);
            }
            if (c2) {
              dragRefs.push(c2.ref);
              if (dragCells.length < 40) dragCells.push(c2);
            }
          }
        }
      }
      if (!rowHasFormula && r12.length >= 6) {
        const sortedK = r12.toSorted((a, b) => a - b);
        const medK = sortedK[Math.floor(sortedK.length / 2)] ?? 0;
        const allTight =
          medK > 5 &&
          r12.every((x) => Math.abs(x - medK) / medK < 0.002) &&
          r23.every((x) => Math.abs(x - medK) / medK < 0.002);
        if (allTight) {
          const flagged = dragRefs.slice(0, 40);
          for (const cell of dragCells) {
            cell.flags.push("recursive_row_drag");
          }
          anomalies.push({
            id: `rowdrag-${sheet.name}-${r + 1}`,
            kind: "recursive_row_drag",
            severity: "CRITICAL",
            sheet: sheet.name,
            location: `${sheet.name}!rows ${r + 1}-${r + 3}`,
            title: `Recursive row-wise constant multiplier drag (×${medK.toFixed(4)} across ${r12.length} columns)`,
            detail: `Across ${r12.length} literal columns in ${sheet.name} (rows ${r + 1}→${r + 2}→${r + 3}), every column scales by the same non-integer factor ×${medK.toFixed(4)} twice in a row (cumulative ×${(medK * medK).toFixed(1)}), consistent with an accidental spreadsheet drag of a conversion factor.`,
            cells: flagged,
            meta: { literalOnly: true },
          });
          break;
        }
      }
    }

    if (sheet.rowCount >= 51 && sheet.colCount >= 5) {
      let dataStartRow = -1;
      for (let r = 0; r < Math.min(10, sheet.rowCount); r++) {
        const row = sheet.rows[r];
        if (!row) continue;
        let numInRow = 0;
        for (let c = 0; c < sheet.colCount; c++) {
          const cell = row[c];
          if (cell && cell.num !== null && !cell.formula) numInRow++;
        }
        if (numInRow >= 5) {
          dataStartRow = r;
          break;
        }
      }
      const candidateRows = dataStartRow >= 0 ? sheet.rowCount - dataStartRow : 0;
      if (dataStartRow >= 0 && candidateRows >= 50) {
        const numCols: number[] = [];
        const strCols: number[] = [];
        const colDistinctNums = new Map<number, Set<number>>();
        for (let c = 0; c < sheet.colCount; c++) {
          let numOk = 0;
          let strOk = 0;
          const distinct = new Set<number>();
          for (let r = dataStartRow; r < sheet.rowCount; r++) {
            const cell = sheet.rows[r]?.[c];
            if (!cell || cell.formula) continue;
            if (cell.num !== null) {
              numOk++;
              distinct.add(cell.num);
            } else if (cell.value.trim() !== "") {
              strOk++;
            }
          }
          if (numOk >= 0.9 * candidateRows) {
            numCols.push(c);
            colDistinctNums.set(c, distinct);
          } else if (strOk >= 0.9 * candidateRows) {
            strCols.push(c);
          }
        }
        const highCardNumCols = numCols.filter(
          (c) => (colDistinctNums.get(c)?.size ?? 0) >= 10,
        );
        const hasPhysicalSweepHeader = numCols.some((c) => {
          const h = sheet.headers[c] ?? "";
          return (
            isPhysicalAxisHeader(h) ||
            JOULE_I_HEADER_RE.test(h) ||
            JOULE_V_HEADER_RE.test(h) ||
            JOULE_P_HEADER_RE.test(h)
          );
        });
        if (numCols.length >= 5 && highCardNumCols.length >= 3) {
          const trackedCols = [...numCols, ...strCols].toSorted((a, b) => a - b);
          const numColSet = new Set(numCols);
          const rowCounts = new Map<string, number>();
          const lastSeenRow = new Map<string, number>();
          const dupRefs: string[] = [];
          const dupCells: SheetCell[] = [];
          let farDupCount = 0;
          const completeRows: Array<{
            rowIdx: number;
            ref: string;
            cell: SheetCell | undefined;
            fullKey: string;
            cells: Map<number, string>;
          }> = [];
          for (let r = dataStartRow; r < sheet.rowCount; r++) {
            const row = sheet.rows[r];
            if (!row) continue;
            let valid = true;
            const parts: string[] = [];
            const cells = new Map<number, string>();
            for (const c of trackedCols) {
              const cell = row[c];
              if (!cell || cell.formula) {
                valid = false;
                break;
              }
              if (numColSet.has(c)) {
                if (cell.num === null) {
                  valid = false;
                  break;
                }
                const norm = String(cell.num === 0 ? 0 : cell.num);
                parts.push(norm);
                cells.set(c, norm);
              } else {
                const trimmed = cell.value.trim();
                if (!trimmed) {
                  valid = false;
                  break;
                }
                parts.push(trimmed);
                cells.set(c, trimmed);
              }
            }
            if (!valid) continue;
            const fullKey = parts.join("\u001f");
            const firstCol = trackedCols[0] ?? 0;
            const firstCell = row[firstCol];
            const ref = firstCell?.ref ?? `${indexToCol(firstCol)}${r + 1}`;
            const prev = rowCounts.get(fullKey) ?? 0;
            const lastSeen = lastSeenRow.get(fullKey);
            if (lastSeen !== undefined && r - lastSeen >= 5) farDupCount++;
            lastSeenRow.set(fullKey, r);
            rowCounts.set(fullKey, prev + 1);
            if (prev >= 1 && dupRefs.length < 40) {
              dupRefs.push(ref);
              if (firstCell) dupCells.push(firstCell);
            }
            completeRows.push({ rowIdx: r, ref, cell: firstCell, fullKey, cells });
          }

          if (completeRows.length >= 50) {
            const lastCol = numCols[numCols.length - 1];
            const lastHeader =
              lastCol !== undefined
                ? (sheet.headers[lastCol]?.split("·").pop() ?? "").trim()
                : "";
            const lastVals =
              lastCol !== undefined ? colDistinctNums.get(lastCol) : undefined;
            const isBinaryTarget =
              lastCol !== undefined &&
              TABULAR_TARGET_HEADER_RE.test(lastHeader) &&
              lastVals !== undefined &&
              lastVals.size === 2 &&
              lastVals.has(0) &&
              lastVals.has(1);

            const uniqueCount = rowCounts.size;
            const dupCount = completeRows.length - uniqueCount;
            const dupRate = dupCount / completeRows.length;
            const farDupRate = farDupCount / completeRows.length;
            let repeatedProfiles = 0;
            let maxMult = 1;
            for (const cnt of rowCounts.values()) {
              if (cnt >= 2) {
                repeatedProfiles++;
                if (cnt > maxMult) maxMult = cnt;
              }
            }
            const passesAdjacencyGuard =
              isBinaryTarget || (farDupCount >= 20 && farDupRate >= 0.2);
            if (
              !hasPhysicalSweepHeader &&
              dupCount >= 20 &&
              dupRate >= 0.25 &&
              repeatedProfiles >= 10 &&
              passesAdjacencyGuard
            ) {
              for (const cell of dupCells) {
                cell.flags.push("duplicate_data_rows");
              }
              anomalies.push({
                id: `duprows-${sheet.name}`,
                kind: "duplicate_data_rows",
                severity: dupRate >= 0.45 ? "CRITICAL" : "HIGH",
                sheet: sheet.name,
                location: `${sheet.name}!rows ${dataStartRow + 1}-${sheet.rowCount}`,
                title: `Excessive exact duplicate tabular rows (${dupCount}/${completeRows.length} = ${(dupRate * 100).toFixed(1)}%)`,
                detail: `Across ${completeRows.length} complete literal data rows (${numCols.length} numeric columns, ${highCardNumCols.length} high-cardinality) in ${sheet.name}, only ${uniqueCount} rows are unique; ${dupCount} rows (${(dupRate * 100).toFixed(1)}%) are exact duplicates spanning ${repeatedProfiles} distinct repeated profiles (${farDupCount} non-adjacent repeats, max multiplicity ${maxMult}×). Random train/test splitting on duplicated tabular rows causes direct data leakage and inflates classifier metrics.`,
                cells: dupRefs,
                meta: { literalOnly: true },
              });
            }

            if (lastCol !== undefined) {
              const featureCols = trackedCols.filter((c) => c !== lastCol);
              const featureHighCard = highCardNumCols.filter((c) => c !== lastCol);
              if (
                isBinaryTarget &&
                featureCols.length >= 4 &&
                featureHighCard.length >= 3
              ) {
                const featLabels = new Map<string, Set<string>>();
                const featRefs = new Map<string, Array<{ ref: string; cell: SheetCell | undefined }>>();
                for (const item of completeRows) {
                  const lbl = item.cells.get(lastCol);
                  if (lbl === undefined) continue;
                  const fKey = featureCols
                    .map((c) => item.cells.get(c) ?? "")
                    .join("\u001f");
                  let set = featLabels.get(fKey);
                  if (!set) {
                    set = new Set<string>();
                    featLabels.set(fKey, set);
                  }
                  set.add(lbl);
                  let refs = featRefs.get(fKey);
                  if (!refs) {
                    refs = [];
                    featRefs.set(fKey, refs);
                  }
                  if (refs.length < 4) refs.push({ ref: item.ref, cell: item.cell });
                }
                let conflictProfiles = 0;
                const conflictRefs: string[] = [];
                const conflictCells: SheetCell[] = [];
                for (const [fKey, lbls] of featLabels.entries()) {
                  if (lbls.size > 1) {
                    conflictProfiles++;
                    for (const entry of featRefs.get(fKey) ?? []) {
                      if (conflictRefs.length < 40) {
                        conflictRefs.push(entry.ref);
                        if (entry.cell) conflictCells.push(entry.cell);
                      }
                    }
                  }
                }
                if (conflictProfiles >= 3) {
                  for (const cell of conflictCells) {
                    cell.flags.push("contradictory_feature_labels");
                  }
                  anomalies.push({
                    id: `labelconflict-${sheet.name}`,
                    kind: "contradictory_feature_labels",
                    severity: "CRITICAL",
                    sheet: sheet.name,
                    location: `${sheet.name}!rows ${dataStartRow + 1}-${sheet.rowCount}`,
                    title: `Identical feature vectors assigned opposite binary labels (${conflictProfiles} profiles)`,
                    detail: `In ${sheet.name}, ${conflictProfiles} distinct feature profiles across ${featureCols.length} columns appear with both 0 and 1 in binary target column "${lastHeader}", indicating label corruption or inconsistent target polarity across merged datasets.`,
                    cells: conflictRefs,
                    meta: { literalOnly: true },
                  });
                }
              }
            }
          }
        }
      }
    }

    const alreadyDupRowsSheet = anomalies.some(
      (a) => a.kind === "duplicate_data_rows" && a.sheet === sheet.name,
    );
    if (!alreadyDupRowsSheet && sheet.rowCount >= 3 && sheet.rowCount <= 400 && sheet.colCount >= 9) {
      const horizRows: Array<{
        r: number;
        label: string;
        labelNorm: string;
        vals: Map<number, number>;
      }> = [];
      const maxCols = Math.min(sheet.colCount, 80);
      for (let r = 0; r < sheet.rowCount; r++) {
        const row = sheet.rows[r];
        if (!row) continue;
        let label = "";
        let labelCol = -1;
        for (let c = 0; c < Math.min(3, maxCols); c++) {
          const cell = row[c];
          if (cell && cell.num === null && !cell.formula && cell.value.trim()) {
            const raw = cell.value.trim();
            if (raw.length >= 2 && /[A-Za-z]/.test(raw)) {
              label = raw;
              labelCol = c;
              break;
            }
          }
        }
        if (!label || HORIZ_SKIP_ROW_LABEL_RE.test(label)) continue;
        const vals = new Map<number, number>();
        let rowFormulaCount = 0;
        let literalNumCount = 0;
        for (let c = labelCol + 1; c < maxCols; c++) {
          const cell = row[c];
          if (!cell || cell.num === null) continue;
          if (cell.formula) {
            rowFormulaCount++;
            continue;
          }
          literalNumCount++;
          if (Math.abs(cell.num) > 1e-12) {
            vals.set(c, cell.num);
          }
        }
        if (rowFormulaCount > 0 || literalNumCount < 8 || vals.size < 8) continue;
        const distinct = new Set([...vals.values()].map((v) => v.toFixed(6))).size;
        if (distinct < 6) continue;
        const arr = [...vals.values()];
        let nonDec = true;
        let nonInc = true;
        for (let k = 1; k < arr.length; k++) {
          if ((arr[k] ?? 0) < (arr[k - 1] ?? 0) - 1e-9) nonDec = false;
          if ((arr[k] ?? 0) > (arr[k - 1] ?? 0) + 1e-9) nonInc = false;
        }
        if (nonDec || nonInc) continue;
        horizRows.push({
          r,
          label: label.slice(0, 80),
          labelNorm: label.toLowerCase().replace(/[^a-z0-9]+/g, ""),
          vals,
        });
      }

      let horizHits = 0;
      for (let i = 0; i < horizRows.length && horizHits < 12; i++) {
        const a = horizRows[i];
        if (!a) continue;
        for (let j = i + 1; j < horizRows.length && horizHits < 12; j++) {
          const b = horizRows[j];
          if (!b || a.labelNorm === b.labelNorm) continue;
          const commonCols: number[] = [];
          const matchedVals: number[] = [];
          let nonIntMatched = 0;
          for (const [c, va] of a.vals.entries()) {
            const vb = b.vals.get(c);
            if (vb === undefined) continue;
            commonCols.push(c);
            if (Math.abs(va - vb) < 1e-9) {
              matchedVals.push(va);
              if (!Number.isInteger(va)) nonIntMatched++;
            }
          }
          if (commonCols.length < 8 || matchedVals.length < 8) continue;
          const overlapFrac = matchedVals.length / commonCols.length;
          if (overlapFrac < 0.85) continue;
          const uniqMatched = new Set(matchedVals.map((v) => v.toFixed(6))).size;
          if (uniqMatched < 7 && uniqMatched / matchedVals.length < 0.7) continue;
          if (nonIntMatched < 6) continue;
          const colsSlice = commonCols.slice(0, 20);
          const flagged = colsSlice.flatMap((c) => [
            `${indexToCol(c)}${a.r + 1}`,
            `${indexToCol(c)}${b.r + 1}`,
          ]);
          const rowA = sheet.rows[a.r];
          const rowB = sheet.rows[b.r];
          for (const c of colsSlice) {
            rowA?.[c]?.flags.push("duplicate_data_rows");
            rowB?.[c]?.flags.push("duplicate_data_rows");
          }
          horizHits++;
          anomalies.push({
            id: `hdup-${sheet.name}-R${a.r + 1}-R${b.r + 1}`,
            kind: "duplicate_data_rows",
            severity: "CRITICAL",
            sheet: sheet.name,
            location: `${sheet.name}!R${a.r + 1} ↔ R${b.r + 1}`,
            title: `Identical horizontal row series ("${a.label}" ≡ "${b.label}", ${matchedVals.length}/${commonCols.length} cells)`,
            detail: `Rows ${a.r + 1} ("${a.label}") and ${b.r + 1} ("${b.label}") share ${matchedVals.length}/${commonCols.length} identical literal numeric values (${uniqMatched} distinct, ${nonIntMatched} non-integer floats, max diff < 1e-9). Verify whether distinct conditions or analytes were accidentally pasted from the same row.`,
            cells: flagged,
            meta: { literalOnly: true },
          });
        }
      }
    }
  }

  return {
    filename,
    format,
    sheets,
    anomalies,
    partialMatches,
    summary: {
      sheetCount: sheets.length,
      hiddenSheetCount,
      formulaCount,
      numericCellCount,
      anomalyCount: anomalies.length,
      partialReuseCount: partialMatches.length,
    },
  };
}

function decodeBiff8Rk(rk: number): number {
  let num: number;
  if (rk & 0x02) {
    num = rk >> 2;
  } else {
    const buf = new ArrayBuffer(8);
    const dv = new DataView(buf);
    dv.setUint32(0, 0, true);
    dv.setUint32(4, rk & 0xfffffffc, true);
    num = dv.getFloat64(0, true);
  }
  return rk & 0x01 ? num / 100 : num;
}

function decodeBiff8Latin1(bytes: Uint8Array, start: number, len: number): string {
  let out = "";
  const end = Math.min(bytes.length, start + len);
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(bytes[i] ?? 0);
  }
  return out;
}

function decodeBiff8Utf16(bytes: Uint8Array, start: number, chars: number): string {
  let out = "";
  let pos = start;
  for (let i = 0; i < chars && pos + 1 < bytes.length; i++, pos += 2) {
    out += String.fromCharCode((bytes[pos] ?? 0) | ((bytes[pos + 1] ?? 0) << 8));
  }
  return out;
}

function readBiff8InlineString(
  bytes: Uint8Array,
  offset: number,
  lenBytes: 1 | 2,
): string {
  if (offset + lenBytes >= bytes.length) return "";
  const charCount =
    lenBytes === 1
      ? (bytes[offset] ?? 0)
      : (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
  const flags = bytes[offset + lenBytes] ?? 0;
  let pos = offset + lenBytes + 1;
  const isUtf16 = (flags & 0x01) !== 0;
  if (flags & 0x08) pos += 2;
  if (flags & 0x04) pos += 4;
  return isUtf16
    ? decodeBiff8Utf16(bytes, pos, charCount)
    : decodeBiff8Latin1(bytes, pos, charCount);
}

function parseBiff8Sst(chunks: Uint8Array[]): string[] {
  const first = chunks[0];
  if (!first || first.length < 8) return [];
  const firstDv = new DataView(first.buffer, first.byteOffset, first.byteLength);
  const uniqueCount = firstDv.getUint32(4, true);
  if (uniqueCount > 2_000_000) return [];

  let chunkIdx = 0;
  let pos = 8;

  const ensureBytes = (n: number): boolean => {
    while (chunkIdx < chunks.length) {
      const cur = chunks[chunkIdx];
      if (!cur) return false;
      if (pos + n <= cur.length) return true;
      chunkIdx++;
      pos = 0;
    }
    return false;
  };

  const readU8 = (): number => {
    if (!ensureBytes(1)) return 0;
    const cur = chunks[chunkIdx];
    const v = cur?.[pos] ?? 0;
    pos += 1;
    return v;
  };

  const readU16 = (): number => {
    const lo = readU8();
    const hi = readU8();
    return lo | (hi << 8);
  };

  const readU32 = (): number => {
    const b0 = readU8();
    const b1 = readU8();
    const b2 = readU8();
    const b3 = readU8();
    return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
  };

  const skipBytes = (count: number): void => {
    let rem = count;
    while (rem > 0 && chunkIdx < chunks.length) {
      const cur = chunks[chunkIdx];
      if (!cur) break;
      const avail = cur.length - pos;
      if (avail <= 0) {
        chunkIdx++;
        pos = 0;
        continue;
      }
      const step = Math.min(rem, avail);
      pos += step;
      rem -= step;
    }
  };

  const strings: string[] = [];
  for (let s = 0; s < uniqueCount; s++) {
    if (!ensureBytes(3)) break;
    const charCount = readU16();
    let flags = readU8();
    let isUtf16 = (flags & 0x01) !== 0;
    const richRuns = flags & 0x08 ? readU16() : 0;
    const extBytes = flags & 0x04 ? readU32() : 0;

    let str = "";
    let remChars = charCount;
    while (remChars > 0 && chunkIdx < chunks.length) {
      const cur = chunks[chunkIdx];
      if (!cur) break;
      if (pos >= cur.length) {
        chunkIdx++;
        pos = 0;
        if (chunkIdx >= chunks.length) break;
        const nextChunk = chunks[chunkIdx];
        if (!nextChunk || nextChunk.length === 0) break;
        flags = nextChunk[0] ?? 0;
        isUtf16 = (flags & 0x01) !== 0;
        pos = 1;
        continue;
      }
      const bytesPerChar = isUtf16 ? 2 : 1;
      const availChars = Math.floor((cur.length - pos) / bytesPerChar);
      if (availChars <= 0) {
        chunkIdx++;
        pos = 0;
        if (chunkIdx < chunks.length) {
          const nextChunk = chunks[chunkIdx];
          if (nextChunk && nextChunk.length > 0) {
            flags = nextChunk[0] ?? 0;
            isUtf16 = (flags & 0x01) !== 0;
            pos = 1;
          }
        }
        continue;
      }
      const take = Math.min(remChars, availChars);
      str += isUtf16
        ? decodeBiff8Utf16(cur, pos, take)
        : decodeBiff8Latin1(cur, pos, take);
      pos += take * bytesPerChar;
      remChars -= take;
    }
    if (richRuns > 0) skipBytes(richRuns * 4);
    if (extBytes > 0) skipBytes(extBytes);
    strings.push(str);
  }
  return strings;
}

function extractOle2WorkbookStream(u8: Uint8Array): Uint8Array | null {
  if (u8.length < 512) return null;
  if (u8[0] !== 0xd0 || u8[1] !== 0xcf || u8[2] !== 0x11 || u8[3] !== 0xe0) {
    return null;
  }
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const secShift = dv.getUint16(30, true);
  const miniShift = dv.getUint16(32, true);
  if (secShift < 7 || secShift > 16 || miniShift < 4 || miniShift > secShift) {
    return null;
  }
  const secSize = 1 << secShift;
  const miniSize = 1 << miniShift;
  const dirStart = dv.getInt32(48, true);
  const miniCutoff = dv.getUint32(56, true);
  const miniFatStart = dv.getInt32(60, true);
  const difatStart = dv.getInt32(68, true);
  const numDifat = dv.getUint32(72, true);

  const sectorOffset = (sec: number): number => 512 + sec * secSize;
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const s = dv.getInt32(76 + i * 4, true);
    if (s >= 0) fatSectors.push(s);
  }
  let curDifat = difatStart;
  const seenDifat = new Set<number>();
  for (let d = 0; d < numDifat && curDifat >= 0 && !seenDifat.has(curDifat); d++) {
    seenDifat.add(curDifat);
    const off = sectorOffset(curDifat);
    if (off + secSize > u8.length) break;
    const entries = secSize / 4 - 1;
    for (let i = 0; i < entries; i++) {
      const s = dv.getInt32(off + i * 4, true);
      if (s >= 0) fatSectors.push(s);
    }
    curDifat = dv.getInt32(off + entries * 4, true);
  }

  const fat: number[] = [];
  for (const fs of fatSectors) {
    const off = sectorOffset(fs);
    if (off + secSize > u8.length) continue;
    for (let i = 0; i < secSize; i += 4) {
      fat.push(dv.getInt32(off + i, true));
    }
  }

  const readRegularStream = (startSec: number, limitBytes?: number): Uint8Array => {
    const parts: Uint8Array[] = [];
    let total = 0;
    let sec = startSec;
    const seen = new Set<number>();
    while (sec >= 0 && sec < fat.length && !seen.has(sec)) {
      seen.add(sec);
      const off = sectorOffset(sec);
      if (off >= u8.length) break;
      const chunk = u8.subarray(off, Math.min(u8.length, off + secSize));
      parts.push(chunk);
      total += chunk.length;
      if (limitBytes !== undefined && total >= limitBytes) break;
      sec = fat[sec] ?? -2;
    }
    const finalLen = limitBytes !== undefined ? Math.min(limitBytes, total) : total;
    const out = new Uint8Array(finalLen);
    let cursor = 0;
    for (const p of parts) {
      const take = Math.min(p.length, finalLen - cursor);
      if (take <= 0) break;
      out.set(p.subarray(0, take), cursor);
      cursor += take;
    }
    return out;
  };

  const dirBytes = readRegularStream(dirStart);
  const dirDv = new DataView(
    dirBytes.buffer,
    dirBytes.byteOffset,
    dirBytes.byteLength,
  );
  let rootStart = -1;
  let rootSize = 0;
  let wbStart = -1;
  let wbSize = 0;

  for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
    const nameBytesLen = dirDv.getUint16(off + 64, true);
    const objType = dirBytes[off + 66] ?? 0;
    const startSec = dirDv.getInt32(off + 116, true);
    const size = dirDv.getUint32(off + 120, true);
    if (objType === 5) {
      rootStart = startSec;
      rootSize = size;
      continue;
    }
    if (objType !== 2 || nameBytesLen < 2 || nameBytesLen > 64) continue;
    const chars = Math.max(0, Math.floor(nameBytesLen / 2) - 1);
    const name = decodeBiff8Utf16(dirBytes, off, chars);
    if (/^(?:workbook|book)$/i.test(name)) {
      wbStart = startSec;
      wbSize = size;
      break;
    }
  }
  if (wbStart < 0 || wbSize <= 0) return null;

  if (wbSize < miniCutoff && miniFatStart >= 0 && rootStart >= 0) {
    const miniStream = readRegularStream(rootStart, rootSize);
    const miniFatBytes = readRegularStream(miniFatStart);
    const mfDv = new DataView(
      miniFatBytes.buffer,
      miniFatBytes.byteOffset,
      miniFatBytes.byteLength,
    );
    const miniFat: number[] = [];
    for (let i = 0; i + 4 <= miniFatBytes.length; i += 4) {
      miniFat.push(mfDv.getInt32(i, true));
    }
    const out = new Uint8Array(wbSize);
    let cursor = 0;
    let sec = wbStart;
    const seen = new Set<number>();
    while (sec >= 0 && sec < miniFat.length && !seen.has(sec) && cursor < wbSize) {
      seen.add(sec);
      const off = sec * miniSize;
      if (off >= miniStream.length) break;
      const take = Math.min(miniSize, wbSize - cursor, miniStream.length - off);
      out.set(miniStream.subarray(off, off + take), cursor);
      cursor += take;
      sec = miniFat[sec] ?? -2;
    }
    return out;
  }

  return readRegularStream(wbStart, wbSize);
}

export function parseXlsBuffer(u8: Uint8Array): ParsedSheet[] {
  const stream = extractOle2WorkbookStream(u8);
  if (!stream || stream.length < 8) return [];
  const dv = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);

  const boundSheets: Array<{
    offset: number;
    state: ParsedSheet["state"];
    name: string;
  }> = [];
  let sst: string[] = [];

  let pos = 0;
  while (pos + 4 <= stream.length) {
    const recType = dv.getUint16(pos, true);
    const recLen = dv.getUint16(pos + 2, true);
    const bodyStart = pos + 4;
    const bodyEnd = bodyStart + recLen;
    if (bodyEnd > stream.length) break;

    if (recType === 0x0085 && recLen >= 8) {
      const sheetOffset = dv.getUint32(bodyStart, true);
      const visCode = stream[bodyStart + 4] ?? 0;
      const sheetType = stream[bodyStart + 5] ?? 0;
      if (sheetType === 0) {
        const state: ParsedSheet["state"] =
          visCode === 2 ? "veryHidden" : visCode === 1 ? "hidden" : "visible";
        const name =
          readBiff8InlineString(stream, bodyStart + 6, 1) ||
          `Sheet${boundSheets.length + 1}`;
        boundSheets.push({ offset: sheetOffset, state, name });
      }
      pos = bodyEnd;
    } else if (recType === 0x00fc) {
      const chunks: Uint8Array[] = [stream.subarray(bodyStart, bodyEnd)];
      pos = bodyEnd;
      while (pos + 4 <= stream.length) {
        const nextType = dv.getUint16(pos, true);
        const nextLen = dv.getUint16(pos + 2, true);
        if (nextType !== 0x003c || pos + 4 + nextLen > stream.length) break;
        chunks.push(stream.subarray(pos + 4, pos + 4 + nextLen));
        pos += 4 + nextLen;
      }
      sst = parseBiff8Sst(chunks);
    } else if (recType === 0x000a) {
      break;
    } else {
      pos = bodyEnd;
    }
  }

  const sheets: ParsedSheet[] = [];
  for (const bs of boundSheets) {
    if (bs.offset >= stream.length) continue;
    const cellMap = new Map<string, SheetCell>();
    let maxRow = 0;
    let maxCol = 0;
    let lastFormulaCell: SheetCell | null = null;

    const putCell = (
      row: number,
      col: number,
      value: string,
      num: number | null,
      formula?: string,
    ): SheetCell => {
      if (row + 1 > maxRow) maxRow = row + 1;
      if (col + 1 > maxCol) maxCol = col + 1;
      const cell: SheetCell = {
        ref: `${indexToCol(col)}${row + 1}`,
        row,
        col,
        value,
        num,
        flags: [],
      };
      if (formula !== undefined) cell.formula = formula;
      cellMap.set(`${row}:${col}`, cell);
      return cell;
    };

    let sp = bs.offset;
    let bofDepth = 0;
    while (sp + 4 <= stream.length) {
      const recType = dv.getUint16(sp, true);
      const recLen = dv.getUint16(sp + 2, true);
      const bStart = sp + 4;
      const bEnd = bStart + recLen;
      if (bEnd > stream.length) break;

      if (recType === 0x0809) {
        bofDepth++;
      } else if (recType === 0x000a) {
        bofDepth--;
        if (bofDepth <= 0) break;
      } else if (bofDepth === 1) {
        if (recType === 0x0203 && recLen >= 14) {
          const row = dv.getUint16(bStart, true);
          const col = dv.getUint16(bStart + 2, true);
          const val = dv.getFloat64(bStart + 6, true);
          if (Number.isFinite(val)) putCell(row, col, String(val), val);
          lastFormulaCell = null;
        } else if (recType === 0x027e && recLen >= 10) {
          const row = dv.getUint16(bStart, true);
          const col = dv.getUint16(bStart + 2, true);
          const val = decodeBiff8Rk(dv.getUint32(bStart + 6, true));
          if (Number.isFinite(val)) putCell(row, col, String(val), val);
          lastFormulaCell = null;
        } else if (recType === 0x00bd && recLen >= 6) {
          const row = dv.getUint16(bStart, true);
          const firstCol = dv.getUint16(bStart + 2, true);
          const lastCol = dv.getUint16(bEnd - 2, true);
          for (let c = firstCol; c <= lastCol; c++) {
            const rkOff = bStart + 4 + (c - firstCol) * 6 + 2;
            if (rkOff + 4 > bEnd - 2) break;
            const val = decodeBiff8Rk(dv.getUint32(rkOff, true));
            if (Number.isFinite(val)) putCell(row, c, String(val), val);
          }
          lastFormulaCell = null;
        } else if (recType === 0x00fd && recLen >= 10) {
          const row = dv.getUint16(bStart, true);
          const col = dv.getUint16(bStart + 2, true);
          const sstIdx = dv.getUint32(bStart + 6, true);
          const str = sst[sstIdx] ?? "";
          putCell(row, col, str, null);
          lastFormulaCell = null;
        } else if (recType === 0x0204 && recLen >= 9) {
          const row = dv.getUint16(bStart, true);
          const col = dv.getUint16(bStart + 2, true);
          const str = readBiff8InlineString(stream, bStart + 6, 2);
          putCell(row, col, str, null);
          lastFormulaCell = null;
        } else if (recType === 0x0205 && recLen >= 8) {
          const row = dv.getUint16(bStart, true);
          const col = dv.getUint16(bStart + 2, true);
          const val = stream[bStart + 6] ?? 0;
          const isErr = (stream[bStart + 7] ?? 0) !== 0;
          putCell(row, col, isErr ? "#ERR" : val ? "TRUE" : "FALSE", null);
          lastFormulaCell = null;
        } else if (recType === 0x0006 && recLen >= 20) {
          const row = dv.getUint16(bStart, true);
          const col = dv.getUint16(bStart + 2, true);
          const marker = dv.getUint16(bStart + 12, true);
          if (marker !== 0xffff) {
            const val = dv.getFloat64(bStart + 6, true);
            lastFormulaCell = Number.isFinite(val)
              ? putCell(row, col, String(val), val, "=FORMULA")
              : null;
          } else {
            const kind = stream[bStart + 6] ?? 0;
            if (kind === 0) {
              lastFormulaCell = putCell(row, col, "", null, "=FORMULA");
            } else if (kind === 1) {
              const bVal = (stream[bStart + 8] ?? 0) !== 0;
              lastFormulaCell = putCell(row, col, bVal ? "TRUE" : "FALSE", null, "=FORMULA");
            } else {
              lastFormulaCell = null;
            }
          }
        } else if (recType === 0x0207 && lastFormulaCell && recLen >= 3) {
          const str = readBiff8InlineString(stream, bStart, 2);
          lastFormulaCell.value = str;
          lastFormulaCell = null;
        }
      }

      sp = bEnd;
    }

    if (maxRow > 0 && maxCol > 0) {
      sheets.push(buildParsedSheet(bs.name, bs.state, cellMap, maxRow, maxCol));
    }
  }

  return sheets;
}

export async function analyzeXlsxBuffer(
  buffer: ArrayBuffer,
  filename: string,
): Promise<SpreadsheetReport> {
  const probe = new Uint8Array(buffer);
  if (
    probe.length >= 512 &&
    probe[0] === 0xd0 &&
    probe[1] === 0xcf &&
    probe[2] === 0x11 &&
    probe[3] === 0xe0
  ) {
    const xlsSheets = parseXlsBuffer(probe);
    return analyzeSheets(filename, "xls", xlsSheets);
  }
  const entries = await unzipEntries(buffer);
  const workbookXml = entries.get("xl/workbook.xml") || "";
  const relsXml = entries.get("xl/_rels/workbook.xml.rels") || "";
  const sharedStrings = parseSharedStrings(entries.get("xl/sharedStrings.xml"));

  const relMap = new Map<string, string>();
  for (const m of relsXml.matchAll(
    /<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g,
  )) {
    const id = m[1];
    const target = m[2];
    if (id && target) relMap.set(id, target.replace(/^\/+/, ""));
  }

  const sheets: ParsedSheet[] = [];
  let sheetIndex = 0;
  for (const m of workbookXml.matchAll(/<sheet\b([^>]+)\/>/g)) {
    sheetIndex++;
    const attrs = m[1] ?? "";
    const name = decodeXmlEntities(
      attrs.match(/\bname="([^"]+)"/)?.[1] || `Sheet${sheetIndex}`,
    );
    const stateRaw = attrs.match(/\bstate="([^"]+)"/)?.[1];
    const state: ParsedSheet["state"] =
      stateRaw === "veryHidden"
        ? "veryHidden"
        : stateRaw === "hidden"
          ? "hidden"
          : "visible";
    const rid = attrs.match(/\br:id="([^"]+)"/)?.[1] || "";
    const target = relMap.get(rid);
    const path = target
      ? target.startsWith("xl/")
        ? target
        : `xl/${target}`
      : `xl/worksheets/sheet${sheetIndex}.xml`;
    const sheetXml = entries.get(path);
    if (!sheetXml) continue;

    const sheetFile = path.split("/").pop() || "";
    const sheetRels = entries.get(`xl/worksheets/_rels/${sheetFile}.rels`) || "";
    const commentTarget = sheetRels.match(
      /Type="[^"]*comments"[^>]*Target="([^"]+)"/,
    )?.[1];
    let commentsXml: string | undefined;
    if (commentTarget) {
      const normalized = commentTarget.replace(/^\.\.\//, "xl/");
      commentsXml = entries.get(normalized);
    } else {
      commentsXml = entries.get(`xl/comments${sheetIndex}.xml`);
    }

    sheets.push(
      parseWorksheet(
        name,
        state,
        sheetXml,
        sharedStrings,
        parseComments(commentsXml),
      ),
    );
  }

  const calcChainXml = entries.get("xl/calcChain.xml") || "";
  const coreXml = entries.get("docProps/core.xml") || "";
  const extractCoreTag = (tag: string): string | undefined => {
    const m = coreXml.match(new RegExp(`(?:<|:)${tag}(?:\\s[^>]*)?>([^<]+)<`, "i"));
    const val = m?.[1]?.trim();
    return val ? decodeXmlEntities(val) : undefined;
  };
  const workbookMeta: WorkbookMeta = {
    hasCalcChain: calcChainXml.length > 0,
    calcChainCount: calcChainXml ? (calcChainXml.match(/<c\b/g)?.length ?? 0) : 0,
    creator: extractCoreTag("creator"),
    lastModifiedBy: extractCoreTag("lastModifiedBy"),
    created: extractCoreTag("created"),
    modified: extractCoreTag("modified"),
  };

  const report = analyzeSheets(filename, "xlsx", sheets);
  return { ...report, workbookMeta };
}

export function analyzeCsvText(
  text: string,
  filename: string,
): SpreadsheetReport {
  const sheet = parseCsvToSheet(text, filename.replace(/\.[^.]+$/, "") || "Data");
  return analyzeSheets(filename, "csv", [sheet]);
}

export function createSampleSourceDataCsv(): string {
  const rows = [
    "Sample,Control_Intensity,Treated_Group_A,Treated_Group_B,Normalized_Mean",
    "S01,102.41,114.81,102.41,=AVERAGE(B2:D2)+18.5",
    "S02,98.76,111.16,98.76,=RANDBETWEEN(95,125)",
    "S03,115.23,127.63,115.23,=RANDBETWEEN(95,125)",
    "S04,107.88,120.28,107.88,118.42",
    "S05,94.12,106.52,94.12,112.19",
    "S06,121.65,134.05,121.65,126.80",
    "S07,109.34,121.74,109.34,119.51",
    "S08,103.59,115.99,103.59,115.04",
    "S09,117.40,129.80,117.40,124.22",
    "S10,99.85,112.25,99.85,114.67",
  ];
  return rows.join("\n");
}
