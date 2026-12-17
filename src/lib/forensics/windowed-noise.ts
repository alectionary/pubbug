/**
 * Windowed scaled shared-noise detector & pairwise duplicate-group clusterer.
 *
 * 1. `scanWindowedScaledNoise`: detects localized spectral or time-series windows
 *    where series B follows `k * series A + smooth baseline` (fitted robust scale `k`
 *    on second differences Δ²), catching partial/scaled noise-sharing that full-column
 *    `R²` or `k = 1` checks miss (e.g., Wang et al. 2021, Nature, Fig. 2a 0.09 V vs 0.29 V
 *    over 1218–2000 cm⁻¹ with k ≈ 0.7416).
 * 2. `clusterDuplicateGroups`: collapses pairwise duplicate/scaled column hits into
 *    independent connected components (duplicate groups) so triplets/clusters (e.g.,
 *    Zhang et al. 2019, Nature Comm., 15 raw pairs -> 11 independent groups) are not
 *    double-counted as independent findings.
 */

export interface WindowedNoiseSegment {
  startIndex: number;
  endIndex: number;
  xStart?: number | undefined;
  xEnd?: number | undefined;
  nPoints: number;
  windowCount: number;
  scaleFactor: number;
  scaleMin: number;
  scaleMax: number;
  withinTolFraction: number;
  medianAbsResidual: number;
  secondDiffR: number;
}

export interface WindowedNoiseOptions {
  /** Optional shared X-axis coordinates (e.g. wavenumbers) matching seriesA/seriesB indices. */
  xValues?: readonly number[] | undefined;
  /** Number of second-difference points per sliding window (default 60). */
  windowSize?: number | undefined;
  /** Step size between consecutive windows (default 30). */
  stepSize?: number | undefined;
  /** Absolute residual threshold for |Δ²B - k*Δ²A| (default 0.01). */
  residualTol?: number | undefined;
  /** Minimum fraction of points in a window with |Δ²B - k*Δ²A| <= residualTol (default 0.45). */
  minWithinTolFraction?: number | undefined;
  /** Minimum second-difference Pearson r in a window to trigger (default 0.65). */
  minSecondDiffR?: number | undefined;
  /** Minimum |Δ²A| magnitude when estimating robust median ratio Δ²B / Δ²A (default 1e-3). */
  minSlopeDenom?: number | undefined;
  /** Minimum absolute scale factor |k| accepted (default 0.05). */
  minScaleFactor?: number | undefined;
  /** Maximum relative drift in k allowed when merging adjacent windows (default 0.08). */
  mergeScaleRelTol?: number | undefined;
}

export interface DuplicatePairInput {
  a: string;
  b: string;
  sheet?: string | undefined;
  conditionA?: string | undefined;
  conditionB?: string | undefined;
  relation?: string | undefined;
  scaleFactor?: number | undefined;
  maxResidual?: number | undefined;
}

export interface DuplicateGroup {
  id: string;
  sheet?: string | undefined;
  members: string[];
  conditions: string[];
  crossesConditions: boolean;
  pairCount: number;
  edges: DuplicatePairInput[];
}

export interface DuplicateGroupSummary {
  rawPairCount: number;
  groupCount: number;
  crossConditionGroupCount: number;
  groups: DuplicateGroup[];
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

function pearsonR(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 3) return Number.NaN;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < n; i++) {
    const va = a[i];
    const vb = b[i];
    if (va === undefined || vb === undefined) return Number.NaN;
    sumA += va;
    sumB += vb;
  }
  const meanA = sumA / n;
  const meanB = sumB / n;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const va = a[i];
    const vb = b[i];
    if (va === undefined || vb === undefined) return Number.NaN;
    const da = va - meanA;
    const db = vb - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  return den > 0 ? num / den : 0;
}

function secondDifferences(values: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i + 2 < values.length; i++) {
    const v0 = values[i];
    const v1 = values[i + 1];
    const v2 = values[i + 2];
    if (v0 === undefined || v1 === undefined || v2 === undefined) continue;
    out.push(v2 - 2 * v1 + v0);
  }
  return out;
}

/**
 * Scans two aligned numeric series for contiguous windows where `Δ²B ≈ k · Δ²A`
 * (equivalently `B ≈ k · A + smooth baseline`) with a fitted robust scale factor `k`.
 */
export function scanWindowedScaledNoise(
  seriesA: readonly number[],
  seriesB: readonly number[],
  opts: WindowedNoiseOptions = {},
): WindowedNoiseSegment[] {
  const n = Math.min(seriesA.length, seriesB.length);
  const windowSize = opts.windowSize ?? 60;
  const stepSize = opts.stepSize ?? 30;
  const residualTol = opts.residualTol ?? 0.01;
  const minWithinTolFraction = opts.minWithinTolFraction ?? 0.45;
  const minSecondDiffR = opts.minSecondDiffR ?? 0.65;
  const minSlopeDenom = opts.minSlopeDenom ?? 1e-3;
  const minScaleFactor = opts.minScaleFactor ?? 0.05;
  const mergeScaleRelTol = opts.mergeScaleRelTol ?? 0.08;

  if (n < windowSize + 2) return [];
  const d2A = secondDifferences(seriesA.slice(0, n));
  const d2B = secondDifferences(seriesB.slice(0, n));
  if (d2A.length < windowSize || d2B.length < windowSize) return [];

  interface WindowHit {
    d2Start: number;
    d2End: number;
    k: number;
    withinFrac: number;
    medRes: number;
    r2: number;
  }

  const hits: WindowHit[] = [];
  for (let start = 0; start + windowSize <= d2A.length; start += stepSize) {
    const end = start + windowSize;
    const winA = d2A.slice(start, end);
    const winB = d2B.slice(start, end);

    // Require genuine high-frequency variation in both windows (avoid flat/linear segments)
    const absA = winA.map((v) => Math.abs(v));
    const medAbsA = medianOf(absA);
    if (!Number.isFinite(medAbsA) || medAbsA < Math.max(residualTol * 2, minSlopeDenom)) {
      continue;
    }

    const denomFloor = Math.max(minSlopeDenom, medAbsA * 0.25);
    const ratios: number[] = [];
    for (let i = 0; i < winA.length; i++) {
      const a = winA[i];
      const b = winB[i];
      if (a === undefined || b === undefined) continue;
      if (Math.abs(a) >= denomFloor) {
        ratios.push(b / a);
      }
    }
    if (ratios.length < Math.max(8, Math.floor(windowSize * 0.25))) continue;

    const k = medianOf(ratios);
    if (!Number.isFinite(k) || Math.abs(k) < minScaleFactor) continue;

    const absRes: number[] = [];
    let within = 0;
    for (let i = 0; i < winA.length; i++) {
      const a = winA[i];
      const b = winB[i];
      if (a === undefined || b === undefined) continue;
      const err = Math.abs(b - k * a);
      absRes.push(err);
      if (err <= residualTol) within += 1;
    }

    const withinFrac = within / winA.length;
    const r2 = pearsonR(winA, winB);
    if (withinFrac >= minWithinTolFraction && r2 >= minSecondDiffR) {
      hits.push({
        d2Start: start,
        d2End: end,
        k,
        withinFrac,
        medRes: medianOf(absRes),
        r2,
      });
    }
  }

  if (hits.length === 0) return [];

  // Merge adjacent/overlapping windows with consistent scale factor k
  const merged: WindowHit[][] = [];
  for (const hit of hits) {
    const lastGroup = merged.at(-1);
    const prev = lastGroup?.at(-1);
    if (
      lastGroup &&
      prev &&
      hit.d2Start <= prev.d2End + stepSize &&
      Math.abs(hit.k - prev.k) / Math.max(Math.abs(prev.k), 1e-9) <= mergeScaleRelTol
    ) {
      lastGroup.push(hit);
    } else {
      merged.push([hit]);
    }
  }

  const segments: WindowedNoiseSegment[] = [];
  for (const group of merged) {
    const first = group[0];
    const last = group.at(-1);
    if (!first || !last) continue;
    const ks = group.map((g) => g.k);
    const kMed = medianOf(ks);
    let trimStart = first.d2Start;
    let trimEnd = last.d2End;
    while (trimStart < trimEnd) {
      const a = d2A[trimStart];
      const b = d2B[trimStart];
      if (a !== undefined && b !== undefined && Math.abs(b - kMed * a) <= residualTol) break;
      trimStart += 1;
    }
    while (trimEnd > trimStart) {
      const a = d2A[trimEnd - 1];
      const b = d2B[trimEnd - 1];
      if (a !== undefined && b !== undefined && Math.abs(b - kMed * a) <= residualTol) break;
      trimEnd -= 1;
    }
    if (trimEnd - trimStart < Math.max(10, Math.floor(windowSize * 0.4))) continue;

    const startIndex = trimStart;
    const endIndex = Math.min(n - 1, trimEnd + 1);
    const segA = d2A.slice(trimStart, trimEnd);
    const segB = d2B.slice(trimStart, trimEnd);
    const segRes: number[] = [];
    let within = 0;
    for (let i = 0; i < segA.length; i++) {
      const a = segA[i];
      const b = segB[i];
      if (a === undefined || b === undefined) continue;
      const err = Math.abs(b - kMed * a);
      segRes.push(err);
      if (err <= residualTol) within += 1;
    }
    const xVals = opts.xValues;
    segments.push({
      startIndex,
      endIndex,
      xStart: xVals?.[startIndex],
      xEnd: xVals?.[endIndex],
      nPoints: endIndex - startIndex + 1,
      windowCount: group.length,
      scaleFactor: kMed,
      scaleMin: Math.min(...ks),
      scaleMax: Math.max(...ks),
      withinTolFraction: segA.length > 0 ? within / segA.length : 0,
      medianAbsResidual: medianOf(segRes),
      secondDiffR: pearsonR(segA, segB),
    });
  }

  return segments.toSorted((a, b) => b.nPoints - a.nPoints);
}

/**
 * Collapses pairwise duplicate/scaled column findings into connected duplicate groups
 * (partitioned by `sheet` when provided) so clusters/triplets count once rather than
 * inflating raw pair counts, and flags whether each group crosses distinct conditions.
 */
export function clusterDuplicateGroups(
  pairs: readonly DuplicatePairInput[],
): DuplicateGroupSummary {
  const bySheet = new Map<string, DuplicatePairInput[]>();
  for (const pair of pairs) {
    const key = pair.sheet ?? "";
    const list = bySheet.get(key);
    if (list) list.push(pair);
    else bySheet.set(key, [pair]);
  }

  const groups: DuplicateGroup[] = [];
  let groupIndex = 0;

  for (const [sheetKey, sheetPairs] of bySheet.entries()) {
    const adj = new Map<string, Set<string>>();
    const condByMember = new Map<string, string>();
    for (const p of sheetPairs) {
      let setA = adj.get(p.a);
      if (!setA) {
        setA = new Set<string>();
        adj.set(p.a, setA);
      }
      setA.add(p.b);

      let setB = adj.get(p.b);
      if (!setB) {
        setB = new Set<string>();
        adj.set(p.b, setB);
      }
      setB.add(p.a);

      if (p.conditionA?.trim()) condByMember.set(p.a, p.conditionA.trim());
      if (p.conditionB?.trim()) condByMember.set(p.b, p.conditionB.trim());
    }

    const visited = new Set<string>();
    const allNodes = [...adj.keys()].toSorted();
    for (const start of allNodes) {
      if (visited.has(start)) continue;
      const comp: string[] = [];
      const queue: string[] = [start];
      visited.add(start);
      while (queue.length > 0) {
        const cur = queue.shift();
        if (cur === undefined) continue;
        comp.push(cur);
        for (const nxt of adj.get(cur) ?? []) {
          if (!visited.has(nxt)) {
            visited.add(nxt);
            queue.push(nxt);
          }
        }
      }
      const members = comp.toSorted();
      const memberSet = new Set(members);
      const edges = sheetPairs.filter((p) => memberSet.has(p.a) && memberSet.has(p.b));
      const condSet = new Set<string>();
      for (const m of members) {
        const cond = condByMember.get(m);
        if (cond) condSet.add(cond);
      }
      const conditions = [...condSet].toSorted();
      groupIndex += 1;
      groups.push({
        id: `G${groupIndex}`,
        sheet: sheetKey || undefined,
        members,
        conditions,
        crossesConditions: conditions.length >= 2,
        pairCount: edges.length,
        edges,
      });
    }
  }

  return {
    rawPairCount: pairs.length,
    groupCount: groups.length,
    crossConditionGroupCount: groups.filter((g) => g.crossesConditions).length,
    groups,
  };
}
