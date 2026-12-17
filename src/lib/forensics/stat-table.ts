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
  const trimmed = line.trim();
  if (trimmed.includes("\t")) {
    return trimmed.split("\t").map((c) => c.trim());
  }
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

function extractDfFromHeaderContext(context: string): { df: number; known: boolean } {
  const dfMatch = /\bdf\s*=\s*(\d{1,6})\b/i.exec(context);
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
      const offset = rowCells.length - cells.length;
      const rowLabel = rowCells[0]?.trim() || `Row ${bodyRows + 1}`;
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
      const report = auditRegressionTable(regCells);
      for (let fi = 0; fi < report.findings.length; fi++) {
        const f = report.findings[fi];
        if (!f) continue;
        // Surface high-signal defects in audit_paper: sign mismatches, alpha flips, overstated stars, and SE outliers matching p-values
        // Undetermined star verdicts (df unreported and the verdict depends on
        // df) stay in the table report and are not surfaced as audit findings.
        const include =
          !(f.classification === "undetermined" && f.kind !== "se_ratio_outlier") &&
          (f.kind === "sign_mismatch" ||
          f.kind === "overstated_star" ||
          (f.kind === "understated_star" && f.alphaDecisionFlip === true) ||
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

  return { tablesParsed, findings };
}
