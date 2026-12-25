// Calibrated count-table, coarse-fraction, and digit-forensics algorithms
// adapted from dantebertuzzi/ElectionForensics.jl @ eb3b32d (MIT, 2026):
//   - Rozenas (2017) exact-rational coarse-fraction test with logit-scale
//     Gaussian kernel bootstrap and Benjamini-Hochberg q-values (src/rozenas.jl)
//   - Beber & Scacco (2012) last/penultimate digit uniformity test with
//     empirical null-validity guards (sd >= 40; >= 2 decades) (src/lastdigit.jl)
//   - Resampled 1st/2nd-digit Benford test with log10 kernel jitter and
//     Nigrini (2012) MAD conformity bands (src/benford.jl)
//   - Klimek et al. (2012) logarithmic vote-rate skewness/kurtosis fingerprint
//     (src/fingerprint.jl)

import { pFromChi2 } from "./statcheck";

// Deterministic Mulberry32 PRNG + Box-Muller normal sampler for reproducible
// bootstrap p-values without mutating global Math.random state.
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleNormal(rng: () => number): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function sampleBinomial(n: number, p: number, rng: () => number): number {
  if (n <= 0 || p <= 0) return 0;
  if (p >= 1) return n;
  if (n <= 40) {
    let k = 0;
    for (let i = 0; i < n; i++) {
      if (rng() < p) k += 1;
    }
    return k;
  }
  const mu = n * p;
  const sd = Math.sqrt(n * p * (1 - p));
  const raw = Math.round(mu + sd * sampleNormal(rng));
  return Math.max(0, Math.min(n, raw));
}

function gcdInt(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const r = x % y;
    x = y;
    y = r;
  }
  return x;
}

function quantileSorted(sorted: number[], q: number): number {
  if (sorted.length === 0) return Number.NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const vLo = sorted[lo] ?? 0;
  const vHi = sorted[hi] ?? vLo;
  return vLo + (pos - lo) * (vHi - vLo);
}

function sampleSd(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  const mu = sum / n;
  let ss = 0;
  for (const v of values) ss += (v - mu) * (v - mu);
  return Math.sqrt(ss / (n - 1));
}

function benjaminiHochberg(pValues: number[]): number[] {
  const m = pValues.length;
  if (m === 0) return [];
  const indexed = pValues
    .map((p, idx) => ({ p, idx }))
    .toSorted((a, b) => a.p - b.p);
  const q = Array.from({ length: m }, () => 1);
  let runningMin = 1;
  for (let rank = m; rank >= 1; rank--) {
    const item = indexed[rank - 1];
    if (!item) continue;
    const adj = Math.min(runningMin, (item.p * m) / rank);
    runningMin = adj;
    q[item.idx] = Math.min(1, Math.max(0, adj));
  }
  return q;
}

// ---------------------------------------------------------------------------
// 1. Rozenas (2017) exact-rational coarse-fraction spike test
// ---------------------------------------------------------------------------

export interface CoarseFraction {
  num: number;
  den: number;
  label: string;
}

export function coarseFractions(maxDenom = 10): CoarseFraction[] {
  const out: CoarseFraction[] = [];
  for (let d = 2; d <= maxDenom; d++) {
    for (let k = 1; k < d; k++) {
      if (gcdInt(k, d) === 1) {
        out.push({ num: k, den: d, label: `${k}/${d}` });
      }
    }
  }
  return out.toSorted((a, b) => a.num / a.den - b.num / b.den);
}

export interface RozenasFractionSummary {
  fraction: string;
  observed: number;
  nullMean: number;
  nullSd: number;
  zScore: number;
  qValue: number;
}

export interface RozenasResult {
  m: number;
  totalObserved: number;
  nullMeanTotal: number;
  nullSdTotal: number;
  zScore: number;
  pValue: number;
  bandwidth: number;
  replicates: number;
  perFraction: RozenasFractionSummary[];
}

const H_LOGIT_CAP = 0.35;

export function rozenasCoarseFractionTest(
  counts: number[],
  totals: number[],
  options?: {
    maxDenom?: number;
    replicates?: number;
    seed?: number;
  },
): RozenasResult | null {
  const m = counts.length;
  if (m < 10 || totals.length !== m) return null;
  for (let i = 0; i < m; i++) {
    const y = counts[i] ?? -1;
    const n = totals[i] ?? 0;
    if (!Number.isInteger(y) || !Number.isInteger(n) || n <= 0 || y < 0 || y > n) {
      return null;
    }
  }

  const maxDenom = options?.maxDenom ?? 10;
  const replicates = Math.max(99, options?.replicates ?? 499);
  const rng = createRng(options?.seed ?? 201701);

  const fracs = coarseFractions(maxDenom);
  const fracIndex = new Map<string, number>();
  for (let idx = 0; idx < fracs.length; idx++) {
    const f = fracs[idx];
    if (f) fracIndex.set(`${f.num}/${f.den}`, idx);
  }

  const observed = Array.from({ length: fracs.length }, () => 0);
  const logitShares: number[] = [];
  let totalObserved = 0;

  for (let i = 0; i < m; i++) {
    const y = counts[i] ?? 0;
    const n = totals[i] ?? 1;
    const g = gcdInt(y, n);
    if (g > 0) {
      const hit = fracIndex.get(`${y / g}/${n / g}`);
      if (hit !== undefined) {
        observed[hit] = (observed[hit] ?? 0) + 1;
        totalObserved += 1;
      }
    }
    const pComp = (y + 0.5) / (n + 1);
    logitShares.push(Math.log(pComp / (1 - pComp)));
  }

  const sortedLogits = logitShares.toSorted((a, b) => a - b);
  const iqr = quantileSorted(sortedLogits, 0.75) - quantileSorted(sortedLogits, 0.25);
  const sdLogit = sampleSd(logitShares);
  const spread = Math.min(sdLogit, iqr / 1.34 > 0 ? iqr / 1.34 : sdLogit);
  const h = Math.min(H_LOGIT_CAP, Math.max(0.02, 0.9 * spread * m ** -0.2));

  const nullTotals: number[] = [];
  const fracSum = Array.from({ length: fracs.length }, () => 0);
  const fracSq = Array.from({ length: fracs.length }, () => 0);
  const fracGe = Array.from({ length: fracs.length }, () => 0);
  let totalGe = 0;

  for (let b = 0; b < replicates; b++) {
    const repCounts = Array.from({ length: fracs.length }, () => 0);
    let repTotal = 0;
    for (let i = 0; i < m; i++) {
      const z = (logitShares[i] ?? 0) + h * sampleNormal(rng);
      const pTilde = 1 / (1 + Math.exp(-z));
      const n = totals[i] ?? 1;
      const yStar = sampleBinomial(n, pTilde, rng);
      const g = gcdInt(yStar, n);
      if (g > 0) {
        const hit = fracIndex.get(`${yStar / g}/${n / g}`);
        if (hit !== undefined) {
          repCounts[hit] = (repCounts[hit] ?? 0) + 1;
          repTotal += 1;
        }
      }
    }
    nullTotals.push(repTotal);
    if (repTotal >= totalObserved) totalGe += 1;
    for (let j = 0; j < fracs.length; j++) {
      const c = repCounts[j] ?? 0;
      fracSum[j] = (fracSum[j] ?? 0) + c;
      fracSq[j] = (fracSq[j] ?? 0) + c * c;
      if (c >= (observed[j] ?? 0)) fracGe[j] = (fracGe[j] ?? 0) + 1;
    }
  }

  let nullMeanTotal = 0;
  for (const t of nullTotals) nullMeanTotal += t;
  nullMeanTotal /= replicates;
  const nullSdTotal = sampleSd(nullTotals);
  const zScore = nullSdTotal > 0 ? (totalObserved - nullMeanTotal) / nullSdTotal : 0;
  const pValue = (1 + totalGe) / (replicates + 1);

  const rawP = fracGe.map((ge) => (1 + ge) / (replicates + 1));
  const qVals = benjaminiHochberg(rawP);
  const perFraction: RozenasFractionSummary[] = fracs.map((f, j) => {
    const obs = observed[j] ?? 0;
    const mean = (fracSum[j] ?? 0) / replicates;
    const variance = Math.max(0, (fracSq[j] ?? 0) / replicates - mean * mean);
    const sd = Math.sqrt(variance);
    return {
      fraction: f.label,
      observed: obs,
      nullMean: mean,
      nullSd: sd,
      zScore: sd > 0 ? (obs - mean) / sd : 0,
      qValue: qVals[j] ?? 1,
    };
  });

  return {
    m,
    totalObserved,
    nullMeanTotal,
    nullSdTotal,
    zScore,
    pValue,
    bandwidth: h,
    replicates,
    perFraction,
  };
}

// ---------------------------------------------------------------------------
// 2. Beber & Scacco (2012) calibrated last / penultimate digit test
// ---------------------------------------------------------------------------

export interface CalibratedDigitResult {
  position: "last" | "penultimate";
  n: number;
  nExcluded: number;
  counts: number[];
  observed: number[];
  chi2: number;
  df: number;
  pValue: number;
  freq05: number;
  sd: number;
  ordersOfMagnitude: number;
  designEffect: number;
  effectiveN: number;
  rawChi2: number;
  nullValid: boolean;
  warnings: string[];
}

export function calibratedLastDigitTest(
  values: number[],
  options?: {
    position?: "last" | "penultimate";
    minValue?: number;
    minExpected?: number;
  },
): CalibratedDigitResult | null {
  const position = options?.position ?? "last";
  const structuralMin = position === "last" ? 10 : 100;
  const minValue = Math.max(structuralMin, options?.minValue ?? structuralMin);
  const minExpected = options?.minExpected ?? 5;

  const valid = values
    .filter((v) => Number.isFinite(v) && Math.abs(v) >= minValue)
    .map((v) => Math.trunc(Math.abs(v)));
  const n = valid.length;
  if (n === 0) return null;

  const counts = Array.from({ length: 10 }, () => 0);
  const valueCounts = new Map<number, number>();
  for (const v of valid) {
    const d = position === "last" ? v % 10 : Math.floor(v / 10) % 10;
    counts[d] = (counts[d] ?? 0) + 1;
    valueCounts.set(v, (valueCounts.get(v) ?? 0) + 1);
  }

  let sumSqMult = 0;
  for (const m of valueCounts.values()) {
    sumSqMult += m * m;
  }
  const designEffect = sumSqMult / n;
  const effectiveN = n / designEffect;

  const observed = counts.map((c) => c / n);
  const expected = n / 10;
  let rawChi2 = 0;
  for (const c of counts) {
    rawChi2 += ((c - expected) * (c - expected)) / expected;
  }
  // Rao–Scott / Kish design-effect adjustment for exact-value multiplicity
  // (e.g., long-format panel rows repeated across estimators or Monte Carlo
  // replicates concentrated at boundary/floor values). When all values are
  // distinct, designEffect === 1 and chi2 === rawChi2 identically.
  const chi2 = rawChi2 / designEffect;
  const pValue = pFromChi2(chi2, 9);
  const freq05 = (observed[0] ?? 0) + (observed[5] ?? 0);

  const sorted = valid.toSorted((a, b) => a - b);
  const q05 = Math.max(1, quantileSorted(sorted, 0.05));
  const q95 = Math.max(q05, quantileSorted(sorted, 0.95));
  const ordersOfMagnitude = Math.log10(q95 / q05);
  const sd = sampleSd(valid);

  const warnings: string[] = [];
  let nullValid = true;
  const effectiveExpected = effectiveN / 10;
  if (expected < minExpected) {
    nullValid = false;
    warnings.push(`Expected cell count (${expected.toFixed(1)}) < ${minExpected}.`);
  } else if (effectiveExpected < minExpected) {
    nullValid = false;
    warnings.push(
      `Effective expected cell count (${effectiveExpected.toFixed(1)}, N_eff = ${effectiveN.toFixed(1)}, DEFF = ${designEffect.toFixed(2)}) < ${minExpected} after repeated-value adjustment.`,
    );
  }
  if (position === "last" && sd < 40) {
    nullValid = false;
    warnings.push(
      `Count dispersion too narrow (SD = ${sd.toFixed(1)} < 40) for calibrated uniform last-digit null.`,
    );
  }
  if (position === "penultimate" && ordersOfMagnitude < 2.0) {
    nullValid = false;
    warnings.push(
      `Penultimate-digit uniform null invalid: span ${ordersOfMagnitude.toFixed(2)} decades (< 2.0).`,
    );
  }

  return {
    position,
    n,
    nExcluded: values.length - n,
    counts,
    observed,
    chi2,
    df: 9,
    pValue,
    freq05,
    sd,
    ordersOfMagnitude,
    designEffect,
    effectiveN,
    rawChi2,
    nullValid,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// 3. Resampled 1st/2nd-digit Benford test (Nigrini MAD + log10 jitter null)
// ---------------------------------------------------------------------------

export interface ResampledBenfordResult {
  digit: 1 | 2;
  n: number;
  counts: number[];
  observed: number[];
  expected: number[];
  chi2: number;
  df: number;
  pValueAsymptotic: number;
  pValueResampled: number;
  mad: number;
  conformity: "conforming" | "acceptable" | "marginal" | "nonconforming";
}

function benfordExpected(digit: 1 | 2): number[] {
  if (digit === 1) {
    return Array.from({ length: 9 }, (_, i) => Math.log10(1 + 1 / (i + 1)));
  }
  return Array.from({ length: 10 }, (_, d) => {
    let p = 0;
    for (let k = 1; k <= 9; k++) p += Math.log10(1 + 1 / (10 * k + d));
    return p;
  });
}

function extractLeadingDigit(x: number, digit: 1 | 2): number {
  let n = Math.trunc(Math.abs(x));
  if (digit === 1) {
    while (n >= 10) n = Math.floor(n / 10);
    return n;
  }
  while (n >= 100) n = Math.floor(n / 10);
  return n % 10;
}

export function resampledBenfordTest(
  values: number[],
  options?: {
    digit?: 1 | 2;
    replicates?: number;
    logBandwidth?: number;
    seed?: number;
  },
): ResampledBenfordResult | null {
  const digit: 1 | 2 = options?.digit ?? 2;
  const minVal = digit === 1 ? 1 : 10;
  const valid = values
    .filter((v) => Number.isFinite(v) && Math.abs(v) >= minVal)
    .map((v) => Math.trunc(Math.abs(v)));
  const n = valid.length;
  if (n < 20) return null;

  const expected = benfordExpected(digit);
  const offset = digit === 1 ? 1 : 0;
  const nCat = expected.length;
  const counts = Array.from({ length: nCat }, () => 0);
  for (const v of valid) {
    const idx = extractLeadingDigit(v, digit) - offset;
    if (idx >= 0 && idx < nCat) counts[idx] = (counts[idx] ?? 0) + 1;
  }

  const observed = counts.map((c) => c / n);
  let chi2 = 0;
  let mad = 0;
  for (let i = 0; i < nCat; i++) {
    const expC = n * (expected[i] ?? 0);
    const obsC = counts[i] ?? 0;
    chi2 += ((obsC - expC) * (obsC - expC)) / expC;
    mad += Math.abs((observed[i] ?? 0) - (expected[i] ?? 0));
  }
  mad /= nCat;

  const df = nCat - 1;
  const pValueAsymptotic = pFromChi2(chi2, df);

  const replicates = Math.max(99, options?.replicates ?? 499);
  const bw = options?.logBandwidth ?? 0.05;
  const rng = createRng(options?.seed ?? 200802);
  const logVals = valid.map((v) => Math.log10(v));
  let ge = 0;

  for (let b = 0; b < replicates; b++) {
    const repCounts = Array.from({ length: nCat }, () => 0);
    let filled = 0;
    let attempts = 0;
    while (filled < n && attempts < n * 5) {
      attempts += 1;
      const pick = logVals[Math.floor(rng() * n)] ?? 1;
      const y = Math.round(10 ** (pick + bw * sampleNormal(rng)));
      if (y >= minVal) {
        const idx = extractLeadingDigit(y, digit) - offset;
        if (idx >= 0 && idx < nCat) repCounts[idx] = (repCounts[idx] ?? 0) + 1;
        filled += 1;
      }
    }
    let repChi2 = 0;
    for (let i = 0; i < nCat; i++) {
      const expC = n * (expected[i] ?? 0);
      const c = repCounts[i] ?? 0;
      repChi2 += ((c - expC) * (c - expC)) / expC;
    }
    if (repChi2 >= chi2) ge += 1;
  }

  const pValueResampled = (1 + ge) / (replicates + 1);
  const thresholds: [number, number, number] =
    digit === 1 ? [0.006, 0.012, 0.015] : [0.008, 0.01, 0.012];
  const conformity =
    mad <= thresholds[0]
      ? "conforming"
      : mad <= thresholds[1]
        ? "acceptable"
        : mad <= thresholds[2]
          ? "marginal"
          : "nonconforming";

  return {
    digit,
    n,
    counts,
    observed,
    expected,
    chi2,
    df,
    pValueAsymptotic,
    pValueResampled,
    mad,
    conformity,
  };
}

// ---------------------------------------------------------------------------
// 4. Klimek et al. (2012) logarithmic vote-rate skewness & kurtosis
// ---------------------------------------------------------------------------

export interface KlimekFingerprintResult {
  m: number;
  nExcluded: number;
  meanNu: number;
  sdNu: number;
  skewness: number;
  kurtosis: number;
}

export function klimekFingerprint(
  winnerCounts: number[],
  electorateCounts: number[],
): KlimekFingerprintResult | null {
  if (winnerCounts.length === 0 || winnerCounts.length !== electorateCounts.length) {
    return null;
  }
  const nu: number[] = [];
  for (let i = 0; i < winnerCounts.length; i++) {
    const w = winnerCounts[i] ?? 0;
    const n = electorateCounts[i] ?? 0;
    if (w > 0 && w < n) {
      nu.push(Math.log((n - w) / w));
    }
  }
  if (nu.length < 5) return null;
  let sum = 0;
  for (const x of nu) sum += x;
  const meanNu = sum / nu.length;
  let m2 = 0;
  let m3 = 0;
  let m4 = 0;
  for (const x of nu) {
    const d = x - meanNu;
    m2 += d * d;
    m3 += d * d * d;
    m4 += d * d * d * d;
  }
  const varPop = m2 / nu.length;
  const sdNu = Math.sqrt(varPop);
  if (!(sdNu > 0)) return null;
  return {
    m: nu.length,
    nExcluded: winnerCounts.length - nu.length,
    meanNu,
    sdNu,
    skewness: m3 / nu.length / (sdNu * sdNu * sdNu),
    kurtosis: m4 / nu.length / (varPop * varPop),
  };
}
