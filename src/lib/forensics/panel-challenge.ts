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
  const maxRadius = Math.max(0, ...radii);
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

  const rightBuf = new Float64Array(pixels);
  const scoreShift = (dx: number, dy: number): number | null => {
    for (let i = 0; i < pixels; i++) {
      rightBuf[i] = at(imgB.data, (at(ys, i) + dy) * imgB.width + (at(xs, i) + dx));
    }
    return corrMasked(sampledA, rightBuf, pixels, minStd, Math.min(100, minSupport));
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

  const validControls = controls.filter((c): c is number => c !== null);
  const maxControlR =
    validControls.length > 0 ? Math.max(...validControls) : null;
  const margin = maxControlR !== null ? centerR - maxControlR : null;
  const validQuads = quadrants.filter((q): q is number => q !== null);
  const quadrantMinR = validQuads.length > 0 ? Math.min(...validQuads) : null;

  const allControlsValid = controls.length > 0 && validControls.length === controls.length;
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
