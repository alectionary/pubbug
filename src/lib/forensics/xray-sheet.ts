import {
  scanPartialSeriesReuse,
  type NumericRunInput,
  type PartialSeriesMatch,
} from "./partial-series";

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
    | "shared_decimal_tails";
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
  format: "xlsx" | "csv";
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
  /(?:\b(?:raman\s*shift|wavenumber|wave\s*number|wavelength|binding\s*energy|photon\s*energy|kinetic\s*energy|excitation\s*energy|2\s*theta|diffraction\s*angle|scattering\s*angle|retention\s*time|elution\s*time|potential|voltage|m\/z|mass[\s/-]*to[\s/-]*charge)\b|\benergy\s*\(\s*(?:eV|keV|meV)\s*\)|\btime\s*\(\s*(?:h|hr|hrs|hour|hours|min|mins|sec|s|ms|us|ns|day|days)\s*\)|\bvs\.?\s*(?:rhe|she|sce|nhe|ag\/agcl|hg\/hgo|hg\/hg2so4|li\/li\+?)|\bcm\s*[-−–]?\s*1\b|cm⁻¹|Å\s*[-−–]?\s*1|Å⁻¹|\bR\s*\+\s*[αa]\s*\(?\s*Å|[κk]\s*\(\s*Å|h[νv]\s*\(\s*eV\s*\)|2θ)/i;

const SD_HEADER_RE =
  /\b(?:sd|std|stdev|s\.?d\.?|std\.?\s*dev(?:iation)?)\b/i;
const SEM_HEADER_RE =
  /\b(?:sem|s\.?e\.?m\.?|se|std\.?\s*err(?:or)?|error|err)\b/i;
const EXPERIMENTAL_ARM_RE =
  /\b(?:ctrl|control|treat(?:ed|ment)?|group|arm|wt|ko|mut(?:ant)?|vehicle|veh|pbs|drug|dose|rep(?:licate)?|sample|mouse|mice|donor|patient|lnp|ipm|fapi|day|week|hour|mean|avg|average)\b/i;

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
  const topCell = sheet.rows[0]?.[col.col];
  if (!topCell || topCell.num === null) return false;
  if (col.header !== col.letter && col.header !== topCell.value.trim()) return false;
  if (col.vals.length < 6) return false;
  let pos = 0;
  let neg = 0;
  let minAbs = Infinity;
  let maxAbs = 0;
  for (let k = 1; k < col.vals.length; k++) {
    const d = (col.vals[k] ?? 0) - (col.vals[k - 1] ?? 0);
    if (d > 1e-12) pos++;
    else if (d < -1e-12) neg++;
    else return false;
    const ad = Math.abs(d);
    if (ad < minAbs) minAbs = ad;
    if (ad > maxAbs) maxAbs = ad;
  }
  const nDiffs = col.vals.length - 1;
  if (pos !== nDiffs && neg !== nDiffs) return false;
  if (minAbs <= 1e-12 || maxAbs / minAbs > 1.25) return false;
  return true;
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
  for (const mm of xml.matchAll(/<mergeCell\b[^>]*\bref="([A-Z]+)(\d+):([A-Z]+)(\d+)"/g)) {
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

function analyzeSheets(
  filename: string,
  format: "xlsx" | "csv",
  sheets: ParsedSheet[],
): SpreadsheetReport {
  const anomalies: SpreadsheetAnomaly[] = [];
  let formulaCount = 0;
  let numericCellCount = 0;
  let hiddenSheetCount = 0;
  const sheetCellLookups = new Map<string, Map<string, SheetCell>>();
  const literalRuns: NumericRunInput[] = [];
  const fullColumnCloneKeys = new Set<string>();
  const unlabelledAxisColKeys = new Set<string>();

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

    const cellLookup = new Map<string, SheetCell>();
    sheetCellLookups.set(sheet.name, cellLookup);
    const backcalcHits: Array<{ ref: string; formula: string }> = [];
    const constMultHits: Array<{ ref: string; formula: string; factor: string }> = [];
    const BACKCALC_RE =
      /(?:(?:\$?[A-Z]{1,3}\$?\d+)\s*\*\s*([3-9])|([3-9])\s*\*\s*(?:\$?[A-Z]{1,3}\$?\d+))\s*-\s*\(?\s*\$?[A-Z]{1,3}\$?\d+\s*[+-]\s*\$?[A-Z]{1,3}\$?\d+/i;
    const CONST_MULT_RE =
      /^(?:\$?([A-Z]{1,3})\$?(\d+)\*(\d+\.\d{2,})|(\d+\.\d{2,})\*\$?([A-Z]{1,3})\$?(\d+))$/i;

    for (const row of sheet.rows) {
      for (const cell of row) {
        cellLookup.set(cell.ref, cell);
        if (cell.formula) formulaCount++;
        if (cell.num !== null) numericCellCount++;

        if (cell.formula) {
          const normF = cell.formula.replace(/^=+/, "").trim();
          if (BACKCALC_RE.test(normF)) {
            cell.flags.push("backcalc_formula");
            backcalcHits.push({ ref: cell.ref, formula: normF });
          } else {
            const compactF = normF.replace(/\s+/g, "");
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

        if (
          cell.formula &&
          /\b(?:RAND|RANDBETWEEN|RANDARRAY|NORM\.?INV|NORMSINV)\s*\(/i.test(
            cell.formula,
          )
        ) {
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
          const avgAdd = cell.formula.match(
            /\b(?:AVERAGE|MEAN|MEDIAN|STDEV(?:\.[SP])?)\s*\([^)]+\)\s*([+-])\s*(\d+(?:\.\d+)?)/i,
          );
          const avgMul = cell.formula.match(
            /\b(?:AVERAGE|MEAN|MEDIAN)\s*\([^)]+\)\s*([*/])\s*(\d+(?:\.\d+)?)/i,
          );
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
          if (
            /\b(?:fake|adjust|tweak|change|fix|swap|copy|replace|reviewer|make\s+sig|p\s*<)/i.test(
              cell.comment,
            )
          ) {
            anomalies.push({
              id: `comment-${sheet.name}-${cell.ref}`,
              kind: "suspicious_comment",
              severity: "HIGH",
              sheet: sheet.name,
              location: `${sheet.name}!${cell.ref}`,
              title: "Notable author comment in workbook",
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
        detail: `Worksheet "${sheet.name}" contains ${constMultHits.length} live formulas scaling a same-row cell by a non-unit constant multiplier (e.g. ${sample}). Verify whether one experimental group or donor series was synthesized by multiplying another group's values.`,
        cells: constMultHits.slice(0, 40).map((h) => h.ref),
      });
    }

    const numericCols: Array<{
      col: number;
      letter: string;
      header: string;
      rows: number[];
      vals: number[];
      unlabelledAxis: boolean;
    }> = [];

    for (let c = 0; c < sheet.colCount; c++) {
      const rIdx: number[] = [];
      const vals: number[] = [];
      let runStart = -1;
      let runVals: number[] = [];
      const flushRun = () => {
        if (runVals.length >= 16) {
          literalRuns.push({
            sheet: sheet.name,
            colLetter: indexToCol(c),
            header: sheet.headers[c] || indexToCol(c),
            startRow: runStart + 1,
            values: runVals,
            hasFormulaCells: false,
          });
        }
        runStart = -1;
        runVals = [];
      };
      for (let r = 0; r < sheet.rowCount; r++) {
        if (isMetadataFooterRow(sheet, r)) {
          flushRun();
          continue;
        }
        const cell = sheet.rows[r]?.[c];
        if (cell && cell.num !== null) {
          rIdx.push(r);
          vals.push(cell.num);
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
        const uniq = new Set(vals.map((v) => v.toFixed(6))).size;
        const diffs = vals.slice(1).map((v, i) => v - (vals[i] ?? 0));
        const firstDiff = diffs[0];
        const exactUniformGrid =
          diffs.length >= 5 &&
          firstDiff !== undefined &&
          diffs.every((d) => Math.abs(d - firstDiff) < 1e-6);
        let roundedLinearAxis = false;
        if (!exactUniformGrid && vals.length >= 10) {
          const nonDec = diffs.every((d) => d >= -1e-9);
          const nonInc = diffs.every((d) => d <= 1e-9);
          if (nonDec || nonInc) {
            const nPts = vals.length;
            const mx = (nPts - 1) / 2;
            const my = vals.reduce((s, v) => s + v, 0) / nPts;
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
        }
        if (uniq >= 5 && !exactUniformGrid && !roundedLinearAxis) {
          const candidateCol = {
            col: c,
            letter: indexToCol(c),
            header: sheet.headers[c] || indexToCol(c),
            rows: rIdx,
            vals,
          };
          const unlabelledAxis = isUnlabelledMonotonicAxis(candidateCol, sheet);
          if (unlabelledAxis) {
            unlabelledAxisColKeys.add(`${sheet.name}:${candidateCol.letter}`);
          }
          numericCols.push({
            ...candidateCol,
            unlabelledAxis,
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

    for (let i = 0; i < numericCols.length; i++) {
      for (let j = i + 1; j < numericCols.length; j++) {
        const a = numericCols[i];
        const b = numericCols[j];
        if (!a || !b) continue;
        const mapA = new Map<number, number>();
        for (let k = 0; k < a.rows.length; k++) {
          const rVal = a.rows[k];
          const vVal = a.vals[k];
          if (rVal !== undefined && vVal !== undefined) mapA.set(rVal, vVal);
        }
        const sharedRows: number[] = [];
        const xs: number[] = [];
        const ys: number[] = [];
        for (let k = 0; k < b.rows.length; k++) {
          const br = b.rows[k];
          const bv = b.vals[k];
          if (br === undefined || bv === undefined) continue;
          const av = mapA.get(br);
          if (av !== undefined) {
            sharedRows.push(br);
            xs.push(av);
            ys.push(bv);
          }
        }
        if (xs.length < 6) continue;

        const diffs = xs.map((x, idx) => (ys[idx] ?? 0) - x);
        const exactMatches = diffs.filter((d) => Math.abs(d) < 1e-7).length;
        const flaggedCells = sharedRows
          .slice(0, 40)
          .flatMap((r) => [`${a.letter}${r + 1}`, `${b.letter}${r + 1}`]);

        if (exactMatches === xs.length) {
          const aAxis = isPhysicalAxisHeader(a.header);
          const bAxis = isPhysicalAxisHeader(b.header);
          if (
            (aAxis && bAxis) ||
            (aAxis && b.header === b.letter) ||
            (bAxis && a.header === a.letter) ||
            (a.unlabelledAxis && b.unlabelledAxis && Math.abs(b.col - a.col) >= 2)
          ) {
            continue;
          }
          for (const ref of flaggedCells) {
            cellLookup.get(ref)?.flags.push("cloned_column");
          }
          fullColumnCloneKeys.add(`${sheet.name}:${a.letter}:${b.letter}`);
          sheetExactClones.push({ a, b, sharedRows, flaggedCells, n: xs.length });
          continue;
        }

        let formulaCellsA = 0;
        let formulaCellsB = 0;
        for (const r of sharedRows) {
          if (cellLookup.get(`${a.letter}${r + 1}`)?.formula) formulaCellsA++;
          if (cellLookup.get(`${b.letter}${r + 1}`)?.formula) formulaCellsB++;
        }
        const pairHasFormulas =
          formulaCellsA >= sharedRows.length * 0.5 ||
          formulaCellsB >= sharedRows.length * 0.5;

        const meanDiff = diffs.reduce((s, d) => s + d, 0) / diffs.length;
        const maxShiftErr = Math.max(
          ...diffs.map((d) => Math.abs(d - meanDiff)),
        );
        const span = Math.max(...xs) - Math.min(...xs);
        if (span > 1e-6 && maxShiftErr < Math.max(1e-5, span * 1e-5)) {
          if (
            pairHasFormulas ||
            (isPhysicalAxisHeader(a.header) && isPhysicalAxisHeader(b.header)) ||
            (a.unlabelledAxis && b.unlabelledAxis && Math.abs(b.col - a.col) >= 2)
          ) {
            continue;
          }
          fullColumnCloneKeys.add(`${sheet.name}:${a.letter}:${b.letter}`);
          for (const ref of flaggedCells) {
            cellLookup.get(ref)?.flags.push("shifted_column");
          }
          anomalies.push({
            id: `shift-${sheet.name}-${a.letter}-${b.letter}`,
            kind: "shifted_column",
            severity: "CRITICAL",
            sheet: sheet.name,
            location: `${sheet.name}!${a.letter}:${a.letter} & ${b.letter}:${b.letter}`,
            title: `Constant-shifted column (${b.header} = ${a.header} + ${meanDiff.toFixed(4)})`,
            detail: `Every value in ${b.letter} equals ${a.letter} shifted by constant ${meanDiff >= 0 ? "+" : ""}${meanDiff.toFixed(4)} across ${xs.length} rows (max residual ${maxShiftErr.toExponential(2)}).`,
            cells: flaggedCells,
          });
          continue;
        }

        const meanX = xs.reduce((s, v) => s + v, 0) / xs.length;
        const meanY = ys.reduce((s, v) => s + v, 0) / ys.length;
        let num = 0;
        let denX = 0;
        let denY = 0;
        for (let k = 0; k < xs.length; k++) {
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
          if (Math.abs(rLoo) <= 0.99) continue;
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
          const r2 = den2x > 1e-12 && den2y > 1e-12 ? num2 / Math.sqrt(den2x * den2y) : 0;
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
          const xSpan = Math.max(...xs) - Math.min(...xs);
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
          const noisyMatch =
            !isPiecewiseLinearRamp &&
            signChanges >= Math.max(3, Math.floor(d2x.length * 0.25)) &&
            Math.abs(r2) > 0.9;
          const oversampledExactMatch =
            !isPiecewiseLinearRamp &&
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
              isPhysicalAxisHeader(a.header) &&
              isPhysicalAxisHeader(b.header)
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
              )
            ) {
              continue;
            }
            const isExactLock =
              Math.abs(r2) > 0.999 && relMaxResidual < 1e-4 && xs.length >= 20;
            for (const ref of flaggedCells) {
              cellLookup.get(ref)?.flags.push("shifted_column");
            }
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
      nc.rows.every((r) => !cellLookup.get(`${nc.letter}${r + 1}`)?.formula),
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
        const sumSpan = Math.max(...rowSums) - Math.min(...rowSums);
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
          const spread = Math.max(...shares.map((sv) => Math.abs(sv - sm)));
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
          const flaggedCells = commonRows
            .slice(0, 20)
            .flatMap((r) => grp.map((g) => `${g.letter}${r + 1}`));
          for (const ref of flaggedCells) {
            cellLookup.get(ref)?.flags.push("constant_row_shares");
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
      const mapA = new Map<number, number>();
      for (let k = 0; k < a.rows.length; k++) {
        const rVal = a.rows[k];
        const vVal = a.vals[k];
        if (rVal !== undefined && vVal !== undefined) mapA.set(rVal, vVal);
      }
      for (let j = i + 1; j < numericCols.length; j++) {
        const b = numericCols[j];
        if (!b || Math.abs(b.col - a.col) > 6) continue;
        if (isNormalizedSiblingPair(a, b)) continue;
        if (coveredShareCols.has(a.col) && coveredShareCols.has(b.col)) continue;
        if (fullColumnCloneKeys.has(`${sheet.name}:${a.letter}:${b.letter}`)) continue;
        if (isPhysicalAxisHeader(a.header) && isPhysicalAxisHeader(b.header)) continue;
        const mapB = new Map<number, number>();
        for (let k = 0; k < b.rows.length; k++) {
          const rVal = b.rows[k];
          const vVal = b.vals[k];
          if (rVal !== undefined && vVal !== undefined) mapB.set(rVal, vVal);
        }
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
          const cellA = cellLookup.get(`${a.letter}${r + 1}`);
          const cellB = cellLookup.get(`${b.letter}${r + 1}`);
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
        const xSpan = Math.max(...xs) - Math.min(...xs);
        const xMeanAbs = xs.reduce((s, v) => s + Math.abs(v), 0) / xs.length;
        if (xMeanAbs < 1e-9 || xSpan / xMeanAbs < 0.01) continue;
        const meanR = ratios.reduce((s, v) => s + v, 0) / ratios.length;
        if (Math.abs(meanR) < 1e-6 || Math.abs(meanR - 1) < 1e-3) continue;
        const ySpan = Math.max(...ys) - Math.min(...ys);
        if (
          isBenignSdSemPair(
            a.header,
            b.header,
            meanR,
            0,
            Math.abs(b.col - a.col),
            ySpan,
          )
        ) {
          continue;
        }
        const maxDev = Math.max(...ratios.map((rv) => Math.abs(rv - meanR)));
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
            (/\b(?:sd|std|stdev|sem|se|err|error|cv)\b/i.test(b.header) ||
              relSpread < 1e-4);
          const flaggedCells = sharedRows
            .slice(0, 40)
            .flatMap((r) => [`${a.letter}${r + 1}`, `${b.letter}${r + 1}`]);
          for (const ref of flaggedCells) {
            cellLookup.get(ref)?.flags.push("constant_ratio");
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
    const walkSamples: string[] = [];
    const sheetAxisCols = new Set(
      numericCols
        .filter((nc) => isPhysicalAxisHeader(nc.header) || nc.unlabelledAxis)
        .map((nc) => nc.col),
    );
    for (let r = 0; r < sheet.rowCount; r++) {
      if (isMetadataFooterRow(sheet, r)) continue;
      const row = sheet.rows[r];
      if (!row) continue;
      for (let c = 0; c < row.length; c++) {
        if (sheetAxisCols.has(c) || isPhysicalAxisHeader(sheet.headers[c] ?? "")) continue;
        const cell = row[c];
        if (!cell || cell.num === null || cell.formula) continue;
        const raw = cell.value.trim();
        const fm = /^-?\d+\.(\d{4,10})$/.exec(raw);
        const frac = fm?.[1];
        if (!frac) continue;
        if (frac.length >= 6 && /(\d)\1{3,}$/.test(frac)) continue;
        walkCells++;
        if (walkRefs.length < 40) walkRefs.push(cell.ref);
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
        for (const ref of walkRefs) {
          cellLookup.get(ref)?.flags.push("adjacent_key_walk");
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
        !isPhysicalAxisHeader(nc.header) &&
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
        const cell = cellLookup.get(`${a.letter}${rv + 1}`);
        if (cell && !cell.formula && hasGenuineFourDecimals(vv, cell.value)) {
          mapA.set(rv, { val: vv, raw: cell.value });
        }
      }
      if (mapA.size < 6) continue;
      for (let j = i + 1; j < tailCandidates.length; j++) {
        const b = tailCandidates[j];
        if (!b) continue;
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
          const cellB = cellLookup.get(`${b.letter}${rv + 1}`);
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
        const flaggedCells = run
          .slice(0, 40)
          .flatMap((r) => [`${a.letter}${r + 1}`, `${b.letter}${r + 1}`]);
        for (const ref of flaggedCells) {
          cellLookup.get(ref)?.flags.push("shared_decimal_tails");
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
      if (isPhysicalAxisHeader(col.header)) continue;
      let hiPrecCount = 0;
      let totalPairs = 0;
      let adj1Pairs = 0;
      let longRunCells = 0;
      const runSampleVals: string[] = [];
      const hiPrecRefs: string[] = [];
      for (const r of col.rows) {
        const ref = `${col.letter}${r + 1}`;
        const cell = cellLookup.get(ref);
        if (!cell || cell.formula) continue;
        let digits = cell.value.replace(/[^0-9]/g, "").replace(/^0+/, "");
        if (digits.length >= 15) digits = digits.slice(0, digits.length - 2);
        if (digits.length < 8) continue;
        hiPrecCount++;
        hiPrecRefs.push(ref);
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
        const flaggedCells = hiPrecRefs.slice(0, 40);
        for (const ref of flaggedCells) {
          cellLookup.get(ref)?.flags.push("keyboard_digit_run");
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
      const r1Span = Math.max(...r1Vals) - Math.min(...r1Vals);
      const r1Mean =
        r1Vals.reduce((s, v) => s + Math.abs(v), 0) / r1Vals.length;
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
        for (const ref of flaggedCells) {
          cellLookup.get(ref)?.flags.push("fixed_triplet_ratios");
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
        const flaggedCells = grp
          .slice(0, 6)
          .flatMap((item) => item.rows.slice(half, half + 6).map((r) => `${item.col.letter}${r + 1}`));
        for (const ref of flaggedCells) {
          cellLookup.get(ref)?.flags.push("half_split_template");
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
    }> = [];
    const rowSumModEntries: Array<{
      r: number;
      sum: number;
      dist: number;
      refs: string[];
    }> = [];
    let eligibleSumModRows = 0;

    if (sheet.rowCount <= 120) {
      for (let r = 1; r < sheet.rowCount; r++) {
        if (isMetadataFooterRow(sheet, r)) continue;
        const row = sheet.rows[r];
        if (!row) continue;
        const litNums: Array<{ col: number; val: number; ref: string }> = [];
        for (let c = 1; c < row.length; c++) {
          const cell = row[c];
          if (cell && cell.num !== null && !cell.formula) {
            litNums.push({ col: c, val: cell.num, ref: cell.ref });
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
        const sds = grp.map((x) => x.sd);
        const spread = Math.max(...sds) - Math.min(...sds);
        if (spread < 5e-5) {
          const refs = grp.flatMap((x) => x.refs).slice(0, 40);
          for (const ref of refs) {
            cellLookup.get(ref)?.flags.push("constant_group_sd");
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
      const refs = rowSumModEntries.flatMap((x) => x.refs).slice(0, 48);
      for (const ref of refs) {
        cellLookup.get(ref)?.flags.push("exact_sum_modulus");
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
          .replace(/[-_\s#]*\d+\s*$/, "")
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
          const mx = Math.max(...rawMatrix.map((row) => Math.abs(row[j] ?? 0)));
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
            const wSum = normFit.w.reduce((s, v) => s + v, 0);
            const minW = Math.min(...normFit.w);
            const maxW = Math.max(...normFit.w);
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
              bestHit = {
                basisIdx,
                mixedIdx,
                medNormR2,
                minRawR2: Math.min(...rawR2s),
                minWSum: Math.min(...wSums),
                maxWSum: Math.max(...wSums),
              };
            }
          }
        }

        if (bestHit) {
          const basisLabels = bestHit.basisIdx.map(
            (idx) => entries[idx]?.label ?? `Row ${idx + 1}`,
          );
          const flaggedRefs = bestHit.mixedIdx
            .slice(0, 12)
            .flatMap((idx) => {
              const rowNum = (entries[idx]?.r ?? 0) + 1;
              return featureCols
                .slice(0, 4)
                .map((c) => `${indexToCol(c)}${rowNum}`);
            });
          for (const ref of flaggedRefs) {
            cellLookup.get(ref)?.flags.push("simplex_mixture");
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
          title: `Exact cloned columns (${a.header} ≡ ${b.header})`,
          detail: `Columns ${a.letter} ("${a.header}") and ${b.letter} ("${b.header}") have ${n}/${n} identical numeric values (max diff = 0).`,
          cells: flaggedCells,
          meta: {
            withinGroup: false,
          },
        });
      }
    }
  }

  const DECONV_ENVELOPE_RE =
    /\b(?:envelope|backg(?:roun)?d|baseline|fit\s*sum|total\s*fit|residual)\b/i;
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
      (unlabelledAxisColKeys.has(`${m.a.sheet}:${m.a.colLetter}`) &&
        unlabelledAxisColKeys.has(`${m.b.sheet}:${m.b.colLetter}`))
    ) {
      return false;
    }
    if (
      !m.crossSheet &&
      !m.rowShifted &&
      isBenignSdSemPair(
        m.a.header,
        m.b.header,
        m.slope,
        m.offset,
        Math.abs(colToIndex(m.b.colLetter) - colToIndex(m.a.colLetter)),
        1,
      )
    ) {
      return false;
    }
    return true;
  });

  for (const m of partialMatches) {
    const lookupA = sheetCellLookups.get(m.a.sheet);
    const lookupB = sheetCellLookups.get(m.b.sheet);
    const flaggedRefs: string[] = [];
    for (let r = m.a.startRow; r <= Math.min(m.a.endRow, m.a.startRow + 39); r++) {
      const ref = `${m.a.colLetter}${r}`;
      lookupA?.get(ref)?.flags.push("partial_reuse");
      flaggedRefs.push(ref);
    }
    for (let r = m.b.startRow; r <= Math.min(m.b.endRow, m.b.startRow + 39); r++) {
      const ref = `${m.b.colLetter}${r}`;
      lookupB?.get(ref)?.flags.push("partial_reuse");
      if (m.b.sheet === m.a.sheet) flaggedRefs.push(ref);
    }

    const scopeLabel = m.crossSheet
      ? "Cross-sheet partial splice"
      : m.rowShifted
        ? "Row-shifted partial splice"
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

export async function analyzeXlsxBuffer(
  buffer: ArrayBuffer,
  filename: string,
): Promise<SpreadsheetReport> {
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
