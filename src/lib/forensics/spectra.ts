import {
  clusterDuplicateGroups,
  scanWindowedScaledNoise,
  type DuplicateGroupSummary,
  type WindowedNoiseSegment,
} from "./windowed-noise";

export interface CurvePoint {
  x: number;
  y: number;
}

export interface SpectrumCurve {
  id: string;
  label: string;
  source: string;
  points: CurvePoint[];
}

export interface CurveComparison {
  curveA: SpectrumCurve;
  curveB: SpectrumCurve;
  overlapPoints: number;
  xMin: number;
  xMax: number;
  slope: number;
  intercept: number;
  pureShift: number;
  pearsonR: number;
  firstDiffR: number;
  secondDiffR: number;
  rmseAffine: number;
  rmseShift: number;
  ySpan: number;
  maxAbsResidual: number;
  relMaxResidual: number;
  relRmse: number;
  verdict: "LIKELY_CLONED_NOISE" | "HIGHLY_SIMILAR" | "DISTINCT";
  alignedX: number[];
  yA: number[];
  yB: number[];
  yBAligned: number[];
  residual: number[];
  windowedNoiseSegments?: WindowedNoiseSegment[] | undefined;
}

function pearson(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 4) return 0;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += a[i] ?? 0;
    my += b[i] ?? 0;
  }
  mx /= n;
  my /= n;
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = (a[i] ?? 0) - mx;
    const dy = (b[i] ?? 0) - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  return dx2 > 0 && dy2 > 0 ? num / Math.sqrt(dx2 * dy2) : 0;
}

function diff1(vals: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < vals.length; i++) {
    const curr = vals[i];
    const prev = vals[i - 1];
    if (curr !== undefined && prev !== undefined) out.push(curr - prev);
  }
  return out;
}

function diff2(vals: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < vals.length - 1; i++) {
    const next = vals[i + 1];
    const curr = vals[i];
    const prev = vals[i - 1];
    if (next !== undefined && curr !== undefined && prev !== undefined) {
      out.push(next - 2 * curr + prev);
    }
  }
  return out;
}

function interpolateAt(points: CurvePoint[], x: number): number {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return 0;
  if (x <= first.x) return first.y;
  if (x >= last.x) return last.y;
  let lo = 0;
  let hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    const midPt = points[mid];
    if (midPt && midPt.x <= x) lo = mid;
    else hi = mid;
  }
  const p0 = points[lo];
  const p1 = points[hi];
  if (!p0 || !p1) return first.y;
  const span = p1.x - p0.x;
  if (span <= 0) return p0.y;
  const t = (x - p0.x) / span;
  return p0.y + t * (p1.y - p0.y);
}

export function compareSpectraCurves(
  curveA: SpectrumCurve,
  curveB: SpectrumCurve,
  samples = 180,
  includeWindowedNoise = true,
): CurveComparison | null {
  const aSorted = curveA.points.toSorted((p, q) => p.x - q.x);
  const bSorted = curveB.points.toSorted((p, q) => p.x - q.x);
  if (aSorted.length < 8 || bSorted.length < 8) return null;

  const aFirst = aSorted[0];
  const bFirst = bSorted[0];
  const aLast = aSorted[aSorted.length - 1];
  const bLast = bSorted[bSorted.length - 1];
  if (!aFirst || !bFirst || !aLast || !bLast) return null;
  const xMin = Math.max(aFirst.x, bFirst.x);
  const xMax = Math.min(aLast.x, bLast.x);
  if (xMax <= xMin) return null;

  const n = Math.min(
    samples,
    Math.max(24, Math.min(aSorted.length, bSorted.length)),
  );
  const alignedX: number[] = [];
  const yA: number[] = [];
  const yB: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = xMin + ((xMax - xMin) * i) / (n - 1);
    alignedX.push(x);
    yA.push(interpolateAt(aSorted, x));
    yB.push(interpolateAt(bSorted, x));
  }

  if (Math.max(...yA) === Math.min(...yA) || Math.max(...yB) === Math.min(...yB)) return null;
  const meanA = yA.reduce((s, v) => s + v, 0) / n;
  const meanB = yB.reduce((s, v) => s + v, 0) / n;
  const pureShift = meanA - meanB;

  let cov = 0;
  let varB = 0;
  for (let i = 0; i < n; i++) {
    const ya = yA[i] ?? 0;
    const yb = yB[i] ?? 0;
    cov += (yb - meanB) * (ya - meanA);
    varB += (yb - meanB) * (yb - meanB);
  }
  if (!(varB > 0)) return null;
  const slope = cov / varB;
  const intercept = meanA - slope * meanB;

  const yBAligned = yB.map((y) => slope * y + intercept);
  const residual = yA.map((y, i) => y - (yBAligned[i] ?? 0));

  let minA = Infinity;
  let maxA = -Infinity;
  let maxAbsResidual = 0;
  for (let i = 0; i < n; i++) {
    const ya = yA[i] ?? 0;
    if (ya < minA) minA = ya;
    if (ya > maxA) maxA = ya;
    const absR = Math.abs(residual[i] ?? 0);
    if (absR > maxAbsResidual) maxAbsResidual = absR;
  }
  const ySpan = maxA - minA;
  const rmseAffine = Math.sqrt(
    residual.reduce((s, r) => s + r * r, 0) / n,
  );
  const relMaxResidual = ySpan > 0 ? maxAbsResidual / ySpan : 0;
  const relRmse = ySpan > 0 ? rmseAffine / ySpan : 0;
  const rmseShift = Math.sqrt(
    yA.reduce((s, y, i) => s + Math.pow(y - ((yB[i] ?? 0) + pureShift), 2), 0) / n,
  );
  const d2A = diff2(yA);
  const d2B = diff2(yB);
  let signChanges = 0;
  for (let i = 1; i < d2A.length; i++) {
    const cur = d2A[i] ?? 0;
    const prev = d2A[i - 1] ?? 0;
    if ((cur > 0 && prev < 0) || (cur < 0 && prev > 0)) {
      signChanges++;
    }
  }
  const hasOscillatingNoise =
    signChanges >= Math.max(4, Math.floor(d2A.length * 0.15));
  const pearsonR = pearson(yA, yB);
  const firstDiffR = pearson(diff1(yA), diff1(yB));
  const secondDiffR = pearson(d2A, d2B);

  const verdict: CurveComparison["verdict"] =
    hasOscillatingNoise &&
    (secondDiffR >= 0.88 || (pearsonR >= 0.9992 && firstDiffR >= 0.95))
      ? "LIKELY_CLONED_NOISE"
      : secondDiffR >= 0.6 || pearsonR >= 0.99
        ? "HIGHLY_SIMILAR"
        : "DISTINCT";

  let windowedNoiseSegments: WindowedNoiseSegment[] | undefined;
  if (includeWindowedNoise) {
    if (aSorted.length === bSorted.length && aSorted.length >= 80) {
      let sameGrid = true;
      for (let i = 0; i < aSorted.length; i++) {
        const pa = aSorted[i];
        const pb = bSorted[i];
        if (!pa || !pb || Math.abs(pa.x - pb.x) > 1e-6 * Math.max(1, Math.abs(pa.x))) {
          sameGrid = false;
          break;
        }
      }
      if (sameGrid) {
        const segs = scanWindowedScaledNoise(
          aSorted.map((p) => p.y),
          bSorted.map((p) => p.y),
          { xValues: aSorted.map((p) => p.x) },
        );
        if (segs.length > 0) windowedNoiseSegments = segs;
      }
    }
    if (!windowedNoiseSegments && n >= 64) {
      const winSize = Math.min(60, Math.max(24, Math.floor(n / 4)));
      const segs = scanWindowedScaledNoise(yA, yB, {
        xValues: alignedX,
        windowSize: winSize,
        stepSize: Math.max(12, Math.floor(winSize / 2)),
      });
      if (segs.length > 0) windowedNoiseSegments = segs;
    }
  }

  return {
    curveA,
    curveB,
    overlapPoints: n,
    xMin,
    xMax,
    slope,
    intercept,
    pureShift,
    pearsonR,
    firstDiffR,
    secondDiffR,
    rmseAffine,
    rmseShift,
    ySpan,
    maxAbsResidual,
    relMaxResidual,
    relRmse,
    verdict,
    alignedX,
    yA,
    yB,
    yBAligned,
    residual,
    ...(windowedNoiseSegments ? { windowedNoiseSegments } : {}),
  };
}

function colIndexToLetter(idx: number): string {
  let n = idx + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function isMonotonicSequence(vals: number[]): boolean {
  if (vals.length < 8) return false;
  let nonDec = true;
  let nonInc = true;
  let distinct = false;
  for (let i = 1; i < vals.length; i++) {
    const prev = vals[i - 1] ?? 0;
    const cur = vals[i] ?? 0;
    if (cur < prev - 1e-9) nonDec = false;
    if (cur > prev + 1e-9) nonInc = false;
    if (Math.abs(cur - prev) > 1e-12) distinct = true;
  }
  return distinct && (nonDec || nonInc);
}

const SPECTRAL_AXIS_RE =
  /\b(?:wavenumber|cm-1|cm\^-1|raman|shift|2\s*theta|2θ|binding|energy|ev|wavelength|nm|ppm|m\/z|mz|frequency|hz)\b/i;
const GENERIC_AXIS_RE = /\b(?:time|voltage|potential|temp|temperature|x)\b/i;
const FITTING_CURVE_HEADER_RE =
  /\b(?:fitting\s+curve|fit\s+curve|fitted|model\s+fit|simulation|simulated|theoretical|calculated|envelope)\b/i;

export function parseCsvCurves(text: string, source: string): SpectrumCurve[] {
  const rawLines = text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((l) => l.trim().length > 0);
  if (rawLines.length < 6) return [];

  const sampleLine =
    rawLines.slice(0, 15).reduce((best, l) => (l.length > best.length ? l : best), rawLines[0] ?? "");
  const sep = sampleLine.includes("\t")
    ? "\t"
    : sampleLine.includes(";")
      ? ";"
      : ",";

  const grid = rawLines.map((l) =>
    l.split(sep).map((s) => s.replace(/^"|"$/g, "").trim()),
  );
  const colCount = Math.min(
    64,
    grid.slice(0, 30).reduce((m, r) => Math.max(m, r.length), 0),
  );
  if (colCount < 2) return [];

  const colNumCount = Array.from({ length: colCount }, () => 0);
  const colFirstNumRow = Array.from({ length: colCount }, () => -1);
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    if (!row) continue;
    for (let c = 0; c < Math.min(row.length, colCount); c++) {
      const s = row[c] ?? "";
      if (s !== "" && Number.isFinite(Number(s))) {
        colNumCount[c] = (colNumCount[c] ?? 0) + 1;
        if ((colFirstNumRow[c] ?? -1) < 0) colFirstNumRow[c] = r;
      }
    }
  }

  const buildHeader = (c: number): string => {
    const firstNum = colFirstNumRow[c] ?? 0;
    const headerLimit = Math.min(firstNum > 0 ? firstNum : 1, 8);
    const parts: string[] = [];
    for (let r = 0; r < headerLimit; r++) {
      const val = (grid[r]?.[c] ?? "").trim();
      if (!val || Number.isFinite(Number(val))) continue;
      if (/^(?:long name|unit|units|annotation|comments?)$/i.test(val)) continue;
      if (!parts.includes(val)) parts.push(val);
    }
    return parts.join(" · ");
  };

  const isUnderFittingBanner = (c: number): boolean => {
    const firstNum = colFirstNumRow[c] ?? 0;
    const superLimit = Math.min(Math.max(0, firstNum - 1), 6);
    for (let r = 0; r < superLimit; r++) {
      for (let left = c; left >= 0; left--) {
        const val = (grid[r]?.[left] ?? "").trim();
        if (!val || Number.isFinite(Number(val))) continue;
        if (FITTING_CURVE_HEADER_RE.test(val)) return true;
        break;
      }
    }
    return false;
  };

  const extractBlockCurves = (xCol: number, yCols: number[], disambiguateCols: boolean): SpectrumCurve[] => {
    if (FITTING_CURVE_HEADER_RE.test(buildHeader(xCol)) || isUnderFittingBanner(xCol)) return [];
    const baseLabels = yCols.map((c) => buildHeader(c));
    const labelFreq = new Map<string, number>();
    for (const lbl of baseLabels) {
      if (lbl) labelFreq.set(lbl, (labelFreq.get(lbl) ?? 0) + 1);
    }
    const curves: SpectrumCurve[] = [];
    for (let idx = 0; idx < yCols.length; idx++) {
      const c = yCols[idx];
      if (c === undefined) continue;
      if (FITTING_CURVE_HEADER_RE.test(baseLabels[idx] ?? "") || isUnderFittingBanner(c)) continue;
      const points: CurvePoint[] = [];
      const startRow = Math.max(0, colFirstNumRow[xCol] ?? 0, colFirstNumRow[c] ?? 0);
      for (let r = startRow; r < grid.length; r++) {
        const row = grid[r];
        if (!row) continue;
        const sx = row[xCol] ?? "";
        const sy = row[c] ?? "";
        if (!sx || !sy) continue;
        const x = Number(sx);
        const y = Number(sy);
        if (Number.isFinite(x) && Number.isFinite(y)) {
          points.push({ x, y });
        }
      }
      if (points.length >= 8) {
        const base = baseLabels[idx] || "";
        const needsColTag = disambiguateCols && (!base || (labelFreq.get(base) ?? 0) > 1);
        const label = needsColTag
          ? base
            ? `${base} (Col ${colIndexToLetter(c)})`
            : `Col ${colIndexToLetter(c)}`
          : base || `Trace ${c}`;
        curves.push({
          id: `csv-${c}`,
          label,
          source,
          points,
        });
      }
    }
    return curves;
  };

  if ((colNumCount[0] ?? 0) >= 8) {
    const yCols: number[] = [];
    for (let c = 1; c < colCount; c++) {
      if ((colNumCount[c] ?? 0) >= 8) yCols.push(c);
    }
    const standard = extractBlockCurves(0, yCols, false);
    if (standard.length >= 1) return standard;
  }

  const blocks: number[][] = [];
  let curBlock: number[] = [];
  for (let c = 0; c < colCount; c++) {
    if ((colNumCount[c] ?? 0) >= 8) {
      curBlock.push(c);
    } else if (curBlock.length > 0) {
      blocks.push(curBlock);
      curBlock = [];
    }
  }
  if (curBlock.length > 0) blocks.push(curBlock);

  let bestCurves: SpectrumCurve[] = [];
  let bestScore = -1;
  for (const block of blocks) {
    if (block.length < 3) continue;
    const axisCols = new Map<number, number>();
    for (const c of block) {
      const startRow = Math.max(0, colFirstNumRow[c] ?? 0);
      const vals: number[] = [];
      for (let r = startRow; r < grid.length; r++) {
        const s = grid[r]?.[c] ?? "";
        if (s !== "" && Number.isFinite(Number(s))) vals.push(Number(s));
      }
      if (!isMonotonicSequence(vals)) continue;
      const hdr = buildHeader(c);
      const prio = SPECTRAL_AXIS_RE.test(hdr) ? 3 : GENERIC_AXIS_RE.test(hdr) ? 2 : 1;
      axisCols.set(c, prio);
    }
    if (axisCols.size === 0) continue;

    const maxPrio = Math.max(...axisCols.values());
    const primaryAxes = block.filter((c) => axisCols.get(c) === maxPrio);
    const isInterleavedXY =
      maxPrio >= 2 &&
      primaryAxes.length >= 2 &&
      primaryAxes.every((c, idx) => idx === 0 || c - (primaryAxes[idx - 1] ?? c) >= 2);

    let curves: SpectrumCurve[] = [];
    if (isInterleavedXY) {
      const yCols: Array<{ xCol: number; yCol: number }> = [];
      const blockEnd = (block[block.length - 1] ?? 0) + 1;
      for (let idx = 0; idx < primaryAxes.length; idx++) {
        const xCol = primaryAxes[idx];
        if (xCol === undefined) continue;
        const nextAxis = primaryAxes[idx + 1] ?? blockEnd;
        for (const c of block) {
          if (c > xCol && c < nextAxis && !axisCols.has(c)) {
            yCols.push({ xCol, yCol: c });
          }
        }
      }
      const baseLabels = yCols.map(({ yCol }) => buildHeader(yCol));
      const labelFreq = new Map<string, number>();
      for (const lbl of baseLabels) {
        if (lbl) labelFreq.set(lbl, (labelFreq.get(lbl) ?? 0) + 1);
      }
      for (let idx = 0; idx < yCols.length; idx++) {
        const pair = yCols[idx];
        if (!pair) continue;
        const extracted = extractBlockCurves(pair.xCol, [pair.yCol], false);
        const curve = extracted[0];
        if (!curve) continue;
        const base = baseLabels[idx] || "";
        const needsColTag = !base || (labelFreq.get(base) ?? 0) > 1;
        curve.label = needsColTag
          ? base
            ? `${base} (Col ${colIndexToLetter(pair.yCol)})`
            : `Col ${colIndexToLetter(pair.yCol)}`
          : base;
        curves.push(curve);
      }
    } else {
      const xCol = primaryAxes[0];
      if (xCol === undefined) continue;
      const yCols = block.filter(
        (c) => c !== xCol && !(axisCols.has(c) && (axisCols.get(c) ?? 0) >= 2),
      );
      curves = extractBlockCurves(xCol, yCols, true);
    }

    const score = curves.length * 10 + maxPrio;
    if (curves.length >= 2 && score > bestScore) {
      bestScore = score;
      bestCurves = curves;
    }
  }
  return bestCurves;
}

export interface RangeStats {
  min: number;
  median: number;
  max: number;
}

export interface SiblingBaseline {
  pairCount: number;
  secondDiffR: RangeStats;
  relMaxResidual: RangeStats;
  residualSeparationFactor: number | null;
  isNoiseOutlier: boolean;
  isResidualOutlier: boolean;
  calibratedNote: string;
}

export interface SweptPairSummary {
  colA: number;
  colB: number;
  curveA: string;
  curveB: string;
  slope: number;
  intercept: number;
  pearsonR: number;
  firstDiffR: number;
  secondDiffR: number;
  maxAbsResidual: number;
  relMaxResidual: number;
  relRmse: number;
  verdict: CurveComparison["verdict"];
}

export interface SpectraSweepResult {
  curveCount: number;
  pairsChecked: number;
  normalPairCount: number;
  normalBaseline: {
    secondDiffR: RangeStats;
    relMaxResidual: RangeStats;
  } | null;
  flaggedPairs: SweptPairSummary[];
  duplicateGroups: DuplicateGroupSummary;
}

function summarizeRange(values: number[]): RangeStats {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const midVal = sorted[mid] ?? 0;
  const prevMidVal = sorted[mid - 1] ?? midVal;
  const median =
    sorted.length % 2 === 1 ? midVal : (prevMidVal + midVal) / 2;
  return {
    min: sorted[0] ?? 0,
    median,
    max: sorted[sorted.length - 1] ?? 0,
  };
}

export function computeSiblingBaseline(
  curves: SpectrumCurve[],
  colA: number,
  colB: number,
  target?: CurveComparison | null,
  maxSiblingPairs = 160,
): SiblingBaseline | null {
  if (curves.length < 3) return null;
  const lo = Math.min(colA, colB);
  const hi = Math.max(colA, colB);
  const targetA = curves[colA];
  const targetB = curves[colB];
  const targetCmp =
    target ?? (targetA && targetB ? compareSpectraCurves(targetA, targetB) : null);
  if (!targetCmp) return null;

  const candidatePairs: Array<[number, number]> = [];
  for (let i = 0; i < curves.length - 1; i++) {
    if (i === lo && i + 1 === hi) continue;
    candidatePairs.push([i, i + 1]);
  }
  for (let i = 0; i < curves.length; i++) {
    for (let j = i + 2; j < curves.length; j++) {
      if (i === lo && j === hi) continue;
      candidatePairs.push([i, j]);
    }
  }

  const r2Vals: number[] = [];
  const relVals: number[] = [];
  const stride =
    candidatePairs.length > maxSiblingPairs
      ? candidatePairs.length / maxSiblingPairs
      : 1;
  const limit = Math.min(candidatePairs.length, maxSiblingPairs);
  for (let k = 0; k < limit; k++) {
    const idx = Math.floor(k * stride);
    const pair = candidatePairs[idx];
    if (!pair) continue;
    const [i, j] = pair;
    const ci = curves[i];
    const cj = curves[j];
    if (!ci || !cj) continue;
    const cmp = compareSpectraCurves(ci, cj, 180, false);
    if (!cmp) continue;
    r2Vals.push(cmp.secondDiffR);
    relVals.push(cmp.relMaxResidual);
  }
  if (r2Vals.length === 0) return null;

  const secondDiffR = summarizeRange(r2Vals);
  const relMaxResidual = summarizeRange(relVals);
  const residualSeparationFactor =
    relMaxResidual.median > 0
      ? relMaxResidual.median / Math.max(targetCmp.relMaxResidual, 1e-16)
      : null;

  const isNoiseOutlier =
    targetCmp.secondDiffR >= 0.9 &&
    targetCmp.secondDiffR - secondDiffR.median >= 0.05;
  const isResidualOutlier =
    relMaxResidual.median > 0 &&
    targetCmp.relMaxResidual <= relMaxResidual.median * 0.01 &&
    targetCmp.relMaxResidual <= 1e-4;

  let calibratedNote: string;
  if (isResidualOutlier) {
    calibratedNote = `Target relMaxResidual (${targetCmp.relMaxResidual.toExponential(2)}) is >100x below sibling-pair median (${relMaxResidual.median.toExponential(2)}) across ${r2Vals.length} sibling pair(s).`;
  } else if (secondDiffR.median >= 0.88 && !isNoiseOutlier) {
    calibratedNote = `Caution: sibling pairs in this sheet already have high second-difference r2 (median ${secondDiffR.median.toFixed(4)}, max ${secondDiffR.max.toFixed(4)}) and comparable relMaxResidual (median ${relMaxResidual.median.toExponential(2)} vs target ${targetCmp.relMaxResidual.toExponential(2)}); high r2 alone is not evidence of duplication on smooth spectra.`;
  } else if (isNoiseOutlier) {
    calibratedNote = `Target secondDiffR (${targetCmp.secondDiffR.toFixed(4)}) exceeds sibling-pair median (${secondDiffR.median.toFixed(4)}) across ${r2Vals.length} sibling pair(s).`;
  } else {
    calibratedNote = `Target pair falls within the sibling-pair distribution (n=${r2Vals.length}, median r2=${secondDiffR.median.toFixed(4)}, median relMaxResidual=${relMaxResidual.median.toExponential(2)}).`;
  }

  return {
    pairCount: r2Vals.length,
    secondDiffR,
    relMaxResidual,
    residualSeparationFactor,
    isNoiseOutlier,
    isResidualOutlier,
    calibratedNote,
  };
}

interface GridCacheEntry {
  gridId: number;
  xs: Float64Array;
  alignedX: Float64Array;
  n: number;
}

interface PreparedSweepCurve {
  curve: SpectrumCurve;
  sorted: CurvePoint[];
  gridId: number;
  n: number;
  y: Float64Array;
  yc: Float64Array;
  mean: number;
  variance: number;
  ySpan: number;
  isConstant: boolean;
  d1c: Float64Array;
  d1Var: number;
  d2c: Float64Array;
  d2Var: number;
  hasOscillatingNoise: boolean;
}

function buildPreparedSweepCurve(
  curve: SpectrumCurve,
  sorted: CurvePoint[],
  grid: GridCacheEntry,
): PreparedSweepCurve {
  const n = grid.n;
  const y = new Float64Array(n);
  let minY = Infinity;
  let maxY = -Infinity;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const yi = interpolateAt(sorted, grid.alignedX[i] ?? 0);
    y[i] = yi;
    sum += yi;
    if (yi < minY) minY = yi;
    if (yi > maxY) maxY = yi;
  }
  const isConstant = maxY === minY;
  const mean = sum / n;
  const yc = new Float64Array(n);
  let variance = 0;
  for (let i = 0; i < n; i++) {
    const d = (y[i] ?? 0) - mean;
    yc[i] = d;
    variance += d * d;
  }

  const d1Len = n - 1;
  const d1 = new Float64Array(d1Len);
  let d1Sum = 0;
  for (let i = 0; i < d1Len; i++) {
    const v = (y[i + 1] ?? 0) - (y[i] ?? 0);
    d1[i] = v;
    d1Sum += v;
  }
  const d1Mean = d1Len > 0 ? d1Sum / d1Len : 0;
  const d1c = new Float64Array(d1Len);
  let d1Var = 0;
  for (let i = 0; i < d1Len; i++) {
    const d = (d1[i] ?? 0) - d1Mean;
    d1c[i] = d;
    d1Var += d * d;
  }

  const d2Len = Math.max(0, n - 2);
  const d2 = new Float64Array(d2Len);
  let d2Sum = 0;
  let signChanges = 0;
  for (let i = 0; i < d2Len; i++) {
    const v = (y[i + 2] ?? 0) - 2 * (y[i + 1] ?? 0) + (y[i] ?? 0);
    d2[i] = v;
    d2Sum += v;
    if (i > 0) {
      const prev = d2[i - 1] ?? 0;
      if ((v > 0 && prev < 0) || (v < 0 && prev > 0)) signChanges++;
    }
  }
  const d2Mean = d2Len > 0 ? d2Sum / d2Len : 0;
  const d2c = new Float64Array(d2Len);
  let d2Var = 0;
  for (let i = 0; i < d2Len; i++) {
    const d = (d2[i] ?? 0) - d2Mean;
    d2c[i] = d;
    d2Var += d * d;
  }
  const hasOscillatingNoise =
    signChanges >= Math.max(4, Math.floor(d2Len * 0.15));

  return {
    curve,
    sorted,
    gridId: grid.gridId,
    n,
    y,
    yc,
    mean,
    variance,
    ySpan: maxY - minY,
    isConstant,
    d1c,
    d1Var,
    d2c,
    d2Var,
    hasOscillatingNoise,
  };
}

function summarizeSortedPair(
  colA: number,
  colB: number,
  curveA: SpectrumCurve,
  aSorted: CurvePoint[],
  curveB: SpectrumCurve,
  bSorted: CurvePoint[],
  samples: number,
): SweptPairSummary | null {
  const aFirst = aSorted[0];
  const bFirst = bSorted[0];
  const aLast = aSorted[aSorted.length - 1];
  const bLast = bSorted[bSorted.length - 1];
  if (!aFirst || !bFirst || !aLast || !bLast) return null;
  const xMin = Math.max(aFirst.x, bFirst.x);
  const xMax = Math.min(aLast.x, bLast.x);
  if (xMax <= xMin) return null;

  const n = Math.min(
    samples,
    Math.max(24, Math.min(aSorted.length, bSorted.length)),
  );
  const yA: number[] = Array.from({ length: n }, () => 0);
  const yB: number[] = Array.from({ length: n }, () => 0);
  let minA = Infinity;
  let maxA = -Infinity;
  let minB = Infinity;
  let maxB = -Infinity;
  let sumA = 0;
  let sumB = 0;
  const spanX = xMax - xMin;
  const denom = n - 1;
  for (let i = 0; i < n; i++) {
    const x = xMin + (spanX * i) / denom;
    const ya = interpolateAt(aSorted, x);
    const yb = interpolateAt(bSorted, x);
    yA[i] = ya;
    yB[i] = yb;
    sumA += ya;
    sumB += yb;
    if (ya < minA) minA = ya;
    if (ya > maxA) maxA = ya;
    if (yb < minB) minB = yb;
    if (yb > maxB) maxB = yb;
  }
  if (maxA === minA || maxB === minB) return null;
  const meanA = sumA / n;
  const meanB = sumB / n;
  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < n; i++) {
    const da = (yA[i] ?? 0) - meanA;
    const db = (yB[i] ?? 0) - meanB;
    cov += db * da;
    varA += da * da;
    varB += db * db;
  }
  if (!(varB > 0)) return null;
  const slope = cov / varB;
  const intercept = meanA - slope * meanB;
  let maxAbsResidual = 0;
  let sumRes2 = 0;
  for (let i = 0; i < n; i++) {
    const ya = yA[i] ?? 0;
    const yb = yB[i] ?? 0;
    const r = ya - (slope * yb + intercept);
    const absR = Math.abs(r);
    if (absR > maxAbsResidual) maxAbsResidual = absR;
    sumRes2 += r * r;
  }
  const ySpan = maxA - minA;
  const rmseAffine = Math.sqrt(sumRes2 / n);
  const relMaxResidual = ySpan > 0 ? maxAbsResidual / ySpan : 0;
  const relRmse = ySpan > 0 ? rmseAffine / ySpan : 0;
  const d2A = diff2(yA);
  const d2B = diff2(yB);
  let signChanges = 0;
  for (let i = 1; i < d2A.length; i++) {
    const cur = d2A[i] ?? 0;
    const prev = d2A[i - 1] ?? 0;
    if ((cur > 0 && prev < 0) || (cur < 0 && prev > 0)) signChanges++;
  }
  const hasOscillatingNoise =
    signChanges >= Math.max(4, Math.floor(d2A.length * 0.15));
  const pearsonR = varA > 0 && varB > 0 ? cov / Math.sqrt(varA * varB) : 0;
  const firstDiffR = pearson(diff1(yA), diff1(yB));
  const secondDiffR = pearson(d2A, d2B);
  const verdict: CurveComparison["verdict"] =
    hasOscillatingNoise &&
    (secondDiffR >= 0.88 || (pearsonR >= 0.9992 && firstDiffR >= 0.95))
      ? "LIKELY_CLONED_NOISE"
      : secondDiffR >= 0.6 || pearsonR >= 0.99
        ? "HIGHLY_SIMILAR"
        : "DISTINCT";
  return {
    colA,
    colB,
    curveA: curveA.label,
    curveB: curveB.label,
    slope,
    intercept,
    pearsonR,
    firstDiffR,
    secondDiffR,
    maxAbsResidual,
    relMaxResidual,
    relRmse,
    verdict,
  };
}

export function sweepSpectraPairs(
  curves: SpectrumCurve[],
  maxFlagged = 25,
): SpectraSweepResult {
  const samples = 180;
  const gridBuckets = new Map<string, GridCacheEntry[]>();
  let nextGridId = 0;
  const prepared: Array<PreparedSweepCurve | null> = Array.from(
    { length: curves.length },
    () => null,
  );

  for (let i = 0; i < curves.length; i++) {
    const curve = curves[i];
    if (!curve || curve.points.length < 8) continue;
    const sorted = curve.points.toSorted((p, q) => p.x - q.x);
    const len = sorted.length;
    const first = sorted[0];
    const mid = sorted[len >> 1];
    const last = sorted[len - 1];
    if (!first || !mid || !last || last.x <= first.x) continue;

    const sig = `${len}:${first.x}:${mid.x}:${last.x}`;
    let bucket = gridBuckets.get(sig);
    if (!bucket) {
      bucket = [];
      gridBuckets.set(sig, bucket);
    }
    let matchedGrid: GridCacheEntry | undefined;
    for (const entry of bucket) {
      let same = true;
      for (let k = 0; k < len; k++) {
        if ((sorted[k]?.x ?? 0) !== (entry.xs[k] ?? 0)) {
          same = false;
          break;
        }
      }
      if (same) {
        matchedGrid = entry;
        break;
      }
    }
    if (!matchedGrid) {
      const xs = new Float64Array(len);
      for (let k = 0; k < len; k++) xs[k] = sorted[k]?.x ?? 0;
      const n = Math.min(samples, Math.max(24, len));
      const alignedX = new Float64Array(n);
      const xMin = first.x;
      const xSpan = last.x - xMin;
      const denom = n - 1;
      for (let k = 0; k < n; k++) alignedX[k] = xMin + (xSpan * k) / denom;
      matchedGrid = { gridId: nextGridId++, xs, alignedX, n };
      bucket.push(matchedGrid);
    }
    prepared[i] = buildPreparedSweepCurve(curve, sorted, matchedGrid);
  }

  const all: SweptPairSummary[] = [];
  for (let i = 0; i < curves.length; i++) {
    const pa = prepared[i];
    if (!pa || pa.isConstant) continue;
    for (let j = i + 1; j < curves.length; j++) {
      const pb = prepared[j];
      if (!pb || pb.isConstant) continue;
      if (pa.gridId === pb.gridId) {
        const varB = pb.variance;
        if (!(varB > 0)) continue;
        const n = pa.n;
        const ycA = pa.yc;
        const ycB = pb.yc;
        let cov = 0;
        for (let k = 0; k < n; k++) {
          cov += (ycB[k] ?? 0) * (ycA[k] ?? 0);
        }
        const slope = cov / varB;
        const intercept = pa.mean - slope * pb.mean;
        const yA = pa.y;
        const yB = pb.y;
        let maxAbsResidual = 0;
        let sumRes2 = 0;
        for (let k = 0; k < n; k++) {
          const r = (yA[k] ?? 0) - (slope * (yB[k] ?? 0) + intercept);
          const absR = Math.abs(r);
          if (absR > maxAbsResidual) maxAbsResidual = absR;
          sumRes2 += r * r;
        }
        const ySpan = pa.ySpan;
        const rmseAffine = Math.sqrt(sumRes2 / n);
        const relMaxResidual = ySpan > 0 ? maxAbsResidual / ySpan : 0;
        const relRmse = ySpan > 0 ? rmseAffine / ySpan : 0;
        const pearsonR = pa.variance > 0 ? cov / Math.sqrt(pa.variance * varB) : 0;

        let firstDiffR = 0;
        if (pa.d1Var > 0 && pb.d1Var > 0) {
          let num1 = 0;
          const d1cA = pa.d1c;
          const d1cB = pb.d1c;
          for (let k = 0; k < d1cA.length; k++) {
            num1 += (d1cA[k] ?? 0) * (d1cB[k] ?? 0);
          }
          firstDiffR = num1 / Math.sqrt(pa.d1Var * pb.d1Var);
        }

        let secondDiffR = 0;
        if (pa.d2Var > 0 && pb.d2Var > 0) {
          let num2 = 0;
          const d2cA = pa.d2c;
          const d2cB = pb.d2c;
          for (let k = 0; k < d2cA.length; k++) {
            num2 += (d2cA[k] ?? 0) * (d2cB[k] ?? 0);
          }
          secondDiffR = num2 / Math.sqrt(pa.d2Var * pb.d2Var);
        }

        const verdict: CurveComparison["verdict"] =
          pa.hasOscillatingNoise &&
          (secondDiffR >= 0.88 || (pearsonR >= 0.9992 && firstDiffR >= 0.95))
            ? "LIKELY_CLONED_NOISE"
            : secondDiffR >= 0.6 || pearsonR >= 0.99
              ? "HIGHLY_SIMILAR"
              : "DISTINCT";

        all.push({
          colA: i,
          colB: j,
          curveA: pa.curve.label,
          curveB: pb.curve.label,
          slope,
          intercept,
          pearsonR,
          firstDiffR,
          secondDiffR,
          maxAbsResidual,
          relMaxResidual,
          relRmse,
          verdict,
        });
      } else {
        const cmp = summarizeSortedPair(i, j, pa.curve, pa.sorted, pb.curve, pb.sorted, samples);
        if (cmp) all.push(cmp);
      }
    }
  }
  if (all.length === 0) {
    return {
      curveCount: curves.length,
      pairsChecked: 0,
      normalPairCount: 0,
      normalBaseline: null,
      flaggedPairs: [],
      duplicateGroups: clusterDuplicateGroups([]),
    };
  }

  const allRelMedian = summarizeRange(all.map((p) => p.relMaxResidual)).median;
  const allR2Median = summarizeRange(all.map((p) => p.secondDiffR)).median;

  const isFlagged = (p: SweptPairSummary) =>
    p.relMaxResidual <= 1e-4 ||
    (allRelMedian > 0 &&
      p.relMaxResidual <= allRelMedian * 0.01 &&
      p.secondDiffR >= 0.98) ||
    (p.verdict === "LIKELY_CLONED_NOISE" &&
      p.secondDiffR - allR2Median >= 0.08 &&
      (allRelMedian <= 0 || p.relMaxResidual <= allRelMedian * 0.25));

  const flagged = all
    .filter(isFlagged)
    .toSorted((a, b) => a.relMaxResidual - b.relMaxResidual);
  const normal = all.filter((p) => !isFlagged(p));

  const duplicateGroups = clusterDuplicateGroups(
    flagged.map((p) => ({
      a: p.curveA,
      b: p.curveB,
      conditionA: p.curveA,
      conditionB: p.curveB,
      scaleFactor: p.slope,
      maxResidual: p.maxAbsResidual,
    })),
  );

  return {
    curveCount: curves.length,
    pairsChecked: all.length,
    normalPairCount: normal.length,
    normalBaseline:
      normal.length > 0
        ? {
            secondDiffR: summarizeRange(normal.map((p) => p.secondDiffR)),
            relMaxResidual: summarizeRange(normal.map((p) => p.relMaxResidual)),
          }
        : null,
    flaggedPairs: flagged.slice(0, maxFlagged),
    duplicateGroups,
  };
}

function basePeak(
  x: number,
  center: number,
  amp: number,
  width: number,
): number {
  return amp * Math.exp(-Math.pow((x - center) / width, 2));
}

export function buildSampleSpectraCurves(): SpectrumCurve[] {
  const n = 160;
  const noise: number[] = [];
  let seed = 1337;
  for (let i = 0; i < n; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    noise.push(((seed / 4294967295) - 0.5) * 4.2);
  }
  const indepNoise: number[] = [];
  let seed2 = 90210;
  for (let i = 0; i < n; i++) {
    seed2 = (seed2 * 1664525 + 1013904223) >>> 0;
    indepNoise.push(((seed2 / 4294967295) - 0.5) * 4.2);
  }

  const traceA: CurvePoint[] = [];
  const traceBCloned: CurvePoint[] = [];
  const traceCControl: CurvePoint[] = [];

  for (let i = 0; i < n; i++) {
    const x = 2800 + (i * 460) / (n - 1);
    const signal =
      18 +
      basePeak(x, 3020, 42, 65) +
      basePeak(x, 3165, 29, 55) +
      0.012 * (x - 2800);
    const nVal = noise[i] ?? 0;
    const indepVal = indepNoise[i] ?? 0;
    traceA.push({ x, y: signal + nVal });
    traceBCloned.push({ x, y: signal * 1.18 + 26.4 + nVal * 1.18 });
    traceCControl.push({
      x,
      y: signal * 1.12 + 52.0 + indepVal * 1.15,
    });
  }

  return [
    {
      id: "sample-a",
      label: "Trace A (-0.31 V)",
      source: "Built-in Raman / XRD noise demo",
      points: traceA,
    },
    {
      id: "sample-b",
      label: "Trace B (-0.51 V · cloned noise)",
      source: "Built-in Raman / XRD noise demo",
      points: traceBCloned,
    },
    {
      id: "sample-c",
      label: "Trace C (-0.71 V · independent noise control)",
      source: "Built-in Raman / XRD noise demo",
      points: traceCControl,
    },
  ];
}
