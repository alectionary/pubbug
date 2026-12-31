import { getProcessMap, setBoundedLru, touchBoundedLru } from "../process-cache";
import { isBenignSdSemPair, isPhysicalAxisHeader } from "./xray-sheet";
import {
  DEFAULT_STREAM_MAX_ROWS,
  isOversizedWorksheetEntry,
  LARGE_SHEET_COMPRESSED_BYTES,
  LARGE_SHEET_UNCOMPRESSED_BYTES,
  listXlsxZipEntries,
  sliceZipEntryPayload,
  streamXlsxWorksheetRows,
  type StreamedSheetSummary,
  type XlsxZipEntry,
} from "./xlsx-stream";

export type ColumnData = {
  sheet: string;
  name: string;
  values: number[];
  rowIndices: number[];
  streamedPrefix?: boolean;
};

export type PrngHit = {
  sheet: string;
  column: string;
  family: "numpy_rand" | "numpy_randn" | "python_random" | "r_runif" | "r_rnorm";
  familyLabel: string;
  seed: number;
  offset: number;
  count: number;
  r: number;
  slope: number;
  intercept: number;
  maxResidual: number;
  exactDirect: boolean;
  reproCommand: string;
  sampleGenerated: number[];
  sampleObserved: number[];
};

export type ColumnPairHit = {
  sheet: string;
  colA: string;
  colB: string;
  kind: "exact" | "offset" | "scaled" | "affine";
  count: number;
  summary: string;
  maxResidual: number;
  parameter: number;
  intercept?: number;
};

export type FormulaHit = {
  sheet: string;
  cell: string;
  formula: string;
  kind: "random" | "volatile";
};

export type HiddenSheetHit = {
  sheet: string;
  state: "hidden" | "veryHidden";
};

export type SupplementReport = {
  fileName: string;
  sheetCount: number;
  columnCount: number;
  numericCells: number;
  prngHits: PrngHit[];
  pairHits: ColumnPairHit[];
  formulaHits: FormulaHit[];
  hiddenSheets: HiddenSheetHit[];
  streamedSheets?: StreamedSheetSummary[];
  durationMs: number;
};

const COMMON_SEEDS = [
  ...Array.from({ length: 101 }, (_, i) => i),
  123,
  200,
  256,
  314,
  420,
  500,
  777,
  1000,
  1024,
  1234,
  1337,
  2020,
  2021,
  2022,
  2023,
  2024,
  2025,
  2026,
  4242,
  9999,
  12345,
  54321,
  123456,
  123456789,
];

function invNormCdf(p: number): number {
  const x = Math.min(1 - 1e-15, Math.max(1e-15, p));
  const q = x - 0.5;
  if (Math.abs(q) <= 0.425) {
    const r = 0.180625 - q * q;
    return (
      (q *
        (((((((2509.0809287301227 * r + 33430.57558358813) * r +
          67265.7709270087) *
          r +
          45921.95393154987) *
          r +
          13731.69376550946) *
          r +
          1971.5909503065513) *
          r +
          133.14166789178438) *
          r +
          3.3871328727963665)) /
      (((((((5226.495278852854 * r + 28729.085735721943) * r +
        39307.89580009271) *
        r +
        21213.794301586597) *
        r +
        5394.196021424751) *
        r +
        687.1870074920579) *
        r +
        42.31333070160091) *
        r +
        1.0)
    );
  }
  const rRaw = q < 0 ? x : 1 - x;
  const r = Math.sqrt(-Math.log(rRaw));
  let val: number;
  if (r <= 5.0) {
    const s = r - 1.6;
    val =
      (((((((0.0007745450142783414 * s + 0.022723844989269184) * s +
        0.2417807251774506) *
        s +
        1.2704582524523684) *
        s +
        3.6478483247632045) *
        s +
        5.769497221460691) *
        s +
        4.630337846156546) *
        s +
        1.4234371107496835) /
      (((((((1.0507500716444169e-9 * s + 0.0005475938084995345) * s +
        0.015198666563616457) *
        s +
        0.14810397642748008) *
        s +
        0.6897673349851) *
        s +
        1.6763848301838038) *
        s +
        2.053191626637759) *
        s +
        1.0);
  } else {
    const s = r - 5.0;
    val =
      (((((((2.010334399292288e-7 * s + 0.000027115555687434876) * s +
        0.0012426609473880784) *
        s +
        0.026532189526576124) *
        s +
        0.2965605718285049) *
        s +
        1.7848265399172913) *
        s +
        5.463784911164114) *
        s +
        6.657904643501104) /
      (((((((2.0442631033899397e-15 * s + 1.421511758316446e-7) * s +
        0.000018463183175100548) *
        s +
        0.0007868691311456133) *
        s +
        0.014875361290850615) *
        s +
        0.1369298809227358) *
        s +
        0.599832206555888) *
        s +
        1.0);
  }
  return q < 0 ? -val : val;
}

class MT19937 {
  private mt = new Uint32Array(624);
  private index = 624;
  private hasGauss = false;
  private gauss = 0;

  constructor(seed: number, mode: "numpy" | "python" | "r" = "numpy") {
    if (mode === "python") this.seedPython(seed);
    else if (mode === "r") this.seedR(seed);
    else this.seedInt(seed);
  }

  private at(idx: number): number {
    return this.mt[idx] ?? 0;
  }

  private seedInt(s: number) {
    this.mt[0] = s >>> 0;
    for (let i = 1; i < 624; i++) {
      const prevVal = this.at(i - 1);
      const prev = prevVal ^ (prevVal >>> 30);
      this.mt[i] = (Math.imul(1812433253, prev) + i) >>> 0;
    }
    this.index = 624;
  }

  private seedR(seed: number) {
    let s = seed >>> 0;
    for (let i = 0; i < 51; i++) {
      s = (Math.imul(69069, s) + 1) >>> 0;
    }
    for (let i = 0; i < 624; i++) {
      s = (Math.imul(69069, s) + 1) >>> 0;
      this.mt[i] = s;
    }
    this.index = 624;
  }

  private seedPython(s: number) {
    const key = [s >>> 0];
    this.seedInt(19650218);
    let i = 1;
    let j = 0;
    let k = 624 > key.length ? 624 : key.length;
    for (; k > 0; k--) {
      const prevVal = this.at(i - 1);
      const prev = prevVal ^ (prevVal >>> 30);
      this.mt[i] =
        ((this.at(i) ^ Math.imul(prev, 1664525)) + (key[j] ?? 0) + j) >>> 0;
      i++;
      j++;
      if (i >= 624) {
        this.mt[0] = this.at(623);
        i = 1;
      }
      if (j >= key.length) j = 0;
    }
    for (k = 623; k > 0; k--) {
      const prevVal = this.at(i - 1);
      const prev = prevVal ^ (prevVal >>> 30);
      this.mt[i] = ((this.at(i) ^ Math.imul(prev, 1566083941)) - i) >>> 0;
      i++;
      if (i >= 624) {
        this.mt[0] = this.at(623);
        i = 1;
      }
    }
    this.mt[0] = 0x80000000;
    this.index = 624;
  }

  private twist() {
    for (let i = 0; i < 624; i++) {
      const y = (this.at(i) & 0x80000000) + (this.at((i + 1) % 624) & 0x7fffffff);
      let next = this.at((i + 397) % 624) ^ (y >>> 1);
      if (y & 1) next ^= 0x9908b0df;
      this.mt[i] = next >>> 0;
    }
    this.index = 0;
  }

  nextUint32(): number {
    if (this.index >= 624) this.twist();
    let y = this.at(this.index++);
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }

  nextDouble(): number {
    const a = this.nextUint32() >>> 5;
    const b = this.nextUint32() >>> 6;
    return (a * 67108864.0 + b) / 9007199254740992.0;
  }

  nextDoubleR(): number {
    const scale = 2.3283064365386963e-10;
    const u = this.nextUint32() * scale;
    if (u === 0) return 0.5 * scale;
    if (u === 1) return 1 - 0.5 * scale;
    return u;
  }

  nextNormR(): number {
    const u1 = this.nextDoubleR();
    const u2 = this.nextDoubleR();
    const big = 134217728.0;
    const p = (Math.floor(big * u1) + u2) / big;
    return invNormCdf(p);
  }

  nextGaussNumpy(): number {
    if (this.hasGauss) {
      this.hasGauss = false;
      return this.gauss;
    }
    let x1 = 0;
    let x2 = 0;
    let r2 = 0;
    do {
      x1 = 2.0 * this.nextDouble() - 1.0;
      x2 = 2.0 * this.nextDouble() - 1.0;
      r2 = x1 * x1 + x2 * x2;
    } while (r2 >= 1.0 || r2 === 0.0);
    const f = Math.sqrt((-2.0 * Math.log(r2)) / r2);
    this.gauss = f * x1;
    this.hasGauss = true;
    return f * x2;
  }
}

const PRNG_CACHE_MAX = 128;
const PRNG_MAX_CACHED_LEN = 65_536;
const prngPrefixCache = getProcessMap<string, Float64Array>("forensics:supplement:prngPrefixCache");

function getPrngSequence(
  family: PrngHit["family"],
  seed: number,
  length: number,
): Float64Array {
  const key = `${family}:${seed}`;
  const cached = touchBoundedLru(prngPrefixCache, key);
  if (cached && cached.length >= length) {
    return cached;
  }
  const targetLen =
    cached && length <= PRNG_MAX_CACHED_LEN
      ? Math.min(PRNG_MAX_CACHED_LEN, Math.max(length, cached.length * 2))
      : length;
  const mode: "numpy" | "python" | "r" =
    family === "python_random"
      ? "python"
      : family === "r_runif" || family === "r_rnorm"
        ? "r"
        : "numpy";
  const mt = new MT19937(seed, mode);
  const out = new Float64Array(targetLen);
  if (family === "numpy_randn") {
    for (let i = 0; i < targetLen; i++) out[i] = mt.nextGaussNumpy();
  } else if (family === "r_runif") {
    for (let i = 0; i < targetLen; i++) out[i] = mt.nextDoubleR();
  } else if (family === "r_rnorm") {
    for (let i = 0; i < targetLen; i++) out[i] = mt.nextNormR();
  } else {
    for (let i = 0; i < targetLen; i++) out[i] = mt.nextDouble();
  }
  if (targetLen <= PRNG_MAX_CACHED_LEN) {
    setBoundedLru(prngPrefixCache, key, out, PRNG_CACHE_MAX);
  }
  return out;
}

export function generatePrngSequence(
  family: PrngHit["family"],
  seed: number,
  length: number,
): number[] {
  return Array.from(getPrngSequence(family, seed, length).subarray(0, length));
}

function linearFitWithStats(
  x: ArrayLike<number>,
  y: number[],
  offset: number,
  n: number,
  my: number,
  syy: number,
  threshold: number,
  subIdx: number[],
  subMy: number,
  subSyy: number,
  minSubR: number,
) {
  if (n === 0 || x.length < offset + n || syy <= 1e-18) return null;
  if (minSubR > 0 && subIdx.length >= 4 && subSyy > 1e-18) {
    let ssx = 0;
    const sm = subIdx.length;
    for (let k = 0; k < sm; k++) {
      ssx += x[(subIdx[k] ?? 0) + offset] ?? 0;
    }
    const subMx = ssx / sm;
    let subSxx = 0;
    let subSxy = 0;
    for (let k = 0; k < sm; k++) {
      const idx = subIdx[k] ?? 0;
      const dx = (x[idx + offset] ?? 0) - subMx;
      const dy = (y[idx] ?? 0) - subMy;
      subSxx += dx * dx;
      subSxy += dx * dy;
    }
    if (subSxx <= 1e-18) return null;
    const subR = subSxy / Math.sqrt(subSxx * subSyy);
    if (subR < minSubR) return null;
  }
  let sx = 0;
  for (let i = 0; i < n; i++) {
    sx += x[i + offset] ?? 0;
  }
  const mx = sx / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = (x[i + offset] ?? 0) - mx;
    const dy = (y[i] ?? 0) - my;
    sxx += dx * dx;
    sxy += dx * dy;
  }
  if (sxx <= 1e-18) return null;
  const r = sxy / Math.sqrt(sxx * syy);
  if (r < threshold) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  let maxResidual = 0;
  let maxDirect = 0;
  for (let i = 0; i < n; i++) {
    const xi = x[i + offset] ?? 0;
    const yi = y[i] ?? 0;
    const pred = slope * xi + intercept;
    const res = Math.abs(yi - pred);
    if (res > maxResidual) maxResidual = res;
    const dir = Math.abs(yi - xi);
    if (dir > maxDirect) maxDirect = dir;
  }
  return { r, slope, intercept, maxResidual, maxDirect };
}

function linearFit(x: ArrayLike<number>, y: number[], offset = 0) {
  const n = y.length;
  if (n === 0 || x.length < offset + n) return null;
  let sy = 0;
  for (let i = 0; i < n; i++) sy += y[i] ?? 0;
  const my = sy / n;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dy = (y[i] ?? 0) - my;
    syy += dy * dy;
  }
  return linearFitWithStats(x, y, offset, n, my, syy, -2, [], 0, 0, -1);
}

function buildReproCommand(
  family: PrngHit["family"],
  seed: number,
  n: number,
  offset: number,
  slope: number,
  intercept: number,
  exactDirect: boolean,
): string {
  const total = n + offset;
  const slice = offset > 0 ? `[${offset}:]` : "";
  if (family === "r_runif" || family === "r_rnorm") {
    const fn = family === "r_rnorm" ? "rnorm" : "runif";
    const sliceR = offset > 0 ? `[${offset + 1}:${total}]` : "";
    const base = `set.seed(${seed}); x <- ${fn}(${total})${sliceR}`;
    return exactDirect
      ? `Rscript -e "${base}; print(x)"`
      : `Rscript -e "${base}; print(${slope.toPrecision(6)}*x + ${intercept.toPrecision(6)})"`;
  }
  if (family === "python_random") {
    const base = `import random; random.seed(${seed}); x = [random.random() for _ in range(${total})]${slice}`;
    return exactDirect
      ? `python3 -c "${base}; print(x)"`
      : `python3 -c "${base}; print([${slope.toPrecision(6)}*v + ${intercept.toPrecision(6)} for v in x])"`;
  }
  const fn = family === "numpy_randn" ? "randn" : "rand";
  const base = `import numpy as np; np.random.seed(${seed}); x = np.random.${fn}(${total})${slice}`;
  return exactDirect
    ? `python3 -c "${base}; print(x)"`
    : `python3 -c "${base}; print(${slope.toPrecision(6)}*x + ${intercept.toPrecision(6)})"`;
}

export function scanPrngColumns(
  columns: ColumnData[],
  extraSeeds: number[] = [],
): PrngHit[] {
  const candidates = columns.filter((c) => {
    if (c.values.length < 8) return false;
    const distinct = new Set(c.values.slice(0, 60)).size;
    return distinct >= 6;
  });
  if (!candidates.length) return [];

  const prepared = candidates.map((col) => {
    const n = Math.min(col.values.length, 250);
    const vals = col.values;
    let sy = 0;
    for (let i = 0; i < n; i++) sy += vals[i] ?? 0;
    const my = sy / n;
    let syy = 0;
    for (let i = 0; i < n; i++) {
      const dy = (vals[i] ?? 0) - my;
      syy += dy * dy;
    }
    const threshold = n >= 12 ? 0.999 : 0.9999;
    let subIdx: number[] = [];
    let subMy = 0;
    let subSyy = 0;
    let minSubR = -1;
    if (n > 16 && syy > 1e-18) {
      const order = Array.from({ length: n }, (_, i) => i).toSorted(
        (a, b) => (vals[a] ?? 0) - (vals[b] ?? 0),
      );
      subIdx = [...order.slice(0, 8), ...order.slice(n - 8)];
      let ssum = 0;
      for (const idx of subIdx) ssum += vals[idx] ?? 0;
      subMy = ssum / subIdx.length;
      for (const idx of subIdx) {
        const d = (vals[idx] ?? 0) - subMy;
        subSyy += d * d;
      }
      const energyFrac = subSyy / syy;
      const maxErr2 = 2 * (1 - threshold);
      if (energyFrac > maxErr2) {
        minSubR = Math.sqrt(Math.max(0, 1 - maxErr2 / energyFrac)) - 1e-6;
      }
    }
    return {
      col,
      key: col.sheet + "::" + col.name,
      n,
      my,
      syy,
      threshold,
      subIdx,
      subMy,
      subSyy,
      minSubR,
    };
  });

  const seeds = [...new Set([...COMMON_SEEDS, ...extraSeeds.filter((s) => Number.isInteger(s) && s >= 0)])];
  const families: Array<{ key: PrngHit["family"]; label: string }> = [
    { key: "numpy_randn", label: "NumPy MT19937 normal (np.random.randn)" },
    { key: "numpy_rand", label: "NumPy MT19937 uniform (np.random.rand)" },
    { key: "python_random", label: "Python stdlib random.random()" },
    { key: "r_rnorm", label: "R MT19937 Inversion normal (rnorm)" },
    { key: "r_runif", label: "R MT19937 uniform (runif)" },
  ];
  const maxOffset = 4;
  let maxN = 0;
  for (const p of prepared) if (p.n > maxN) maxN = p.n;
  const maxCheckLen = Math.min(250, maxN);
  const hits: PrngHit[] = [];
  const matchedCols = new Set<string>();

  for (const seed of seeds) {
    for (const fam of families) {
      const seq = getPrngSequence(fam.key, seed, maxCheckLen + maxOffset);
      for (const p of prepared) {
        if (matchedCols.has(p.key)) continue;
        const { col, n, my, syy, threshold, subIdx, subMy, subSyy, minSubR } = p;
        for (let offset = 0; offset <= maxOffset; offset++) {
          const fit = linearFitWithStats(
            seq,
            col.values,
            offset,
            n,
            my,
            syy,
            threshold,
            subIdx,
            subMy,
            subSyy,
            minSubR,
          );
          if (!fit) continue;
          const exactDirect = fit.maxDirect <= 1e-3 && Math.abs(fit.slope - 1) <= 1e-2 && Math.abs(fit.intercept) <= 1e-2;
          const sampleN = Math.min(6, n);
          const sampleGenerated = Array.from(
            seq.subarray(offset, offset + sampleN),
            (v) => (exactDirect ? v : fit.slope * v + fit.intercept),
          );
          hits.push({
            sheet: col.sheet,
            column: col.name,
            family: fam.key,
            familyLabel: fam.label,
            seed,
            offset,
            count: n,
            r: fit.r,
            slope: fit.slope,
            intercept: fit.intercept,
            maxResidual: fit.maxResidual,
            exactDirect,
            reproCommand: buildReproCommand(
              fam.key,
              seed,
              n,
              offset,
              fit.slope,
              fit.intercept,
              exactDirect,
            ),
            sampleGenerated,
            sampleObserved: col.values.slice(0, sampleN),
          });
          matchedCols.add(p.key);
          break;
        }
      }
    }
  }
  return hits;
}

function looksMonotonicGrid(values: number[]): boolean {
  if (values.length < 6) return false;
  const v0 = values[0];
  const v1 = values[1];
  if (v0 === undefined || v1 === undefined) return false;
  const d0 = v1 - v0;
  if (Math.abs(d0) < 1e-12) return false;
  for (let i = 2; i < Math.min(values.length, 40); i++) {
    const cur = values[i];
    const prev = values[i - 1];
    if (cur === undefined || prev === undefined) return false;
    if (Math.abs(cur - prev - d0) > Math.max(1e-5, Math.abs(d0) * 1e-3)) {
      return false;
    }
  }
  return true;
}

export function scanColumnPairs(columns: ColumnData[]): ColumnPairHit[] {
  const bySheet = new Map<string, ColumnData[]>();
  for (const c of columns) {
    if (c.streamedPrefix) continue;
    if (c.values.length < 10) continue;
    if (new Set(c.values.slice(0, 50)).size < 5) continue;
    if (looksMonotonicGrid(c.values)) continue;
    const list = bySheet.get(c.sheet) || [];
    list.push(c);
    bySheet.set(c.sheet, list);
  }
  const hits: ColumnPairHit[] = [];
  for (const [sheet, cols] of bySheet) {
    const capped = cols.slice(0, 40);
    for (let i = 0; i < capped.length; i++) {
      for (let j = i + 1; j < capped.length; j++) {
        const a = capped[i];
        const b = capped[j];
        if (!a || !b) continue;
        if (isPhysicalAxisHeader(a.name) && isPhysicalAxisHeader(b.name)) continue;
        const n = Math.min(a.values.length, b.values.length);
        if (n < 10) continue;
        let maxAbsDiff = 0;
        let sumDiff = 0;
        let minA = Infinity;
        let maxA = -Infinity;
        for (let k = 0; k < n; k++) {
          const va = a.values[k] ?? 0;
          const vb = b.values[k] ?? 0;
          const d = va - vb;
          if (Math.abs(d) > maxAbsDiff) maxAbsDiff = Math.abs(d);
          sumDiff += d;
          if (va < minA) minA = va;
          if (va > maxA) maxA = va;
        }
        const rangeA = Math.max(1e-9, maxA - minA);
        if (maxAbsDiff <= Math.max(1e-6, rangeA * 1e-7)) {
          hits.push({
            sheet,
            colA: a.name,
            colB: b.name,
            kind: "exact",
            count: n,
            summary: `${n} paired values are identical (max diff ${maxAbsDiff.toExponential(1)})`,
            maxResidual: maxAbsDiff,
            parameter: 0,
          });
          continue;
        }
        const meanDiff = sumDiff / n;
        let maxShiftRes = 0;
        for (let k = 0; k < n; k++) {
          const va = a.values[k] ?? 0;
          const vb = b.values[k] ?? 0;
          const res = Math.abs(va - vb - meanDiff);
          if (res > maxShiftRes) maxShiftRes = res;
        }
        if (maxShiftRes <= Math.max(1e-5, rangeA * 1e-5)) {
          hits.push({
            sheet,
            colA: a.name,
            colB: b.name,
            kind: "offset",
            count: n,
            summary: `Constant offset of ${meanDiff.toPrecision(6)} aligns all ${n} pairs (max residual ${maxShiftRes.toExponential(1)})`,
            maxResidual: maxShiftRes,
            parameter: meanDiff,
          });
          continue;
        }
        const ratios: number[] = [];
        for (let k = 0; k < n; k++) {
          const va = a.values[k] ?? 0;
          const vb = b.values[k] ?? 0;
          if (Math.abs(vb) > 1e-9) ratios.push(va / vb);
        }
        if (ratios.length >= n * 0.9) {
          const sortedRatios = ratios.toSorted((u, v) => u - v);
          const med = sortedRatios[Math.floor(sortedRatios.length / 2)];
          if (med !== undefined) {
            let maxScaleRes = 0;
            for (let k = 0; k < n; k++) {
              const va = a.values[k] ?? 0;
              const vb = b.values[k] ?? 0;
              const res = Math.abs(va - med * vb);
              if (res > maxScaleRes) maxScaleRes = res;
            }
            if (Math.abs(med - 1) > 1e-4 && maxScaleRes <= Math.max(1e-5, rangeA * 1e-5)) {
              if (isBenignSdSemPair(a.name, b.name, med, 0, Math.abs(j - i), rangeA)) {
                continue;
              }
              hits.push({
                sheet,
                colA: a.name,
                colB: b.name,
                kind: "scaled",
                count: n,
                summary: `Constant multiplier ×${med.toPrecision(6)} reproduces all ${n} pairs (max residual ${maxScaleRes.toExponential(1)})`,
                maxResidual: maxScaleRes,
                parameter: med,
              });
              continue;
            }
          }
        }
        const fit = linearFit(b.values.slice(0, n), a.values.slice(0, n), 0);
        if (fit && Math.abs(fit.r) >= 0.99999 && fit.maxResidual <= Math.max(1e-4, rangeA * 1e-4)) {
          if (
            isBenignSdSemPair(
              a.name,
              b.name,
              fit.slope,
              fit.intercept,
              Math.abs(j - i),
              rangeA,
            )
          ) {
            continue;
          }
          hits.push({
            sheet,
            colA: a.name,
            colB: b.name,
            kind: "affine",
            count: n,
            summary: `Linear transform (${fit.slope.toPrecision(5)}x + ${fit.intercept.toPrecision(5)}) aligns ${n} pairs (r = ${fit.r.toFixed(6)})`,
            maxResidual: fit.maxResidual,
            parameter: fit.slope,
            intercept: fit.intercept,
          });
        }
      }
    }
  }
  return hits;
}

export function parseDelimitedText(
  text: string,
  sheetName = "Pasted data",
): ColumnData[] {
  const lines = text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const first = lines[0];
  if (first === undefined) return [];
  const delimiter = first.includes("\t")
    ? "\t"
    : first.includes(",")
      ? ","
      : first.includes(";")
        ? ";"
        : /\s+/;

  const grid = lines.map((line) =>
    typeof delimiter === "string"
      ? line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ""))
      : line.split(delimiter).map((c) => c.trim()),
  );
  const firstRow = grid[0];
  if (!firstRow) return [];
  const maxCols = Math.max(...grid.map((r) => r.length));
  const firstRowNumeric = firstRow.filter((c) => c !== "" && Number.isFinite(Number(c))).length;
  const hasHeader = grid.length > 1 && firstRowNumeric < firstRow.length / 2;
  const startRow = hasHeader ? 1 : 0;

  const columns: ColumnData[] = [];
  for (let c = 0; c < maxCols; c++) {
    const headerCell = firstRow[c];
    const header = hasHeader && headerCell ? headerCell : `Column ${c + 1}`;
    const values: number[] = [];
    const rowIndices: number[] = [];
    for (let r = startRow; r < grid.length; r++) {
      const raw = grid[r]?.[c];
      if (raw === undefined || raw === "") continue;
      const num = Number(raw);
      if (Number.isFinite(num)) {
        values.push(num);
        rowIndices.push(r + 1);
      }
    }
    if (values.length >= 5) {
      columns.push({ sheet: sheetName, name: header, values, rowIndices });
    }
  }
  return columns;
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  void writer.write(copy).then(() => writer.close());
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const ch of chunks) {
    out.set(ch, pos);
    pos += ch.byteLength;
  }
  return out;
}

async function inflateZipEntryText(
  bytes: Uint8Array,
  view: DataView,
  entry: XlsxZipEntry,
  decoder: TextDecoder,
): Promise<string | null> {
  const raw = sliceZipEntryPayload(bytes, view, entry);
  if (!raw) return null;
  if (entry.compression === 0) {
    return decoder.decode(raw);
  }
  if (entry.compression === 8) {
    const inflated = await inflateRaw(raw);
    return decoder.decode(inflated);
  }
  return null;
}

function unescapeXml(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function colLettersToIndex(ref: string): number {
  let n = 0;
  for (let i = 0; i < ref.length; i++) {
    n = n * 26 + (ref.charCodeAt(i) - 64);
  }
  return n - 1;
}

function parseSupplementCellsChunk(
  xmlChunk: string,
  sheetName: string,
  sharedStrings: string[],
  headers: Map<number, string>,
  numericCols: Map<number, { values: number[]; rowIndices: number[] }>,
  formulaHits: FormulaHit[],
  maxValuesPerCol: number,
): void {
  for (const cellMatch of xmlChunk.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = cellMatch[1] ?? "";
    const inner = cellMatch[2] ?? "";
    if (!inner) continue;
    const ref = attrs.match(/\br="([A-Z]+)(\d+)"/);
    const colLetters = ref?.[1];
    const rowStr = ref?.[2];
    if (!colLetters || !rowStr) continue;
    const rowNum = Number(rowStr);
    const colIdx = colLettersToIndex(colLetters);
    const cellType = attrs.match(/\bt="([^"]+)"/)?.[1] || "";

    const fText = inner.match(/<f\b[^>]*>([\s\S]*?)<\/f>/)?.[1];
    if (fText !== undefined && formulaHits.length < 50) {
      const formula = unescapeXml(fText).trim();
      if (/\b(RAND|RANDBETWEEN|RANDARRAY)\s*\(/i.test(formula)) {
        formulaHits.push({
          sheet: sheetName,
          cell: colLetters + rowNum,
          formula,
          kind: "random",
        });
      }
    }

    const vText = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
    const inlineText =
      cellType === "inlineStr"
        ? inner.match(/<t\b[^>]*>([\s\S]*?)<\/t>/)?.[1]
        : undefined;
    let textVal = "";
    if (cellType === "s" && vText !== undefined) {
      textVal = sharedStrings[Number(vText)] || "";
    } else if (inlineText !== undefined) {
      textVal = unescapeXml(inlineText);
    } else if (vText !== undefined) {
      textVal = vText;
    }

    if (rowNum <= 3 && textVal && !Number.isFinite(Number(textVal)) && !headers.has(colIdx)) {
      headers.set(colIdx, textVal.trim().slice(0, 48));
    } else if (cellType !== "s" && cellType !== "str" && cellType !== "inlineStr" && vText !== undefined) {
      const num = Number(vText);
      if (Number.isFinite(num)) {
        const col = numericCols.get(colIdx) || { values: [], rowIndices: [] };
        if (col.values.length < maxValuesPerCol) {
          col.values.push(num);
          col.rowIndices.push(rowNum);
        }
        numericCols.set(colIdx, col);
      }
    }
  }
}

export type ParseXlsxOptions = {
  largeSheetUncompressedBytes?: number;
  largeSheetCompressedBytes?: number;
  maxStreamRows?: number;
  maxStreamUncompressedBytes?: number;
};

export async function parseXlsxBuffer(
  buffer: ArrayBuffer,
  options: ParseXlsxOptions = {},
): Promise<{
  columns: ColumnData[];
  formulaHits: FormulaHit[];
  hiddenSheets: HiddenSheetHit[];
  sheetCount: number;
  streamedSheets: StreamedSheetSummary[];
}> {
  const zipEntries = listXlsxZipEntries(buffer);
  if (!zipEntries.size) throw new Error("Not a valid .xlsx workbook");

  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder("utf-8");
  const uncompressedThreshold =
    options.largeSheetUncompressedBytes ?? LARGE_SHEET_UNCOMPRESSED_BYTES;
  const compressedThreshold =
    options.largeSheetCompressedBytes ?? LARGE_SHEET_COMPRESSED_BYTES;

  const readSmallEntry = async (name: string): Promise<string | undefined> => {
    const entry = zipEntries.get(name);
    if (!entry) return undefined;
    if (isOversizedWorksheetEntry(entry, uncompressedThreshold, compressedThreshold)) {
      return undefined;
    }
    const text = await inflateZipEntryText(bytes, view, entry, decoder);
    return text ?? undefined;
  };

  const sharedStrings: string[] = [];
  const ssXml = await readSmallEntry("xl/sharedStrings.xml");
  if (ssXml) {
    for (const si of ssXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
      const siInner = si[1] ?? "";
      const parts = [...siInner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) =>
        unescapeXml(m[1] ?? ""),
      );
      sharedStrings.push(parts.join(""));
    }
  }

  const sheetMeta: Array<{ name: string; target: string }> = [];
  const hiddenSheets: HiddenSheetHit[] = [];
  const wbXml = (await readSmallEntry("xl/workbook.xml")) || "";
  const relsXml = (await readSmallEntry("xl/_rels/workbook.xml.rels")) || "";
  const relMap = new Map<string, string>();
  for (const r of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = r[0].match(/\bId="([^"]+)"/)?.[1];
    const target = r[0].match(/\bTarget="([^"]+)"/)?.[1];
    if (id && target) {
      relMap.set(
        id,
        target.startsWith("xl/") ? target : "xl/" + target.replace(/^\/+/, ""),
      );
    }
  }
  for (const sh of wbXml.matchAll(/<sheet\b[^>]*>/g)) {
    const name = unescapeXml(sh[0].match(/\bname="([^"]+)"/)?.[1] || "Sheet");
    const rId = sh[0].match(/\br:id="([^"]+)"/)?.[1] || "";
    const state = sh[0].match(/\bstate="([^"]+)"/)?.[1];
    if (state === "hidden" || state === "veryHidden") {
      hiddenSheets.push({ sheet: name, state });
    }
    const target = relMap.get(rId);
    if (target) sheetMeta.push({ name, target });
  }
  if (!sheetMeta.length) {
    for (const key of zipEntries.keys()) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/.test(key)) {
        sheetMeta.push({ name: key.split("/").pop() || "Sheet", target: key });
      }
    }
  }

  const columns: ColumnData[] = [];
  const formulaHits: FormulaHit[] = [];
  const streamedSheets: StreamedSheetSummary[] = [];
  const maxStreamRows = options.maxStreamRows ?? DEFAULT_STREAM_MAX_ROWS;

  for (const { name: sheetName, target } of sheetMeta) {
    const entry = zipEntries.get(target);
    if (!entry) continue;
    const headers = new Map<number, string>();
    const numericCols = new Map<number, { values: number[]; rowIndices: number[] }>();
    const oversized = isOversizedWorksheetEntry(
      entry,
      uncompressedThreshold,
      compressedThreshold,
    );

    if (oversized) {
      const streamOpts: { maxRows: number; maxUncompressedBytes?: number } = {
        maxRows: maxStreamRows,
      };
      if (options.maxStreamUncompressedBytes !== undefined) {
        streamOpts.maxUncompressedBytes = options.maxStreamUncompressedBytes;
      }
      const streamResult = await streamXlsxWorksheetRows(
        buffer,
        entry,
        (_rowAttrs, rowInner) => {
          parseSupplementCellsChunk(
            rowInner,
            sheetName,
            sharedStrings,
            headers,
            numericCols,
            formulaHits,
            maxStreamRows,
          );
        },
        streamOpts,
      );
      streamedSheets.push({
        sheet: sheetName,
        uncompressedBytes: entry.uncompSize,
        compressedBytes: entry.compSize,
        sampledRows: streamResult.sampledRows,
        bytesInflated: streamResult.bytesInflated,
        truncated: streamResult.truncated,
      });
    } else {
      const xml = await inflateZipEntryText(bytes, view, entry, decoder);
      if (!xml) continue;
      parseSupplementCellsChunk(
        xml,
        sheetName,
        sharedStrings,
        headers,
        numericCols,
        formulaHits,
        Number.POSITIVE_INFINITY,
      );
    }

    for (const [colIdx, data] of numericCols) {
      if (data.values.length < 5) continue;
      const colName = headers.get(colIdx) || `Column ${colIdx + 1}`;
      columns.push({
        sheet: sheetName,
        name: colName,
        values: data.values,
        rowIndices: data.rowIndices,
        ...(oversized ? { streamedPrefix: true } : {}),
      });
    }
  }

  return {
    columns,
    formulaHits: formulaHits.slice(0, 50),
    hiddenSheets,
    sheetCount: sheetMeta.length,
    streamedSheets,
  };
}

export function analyzeColumns(
  columns: ColumnData[],
  meta: {
    fileName: string;
    sheetCount: number;
    formulaHits?: FormulaHit[];
    hiddenSheets?: HiddenSheetHit[];
    streamedSheets?: StreamedSheetSummary[];
    extraSeeds?: number[];
  },
): SupplementReport {
  const start = performance.now();
  const prngHits = scanPrngColumns(columns, meta.extraSeeds || []);
  const pairHits = scanColumnPairs(columns);
  const numericCells = columns.reduce((sum, c) => sum + c.values.length, 0);
  return {
    fileName: meta.fileName,
    sheetCount: meta.sheetCount,
    columnCount: columns.length,
    numericCells,
    prngHits,
    pairHits,
    formulaHits: meta.formulaHits || [],
    hiddenSheets: meta.hiddenSheets || [],
    ...(meta.streamedSheets?.length ? { streamedSheets: meta.streamedSheets } : {}),
    durationMs: Math.max(1, Math.round(performance.now() - start)),
  };
}
