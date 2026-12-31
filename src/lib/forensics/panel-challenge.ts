export interface GrayImage {
  width: number;
  height: number;
  data: Float32Array;
}

export interface PixelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type PixelChallengeStatus =
  | "beats_displaced_controls"
  | "inconclusive"
  | "overlapping_bounds"
  | "insufficient_support"
  | "flat_target";

export interface PixelChallengeResult {
  status: PixelChallengeStatus;
  pixels: number;
  centerR: number | null;
  maxControlR: number | null;
  margin: number | null;
  controls: Array<number | null>;
  quadrants: [number | null, number | null, number | null, number | null];
  quadrantMinR: number | null;
  highPassR?: number | null | undefined;
  flipH: boolean;
  flipV: boolean;
  note: string;
}

function at(arr: ArrayLike<number>, i: number): number {
  return arr[i] ?? 0;
}

export function rgbaToGray(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): GrayImage {
  const n = width * height;
  const data = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    data[i] = 0.299 * at(rgba, o) + 0.587 * at(rgba, o + 1) + 0.114 * at(rgba, o + 2);
  }
  return { width, height, data };
}

function boxesOverlap(a: PixelBox, b: PixelBox): boolean {
  return (
    Math.max(a.x, b.x) < Math.min(a.x + a.w, b.x + b.w) &&
    Math.max(a.y, b.y) < Math.min(a.y + a.h, b.y + b.h)
  );
}

function sampleBilinear(img: GrayImage, sx: number, sy: number): number {
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const x1 = Math.min(img.width - 1, x0 + 1);
  const y1 = Math.min(img.height - 1, y0 + 1);
  const fx = sx - x0;
  const fy = sy - y0;
  const row0 = y0 * img.width;
  const row1 = y1 * img.width;
  const v00 = at(img.data, row0 + x0);
  const v10 = at(img.data, row0 + x1);
  const v01 = at(img.data, row1 + x0);
  const v11 = at(img.data, row1 + x1);
  return (
    v00 * (1 - fx) * (1 - fy) +
    v10 * fx * (1 - fy) +
    v01 * (1 - fx) * fy +
    v11 * fx * fy
  );
}

function corrMasked(
  left: Float64Array,
  right: Float64Array,
  count: number,
  minStd: number,
  minPoints: number,
): number | null {
  if (count < minPoints) return null;
  let ml = 0;
  let mr = 0;
  for (let i = 0; i < count; i++) {
    ml += at(left, i);
    mr += at(right, i);
  }
  ml /= count;
  mr /= count;
  let num = 0;
  let sl = 0;
  let sr = 0;
  for (let i = 0; i < count; i++) {
    const dl = at(left, i) - ml;
    const dr = at(right, i) - mr;
    num += dl * dr;
    sl += dl * dl;
    sr += dr * dr;
  }
  const stdL = Math.sqrt(sl / count);
  const stdR = Math.sqrt(sr / count);
  if (stdL < minStd || stdR < minStd) return null;
  return num / Math.sqrt(sl * sr);
}

export function challengePanelMatch(
  imgA: GrayImage,
  imgB: GrayImage,
  boxA: PixelBox,
  boxB: PixelBox,
  options: {
    sameImage: boolean;
    flipH?: boolean | undefined;
    flipV?: boolean | undefined;
    shiftRadii?: number[] | undefined;
    minSupport?: number | undefined;
    minStd?: number | undefined;
  },
): PixelChallengeResult {
  const flipH = Boolean(options.flipH);
  const flipV = Boolean(options.flipV);
  const radii = options.shiftRadii ?? [4, 12];
  let maxRadius = 0;
  for (let i = 0; i < radii.length; i++) {
    const rv = radii[i] ?? 0;
    if (rv > maxRadius) maxRadius = rv;
  }
  const minSupport = options.minSupport ?? 256;
  const minStd = options.minStd ?? 5;

  if (options.sameImage && boxesOverlap(boxA, boxB)) {
    return {
      status: "overlapping_bounds",
      pixels: 0,
      centerR: null,
      maxControlR: null,
      margin: null,
      controls: [],
      quadrants: [null, null, null, null],
      quadrantMinR: null,
      flipH,
      flipV,
      note: "Candidate boxes intersect on the same image; overlapping self-crops are rejected.",
    };
  }

  const bxStart = Math.max(maxRadius, Math.floor(boxB.x));
  const byStart = Math.max(maxRadius, Math.floor(boxB.y));
  const bxEnd = Math.min(imgB.width - maxRadius, Math.floor(boxB.x + boxB.w));
  const byEnd = Math.min(imgB.height - maxRadius, Math.floor(boxB.y + boxB.h));
  const bw = Math.max(0, bxEnd - bxStart);
  const bh = Math.max(0, byEnd - byStart);
  if (bw < 8 || bh < 8 || boxA.w <= 1 || boxA.h <= 1) {
    return {
      status: "insufficient_support",
      pixels: 0,
      centerR: null,
      maxControlR: null,
      margin: null,
      controls: [],
      quadrants: [null, null, null, null],
      quadrantMinR: null,
      flipH,
      flipV,
      note: "Region too small or too close to image edge for displaced shift controls.",
    };
  }

  const capacity = bw * bh;
  const xs = new Int32Array(capacity);
  const ys = new Int32Array(capacity);
  const sampledA = new Float64Array(capacity);
  let pixels = 0;

  const spanBX = Math.max(1, boxB.w - 1);
  const spanBY = Math.max(1, boxB.h - 1);
  const spanAX = Math.max(1, boxA.w - 1);
  const spanAY = Math.max(1, boxA.h - 1);

  for (let y = byStart; y < byEnd; y++) {
    const tyRaw = (y - boxB.y) / spanBY;
    const ty = flipV ? 1 - tyRaw : tyRaw;
    const sy = boxA.y + ty * spanAY;
    if (sy < 0 || sy > imgA.height - 1) continue;
    for (let x = bxStart; x < bxEnd; x++) {
      const txRaw = (x - boxB.x) / spanBX;
      const tx = flipH ? 1 - txRaw : txRaw;
      const sx = boxA.x + tx * spanAX;
      if (sx < 0 || sx > imgA.width - 1) continue;
      xs[pixels] = x;
      ys[pixels] = y;
      sampledA[pixels] = sampleBilinear(imgA, sx, sy);
      pixels++;
    }
  }

  if (pixels < minSupport) {
    return {
      status: "insufficient_support",
      pixels,
      centerR: null,
      maxControlR: null,
      margin: null,
      controls: [],
      quadrants: [null, null, null, null],
      quadrantMinR: null,
      flipH,
      flipV,
      note: `Only ${pixels} interior pixels available (minimum ${minSupport} required).`,
    };
  }

  let meanA = 0;
  for (let i = 0; i < pixels; i++) meanA += at(sampledA, i);
  meanA /= pixels;
  const centeredA = new Float64Array(pixels);
  let ssA = 0;
  for (let i = 0; i < pixels; i++) {
    const da = at(sampledA, i) - meanA;
    centeredA[i] = da;
    ssA += da * da;
  }
  const stdA = Math.sqrt(ssA / pixels);
  if (stdA < minStd) {
    return {
      status: "flat_target",
      pixels,
      centerR: null,
      maxControlR: null,
      margin: null,
      controls: [],
      quadrants: [null, null, null, null],
      quadrantMinR: null,
      flipH,
      flipV,
      note: "Low-variance or flat background target (grayscale SD < 5); correlation is unreliable.",
    };
  }
  const imgW = imgB.width;
  const imgData = imgB.data;
  const minPoints = Math.min(100, minSupport);
  const scoreShift = (dx: number, dy: number): number | null => {
    if (pixels < minPoints) return null;
    let mr = 0;
    for (let i = 0; i < pixels; i++) {
      mr += at(imgData, (at(ys, i) + dy) * imgW + (at(xs, i) + dx));
    }
    mr /= pixels;
    let num = 0;
    let sr = 0;
    for (let i = 0; i < pixels; i++) {
      const dr = at(imgData, (at(ys, i) + dy) * imgW + (at(xs, i) + dx)) - mr;
      num += at(centeredA, i) * dr;
      sr += dr * dr;
    }
    const stdR = Math.sqrt(sr / pixels);
    if (stdR < minStd) return null;
    return num / Math.sqrt(ssA * sr);
  };

  const centerR = scoreShift(0, 0);
  if (centerR === null) {
    return {
      status: "flat_target",
      pixels,
      centerR: null,
      maxControlR: null,
      margin: null,
      controls: [],
      quadrants: [null, null, null, null],
      quadrantMinR: null,
      flipH,
      flipV,
      note: "Low-variance or flat background target (grayscale SD < 5); correlation is unreliable.",
    };
  }

  const controls: Array<number | null> = [];
  for (const d of radii) {
    for (const dx of [-d, 0, d]) {
      for (const dy of [-d, 0, d]) {
        if (dx === 0 && dy === 0) continue;
        controls.push(scoreShift(dx, dy));
      }
    }
  }

  const midX = boxB.x + boxB.w / 2;
  const midY = boxB.y + boxB.h / 2;
  const qLeft = new Float64Array(pixels);
  const qRight = new Float64Array(pixels);
  const quadrants: [number | null, number | null, number | null, number | null] = [
    null,
    null,
    null,
    null,
  ];
  let qIdx = 0;
  for (const top of [true, false]) {
    for (const leftSide of [true, false]) {
      let c = 0;
      for (let i = 0; i < pixels; i++) {
        const py = at(ys, i);
        const px = at(xs, i);
        if ((py < midY) === top && (px < midX) === leftSide) {
          qLeft[c] = at(sampledA, i);
          qRight[c] = at(imgB.data, py * imgB.width + px);
          c++;
        }
      }
      quadrants[qIdx++] = corrMasked(qLeft, qRight, c, minStd, 40);
    }
  }

  let maxControlR: number | null = null;
  let validControlCount = 0;
  for (let i = 0; i < controls.length; i++) {
    const c = controls[i];
    if (c !== null && c !== undefined) {
      validControlCount++;
      if (maxControlR === null || c > maxControlR) maxControlR = c;
    }
  }
  const margin = maxControlR !== null ? centerR - maxControlR : null;
  let quadrantMinR: number | null = null;
  for (let i = 0; i < quadrants.length; i++) {
    const q = quadrants[i];
    if (q !== null && q !== undefined) {
      if (quadrantMinR === null || q < quadrantMinR) quadrantMinR = q;
    }
  }

  let highPassR: number | null = null;
  if (bw >= 6 && bh >= 6) {
    const gridA = new Float64Array(bw * bh);
    gridA.fill(Number.NaN);
    for (let i = 0; i < pixels; i++) {
      const gx = at(xs, i) - bxStart;
      const gy = at(ys, i) - byStart;
      if (gx >= 0 && gx < bw && gy >= 0 && gy < bh) {
        gridA[gy * bw + gx] = at(sampledA, i);
      }
    }
    const hpCap = (bw - 2) * (bh - 2);
    const hpLeft = new Float64Array(hpCap);
    const hpRight = new Float64Array(hpCap);
    let hpCount = 0;
    for (let gy = 1; gy < bh - 1; gy++) {
      const py = byStart + gy;
      const rowA = gy * bw;
      const rowB = py * imgW;
      for (let gx = 1; gx < bw - 1; gx++) {
        const idxA = rowA + gx;
        const cA = at(gridA, idxA);
        const lA = at(gridA, idxA - 1);
        const rA = at(gridA, idxA + 1);
        const uA = at(gridA, idxA - bw);
        const dA = at(gridA, idxA + bw);
        if (
          !Number.isFinite(cA) ||
          !Number.isFinite(lA) ||
          !Number.isFinite(rA) ||
          !Number.isFinite(uA) ||
          !Number.isFinite(dA)
        ) {
          continue;
        }
        const px = bxStart + gx;
        const idxB = rowB + px;
        hpLeft[hpCount] = 4 * cA - lA - rA - uA - dA;
        hpRight[hpCount] =
          4 * at(imgData, idxB) -
          at(imgData, idxB - 1) -
          at(imgData, idxB + 1) -
          at(imgData, idxB - imgW) -
          at(imgData, idxB + imgW);
        hpCount++;
      }
    }
    highPassR = corrMasked(hpLeft, hpRight, hpCount, 0.5, Math.min(64, minPoints));
  }

  const lowFreqOnlyGradient =
    highPassR !== null &&
    centerR >= 0.9 &&
    highPassR < 0.25 &&
    (margin === null || margin < 0.14);

  const allControlsValid = controls.length > 0 && validControlCount === controls.length;
  const beats =
    allControlsValid &&
    maxControlR !== null &&
    margin !== null &&
    centerR >= 0.8 &&
    centerR > maxControlR + 0.04 &&
    !lowFreqOnlyGradient;

  const hpTag = highPassR !== null ? `, high-pass r = ${highPassR.toFixed(4)}` : "";
  const note = lowFreqOnlyGradient
    ? `Center r = ${centerR.toFixed(4)} relies on low-frequency gradients/smears (3x3 high-pass r = ${highPassR !== null ? highPassR.toFixed(4) : "n/a"}, margin +${margin !== null ? margin.toFixed(4) : "n/a"}); fine-grain texture does not match.`
    : beats && maxControlR !== null && margin !== null
      ? `Center r = ${centerR.toFixed(4)} strictly beats all ${controls.length} displaced controls (max control ${maxControlR.toFixed(4)}, margin +${margin.toFixed(4)}${hpTag}).`
      : `Center r = ${centerR.toFixed(4)} does not cleanly separate from displaced shift controls (max control ${maxControlR !== null ? maxControlR.toFixed(4) : "n/a"}${hpTag}). Smooth gradients, chart axes, or repeating templates can produce high raw correlation.`;

  return {
    status: beats ? "beats_displaced_controls" : "inconclusive",
    pixels,
    centerR,
    maxControlR,
    margin,
    controls,
    quadrants,
    quadrantMinR,
    highPassR,
    flipH,
    flipV,
    note,
  };
}

export interface CopyMoveHit {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  w: number;
  h: number;
  score: number;
  flipped: boolean;
  flippedV: boolean;
  challenge: PixelChallengeResult;
}

export function resizeGrayImage(
  img: GrayImage,
  targetW: number,
  targetH: number,
): GrayImage {
  const w = Math.max(1, Math.round(targetW));
  const h = Math.max(1, Math.round(targetH));
  if (w === img.width && h === img.height) return img;
  const out = new Float32Array(w * h);
  const scaleX = img.width / w;
  const scaleY = img.height / h;
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.max(0, (y + 0.5) * scaleY - 0.5));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.max(0, (x + 0.5) * scaleX - 0.5));
      out[y * w + x] = sampleBilinear(img, sx, sy);
    }
  }
  return { width: w, height: h, data: out };
}

export interface CompositeSubPanel extends PixelBox {
  mean: number;
  std: number;
  whiteFraction: number;
}

function estimateLightGutterThreshold(img: GrayImage): number | null {
  const hist = new Int32Array(256);
  const total = img.width * img.height;
  if (total === 0) return null;
  for (let i = 0; i < total; i++) {
    const v = Math.max(0, Math.min(255, Math.round(at(img.data, i))));
    hist[v] = (hist[v] ?? 0) + 1;
  }
  const target = Math.floor(total * 0.95);
  let acc = 0;
  let p95 = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v] ?? 0;
    if (acc >= target) {
      p95 = v;
      break;
    }
  }
  if (p95 < 200) return null;
  return Math.max(215, p95 - 18);
}

function isGutterRow(
  img: GrayImage,
  y: number,
  x0: number,
  x1: number,
  gutterThresh: number,
): boolean {
  const span = x1 - x0;
  if (span <= 0) return true;
  const rowOff = y * img.width;
  let light = 0;
  for (let x = x0; x < x1; x++) {
    if (at(img.data, rowOff + x) >= gutterThresh) light++;
  }
  return light / span >= 0.96;
}

function isGutterCol(
  img: GrayImage,
  x: number,
  y0: number,
  y1: number,
  gutterThresh: number,
): boolean {
  const span = y1 - y0;
  if (span <= 0) return true;
  let light = 0;
  for (let y = y0; y < y1; y++) {
    if (at(img.data, y * img.width + x) >= gutterThresh) light++;
  }
  return light / span >= 0.96;
}

function splitBoxRecursively(
  img: GrayImage,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  gutterThresh: number,
  depth: number,
  out: PixelBox[],
): void {
  let left = x0;
  let right = x1;
  let top = y0;
  let bottom = y1;

  while (top < bottom && isGutterRow(img, top, left, right, gutterThresh)) top++;
  while (bottom > top && isGutterRow(img, bottom - 1, left, right, gutterThresh)) bottom--;
  while (left < right && isGutterCol(img, left, top, bottom, gutterThresh)) left++;
  while (right > left && isGutterCol(img, right - 1, top, bottom, gutterThresh)) right--;

  const bw = right - left;
  const bh = bottom - top;
  if (bw < 32 || bh < 24) return;
  if (depth >= 6) {
    out.push({ x: left, y: top, w: bw, h: bh });
    return;
  }

  const minGutter = 3;

  const hSplits: Array<[number, number]> = [];
  let segStart = top;
  let y = top;
  while (y < bottom) {
    if (isGutterRow(img, y, left, right, gutterThresh)) {
      let runEnd = y + 1;
      while (runEnd < bottom && isGutterRow(img, runEnd, left, right, gutterThresh)) {
        runEnd++;
      }
      if (runEnd - y >= minGutter) {
        if (y > segStart) hSplits.push([segStart, y]);
        segStart = runEnd;
      }
      y = runEnd;
    } else {
      y++;
    }
  }
  if (hSplits.length > 0) {
    if (bottom > segStart) hSplits.push([segStart, bottom]);
    if (hSplits.length >= 2) {
      for (const [sy0, sy1] of hSplits) {
        splitBoxRecursively(img, left, sy0, right, sy1, gutterThresh, depth + 1, out);
      }
      return;
    }
  }

  const vSplits: Array<[number, number]> = [];
  let xStart = left;
  let x = left;
  while (x < right) {
    if (isGutterCol(img, x, top, bottom, gutterThresh)) {
      let runEnd = x + 1;
      while (runEnd < right && isGutterCol(img, runEnd, top, bottom, gutterThresh)) {
        runEnd++;
      }
      if (runEnd - x >= minGutter) {
        if (x > xStart) vSplits.push([xStart, x]);
        xStart = runEnd;
      }
      x = runEnd;
    } else {
      x++;
    }
  }
  if (vSplits.length > 0) {
    if (right > xStart) vSplits.push([xStart, right]);
    if (vSplits.length >= 2) {
      for (const [sx0, sx1] of vSplits) {
        splitBoxRecursively(img, sx0, top, sx1, bottom, gutterThresh, depth + 1, out);
      }
      return;
    }
  }

  out.push({ x: left, y: top, w: bw, h: bh });
}

export function segmentCompositeSubPanels(img: GrayImage): CompositeSubPanel[] {
  if (img.width < 80 || img.height < 80) return [];
  const gutterThresh = estimateLightGutterThreshold(img);
  if (gutterThresh === null) return [];

  const rawBoxes: PixelBox[] = [];
  splitBoxRecursively(img, 0, 0, img.width, img.height, gutterThresh, 0, rawBoxes);
  if (rawBoxes.length < 2) return [];

  const totalArea = img.width * img.height;
  const panels: CompositeSubPanel[] = [];

  for (const box of rawBoxes) {
    const area = box.w * box.h;
    if (box.w < 48 || box.h < 36 || area < 2000 || area > totalArea * 0.72) {
      continue;
    }
    const aspect = Math.max(box.w / box.h, box.h / box.w);
    if (aspect > 5) continue;

    const padX = Math.max(2, Math.round(box.w * 0.05));
    const padY = Math.max(2, Math.round(box.h * 0.05));
    const ix = box.x + padX;
    const iy = box.y + padY;
    const iw = box.w - 2 * padX;
    const ih = box.h - 2 * padY;
    if (iw < 40 || ih < 30) continue;

    const count = iw * ih;
    let sum = 0;
    let sumSq = 0;
    let lightCount = 0;
    for (let y = iy; y < iy + ih; y++) {
      const rowOff = y * img.width;
      for (let x = ix; x < ix + iw; x++) {
        const val = at(img.data, rowOff + x);
        sum += val;
        sumSq += val * val;
        if (val >= gutterThresh) lightCount++;
      }
    }
    const mean = sum / count;
    const variance = Math.max(0, sumSq / count - mean * mean);
    const std = Math.sqrt(variance);
    const whiteFraction = lightCount / count;
    if (std < 12 || mean >= 210 || whiteFraction >= 0.45) continue;

    panels.push({ x: ix, y: iy, w: iw, h: ih, mean, std, whiteFraction });
  }

  if (panels.length < 2) return [];
  return panels.toSorted((a, b) => b.w * b.h - a.w * a.h).slice(0, 36);
}

function buildPanelThumb16(
  img: GrayImage,
  box: PixelBox,
): { vec: Float32Array; flipH: Float32Array; flipV: Float32Array } | null {
  const n = 16;
  const vec = new Float32Array(n * n);
  let mean = 0;
  for (let ty = 0; ty < n; ty++) {
    const sy = box.y + ((ty + 0.5) * box.h) / n - 0.5;
    for (let tx = 0; tx < n; tx++) {
      const sx = box.x + ((tx + 0.5) * box.w) / n - 0.5;
      const val = sampleBilinear(
        img,
        Math.max(0, Math.min(img.width - 1, sx)),
        Math.max(0, Math.min(img.height - 1, sy)),
      );
      vec[ty * n + tx] = val;
      mean += val;
    }
  }
  mean /= n * n;
  let ss = 0;
  for (let i = 0; i < n * n; i++) {
    const d = (vec[i] ?? 0) - mean;
    vec[i] = d;
    ss += d * d;
  }
  const norm = Math.sqrt(ss);
  if (norm < 1e-4) return null;
  const invNorm = 1 / norm;
  const flipH = new Float32Array(n * n);
  const flipV = new Float32Array(n * n);
  for (let ty = 0; ty < n; ty++) {
    const rowOff = ty * n;
    const flipRowOff = (n - 1 - ty) * n;
    for (let tx = 0; tx < n; tx++) {
      const v = (vec[rowOff + tx] ?? 0) * invNorm;
      vec[rowOff + tx] = v;
      flipH[rowOff + (n - 1 - tx)] = v;
      flipV[flipRowOff + tx] = v;
    }
  }
  return { vec, flipH, flipV };
}

function scanCompositeSubPanelDuplicates(
  fullGray: GrayImage,
  fullScale: number,
  minScore: number,
): CopyMoveHit[] {
  const panels = segmentCompositeSubPanels(fullGray);
  if (panels.length < 2) return [];

  const thumbs = panels.map((panel) => buildPanelThumb16(fullGray, panel));
  const coarseThreshold = Math.max(0.76, minScore - 0.16);
  const hits: CopyMoveHit[] = [];

  for (let i = 0; i < panels.length; i++) {
    const a = panels[i];
    const ta = thumbs[i];
    if (!a || !ta) continue;
    const aspA = a.w / a.h;
    for (let j = i + 1; j < panels.length; j++) {
      const b = panels[j];
      const tb = thumbs[j];
      if (!b || !tb) continue;
      const aspB = b.w / b.h;
      if (Math.max(aspA / aspB, aspB / aspA) > 1.35) continue;
      if (Math.max(a.w / b.w, b.w / a.w) > 1.6 || Math.max(a.h / b.h, b.h / a.h) > 1.6) {
        continue;
      }

      let dotN = 0;
      let dotH = 0;
      let dotV = 0;
      for (let k = 0; k < 256; k++) {
        const av = ta.vec[k] ?? 0;
        dotN += av * (tb.vec[k] ?? 0);
        dotH += av * (tb.flipH[k] ?? 0);
        dotV += av * (tb.flipV[k] ?? 0);
      }

      const modes: Array<{ score: number; flipH: boolean; flipV: boolean }> = [
        { score: dotN, flipH: false, flipV: false },
        { score: dotH, flipH: true, flipV: false },
        { score: dotV, flipH: false, flipV: true },
      ].filter((m) => m.score >= coarseThreshold);
      if (modes.length === 0) continue;

      const commonW = Math.min(a.w, b.w);
      const commonH = Math.min(a.h, b.h);
      const boxA: PixelBox = {
        x: a.x + (a.w - commonW) / 2,
        y: a.y + (a.h - commonH) / 2,
        w: commonW,
        h: commonH,
      };
      const boxB: PixelBox = {
        x: b.x + (b.w - commonW) / 2,
        y: b.y + (b.h - commonH) / 2,
        w: commonW,
        h: commonH,
      };

      let bestHit: CopyMoveHit | null = null;
      for (const mode of modes) {
        const challenge = challengePanelMatch(fullGray, fullGray, boxA, boxB, {
          sameImage: true,
          flipH: mode.flipH,
          flipV: mode.flipV,
          minSupport: 160,
        });
        if (
          challenge.status === "beats_displaced_controls" &&
          challenge.centerR !== null &&
          challenge.centerR >= minScore &&
          challenge.margin !== null &&
          challenge.margin >= 0.08 &&
          challenge.quadrantMinR !== null &&
          challenge.quadrantMinR >= 0.7
        ) {
          if (!bestHit || challenge.centerR > bestHit.score) {
            bestHit = {
              x1: boxA.x / fullScale,
              y1: boxA.y / fullScale,
              x2: boxB.x / fullScale,
              y2: boxB.y / fullScale,
              w: commonW / fullScale,
              h: commonH / fullScale,
              score: challenge.centerR,
              flipped: mode.flipH,
              flippedV: mode.flipV,
              challenge,
            };
          }
        }
      }
      if (bestHit) hits.push(bestHit);
    }
  }

  return hits;
}

function hitsOverlapPair(a: CopyMoveHit, b: CopyMoveHit): boolean {
  const a1: PixelBox = { x: a.x1, y: a.y1, w: a.w, h: a.h };
  const a2: PixelBox = { x: a.x2, y: a.y2, w: a.w, h: a.h };
  const b1: PixelBox = { x: b.x1, y: b.y1, w: b.w, h: b.h };
  const b2: PixelBox = { x: b.x2, y: b.y2, w: b.w, h: b.h };
  return (
    (boxesOverlap(a1, b1) && boxesOverlap(a2, b2)) ||
    (boxesOverlap(a1, b2) && boxesOverlap(a2, b1))
  );
}

export function scanGrayCopyMove(
  source: GrayImage,
  options?: {
    maxHits?: number;
    minScore?: number;
  },
): CopyMoveHit[] {
  if (source.width < 32 || source.height < 32) return [];
  const maxHits = Math.max(1, Math.min(20, options?.maxHits ?? 8));
  const minScore = options?.minScore ?? 0.92;
  const maxDim = 240;
  const scale = Math.min(1, maxDim / Math.max(source.width, source.height));
  const w = Math.max(48, Math.round(source.width * scale));
  const h = Math.max(48, Math.round(source.height * scale));
  const small = resizeGrayImage(source, w, h);

  const pw = Math.max(16, Math.min(w - 8, Math.round(w * 0.14)));
  const ph = Math.min(pw, Math.max(16, Math.min(h - 8, Math.round(h * 0.14))));
  const step = Math.max(8, Math.round(pw * 0.5));

  const gx = Math.min(8, pw);
  const gy = Math.min(8, ph);
  const gLen = gx * gy;
  const binIdx = new Int32Array(pw * ph);
  const binInvSqrtCount = new Float32Array(gLen);
  const binCounts = new Int32Array(gLen);
  for (let py = 0; py < ph; py++) {
    const by = Math.floor((py * gy) / ph);
    const rowOff = py * pw;
    for (let px = 0; px < pw; px++) {
      const bx = Math.floor((px * gx) / pw);
      const bi = by * gx + bx;
      binIdx[rowOff + px] = bi;
      binCounts[bi] = (binCounts[bi] ?? 0) + 1;
    }
  }
  for (let bi = 0; bi < gLen; bi++) {
    const cnt = binCounts[bi] ?? 0;
    binInvSqrtCount[bi] = cnt > 0 ? 1 / Math.sqrt(cnt) : 0;
  }

  const projectCoarse = (vec: Float32Array): { coarse: Float32Array; resNorm: number } => {
    const coarse = new Float32Array(gLen);
    const pLen = vec.length;
    for (let k = 0; k < pLen; k++) {
      const bi = binIdx[k] ?? 0;
      coarse[bi] = (coarse[bi] ?? 0) + (vec[k] ?? 0);
    }
    let energy = 0;
    for (let bi = 0; bi < gLen; bi++) {
      const proj = (coarse[bi] ?? 0) * (binInvSqrtCount[bi] ?? 0);
      coarse[bi] = proj;
      energy += proj * proj;
    }
    return {
      coarse,
      resNorm: Math.sqrt(energy < 1 ? 1 - energy : 0),
    };
  };

  const patches: Array<{
    x: number;
    y: number;
    vec: Float32Array;
    flipHVec: Float32Array;
    flipVVec: Float32Array;
    coarse: Float32Array;
    coarseH: Float32Array;
    coarseV: Float32Array;
    resNorm: number;
    resNormH: number;
    resNormV: number;
  }> = [];

  for (let y = 4; y <= h - ph - 4; y += step) {
    for (let x = 4; x <= w - pw - 4; x += step) {
      const len = pw * ph;
      const vec = new Float32Array(len);
      let mean = 0;
      for (let py = 0; py < ph; py++) {
        const rowOff = (y + py) * w + x;
        const dstOff = py * pw;
        for (let px = 0; px < pw; px++) {
          const val = small.data[rowOff + px] ?? 0;
          vec[dstOff + px] = val;
          mean += val;
        }
      }
      mean /= len;
      let ss = 0;
      for (let k = 0; k < len; k++) {
        const d = (vec[k] ?? 0) - mean;
        vec[k] = d;
        ss += d * d;
      }
      const norm = Math.sqrt(ss);
      if (norm > len * 0.65) {
        const invNorm = 1 / norm;
        const flipHVec = new Float32Array(len);
        const flipVVec = new Float32Array(len);
        for (let py = 0; py < ph; py++) {
          const rowOff = py * pw;
          const flipRowOff = (ph - 1 - py) * pw;
          for (let px = 0; px < pw; px++) {
            const v = (vec[rowOff + px] ?? 0) * invNorm;
            vec[rowOff + px] = v;
            flipHVec[rowOff + (pw - 1 - px)] = v;
            flipVVec[flipRowOff + px] = v;
          }
        }
        const pN = projectCoarse(vec);
        const pH = projectCoarse(flipHVec);
        const pV = projectCoarse(flipVVec);
        patches.push({
          x,
          y,
          vec,
          flipHVec,
          flipVVec,
          coarse: pN.coarse,
          coarseH: pH.coarse,
          coarseV: pV.coarse,
          resNorm: pN.resNorm,
          resNormH: pH.resNorm,
          resNormV: pV.resNorm,
        });
      }
    }
  }

  const rawHits: Array<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    w: number;
    h: number;
    score: number;
    flipped: boolean;
    flippedV: boolean;
  }> = [];

  const minBound = minScore - 1e-4;
  const minDistX = pw * 1.15;
  const minDistY = ph * 1.15;

  for (let i = 0; i < patches.length; i++) {
    const a = patches[i];
    if (!a) continue;
    const av = a.vec;
    const ac = a.coarse;
    const ar = a.resNorm;
    const pLen = av.length;
    for (let j = i + 1; j < patches.length; j++) {
      const b = patches[j];
      if (!b) continue;
      if (Math.abs(a.x - b.x) < minDistX && Math.abs(a.y - b.y) < minDistY) {
        continue;
      }
      const bc = b.coarse;
      const bch = b.coarseH;
      const bcv = b.coarseV;
      let cDot = 0;
      let cDotH = 0;
      let cDotV = 0;
      for (let k = 0; k < gLen; k++) {
        const ck = ac[k] ?? 0;
        cDot += ck * (bc[k] ?? 0);
        cDotH += ck * (bch[k] ?? 0);
        cDotV += ck * (bcv[k] ?? 0);
      }
      const checkN = cDot + ar * b.resNorm > minBound;
      const checkH = cDotH + ar * b.resNormH > minBound;
      const checkV = cDotV + ar * b.resNormV > minBound;
      if (!checkN && !checkH && !checkV) {
        continue;
      }
      const bv = b.vec;
      const bfh = b.flipHVec;
      const bfv = b.flipVVec;
      let dot = -Infinity;
      let dotFlipH = -Infinity;
      let dotFlipV = -Infinity;
      if (checkN && checkH && checkV) {
        let dn = 0;
        let dh = 0;
        let dv = 0;
        for (let k = 0; k < pLen; k++) {
          const val = av[k] ?? 0;
          dn += val * (bv[k] ?? 0);
          dh += val * (bfh[k] ?? 0);
          dv += val * (bfv[k] ?? 0);
        }
        dot = dn;
        dotFlipH = dh;
        dotFlipV = dv;
      } else {
        if (checkN) {
          let dn = 0;
          for (let k = 0; k < pLen; k++) dn += (av[k] ?? 0) * (bv[k] ?? 0);
          dot = dn;
        }
        if (checkH) {
          let dh = 0;
          for (let k = 0; k < pLen; k++) dh += (av[k] ?? 0) * (bfh[k] ?? 0);
          dotFlipH = dh;
        }
        if (checkV) {
          let dv = 0;
          for (let k = 0; k < pLen; k++) dv += (av[k] ?? 0) * (bfv[k] ?? 0);
          dotFlipV = dv;
        }
      }
      const best = Math.max(dot, dotFlipH, dotFlipV);
      if (best > minScore) {
        rawHits.push({
          x1: a.x / scale,
          y1: a.y / scale,
          x2: b.x / scale,
          y2: b.y / scale,
          w: pw / scale,
          h: ph / scale,
          score: best,
          flipped: dotFlipH === best && dotFlipH > dot,
          flippedV: dotFlipV === best && dotFlipV > dot && dotFlipV > dotFlipH,
        });
      }
    }
  }

  const sortedHits = rawHits.toSorted((a, b) => b.score - a.score);
  const fullScale = Math.min(1, 640 / Math.max(source.width, source.height, 1));
  const fw = Math.max(64, Math.round(source.width * fullScale));
  const fh = Math.max(64, Math.round(source.height * fullScale));
  const fullGray = resizeGrayImage(source, fw, fh);

  const maxEvaluations = Math.max(maxHits * 8, 64);
  const gridEvaluated: CopyMoveHit[] = [];
  let beatsCount = 0;

  for (const hItem of sortedHits) {
    const overlap = gridEvaluated.some(
      (d) =>
        Math.abs(d.x1 - hItem.x1) < d.w * 0.8 &&
        Math.abs(d.y1 - hItem.y1) < d.h * 0.8 &&
        Math.abs(d.x2 - hItem.x2) < d.w * 0.8 &&
        Math.abs(d.y2 - hItem.y2) < d.h * 0.8,
    );
    if (overlap) continue;
    const challenge = challengePanelMatch(
      fullGray,
      fullGray,
      {
        x: hItem.x1 * fullScale,
        y: hItem.y1 * fullScale,
        w: hItem.w * fullScale,
        h: hItem.h * fullScale,
      },
      {
        x: hItem.x2 * fullScale,
        y: hItem.y2 * fullScale,
        w: hItem.w * fullScale,
        h: hItem.h * fullScale,
      },
      {
        sameImage: true,
        flipH: hItem.flipped,
        flipV: hItem.flippedV,
        minSupport: 160,
      },
    );
    gridEvaluated.push({ ...hItem, challenge });
    if (challenge.status === "beats_displaced_controls") {
      beatsCount++;
      if (beatsCount >= maxHits) break;
    }
    if (gridEvaluated.length >= maxEvaluations) break;
  }

  const subPanelHits = scanCompositeSubPanelDuplicates(fullGray, fullScale, minScore);
  const combined: CopyMoveHit[] = [...subPanelHits];
  for (const hit of gridEvaluated) {
    const coveredBySubPanel = subPanelHits.some((sp) => hitsOverlapPair(sp, hit));
    if (!coveredBySubPanel) {
      combined.push(hit);
    }
  }

  return combined
    .toSorted((a, b) => {
      const aBeat = a.challenge.status === "beats_displaced_controls" ? 1 : 0;
      const bBeat = b.challenge.status === "beats_displaced_controls" ? 1 : 0;
      if (aBeat !== bBeat) return bBeat - aBeat;
      const aArea = a.w * a.h;
      const bArea = b.w * b.h;
      if (aBeat === 1 && Math.abs(b.score - a.score) < 0.02 && aArea !== bArea) {
        return bArea - aArea;
      }
      return b.score - a.score;
    })
    .slice(0, maxHits);
}
