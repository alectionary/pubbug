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

  const allControlsValid = controls.length > 0 && validControlCount === controls.length;
  const beats =
    allControlsValid &&
    maxControlR !== null &&
    margin !== null &&
    centerR >= 0.8 &&
    centerR > maxControlR + 0.04;

  const note =
    beats && maxControlR !== null && margin !== null
      ? `Center r = ${centerR.toFixed(4)} strictly beats all ${controls.length} displaced controls (max control ${maxControlR.toFixed(4)}, margin +${margin.toFixed(4)}).`
      : `Center r = ${centerR.toFixed(4)} does not cleanly separate from displaced shift controls (max control ${maxControlR !== null ? maxControlR.toFixed(4) : "n/a"}). Smooth gradients, chart axes, or repeating templates can produce high raw correlation.`;

  return {
    status: beats ? "beats_displaced_controls" : "inconclusive",
    pixels,
    centerR,
    maxControlR,
    margin,
    controls,
    quadrants,
    quadrantMinR,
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

  const patches: Array<{
    x: number;
    y: number;
    vec: Float32Array;
    flipHVec: Float32Array;
    flipVVec: Float32Array;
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
        patches.push({ x, y, vec, flipHVec, flipVVec });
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

  for (let i = 0; i < patches.length; i++) {
    const a = patches[i];
    if (!a) continue;
    const av = a.vec;
    const pLen = av.length;
    for (let j = i + 1; j < patches.length; j++) {
      const b = patches[j];
      if (!b) continue;
      if (Math.abs(a.x - b.x) < pw * 1.15 && Math.abs(a.y - b.y) < ph * 1.15) {
        continue;
      }
      const bv = b.vec;
      const bfh = b.flipHVec;
      const bfv = b.flipVVec;
      let dot = 0;
      let dotFlipH = 0;
      let dotFlipV = 0;
      for (let k = 0; k < pLen; k++) {
        const val = av[k] ?? 0;
        dot += val * (bv[k] ?? 0);
        dotFlipH += val * (bfh[k] ?? 0);
        dotFlipV += val * (bfv[k] ?? 0);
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

  const deduped: CopyMoveHit[] = [];
  for (const hItem of sortedHits) {
    const overlap = deduped.some(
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
    deduped.push({ ...hItem, challenge });
    if (deduped.length >= maxHits) break;
  }

  return deduped.toSorted((a, b) => {
    const aBeat = a.challenge.status === "beats_displaced_controls" ? 1 : 0;
    const bBeat = b.challenge.status === "beats_displaced_controls" ? 1 : 0;
    if (aBeat !== bBeat) return bBeat - aBeat;
    return b.score - a.score;
  });
}
