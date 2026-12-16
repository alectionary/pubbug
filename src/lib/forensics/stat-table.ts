/**
 * Deterministic regression-table and inference-statistic auditor.
 *
 * Pure TypeScript special functions (incomplete beta & regularized gamma) power
 * exact p-value recomputation for t, F, chi-square, and z statistics, paired with
 * sign(B) == sign(t) checks, rounding-aware alpha=0.05 decision-flip detection,
 * and cross-outcome implied SE = |B / t| consistency checks.
 */

export interface ParsedStatCell {
  raw: string;
  value: number;
  stars: number;
  decimals: number;
}

export interface RegressionTableCell {
  rowLabel: string;
  outcome: string;
  df: number;
  bRaw: string;
  tRaw: string;
}

export type StatTableFindingKind =
  | "sign_mismatch"
  | "overstated_star"
  | "understated_star"
  | "star_on_coefficient"
  | "se_ratio_outlier";

export interface StatTableFinding {
  kind: StatTableFindingKind;
  classification: "defect" | "undetermined";
  rowLabel: string;
  outcome: string;
  bRaw: string;
  tRaw: string;
  recomputedP?: number | undefined;
  expectedStars?: number | undefined;
  printedStars?: number | undefined;
  alphaDecisionFlip?: boolean | undefined;
  impliedSe?: number | undefined;
  expectedSe?: number | undefined;
  seFoldDeviation?: number | undefined;
  predictedPValue?: number | undefined;
  matchesPredictedPValue?: boolean | undefined;
  detail: string;
}

export interface RegressionTableAuditReport {
  checkedPairs: number;
  validTPairs: number;
  signMismatches: number;
  overstatedStars: number;
  understatedStars: number;
  alphaDecisionFlips: number;
  seRatioOutliers: number;
  findings: StatTableFinding[];
}

export interface RegressionTableAuditOptions {
  /** Significance star thresholds for *, **, *** (default [0.05, 0.01, 0.001]). */
  starThresholds?: readonly [number, number, number] | undefined;
  /** Half-step rounding tolerance on |t| (default: derived from printed decimals, min 0.005). */
  tRoundingTol?: number | undefined;
  /** Fold-deviation threshold for cross-outcome implied SE = |B/t| outliers (default 1.75). */
  seRatioThreshold?: number | undefined;
  /** Minimum clean rows needed to establish a cross-outcome SE ratio baseline (default 3). */
  minBaselineRows?: number | undefined;
  /** Reference outcome name for cross-outcome SE ratio baseline (default: auto-selected). */
  referenceOutcome?: string | undefined;
}

const LANCZOS_COEFFS = [
  0.9999999999998099,
  676.5203681218851,
  -1259.1392167224028,
  771.3234287776531,
  -176.6150291621406,
  12.507343278686905,
  -0.13857109526572012,
  9.984369578019572e-6,
  1.5056327351493116e-7,
] as const;

function logGamma(z: number): number {
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm1 = z - 1;
  let x = LANCZOS_COEFFS[0];
  for (let i = 1; i < LANCZOS_COEFFS.length; i++) {
    const c = LANCZOS_COEFFS[i];
    if (c !== undefined) {
      x += c / (zm1 + i);
    }
  }
  const t = zm1 + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm1 + 0.5) * Math.log(t) - t + Math.log(x);
}

function betaContinuedFraction(a: number, b: number, x: number): number {
  const maxIter = 200;
  const eps = 3e-14;
  const fpMin = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpMin) d = fpMin;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return h;
}

/** Regularized incomplete beta function I_x(a, b). */
export function regularizedBeta(x: number, a: number, b: number): number {
  if (!(a > 0 && b > 0)) return Number.NaN;
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betaContinuedFraction(a, b, x)) / a;
  }
  return 1 - (bt * betaContinuedFraction(b, a, 1 - x)) / b;
}

/** Upper regularized gamma function Q(a, x) = Gamma(a, x) / Gamma(a). */
export function regularizedGammaQ(a: number, x: number): number {
  if (!(a > 0) || x < 0) return Number.NaN;
  if (x === 0) return 1;
  const eps = 3e-14;
  const fpMin = 1e-30;
  const maxIter = 200;
  const gln = logGamma(a);
  if (x < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= maxIter; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * eps) break;
    }
    const p = sum * Math.exp(-x + a * Math.log(x) - gln);
    return Math.max(0, Math.min(1, 1 - p));
  }
  let b = x + 1 - a;
  let c = 1 / fpMin;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= maxIter; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = b + an / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return Math.max(0, Math.min(1, Math.exp(-x + a * Math.log(x) - gln) * h));
}

/** Exact two-tailed p-value from Student's t statistic and degrees of freedom. */
export function pFromT(t: number, df: number): number {
  if (!Number.isFinite(t) || !(df > 0)) return Number.NaN;
  const x = df / (df + t * t);
  return Math.max(0, Math.min(1, regularizedBeta(x, df / 2, 0.5)));
}

/** Exact upper-tail p-value from F statistic and (df1, df2). */
export function pFromF(f: number, df1: number, df2: number): number {
  if (!Number.isFinite(f) || f < 0 || !(df1 > 0) || !(df2 > 0)) return Number.NaN;
  if (f === 0) return 1;
  const x = df2 / (df2 + df1 * f);
  return Math.max(0, Math.min(1, regularizedBeta(x, df2 / 2, df1 / 2)));
}

/** Exact upper-tail p-value from chi-square statistic and degrees of freedom. */
export function pFromChi2(chi2: number, df: number): number {
  if (!Number.isFinite(chi2) || chi2 < 0 || !(df > 0)) return Number.NaN;
  return regularizedGammaQ(df / 2, chi2 / 2);
}

/** Exact two-tailed p-value from standard normal z statistic. */
export function pFromZ(z: number): number {
  if (!Number.isFinite(z)) return Number.NaN;
  return regularizedGammaQ(0.5, (z * z) / 2);
}

/** Parses a printed regression table cell such as "−3.25**", "1.05*", or "0.006". */
export function parseStatCell(raw: string): ParsedStatCell | null {
  const normalized = raw
    .trim()
    .replaceAll("\u2212", "-")
    .replaceAll("\u2013", "-")
    .replaceAll("\u00b7", ".");
  const match = /^([+-]?\d+(?:\.\d+)?)(\*+)?$/.exec(normalized);
  if (!match) return null;
  const numStr = match[1];
  if (numStr === undefined) return null;
  const value = Number(numStr);
  if (!Number.isFinite(value)) return null;
  const dotIdx = numStr.indexOf(".");
  const decimals = dotIdx >= 0 ? numStr.length - dotIdx - 1 : 0;
  const stars = (match[2] ?? "").length;
  return { raw: raw.trim(), value, stars, decimals };
}

function starTierForP(p: number, thresholds: readonly [number, number, number]): number {
  if (p < thresholds[2]) return 3;
  if (p < thresholds[1]) return 2;
  if (p < thresholds[0]) return 1;
  return 0;
}

function medianOf(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const hi = sorted[mid];
  if (hi === undefined) return Number.NaN;
  if (sorted.length % 2 === 1) return hi;
  const lo = sorted[mid - 1];
  return lo === undefined ? hi : (lo + hi) / 2;
}

/**
 * Audits a table of regression (B, t) cells for:
 * 1. Impossible opposite signs between B and t (t = B / SE with SE > 0) and misplaced '*' on B.
 * 2. Rounding-aware t-to-p significance star mismatches and alpha=0.05 decision flips.
 * 3. Cross-outcome implied SE = |B / t| ratio outliers (including p-value-pasted-into-t detection).
 */
export function auditRegressionTable(
  entries: readonly RegressionTableCell[],
  opts: RegressionTableAuditOptions = {},
): RegressionTableAuditReport {
  const thresholds = opts.starThresholds ?? [0.05, 0.01, 0.001];
  const seRatioThreshold = opts.seRatioThreshold ?? 1.75;
  const minBaselineRows = opts.minBaselineRows ?? 3;

  const findings: StatTableFinding[] = [];
  let checkedPairs = 0;
  let validTPairs = 0;
  let signMismatches = 0;
  let overstatedStars = 0;
  let understatedStars = 0;
  let alphaDecisionFlips = 0;
  let seRatioOutliers = 0;

  interface ParsedEntry {
    cell: RegressionTableCell;
    b: ParsedStatCell;
    t: ParsedStatCell;
    cleanSign: boolean;
    impliedSe: number | null;
  }

  const parsedEntries: ParsedEntry[] = [];

  for (const cell of entries) {
    const b = parseStatCell(cell.bRaw);
    const t = parseStatCell(cell.tRaw);
    if (!b || !t) continue;
    checkedPairs += 1;

    const cleanSign = !(b.value * t.value < 0);
    const impliedSe =
      Math.abs(t.value) > 1e-9 && Math.abs(b.value) > 1e-9
        ? Math.abs(b.value / t.value)
        : null;
    parsedEntries.push({ cell, b, t, cleanSign, impliedSe });

    if (!cleanSign) {
      signMismatches += 1;
      const starHint =
        b.stars > 0 || t.stars > 0
          ? ` Trailing '*' on ${b.stars > 0 ? "B" : "t"} may indicate a dropped minus sign or misplaced star.`
          : "";
      findings.push({
        kind: "sign_mismatch",
        classification: "defect",
        rowLabel: cell.rowLabel,
        outcome: cell.outcome,
        bRaw: cell.bRaw,
        tRaw: cell.tRaw,
        detail: `Opposite signs for B (${cell.bRaw}) and t (${cell.tRaw}) are impossible because t = B / SE(B) with SE(B) > 0.${starHint}`,
      });
    } else if (b.stars > 0) {
      findings.push({
        kind: "star_on_coefficient",
        classification: "defect",
        rowLabel: cell.rowLabel,
        outcome: cell.outcome,
        bRaw: cell.bRaw,
        tRaw: cell.tRaw,
        detail: `Significance asterisk appears on coefficient B (${cell.bRaw}) rather than on t (${cell.tRaw}).`,
      });
    }

    if (cell.df > 0) {
      validTPairs += 1;
      const tol = opts.tRoundingTol ?? Math.max(0.005, 0.5 * 10 ** -t.decimals);
      const absT = Math.abs(t.value);
      const pExact = pFromT(absT, cell.df);
      const pLo = pFromT(absT + tol, cell.df);
      const pHi = pFromT(Math.max(0, absT - tol), cell.df);
      const maxValidStars = starTierForP(pLo, thresholds);
      const minValidStars = starTierForP(pHi, thresholds);
      const expectedStars = starTierForP(pExact, thresholds);

      if (t.stars > maxValidStars) {
        overstatedStars += 1;
        const alphaFlip = t.stars >= 1 && maxValidStars === 0;
        if (alphaFlip) alphaDecisionFlips += 1;
        findings.push({
          kind: "overstated_star",
          classification: "defect",
          rowLabel: cell.rowLabel,
          outcome: cell.outcome,
          bRaw: cell.bRaw,
          tRaw: cell.tRaw,
          recomputedP: pExact,
          expectedStars,
          printedStars: t.stars,
          alphaDecisionFlip: alphaFlip,
          detail: `Printed ${t.stars} star(s) on t = ${cell.tRaw} (df = ${cell.df}) overstates significance: exact two-tailed p = ${pExact.toFixed(4)} (max valid stars within rounding: ${maxValidStars}).${alphaFlip ? " Alpha = 0.05 decision flip." : ""}`,
        });
      } else if (t.stars < minValidStars) {
        understatedStars += 1;
        const alphaFlip = t.stars === 0 && minValidStars >= 1;
        if (alphaFlip) alphaDecisionFlips += 1;
        findings.push({
          kind: "understated_star",
          classification: "defect",
          rowLabel: cell.rowLabel,
          outcome: cell.outcome,
          bRaw: cell.bRaw,
          tRaw: cell.tRaw,
          recomputedP: pExact,
          expectedStars,
          printedStars: t.stars,
          alphaDecisionFlip: alphaFlip,
          detail: `Printed ${t.stars} star(s) on t = ${cell.tRaw} (df = ${cell.df}) understates significance: exact two-tailed p = ${pExact.toFixed(4)} (expected ${expectedStars} star(s)).${alphaFlip ? " Cautious alpha = 0.05 decision flip." : ""}`,
        });
      }
    }
  }

  // Cross-outcome implied SE = |B / t| ratio check across rows sharing outcomes
  const byRow = new Map<string, Map<string, ParsedEntry>>();
  const outcomeCounts = new Map<string, number>();
  for (const pe of parsedEntries) {
    let rowMap = byRow.get(pe.cell.rowLabel);
    if (!rowMap) {
      rowMap = new Map<string, ParsedEntry>();
      byRow.set(pe.cell.rowLabel, rowMap);
    }
    rowMap.set(pe.cell.outcome, pe);
    if (pe.cleanSign && pe.impliedSe !== null && Math.abs(pe.t.value) >= 0.25) {
      outcomeCounts.set(pe.cell.outcome, (outcomeCounts.get(pe.cell.outcome) ?? 0) + 1);
    }
  }

  const refOutcome =
    opts.referenceOutcome ??
    [...outcomeCounts.entries()].toSorted((a, b) => b[1] - a[1])[0]?.[0];

  if (refOutcome !== undefined && outcomeCounts.size >= 2) {
    const ratioSamples = new Map<string, number[]>();
    for (const rowMap of byRow.values()) {
      const ref = rowMap.get(refOutcome);
      if (!ref || !ref.cleanSign || ref.impliedSe === null || Math.abs(ref.t.value) < 0.25) {
        continue;
      }
      for (const [outcome, pe] of rowMap.entries()) {
        if (outcome === refOutcome || !pe.cleanSign || pe.impliedSe === null) continue;
        if (Math.abs(pe.t.value) < 0.25) continue;
        const ratio = pe.impliedSe / ref.impliedSe;
        const list = ratioSamples.get(outcome);
        if (list) list.push(ratio);
        else ratioSamples.set(outcome, [ratio]);
      }
    }

    const medianRatios = new Map<string, number>();
    for (const [outcome, samples] of ratioSamples.entries()) {
      if (samples.length >= minBaselineRows) {
        medianRatios.set(outcome, medianOf(samples));
      }
    }

    for (const rowMap of byRow.values()) {
      const ref = rowMap.get(refOutcome);
      if (!ref || !ref.cleanSign || ref.impliedSe === null) continue;
      for (const [outcome, pe] of rowMap.entries()) {
        if (outcome === refOutcome || pe.impliedSe === null) continue;
        const expectedRatio = medianRatios.get(outcome);
        if (expectedRatio === undefined || !Number.isFinite(expectedRatio)) continue;
        const expectedSe = ref.impliedSe * expectedRatio;
        const foldDev = Math.max(pe.impliedSe / expectedSe, expectedSe / pe.impliedSe);
        if (foldDev >= seRatioThreshold) {
          seRatioOutliers += 1;
          const predictedT = pe.b.value / expectedSe;
          const predictedP = pe.cell.df > 0 ? pFromT(predictedT, pe.cell.df) : Number.NaN;
          const matchesP =
            Number.isFinite(predictedP) &&
            pe.t.value >= 0 &&
            pe.t.value <= 1 &&
            Math.abs(pe.t.value - predictedP) <= 0.05;
          findings.push({
            kind: "se_ratio_outlier",
            classification: "undetermined",
            rowLabel: pe.cell.rowLabel,
            outcome,
            bRaw: pe.cell.bRaw,
            tRaw: pe.cell.tRaw,
            impliedSe: pe.impliedSe,
            expectedSe,
            seFoldDeviation: foldDev,
            predictedPValue: Number.isFinite(predictedP) ? predictedP : undefined,
            matchesPredictedPValue: matchesP,
            detail: `Implied SE = |B/t| (${pe.impliedSe.toFixed(3)}) deviates ${foldDev.toFixed(2)}× from cross-outcome baseline (${expectedSe.toFixed(3)} relative to "${refOutcome}").${matchesP ? ` Printed t (${pe.cell.tRaw}) closely matches predicted two-tailed p = ${predictedP.toFixed(3)}, suggesting a p-value may have been pasted into the t column.` : ""}`,
          });
        }
      }
    }
  }

  return {
    checkedPairs,
    validTPairs,
    signMismatches,
    overstatedStars,
    understatedStars,
    alphaDecisionFlips,
    seRatioOutliers,
    findings,
  };
}
