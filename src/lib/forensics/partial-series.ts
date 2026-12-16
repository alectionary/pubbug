export interface NumericRunInput {
  sheet: string;
  colLetter: string;
  header: string;
  startRow: number;
  values: number[];
  hasFormulaCells?: boolean | undefined;
}

export interface PartialRangeEndpoint {
  sheet: string;
  colLetter: string;
  header: string;
  startRow: number;
  endRow: number;
  cells: string;
}

export interface PartialSeriesMatch {
  id: string;
  a: PartialRangeEndpoint;
  b: PartialRangeEndpoint;
  n: number;
  slope: number;
  offset: number;
  exactCount: number;
  maxError: number;
  beforeDisagrees: boolean;
  afterDisagrees: boolean;
  crossSheet: boolean;
  rowShifted: boolean;
  possibleAxis: boolean;
  excelFormula: string;
  summary: string;
}

export interface PartialSeriesReport {
  runsIndexed: number;
  suppressedSeeds: number;
  matches: PartialSeriesMatch[];
}

const AXIS_HEADER_RE =
  /\b(?:time|wavelength|energy|2\s*theta|angle|wavenumber|raman\s*shift|binding|potential|voltage|cycle|temp|temperature|freq|frequency|index|row|id|step|scan|channel|mass|m\/z|retention|distance|depth|position|year|date)\b|^(?:x|t|wl|nm|ev|hz|sec|min|s)$/i;

const WINDOW_LEN = 12;
const MIN_MATCH_LEN = 16;
const MIN_UNIQUE = 12;
const MIN_UNIQUE_DIFFS = 10;
const MAX_SEED_OCCURRENCES = 12;

function numAt(arr: ArrayLike<number>, index: number): number {
  return arr[index] ?? 0;
}

function isMonotonic(vals: number[]): boolean {
  let inc = true;
  let dec = true;
  for (let i = 1; i < vals.length; i++) {
    const cur = numAt(vals, i);
    const prev = numAt(vals, i - 1);
    if (cur < prev) inc = false;
    if (cur > prev) dec = false;
    if (!inc && !dec) return false;
  }
  return true;
}

function rangeSpan(
  vals: number[],
  start: number,
  len: number,
): { min: number; max: number; minIdx: number; maxIdx: number; ptp: number } {
  let min = Infinity;
  let max = -Infinity;
  let minIdx = start;
  let maxIdx = start;
  for (let k = start; k < start + len; k++) {
    const v = numAt(vals, k);
    if (v < min) {
      min = v;
      minIdx = k;
    }
    if (v > max) {
      max = v;
      maxIdx = k;
    }
  }
  return { min, max, minIdx, maxIdx, ptp: max - min };
}

function quantizeValueKey(vals: number[], start: number): string {
  const parts: string[] = [];
  for (let k = 0; k < WINDOW_LEN; k++) {
    const v = numAt(vals, start + k);
    parts.push(Object.is(v, -0) ? "0" : String(v));
  }
  return "E:" + parts.join("|");
}

function extractSeeds(vals: number[]): Array<{ idx: number; key: string }> {
  const out: Array<{ idx: number; key: string }> = [];
  if (vals.length < WINDOW_LEN) return out;
  const diffs = new Float64Array(vals.length - 1);
  for (let i = 0; i < vals.length - 1; i++) {
    diffs[i] = numAt(vals, i + 1) - numAt(vals, i);
  }
  const winDiffLen = WINDOW_LEN - 1;
  for (let i = 0; i <= vals.length - WINDOW_LEN; i++) {
    let minD = Infinity;
    let maxD = -Infinity;
    let maxAbsIdx = 0;
    let maxAbs = 0;
    let turns = 0;
    for (let k = 0; k < winDiffLen; k++) {
      const d = numAt(diffs, i + k);
      if (d < minD) minD = d;
      if (d > maxD) maxD = d;
      const ad = Math.abs(d);
      if (ad > maxAbs) {
        maxAbs = ad;
        maxAbsIdx = k;
      }
      if (k > 0 && d * numAt(diffs, i + k - 1) < 0) {
        turns++;
      }
    }
    const varied = maxD - minD > maxAbs * 1e-6;
    if (!varied) continue;
    if (turns < 3) {
      out.push({ idx: i, key: quantizeValueKey(vals, i) });
    } else {
      const scale = numAt(diffs, i + maxAbsIdx);
      if (!Number.isFinite(scale) || scale === 0) continue;
      const parts: string[] = [];
      for (let k = 0; k < winDiffLen; k++) {
        const q = Math.round((numAt(diffs, i + k) / scale) * 1000);
        parts.push(String(Object.is(q, -0) ? 0 : q));
      }
      out.push({ idx: i, key: "A:" + parts.join(",") });
    }
  }
  return out;
}

function extendMatch(
  x: number[],
  y: number[],
  iStart: number,
  jStart: number,
): {
  i: number;
  j: number;
  n: number;
  slope: number;
  offset: number;
  exactCount: number;
  maxError: number;
  beforeDisagrees: boolean;
  afterDisagrees: boolean;
} | null {
  const spanA = rangeSpan(x, iStart, WINDOW_LEN);
  const spanB = rangeSpan(y, jStart, WINDOW_LEN);
  if (spanA.ptp <= 0 || spanB.ptp <= 0) return null;

  const lowOff = spanA.minIdx - iStart;
  const highOff = spanA.maxIdx - iStart;
  const xLow = numAt(x, iStart + lowOff);
  const xHigh = numAt(x, iStart + highOff);
  const yLow = numAt(y, jStart + lowOff);
  const yHigh = numAt(y, jStart + highOff);
  const slope = (yHigh - yLow) / (xHigh - xLow);
  const offset = yLow - slope * xLow;
  const tol = spanB.ptp * 1e-7;
  if (
    !Number.isFinite(slope) ||
    !Number.isFinite(offset) ||
    !Number.isFinite(tol) ||
    slope === 0 ||
    tol <= 0
  ) {
    return null;
  }

  let minD = Infinity;
  let maxD = -Infinity;
  for (let k = 0; k < WINDOW_LEN; k++) {
    const xv = numAt(x, iStart + k);
    const yv = numAt(y, jStart + k);
    if (Math.abs(yv - (slope * xv + offset)) > tol) return null;
    if (k > 0) {
      const d = xv - numAt(x, iStart + k - 1);
      if (d < minD) minD = d;
      if (d > maxD) maxD = d;
    }
  }
  if (maxD - minD < spanA.ptp * 1e-6) return null;

  let i = iStart;
  let j = jStart;
  while (
    i > 0 &&
    j > 0 &&
    Math.abs(numAt(y, j - 1) - (slope * numAt(x, i - 1) + offset)) <= tol
  ) {
    i--;
    j--;
  }
  let n = 0;
  while (
    i + n < x.length &&
    j + n < y.length &&
    Math.abs(numAt(y, j + n) - (slope * numAt(x, i + n) + offset)) <= tol
  ) {
    n++;
  }
  if (n < MIN_MATCH_LEN) return null;

  let exactCount = 0;
  let maxError = 0;
  for (let k = 0; k < n; k++) {
    const xv = numAt(x, i + k);
    const yv = numAt(y, j + k);
    if (xv === yv) exactCount++;
    const err = Math.abs(yv - (slope * xv + offset));
    if (err > maxError) maxError = err;
  }

  return {
    i,
    j,
    n,
    slope,
    offset,
    exactCount,
    maxError,
    beforeDisagrees: Math.min(i, j) > 0,
    afterDisagrees: Math.min(x.length - i - n, y.length - j - n) > 0,
  };
}

function countUnique(vals: number[], start: number, n: number): number {
  const s = new Set<number>();
  for (let k = 0; k < n; k++) s.add(numAt(vals, start + k));
  return s.size;
}

function countUniqueScaledDiffs(vals: number[], start: number, n: number): number {
  const { ptp } = rangeSpan(vals, start, n);
  if (ptp <= 0) return 0;
  const s = new Set<number>();
  for (let k = 1; k < n; k++) {
    s.add(Math.round(((numAt(vals, start + k) - numAt(vals, start + k - 1)) / ptp) * 1e6));
  }
  return s.size;
}

function quoteSheet(name: string): string {
  return /^[A-Za-z0-9_]+$/.test(name) ? name : `'${name.replaceAll("'", "''")}'`;
}

function formatEndpoint(
  run: NumericRunInput,
  offsetIdx: number,
  n: number,
): PartialRangeEndpoint {
  const startRow = run.startRow + offsetIdx;
  const endRow = startRow + n - 1;
  return {
    sheet: run.sheet,
    colLetter: run.colLetter,
    header: run.header,
    startRow,
    endRow,
    cells: `${run.colLetter}${startRow}:${run.colLetter}${endRow}`,
  };
}

export function scanPartialSeriesReuse(
  runs: NumericRunInput[],
  options: { maxMatches?: number | undefined } = {},
): PartialSeriesReport {
  const maxMatches = options.maxMatches ?? 40;
  const eligible = runs.filter(
    (r) => !r.hasFormulaCells && r.values.length >= MIN_MATCH_LEN,
  );
  const index = new Map<string, Array<[number, number]>>();
  const matches: PartialSeriesMatch[] = [];
  let suppressedSeeds = 0;

  for (let current = 0; current < eligible.length; current++) {
    const curRun = eligible[current];
    if (!curRun) continue;
    const x = curRun.values;
    const covered = new Map<string, number>();

    for (const { idx: j, key } of extractSeeds(x)) {
      let group = index.get(key);
      if (!group) {
        group = [];
        index.set(key, group);
      }
      if (group.length >= MAX_SEED_OCCURRENCES) {
        suppressedSeeds++;
        continue;
      }

      for (const [other, i] of group) {
        if (other === current) continue;
        const covKey = `${other}:${i - j}`;
        if (j < (covered.get(covKey) ?? 0)) continue;
        const leftRun = eligible[other];
        if (!leftRun) continue;
        const y = leftRun.values;
        const ext = extendMatch(y, x, i, j);
        if (!ext) continue;

        covered.set(covKey, ext.j + ext.n);
        if (
          countUnique(y, ext.i, ext.n) < MIN_UNIQUE ||
          countUnique(x, ext.j, ext.n) < MIN_UNIQUE
        ) {
          continue;
        }
        if (countUniqueScaledDiffs(y, ext.i, ext.n) < MIN_UNIQUE_DIFFS) {
          continue;
        }

        const sliceA = y.slice(ext.i, ext.i + ext.n);
        const sliceB = x.slice(ext.j, ext.j + ext.n);
        const mono = isMonotonic(sliceA) && isMonotonic(sliceB);
        const axisHeader =
          AXIS_HEADER_RE.test(leftRun.header) || AXIS_HEADER_RE.test(curRun.header);
        const possibleAxis = mono && axisHeader;

        const a = formatEndpoint(leftRun, ext.i, ext.n);
        const b = formatEndpoint(curRun, ext.j, ext.n);
        const crossSheet = a.sheet !== b.sheet;
        const rowShifted = a.startRow !== b.startRow;
        const isExact = ext.exactCount === ext.n;
        const isShift =
          !isExact && Math.abs(ext.slope - 1) <= 1e-6 && Math.abs(ext.offset) > 1e-9;

        const refA = `${quoteSheet(a.sheet)}!${a.cells}`;
        const refB = `${quoteSheet(b.sheet)}!${b.cells}`;
        const excelFormula = isExact
          ? `=SUMPRODUCT(--(${refA}<>${refB}))`
          : isShift
            ? `=MAX(ABS(${refB}-${refA}-(${ext.offset})))`
            : `=MAX(ABS(${refB}-(${ext.slope}*${refA}+(${ext.offset}))))`;

        const relation = isExact
          ? "exact literal match"
          : isShift
            ? `constant shift (${ext.offset >= 0 ? "+" : ""}${ext.offset.toPrecision(6)})`
            : `affine relation (B ≈ ${ext.slope.toPrecision(6)} × A ${ext.offset >= 0 ? "+" : "−"} ${Math.abs(ext.offset).toPrecision(6)})`;

        const boundaryParts: string[] = [];
        if (ext.beforeDisagrees) boundaryParts.push("preceding cell disagrees");
        if (ext.afterDisagrees) boundaryParts.push("following cell disagrees");
        const boundaryNote = boundaryParts.length
          ? ` Boundary: ${boundaryParts.join(" & ")}.`
          : "";

        matches.push({
          id: `partial-${matches.length + 1}-${a.sheet}-${a.cells}-${b.sheet}-${b.cells}`,
          a,
          b,
          n: ext.n,
          slope: ext.slope,
          offset: ext.offset,
          exactCount: ext.exactCount,
          maxError: ext.maxError,
          beforeDisagrees: ext.beforeDisagrees,
          afterDisagrees: ext.afterDisagrees,
          crossSheet,
          rowShifted,
          possibleAxis,
          excelFormula,
          summary: `${refA} (${a.header}) ↔ ${refB} (${b.header}): ${ext.n} literal cells, ${relation} (max residual ${ext.maxError.toExponential(2)}).${boundaryNote}${possibleAxis ? " Monotonic axis-like header — verify whether this is a shared coordinate axis." : ""}`,
        });

        if (matches.length >= maxMatches) {
          return {
            runsIndexed: eligible.length,
            suppressedSeeds,
            matches,
          };
        }
      }

      group.push([current, j]);
    }
  }

  const sortedMatches = matches.toSorted((u, v) => {
    if (u.possibleAxis !== v.possibleAxis) return u.possibleAxis ? 1 : -1;
    const uSpliced = u.beforeDisagrees || u.afterDisagrees ? 1 : 0;
    const vSpliced = v.beforeDisagrees || v.afterDisagrees ? 1 : 0;
    if (uSpliced !== vSpliced) return vSpliced - uSpliced;
    if (u.crossSheet !== v.crossSheet) return u.crossSheet ? -1 : 1;
    return v.n - u.n;
  });

  return {
    runsIndexed: eligible.length,
    suppressedSeeds,
    matches: sortedMatches,
  };
}
