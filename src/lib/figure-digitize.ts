import { unzlibSync } from "fflate";
import type * as PdfJsDist from "pdfjs-dist";
import { loadPdfReader } from "./pdf-reader";

export type RgbTuple = [number, number, number];

export interface AxisReference {
  position: number;
  value: number;
}

export interface CalibratedAxis {
  scale: number;
  offset: number;
  log: boolean;
  residual: number;
  referenceCount: number;
}

export type MarkerPaintMode = "fill" | "stroke" | "glyph";

export interface VectorMarker {
  fillRgb: RgbTuple;
  paintMode?: MarkerPaintMode;
  x: number;
  y: number;
  width: number;
  height: number;
  subpathOps: number;
  dataX?: number;
  dataY?: number;
  xReadingError?: number;
  yReadingError?: number;
}

export type LineOrientation = "horizontal" | "vertical" | "diagonal";

export interface VectorLine {
  strokeRgb: RgbTuple;
  dashed: boolean;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  orientation: LineOrientation;
  dataX0?: number;
  dataY0?: number;
  dataX1?: number;
  dataY1?: number;
}

export interface VectorTextLabel {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface VectorDigitizeOptions {
  xAxis?: CalibratedAxis;
  yAxis?: CalibratedAxis;
  positionError?: number;
  minSubpathOps?: number;
  maxMarkerSize?: number;
}

export interface VectorPageDigitization {
  pageNumber: number;
  pageCount: number;
  pageWidth: number;
  pageHeight: number;
  positionError: number;
  xAxis?: CalibratedAxis;
  yAxis?: CalibratedAxis;
  markers: VectorMarker[];
  lines: VectorLine[];
  labels: VectorTextLabel[];
}

export interface RgbImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface RasterBlob {
  x: number;
  y: number;
  xError: number;
  yError: number;
  pixels: number;
  dataX?: number;
  dataY?: number;
  dataXError?: number;
  dataYError?: number;
}

export interface RasterDigitizeOptions {
  targetRgb: RgbTuple;
  tol?: number;
  minPixels?: number;
  xAxis?: CalibratedAxis;
  yAxis?: CalibratedAxis;
}

export interface RasterDigitization {
  width: number;
  height: number;
  targetRgb: RgbTuple;
  tol: number;
  minPixels: number;
  xAxis?: CalibratedAxis;
  yAxis?: CalibratedAxis;
  blobs: RasterBlob[];
}

export type ClaimOperator = "=" | "<" | ">" | "<=" | ">=";

export type DigitizedClaimStatus =
  | "consistent"
  | "within_reading_error"
  | "disagrees";

export interface DigitizedClaimInput {
  reported: string | number;
  digitized: number;
  readingError: number;
  operator?: ClaimOperator;
  label?: string;
}

export interface DigitizedClaimComparison {
  label?: string;
  reportedText: string;
  reportedValue: number;
  digitizedValue: number;
  operator: ClaimOperator;
  difference: number;
  readingError: number;
  printedHalfStep: number;
  combinedTolerance: number;
  status: DigitizedClaimStatus;
  explanation: string;
}

type Matrix6 = [number, number, number, number, number, number];

interface GraphicsState {
  ctm: Matrix6;
  fillRgb: RgbTuple | null;
  strokeRgb: RgbTuple | null;
  dashed: boolean;
}

interface RawSegment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface SubpathAccumulator {
  points: Array<[number, number]>;
  segments: RawSegment[];
  subpathOps: number;
  closed: boolean;
  curX: number;
  curY: number;
  startX: number;
  startY: number;
  hasCurrent: boolean;
}

interface PathAccumulator {
  subpaths: SubpathAccumulator[];
  current: SubpathAccumulator | null;
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const ADAM7_X0 = [0, 4, 0, 2, 0, 1, 0] as const;
const ADAM7_DX = [8, 8, 4, 4, 2, 2, 1] as const;
const ADAM7_Y0 = [0, 0, 4, 0, 2, 0, 1] as const;
const ADAM7_DY = [8, 8, 8, 4, 4, 2, 2] as const;
const MAX_RASTER_PIXELS = 25_000_000;
const DEFAULT_VECTOR_POSITION_ERROR = 0.05;
const DEFAULT_MAX_MARKER_SIZE = 24;
const DEFAULT_MAX_STROKED_MARKER_SIZE = 18;
const BEZIER_STEPS = 8;
const EPSILON = 1e-12;
const DINGBATS_FONT_RE = /dingbats|zapf/i;
const GEOMETRIC_MARKER_RE = /^[\u25a0-\u25ff\u2605\u2606\u2022\u2219]$/;

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(255, Math.round(value)));
}

function multiplyMatrix(a: Matrix6, b: Matrix6): Matrix6 {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function applyMatrix(m: Matrix6, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function parseHexRgb(hex: string): RgbTuple | null {
  const cleaned = hex.trim();
  const six = /^#([0-9a-f]{6})$/i.exec(cleaned);
  if (six && six[1]) {
    const n = Number.parseInt(six[1], 16);
    return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
  }
  const three = /^#([0-9a-f]{3})$/i.exec(cleaned);
  if (three && three[1]) {
    const s = three[1];
    const r = Number.parseInt((s[0] ?? "0") + (s[0] ?? "0"), 16);
    const g = Number.parseInt((s[1] ?? "0") + (s[1] ?? "0"), 16);
    const b = Number.parseInt((s[2] ?? "0") + (s[2] ?? "0"), 16);
    return [r, g, b];
  }
  const rgbMatch =
    /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/i.exec(
      cleaned,
    );
  if (rgbMatch && rgbMatch[1] && rgbMatch[2] && rgbMatch[3]) {
    return [
      clampByte(Number(rgbMatch[1])),
      clampByte(Number(rgbMatch[2])),
      clampByte(Number(rgbMatch[3])),
    ];
  }
  return null;
}

function parseRgbArgs(args: unknown): RgbTuple | null {
  if (!Array.isArray(args) || args.length === 0) return null;
  const first = args[0];
  if (typeof first === "string") {
    return parseHexRgb(first);
  }
  if (args.length >= 3) {
    const r = Number(args[0]);
    const g = Number(args[1]);
    const b = Number(args[2]);
    if ([r, g, b].every(Number.isFinite)) {
      const unitScale =
        r >= 0 &&
        g >= 0 &&
        b >= 0 &&
        r <= 1 &&
        g <= 1 &&
        b <= 1 &&
        (!Number.isInteger(r) || !Number.isInteger(g) || !Number.isInteger(b));
      if (unitScale) {
        return [clampByte(r * 255), clampByte(g * 255), clampByte(b * 255)];
      }
      return [clampByte(r), clampByte(g), clampByte(b)];
    }
  }
  return null;
}

function parseGrayArgs(args: unknown): RgbTuple | null {
  if (!Array.isArray(args) || args.length < 1) return null;
  const gray = Number(args[0]);
  if (!Number.isFinite(gray)) return null;
  const byte = gray >= 0 && gray <= 1 ? clampByte(gray * 255) : clampByte(gray);
  return [byte, byte, byte];
}

function parseCmykArgs(args: unknown): RgbTuple | null {
  if (!Array.isArray(args) || args.length < 4) return null;
  const c = Number(args[0]);
  const m = Number(args[1]);
  const y = Number(args[2]);
  const k = Number(args[3]);
  if (![c, m, y, k].every(Number.isFinite)) return null;
  const r = clampByte(255 * (1 - c) * (1 - k));
  const g = clampByte(255 * (1 - m) * (1 - k));
  const b = clampByte(255 * (1 - y) * (1 - k));
  return [r, g, b];
}

function createEmptySubpath(): SubpathAccumulator {
  return {
    points: [],
    segments: [],
    subpathOps: 0,
    closed: false,
    curX: 0,
    curY: 0,
    startX: 0,
    startY: 0,
    hasCurrent: false,
  };
}

function createEmptyPath(): PathAccumulator {
  return {
    subpaths: [],
    current: null,
  };
}

function ensureCurrentSubpath(path: PathAccumulator): SubpathAccumulator {
  if (path.current) return path.current;
  const sub = createEmptySubpath();
  path.subpaths.push(sub);
  path.current = sub;
  return sub;
}

function addMoveTo(path: PathAccumulator, x: number, y: number): void {
  const sub = createEmptySubpath();
  sub.curX = x;
  sub.curY = y;
  sub.startX = x;
  sub.startY = y;
  sub.hasCurrent = true;
  sub.points.push([x, y]);
  sub.subpathOps = 1;
  path.subpaths.push(sub);
  path.current = sub;
}

function addLineTo(path: PathAccumulator, x: number, y: number): void {
  const sub = ensureCurrentSubpath(path);
  if (sub.hasCurrent) {
    sub.segments.push({ x0: sub.curX, y0: sub.curY, x1: x, y1: y });
  } else {
    sub.startX = x;
    sub.startY = y;
  }
  sub.curX = x;
  sub.curY = y;
  sub.hasCurrent = true;
  sub.points.push([x, y]);
  sub.subpathOps += 1;
}

function addCubicCurveTo(
  path: PathAccumulator,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
): void {
  const sub = ensureCurrentSubpath(path);
  const x0 = sub.hasCurrent ? sub.curX : x1;
  const y0 = sub.hasCurrent ? sub.curY : y1;
  if (!sub.hasCurrent) {
    sub.startX = x0;
    sub.startY = y0;
    sub.points.push([x0, y0]);
  }
  let prevX = x0;
  let prevY = y0;
  for (let step = 1; step <= BEZIER_STEPS; step++) {
    const t = step / BEZIER_STEPS;
    const mt = 1 - t;
    const bx =
      mt * mt * mt * x0 +
      3 * mt * mt * t * x1 +
      3 * mt * t * t * x2 +
      t * t * t * x3;
    const by =
      mt * mt * mt * y0 +
      3 * mt * mt * t * y1 +
      3 * mt * t * t * y2 +
      t * t * t * y3;
    sub.points.push([bx, by]);
    sub.segments.push({ x0: prevX, y0: prevY, x1: bx, y1: by });
    prevX = bx;
    prevY = by;
  }
  sub.curX = x3;
  sub.curY = y3;
  sub.hasCurrent = true;
  sub.subpathOps += 1;
}

function addQuadCurveTo(
  path: PathAccumulator,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): void {
  const sub = ensureCurrentSubpath(path);
  const x0 = sub.hasCurrent ? sub.curX : x1;
  const y0 = sub.hasCurrent ? sub.curY : y1;
  if (!sub.hasCurrent) {
    sub.startX = x0;
    sub.startY = y0;
    sub.points.push([x0, y0]);
  }
  let prevX = x0;
  let prevY = y0;
  for (let step = 1; step <= BEZIER_STEPS; step++) {
    const t = step / BEZIER_STEPS;
    const mt = 1 - t;
    const bx = mt * mt * x0 + 2 * mt * t * x1 + t * t * x2;
    const by = mt * mt * y0 + 2 * mt * t * y1 + t * t * y2;
    sub.points.push([bx, by]);
    sub.segments.push({ x0: prevX, y0: prevY, x1: bx, y1: by });
    prevX = bx;
    prevY = by;
  }
  sub.curX = x2;
  sub.curY = y2;
  sub.hasCurrent = true;
  sub.subpathOps += 1;
}

function addRectangle(
  path: PathAccumulator,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const x2 = x + w;
  const y2 = y + h;
  const sub = createEmptySubpath();
  sub.points.push([x, y], [x2, y], [x2, y2], [x, y2]);
  sub.segments.push(
    { x0: x, y0: y, x1: x2, y1: y },
    { x0: x2, y0: y, x1: x2, y1: y2 },
    { x0: x2, y0: y2, x1: x, y1: y2 },
    { x0: x, y0: y2, x1: x, y1: y },
  );
  sub.curX = x;
  sub.curY = y;
  sub.startX = x;
  sub.startY = y;
  sub.hasCurrent = true;
  sub.closed = true;
  sub.subpathOps = 1;
  path.subpaths.push(sub);
  path.current = null;
}

function closeSubpath(sub: SubpathAccumulator): void {
  sub.closed = true;
  if (
    sub.hasCurrent &&
    (Math.abs(sub.curX - sub.startX) > 1e-6 ||
      Math.abs(sub.curY - sub.startY) > 1e-6)
  ) {
    sub.segments.push({
      x0: sub.curX,
      y0: sub.curY,
      x1: sub.startX,
      y1: sub.startY,
    });
    sub.curX = sub.startX;
    sub.curY = sub.startY;
  }
  sub.subpathOps += 1;
}

function addClosePath(path: PathAccumulator): void {
  if (path.current) {
    closeSubpath(path.current);
  }
}

function parseDrawOpsBuffer(
  path: PathAccumulator,
  buffer: ArrayLike<number>,
): void {
  let i = 0;
  while (i < buffer.length) {
    const code = buffer[i];
    i += 1;
    if (code === 0 && i + 1 < buffer.length) {
      addMoveTo(path, Number(buffer[i]), Number(buffer[i + 1]));
      i += 2;
    } else if (code === 1 && i + 1 < buffer.length) {
      addLineTo(path, Number(buffer[i]), Number(buffer[i + 1]));
      i += 2;
    } else if (code === 2 && i + 5 < buffer.length) {
      addCubicCurveTo(
        path,
        Number(buffer[i]),
        Number(buffer[i + 1]),
        Number(buffer[i + 2]),
        Number(buffer[i + 3]),
        Number(buffer[i + 4]),
        Number(buffer[i + 5]),
      );
      i += 6;
    } else if (code === 3 && i + 3 < buffer.length) {
      addQuadCurveTo(
        path,
        Number(buffer[i]),
        Number(buffer[i + 1]),
        Number(buffer[i + 2]),
        Number(buffer[i + 3]),
      );
      i += 4;
    } else if (code === 4) {
      addClosePath(path);
    } else {
      break;
    }
  }
}

function isNumericArrayLike(value: unknown): value is ArrayLike<number> {
  if (Array.isArray(value)) return true;
  return (
    ArrayBuffer.isView(value) &&
    !(value instanceof DataView) &&
    "length" in value
  );
}

async function loadHeadlessPdfLibrary(): Promise<typeof PdfJsDist> {
  if (typeof window !== "undefined") {
    return loadPdfReader();
  }
  const mod = await import("pdfjs-dist/legacy/build/pdf.mjs");
  return mod as unknown as typeof PdfJsDist;
}

export function calibrateAxis(
  refs: readonly AxisReference[],
  options?: { log?: boolean },
): CalibratedAxis {
  const log = options?.log === true;
  if (!Array.isArray(refs) || refs.length < 2) {
    throw new Error("An axis requires at least two reference coordinates.");
  }

  const transformed: Array<[number, number]> = [];
  const distinctPositions = new Set<number>();

  for (const ref of refs) {
    if (!Number.isFinite(ref.position) || !Number.isFinite(ref.value)) {
      throw new Error("Axis reference position and value must be finite numbers.");
    }
    if (log && ref.value <= 0) {
      throw new Error("Log10 axis reference values must be strictly positive.");
    }
    distinctPositions.add(ref.position);
    transformed.push([ref.position, log ? Math.log10(ref.value) : ref.value]);
  }

  if (distinctPositions.size < 2) {
    throw new Error("An axis requires at least two distinct reference positions.");
  }

  const n = transformed.length;
  let sumP = 0;
  let sumV = 0;
  for (const [p, v] of transformed) {
    sumP += p;
    sumV += v;
  }
  const meanP = sumP / n;
  const meanV = sumV / n;

  let sxx = 0;
  let sxy = 0;
  for (const [p, v] of transformed) {
    const dp = p - meanP;
    sxx += dp * dp;
    sxy += dp * (v - meanV);
  }
  if (sxx <= 0) {
    throw new Error("Axis reference positions cannot be degenerate.");
  }

  const scale = sxy / sxx;
  const offset = meanV - scale * meanP;

  let residual = 0;
  for (const [p, v] of transformed) {
    const fitErr = Math.abs(scale * p + offset - v);
    if (fitErr > residual) residual = fitErr;
  }

  return {
    scale,
    offset,
    log,
    residual,
    referenceCount: n,
  };
}

export function mapAxisRaw(axis: CalibratedAxis, position: number): number {
  return axis.scale * position + axis.offset;
}

export function mapAxisValue(axis: CalibratedAxis, position: number): number {
  const raw = mapAxisRaw(axis, position);
  return axis.log ? 10 ** raw : raw;
}

export function computeAxisReadingError(
  axis: CalibratedAxis,
  positionError: number,
  position = 0,
): number {
  const dp = Math.abs(positionError);
  if (!Number.isFinite(dp) || !Number.isFinite(position)) {
    throw new Error("Position and positionError must be finite numbers.");
  }
  if (axis.log) {
    const centerRaw = mapAxisRaw(axis, position);
    const rawDelta = Math.abs(axis.scale) * dp + axis.residual;
    const hi = 10 ** (centerRaw + rawDelta);
    const lo = 10 ** (centerRaw - rawDelta);
    return Math.abs(hi - lo) / 2;
  }
  return Math.abs(axis.scale) * dp + axis.residual;
}

function classifyOrientation(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): LineOrientation {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  if (dy <= 1e-3 && dx > 1e-3) return "horizontal";
  if (dx <= 1e-3 && dy > 1e-3) return "vertical";
  return "diagonal";
}

function computeTransformedBounds(
  points: readonly [number, number][],
  ctm: Matrix6,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const [lx, ly] of points) {
    const [tx, ty] = applyMatrix(ctm, lx, ly);
    if (tx < minX) minX = tx;
    if (tx > maxX) maxX = tx;
    if (ty < minY) minY = ty;
    if (ty > maxY) maxY = ty;
  }

  if (
    !Number.isFinite(minX) ||
    !Number.isFinite(maxX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(maxY)
  ) {
    return null;
  }
  return { minX, minY, maxX, maxY };
}

function buildCalibratedMarker(
  rgb: RgbTuple,
  paintMode: MarkerPaintMode,
  cx: number,
  cy: number,
  width: number,
  height: number,
  subpathOps: number,
  options: {
    xAxis?: CalibratedAxis;
    yAxis?: CalibratedAxis;
    positionError: number;
  },
): VectorMarker {
  return {
    fillRgb: [rgb[0], rgb[1], rgb[2]],
    paintMode,
    x: round4(cx),
    y: round4(cy),
    width: round4(width),
    height: round4(height),
    subpathOps,
    ...(options.xAxis
      ? {
          dataX: mapAxisValue(options.xAxis, cx),
          xReadingError: computeAxisReadingError(
            options.xAxis,
            options.positionError,
            cx,
          ),
        }
      : {}),
    ...(options.yAxis
      ? {
          dataY: mapAxisValue(options.yAxis, cy),
          yReadingError: computeAxisReadingError(
            options.yAxis,
            options.positionError,
            cy,
          ),
        }
      : {}),
  };
}

function isCompactStrokedMarker(
  sub: SubpathAccumulator,
  width: number,
  height: number,
  minSubpathOps: number,
  maxStrokedMarkerSize: number,
): boolean {
  const closedOrMultiSegment = sub.closed || sub.segments.length >= 3;
  if (!closedOrMultiSegment) return false;
  const meetsOps =
    sub.subpathOps >= Math.max(2, minSubpathOps) ||
    (sub.closed && sub.segments.length >= 3 && sub.subpathOps >= minSubpathOps);
  if (!meetsOps) return false;
  if (
    width < 0.4 ||
    height < 0.4 ||
    width > maxStrokedMarkerSize ||
    height > maxStrokedMarkerSize
  ) {
    return false;
  }
  const maxDim = Math.max(width, height);
  const minDim = Math.min(width, height);
  return maxDim > 0 && minDim / maxDim >= 0.25;
}

function emitSubpathLines(
  sub: SubpathAccumulator,
  state: GraphicsState,
  options: {
    xAxis?: CalibratedAxis;
    yAxis?: CalibratedAxis;
  },
  lines: VectorLine[],
): void {
  if (state.strokeRgb === null || sub.segments.length === 0) return;
  for (const seg of sub.segments) {
    const [tx0, ty0] = applyMatrix(state.ctm, seg.x0, seg.y0);
    const [tx1, ty1] = applyMatrix(state.ctm, seg.x1, seg.y1);
    if (Math.hypot(tx1 - tx0, ty1 - ty0) <= 1e-6) continue;
    lines.push({
      strokeRgb: [state.strokeRgb[0], state.strokeRgb[1], state.strokeRgb[2]],
      dashed: state.dashed,
      x0: round4(tx0),
      y0: round4(ty0),
      x1: round4(tx1),
      y1: round4(ty1),
      orientation: classifyOrientation(tx0, ty0, tx1, ty1),
      ...(options.xAxis
        ? {
            dataX0: mapAxisValue(options.xAxis, tx0),
            dataX1: mapAxisValue(options.xAxis, tx1),
          }
        : {}),
      ...(options.yAxis
        ? {
            dataY0: mapAxisValue(options.yAxis, ty0),
            dataY1: mapAxisValue(options.yAxis, ty1),
          }
        : {}),
    });
  }
}

function emitPaintedPath(
  path: PathAccumulator,
  paintOp: number,
  ops: typeof PdfJsDist.OPS,
  state: GraphicsState,
  options: {
    xAxis?: CalibratedAxis;
    yAxis?: CalibratedAxis;
    positionError: number;
    minSubpathOps: number;
    maxMarkerSize: number;
    maxStrokedMarkerSize: number;
  },
  markers: VectorMarker[],
  lines: VectorLine[],
): void {
  const doesFill =
    paintOp === ops.fill ||
    paintOp === ops.eoFill ||
    paintOp === ops.fillStroke ||
    paintOp === ops.eoFillStroke ||
    paintOp === ops.closeFillStroke ||
    paintOp === ops.closeEOFillStroke;

  const doesStroke =
    paintOp === ops.stroke ||
    paintOp === ops.closeStroke ||
    paintOp === ops.fillStroke ||
    paintOp === ops.eoFillStroke ||
    paintOp === ops.closeFillStroke ||
    paintOp === ops.closeEOFillStroke;

  if (!doesFill && !doesStroke) {
    return;
  }

  const doesClose =
    paintOp === ops.closeStroke ||
    paintOp === ops.closeFillStroke ||
    paintOp === ops.closeEOFillStroke;

  for (const sub of path.subpaths) {
    if (doesClose && !sub.closed) {
      closeSubpath(sub);
    }

    const bounds =
      sub.points.length > 0 ? computeTransformedBounds(sub.points, state.ctm) : null;

    if (
      doesFill &&
      state.fillRgb !== null &&
      bounds !== null &&
      sub.points.length >= 3 &&
      sub.subpathOps >= options.minSubpathOps
    ) {
      const w = bounds.maxX - bounds.minX;
      const h = bounds.maxY - bounds.minY;
      if (
        w > 1e-3 &&
        h > 1e-3 &&
        w <= options.maxMarkerSize &&
        h <= options.maxMarkerSize
      ) {
        const cx = (bounds.minX + bounds.maxX) / 2;
        const cy = (bounds.minY + bounds.maxY) / 2;
        markers.push(
          buildCalibratedMarker(
            state.fillRgb,
            "fill",
            cx,
            cy,
            w,
            h,
            sub.subpathOps,
            options,
          ),
        );
      }
    }

    if (doesStroke && state.strokeRgb !== null) {
      if (!doesFill && bounds !== null) {
        const w = bounds.maxX - bounds.minX;
        const h = bounds.maxY - bounds.minY;
        if (
          isCompactStrokedMarker(
            sub,
            w,
            h,
            options.minSubpathOps,
            options.maxStrokedMarkerSize,
          )
        ) {
          const cx = (bounds.minX + bounds.maxX) / 2;
          const cy = (bounds.minY + bounds.maxY) / 2;
          markers.push(
            buildCalibratedMarker(
              state.strokeRgb,
              "stroke",
              cx,
              cy,
              w,
              h,
              sub.subpathOps,
              options,
            ),
          );
          continue;
        }
      }
      emitSubpathLines(sub, state, options, lines);
    }
  }
}

function readLoadedFontName(
  page: PdfJsDist.PDFPageProxy,
  fontKey: string,
): string {
  if (!fontKey || !page.commonObjs.has(fontKey)) return "";
  try {
    const obj: unknown = page.commonObjs.get(fontKey);
    if (
      typeof obj === "object" &&
      obj !== null &&
      "name" in obj &&
      typeof (obj as { name: unknown }).name === "string"
    ) {
      return (obj as { name: string }).name;
    }
  } catch {
    return "";
  }
  return "";
}

export async function digitizePdfVectorPage(
  pdfBytes: Uint8Array | ArrayBuffer,
  pageNumber: number,
  options?: VectorDigitizeOptions,
): Promise<VectorPageDigitization> {
  if (!Number.isInteger(pageNumber) || pageNumber < 1) {
    throw new Error("Page number must be a 1-based positive integer.");
  }

  const positionError =
    options?.positionError !== undefined
      ? Math.abs(options.positionError)
      : DEFAULT_VECTOR_POSITION_ERROR;
  const minSubpathOps = Math.max(1, options?.minSubpathOps ?? 1);
  if (!Number.isFinite(positionError)) {
    throw new Error("positionError must be a finite number.");
  }
  const maxMarkerSize =
    options?.maxMarkerSize !== undefined
      ? options.maxMarkerSize
      : DEFAULT_MAX_MARKER_SIZE;
  if (!Number.isFinite(maxMarkerSize) || maxMarkerSize <= 0) {
    throw new Error("maxMarkerSize must be a positive finite number.");
  }
  const maxStrokedMarkerSize =
    options?.maxMarkerSize !== undefined
      ? options.maxMarkerSize
      : DEFAULT_MAX_STROKED_MARKER_SIZE;

  const data =
    pdfBytes instanceof Uint8Array
      ? new Uint8Array(pdfBytes.buffer, pdfBytes.byteOffset, pdfBytes.byteLength)
      : new Uint8Array(pdfBytes);

  const pdf = await loadHeadlessPdfLibrary();
  const loadingTask = pdf.getDocument({
    data: new Uint8Array(data),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: true,
  });

  const doc = await loadingTask.promise;
  const pageCount = doc.numPages;

  try {
    if (pageNumber > pageCount) {
      throw new Error(
        `Requested page ${pageNumber} exceeds PDF page count (${pageCount}).`,
      );
    }

    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const opList = await page.getOperatorList();
    const ops = pdf.OPS;

    const markers: VectorMarker[] = [];
    const lines: VectorLine[] = [];
    const labels: VectorTextLabel[] = [];

    let state: GraphicsState = {
      ctm: [1, 0, 0, 1, 0, 0],
      fillRgb: [0, 0, 0],
      strokeRgb: [0, 0, 0],
      dashed: false,
    };
    const stack: GraphicsState[] = [];
    let pendingPath = createEmptyPath();

    const emitOptions: {
      xAxis?: CalibratedAxis;
      yAxis?: CalibratedAxis;
      positionError: number;
      minSubpathOps: number;
      maxMarkerSize: number;
      maxStrokedMarkerSize: number;
    } = {
      positionError,
      minSubpathOps,
      maxMarkerSize,
      maxStrokedMarkerSize,
      ...(options?.xAxis ? { xAxis: options.xAxis } : {}),
      ...(options?.yAxis ? { yAxis: options.yAxis } : {}),
    };

    for (let i = 0; i < opList.fnArray.length; i++) {
      const fn = opList.fnArray[i];
      const args = opList.argsArray[i];

      if (fn === ops.save) {
        stack.push({
          ctm: [...state.ctm],
          fillRgb: state.fillRgb ? [...state.fillRgb] : null,
          strokeRgb: state.strokeRgb ? [...state.strokeRgb] : null,
          dashed: state.dashed,
        });
      } else if (fn === ops.restore) {
        const restored = stack.pop();
        if (restored) state = restored;
      } else if (fn === ops.transform && Array.isArray(args) && args.length >= 6) {
        const m: Matrix6 = [
          Number(args[0]),
          Number(args[1]),
          Number(args[2]),
          Number(args[3]),
          Number(args[4]),
          Number(args[5]),
        ];
        if (m.every(Number.isFinite)) {
          state.ctm = multiplyMatrix(state.ctm, m);
        }
      } else if (fn === ops.setFillRGBColor) {
        state.fillRgb = parseRgbArgs(args);
      } else if (fn === ops.setFillGray) {
        state.fillRgb = parseGrayArgs(args);
      } else if (fn === ops.setFillCMYKColor) {
        state.fillRgb = parseCmykArgs(args);
      } else if (fn === ops.setFillTransparent) {
        state.fillRgb = null;
      } else if (fn === ops.setStrokeRGBColor) {
        state.strokeRgb = parseRgbArgs(args);
      } else if (fn === ops.setStrokeGray) {
        state.strokeRgb = parseGrayArgs(args);
      } else if (fn === ops.setStrokeCMYKColor) {
        state.strokeRgb = parseCmykArgs(args);
      } else if (fn === ops.setStrokeTransparent) {
        state.strokeRgb = null;
      } else if (fn === ops.setDash && Array.isArray(args)) {
        const dashArray = args[0];
        state.dashed = Array.isArray(dashArray) && dashArray.length > 0;
      } else if (fn === ops.constructPath && Array.isArray(args)) {
        if (typeof args[0] === "number") {
          const paintOp = args[0];
          if (
            paintOp !== ops.endPath &&
            paintOp !== ops.clip &&
            paintOp !== ops.eoClip
          ) {
            const pathHolder = args[1];
            const localPath = createEmptyPath();
            if (Array.isArray(pathHolder) && pathHolder.length > 0) {
              const drawBuf = pathHolder[0];
              if (isNumericArrayLike(drawBuf)) {
                parseDrawOpsBuffer(localPath, drawBuf);
              }
            }
            emitPaintedPath(
              localPath,
              paintOp,
              ops,
              state,
              emitOptions,
              markers,
              lines,
            );
          }
        } else if (Array.isArray(args[0]) && isNumericArrayLike(args[1])) {
          const subOps = args[0] as number[];
          const coords = args[1];
          let ci = 0;
          for (const sub of subOps) {
            if (sub === ops.moveTo && ci + 1 < coords.length) {
              addMoveTo(pendingPath, Number(coords[ci]), Number(coords[ci + 1]));
              ci += 2;
            } else if (sub === ops.lineTo && ci + 1 < coords.length) {
              addLineTo(pendingPath, Number(coords[ci]), Number(coords[ci + 1]));
              ci += 2;
            } else if (sub === ops.curveTo && ci + 5 < coords.length) {
              addCubicCurveTo(
                pendingPath,
                Number(coords[ci]),
                Number(coords[ci + 1]),
                Number(coords[ci + 2]),
                Number(coords[ci + 3]),
                Number(coords[ci + 4]),
                Number(coords[ci + 5]),
              );
              ci += 6;
            } else if (
              (sub === ops.curveTo2 || sub === ops.curveTo3) &&
              ci + 3 < coords.length
            ) {
              addQuadCurveTo(
                pendingPath,
                Number(coords[ci]),
                Number(coords[ci + 1]),
                Number(coords[ci + 2]),
                Number(coords[ci + 3]),
              );
              ci += 4;
            } else if (sub === ops.rectangle && ci + 3 < coords.length) {
              addRectangle(
                pendingPath,
                Number(coords[ci]),
                Number(coords[ci + 1]),
                Number(coords[ci + 2]),
                Number(coords[ci + 3]),
              );
              ci += 4;
            } else if (sub === ops.closePath) {
              addClosePath(pendingPath);
            }
          }
        }
      } else if (fn === ops.moveTo && Array.isArray(args) && args.length >= 2) {
        addMoveTo(pendingPath, Number(args[0]), Number(args[1]));
      } else if (fn === ops.lineTo && Array.isArray(args) && args.length >= 2) {
        addLineTo(pendingPath, Number(args[0]), Number(args[1]));
      } else if (fn === ops.curveTo && Array.isArray(args) && args.length >= 6) {
        addCubicCurveTo(
          pendingPath,
          Number(args[0]),
          Number(args[1]),
          Number(args[2]),
          Number(args[3]),
          Number(args[4]),
          Number(args[5]),
        );
      } else if (
        (fn === ops.curveTo2 || fn === ops.curveTo3) &&
        Array.isArray(args) &&
        args.length >= 4
      ) {
        addQuadCurveTo(
          pendingPath,
          Number(args[0]),
          Number(args[1]),
          Number(args[2]),
          Number(args[3]),
        );
      } else if (fn === ops.rectangle && Array.isArray(args) && args.length >= 4) {
        addRectangle(
          pendingPath,
          Number(args[0]),
          Number(args[1]),
          Number(args[2]),
          Number(args[3]),
        );
      } else if (fn === ops.closePath) {
        addClosePath(pendingPath);
      } else if (
        fn === ops.stroke ||
        fn === ops.closeStroke ||
        fn === ops.fill ||
        fn === ops.eoFill ||
        fn === ops.fillStroke ||
        fn === ops.eoFillStroke ||
        fn === ops.closeFillStroke ||
        fn === ops.closeEOFillStroke
      ) {
        emitPaintedPath(
          pendingPath,
          fn,
          ops,
          state,
          emitOptions,
          markers,
          lines,
        );
        pendingPath = createEmptyPath();
      } else if (fn === ops.endPath) {
        pendingPath = createEmptyPath();
      }
    }

    const textContent = await page.getTextContent();
    for (const item of textContent.items) {
      if (!("str" in item) || !Array.isArray(item.transform) || item.transform.length < 6) {
        continue;
      }
      const trimmed = item.str.trim();
      if (trimmed.length === 0) continue;

      const a = Number(item.transform[0]);
      const b = Number(item.transform[1]);
      const c = Number(item.transform[2]);
      const d = Number(item.transform[3]);
      const tx = Number(item.transform[4]);
      const ty = Number(item.transform[5]);
      if (![a, b, c, d, tx, ty].every(Number.isFinite)) continue;

      const rawW =
        Number.isFinite(item.width) && item.width > 0
          ? item.width
          : Math.hypot(a, b);
      const rawH =
        Number.isFinite(item.height) && item.height > 0
          ? item.height
          : Math.hypot(c, d);

      const scaleX = Math.hypot(a, b);
      const ux = scaleX > 1e-6 ? a / scaleX : 1;
      const uy = scaleX > 1e-6 ? b / scaleX : 0;
      const cx = tx + ux * (rawW / 2) - uy * (rawH / 2);
      const cy = ty + uy * (rawW / 2) + ux * (rawH / 2);

      const fontKey = typeof item.fontName === "string" ? item.fontName : "";
      const styleFamily =
        fontKey && textContent.styles[fontKey]?.fontFamily
          ? textContent.styles[fontKey].fontFamily
          : "";
      const loadedFontName = readLoadedFontName(page, fontKey);
      const isDingbats =
        DINGBATS_FONT_RE.test(fontKey) ||
        DINGBATS_FONT_RE.test(styleFamily) ||
        DINGBATS_FONT_RE.test(loadedFontName);
      const isSingleChar = Array.from(trimmed).length === 1;

      if (isSingleChar && (isDingbats || GEOMETRIC_MARKER_RE.test(trimmed))) {
        markers.push(
          buildCalibratedMarker(
            [0, 0, 0],
            "glyph",
            cx,
            cy,
            rawW,
            rawH,
            1,
            emitOptions,
          ),
        );
      } else {
        labels.push({
          text: trimmed,
          x: round4(cx),
          y: round4(cy),
          width: round4(rawW),
          height: round4(rawH),
        });
      }
    }

    return {
      pageNumber,
      pageCount,
      pageWidth: round4(viewport.width),
      pageHeight: round4(viewport.height),
      positionError,
      ...(options?.xAxis ? { xAxis: options.xAxis } : {}),
      ...(options?.yAxis ? { yAxis: options.yAxis } : {}),
      markers,
      lines,
      labels,
    };
  } finally {
    await doc.destroy();
  }
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilterPngPass(
  raw: Uint8Array,
  rawOffset: number,
  passH: number,
  passStride: number,
  filterBpp: number,
): { recon: Uint8Array; nextOffset: number } {
  const needed = passH * (passStride + 1);
  if (rawOffset + needed > raw.length) {
    throw new Error("Truncated PNG scanline data.");
  }
  const recon = new Uint8Array(passH * passStride);
  for (let y = 0; y < passH; y++) {
    const filter = raw[rawOffset + y * (passStride + 1)] ?? 0;
    const rowIn = rawOffset + y * (passStride + 1) + 1;
    const rowOut = y * passStride;
    if (filter > 4) {
      throw new Error(`Unsupported PNG scanline filter type: ${filter}.`);
    }
    for (let x = 0; x < passStride; x++) {
      const val = raw[rowIn + x] ?? 0;
      const a = x >= filterBpp ? (recon[rowOut + x - filterBpp] ?? 0) : 0;
      const b = y > 0 ? (recon[rowOut - passStride + x] ?? 0) : 0;
      const c =
        x >= filterBpp && y > 0
          ? (recon[rowOut - passStride + x - filterBpp] ?? 0)
          : 0;
      let out = val;
      if (filter === 1) out = (val + a) & 0xff;
      else if (filter === 2) out = (val + b) & 0xff;
      else if (filter === 3) out = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) out = (val + paethPredictor(a, b, c)) & 0xff;
      recon[rowOut + x] = out;
    }
  }
  return { recon, nextOffset: rawOffset + needed };
}

function scatterPngPassToRgb(
  recon: Uint8Array,
  passW: number,
  passH: number,
  passStride: number,
  x0: number,
  dx: number,
  y0: number,
  dy: number,
  fullWidth: number,
  colorType: number,
  bitDepth: number,
  channels: number,
  palette: Uint8Array | null,
  rgb: Uint8Array,
): void {
  const bytesPerSample = bitDepth >= 8 ? bitDepth / 8 : 1;
  const pixelBytes = channels * bytesPerSample;
  const subByteMask = bitDepth < 8 ? (1 << bitDepth) - 1 : 0xff;

  for (let py = 0; py < passH; py++) {
    const rowOut = py * passStride;
    const dstY = y0 + py * dy;
    for (let px = 0; px < passW; px++) {
      const dstX = x0 + px * dx;
      const dstIdx = (dstY * fullWidth + dstX) * 3;
      if (bitDepth < 8) {
        const bitOffset = px * bitDepth;
        const byteVal = recon[rowOut + (bitOffset >> 3)] ?? 0;
        const shift = 8 - bitDepth - (bitOffset & 7);
        const sample = (byteVal >> shift) & subByteMask;
        if (colorType === 0) {
          const g = Math.round((sample * 255) / subByteMask);
          rgb[dstIdx] = g;
          rgb[dstIdx + 1] = g;
          rgb[dstIdx + 2] = g;
        } else if (colorType === 3 && palette) {
          const pIdx = sample * 3;
          rgb[dstIdx] = palette[pIdx] ?? 0;
          rgb[dstIdx + 1] = palette[pIdx + 1] ?? 0;
          rgb[dstIdx + 2] = palette[pIdx + 2] ?? 0;
        }
      } else {
        const srcIdx = rowOut + px * pixelBytes;
        if (colorType === 0 || colorType === 4) {
          const g = recon[srcIdx] ?? 0;
          rgb[dstIdx] = g;
          rgb[dstIdx + 1] = g;
          rgb[dstIdx + 2] = g;
        } else if (colorType === 2 || colorType === 6) {
          rgb[dstIdx] = recon[srcIdx] ?? 0;
          rgb[dstIdx + 1] = recon[srcIdx + bytesPerSample] ?? 0;
          rgb[dstIdx + 2] = recon[srcIdx + 2 * bytesPerSample] ?? 0;
        } else if (colorType === 3 && palette) {
          const pIdx = (recon[srcIdx] ?? 0) * 3;
          rgb[dstIdx] = palette[pIdx] ?? 0;
          rgb[dstIdx + 1] = palette[pIdx + 1] ?? 0;
          rgb[dstIdx + 2] = palette[pIdx + 2] ?? 0;
        }
      }
    }
  }
}

function isPngBuffer(buf: Uint8Array): boolean {
  if (buf.length < PNG_SIG.length) return false;
  for (let i = 0; i < PNG_SIG.length; i++) {
    if (buf[i] !== PNG_SIG[i]) return false;
  }
  return true;
}

function isJpegBuffer(buf: Uint8Array): boolean {
  return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8;
}

export function decodePngRgb(buf: Uint8Array): RgbImage {
  if (buf.length < 33) {
    throw new Error("PNG buffer too short.");
  }
  if (!isPngBuffer(buf)) {
    throw new Error("Invalid PNG signature.");
  }

  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let compression = 0;
  let filterMethod = 0;
  let interlace = 0;
  let palette: Uint8Array | null = null;
  const idatChunks: Uint8Array[] = [];

  let offset = 8;
  while (offset + 12 <= buf.length) {
    const length = view.getUint32(offset, false);
    const type = String.fromCharCode(
      buf[offset + 4] ?? 0,
      buf[offset + 5] ?? 0,
      buf[offset + 6] ?? 0,
      buf[offset + 7] ?? 0,
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buf.length) break;

    if (type === "IHDR" && length >= 13) {
      width = view.getUint32(dataStart, false);
      height = view.getUint32(dataStart + 4, false);
      bitDepth = buf[dataStart + 8] ?? 0;
      colorType = buf[dataStart + 9] ?? 0;
      compression = buf[dataStart + 10] ?? 0;
      filterMethod = buf[dataStart + 11] ?? 0;
      interlace = buf[dataStart + 12] ?? 0;
    } else if (type === "PLTE") {
      palette = buf.subarray(dataStart, dataEnd);
    } else if (type === "IDAT") {
      idatChunks.push(buf.subarray(dataStart, dataEnd));
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4;
  }

  if (width <= 0 || height <= 0) {
    throw new Error("Missing or invalid PNG IHDR dimensions.");
  }
  if (width * height > MAX_RASTER_PIXELS) {
    throw new Error("PNG image exceeds 25 megapixel safety limit.");
  }
  if (compression !== 0 || filterMethod !== 0) {
    throw new Error("Unsupported PNG compression or filter method.");
  }
  if (interlace !== 0 && interlace !== 1) {
    throw new Error(`Unsupported PNG interlace method: ${interlace}.`);
  }

  const channels =
    colorType === 0
      ? 1
      : colorType === 2
        ? 3
        : colorType === 3
          ? 1
          : colorType === 4
            ? 2
            : colorType === 6
              ? 4
              : 0;
  if (channels === 0) {
    throw new Error(`Unsupported PNG color type: ${colorType}.`);
  }

  const validBitDepth =
    colorType === 0
      ? bitDepth === 1 || bitDepth === 2 || bitDepth === 4 || bitDepth === 8 || bitDepth === 16
      : colorType === 3
        ? bitDepth === 1 || bitDepth === 2 || bitDepth === 4 || bitDepth === 8
        : bitDepth === 8 || bitDepth === 16;
  if (!validBitDepth) {
    throw new Error(`Unsupported PNG bit depth ${bitDepth} for color type ${colorType}.`);
  }
  if (colorType === 3 && !palette) {
    throw new Error("Indexed PNG requires a PLTE chunk.");
  }

  let totalIdat = 0;
  for (const chunk of idatChunks) totalIdat += chunk.length;
  if (totalIdat === 0) {
    throw new Error("PNG contains no IDAT image data.");
  }
  const compressed = new Uint8Array(totalIdat);
  let pos = 0;
  for (const chunk of idatChunks) {
    compressed.set(chunk, pos);
    pos += chunk.length;
  }

  const raw = unzlibSync(compressed);
  const filterBpp = Math.max(1, Math.floor((channels * bitDepth) / 8));
  const rgb = new Uint8Array(width * height * 3);

  if (interlace === 0) {
    const stride = Math.ceil((width * channels * bitDepth) / 8);
    const { recon } = unfilterPngPass(raw, 0, height, stride, filterBpp);
    scatterPngPassToRgb(
      recon,
      width,
      height,
      stride,
      0,
      1,
      0,
      1,
      width,
      colorType,
      bitDepth,
      channels,
      palette,
      rgb,
    );
  } else {
    let rawOffset = 0;
    for (let pass = 0; pass < 7; pass++) {
      const x0 = ADAM7_X0[pass] ?? 0;
      const dx = ADAM7_DX[pass] ?? 1;
      const y0 = ADAM7_Y0[pass] ?? 0;
      const dy = ADAM7_DY[pass] ?? 1;
      const passW = width > x0 ? Math.ceil((width - x0) / dx) : 0;
      const passH = height > y0 ? Math.ceil((height - y0) / dy) : 0;
      if (passW === 0 || passH === 0) continue;
      const passStride = Math.ceil((passW * channels * bitDepth) / 8);
      const { recon, nextOffset } = unfilterPngPass(
        raw,
        rawOffset,
        passH,
        passStride,
        filterBpp,
      );
      rawOffset = nextOffset;
      scatterPngPassToRgb(
        recon,
        passW,
        passH,
        passStride,
        x0,
        dx,
        y0,
        dy,
        width,
        colorType,
        bitDepth,
        channels,
        palette,
        rgb,
      );
    }
  }

  return { width, height, data: rgb };
}

export async function decodeRasterImageRgb(buf: Uint8Array): Promise<RgbImage> {
  if (isPngBuffer(buf)) {
    return decodePngRgb(buf);
  }

  if (isJpegBuffer(buf)) {
    try {
      const jpegDecoderPkg = "pdfjs-dist/image_decoders/pdf.image_decoders.mjs";
      const jpegMod = (await import(jpegDecoderPkg)) as {
        JpegImage: new () => {
          width: number;
          height: number;
          parse: (data: Uint8Array) => void;
          getData: (opts: {
            width: number;
            height: number;
            forceRGB: boolean;
            isSourcePDF: boolean;
          }) => Uint8Array;
        };
      };
      const jpeg = new jpegMod.JpegImage();
      jpeg.parse(buf);
      if (jpeg.width <= 0 || jpeg.height <= 0) {
        throw new Error("Invalid JPEG image dimensions.");
      }
      if (jpeg.width * jpeg.height > MAX_RASTER_PIXELS) {
        throw new Error("JPEG image exceeds 25 megapixel safety limit.");
      }
      const rgb = jpeg.getData({
        width: jpeg.width,
        height: jpeg.height,
        forceRGB: true,
        isSourcePDF: false,
      });
      return {
        width: jpeg.width,
        height: jpeg.height,
        data: new Uint8Array(rgb.buffer, rgb.byteOffset, rgb.byteLength),
      };
    } catch {
      return decodeWithSharpRgb(buf);
    }
  }

  return decodeWithSharpRgb(buf);
}

async function decodeWithSharpRgb(buf: Uint8Array): Promise<RgbImage> {
  try {
    const sharpPkg = "sharp";
    const sharpMod = (await import(sharpPkg)) as {
      default: (input: Uint8Array) => {
        ensureAlpha: () => {
          raw: () => {
            toBuffer: (opts: { resolveWithObject: true }) => Promise<{
              data: Uint8Array;
              info: { width: number; height: number };
            }>;
          };
        };
      };
    };
    const sharpFn = sharpMod.default;
    const { data, info } = await sharpFn(buf)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (info.width <= 0 || info.height <= 0) {
      throw new Error("Invalid raster image dimensions.");
    }
    if (info.width * info.height > MAX_RASTER_PIXELS) {
      throw new Error("Raster image exceeds 25 megapixel safety limit.");
    }
    const pixelCount = info.width * info.height;
    const rgb = new Uint8Array(pixelCount * 3);
    for (let i = 0; i < pixelCount; i++) {
      const src = i * 4;
      const dst = i * 3;
      rgb[dst] = data[src] ?? 0;
      rgb[dst + 1] = data[src + 1] ?? 0;
      rgb[dst + 2] = data[src + 2] ?? 0;
    }
    return { width: info.width, height: info.height, data: rgb };
  } catch {
    throw new Error(
      "Unsupported image format in this runtime. Provide a PNG or JPEG image, or install sharp for WebP decoding.",
    );
  }
}

export function digitizeRasterColorBlobs(
  input: RgbImage | Uint8Array,
  options: RasterDigitizeOptions,
): RasterDigitization {
  const image = input instanceof Uint8Array ? decodePngRgb(input) : input;
  const { width, height, data } = image;
  if (width <= 0 || height <= 0 || data.length < width * height * 3) {
    throw new Error("Invalid RGB image dimensions or buffer length.");
  }

  const [tr, tg, tb] = options.targetRgb;
  if (![tr, tg, tb].every(Number.isFinite)) {
    throw new Error("targetRgb must contain three finite numeric channel values.");
  }

  const tol = options.tol !== undefined ? Math.abs(options.tol) : 40;
  const minPixels = Math.max(1, Math.floor(options.minPixels ?? 4));
  if (!Number.isFinite(tol)) {
    throw new Error("Color tolerance must be a finite number.");
  }
  const tolSq = tol * tol;

  const total = width * height;
  const mask = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const idx = i * 3;
    const dr = (data[idx] ?? 0) - tr;
    const dg = (data[idx + 1] ?? 0) - tg;
    const db = (data[idx + 2] ?? 0) - tb;
    if (dr * dr + dg * dg + db * db <= tolSq) {
      mask[i] = 1;
    }
  }

  const visited = new Uint8Array(total);
  const stack = new Int32Array(total);
  const blobs: RasterBlob[] = [];

  for (let start = 0; start < total; start++) {
    if (mask[start] === 0 || visited[start] === 1) continue;

    let top = 0;
    stack[top] = start;
    top += 1;
    visited[start] = 1;

    let count = 0;
    let sumX = 0;
    let sumY = 0;
    let minX = width;
    let maxX = -1;
    let minY = height;
    let maxY = -1;

    while (top > 0) {
      top -= 1;
      const cur = stack[top] ?? 0;
      const y = Math.floor(cur / width);
      const x = cur - y * width;

      count += 1;
      sumX += x;
      sumY += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (x > 0) {
        const left = cur - 1;
        if (mask[left] === 1 && visited[left] === 0) {
          visited[left] = 1;
          stack[top] = left;
          top += 1;
        }
      }
      if (x + 1 < width) {
        const right = cur + 1;
        if (mask[right] === 1 && visited[right] === 0) {
          visited[right] = 1;
          stack[top] = right;
          top += 1;
        }
      }
      if (y > 0) {
        const up = cur - width;
        if (mask[up] === 1 && visited[up] === 0) {
          visited[up] = 1;
          stack[top] = up;
          top += 1;
        }
      }
      if (y + 1 < height) {
        const down = cur + width;
        if (mask[down] === 1 && visited[down] === 0) {
          visited[down] = 1;
          stack[top] = down;
          top += 1;
        }
      }
    }

    if (count < minPixels) continue;

    const cx = sumX / count;
    const cy = sumY / count;
    const xError = (maxX - minX + 1) / 2;
    const yError = (maxY - minY + 1) / 2;

    blobs.push({
      x: round4(cx),
      y: round4(cy),
      xError: round4(xError),
      yError: round4(yError),
      pixels: count,
      ...(options.xAxis
        ? {
            dataX: mapAxisValue(options.xAxis, cx),
            dataXError: computeAxisReadingError(options.xAxis, xError, cx),
          }
        : {}),
      ...(options.yAxis
        ? {
            dataY: mapAxisValue(options.yAxis, cy),
            dataYError: computeAxisReadingError(options.yAxis, yError, cy),
          }
        : {}),
    });
  }

  blobs.sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));

  return {
    width,
    height,
    targetRgb: [clampByte(tr), clampByte(tg), clampByte(tb)],
    tol,
    minPixels,
    ...(options.xAxis ? { xAxis: options.xAxis } : {}),
    ...(options.yAxis ? { yAxis: options.yAxis } : {}),
    blobs,
  };
}

export async function digitizeRasterImage(
  input: RgbImage | Uint8Array,
  options: RasterDigitizeOptions,
): Promise<RasterDigitization> {
  const image =
    input instanceof Uint8Array ? await decodeRasterImageRgb(input) : input;
  return digitizeRasterColorBlobs(image, options);
}

function parseReportedNumber(reported: string | number): {
  text: string;
  value: number;
  halfStep: number;
} {
  const rawText =
    typeof reported === "number" ? String(reported) : reported.trim();
  const normalized = rawText.replace(/\u2212/g, "-").trim();
  const match = /^[+-]?(?:(\d+)(?:\.(\d+))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(
    normalized,
  );
  if (!match) {
    throw new Error(`Invalid reported numeric value: "${rawText}".`);
  }
  const value = Number(normalized);
  if (!Number.isFinite(value)) {
    throw new Error(`Reported numeric value is not finite: "${rawText}".`);
  }
  const fracDigits = (match[2] ?? match[3] ?? "").length;
  const exponent = match[4] ? Number.parseInt(match[4], 10) : 0;
  const ulpPower = exponent - fracDigits;
  const halfStep = 0.5 * 10 ** ulpPower;
  return { text: normalized, value, halfStep };
}

export function compareClaimToDigitizedValue(
  input: DigitizedClaimInput,
): DigitizedClaimComparison {
  if (!Number.isFinite(input.digitized)) {
    throw new Error("Digitized value must be a finite number.");
  }
  if (!Number.isFinite(input.readingError) || input.readingError < 0) {
    throw new Error("Reading error must be a non-negative finite number.");
  }

  const operator: ClaimOperator = input.operator ?? "=";
  const parsed = parseReportedNumber(input.reported);
  const readingError = input.readingError;
  const digitized = input.digitized;
  const difference = digitized - parsed.value;
  const absDiff = Math.abs(difference);

  if (operator === "=") {
    const printedHalfStep = parsed.halfStep;
    const combinedTolerance = readingError + printedHalfStep;
    let status: DigitizedClaimStatus;
    let explanation: string;
    if (absDiff <= printedHalfStep + EPSILON) {
      status = "consistent";
      explanation = `Digitized value (${digitized}) agrees with reported ${parsed.text} within printed rounding half-step (+/-${printedHalfStep}).`;
    } else if (absDiff <= combinedTolerance + EPSILON) {
      status = "within_reading_error";
      explanation = `Difference (${difference.toFixed(6)}) exceeds printed rounding (+/-${printedHalfStep}) but lies within combined reading-error tolerance (+/-${combinedTolerance.toFixed(6)}).`;
    } else {
      status = "disagrees";
      explanation = `Digitized value (${digitized} +/- ${readingError}) disagrees with reported ${parsed.text} by ${absDiff.toFixed(6)}, exceeding combined tolerance (${combinedTolerance.toFixed(6)}).`;
    }
    return {
      ...(input.label ? { label: input.label } : {}),
      reportedText: parsed.text,
      reportedValue: parsed.value,
      digitizedValue: digitized,
      operator,
      difference,
      readingError,
      printedHalfStep,
      combinedTolerance,
      status,
      explanation,
    };
  }

  const printedHalfStep = 0;
  const combinedTolerance = readingError;
  const lo = digitized - readingError;
  const hi = digitized + readingError;

  let status: DigitizedClaimStatus;
  let explanation: string;

  if (operator === "<") {
    if (hi < parsed.value) {
      status = "consistent";
      explanation = `Entire digitized interval [${lo.toFixed(6)}, ${hi.toFixed(6)}] lies strictly below ${parsed.text}.`;
    } else if (lo < parsed.value) {
      status = "within_reading_error";
      explanation = `Digitized interval [${lo.toFixed(6)}, ${hi.toFixed(6)}] straddles threshold < ${parsed.text}; cannot rule out consistency.`;
    } else {
      status = "disagrees";
      explanation = `Entire digitized interval [${lo.toFixed(6)}, ${hi.toFixed(6)}] is at or above threshold < ${parsed.text}.`;
    }
  } else if (operator === "<=") {
    if (hi <= parsed.value + EPSILON) {
      status = "consistent";
      explanation = `Entire digitized interval [${lo.toFixed(6)}, ${hi.toFixed(6)}] satisfies <= ${parsed.text}.`;
    } else if (lo <= parsed.value + EPSILON) {
      status = "within_reading_error";
      explanation = `Digitized interval [${lo.toFixed(6)}, ${hi.toFixed(6)}] straddles threshold <= ${parsed.text}; cannot rule out consistency.`;
    } else {
      status = "disagrees";
      explanation = `Entire digitized interval [${lo.toFixed(6)}, ${hi.toFixed(6)}] exceeds threshold <= ${parsed.text}.`;
    }
  } else if (operator === ">") {
    if (lo > parsed.value) {
      status = "consistent";
      explanation = `Entire digitized interval [${lo.toFixed(6)}, ${hi.toFixed(6)}] lies strictly above ${parsed.text}.`;
    } else if (hi > parsed.value) {
      status = "within_reading_error";
      explanation = `Digitized interval [${lo.toFixed(6)}, ${hi.toFixed(6)}] straddles threshold > ${parsed.text}; cannot rule out consistency.`;
    } else {
      status = "disagrees";
      explanation = `Entire digitized interval [${lo.toFixed(6)}, ${hi.toFixed(6)}] is at or below threshold > ${parsed.text}.`;
    }
  } else {
    if (lo >= parsed.value - EPSILON) {
      status = "consistent";
      explanation = `Entire digitized interval [${lo.toFixed(6)}, ${hi.toFixed(6)}] satisfies >= ${parsed.text}.`;
    } else if (hi >= parsed.value - EPSILON) {
      status = "within_reading_error";
      explanation = `Digitized interval [${lo.toFixed(6)}, ${hi.toFixed(6)}] straddles threshold >= ${parsed.text}; cannot rule out consistency.`;
    } else {
      status = "disagrees";
      explanation = `Entire digitized interval [${lo.toFixed(6)}, ${hi.toFixed(6)}] lies below threshold >= ${parsed.text}.`;
    }
  }

  return {
    ...(input.label ? { label: input.label } : {}),
    reportedText: parsed.text,
    reportedValue: parsed.value,
    digitizedValue: digitized,
    operator,
    difference,
    readingError,
    printedHalfStep,
    combinedTolerance,
    status,
    explanation,
  };
}
