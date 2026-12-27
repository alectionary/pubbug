/**
 * Deterministic regression-table and inference-statistic auditor.
 *
 * Pure TypeScript special functions (incomplete beta & regularized gamma) power
 * exact p-value recomputation for t, F, chi-square, and z statistics, paired with
 * sign(B) == sign(t) checks, rounding-aware alpha=0.05 decision-flip detection,
 * and cross-outcome implied SE = |B / t| consistency checks.
 */

import type { AdvancedFinding } from "./advanced";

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
  /**
   * False when df was not reported and is only estimated from the sample size
   * (df = N − 2). Star verdicts are then definitive only if they hold for every
   * plausible df. Omitted/undefined means df is known (default).
   */
  dfKnown?: boolean | undefined;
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
  // df → ∞ is the standard normal limit.
  if (df === Number.POSITIVE_INFINITY) return pFromZ(t);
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

/** Smallest degrees of freedom treated as plausible for a t statistic when df is unreported. */
const MIN_PLAUSIBLE_DF = 1;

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
      const dfKnown = cell.dfKnown !== false;
      if (dfKnown) {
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
      } else {
        // df not reported: the sample-size estimate df = N − 2 assumes a
        // single-predictor model, so a star verdict is definitive only if it
        // holds for every plausible df. Two-tailed t p-values decrease as df
        // grows, so the smallest attainable p is the normal limit (df → ∞)
        // and the largest is at the smallest plausible df (df = 1).
        const pMinReachable = pFromT(absT + tol, Number.POSITIVE_INFINITY);
        const pMaxReachable = pFromT(Math.max(0, absT - tol), MIN_PLAUSIBLE_DF);
        const maxStarsAnyDf = starTierForP(pMinReachable, thresholds);
        const minStarsAnyDf = starTierForP(pMaxReachable, thresholds);
        const pNormal = pFromT(absT, Number.POSITIVE_INFINITY);
        const pSmallDf = pFromT(absT, MIN_PLAUSIBLE_DF);

        if (t.stars > maxStarsAnyDf) {
          overstatedStars += 1;
          const alphaFlip = t.stars >= 1 && maxStarsAnyDf === 0;
          if (alphaFlip) alphaDecisionFlips += 1;
          findings.push({
            kind: "overstated_star",
            classification: "defect",
            rowLabel: cell.rowLabel,
            outcome: cell.outcome,
            bRaw: cell.bRaw,
            tRaw: cell.tRaw,
            recomputedP: pNormal,
            expectedStars: maxStarsAnyDf,
            printedStars: t.stars,
            alphaDecisionFlip: alphaFlip,
            detail: `Printed ${t.stars} star(s) on t = ${cell.tRaw} overstates significance for any df: df is not reported, and even at df → ∞ the two-tailed p = ${pNormal.toFixed(4)} (max valid stars at any df, within rounding: ${maxStarsAnyDf}).${alphaFlip ? " Alpha = 0.05 decision flip." : ""}`,
          });
        } else if (t.stars < minStarsAnyDf) {
          understatedStars += 1;
          const alphaFlip = t.stars === 0 && minStarsAnyDf >= 1;
          if (alphaFlip) alphaDecisionFlips += 1;
          findings.push({
            kind: "understated_star",
            classification: "defect",
            rowLabel: cell.rowLabel,
            outcome: cell.outcome,
            bRaw: cell.bRaw,
            tRaw: cell.tRaw,
            recomputedP: pSmallDf,
            expectedStars: minStarsAnyDf,
            printedStars: t.stars,
            alphaDecisionFlip: alphaFlip,
            detail: `Printed ${t.stars} star(s) on t = ${cell.tRaw} understates significance for any df: df is not reported, and even at df = ${MIN_PLAUSIBLE_DF} the two-tailed p = ${pSmallDf.toFixed(4)} (at least ${minStarsAnyDf} star(s) at any df).${alphaFlip ? " Cautious alpha = 0.05 decision flip." : ""}`,
          });
        } else {
          const pAssumed = pFromT(absT, cell.df);
          const assumedLo = starTierForP(pFromT(absT + tol, cell.df), thresholds);
          const assumedHi = starTierForP(pFromT(Math.max(0, absT - tol), cell.df), thresholds);
          if (t.stars > assumedLo || t.stars < assumedHi) {
            findings.push({
              kind: t.stars > assumedLo ? "overstated_star" : "understated_star",
              classification: "undetermined",
              rowLabel: cell.rowLabel,
              outcome: cell.outcome,
              bRaw: cell.bRaw,
              tRaw: cell.tRaw,
              recomputedP: pAssumed,
              expectedStars: starTierForP(pAssumed, thresholds),
              printedStars: t.stars,
              alphaDecisionFlip: false,
              detail: `Printed ${t.stars} star(s) on t = ${cell.tRaw} disagrees with the stars implied by two-tailed p = ${pAssumed.toFixed(4)} at the sample-size estimate df = ${cell.df}, but df is not reported and the star verdict depends on df (two-tailed p ranges from ${pNormal.toFixed(4)} at df → ∞ to ${pSmallDf.toFixed(4)} at df = ${MIN_PLAUSIBLE_DF}). Undetermined until df is known.`,
            });
          }
        }
      }
    }
  }

  // Cross-outcome implied SE = |B / t| ratio check across rows sharing outcomes
  const byRow = new Map<string, Map<string, ParsedEntry>>();
  const outcomeStats = new Map<string, { clean: number; signBad: number }>();
  for (const pe of parsedEntries) {
    let rowMap = byRow.get(pe.cell.rowLabel);
    if (!rowMap) {
      rowMap = new Map<string, ParsedEntry>();
      byRow.set(pe.cell.rowLabel, rowMap);
    }
    rowMap.set(pe.cell.outcome, pe);
    const stat = outcomeStats.get(pe.cell.outcome) ?? { clean: 0, signBad: 0 };
    if (!pe.cleanSign) {
      stat.signBad += 1;
    } else if (pe.impliedSe !== null && Math.abs(pe.t.value) >= 0.25) {
      stat.clean += 1;
    }
    outcomeStats.set(pe.cell.outcome, stat);
  }

  const refOutcome =
    opts.referenceOutcome ??
    [...outcomeStats.entries()]
      .filter(([, st]) => st.clean >= minBaselineRows)
      .toSorted((a, b) => a[1].signBad - b[1].signBad || b[1].clean - a[1].clean)[0]?.[0];

  if (refOutcome !== undefined && outcomeStats.size >= 2) {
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
          // A "p-value pasted into t" claim needs a known df; with df estimated
          // from N the predicted p can move by more than the matching tolerance.
          const predictedP =
            pe.cell.df > 0 && pe.cell.dfKnown !== false
              ? pFromT(predictedT, pe.cell.df)
              : Number.NaN;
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

function splitTableCells(line: string): string[] {
  if (line.includes("\t")) {
    return line
      .replace(/\r$/, "")
      .split("\t")
      .map((c) => c.trim());
  }
  const trimmed = line.trim();
  if (trimmed.includes("|")) {
    return trimmed
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim());
  }
  return [];
}

function isMarkdownDividerRow(cells: readonly string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function isBCellHeader(raw: string): boolean {
  return /^(?:b|β|beta|coef\.?|estimate)$/i.test(raw.trim());
}

function isTCellHeader(raw: string): boolean {
  return /^t(?:\s*-?\s*(?:stat|val(?:ue)?)?)?$/i.test(raw.trim());
}

function isNonStatSingleLetterHeader(raw: string): boolean {
  const trimmed = raw.trim();
  return /^[a-z]$/i.test(trimmed) && !/^[btpzfrnkds]$/i.test(trimmed);
}

function hasRegressionAuxHeader(cells: readonly string[]): boolean {
  return cells.some(
    (c) =>
      /^(?:se|s\.?e\.?|std\.?\s*err(?:or)?|p|p[- ]?value|sig\.?|ci|llci|ulci|df|wald|or|hr|irr|β|beta|coef\.?|estimate|t\s*-?\s*(?:stat|val(?:ue)?))$/i.test(
        c.trim(),
      ) || /\b9[059]%\s*(?:boot\w*\s*)?ci\b|\bconfidence\s+interval\b/i.test(c),
  );
}

function extractDfFromHeaderContext(context: string): { df: number; known: boolean } {
  const dfMatch = /(?<![/\\])\bdf\s*=\s*(\d{1,6})(?!\.\d)\b/i.exec(context);
  if (dfMatch?.[1]) {
    const v = Number(dfMatch[1]);
    if (Number.isFinite(v) && v >= 1) return { df: v, known: true };
  }
  const nMatches = [...context.matchAll(/\bN\s*=\s*(\d{2,6})\b/gi)];
  const firstN = nMatches[0]?.[1];
  if (firstN) {
    const v = Number(firstN);
    if (Number.isFinite(v) && v >= 10)
      return { df: Math.max(5, v - 2), known: false };
  }
  return { df: 0, known: false };
}

/**
 * Scans plain-text, TSV, or Markdown tables inside an academic paper excerpt for
 * regression tables with `(B, t)` column pairs and runs `auditRegressionTable`.
 * Emits `AdvancedFinding` entries for `runDeterministicAudit`.
 */
export function scanRegressionTables(text: string): {
  tablesParsed: number;
  findings: AdvancedFinding[];
} {
  if (!text || text.length < 20) {
    return { tablesParsed: 0, findings: [] };
  }
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const findings: AdvancedFinding[] = [];
  let tablesParsed = 0;

  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i] ?? "";
    const cells = splitTableCells(rawLine);
    const btPairs: Array<{ bIdx: number; tIdx: number }> = [];
    for (let c = 0; c + 1 < cells.length; c++) {
      const a = cells[c];
      const b = cells[c + 1];
      if (a !== undefined && b !== undefined && isBCellHeader(a) && isTCellHeader(b)) {
        btPairs.push({ bIdx: c, tIdx: c + 1 });
        c += 1;
      }
    }

    if (btPairs.length === 0) {
      i += 1;
      continue;
    }

    // Guard against non-regression tables whose single-letter columns happen to place
    // bare "b" next to "t" (e.g., Coble fluorescence peaks: Sample | b | t | a | m | c).
    const allBareSingleLetterBT = btPairs.every(
      (p) =>
        /^b$/i.test((cells[p.bIdx] ?? "").trim()) &&
        /^t$/i.test((cells[p.tIdx] ?? "").trim()),
    );
    if (allBareSingleLetterBT && !hasRegressionAuxHeader(cells)) {
      const nonStatSingleLetters = cells.filter((c) => isNonStatSingleLetterHeader(c)).length;
      const hasNumericHeaderCell = cells.some((c) => parseStatCell(c) !== null);
      if (nonStatSingleLetters >= 2 || (nonStatSingleLetters >= 1 && hasNumericHeaderCell)) {
        i += 1;
        continue;
      }
    }

    // Gather up to 4 preceding lines for table title / sample-size context and outcome labels
    const prevLines = lines.slice(Math.max(0, i - 4), i);
    const headerContext = [...prevLines, rawLine].join(" ");
    const { df: defaultDf, known: defaultDfKnown } = extractDfFromHeaderContext(headerContext);
    const prevRowCells = i > 0 ? splitTableCells(lines[i - 1] ?? "") : [];

    const regCells: RegressionTableCell[] = [];
    let j = i + 1;
    let bodyRows = 0;
    while (j < lines.length) {
      const rowLine = lines[j] ?? "";
      if (!rowLine.trim()) break;
      const rowCells = splitTableCells(rowLine);
      if (rowCells.length < 3) break;
      if (isMarkdownDividerRow(rowCells)) {
        j += 1;
        continue;
      }
      const nonEmptyRowCells = rowCells.filter(Boolean);
      const hasSubHeaderKw =
        nonEmptyRowCells.length >= 3 &&
        nonEmptyRowCells.filter((c) => parseStatCell(c) !== null).length === 0 &&
        nonEmptyRowCells.filter((c) =>
          /^(?:effect|predictor|variable|b|β|beta|se|s\.?e\.?|t|p|p[- ]?value|llci|ulci|95%\s*ci|or|wald)$/i.test(
            c,
          ),
        ).length >= 2;
      if (hasSubHeaderKw) break;
      const offset = rowCells.length - cells.length;
      const rowLabel = rowCells[0]?.trim() || rowCells[1]?.trim() || `Row ${bodyRows + 1}`;
      const isInterceptRow =
        /^\(?(?:intercept|constant)\)?$/i.test(rowCells[0]?.trim() ?? "") ||
        /^\(?(?:intercept|constant)\)?$/i.test(rowCells[1]?.trim() ?? "");
      let rowHadPair = false;
      for (let pi = 0; pi < btPairs.length; pi++) {
        const pair = btPairs[pi];
        if (!pair) continue;
        const bPos = pair.bIdx + (offset > 0 ? offset : 0);
        const tPos = pair.tIdx + (offset > 0 ? offset : 0);
        const bRaw = rowCells[bPos];
        const tRaw = rowCells[tPos];
        if (!bRaw || !tRaw) continue;
        if (!parseStatCell(bRaw) || !parseStatCell(tRaw)) continue;
        if (
          isInterceptRow &&
          /^(?:β|beta)$/i.test(cells[pair.bIdx] ?? "") &&
          cells.some((h, idx) => idx < pair.bIdx && /^b$/i.test(h))
        ) {
          continue;
        }
        const outcomeLabel =
          prevRowCells[pair.bIdx] || prevRowCells[pi + 1] || `Outcome ${pi + 1}`;
        regCells.push({
          rowLabel,
          outcome: outcomeLabel,
          df: defaultDf,
          dfKnown: defaultDfKnown,
          bRaw,
          tRaw,
        });
        rowHadPair = true;
      }
      if (rowHadPair) bodyRows += 1;
      j += 1;
    }

    if (regCells.length >= 2) {
      tablesParsed += 1;
      const parsedForGuards = regCells
        .map((c) => ({ b: parseStatCell(c.bRaw), t: parseStatCell(c.tRaw) }))
        .filter((x): x is { b: ParsedStatCell; t: ParsedStatCell } => Boolean(x.b && x.t));
      const hasAnyStarsOnT = parsedForGuards.some((x) => x.t.stars > 0);
      const hasAnyStarsOnB = parsedForGuards.some((x) => x.b.stars > 0);
      const hasExplicitPCol = cells.some((h) =>
        /^(?:p|p[- ]?value|sig\.?|ci|llci|ulci)$/i.test(h) ||
        /\b9[059]%\s*(?:boot\w*\s*)?ci\b|\bconfidence\s+interval\b/i.test(h),
      );
      const hasNegativeT = parsedForGuards.some((x) => x.t.value < 0);
      const negBWithPosTCount = parsedForGuards.filter(
        (x) => x.b.value < 0 && x.t.value > 0,
      ).length;
      const isUnsignedAbsTTable = !hasNegativeT && negBWithPosTCount >= 2;
      const report = auditRegressionTable(regCells);
      for (let fi = 0; fi < report.findings.length; fi++) {
        const f = report.findings[fi];
        if (!f) continue;
        const include =
          !(f.classification === "undetermined" && f.kind !== "se_ratio_outlier") &&
          ((f.kind === "sign_mismatch" && !isUnsignedAbsTTable) ||
          f.kind === "overstated_star" ||
          (f.kind === "understated_star" &&
            f.alphaDecisionFlip === true &&
            (hasAnyStarsOnT || (!hasExplicitPCol && !hasAnyStarsOnB))) ||
          (f.kind === "se_ratio_outlier" && f.matchesPredictedPValue === true));
        if (!include) continue;

        const severity: AdvancedFinding["severity"] =
          f.kind === "sign_mismatch" || (f.kind === "overstated_star" && f.alphaDecisionFlip)
            ? "HIGH"
            : "MEDIUM";

        findings.push({
          id: `regtab-${tablesParsed}-${fi + 1}`,
          detector: "regression_table",
          label:
            f.kind === "sign_mismatch"
              ? `Regression table sign mismatch (${f.rowLabel})`
              : f.kind === "overstated_star"
                ? `Regression table overstated significance star (${f.rowLabel})`
                : f.kind === "understated_star"
                  ? `Regression table understated significance star (${f.rowLabel})`
                  : `Regression table implied SE outlier (${f.rowLabel})`,
          severity,
          excerpt: `${f.rowLabel} · ${f.outcome}: B = ${f.bRaw}, t = ${f.tRaw}`,
          reported: `B = ${f.bRaw}, t = ${f.tRaw}`,
          computed:
            f.recomputedP !== undefined
              ? `two-tailed p = ${f.recomputedP.toFixed(4)} (${f.expectedStars ?? 0} star(s))`
              : f.predictedPValue !== undefined
                ? `expected SE = ${f.expectedSe?.toFixed(3) ?? "?"}, predicted p = ${f.predictedPValue.toFixed(3)}`
                : "same sign required for B and t",
          explanation: f.detail,
          assumption:
            "Assumes standard OLS / linear regression where t = B / SE(B) with SE(B) > 0 and two-tailed significance thresholds (* p < 0.05, ** p < 0.01, *** p < 0.001). Check for typesetting minus-sign drops or non-standard star keys.",
        });
      }
    }

    i = Math.max(i + 1, j);
  }

  const logisticFindings = scanLogisticRegressionTables(text);
  const oneSampleFindings = scanOneSampleTTables(text);
  const nestedLlFindings = scanNestedLogLikelihoodTables(text);
  return {
    tablesParsed,
    findings: [
      ...findings,
      ...logisticFindings,
      ...oneSampleFindings,
      ...nestedLlFindings,
    ],
  };
}

function scanLogisticRegressionTables(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = text.replace(/\r\n/g, "\n").split("\n");

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i] ?? "";
    if (!rawLine.includes("\t")) continue;
    const hdr = rawLine.split("\t").map((c) => c.trim());
    if (hdr.length < 3) continue;

    const bCols: number[] = [];
    for (let c = 0; c < hdr.length; c++) {
      if (/^(?:b|β|beta|coef(?:ficient)?|estimate|log[- ]?odds)$/i.test(hdr[c] ?? "")) {
        bCols.push(c);
      }
    }
    const seCol = hdr.findIndex((h) => /^(?:s\.?e\.?|std\.?\s*err(?:or)?)$/i.test(h));
    const waldCol = hdr.findIndex((h) => /^wald(?:\s*(?:χ²|χ2|chi2|stat(?:istic)?|test))?$/i.test(h));
    const orCol = hdr.findIndex((h) => /^(?:or|aor|exp\s*\(\s*[bβ]\s*\)|odds\s+ratio)$/i.test(h));
    const pCol = hdr.findIndex((h) => /^(?:p|p[- ]?value|sig\.?)$/i.test(h));
    const dfCol = hdr.findIndex((h) => /^d\.?f\.?$/i.test(h));

    if (bCols.length === 0) continue;
    if (orCol === -1 && (waldCol === -1 || seCol === -1)) continue;

    const anchorCol = orCol >= 0 ? orCol : waldCol;
    const nearestPriorB = bCols.findLast((c) => c < anchorCol);
    const bCol = nearestPriorB ?? bCols[0] ?? -1;
    if (bCol === -1) continue;

    const ctx = lines.slice(Math.max(0, i - 5), i + 1).join(" ");
    if (/\b(?:standardized|std\.?\s*beta|per\s+(?:sd|\d+\s+units?)|unadjusted.*adjusted|crude.*adjusted)\b/i.test(ctx)) {
      continue;
    }

    const parsedRows: Array<{
      label: string;
      b: ParsedStatCell;
      se: ParsedStatCell | null;
      wald: ParsedStatCell | null;
      or: ParsedStatCell | null;
      p: ParsedStatCell | null;
      dfVal: number | null;
      line: string;
    }> = [];

    for (let r = i + 1; r < Math.min(lines.length, i + 60); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = rowLine.split("\t").map((c) => c.trim());
      if (cells.length !== hdr.length) continue;
      const firstCell = cells[0] ?? "";
      if (
        /^(?:panel\s+[a-z]\b|conditional\s+indirect|indirect\s+effects?\b|direct\s+effects?\b|total\s+effects?\b|index\s+of\s+moderated|bootstrap\s+9[059]%|robustness|diagnostics|model\s+(?:fit|summary|statistics)|goodness[- ]of[- ]fit|mcfadden|nagelkerke|cox\s*(?:&|and)\s*snell|pseudo[- ]?r|hosmer|auc\b|roc\b|brier|aic\b|bic\b|log[- ]?likelihood|observations?\b|sample\s+size|n\s*=)/i.test(
          firstCell,
        )
      ) {
        break;
      }
      const b = parseStatCell(cells[bCol] ?? "");
      if (!b) {
        const hdrKeywordCells = cells.filter((c) =>
          /^(?:coefficient|estimate|se|s\.?e\.?|or|aor|p[- ]?value|sig\.?|significant\??|wald|95%\s*ci|llci|ulci)$/i.test(
            c,
          ),
        ).length;
        if (hdrKeywordCells >= 2) break;
        continue;
      }
      if (Math.abs(b.value) > 25) continue;
      const se = seCol >= 0 ? parseStatCell(cells[seCol] ?? "") : null;
      const wald = waldCol >= 0 ? parseStatCell(cells[waldCol] ?? "") : null;
      const or = orCol >= 0 ? parseStatCell(cells[orCol] ?? "") : null;
      const p = pCol >= 0 ? parseStatCell(cells[pCol] ?? "") : null;
      const dfCell = dfCol >= 0 ? parseStatCell(cells[dfCol] ?? "") : null;
      parsedRows.push({
        label: cells[0] || `Row ${r - i}`,
        b,
        se,
        wald,
        or,
        p,
        dfVal: dfCell ? dfCell.value : null,
        line: rowLine,
      });
    }

    if (parsedRows.length < 2) continue;

    if (orCol >= 0) {
      const orRows = parsedRows.filter((x) => x.or !== null && x.or.value > 0);
      if (orRows.length >= 2) {
        let coherent = 0;
        const badOr: Array<{ row: (typeof orRows)[number]; expLo: number; expHi: number; expMid: number }> = [];
        for (const row of orRows) {
          const bHalf = 0.5 * 10 ** -row.b.decimals;
          const orHalf = 0.5 * 10 ** -(row.or?.decimals ?? 2);
          const expLo = Math.exp(row.b.value - bHalf);
          const expHi = Math.exp(row.b.value + bHalf);
          const expMid = Math.exp(row.b.value);
          const rep = row.or?.value ?? 0;
          if (rep + orHalf >= expLo * 0.96 - 0.02 && rep - orHalf <= expHi * 1.04 + 0.02) {
            coherent++;
          } else {
            badOr.push({ row, expLo, expHi, expMid });
          }
        }
        const scaleFactors = orRows
          .filter((x) => Math.abs(x.b.value) >= 0.02 && (x.or?.value ?? 0) > 0)
          .map((x) => Math.log(x.or?.value ?? 1) / x.b.value);
        const uniformScale =
          coherent === 0 &&
          scaleFactors.length >= 2 &&
          Math.max(...scaleFactors) - Math.min(...scaleFactors) < 0.05 * Math.max(1, Math.abs(scaleFactors[0] ?? 1));

        if (!uniformScale && (coherent >= 1 || badOr.length >= 2)) {
          for (const { row, expMid } of badOr) {
            const key = `log-or:${row.label}:${row.b.value}:${row.or?.value}`;
            if (!seen.has(key)) {
              seen.add(key);
              findings.push({
                id: `logistic-or-${findings.length + 1}`,
                detector: "logistic_table",
                label: `Logistic regression Exp(B)/OR contradicts exp(β) (${row.label})`,
                severity: "CRITICAL",
                excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                reported: `β = ${row.b.value}, OR = ${row.or?.value}`,
                computed: `exp(β) = ${expMid.toFixed(3)}`,
                explanation: `In logistic regression, OR = Exp(β). Exponentiating β = ${row.b.value} gives ${expMid.toFixed(3)}, contradicting reported OR = ${row.or?.value}.`,
                assumption: "Applies when β and OR/Exp(B) come from the same logistic model on the same predictor unit.",
              });
            }
          }
        }
      }
    }

    if (waldCol >= 0 && seCol >= 0) {
      const wRows = parsedRows.filter((x) => x.wald !== null && x.se !== null && x.se.value > 0);
      if (wRows.length >= 2) {
        let zCount = 0;
        let chi2Count = 0;
        let signedNegZMatch = false;
        for (const row of wRows) {
          const signedZ = row.b.value / (row.se?.value ?? 1);
          const z = Math.abs(signedZ);
          const w = row.wald?.value ?? 0;
          if (
            Math.abs(w - signedZ) <= Math.max(0.15, 0.1 * z) ||
            Math.abs(Math.abs(w) - z) <= Math.max(0.15, 0.1 * z)
          ) {
            zCount++;
            if (w < -0.1) signedNegZMatch = true;
          }
          if (w >= 0 && Math.abs(w - z * z) <= Math.max(0.25, 0.1 * z * z)) chi2Count++;
        }
        const isLinearZCol =
          signedNegZMatch || (zCount > chi2Count && zCount >= Math.ceil(wRows.length * 0.6));

        if (!isLinearZCol) {
          for (const row of wRows) {
            if (row.dfVal !== null && row.dfVal !== 1) continue;
            const se = row.se as ParsedStatCell;
            const wald = row.wald as ParsedStatCell;
            const bHalf = 0.5 * 10 ** -row.b.decimals;
            const seHalf = 0.5 * 10 ** -se.decimals;
            const wHalf = 0.5 * 10 ** -wald.decimals;
            const seLo = Math.max(1e-6, se.value - seHalf);
            const seHi = se.value + seHalf;
            const absBLo = Math.max(0, Math.abs(row.b.value) - bHalf);
            const absBHi = Math.abs(row.b.value) + bHalf;
            const wLo = (absBLo / seHi) ** 2;
            const wHi = (absBHi / seLo) ** 2;
            const wMid = (row.b.value / se.value) ** 2;
            if (wald.value + wHalf < wLo * 0.9 - 0.25 || wald.value - wHalf > wHi * 1.1 + 0.25) {
              const key = `log-wald:${row.label}:${row.b.value}:${se.value}:${wald.value}`;
              if (!seen.has(key)) {
                seen.add(key);
                findings.push({
                  id: `logistic-wald-${findings.length + 1}`,
                  detector: "logistic_table",
                  label: `Logistic Wald χ² contradicts (β / SE)² (${row.label})`,
                  severity: "HIGH",
                  excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                  reported: `β = ${row.b.value}, SE = ${se.value}, Wald = ${wald.value}`,
                  computed: `(β / SE)² = ${wMid.toFixed(3)}`,
                  explanation: `For a 1-df predictor, Wald χ² = (β / SE)². From β = ${row.b.value} and SE = ${se.value}, (β / SE)² = ${wMid.toFixed(3)}, contradicting reported Wald = ${wald.value}.`,
                  assumption: "Applies to single-df Wald χ² columns (not linear Wald z = β/SE).",
                });
              }
            }

            if (row.p !== null && wald.value >= 0) {
              const pCalc = pFromChi2(wald.value, 1);
              const pRep = row.p.value;
              if ((pRep < 0.01 && pCalc > 0.08) || (pRep > 0.2 && pCalc < 0.005)) {
                const key = `log-wald-p:${row.label}:${wald.value}:${pRep}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  findings.push({
                    id: `logistic-wald-p-${findings.length + 1}`,
                    detector: "logistic_table",
                    label: `Logistic Wald χ² contradicts reported p-value (${row.label})`,
                    severity: "HIGH",
                    excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
                    reported: `Wald χ²(1) = ${wald.value}, p = ${pRep}`,
                    computed: `p(χ²₁ = ${wald.value}) = ${pCalc.toFixed(4)}`,
                    explanation: `A 1-df Wald statistic of ${wald.value} corresponds to p = ${pCalc.toFixed(4)}, reversing the reported p = ${pRep}.`,
                    assumption: "Applies to 1-df Wald p-values in logistic regression tables.",
                  });
                }
              }
            }
          }
        }
      }
    }
  }

  return findings;
}

function parsePlainNum(raw: string): { val: number; raw: string; half: number } | null {
  const cleaned = raw.trim().replace(/[−–]/g, "-").replace(/,/g, "").replace(/\*+$/g, "");
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(cleaned)) return null;
  const val = Number(cleaned);
  if (!Number.isFinite(val)) return null;
  const dot = cleaned.indexOf(".");
  const dec = dot === -1 ? 0 : cleaned.length - dot - 1;
  return { val, raw: cleaned, half: 0.5 * 10 ** -dec };
}

function scanOneSampleTTables(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const prevCtx = lines.slice(Math.max(0, i - 4), i + 2).join(" ");
    if (!/\b(?:one|single)[- ]sample\s+t[- ]?tests?\b/i.test(prevCtx)) continue;

    const hdr1 = line.split("\t").map((c) => c.trim());
    const nextLine = lines[i + 1] ?? "";
    let bodyStart = i + 1;
    if (
      nextLine.includes("\t") &&
      /\b(?:deviation|freedom|value|status|interval)\b/i.test(nextLine) &&
      !/\d\.\d/.test(nextLine)
    ) {
      const hdr2 = nextLine.split("\t").map((c) => c.trim());
      if (hdr2.length <= hdr1.length) {
        bodyStart = i + 2;
      }
    }

    const joinedHdr = `${line} ${bodyStart > i + 1 ? nextLine : ""}`;
    if (!/\bmean\b/i.test(joinedHdr) || !/\b(?:sd|std|standard)\b/i.test(joinedHdr)) continue;
    if (!/\b(?:df|freedom)\b/i.test(joinedHdr)) continue;

    const testValMatch = prevCtx.match(/\btest\s+value\s*(?:=|:|of)\s*(-?\d+(?:\.\d+)?)\b/i);
    const explicitMu0 = testValMatch?.[1] ? Number(testValMatch[1]) : null;

    const rows: Array<{
      label: string;
      mean: { val: number; raw: string; half: number };
      sd: { val: number; raw: string; half: number };
      t: { val: number; raw: string; half: number };
      df: number;
      line: string;
    }> = [];

    for (let r = bodyStart; r < Math.min(lines.length, bodyStart + 60); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) continue;
      if (/^table\s+\d/i.test(rowLine.trim())) break;
      const cells = rowLine.split("\t").map((c) => c.trim());
      const nums: Array<{ idx: number; p: { val: number; raw: string; half: number } }> = [];
      for (let c = 0; c < cells.length; c++) {
        const p = parsePlainNum(cells[c] ?? "");
        if (p) nums.push({ idx: c, p });
      }
      if (nums.length < 4) continue;
      const startOffset =
        nums[0] &&
        nums[0].idx === 0 &&
        Number.isInteger(nums[0].p.val) &&
        nums[0].p.val >= 1 &&
        nums[0].p.val <= 50 &&
        nums.length >= 5
          ? 1
          : 0;
      const mCell = nums[startOffset]?.p;
      const sdCell = nums[startOffset + 1]?.p;
      const tCell = nums[startOffset + 2]?.p;
      const dfCell = nums[startOffset + 3]?.p;
      if (!mCell || !sdCell || !tCell || !dfCell) continue;
      if (sdCell.val <= 0 || !Number.isInteger(dfCell.val) || dfCell.val < 5) continue;
      if (Math.abs(tCell.val) < 0.05) continue;
      rows.push({
        label: cells[startOffset] || cells[0] || `Row ${rows.length + 1}`,
        mean: mCell,
        sd: sdCell,
        t: tCell,
        df: dfCell.val,
        line: rowLine,
      });
    }

    if (rows.length < 3) continue;

    if (explicitMu0 !== null) {
      for (const row of rows) {
        const se = row.sd.val / Math.sqrt(row.df + 1);
        const tCalc = (row.mean.val - explicitMu0) / se;
        const diff = Math.min(
          Math.abs(row.t.val - tCalc),
          Math.abs(Math.abs(row.t.val) - Math.abs(tCalc)),
        );
        if (diff > Math.max(1.0, 0.15 * Math.abs(tCalc))) {
          const key = `1samp-exp:${row.mean.raw}:${row.sd.raw}:${row.t.raw}:${row.df}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `one-sample-t-${findings.length + 1}`,
              detector: "one_sample_t_table",
              label: `One-sample t-test contradicts M, SD, df, and test value μ₀ = ${explicitMu0}`,
              severity: "CRITICAL",
              excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `M = ${row.mean.raw}, SD = ${row.sd.raw}, df = ${row.df}, t = ${row.t.raw}`,
              computed: `t = (M − ${explicitMu0}) / (SD / √${row.df + 1}) = ${tCalc.toFixed(3)}`,
              explanation: `With n = df + 1 = ${row.df + 1} and test value μ₀ = ${explicitMu0}, the one-sample t-statistic is ${tCalc.toFixed(3)}, contradicting reported t = ${row.t.raw}.`,
              assumption:
                "Applies to one-sample t-tests on n = df + 1 observations against the declared test value.",
            });
          }
        }
      }
      continue;
    }

    const impliedMu0 = rows.map((row) => {
      const n = row.df + 1;
      const seLo = Math.max(1e-9, (row.sd.val - row.sd.half) / Math.sqrt(n));
      const seHi = (row.sd.val + row.sd.half) / Math.sqrt(n);
      const tAbsLo = Math.max(0, Math.abs(row.t.val) - row.t.half);
      const tAbsHi = Math.abs(row.t.val) + row.t.half;
      const sgn = row.t.val >= 0 ? 1 : -1;
      const deltaLo = sgn * tAbsLo * seLo;
      const deltaHi = sgn * tAbsHi * seHi;
      const muMid = row.mean.val - (row.t.val * row.sd.val) / Math.sqrt(n);
      const lo = row.mean.val - row.mean.half - Math.max(deltaLo, deltaHi);
      const hi = row.mean.val + row.mean.half - Math.min(deltaLo, deltaHi);
      return { row, muMid, lo, hi };
    });

    const maxLo = Math.max(...impliedMu0.map((x) => x.lo));
    const minHi = Math.min(...impliedMu0.map((x) => x.hi));
    if (maxLo > minHi + 0.15) {
      const sortedMus = impliedMu0.map((x) => x.muMid).toSorted((a, b) => a - b);
      const medMu = sortedMus[Math.floor(sortedMus.length / 2)] ?? 0;
      const worst = impliedMu0
        .map((x) => {
          const tAtMed = (x.row.mean.val - medMu) / (x.row.sd.val / Math.sqrt(x.row.df + 1));
          return {
            row: x.row,
            tAtMed,
            relErr: Math.abs(tAtMed - x.row.t.val) / Math.max(1, Math.abs(x.row.t.val)),
          };
        })
        .toSorted((a, b) => b.relErr - a.relErr)[0];

      if (worst && worst.relErr > 0.25 && Math.abs(worst.tAtMed - worst.row.t.val) > 2.0) {
        const key = `1samp-mu0:${rows[0]?.df}:${maxLo.toFixed(2)}:${minHi.toFixed(2)}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `one-sample-t-mu0-${findings.length + 1}`,
            detector: "one_sample_t_table",
            label: `One-sample t-test table admits no consistent test value μ₀ at reported df = ${worst.row.df}`,
            severity: "CRITICAL",
            excerpt: worst.row.line.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `${rows.length} rows with df = ${worst.row.df}; worst row M = ${worst.row.mean.raw}, SD = ${worst.row.sd.raw}, t = ${worst.row.t.raw}`,
            computed: `Implied μ₀ spans [${Math.min(...sortedMus).toFixed(3)}, ${Math.max(...sortedMus).toFixed(3)}] (disjoint by ${(maxLo - minHi).toFixed(3)}; even at median μ₀ = ${medMu.toFixed(3)}, t = ${worst.tAtMed.toFixed(2)})`,
            explanation: `In a one-sample t-test table sharing one test value μ₀ and n = df + 1 = ${worst.row.df + 1}, every row's implied μ₀ = M − t·SD/√n must agree. Across these ${rows.length} rows, implied μ₀ values are mutually incompatible (spanning ${Math.min(...sortedMus).toFixed(3)} to ${Math.max(...sortedMus).toFixed(3)}), indicating inconsistent df/n or t values.`,
            assumption:
              "Applies when all rows in a one-sample t-test table are tested against the same constant benchmark μ₀.",
          });
        }
      }
    }
  }

  return findings;
}

function scanNestedLogLikelihoodTables(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const modelCols: number[] = [];
    for (let c = 1; c < hdr.length; c++) {
      if (/^(?:model\s*\d+|\(\d+\)|m\d+)$/i.test(hdr[c] ?? "")) modelCols.push(c);
    }
    if (modelCols.length < 2) continue;

    const ctx = lines.slice(Math.max(0, i - 5), i + 1).join(" ");
    if (
      /\b(?:latent\s+(?:class|profile)|lca|lpa|mixture|class\s+enumeration|reml|restricted\s+maximum\s+likelihood|lmer|mixed[- ]?effects?|multilevel|hierarchical\s+linear)\b/i.test(
        ctx,
      )
    ) {
      continue;
    }

    const predictorPresence = new Map<number, Set<number>>();
    for (const c of modelCols) predictorPresence.set(c, new Set<number>());

    let llRow: { cells: string[]; isDeviance: boolean; line: string } | null = null;
    let nRow: string[] | null = null;
    let hasRemlOrRandomEffects = false;
    const modelMetaRows: string[][] = [];

    for (let r = i + 1; r < Math.min(lines.length, i + 80); r++) {
      const rowLine = lines[r] ?? "";
      if (!rowLine.includes("\t")) break;
      const cells = rowLine.split("\t").map((c) => c.trim());
      if (cells.length !== hdr.length) continue;
      const rowLbl = (cells[0] ?? "").trim();

      if (
        /\b(?:random\s+effect|variance\s+component|var\s*:|reml|lmer|n\s+level\s*[23]|level\s*[23]\s+var|icc|tau|σ_?u|sigma_?u)\b/i.test(
          rowLine,
        )
      ) {
        hasRemlOrRandomEffects = true;
      }
      if (
        /^(?:regression|method|estimator|model\s+type|dependent\s+var(?:iable)?|outcome|sample|dv)$/i.test(
          rowLbl,
        )
      ) {
        modelMetaRows.push(cells);
        continue;
      }

      if (
        /^(?:log[- ]?likelihood|ll\b|log\s*l\b|-2\s*(?:log[- ]?likelihood|ll)|deviance)$/i.test(
          rowLbl,
        )
      ) {
        llRow = { cells, isDeviance: /(?:-2|deviance)/i.test(rowLbl), line: rowLine };
        continue;
      }
      if (/^(?:n|observations|sample\s+size|number\s+of\s+obs)/i.test(rowLbl)) {
        nRow = cells;
        continue;
      }
      if (/^(?:aic|bic|r2|r²|pseudo|adjusted|chi|f[- ]?stat|constant|intercept)/i.test(rowLbl)) {
        continue;
      }
      if (rowLbl.startsWith("(") || !rowLbl) continue;

      for (const c of modelCols) {
        const cell = (cells[c] ?? "").trim();
        if (cell && /^-?\d+(?:\.\d+)?/.test(cell.replace(/[−–]/g, "-"))) {
          predictorPresence.get(c)?.add(r);
        }
      }
    }

    if (!llRow || !nRow || hasRemlOrRandomEffects) continue;

    for (let a = 0; a < modelCols.length; a++) {
      for (let b = 0; b < modelCols.length; b++) {
        if (a === b) continue;
        const cSmall = modelCols[a];
        const cBig = modelCols[b];
        if (cSmall === undefined || cBig === undefined) continue;
        const differsInMeta = modelMetaRows.some((mr) => {
          const m1 = (mr[cSmall] ?? "").trim().toLowerCase();
          const m2 = (mr[cBig] ?? "").trim().toLowerCase();
          return m1.length > 0 && m2.length > 0 && m1 !== m2;
        });
        if (differsInMeta) continue;
        const nSmall = parsePlainNum(nRow[cSmall] ?? "");
        const nBig = parsePlainNum(nRow[cBig] ?? "");
        if (!nSmall || !nBig || nSmall.val !== nBig.val || nSmall.val < 10) continue;

        const setSmall = predictorPresence.get(cSmall);
        const setBig = predictorPresence.get(cBig);
        if (!setSmall || !setBig || setSmall.size < 2 || setBig.size <= setSmall.size) continue;
        let isSuperset = true;
        for (const pRow of setSmall) {
          if (!setBig.has(pRow)) {
            isSuperset = false;
            break;
          }
        }
        if (!isSuperset) continue;

        const llSmall = parsePlainNum(llRow.cells[cSmall] ?? "");
        const llBig = parsePlainNum(llRow.cells[cBig] ?? "");
        if (!llSmall || !llBig) continue;

        const worse = llRow.isDeviance
          ? llBig.val > llSmall.val + 1.0
          : llSmall.val < 0 && llBig.val < 0 && llBig.val < llSmall.val - 1.0;

        if (worse) {
          const key = `nested-ll:${hdr[cSmall]}:${llSmall.raw}:${hdr[cBig]}:${llBig.raw}:${nSmall.raw}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `nested-ll-${findings.length + 1}`,
              detector: "nested_ll_monotonicity",
              label:
                "Nested model with additional predictors has strictly worse log-likelihood on identical N",
              severity: "HIGH",
              excerpt: llRow.line.replace(/\s+/g, " ").trim().slice(0, 180),
              reported: `${hdr[cSmall]} (${setSmall.size} predictors, N=${nSmall.raw}): ${llSmall.raw} vs ${hdr[cBig]} (${setBig.size} predictors, N=${nBig.raw}): ${llBig.raw}`,
              computed: llRow.isDeviance
                ? "-2LL(full) ≤ -2LL(nested) always on identical N"
                : "LL(full) ≥ LL(nested) always under ML on identical N",
              explanation: `${hdr[cBig]} contains every predictor in ${hdr[cSmall]} plus ${setBig.size - setSmall.size} additional predictor(s) on the exact same N = ${nSmall.raw}, so its maximum likelihood fit cannot be strictly worse (${llBig.raw} vs ${llSmall.raw}).`,
              assumption:
                "Applies to nested maximum-likelihood models fitted to the exact same observations and likelihood family.",
            });
          }
        }
      }
    }
  }

  return findings;
}
