/**
 * Pure-TypeScript ML leakage/contamination, metascience statistics, rounding, XMP provenance, and HED QC engine.
 *
 * Ports deterministic verification logic from verified MIT-licensed peer projects (with individual credits):
 * - zizimarxgeoleh/BenchBloom (commit 4f06708; MIT, "Copyright (c) 2016-2026 BenchBloom contributors"):
 *   normalized n-gram containment and Jaccard benchmark-contamination scanning.
 * - prakulhiremath/temporal-leaks (commit f2232a0; MIT, "Copyright (c) 2026 PRAKUL HIREMATH"):
 *   static look-ahead bias & future-leak detection for time-series ML pipelines.
 * - yeshwanth95/Hash_and_search (commit e9328b5; MIT, "Copyright (c) 2024 Yeshwanth Kumar Adimoolam"; CVPR 2026 Oral):
 *   64-bit perceptual-hash Hamming-distance train/validation leakage detection.
 * - QuentinAndre/pypcurve (commit 6354056; MIT, "Copyright (c) 2020 Quentin ANDRE") with vendored poibin
 *   (MIT, "Copyright (c) 2016 Mika J. Straka"):
 *   Simonsohn, Simmons & Nelson p-curve full/half Stouffer Z tests and exact binomial sign test.
 * - lhdjung/roundwork (commit b545ebc; MIT + file LICENSE, "COPYRIGHT HOLDER: roundwork authors (YEAR: 2026)"):
 *   exact BigInt integer-numerator rounding bounds (`unroundExact`) and candidate sum sets across 10 rounding modes.
 * - cipher982/papermill-forensics-postmortem (commit f92fd28; MIT, "Copyright (c) 2026 David Rose"):
 *   zero-GPU Adobe XMP provenance-lineage extraction (`DocumentID`/`OriginalDocumentID`/`InstanceID`).
 * - hed-standard/hed-javascript (commit e03e0af; MIT, "Copyright (c) 2015 The Board of Trustees of the Leland Stanford Junior University"):
 *   Hierarchical Event Descriptor (HED) syntax validation for BIDS neuroimaging event annotations.
 */

export type MlMetaSeverity = "error" | "warning" | "info";
export type MlMetaPeerSource =
  | "BenchBloom"
  | "temporal-leaks"
  | "Hash_and_search"
  | "pypcurve"
  | "roundwork"
  | "papermill-forensics-postmortem"
  | "hed-javascript";

export interface MlMetaDiagnostic {
  source: MlMetaPeerSource;
  severity: MlMetaSeverity;
  checkType: string;
  target: string;
  message: string;
  line?: number;
  details?: Record<string, string | number | boolean>;
}

// ============================================================================
// 1. BenchBloom: N-gram Text Benchmark Contamination Scanner
//    Credit: zizimarxgeoleh/BenchBloom@4f06708 (MIT)
// ============================================================================

export interface TextCorpusItem {
  id: string;
  text: string;
}

export interface ContaminationMatch {
  benchmarkId: string;
  referenceId: string;
  sharedNgrams: number;
  benchmarkNgrams: number;
  containment: number;
  jaccard: number;
}

export interface BenchmarkContaminationReport {
  ngramSize: number;
  benchmarkCount: number;
  referenceCount: number;
  contaminatedBenchmarkCount: number;
  matches: ContaminationMatch[];
  diagnostics: MlMetaDiagnostic[];
}

function extractWordNgrams(text: string, n: number): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  const out = new Set<string>();
  if (tokens.length < n) {
    if (tokens.length > 0) out.add(tokens.join(" "));
    return out;
  }
  for (let i = 0; i <= tokens.length - n; i += 1) {
    out.add(tokens.slice(i, i + n).join(" "));
  }
  return out;
}

export function scanTextBenchmarkContamination(
  benchmarkItems: TextCorpusItem[],
  referenceCorpus: TextCorpusItem[],
  options?: { ngramSize?: number; containmentThreshold?: number; jaccardThreshold?: number },
): BenchmarkContaminationReport {
  const ngramSize = Math.max(2, options?.ngramSize ?? 5);
  const containmentThreshold = options?.containmentThreshold ?? 0.5;
  const jaccardThreshold = options?.jaccardThreshold ?? 0.35;

  const refSets = referenceCorpus.map((r) => ({
    id: r.id,
    grams: extractWordNgrams(r.text, ngramSize),
  }));

  const matches: ContaminationMatch[] = [];
  const diagnostics: MlMetaDiagnostic[] = [];
  const contaminatedIds = new Set<string>();

  for (const b of benchmarkItems) {
    const bGrams = extractWordNgrams(b.text, ngramSize);
    if (bGrams.size === 0) continue;

    for (const ref of refSets) {
      if (ref.grams.size === 0) continue;
      let shared = 0;
      for (const g of bGrams) {
        if (ref.grams.has(g)) shared += 1;
      }
      if (shared === 0) continue;
      const containment = shared / bGrams.size;
      const union = bGrams.size + ref.grams.size - shared;
      const jaccard = union > 0 ? shared / union : 0;

      if (containment >= containmentThreshold || jaccard >= jaccardThreshold) {
        contaminatedIds.add(b.id);
        matches.push({
          benchmarkId: b.id,
          referenceId: ref.id,
          sharedNgrams: shared,
          benchmarkNgrams: bGrams.size,
          containment,
          jaccard,
        });
        diagnostics.push({
          source: "BenchBloom",
          severity: containment >= 0.8 ? "error" : "warning",
          checkType: "benchbloom_contamination_hit",
          target: `${b.id}<-${ref.id}`,
          message: `Benchmark item '${b.id}' shares ${shared}/${bGrams.size} ${ngramSize}-grams with reference '${ref.id}' (containment=${(containment * 100).toFixed(1)}%, jaccard=${(jaccard * 100).toFixed(1)}%)`,
          details: {
            sharedNgrams: shared,
            containment: Number(containment.toFixed(4)),
            jaccard: Number(jaccard.toFixed(4)),
          },
        });
      }
    }
  }

  return {
    ngramSize,
    benchmarkCount: benchmarkItems.length,
    referenceCount: referenceCorpus.length,
    contaminatedBenchmarkCount: contaminatedIds.size,
    matches,
    diagnostics,
  };
}

// ============================================================================
// 2. temporal-leaks: Time-Series Look-Ahead Bias Static Auditor
//    Credit: prakulhiremath/temporal-leaks@f2232a0 (MIT)
// ============================================================================

const NEGATIVE_SHIFT_RE = /\.shift\s*\(\s*(?:periods\s*=\s*)?-\s*\d+/;
const CENTERED_ROLLING_RE = /\.rolling\s*\([^)]*\bcenter\s*=\s*True\b/;
const BACKWARD_FILL_RE = /\.bfill\s*\(|\bfillna\s*\([^)]*method\s*=\s*["']b(?:ack)?fill["']/;
const GLOBAL_IMPUTE_RE =
  /\.fillna\s*\(\s*[\w.[\]"']+\.(?:mean|median|std|min|max)\s*\(\s*\)\s*\)/;
const TARGET_ASSIGN_RE = /\b(?:y|target|label|future_\w+|next_\w+)\s*=/i;
const TIME_SERIES_CONTEXT_RE =
  /\b(TimeSeriesSplit|DatetimeIndex|date_range|resample|rolling|ewm|shift|timestamp|ohlcv|returns|forecast|lag_\d)\b/i;
const RANDOM_SPLIT_RE =
  /\b(?:train_test_split\s*\((?![^)]*shuffle\s*=\s*False)|(?:Stratified)?KFold\s*\([^)]*shuffle\s*=\s*True)/;

export function auditTimeSeriesLookahead(
  code: string,
  filePath = "pipeline.py",
): MlMetaDiagnostic[] {
  const lines = code.split(/\r?\n/);
  const diagnostics: MlMetaDiagnostic[] = [];
  const isTimeSeries = TIME_SERIES_CONTEXT_RE.test(code);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const lineNo = i + 1;

    if (NEGATIVE_SHIFT_RE.test(line) && !TARGET_ASSIGN_RE.test(line)) {
      diagnostics.push({
        source: "temporal-leaks",
        severity: "error",
        checkType: "temporal_negative_shift_feature",
        target: filePath,
        line: lineNo,
        message: `Negative .shift(-k) on non-target line ${lineNo} pulls future observations into feature matrix`,
      });
    }

    if (CENTERED_ROLLING_RE.test(line)) {
      diagnostics.push({
        source: "temporal-leaks",
        severity: "error",
        checkType: "temporal_centered_rolling",
        target: filePath,
        line: lineNo,
        message: `Centered rolling window (center=True) on line ${lineNo} leaks future values into current timestamp`,
      });
    }

    if (BACKWARD_FILL_RE.test(line)) {
      diagnostics.push({
        source: "temporal-leaks",
        severity: "error",
        checkType: "temporal_backward_fill",
        target: filePath,
        line: lineNo,
        message: `Backward fill (bfill) on line ${lineNo} propagates future values backward across missing timestamps`,
      });
    }

    if (isTimeSeries && GLOBAL_IMPUTE_RE.test(line)) {
      diagnostics.push({
        source: "temporal-leaks",
        severity: "warning",
        checkType: "temporal_global_imputation",
        target: filePath,
        line: lineNo,
        message: `Full-series summary imputation on line ${lineNo} uses future statistics instead of expanding/train-only mean`,
      });
    }

    if (isTimeSeries && RANDOM_SPLIT_RE.test(line)) {
      diagnostics.push({
        source: "temporal-leaks",
        severity: "error",
        checkType: "temporal_random_split",
        target: filePath,
        line: lineNo,
        message: `Shuffled random train/test or KFold split on time-series pipeline (line ${lineNo}) leaks future timestamps into training`,
      });
    }
  }

  return diagnostics;
}

// ============================================================================
// 3. Hash_and_search: 64-bit Perceptual-Hash Train/Val Leakage Detector
//    Credit: yeshwanth95/Hash_and_search@e9328b5 (MIT, CVPR 2026 Oral)
// ============================================================================

export interface HashedImageEntry {
  id: string;
  hexHash: string;
}

export interface HashLeakagePair {
  trainId: string;
  valId: string;
  hammingBits: number;
}

export interface HashLeakageReport {
  trainCount: number;
  valCount: number;
  maxHammingBits: number;
  leakedValCount: number;
  pairs: HashLeakagePair[];
  diagnostics: MlMetaDiagnostic[];
}

export function computeHexHashHammingBits(hexA: string, hexB: string): number {
  const a = hexA.trim().toLowerCase();
  const b = hexB.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(a) || !/^[0-9a-f]+$/.test(b) || a.length !== b.length) {
    return -1;
  }
  let xor = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let bits = 0;
  while (xor > 0n) {
    xor &= xor - 1n;
    bits += 1;
  }
  return bits;
}

export function detectCrossSplitHashLeakage(
  trainHashes: HashedImageEntry[],
  valHashes: HashedImageEntry[],
  maxHammingBits = 4,
): HashLeakageReport {
  const pairs: HashLeakagePair[] = [];
  const diagnostics: MlMetaDiagnostic[] = [];
  const leakedValIds = new Set<string>();

  for (const v of valHashes) {
    for (const tr of trainHashes) {
      const dist = computeHexHashHammingBits(tr.hexHash, v.hexHash);
      if (dist >= 0 && dist <= maxHammingBits) {
        leakedValIds.add(v.id);
        pairs.push({ trainId: tr.id, valId: v.id, hammingBits: dist });
        diagnostics.push({
          source: "Hash_and_search",
          severity: dist === 0 ? "error" : "warning",
          checkType: "hash_cross_split_leakage",
          target: `${v.id}<->${tr.id}`,
          message: `Validation image '${v.id}' matches training image '${tr.id}' within ${dist} perceptual-hash bits (threshold <= ${maxHammingBits})`,
          details: { hammingBits: dist },
        });
      }
    }
  }

  return {
    trainCount: trainHashes.length,
    valCount: valHashes.length,
    maxHammingBits,
    leakedValCount: leakedValIds.size,
    pairs,
    diagnostics,
  };
}

// ============================================================================
// 4. pypcurve: Simonsohn, Simmons & Nelson p-Curve Evidential-Value Engine
//    Credit: QuentinAndre/pypcurve@6354056 (MIT) & poibin (MIT, Mika J. Straka)
// ============================================================================

export interface PCurveAuditReport {
  totalInputCount: number;
  significantCount: number;
  halfCount: number;
  fullStoufferZ: number | null;
  fullRightSkewP: number | null;
  fullLeftSkewP: number | null;
  halfStoufferZ: number | null;
  halfRightSkewP: number | null;
  binomialRightSkewP: number | null;
  hasEvidentialValue: boolean;
  diagnostics: MlMetaDiagnostic[];
}

function erfApprox(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

function normCdf(z: number): number {
  return 0.5 * (1 + erfApprox(z / Math.SQRT2));
}

function normInvCdf(p: number): number {
  const clamped = Math.min(1 - 2.2e-16, Math.max(2.2e-16, p));
  const a1 = -3.969683028665376e1;
  const a2 = 2.209460984245205e2;
  const a3 = -2.759285104469687e2;
  const a4 = 1.38357751867269e2;
  const a5 = -3.066479806614716e1;
  const a6 = 2.506628277459239;
  const b1 = -5.447609879822406e1;
  const b2 = 1.615858368580409e2;
  const b3 = -1.556989798598866e2;
  const b4 = 6.680131188771972e1;
  const b5 = -1.328068155288572e1;
  const c1 = -7.784894002430293e-3;
  const c2 = -3.223964580411365e-1;
  const c3 = -2.400758277161838;
  const c4 = -2.549732539343734;
  const c5 = 4.374664141464968;
  const c6 = 2.938163982698783;
  const d1 = 7.784695709041462e-3;
  const d2 = 3.224671290700398e-1;
  const d3 = 2.445134137142996;
  const d4 = 3.754408661907416;
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  if (clamped < pLow) {
    const q = Math.sqrt(-2 * Math.log(clamped));
    return (((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) / ((((d1 * q + d2) * q + d3) * q + d4) * q + 1);
  }
  if (clamped <= pHigh) {
    const q = clamped - 0.5;
    const r = q * q;
    return ((((((a1 * r + a2) * r + a3) * r + a4) * r + a5) * r + a6) * q) / (((((b1 * r + b2) * r + b3) * r + b4) * r + b5) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - clamped));
  return -(((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) / ((((d1 * q + d2) * q + d3) * q + d4) * q + 1);
}

function logFactorial(n: number): number {
  let s = 0;
  for (let i = 2; i <= n; i += 1) s += Math.log(i);
  return s;
}

function binomialUpperTailHalf(kSuccess: number, nTrials: number): number {
  if (nTrials <= 0) return 1;
  let prob = 0;
  const logN = logFactorial(nTrials);
  const logHalfN = nTrials * Math.log(0.5);
  for (let k = kSuccess; k <= nTrials; k += 1) {
    const logP = logN - logFactorial(k) - logFactorial(nTrials - k) + logHalfN;
    prob += Math.exp(logP);
  }
  return Math.min(1, Math.max(0, prob));
}

export function auditPCurve(pValues: number[]): PCurveAuditReport {
  const sig = pValues.filter((p) => Number.isFinite(p) && p > 0 && p < 0.05);
  const half = sig.filter((p) => p < 0.025);
  const diagnostics: MlMetaDiagnostic[] = [];

  if (sig.length === 0) {
    return {
      totalInputCount: pValues.length,
      significantCount: 0,
      halfCount: 0,
      fullStoufferZ: null,
      fullRightSkewP: null,
      fullLeftSkewP: null,
      halfStoufferZ: null,
      halfRightSkewP: null,
      binomialRightSkewP: null,
      hasEvidentialValue: false,
      diagnostics,
    };
  }

  let zSumFull = 0;
  for (const p of sig) {
    zSumFull += normInvCdf(p / 0.05);
  }
  const fullStoufferZ = zSumFull / Math.sqrt(sig.length);
  const fullRightSkewP = normCdf(fullStoufferZ);
  const fullLeftSkewP = 1 - fullRightSkewP;

  let halfStoufferZ: number | null = null;
  let halfRightSkewP: number | null = null;
  if (half.length > 0) {
    let zSumHalf = 0;
    for (const p of half) {
      zSumHalf += normInvCdf(p / 0.025);
    }
    halfStoufferZ = zSumHalf / Math.sqrt(half.length);
    halfRightSkewP = normCdf(halfStoufferZ);
  }

  const binomialRightSkewP = binomialUpperTailHalf(half.length, sig.length);
  // Simonsohn, Simmons & Nelson (2015): evidential value if half p-curve p < 0.05,
  // OR both half p-curve and full p-curve p < 0.10.
  const hasEvidentialValue =
    (halfRightSkewP !== null && halfRightSkewP < 0.05) ||
    (halfRightSkewP !== null && halfRightSkewP < 0.1 && fullRightSkewP < 0.1);

  if (sig.length >= 4 && fullLeftSkewP < 0.05) {
    diagnostics.push({
      source: "pypcurve",
      severity: "error",
      checkType: "pcurve_left_skew_phacking",
      target: "p-curve",
      message: `Significant p-values (k=${sig.length}) exhibit statistically significant left-skew (Stouffer Z=${fullStoufferZ.toFixed(2)}, p_left=${fullLeftSkewP.toFixed(4)} < 0.05), consistent with intense p-hacking`,
      details: { k: sig.length, fullStoufferZ: Number(fullStoufferZ.toFixed(4)) },
    });
  } else if (sig.length >= 5 && !hasEvidentialValue) {
    diagnostics.push({
      source: "pypcurve",
      severity: "warning",
      checkType: "pcurve_lacks_evidential_value",
      target: "p-curve",
      message: `p-curve across k=${sig.length} significant findings fails evidential-value right-skew criteria (full p=${fullRightSkewP.toFixed(4)}, half p=${halfRightSkewP !== null ? halfRightSkewP.toFixed(4) : "n/a"})`,
      details: { k: sig.length, halfCount: half.length },
    });
  }

  return {
    totalInputCount: pValues.length,
    significantCount: sig.length,
    halfCount: half.length,
    fullStoufferZ,
    fullRightSkewP,
    fullLeftSkewP,
    halfStoufferZ,
    halfRightSkewP,
    binomialRightSkewP,
    hasEvidentialValue,
    diagnostics,
  };
}

// ============================================================================
// 5. roundwork: Exact Integer-Numerator Rounding-Interval Reconstructor
//    Credit: lhdjung/roundwork@b545ebc (MIT + file LICENSE, roundwork authors)
// ============================================================================

export type RoundworkMode =
  | "up_or_down"
  | "up"
  | "down"
  | "even"
  | "ceiling"
  | "floor"
  | "ceiling_or_floor"
  | "trunc"
  | "anti_trunc"
  | "up_from"
  | "down_from"
  | "up_from_or_down_from";

export interface ExactRoundingBounds {
  reported: string;
  digits: number;
  denominator: bigint;
  lowerNum: bigint;
  upperNum: bigint;
  inclLower: boolean;
  inclUpper: boolean;
  lowerFloat: number;
  upperFloat: number;
}

export function roundingOffsets(
  mode: RoundworkMode,
  xSign: -1 | 0 | 1,
  options?: { threshold?: number; symmetric?: boolean },
): { lowerOffset: number; upperOffset: number; inclLower: boolean; inclUpper: boolean } {
  const symmetric = options?.symmetric ?? false;
  let threshold = options?.threshold ?? 5;
  let effectiveMode = mode;

  if (symmetric && xSign < 0) {
    if (
      effectiveMode === "up_from" ||
      effectiveMode === "down_from" ||
      effectiveMode === "up_from_or_down_from"
    ) {
      threshold = 10 - threshold;
    }
    if (effectiveMode === "up") effectiveMode = "down";
    else if (effectiveMode === "down") effectiveMode = "up";
    else if (effectiveMode === "up_from") effectiveMode = "down_from";
    else if (effectiveMode === "down_from") effectiveMode = "up_from";
  }

  let res: { lowerOffset: number; upperOffset: number; inclLower: boolean; inclUpper: boolean };
  switch (effectiveMode) {
    case "trunc":
      res =
        xSign > 0
          ? { lowerOffset: 0, upperOffset: 10, inclLower: true, inclUpper: false }
          : xSign < 0
            ? { lowerOffset: -10, upperOffset: 0, inclLower: false, inclUpper: true }
            : { lowerOffset: -10, upperOffset: 10, inclLower: false, inclUpper: false };
      break;
    case "anti_trunc":
      res =
        xSign > 0
          ? { lowerOffset: -10, upperOffset: 0, inclLower: false, inclUpper: true }
          : xSign < 0
            ? { lowerOffset: 0, upperOffset: 10, inclLower: true, inclUpper: false }
            : { lowerOffset: 0, upperOffset: 0, inclLower: true, inclUpper: true };
      break;
    case "up_or_down":
      res = { lowerOffset: -5, upperOffset: 5, inclLower: true, inclUpper: true };
      break;
    case "up":
      res = { lowerOffset: -5, upperOffset: 5, inclLower: true, inclUpper: false };
      break;
    case "down":
      res = { lowerOffset: -5, upperOffset: 5, inclLower: false, inclUpper: true };
      break;
    case "even":
      res = { lowerOffset: -5, upperOffset: 5, inclLower: true, inclUpper: true };
      break;
    case "ceiling":
      res = { lowerOffset: -10, upperOffset: 0, inclLower: false, inclUpper: true };
      break;
    case "floor":
      res = { lowerOffset: 0, upperOffset: 10, inclLower: true, inclUpper: false };
      break;
    case "ceiling_or_floor":
      res = { lowerOffset: -10, upperOffset: 10, inclLower: false, inclUpper: false };
      break;
    case "up_from":
      res = { lowerOffset: threshold - 10, upperOffset: threshold, inclLower: true, inclUpper: false };
      break;
    case "down_from":
      res = { lowerOffset: threshold - 10, upperOffset: threshold, inclLower: false, inclUpper: true };
      break;
    case "up_from_or_down_from":
      res = { lowerOffset: threshold - 10, upperOffset: threshold, inclLower: true, inclUpper: true };
      break;
  }

  if (
    symmetric &&
    xSign === 0 &&
    (effectiveMode === "up_or_down" ||
      effectiveMode === "up" ||
      effectiveMode === "down" ||
      effectiveMode === "up_from_or_down_from" ||
      effectiveMode === "up_from" ||
      effectiveMode === "down_from")
  ) {
    res = {
      lowerOffset: -res.upperOffset,
      upperOffset: res.upperOffset,
      inclLower: res.inclUpper,
      inclUpper: res.inclUpper,
    };
  }
  return res;
}

export function unroundExact(
  reportedStr: string,
  mode: RoundworkMode = "up_or_down",
  options?: { threshold?: number; symmetric?: boolean },
): ExactRoundingBounds | null {
  const trimmed = reportedStr.trim();
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) return null;
  const neg = match[1] === "-";
  const intPart = match[2] ?? "0";
  const fracPart = match[3] ?? "";
  const digits = fracPart.length;
  const scaledDigits = BigInt(`${intPart}${fracPart}`);
  const xScaled = neg ? -scaledDigits : scaledDigits;
  const xSign: -1 | 0 | 1 = xScaled > 0n ? 1 : xScaled < 0n ? -1 : 0;

  const off = roundingOffsets(mode, xSign, options);
  const denom = 10n ** BigInt(digits + 1);
  const baseNum = xScaled * 10n;
  const lowerNum = baseNum + BigInt(off.lowerOffset);
  const upperNum = baseNum + BigInt(off.upperOffset);
  const scaleFloat = Number(denom);

  return {
    reported: trimmed,
    digits,
    denominator: denom,
    lowerNum,
    upperNum,
    inclLower: off.inclLower,
    inclUpper: off.inclUpper,
    lowerFloat: Number(lowerNum) / scaleFloat,
    upperFloat: Number(upperNum) / scaleFloat,
  };
}

function ceilDivBigInt(a: bigint, b: bigint): bigint {
  const q = a / b;
  const r = a % b;
  if (r === 0n) return q;
  return a > 0n ? q + 1n : q;
}

function floorDivBigInt(a: bigint, b: bigint): bigint {
  const q = a / b;
  const r = a % b;
  if (r === 0n) return q;
  return a < 0n ? q - 1n : q;
}

/** Exact BigInt integer-sum candidates `s` such that `s / nItems` rounds to `reportedStr` (fixes scrutiny issue #86). */
export function candidateIntegerSumsExact(
  reportedStr: string,
  nItems: number,
  mode: RoundworkMode = "up_or_down",
  options?: { threshold?: number; symmetric?: boolean },
): bigint[] {
  if (!Number.isInteger(nItems) || nItems <= 0) return [];
  const bounds = unroundExact(reportedStr, mode, options);
  if (!bounds) return [];
  const n = BigInt(nItems);
  const d = bounds.denominator;
  // Require: (inclLower ? s*d >= n*lowerNum : s*d > n*lowerNum)
  //      and (inclUpper ? s*d <= n*upperNum : s*d < n*upperNum)
  const lowTarget = n * bounds.lowerNum;
  const highTarget = n * bounds.upperNum;

  const sMin = bounds.inclLower ? ceilDivBigInt(lowTarget, d) : floorDivBigInt(lowTarget, d) + 1n;
  const sMax = bounds.inclUpper ? floorDivBigInt(highTarget, d) : ceilDivBigInt(highTarget, d) - 1n;
  if (sMax < sMin) return [];

  const out: bigint[] = [];
  const limit = 10_000n;
  for (let s = sMin; s <= sMax && BigInt(out.length) < limit; s += 1n) {
    out.push(s);
  }
  return out;
}

// ============================================================================
// 6. papermill-forensics-postmortem: Zero-GPU Adobe XMP Provenance Extractor
//    Credit: cipher982/papermill-forensics-postmortem@f92fd28 (MIT, David Rose)
// ============================================================================

export interface XmpProvenanceRecord {
  artifactId: string;
  documentId: string | null;
  originalDocumentId: string | null;
  instanceId: string | null;
  creatorTool: string | null;
  historyActions: string[];
}

export interface XmpLineageAuditReport {
  records: XmpProvenanceRecord[];
  sharedLineageGroups: Array<{ lineageId: string; artifacts: string[] }>;
  diagnostics: MlMetaDiagnostic[];
}

function extractXmpField(raw: string, tagName: string): string | null {
  const attrRe = new RegExp(`${tagName}\\s*=\\s*["']([^"']+)["']`, "i");
  const attrMatch = attrRe.exec(raw);
  if (attrMatch && attrMatch[1]) return attrMatch[1].trim();
  const elemRe = new RegExp(`<${tagName}[^>]*>([^<]+)</${tagName}>`, "i");
  const elemMatch = elemRe.exec(raw);
  if (elemMatch && elemMatch[1]) return elemMatch[1].trim();
  return null;
}

export function extractXmpProvenance(artifactId: string, rawContent: string): XmpProvenanceRecord {
  const documentId = extractXmpField(rawContent, "xmpMM:DocumentID");
  const originalDocumentId = extractXmpField(rawContent, "xmpMM:OriginalDocumentID");
  const instanceId = extractXmpField(rawContent, "xmpMM:InstanceID");
  const creatorTool = extractXmpField(rawContent, "xmp:CreatorTool");
  const historyActions: string[] = [];
  const actRe = /stEvt:action\s*=\s*["']([^"']+)["']|<stEvt:action>([^<]+)<\/stEvt:action>/gi;
  for (const m of rawContent.matchAll(actRe)) {
    const val = (m[1] ?? m[2] ?? "").trim();
    if (val) historyActions.push(val);
  }
  return {
    artifactId,
    documentId,
    originalDocumentId,
    instanceId,
    creatorTool,
    historyActions,
  };
}

export function auditXmpProvenanceBatch(
  artifacts: Array<{ artifactId: string; paperId: string; rawContent: string }>,
): XmpLineageAuditReport {
  const records: XmpProvenanceRecord[] = [];
  const byLineage = new Map<string, Array<{ artifactId: string; paperId: string }>>();

  for (const a of artifacts) {
    const rec = extractXmpProvenance(a.artifactId, a.rawContent);
    records.push(rec);
    const lineage = rec.originalDocumentId ?? rec.documentId;
    if (lineage) {
      const list = byLineage.get(lineage);
      if (list) list.push({ artifactId: a.artifactId, paperId: a.paperId });
      else byLineage.set(lineage, [{ artifactId: a.artifactId, paperId: a.paperId }]);
    }
  }

  const sharedLineageGroups: Array<{ lineageId: string; artifacts: string[] }> = [];
  const diagnostics: MlMetaDiagnostic[] = [];

  for (const [lineageId, items] of byLineage.entries()) {
    const distinctPapers = new Set(items.map((x) => x.paperId));
    if (distinctPapers.size > 1) {
      const artifactNames = items.map((x) => `${x.paperId}:${x.artifactId}`);
      sharedLineageGroups.push({ lineageId, artifacts: artifactNames });
      diagnostics.push({
        source: "papermill-forensics-postmortem",
        severity: "error",
        checkType: "xmp_cross_paper_document_lineage",
        target: lineageId,
        message: `Shared Adobe XMP document lineage '${lineageId}' appears across ${distinctPapers.size} distinct papers (${artifactNames.join(", ")})`,
        details: { distinctPaperCount: distinctPapers.size, artifactCount: items.length },
      });
    }
  }

  return {
    records,
    sharedLineageGroups,
    diagnostics,
  };
}

// ============================================================================
// 7. hed-javascript: BIDS / HED Event-Annotation Syntax Validator
//    Credit: hed-standard/hed-javascript@e03e0af (MIT, Stanford University)
// ============================================================================

export interface HedValidationReport {
  valid: boolean;
  tagCount: number;
  diagnostics: MlMetaDiagnostic[];
}

const HED_INVALID_CHAR_RE = /[^A-Za-z0-9_/\-.,:+#() \t]/;

export function validateHedString(hedString: string, target = "HED"): HedValidationReport {
  const trimmed = hedString.trim();
  const diagnostics: MlMetaDiagnostic[] = [];
  if (!trimmed || trimmed === "n/a") {
    return { valid: true, tagCount: 0, diagnostics };
  }

  if (HED_INVALID_CHAR_RE.test(trimmed)) {
    diagnostics.push({
      source: "hed-javascript",
      severity: "error",
      checkType: "hed_invalid_character",
      target,
      message: `HED string contains invalid character(s) outside allowed HED tag syntax`,
    });
  }

  let depth = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth < 0) {
        diagnostics.push({
          source: "hed-javascript",
          severity: "error",
          checkType: "hed_unbalanced_parentheses",
          target,
          message: `Unmatched closing ')' at character ${i + 1} in HED string`,
        });
        break;
      }
    }
  }
  if (depth > 0) {
    diagnostics.push({
      source: "hed-javascript",
      severity: "error",
      checkType: "hed_unbalanced_parentheses",
      target,
      message: `Unclosed '(' (${depth} unclosed group(s)) in HED string`,
    });
  }

  if (/\(\s*\)/.test(trimmed)) {
    diagnostics.push({
      source: "hed-javascript",
      severity: "error",
      checkType: "hed_empty_group",
      target,
      message: "HED string contains empty parenthetical group '()'",
    });
  }

  if (/^,|\s*,\s*$|,\s*,/.test(trimmed)) {
    diagnostics.push({
      source: "hed-javascript",
      severity: "error",
      checkType: "hed_empty_tag",
      target,
      message: "HED string contains leading, trailing, or consecutive comma(s) producing an empty tag",
    });
  }

  const rawTags = trimmed
    .replace(/[()]/g, ",")
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t.length > 0);

  for (const tag of rawTags) {
    if (tag.startsWith("/") || tag.endsWith("/") || tag.includes("//")) {
      diagnostics.push({
        source: "hed-javascript",
        severity: "error",
        checkType: "hed_malformed_tag_path",
        target: tag,
        message: `HED tag '${tag}' has leading, trailing, or double slash`,
      });
    }
  }

  return {
    valid: diagnostics.length === 0,
    tagCount: rawTags.length,
    diagnostics,
  };
}
