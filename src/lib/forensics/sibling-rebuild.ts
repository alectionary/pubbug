export interface SiblingSeriesColumn {
  sheet: string;
  col: string;
  header: string;
  values: number[];
}

export interface RecoveredSiblingSeries {
  minuendCol: string;
  minuendHeader: string;
  subtrahendCol: string;
  subtrahendHeader: string;
  values: number[];
  median: number;
  matchesTargetExactly: boolean;
}

export interface SiblingRebuildMatch {
  siblingSheet: string;
  minuendCol: string;
  minuendHeader: string;
  subtrahendCol: string;
  subtrahendHeader: string;
  mode: "row_aligned" | "matched_baseline";
  matchedCount: number;
  totalCount: number;
  maxAbsError: number;
  mappingIndices: number[];
  recoveredAlternatives: RecoveredSiblingSeries[];
}

export interface SiblingRebuildOptions {
  /** Absolute matching tolerance when comparing target[i] against B[i] - A[j] (default 1e-4). */
  absTol?: number | undefined;
  /** Relative matching tolerance scaled by max(1, |target[i]|) (default 1e-5). */
  relTol?: number | undefined;
  /** Minimum series length to attempt sibling reconstruction (default 6). */
  minLength?: number | undefined;
  /** Require a unique baseline match per row (prevents degenerate constant baselines). */
  requireUniqueMatch?: boolean | undefined;
}

function medianOf(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid];
  if (upper === undefined) return Number.NaN;
  if (sorted.length % 2 === 1) return upper;
  const lower = sorted[mid - 1];
  return lower === undefined ? upper : (lower + upper) / 2;
}

function withinTol(diff: number, target: number, absTol: number, relTol: number): boolean {
  const err = Math.abs(diff - target);
  const scale = Math.max(1, Math.abs(target));
  return err <= Math.max(absTol, relTol * scale);
}

function hasDistinctValues(values: readonly number[], minDistinct = 2): boolean {
  const seen = new Set<string>();
  for (const v of values) {
    if (!Number.isFinite(v)) return false;
    seen.add(v.toPrecision(8));
    if (seen.size >= minDistinct) return true;
  }
  return false;
}

/**
 * Checks whether a flagged derived column `targetValues` (e.g. a duplicated change/delta column
 * in a Source Data tab) can be reconstructed as differences `B[i] - A[j]` from two raw columns
 * on a sibling sheet, and if so, applies the same `(i -> j)` baseline mapping to any other
 * same-shaped column pairs on that sibling sheet to test whether distinct non-duplicated values
 * are recoverable (e.g. Łuksza et al. 2022, Nature: Fig. 2b recurrent minus primary recovers
 * Fig. 2c TMB and yields the distinct Fig. 2c neoantigen differences).
 */
export function findSiblingDifferenceRebuild(
  targetSheet: string,
  targetValues: readonly number[],
  workbookColumns: readonly SiblingSeriesColumn[],
  opts: SiblingRebuildOptions = {},
): SiblingRebuildMatch[] {
  const absTol = opts.absTol ?? 1e-4;
  const relTol = opts.relTol ?? 1e-5;
  const minLength = opts.minLength ?? 6;
  const requireUniqueMatch = opts.requireUniqueMatch ?? true;

  const n = targetValues.length;
  if (n < minLength || !hasDistinctValues(targetValues, 3)) {
    return [];
  }

  const bySheet = new Map<string, SiblingSeriesColumn[]>();
  for (const col of workbookColumns) {
    if (col.sheet === targetSheet) continue;
    const list = bySheet.get(col.sheet);
    if (list) list.push(col);
    else bySheet.set(col.sheet, [col]);
  }

  const matches: SiblingRebuildMatch[] = [];

  for (const [sheetName, cols] of bySheet.entries()) {
    const minuendCandidates = cols.filter((c) => c.values.length === n);
    if (minuendCandidates.length === 0) continue;

    for (const minuend of minuendCandidates) {
      for (const subtrahend of cols) {
        if (subtrahend.col === minuend.col) continue;
        const m = subtrahend.values.length;
        if (m < 2 || m > n) continue;
        if (!hasDistinctValues(subtrahend.values, 2)) continue;

        let mode: "row_aligned" | "matched_baseline" | null = null;
        let maxAbsError = 0;
        const mappingIndices: number[] = [];

        if (m === n) {
          let allAligned = true;
          let alignedMaxErr = 0;
          for (let i = 0; i < n; i++) {
            const b = minuend.values[i];
            const a = subtrahend.values[i];
            const t = targetValues[i];
            if (b === undefined || a === undefined || t === undefined) {
              allAligned = false;
              break;
            }
            const d = b - a;
            if (!withinTol(d, t, absTol, relTol)) {
              allAligned = false;
              break;
            }
            const err = Math.abs(d - t);
            if (err > alignedMaxErr) alignedMaxErr = err;
          }
          if (allAligned) {
            mode = "row_aligned";
            maxAbsError = alignedMaxErr;
            for (let i = 0; i < n; i++) mappingIndices.push(i);
          }
        }

        if (mode === null && m < n) {
          let allMatched = true;
          let matchedMaxErr = 0;
          const usedBaselines = new Set<number>();
          for (let i = 0; i < n; i++) {
            const b = minuend.values[i];
            const t = targetValues[i];
            if (b === undefined || t === undefined) {
              allMatched = false;
              break;
            }
            let bestIdx = -1;
            let bestErr = Number.POSITIVE_INFINITY;
            let hitCount = 0;
            for (let j = 0; j < m; j++) {
              const a = subtrahend.values[j];
              if (a === undefined) continue;
              const d = b - a;
              if (withinTol(d, t, absTol, relTol)) {
                hitCount += 1;
                const err = Math.abs(d - t);
                if (err < bestErr) {
                  bestErr = err;
                  bestIdx = j;
                }
              }
            }
            if (bestIdx < 0 || (requireUniqueMatch && hitCount > 1)) {
              allMatched = false;
              break;
            }
            usedBaselines.add(bestIdx);
            mappingIndices.push(bestIdx);
            if (bestErr > matchedMaxErr) matchedMaxErr = bestErr;
          }
          if (allMatched && usedBaselines.size >= 2) {
            mode = "matched_baseline";
            maxAbsError = matchedMaxErr;
          }
        }

        if (mode === null) continue;

        const recoveredAlternatives: RecoveredSiblingSeries[] = [];
        const altMinuends = cols.filter(
          (c) => c.col !== minuend.col && c.col !== subtrahend.col && c.values.length === n,
        );
        const altSubtrahends = cols.filter(
          (c) => c.col !== minuend.col && c.col !== subtrahend.col && c.values.length === m,
        );

        for (const altB of altMinuends) {
          for (const altA of altSubtrahends) {
            if (altA.col === altB.col) continue;
            const rebuilt: number[] = [];
            let valid = true;
            let matchesTarget = true;
            for (let i = 0; i < n; i++) {
              const j = mappingIndices[i];
              const b = altB.values[i];
              const a = j !== undefined ? altA.values[j] : undefined;
              const t = targetValues[i];
              if (b === undefined || a === undefined || t === undefined) {
                valid = false;
                break;
              }
              const d = b - a;
              rebuilt.push(d);
              if (!withinTol(d, t, absTol, relTol)) {
                matchesTarget = false;
              }
            }
            if (!valid || rebuilt.length !== n) continue;
            recoveredAlternatives.push({
              minuendCol: altB.col,
              minuendHeader: altB.header,
              subtrahendCol: altA.col,
              subtrahendHeader: altA.header,
              values: rebuilt,
              median: medianOf(rebuilt),
              matchesTargetExactly: matchesTarget,
            });
          }
        }

        matches.push({
          siblingSheet: sheetName,
          minuendCol: minuend.col,
          minuendHeader: minuend.header,
          subtrahendCol: subtrahend.col,
          subtrahendHeader: subtrahend.header,
          mode,
          matchedCount: n,
          totalCount: n,
          maxAbsError,
          mappingIndices,
          recoveredAlternatives,
        });
      }
    }
  }

  return matches.toSorted((a, b) => a.maxAbsError - b.maxAbsError);
}
