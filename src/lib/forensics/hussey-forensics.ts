// Forensic metascience algorithms adapted from four MIT-licensed R packages
// by Ian Hussey (https://github.com/ianhussey):
//   - ianhussey/port @ d36a487 (MIT, 2026): certified rounding-box PSD witness
//     bounds (Higham forward-error slack), fixed-point witness polishing, sound
//     interval 3x3 determinant bounds, single sign-flip fault localization, and
//     rounding-aware reliability disattenuation.
//   - ianhussey/analyticgrimu @ 1393387 (MIT, 2024-2026): analytic GRIM-U
//     Mann-Whitney U bounds/lattice checks, Wilcoxon rank-sum W disambiguation,
//     exact distribution + closed-form tie-variance p-value bounds.
//   - ianhussey/strait @ 11616a7 (MIT, 2024-2026): sharp Structure-S SD ceiling,
//     Popoviciu parity ceiling, quasi-integer floor, and attained-extreme
//     one-pin / two-pin SD floors and feasible mean bands.
//   - ianhussey/recalc @ 82c87b7 (MIT, 2024-2026): missing-subgroup negative
//     variance inversion, Cronbach's alpha from item correlation matrix + SDs,
//     and standardized-beta vs unstandardized-b label-confusion diagnosis.

import type { AdvancedFinding } from "./advanced";
import type { ParsedTextTable } from "./clinical-tables";
import { pFromZ } from "./statcheck";

// ---------------------------------------------------------------------------
// Shared numeric & rounding utilities
// ---------------------------------------------------------------------------

const UNIT_ROUNDOFF = Number.EPSILON / 2;
const STRAIT_TOL = 1e-9;

function highamGamma(n: number): number {
  const nu = n * UNIT_ROUNDOFF;
  return nu / (1 - nu);
}

function normalizeFalsePrecisionDigits(cleaned: string): string {
  const mantissa = cleaned.replace(/[eE].*$/, "");
  const sigDigits = mantissa.replace(/\D/g, "").replace(/^0+/, "");
  if (sigDigits.length <= 15) return cleaned;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return cleaned;
  const rounded = Number(num.toPrecision(15));
  const asStr = String(rounded);
  if (/[eE]/.test(asStr)) {
    return rounded.toFixed(15).replace(/0+$/, "").replace(/\.$/, "");
  }
  return asStr;
}

export function decimalPlacesOf(raw: string): number {
  const cleaned = raw.trim().replace(/^[^0-9.-]+|[^0-9.]+$/g, "");
  const normalized = normalizeFalsePrecisionDigits(cleaned);
  const dot = normalized.indexOf(".");
  if (dot < 0) return 0;
  const frac = normalized.slice(dot + 1).replace(/\D.*$/, "");
  return Math.min(15, frac.length);
}

export function halfUlpOf(raw: string): number {
  return 0.5 * 10 ** -decimalPlacesOf(raw);
}

function matGet(m: number[][], i: number, j: number): number {
  return m[i]?.[j] ?? 0;
}

function matSet(m: number[][], i: number, j: number, v: number): void {
  const row = m[i];
  if (row) row[j] = v;
}

function makeMatrix(n: number, fill = 0): number[][] {
  return Array.from({ length: n }, () => Array.from({ length: n }, () => fill));
}

function jacobiEigenSymmetric(mat: number[][]): {
  values: number[];
  vectors: number[][];
} {
  const n = mat.length;
  const a = mat.map((r) => [...r]);
  const v = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (__, j) => (i === j ? 1 : 0)),
  );

  for (let iter = 0; iter < 120 * n; iter++) {
    let p = 0;
    let q = 1;
    let maxOff = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const val = Math.abs(matGet(a, i, j));
        if (val > maxOff) {
          maxOff = val;
          p = i;
          q = j;
        }
      }
    }
    if (maxOff < 1e-13) break;

    const app = matGet(a, p, p);
    const aqq = matGet(a, q, q);
    const apq = matGet(a, p, q);
    const phi = 0.5 * Math.atan2(2 * apq, aqq - app);
    const c = Math.cos(phi);
    const s = Math.sin(phi);

    for (let i = 0; i < n; i++) {
      if (i !== p && i !== q) {
        const aip = matGet(a, i, p);
        const aiq = matGet(a, i, q);
        const nip = c * aip - s * aiq;
        const niq = s * aip + c * aiq;
        matSet(a, i, p, nip);
        matSet(a, p, i, nip);
        matSet(a, i, q, niq);
        matSet(a, q, i, niq);
      }
      const vip = matGet(v, i, p);
      const viq = matGet(v, i, q);
      matSet(v, i, p, c * vip - s * viq);
      matSet(v, i, q, s * vip + c * viq);
    }

    matSet(a, p, p, c * c * app - 2 * s * c * apq + s * s * aqq);
    matSet(a, q, q, s * s * app + 2 * s * c * apq + c * c * aqq);
    matSet(a, p, q, 0);
    matSet(a, q, p, 0);
  }

  const pairs = Array.from({ length: n }, (_, i) => ({
    val: matGet(a, i, i),
    vec: Array.from({ length: n }, (__, row) => matGet(v, row, i)),
  })).toSorted((x, y) => x.val - y.val);

  return {
    values: pairs.map((x) => x.val),
    vectors: pairs.map((x) => x.vec),
  };
}

// ===========================================================================
// 1. ianhussey/port @ d36a487 (MIT): Certified rounding-box PSD checks
// ===========================================================================

export interface BoxWitnessBound {
  v: number[];
  mHat: number;
  errorSlack: number;
  bUpper: number;
  quadForm: number;
}

export interface SoundInconsistentTriple {
  i: number;
  j: number;
  k: number;
  boxMaxDet: number;
}

export interface SingleSignFlipFix {
  i: number;
  j: number;
  reportedR: number;
  flippedMinEig: number;
}

export interface CorrelationBoxPsdResult {
  verdict: "inconsistent" | "consistent_or_undecided";
  minEig: number;
  negativeEigs: number[];
  bUpper: number;
  witness: number[];
  soundTriples: SoundInconsistentTriple[];
  singleSignFlipFix: SingleSignFlipFix | null;
}

export function evaluateBoxWitnessBound(
  R: number[][],
  v: number[],
  deltaMat: number[][],
): BoxWitnessBound {
  const p = v.length;
  let quadForm = 0;
  let magScaffold = 0;
  let l1 = 0;
  let n2 = 0;
  let boxBonus = 0;
  let deltaMax = 0;

  for (let i = 0; i < p; i++) {
    const vi = v[i] ?? 0;
    const avi = Math.abs(vi);
    l1 += avi;
    n2 += vi * vi;
    let rv = 0;
    let absRv = 0;
    for (let j = 0; j < p; j++) {
      const vj = v[j] ?? 0;
      const rij = matGet(R, i, j);
      rv += rij * vj;
      absRv += Math.abs(rij) * Math.abs(vj);
      if (j > i) {
        const dij = Math.max(0, matGet(deltaMat, i, j));
        if (dij > deltaMax) deltaMax = dij;
        boxBonus += 2 * dij * avi * Math.abs(vj);
      }
    }
    quadForm += vi * rv;
    magScaffold += avi * absRv;
  }

  const l1sq = l1 * l1;
  const mHat = quadForm + boxBonus;
  const eA = (highamGamma(2 * p + 2) + UNIT_ROUNDOFF) * magScaffold;
  const eL1sq = highamGamma(2 * p + 2) * l1sq;
  const eN2 = highamGamma(p + 2) * n2;
  const eComb = highamGamma(8) * (Math.abs(quadForm) + deltaMax * (l1sq + n2));
  const errorSlack = (eA + deltaMax * (eL1sq + eN2) + eComb) * 1.000001;

  return {
    v: [...v],
    mHat,
    errorSlack,
    bUpper: mHat + errorSlack,
    quadForm,
  };
}

function polishBoxWitness(
  R: number[][],
  deltaMat: number[][],
  vInit: number[],
  maxIter = 8,
): BoxWitnessBound {
  const p = R.length;
  let best = evaluateBoxWitnessBound(R, vInit, deltaMat);
  let curV = [...vInit];

  for (let iter = 0; iter < maxIter; iter++) {
    const xMat = makeMatrix(p, 0);
    for (let i = 0; i < p; i++) {
      matSet(xMat, i, i, 1);
      const vi = curV[i] ?? 0;
      for (let j = i + 1; j < p; j++) {
        const vj = curV[j] ?? 0;
        const sgn = vi * vj >= 0 ? 1 : -1;
        const shifted = Math.max(
          -1,
          Math.min(1, matGet(R, i, j) + matGet(deltaMat, i, j) * sgn),
        );
        matSet(xMat, i, j, shifted);
        matSet(xMat, j, i, shifted);
      }
    }
    const eig = jacobiEigenSymmetric(xMat);
    const vNew = eig.vectors[0];
    if (!vNew) break;
    const wb = evaluateBoxWitnessBound(R, vNew, deltaMat);
    if (wb.bUpper < best.bUpper - 1e-14) {
      best = wb;
      curV = vNew;
    } else {
      break;
    }
  }
  return best;
}

function nearestZero(lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, 0));
}

function intervalProduct(
  lo1: number,
  hi1: number,
  lo2: number,
  hi2: number,
): [number, number] {
  const p1 = lo1 * lo2;
  const p2 = lo1 * hi2;
  const p3 = hi1 * lo2;
  const p4 = hi1 * hi2;
  return [Math.min(p1, p2, p3, p4), Math.max(p1, p2, p3, p4)];
}

function intervalGap(alo: number, ahi: number, plo: number, phi: number): number {
  return Math.max(0, alo - phi, plo - ahi);
}

export function tripleDetUpperBound(
  bxA: [number, number],
  bxB: [number, number],
  bxC: [number, number],
): number {
  const a0 = nearestZero(bxA[0], bxA[1]);
  const fa = 1 - a0 * a0;
  const b0 = nearestZero(bxB[0], bxB[1]);
  const fb = 1 - b0 * b0;
  const c0 = nearestZero(bxC[0], bxC[1]);
  const fc = 1 - c0 * c0;

  const pbc = intervalProduct(bxB[0], bxB[1], bxC[0], bxC[1]);
  const pac = intervalProduct(bxA[0], bxA[1], bxC[0], bxC[1]);
  const pab = intervalProduct(bxA[0], bxA[1], bxB[0], bxB[1]);

  const ubA = fb * fc - intervalGap(bxA[0], bxA[1], pbc[0], pbc[1]) ** 2;
  const ubB = fa * fc - intervalGap(bxB[0], bxB[1], pac[0], pac[1]) ** 2;
  const ubC = fa * fb - intervalGap(bxC[0], bxC[1], pab[0], pab[1]) ** 2;
  return Math.min(ubA, ubB, ubC);
}

export function scanSoundInconsistentTriples(
  R: number[][],
  deltaMat: number[][],
): SoundInconsistentTriple[] {
  const p = R.length;
  if (p < 3) return [];
  const slack = highamGamma(512);
  const out: SoundInconsistentTriple[] = [];

  for (let i = 0; i < p; i++) {
    for (let j = i + 1; j < p; j++) {
      const a = matGet(R, i, j);
      const da = matGet(deltaMat, i, j);
      const bxA: [number, number] = [Math.max(-1, a - da), Math.min(1, a + da)];
      for (let k = j + 1; k < p; k++) {
        const b = matGet(R, i, k);
        const db = matGet(deltaMat, i, k);
        const c = matGet(R, j, k);
        const dc = matGet(deltaMat, j, k);
        const bxB: [number, number] = [Math.max(-1, b - db), Math.min(1, b + db)];
        const bxC: [number, number] = [Math.max(-1, c - dc), Math.min(1, c + dc)];
        const ub = tripleDetUpperBound(bxA, bxB, bxC);
        if (ub < -slack) {
          out.push({ i, j, k, boxMaxDet: ub });
        }
      }
    }
  }
  return out.toSorted((x, y) => x.boxMaxDet - y.boxMaxDet);
}

function uniformDeltaMatrix(p: number, delta: number): number[][] {
  return Array.from({ length: p }, (_, i) =>
    Array.from({ length: p }, (__, j) => (i === j ? 0 : delta)),
  );
}

function findSingleSignFlipFix(
  R: number[][],
  deltaMat: number[][],
): SingleSignFlipFix | null {
  const p = R.length;
  if (p < 3 || p > 20) return null;
  let bestFix: SingleSignFlipFix | null = null;

  for (let i = 0; i < p; i++) {
    for (let j = i + 1; j < p; j++) {
      const orig = matGet(R, i, j);
      if (Math.abs(orig) < 0.05) continue;
      const flipped = R.map((row) => [...row]);
      matSet(flipped, i, j, -orig);
      matSet(flipped, j, i, -orig);
      const eig = jacobiEigenSymmetric(flipped);
      const minEig = eig.values[0] ?? 0;
      const witness = eig.vectors[0];
      if (!witness) continue;
      const wb = evaluateBoxWitnessBound(flipped, witness, deltaMat);
      if (wb.bUpper >= 0) {
        if (!bestFix || minEig > bestFix.flippedMinEig) {
          bestFix = { i, j, reportedR: orig, flippedMinEig: minEig };
        }
      }
    }
  }
  return bestFix;
}

export function checkCorrelationBoxPsd(
  R: number[][],
  deltaOrMat: number | number[][],
): CorrelationBoxPsdResult {
  const p = R.length;
  const deltaMat =
    typeof deltaOrMat === "number" ? uniformDeltaMatrix(p, deltaOrMat) : deltaOrMat;
  const eig = jacobiEigenSymmetric(R);
  const minEig = eig.values[0] ?? 0;
  const negativeEigs = eig.values.filter((v) => v < -1e-6);
  const soundTriples = scanSoundInconsistentTriples(R, deltaMat);

  const candidates: number[][] = [];
  const topK = Math.min(p, 4);
  for (let k = 0; k < topK; k++) {
    const vec = eig.vectors[k];
    if (vec) candidates.push(vec);
  }
  for (let i = 0; i < p; i++) {
    for (let j = i + 1; j < p; j++) {
      const sgn = matGet(R, i, j) >= 0 ? 1 : -1;
      const v = Array.from({ length: p }, () => 0);
      v[i] = Math.SQRT1_2;
      v[j] = -sgn * Math.SQRT1_2;
      candidates.push(v);
    }
  }
  if (p >= 3 && p <= 12) {
    for (let i = 0; i < p; i++) {
      for (let j = i + 1; j < p; j++) {
        for (let k = j + 1; k < p; k++) {
          const sub = [
            [1, matGet(R, i, j), matGet(R, i, k)],
            [matGet(R, i, j), 1, matGet(R, j, k)],
            [matGet(R, i, k), matGet(R, j, k), 1],
          ];
          const subEig = jacobiEigenSymmetric(sub);
          const sv = subEig.vectors[0];
          if (sv) {
            const full = Array.from({ length: p }, () => 0);
            full[i] = sv[0] ?? 0;
            full[j] = sv[1] ?? 0;
            full[k] = sv[2] ?? 0;
            candidates.push(full);
          }
        }
      }
    }
  }

  let best: BoxWitnessBound | null = null;
  for (const v of candidates) {
    const wb = evaluateBoxWitnessBound(R, v, deltaMat);
    if (!best || wb.bUpper < best.bUpper) best = wb;
  }
  if (best) {
    const polished = polishBoxWitness(R, deltaMat, best.v);
    if (polished.bUpper < best.bUpper) best = polished;
  }

  const bUpper = best?.bUpper ?? 0;
  const inconsistent = bUpper < 0 || soundTriples.length > 0;
  const singleSignFlipFix = inconsistent ? findSingleSignFlipFix(R, deltaMat) : null;

  return {
    verdict: inconsistent ? "inconsistent" : "consistent_or_undecided",
    minEig,
    negativeEigs,
    bUpper,
    witness: best?.v ?? [],
    soundTriples,
    singleSignFlipFix,
  };
}

export interface DisattenuatedPsdResult {
  verdict: "inconsistent" | "consistent_or_undecided";
  maxMinAbsDisattenuated: number;
  offendingPair: [number, number] | null;
  bUpper: number;
  minEig: number;
}

export function checkDisattenuatedCorrelationBoxPsd(
  R: number[][],
  deltaMat: number[][],
  reliabilities: number[],
  relDeltas: number[],
): DisattenuatedPsdResult | null {
  const p = R.length;
  if (p < 3 || reliabilities.length !== p || relDeltas.length !== p) return null;

  const scales: number[] = [];
  for (let i = 0; i < p; i++) {
    const rel = reliabilities[i] ?? 0;
    const dRel = Math.max(0, relDeltas[i] ?? 0);
    if (!Number.isFinite(rel) || rel <= 0 || rel > 1) return null;
    const relHi = Math.min(1, rel + dRel);
    scales.push(1 / Math.sqrt(relHi));
  }

  const dMat = makeMatrix(p, 0);
  const dDelta = makeMatrix(p, 0);
  let maxMinAbs = 0;
  let offendingPair: [number, number] | null = null;

  for (let i = 0; i < p; i++) {
    matSet(dMat, i, i, 1);
    const si = scales[i] ?? 1;
    for (let j = i + 1; j < p; j++) {
      const sj = scales[j] ?? 1;
      const ss = si * sj;
      const r = matGet(R, i, j);
      const dr = Math.max(0, matGet(deltaMat, i, j));
      const pad = 8 * UNIT_ROUNDOFF * (Math.abs(r) + dr) * ss;
      const loRaw = (r - dr) * ss - pad;
      const hiRaw = (r + dr) * ss + pad;
      const minAbs = Math.max(loRaw, -hiRaw, 0);
      if (minAbs > maxMinAbs) {
        maxMinAbs = minAbs;
        if (minAbs > 1) offendingPair = [i, j];
      }
      const loClip = Math.max(-1, Math.min(1, loRaw));
      const hiClip = Math.max(-1, Math.min(1, hiRaw));
      const mid = 0.5 * (loClip + hiClip);
      const half = 0.5 * (hiClip - loClip);
      matSet(dMat, i, j, mid);
      matSet(dMat, j, i, mid);
      matSet(dDelta, i, j, half);
      matSet(dDelta, j, i, half);
    }
  }

  const psd = checkCorrelationBoxPsd(dMat, dDelta);
  const inconsistent = maxMinAbs > 1 + highamGamma(64) || psd.verdict === "inconsistent";
  return {
    verdict: inconsistent ? "inconsistent" : "consistent_or_undecided",
    maxMinAbsDisattenuated: maxMinAbs,
    offendingPair,
    bUpper: psd.bUpper,
    minEig: psd.minEig,
  };
}

// ===========================================================================
// 2. ianhussey/analyticgrimu @ 1393387 (MIT): Analytic GRIM-U
// ===========================================================================

export interface UConsistencyResult {
  boundsConsistent: boolean;
  granularityConsistent: boolean;
  possible: boolean;
  looksLikeW: boolean;
  wImpliedU: number | null;
}

export function checkUConsistency(
  n1: number,
  n2: number,
  uReported: number,
): UConsistencyResult {
  const uMax = n1 * n2;
  const boundsConsistent = uReported >= 0 && uReported <= uMax;
  const doubled = uReported * 2;
  const granularityConsistent = Math.abs(doubled - Math.round(doubled)) < 1e-9;

  let looksLikeW = false;
  let wImpliedU: number | null = null;
  if (!boundsConsistent && uReported > uMax) {
    for (const ni of [n1, n2]) {
      const cand = uReported - (ni * (ni + 1)) / 2;
      if (cand >= 0 && cand <= uMax) {
        looksLikeW = true;
        wImpliedU = cand;
        break;
      }
    }
  }

  return {
    boundsConsistent,
    granularityConsistent,
    possible: boundsConsistent && granularityConsistent,
    looksLikeW,
    wImpliedU,
  };
}

export function mannWhitneyMinTiedN(kRequired: number, totalN: number): number {
  if (!Number.isFinite(kRequired) || kRequired <= 0) return 0;
  let t = Math.max(2, Math.floor(Math.cbrt(kRequired)));
  while (t * t * t - t < kRequired && t < totalN) {
    t += 1;
  }
  return Math.min(t, totalN);
}

function exactWilcoxonPmf(n1: number, n2: number): number[] | null {
  const maxU = n1 * n2;
  if (n1 < 1 || n2 < 1 || n1 + n2 > 120 || maxU > 4000) return null;
  const m = Math.min(n1, n2);
  const k = Math.max(n1, n2);
  const dp: Float64Array[] = Array.from(
    { length: m + 1 },
    () => new Float64Array(maxU + 1),
  );
  const row0 = dp[0];
  if (!row0) return null;
  row0[0] = 1;

  for (let idx = 0; idx < m + k; idx++) {
    const jMax = Math.min(m, idx + 1);
    for (let j = jMax; j >= 1; j--) {
      const curRow = dp[j];
      const prevRow = dp[j - 1];
      if (!curRow || !prevRow) continue;
      const add = idx - (j - 1);
      if (add < 0 || add > maxU) continue;
      for (let s = maxU; s >= add; s--) {
        const pv = prevRow[s - add] ?? 0;
        if (pv !== 0) {
          curRow[s] = (curRow[s] ?? 0) + pv;
        }
      }
    }
  }

  const finalRow = dp[m];
  if (!finalRow) return null;
  let total = 0;
  for (let s = 0; s <= maxU; s++) total += finalRow[s] ?? 0;
  if (!(total > 0) || !Number.isFinite(total)) return null;
  return Array.from(finalRow, (c) => c / total);
}

export interface MannWhitneyPBounds {
  pTwoSidedMax: number;
  pTwoSidedMinUntied: number;
  pExactMax: number | null;
  pAsymptoticMax: number;
}

export function computeMannWhitneyPBounds(
  n1: number,
  n2: number,
  u: number,
): MannWhitneyPBounds | null {
  if (!Number.isInteger(n1) || !Number.isInteger(n2) || n1 < 2 || n2 < 2) return null;
  const maxU = n1 * n2;
  if (!Number.isFinite(u) || u < 0 || u > maxU) return null;

  const totalN = n1 + n2;
  const mu = maxU / 2;
  const halfInteger = Math.abs(u - Math.round(u)) > 1e-6;
  const kLo = halfInteger ? 6 : 0;
  const varA = (maxU * (totalN + 1)) / 12;
  const varB = maxU / (12 * totalN * (totalN - 1));
  const sigmaMax = Math.sqrt(Math.max(0, varA - varB * kLo));
  if (!(sigmaMax > 0)) return null;

  const absDev = Math.abs(u - mu);
  const devUncorr = absDev;
  const devCorr = Math.max(0, absDev - 0.5);

  const pAsymUncorr = pFromZ(devUncorr / sigmaMax);
  const pAsymCorr = pFromZ(devCorr / sigmaMax);
  const pAsymptoticMax = Math.min(1, Math.max(pAsymUncorr, pAsymCorr));

  let pExactMax: number | null = null;
  let pMinUntied = Math.min(pAsymUncorr, pAsymCorr);

  if (!halfInteger) {
    const pmf = exactWilcoxonPmf(n1, n2);
    if (pmf) {
      const uInt = Math.round(u);
      let cdfLe = 0;
      let cdfLt = 0;
      for (let s = 0; s <= uInt; s++) {
        const ps = pmf[s] ?? 0;
        cdfLe += ps;
        if (s < uInt) cdfLt += ps;
      }
      let sfGe = 0;
      let sfGt = 0;
      for (let s = uInt; s <= maxU; s++) {
        const ps = pmf[s] ?? 0;
        sfGe += ps;
        if (s > uInt) sfGt += ps;
      }
      const pDoubled = Math.min(1, 2 * Math.min(cdfLe, sfGe));
      const pMid = Math.min(1, 2 * Math.min(cdfLt, sfGt) + (pmf[uInt] ?? 0));
      let pDev = 0;
      for (let s = 0; s <= maxU; s++) {
        if (Math.abs(s - mu) >= absDev - 1e-12) {
          pDev += pmf[s] ?? 0;
        }
      }
      pDev = Math.min(1, pDev);
      pExactMax = Math.max(pDoubled, pMid, pDev);
      pMinUntied = Math.min(pMinUntied, pDoubled, pMid, pDev);
    }
  }

  const pTwoSidedMax =
    pExactMax !== null ? Math.max(pAsymptoticMax, pExactMax) : pAsymptoticMax;
  return {
    pTwoSidedMax,
    pTwoSidedMinUntied: pMinUntied,
    pExactMax,
    pAsymptoticMax,
  };
}

const MW_CUE_RE =
  /\b(?:mann[\s\u2010-\u2015-]*whitney(?:\s+u)?|wilcoxon\s+rank[\s-]*sum)\b/i;
const MW_SKIP_CTX_RE =
  /\b(?:bonferroni|holm|hochberg|benjamini|fdr|q[\s-]*value|adjusted\s+p|p[\s_-]*adj|permutat\w*|bootstrap\w*|statxact|npar1way|coin::|exact\s+permutation|kruskal[\s-]*wallis|signed[\s-]*rank|paired)\b/i;
const MW_U_P_RE =
  /\bU\s*=\s*(\d+(?:\.\d+)?)\s*[,;]\s*(?:z\s*=\s*[+-]?\d+(?:\.\d+)?\s*[,;]\s*)?p\s*=\s*(0?\.\d+)/gi;

function extractPairGroupNs(ctx: string): Array<[number, number]> {
  const pairs: Array<[number, number]> = [];
  const explicitPair =
    /\bn\s*1\s*=\s*(\d{1,3})\s*[,;/]\s*n\s*2\s*=\s*(\d{1,3})\b/gi;
  for (const m of ctx.matchAll(explicitPair)) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a >= 3 && b >= 3 && a + b <= 400) pairs.push([a, b]);
  }
  if (pairs.length > 0) return pairs;

  const ns: number[] = [];
  for (const m of ctx.matchAll(/\bn\s*=\s*(\d{1,3})\b/gi)) {
    const val = Number(m[1]);
    if (val >= 3 && val <= 250) ns.push(val);
  }
  if (ns.length === 2) {
    const a = ns[0] ?? 0;
    const b = ns[1] ?? 0;
    if (a >= 3 && b >= 3 && a + b <= 400) pairs.push([a, b]);
  }
  return pairs;
}

export function scanMannWhitneyGrimu(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const norm = text.replace(/\u2212|\u2013|\u2014/g, "-");
  const sentences = norm.split(/(?<!\b(?:et\s+al|e\.g|i\.e|vs|fig|no|dr|st)\.)(?<=[.!?])\s+|\n+/i);

  for (const sent of sentences) {
    if (sent.length < 20 || sent.length > 1200) continue;
    if (!MW_CUE_RE.test(sent) || MW_SKIP_CTX_RE.test(sent)) continue;

    const nPairs = extractPairGroupNs(sent);
    if (nPairs.length === 0) continue;

    for (const m of sent.matchAll(MW_U_P_RE)) {
      const uRaw = m[1];
      const pRaw = m[2];
      if (!uRaw || !pRaw) continue;
      const uVal = Number(uRaw);
      const pVal = Number(pRaw);
      if (!Number.isFinite(uVal) || !Number.isFinite(pVal) || pVal <= 0 || pVal > 1) {
        continue;
      }
      const pHalf = halfUlpOf(pRaw);

      let anyConsistent = false;
      let bestPair = nPairs[0] ?? [0, 0];
      let bestCheck = checkUConsistency(bestPair[0], bestPair[1], uVal);
      let bestPMax = 0;

      for (const pair of nPairs) {
        const [n1, n2] = pair;
        const uc = checkUConsistency(n1, n2, uVal);
        if (uc.possible) {
          const bounds = computeMannWhitneyPBounds(n1, n2, uVal);
          if (bounds) {
            if (pVal - pHalf <= bounds.pTwoSidedMax + 0.005) {
              anyConsistent = true;
              break;
            }
            if (bounds.pTwoSidedMax > bestPMax) {
              bestPMax = bounds.pTwoSidedMax;
              bestPair = pair;
              bestCheck = uc;
            }
          }
        } else if (uc.looksLikeW && uc.wImpliedU !== null) {
          const wBounds = computeMannWhitneyPBounds(n1, n2, uc.wImpliedU);
          if (wBounds && pVal - pHalf <= wBounds.pTwoSidedMax + 0.005) {
            anyConsistent = true;
            break;
          }
        }
      }

      if (anyConsistent) continue;

      const [n1, n2] = bestPair;
      if (!bestCheck.possible) {
        const reason = !bestCheck.boundsConsistent
          ? `U = ${uRaw} exceeds the maximum attainable value n1*n2 = ${n1 * n2}${bestCheck.looksLikeW ? ` (and even reinterpreted as Wilcoxon rank sum W, implied U = ${bestCheck.wImpliedU} does not match p = ${pRaw})` : ""}`
          : `U = ${uRaw} is neither an integer nor a half-integer (Mann-Whitney U must satisfy 2U in Z)`;
        findings.push({
          id: `grimu-u-${findings.length + 1}`,
          detector: "inline_t_replay",
          label: "Impossible Mann-Whitney U statistic (GRIM-U)",
          severity: "CRITICAL",
          excerpt: sent.slice(0, 220),
          reported: `n1 = ${n1}, n2 = ${n2}, U = ${uRaw}, p = ${pRaw}`,
          computed: `Valid U in [0, ${n1 * n2}] on 0.5 lattice`,
          explanation: `By the GRIM-U bounds and lattice test (Heathers & Grimes 2025; Hussey analyticgrimu), ${reason}.`,
          assumption:
            "Applies when n1 and n2 are the exact two groups compared in the Mann-Whitney U test and U is not a scaled/normalized statistic.",
        });
      } else if (pVal - pHalf > bestPMax + 0.01) {
        findings.push({
          id: `grimu-p-${findings.length + 1}`,
          detector: "inline_t_replay",
          label: "Mann-Whitney U and p-value are incompatible (GRIM-U)",
          severity: "CRITICAL",
          excerpt: sent.slice(0, 220),
          reported: `n1 = ${n1}, n2 = ${n2}, U = ${uRaw}, p = ${pRaw}`,
          computed: `Maximum attainable p across all exact/asymptotic/tie conventions <= ${bestPMax.toFixed(4)}`,
          explanation: `For n1 = ${n1}, n2 = ${n2} and U = ${uRaw}, ties strictly shrink the variance of U and therefore can only decrease the p-value. Across exact doubled-tail, SPSS/StatXact deviation-from-mean, mid-p, and continuity-corrected/uncorrected asymptotic normal approximations, the largest attainable two-sided p is ${bestPMax.toFixed(4)}, below the reported p = ${pRaw}.`,
          assumption:
            "Assumes an unadjusted Mann-Whitney U test on the stated group sizes (n1, n2); multiplicity-adjusted p-values can exceed raw p.",
        });
      }
    }
  }

  return findings;
}

// ===========================================================================
// 3. ianhussey/strait @ 11616a7 (MIT): Sharp SD bounds & attained extremes
// ===========================================================================

export function sdMaxSpanN(scaleMin: number, scaleMax: number, n: number): number | null {
  if (
    !Number.isFinite(scaleMin) ||
    !Number.isFinite(scaleMax) ||
    !Number.isInteger(n) ||
    n < 2 ||
    scaleMax <= scaleMin
  ) {
    return null;
  }
  const factor = n % 2 === 0 ? Math.sqrt(n / (n - 1)) : Math.sqrt((n + 1) / n);
  return ((scaleMax - scaleMin) / 2) * factor;
}

export function sdMaxStructureS(
  mean: number,
  n: number,
  scaleMin: number,
  scaleMax: number,
): number | null {
  if (
    !Number.isFinite(mean) ||
    !Number.isInteger(n) ||
    n < 2 ||
    !Number.isFinite(scaleMin) ||
    !Number.isFinite(scaleMax) ||
    scaleMax <= scaleMin ||
    mean < scaleMin - STRAIT_TOL ||
    mean > scaleMax + STRAIT_TOL
  ) {
    return null;
  }
  const m = Math.max(scaleMin, Math.min(scaleMax, mean));
  const range = scaleMax - scaleMin;
  const sExcess = n * (m - scaleMin);
  const nU = Math.min(Math.floor(sExcess / range + STRAIT_TOL), n - 1);
  const nL = n - nU - 1;
  const e = m - scaleMin;
  const remDev = sExcess - nU * range - e;
  const ss = nL * e * e + remDev * remDev + nU * (range - e) * (range - e);
  return Math.sqrt(Math.max(0, ss) / (n - 1));
}

function fracRobust(x: number): number {
  const f = x - Math.floor(x);
  return f < STRAIT_TOL || f > 1 - STRAIT_TOL ? 0 : f;
}

export function sdMinInteger(mean: number, n: number): number | null {
  if (!Number.isFinite(mean) || !Number.isInteger(n) || n < 2) return null;
  const d = fracRobust(mean);
  return Math.sqrt((n / (n - 1)) * d * (1 - d));
}

export function sdMinQuasiInteger(mean: number, n: number): number | null {
  if (!Number.isFinite(mean) || !Number.isInteger(n) || n < 2) return null;
  const d = fracRobust(mean);
  const g = fracRobust(n * mean);
  const ss = Math.max(0, n * d * (1 - d) - g * (1 - g));
  return Math.sqrt(ss / (n - 1));
}

export function feasibleMeanBand(
  scaleMin: number,
  scaleMax: number,
  minAttained: boolean,
  maxAttained: boolean,
  n: number,
): [number, number] | null {
  if (
    !Number.isFinite(scaleMin) ||
    !Number.isFinite(scaleMax) ||
    !Number.isInteger(n) ||
    n < 2 ||
    scaleMax < scaleMin
  ) {
    return null;
  }
  const w = scaleMax - scaleMin;
  if (minAttained && maxAttained) {
    return [scaleMin + w / n, scaleMax - w / n];
  }
  const lo = maxAttained ? scaleMin + w / n : scaleMin;
  const hi = minAttained ? scaleMax - w / n : scaleMax;
  return [lo, hi];
}

export function sdMinTwoPin(
  obsMin: number,
  obsMax: number,
  n: number,
  mean: number | null = null,
  granularity: "continuous" | "integer" | "quasiinteger" = "continuous",
): number | null {
  if (
    !Number.isFinite(obsMin) ||
    !Number.isFinite(obsMax) ||
    !Number.isInteger(n) ||
    n < 2 ||
    obsMax < obsMin
  ) {
    return null;
  }
  const w = obsMax - obsMin;
  if (mean === null) {
    return w / Math.sqrt(2 * (n - 1));
  }
  if (n === 2) {
    return w / Math.sqrt(2);
  }
  const k = n - 2;
  const p = mean - obsMin;
  const q = obsMax - mean;
  const ssCont = p * p + q * q + ((p - q) * (p - q)) / k;
  let ss = ssCont;
  if (granularity === "integer" || granularity === "quasiinteger") {
    const tInt = n * mean - obsMin - obsMax;
    const d = fracRobust(tInt / k);
    ss = ssCont + k * d * (1 - d);
    if (granularity === "quasiinteger") {
      const f = fracRobust(tInt);
      ss -= f * (1 - f);
    }
    ss = Math.max(ss, ssCont);
  }
  return Math.sqrt(Math.max(0, ss) / (n - 1));
}

export function sdMinOnePin(
  observed: number,
  n: number,
  mean: number,
  side: "max" | "min" = "max",
  granularity: "continuous" | "integer" | "quasiinteger" = "continuous",
): number | null {
  if (!Number.isFinite(observed) || !Number.isFinite(mean) || !Number.isInteger(n) || n < 2) {
    return null;
  }
  if (side === "min") {
    return sdMinOnePin(-observed, n, -mean, "max", granularity);
  }
  const k = n - 1;
  const q = observed - mean;
  const ssCont = (n * q * q) / k;
  let ss = ssCont;
  if (granularity === "integer" || granularity === "quasiinteger") {
    const tInt = n * mean - observed;
    const d = fracRobust(tInt / k);
    ss = ssCont + k * d * (1 - d);
    if (granularity === "quasiinteger") {
      const f = fracRobust(tInt);
      ss -= f * (1 - f);
    }
    ss = Math.max(ss, ssCont);
  }
  return Math.sqrt(Math.max(0, ss) / (n - 1));
}

const MEAN_PM_SD_SIMPLE_RE =
  /^\s*([+-]?\d+(?:\.\d+)?)\s*(?:±|\+\/-|\+-)\s*(\d+(?:\.\d+)?)\s*$/;
const RANGE_CELL_RE =
  /^\s*([+-]?\d+(?:\.\d+)?)\s*(?:[-–—]|to)\s*([+-]?\d+(?:\.\d+)?)\s*$/i;
const ATTAINED_RANGE_HEAD_RE =
  /^(?:range|min\s*[-–—/]\s*max|observed\s+range|min\s+to\s+max)$/i;
const ATTAINED_MIN_HEAD_RE = /^(?:min(?:imum)?|obs\.?\s*min)$/i;
const ATTAINED_MAX_HEAD_RE = /^(?:max(?:imum)?|obs\.?\s*max)$/i;
const ATTAINED_MEAN_HEAD_RE = /^(?:m|mean)$/i;
const ATTAINED_SD_HEAD_RE = /^(?:sd|s\.d\.|std\.?\s*dev\.?)$/i;
const ATTAINED_MEAN_SD_HEAD_RE =
  /\bmean\s*(?:±|\+\/-)\s*sd\b/i;
const ATTAINED_SKIP_TABLE_RE =
  /\b(?:sem|s\.e\.m\.|standard\s+error|iqr|interquartile|median|possible\s+range|theoretical\s+range|scale\s+range|scoring\s+range|reference\s+range|normal\s+range|95\s*%\s*ci|confidence\s+interval)\b/i;

function extractTableSampleSize(tbl: ParsedTextTable): number | null {
  const headerAndCap = `${tbl.caption} ${tbl.headers.join(" ")}`;
  const matches = [...headerAndCap.matchAll(/\b[nN]\s*=\s*(\d[\d,]*)/g)];
  const unique = new Set(
    matches.map((m) => Number((m[1] ?? "").replace(/,/g, ""))).filter((v) => v >= 5 && v <= 100000),
  );
  if (unique.size === 1) {
    const first = [...unique][0];
    return first ?? null;
  }
  return null;
}

export function scanAttainedExtremeSdBounds(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];

  for (const tbl of tables) {
    const meta = `${tbl.caption} ${tbl.headers.join(" ")}`;
    if (ATTAINED_SKIP_TABLE_RE.test(meta)) continue;

    const meanCol = tbl.headers.findIndex((h) => ATTAINED_MEAN_HEAD_RE.test(h.trim()));
    const sdCol = tbl.headers.findIndex((h) => ATTAINED_SD_HEAD_RE.test(h.trim()));
    const meanSdCol = tbl.headers.findIndex((h) => ATTAINED_MEAN_SD_HEAD_RE.test(h.trim()));
    const rangeCol = tbl.headers.findIndex((h) => ATTAINED_RANGE_HEAD_RE.test(h.trim()));
    const minCol = tbl.headers.findIndex((h) => ATTAINED_MIN_HEAD_RE.test(h.trim()));
    const maxCol = tbl.headers.findIndex((h) => ATTAINED_MAX_HEAD_RE.test(h.trim()));
    const nCol = tbl.headers.findIndex((h) => /^(?:n|sample\s+size)$/i.test(h.trim()));

    const hasMeanSd = (meanCol >= 0 && sdCol >= 0) || meanSdCol >= 0;
    const hasExtremes = rangeCol >= 0 || (minCol >= 0 && maxCol >= 0);
    if (!hasMeanSd || !hasExtremes) continue;

    const tableN = extractTableSampleSize(tbl);

    for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row) continue;

      let nVal = tableN;
      if (nCol >= 0) {
        const rawN = (row[nCol] ?? "").replace(/,/g, "").trim();
        if (/^\d+$/.test(rawN)) {
          const parsedN = Number(rawN);
          if (parsedN >= 5 && parsedN <= 100000) nVal = parsedN;
        }
      }
      if (nVal === null || nVal < 5) continue;

      let meanStr = "";
      let sdStr = "";
      if (meanCol >= 0 && sdCol >= 0) {
        meanStr = (row[meanCol] ?? "").trim();
        sdStr = (row[sdCol] ?? "").trim();
      } else if (meanSdCol >= 0) {
        const ms = (row[meanSdCol] ?? "").match(MEAN_PM_SD_SIMPLE_RE);
        if (ms?.[1] && ms[2]) {
          meanStr = ms[1];
          sdStr = ms[2];
        }
      }
      if (!/^[+-]?\d+(?:\.\d+)?$/.test(meanStr) || !/^\d+(?:\.\d+)?$/.test(sdStr)) {
        continue;
      }

      let minStr = "";
      let maxStr = "";
      if (minCol >= 0 && maxCol >= 0) {
        minStr = (row[minCol] ?? "").trim();
        maxStr = (row[maxCol] ?? "").trim();
      } else if (rangeCol >= 0) {
        const rm = (row[rangeCol] ?? "").match(RANGE_CELL_RE);
        if (rm?.[1] && rm[2]) {
          minStr = rm[1];
          maxStr = rm[2];
        }
      }
      if (!/^[+-]?\d+(?:\.\d+)?$/.test(minStr) || !/^[+-]?\d+(?:\.\d+)?$/.test(maxStr)) {
        continue;
      }

      const mean = Number(meanStr);
      const sd = Number(sdStr);
      const obsMin = Number(minStr);
      const obsMax = Number(maxStr);
      if (
        !Number.isFinite(mean) ||
        !Number.isFinite(sd) ||
        !Number.isFinite(obsMin) ||
        !Number.isFinite(obsMax) ||
        obsMax <= obsMin ||
        sd < 0
      ) {
        continue;
      }

      const hM = halfUlpOf(meanStr);
      const hS = halfUlpOf(sdStr);
      const hMin = halfUlpOf(minStr);
      const hMax = halfUlpOf(maxStr);
      const wideMin = obsMin - hMin;
      const wideMax = obsMax + hMax;
      const narrowMin = obsMin + hMin;
      const narrowMax = obsMax - hMax;
      const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 48);

      const band = feasibleMeanBand(wideMin, wideMax, true, true, nVal);
      if (band && (mean + hM < band[0] - 0.02 || mean - hM > band[1] + 0.02)) {
        findings.push({
          id: `strait-mean-band-${tbl.id}-${rIdx}`,
          detector: "clinical_bayes",
          label: "Reported mean outside attained min/max feasible band",
          severity: "CRITICAL",
          excerpt: `${rowLabel} (n=${nVal}): M=${meanStr}, SD=${sdStr}, Min–Max=${minStr}–${maxStr}`,
          reported: `M = ${meanStr} (with attained [${minStr}, ${maxStr}], n = ${nVal})`,
          computed: `Feasible mean band ∈ [${band[0].toFixed(3)}, ${band[1].toFixed(3)}]`,
          explanation: `When at least one observation attains min = ${minStr} and one attains max = ${maxStr} in a sample of n = ${nVal}, the sample mean must lie in [min + (max−min)/n, max − (max−min)/n] = [${band[0].toFixed(3)}, ${band[1].toFixed(3)}] (Hussey strait).`,
          assumption:
            "Applies when Min and Max are observed sample extremes rather than theoretical scale limits or trimmed/winsorized ranges.",
        });
        continue;
      }

      const mid = 0.5 * (wideMin + wideMax);
      const muLo = Math.max(wideMin, mean - hM);
      const muHi = Math.min(wideMax, mean + hM);
      if (muLo > muHi) continue;
      const closestMid = Math.min(Math.max(mid, muLo), muHi);
      const maxSdCeil = sdMaxStructureS(closestMid, nVal, wideMin, wideMax);
      const sdLo = Math.max(0, sd - hS);
      if (maxSdCeil !== null && sdLo > maxSdCeil * 1.02 + 0.02) {
        findings.push({
          id: `strait-sd-ceil-${tbl.id}-${rIdx}`,
          detector: "clinical_bayes",
          label: "Reported SD exceeds sharp Structure-S ceiling for observed range",
          severity: "CRITICAL",
          excerpt: `${rowLabel} (n=${nVal}): M=${meanStr}, SD=${sdStr}, Min–Max=${minStr}–${maxStr}`,
          reported: `SD = ${sdStr} (M = ${meanStr}, range [${minStr}, ${maxStr}], n = ${nVal})`,
          computed: `Sharp Structure-S max SD ≤ ${maxSdCeil.toFixed(3)}`,
          explanation: `Even pushing observations to the observed extremes [${minStr}, ${maxStr}] under the sharp Structure-S bound (Mestdagh et al. 2018; Hussey strait), the sample SD cannot exceed ${maxSdCeil.toFixed(3)}.`,
          assumption:
            "Applies when Min and Max are the full-sample extremes and the spread column is sample SD (not variance).",
        });
        continue;
      }

      if (narrowMax > narrowMin) {
        const floorAtMid = sdMinTwoPin(narrowMin, narrowMax, nVal, closestMid, "continuous");
        const floorAgnostic = sdMinTwoPin(narrowMin, narrowMax, nVal, null, "continuous");
        const conservativeFloor =
          floorAtMid !== null && floorAgnostic !== null
            ? Math.min(floorAtMid, floorAgnostic)
            : floorAgnostic;
        const sdHi = sd + hS;
        if (conservativeFloor !== null && sdHi < conservativeFloor * 0.96 - 0.02) {
          const semImpliedSd = sd * Math.sqrt(nVal);
          if (semImpliedSd >= conservativeFloor * 0.96) continue;
          findings.push({
            id: `strait-sd-floor-${tbl.id}-${rIdx}`,
            detector: "clinical_bayes",
            label: "Reported SD falls below attained-extremes two-pin floor",
            severity: "HIGH",
            excerpt: `${rowLabel} (n=${nVal}): M=${meanStr}, SD=${sdStr}, Min–Max=${minStr}–${maxStr}`,
            reported: `SD = ${sdStr} (with observed Min–Max = ${minStr}–${maxStr}, n = ${nVal})`,
            computed: `Two-pin minimum SD ≥ ${conservativeFloor.toFixed(3)}`,
            explanation: `With at least one observation at min = ${minStr} and one at max = ${maxStr} among n = ${nVal} observations, the Nagy/Thomson two-pin floor forces sample SD ≥ ${conservativeFloor.toFixed(3)} (Hussey strait).`,
            assumption:
              "Applies when Min–Max are observed sample extremes (not theoretical scale limits) and the spread column is SD rather than SEM.",
          });
        }
      }
    }
  }

  return findings;
}

// ===========================================================================
// 4. ianhussey/recalc @ 82c87b7 (MIT): Missing-subgroup variance, alpha-from-cor-sd & beta-label diagnosis
// ===========================================================================

export interface MissingSubgroupResult {
  nMissing: number;
  meanMissingRange: [number, number];
  ssMissingRange: [number, number];
  possible: boolean;
  possibleIfSem: boolean;
}

export function recalcMissingSubgroup(
  totalN: number,
  totalM: number,
  totalSd: number,
  subN: number,
  subM: number,
  subSd: number,
  mDigits: number,
  sdDigits: number,
): MissingSubgroupResult | null {
  const nMiss = totalN - subN;
  if (
    !Number.isInteger(totalN) ||
    !Number.isInteger(subN) ||
    subN < 2 ||
    nMiss < 2 ||
    totalSd < 0 ||
    subSd < 0
  ) {
    return null;
  }

  const hM = 0.5 * 10 ** -mDigits;
  const hS = 0.5 * 10 ** -sdDigits;

  const evalCorners = (asSem: boolean) => {
    let minMean = Infinity;
    let maxMean = -Infinity;
    let minSs = Infinity;
    let maxSs = -Infinity;

    for (const dmT of [-hM, hM]) {
      const mT = totalM + dmT;
      for (const dmS of [-hM, hM]) {
        const mS = subM + dmS;
        const mMiss = (totalN * mT - subN * mS) / nMiss;
        if (mMiss < minMean) minMean = mMiss;
        if (mMiss > maxMean) maxMean = mMiss;
        const ssBetween = subN * (mS - mT) ** 2 + nMiss * (mMiss - mT) ** 2;

        for (const dsT of [-hS, hS]) {
          const sT = Math.max(0, totalSd + dsT) * (asSem ? Math.sqrt(totalN) : 1);
          for (const dsS of [-hS, hS]) {
            const sS = Math.max(0, subSd + dsS) * (asSem ? Math.sqrt(subN) : 1);
            const ssMiss = (totalN - 1) * sT * sT - (subN - 1) * sS * sS - ssBetween;
            if (ssMiss < minSs) minSs = ssMiss;
            if (ssMiss > maxSs) maxSs = ssMiss;
          }
        }
      }
    }
    return { minMean, maxMean, minSs, maxSs };
  };

  const sdRes = evalCorners(false);
  const semRes = evalCorners(true);
  return {
    nMissing: nMiss,
    meanMissingRange: [sdRes.minMean, sdRes.maxMean],
    ssMissingRange: [sdRes.minSs, sdRes.maxSs],
    possible: sdRes.maxSs >= -1e-9,
    possibleIfSem: semRes.maxSs >= -1e-9,
  };
}

export function recalcAlphaFromCorSd(
  corMat: number[][],
  sds: number[],
  corDigits: number,
  sdDigits: number,
): [number, number] | null {
  const p = sds.length;
  if (p < 2 || corMat.length !== p || p > 12) return null;
  const hR = 0.5 * 10 ** -corDigits;
  const hS = 0.5 * 10 ** -sdDigits;

  let lo = Infinity;
  let hi = -Infinity;
  const nCorners = 1 << p;
  for (let mask = 0; mask < nCorners; mask++) {
    const ss: number[] = [];
    let sumSq = 0;
    for (let i = 0; i < p; i++) {
      const si = Math.max(1e-9, (sds[i] ?? 0) + ((mask & (1 << i)) !== 0 ? hS : -hS));
      ss.push(si);
      sumSq += si * si;
    }
    for (const rSign of [-1, 1]) {
      let covSum = 0;
      for (let i = 0; i < p; i++) {
        for (let j = i + 1; j < p; j++) {
          const r = Math.max(-1, Math.min(1, matGet(corMat, i, j) + rSign * hR));
          covSum += 2 * r * (ss[i] ?? 0) * (ss[j] ?? 0);
        }
      }
      const totalVar = sumSq + covSum;
      if (totalVar <= 0) continue;
      const alpha = (p / (p - 1)) * (1 - sumSq / totalVar);
      if (alpha < lo) lo = alpha;
      if (alpha > hi) hi = alpha;
    }
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
  return [lo, hi];
}

export interface BetaLabelDiagnosis {
  consistentAsBeta: boolean;
  consistentAsUnstdB: boolean;
  r2AsBetaRange: [number, number];
  r2AsUnstdBRange: [number, number];
}

export function diagnoseBetaLabel(
  coefs: number[],
  rY: number[],
  sdX: number[],
  sdY: number,
  r2Reported: number,
  coefDigits: number,
  rDigits: number,
  sdDigits: number,
  r2Digits: number,
): BetaLabelDiagnosis | null {
  const k = coefs.length;
  if (k < 1 || rY.length !== k || sdX.length !== k || !(sdY > 0)) return null;
  const hC = 0.5 * 10 ** -coefDigits;
  const hR = 0.5 * 10 ** -rDigits;
  const hS = 0.5 * 10 ** -sdDigits;
  const hR2 = 0.5 * 10 ** -r2Digits;

  let betaLo = 0;
  let betaHi = 0;
  let bLo = 0;
  let bHi = 0;

  for (let i = 0; i < k; i++) {
    const c = coefs[i] ?? 0;
    const r = rY[i] ?? 0;
    const sx = sdX[i] ?? 0;
    const p1 = intervalProduct(c - hC, c + hC, Math.max(-1, r - hR), Math.min(1, r + hR));
    betaLo += p1[0];
    betaHi += p1[1];

    const ratioLo = Math.max(0, sx - hS) / (sdY + hS);
    const ratioHi = (sx + hS) / Math.max(1e-9, sdY - hS);
    const stdCoef = intervalProduct(c - hC, c + hC, ratioLo, ratioHi);
    const p2 = intervalProduct(
      stdCoef[0],
      stdCoef[1],
      Math.max(-1, r - hR),
      Math.min(1, r + hR),
    );
    bLo += p2[0];
    bHi += p2[1];
  }

  const r2Lo = r2Reported - hR2;
  const r2Hi = r2Reported + hR2;
  return {
    consistentAsBeta: betaHi >= r2Lo - 1e-9 && betaLo <= r2Hi + 1e-9,
    consistentAsUnstdB: bHi >= r2Lo - 1e-9 && bLo <= r2Hi + 1e-9,
    r2AsBetaRange: [betaLo, betaHi],
    r2AsUnstdBRange: [bLo, bHi],
  };
}

const POOLED_TOTAL_HEAD_RE = /\b(?:overall|pooled|total|all|combined)\b/i;
const SUBGROUP_N_HEAD_RE = /\bn\s*=\s*(\d[\d,]*)/i;
const SUBGROUP_MEAN_SD_RE =
  /^\s*([+-]?\d+(?:\.\d+)?)\s*(?:±|\+\/-|\+-)\s*(\d+(?:\.\d+)?)\s*$/;

export function scanMissingSubgroupVariance(
  tables: ParsedTextTable[],
): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];

  for (const tbl of tables) {
    const nCols: Array<{ i: number; n: number; h: string }> = [];
    for (let i = 0; i < tbl.headers.length; i++) {
      const h = tbl.headers[i] ?? "";
      const m = h.match(SUBGROUP_N_HEAD_RE);
      if (m?.[1]) {
        const nVal = Number(m[1].replace(/,/g, ""));
        if (nVal >= 5 && nVal <= 100000) nCols.push({ i, n: nVal, h });
      }
    }
    if (nCols.length !== 2) continue;
    const sorted = nCols.toSorted((a, b) => b.n - a.n);
    const tot = sorted[0];
    const sub = sorted[1];
    if (
      !tot ||
      !sub ||
      tot.n - sub.n < 2 ||
      !POOLED_TOTAL_HEAD_RE.test(tot.h) ||
      POOLED_TOTAL_HEAD_RE.test(sub.h)
    ) {
      continue;
    }

    for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
      const row = tbl.rows[rIdx];
      if (!row) continue;
      const mt = (row[tot.i] ?? "").trim().match(SUBGROUP_MEAN_SD_RE);
      const ms = (row[sub.i] ?? "").trim().match(SUBGROUP_MEAN_SD_RE);
      if (!mt?.[1] || !mt[2] || !ms?.[1] || !ms[2]) continue;

      const totalM = Number(mt[1]);
      const totalSd = Number(mt[2]);
      const subM = Number(ms[1]);
      const subSd = Number(ms[2]);
      if (
        !Number.isFinite(totalM) ||
        !Number.isFinite(totalSd) ||
        !Number.isFinite(subM) ||
        !Number.isFinite(subSd) ||
        totalSd <= 0 ||
        subSd <= 0
      ) {
        continue;
      }

      const mDigits = Math.min(decimalPlacesOf(mt[1]), decimalPlacesOf(ms[1]));
      const sdDigits = Math.min(decimalPlacesOf(mt[2]), decimalPlacesOf(ms[2]));
      const res = recalcMissingSubgroup(
        tot.n,
        totalM,
        totalSd,
        sub.n,
        subM,
        subSd,
        mDigits,
        sdDigits,
      );
      if (!res || res.possible || res.possibleIfSem) continue;

      const totalSs = (tot.n - 1) * totalSd * totalSd;
      if (res.ssMissingRange[1] >= -0.05 * totalSs) continue;

      const rowLabel = (row[0] || `Row ${rIdx + 1}`).slice(0, 48);
      findings.push({
        id: `recalc-miss-sub-${tbl.id}-${rIdx}`,
        detector: "clinical_ci_p",
        label: "Reported total vs subgroup M±SD implies negative complement variance",
        severity: "CRITICAL",
        excerpt: `${rowLabel}: ${tot.h} = ${mt[1]} ± ${mt[2]}; ${sub.h} = ${ms[1]} ± ${ms[2]}`,
        reported: `Total (n=${tot.n}): ${mt[1]} ± ${mt[2]}; Subgroup (n=${sub.n}): ${ms[1]} ± ${ms[2]}`,
        computed: `Complement (n=${res.nMissing}) max implied SS = ${res.ssMissingRange[1].toFixed(2)} < 0`,
        explanation: `By the exact total-variance decomposition (Hussey recalc), the within-subgroup sum of squares plus between-group sum of squares already exceeds the reported total sum of squares across every rounding corner (and even under an SEM interpretation), forcing the remaining n = ${res.nMissing} observations to have negative variance.`,
        assumption:
          "Applies when the subgroup is a strict subset of the reported total sample with no missing values in this row.",
      });
    }
  }

  return findings;
}
