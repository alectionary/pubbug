import type * as PdfJsDist from "pdfjs-dist";
import { loadPdfReader } from "../pdf-reader";
import type { CurvePoint, SpectrumCurve } from "./spectra";

export interface ExtractedPdfPage {
  pageNumber: number;
  width: number;
  height: number;
  imageDataUrl: string;
}

export interface PdfLineInfo {
  text: string;
  bold: boolean;
  y: number;
  fontSize: number;
  rotated?: boolean | undefined;
}

export interface ExtractedPdfPageMeta {
  pageNumber: number;
  width: number;
  height: number;
  text: string;
  lines: PdfLineInfo[];
  drawingOpCount: number;
  rasterImageCount: number;
  hasLargeRasterImage: boolean;
}

export interface PdfUnpackOptions {
  maxPages?: number | undefined;
  maxTextChars?: number | undefined;
  preserveLayout?: boolean | undefined;
  collectPageMetrics?: boolean | undefined;
  maxCurvePages?: number | undefined;
  maxCurves?: number | undefined;
  maxRenderPages?: number | undefined;
}

export interface UnpackedPdf {
  filename: string;
  pageCount: number;
  extractedPageCount?: number | undefined;
  truncated?: boolean | undefined;
  text: string;
  pages: ExtractedPdfPage[];
  pagesMeta?: ExtractedPdfPageMeta[] | undefined;
  curves: SpectrumCurve[];
}

const DEFAULT_MAX_PAGES = 30;
const DEFAULT_MAX_TEXT_CHARS = 180000;
const DEFAULT_MAX_CURVE_PAGES = 15;
const DEFAULT_MAX_CURVES = 36;
const DISSERTATION_MAX_TEXT_CHARS = 2500000;
const LARGE_RASTER_AREA_RATIO = 0.015;
const RADICAL_SPAN_RE = /^[√∛∜]+$/;
const BOLD_FONT_NAME_RE =
  /(?:bold|black|heavy|demi|semibold|medium|cmbx|sfbx|txb|ptmb|phvb|[-_+]b(?:d|x|f)?(?:\d|$))/i;
const DINGBATS_FONT_NAME_RE = /dingbats|zapf/i;
const TEX_MATHA_FONT_NAME_RE = /tex-matha\d*/i;

// Standard LaTeX mathabx (`TeX-matha*`) T1-fallback glyph mapping emitted by pdf.js
// when a PDF embeds matha Type 1 fonts without a ToUnicode CMap.
const TEX_MATHA_CHAR_MAP: Record<string, string> = {
  "\u201c": "=", // “ -> =
  p: "(",
  q: ")",
  "\u00b4": "-", // ´ -> -
  "`": "+",
  r: "[",
  s: "]",
  t: "{",
  u: "}",
  "\u0103": "<", // ă -> <
  "\u0105": ">", // ą -> >
  "\u02da": "*", // ˚ -> *
  "\u02c6": "×", // ˆ -> ×
  "\u02dd": "°", // ˝ -> °
  "\u00a8": "·", // ¨ -> ·
  "\u00d1": "→", // Ñ -> →
  "\u00d0": "←", // Ð -> ←
};

export function decodeTexMathaGlyphs(str: string): string {
  let out = "";
  for (const ch of str) {
    out += TEX_MATHA_CHAR_MAP[ch] ?? ch;
  }
  return out;
}

function detectTexMathaFont(
  page: PdfJsDist.PDFPageProxy,
  fontName: string,
): boolean {
  if (TEX_MATHA_FONT_NAME_RE.test(fontName)) return true;
  try {
    if (page.commonObjs.has(fontName)) {
      const fontObj: unknown = page.commonObjs.get(fontName);
      if (
        isRecord(fontObj) &&
        typeof fontObj.name === "string" &&
        TEX_MATHA_FONT_NAME_RE.test(fontObj.name)
      ) {
        return true;
      }
    }
  } catch {}
  return false;
}

const DRAW_OP_MOVE_TO = 0;
const DRAW_OP_LINE_TO = 1;
const DRAW_OP_CURVE_TO = 2;
const DRAW_OP_QUADRATIC_CURVE_TO = 3;
const DRAW_OP_CLOSE_PATH = 4;

type AffineMatrix = [number, number, number, number, number, number];

interface PositionedSpan {
  str: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  bold: boolean;
  rotated: boolean;
}

function multiplyMatrix(m1: AffineMatrix, m2: AffineMatrix): AffineMatrix {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function detectBoldFont(
  page: PdfJsDist.PDFPageProxy,
  fontName: string,
  styles: Record<string, { fontFamily?: string }>,
): boolean {
  if (BOLD_FONT_NAME_RE.test(fontName)) return true;
  const style = styles[fontName];
  if (style && typeof style.fontFamily === "string" && BOLD_FONT_NAME_RE.test(style.fontFamily)) {
    return true;
  }
  try {
    if (page.commonObjs.has(fontName)) {
      const fontObj: unknown = page.commonObjs.get(fontName);
      if (isRecord(fontObj)) {
        if (fontObj.bold === true || fontObj.black === true) return true;
        if (typeof fontObj.name === "string" && BOLD_FONT_NAME_RE.test(fontObj.name)) {
          return true;
        }
      }
    }
  } catch {}
  return false;
}

function detectDingbatsFont(
  page: PdfJsDist.PDFPageProxy,
  fontName: string,
  styles: Record<string, { fontFamily?: string }>,
): boolean {
  if (DINGBATS_FONT_NAME_RE.test(fontName)) return true;
  const style = styles[fontName];
  if (
    style &&
    typeof style.fontFamily === "string" &&
    DINGBATS_FONT_NAME_RE.test(style.fontFamily)
  ) {
    return true;
  }
  try {
    if (page.commonObjs.has(fontName)) {
      const fontObj: unknown = page.commonObjs.get(fontName);
      if (
        isRecord(fontObj) &&
        typeof fontObj.name === "string" &&
        DINGBATS_FONT_NAME_RE.test(fontObj.name)
      ) {
        return true;
      }
    }
  } catch {}
  return false;
}

function countDingbatsGlyphs(
  page: PdfJsDist.PDFPageProxy,
  content: Awaited<ReturnType<PdfJsDist.PDFPageProxy["getTextContent"]>>,
): number {
  const fontCache = new Map<string, boolean>();
  let glyphCount = 0;
  for (const item of content.items) {
    if (!("str" in item)) continue;
    const stripped = item.str.replace(/\s+/g, "");
    if (stripped.length === 0) continue;
    let isDingbats = fontCache.get(item.fontName);
    if (isDingbats === undefined) {
      isDingbats = detectDingbatsFont(page, item.fontName, content.styles);
      fontCache.set(item.fontName, isDingbats);
    }
    if (isDingbats) {
      glyphCount += stripped.length;
    }
  }
  return glyphCount;
}

export function extractLayoutLines(
  page: PdfJsDist.PDFPageProxy,
  content: Awaited<ReturnType<PdfJsDist.PDFPageProxy["getTextContent"]>>,
): PdfLineInfo[] {
  const horizontalSpans: PositionedSpan[] = [];
  const rotatedSpans: PositionedSpan[] = [];
  const mathaFontCache = new Map<string, boolean>();
  for (const item of content.items) {
    if (!("str" in item)) continue;
    if (item.str.trim().length === 0) continue;
    let isMatha = mathaFontCache.get(item.fontName);
    if (isMatha === undefined) {
      isMatha = detectTexMathaFont(page, item.fontName);
      mathaFontCache.set(item.fontName, isMatha);
    }
    const decodedStr = isMatha ? decodeTexMathaGlyphs(item.str) : item.str;
    const tr = Array.isArray(item.transform) ? item.transform : [];
    const a = typeof tr[0] === "number" ? tr[0] : 0;
    const b = typeof tr[1] === "number" ? tr[1] : 0;
    const c = typeof tr[2] === "number" ? tr[2] : 0;
    const d = typeof tr[3] === "number" ? tr[3] : 0;
    const x = typeof tr[4] === "number" ? tr[4] : 0;
    const y = typeof tr[5] === "number" ? tr[5] : 0;
    const scaleX = Math.hypot(a, b);
    const scaleY = Math.hypot(c, d);
    const fontSize = Math.max(
      typeof item.height === "number" && item.height > 0 ? item.height : 0,
      scaleY,
      scaleX,
      10,
    );
    const width =
      typeof item.width === "number" && Number.isFinite(item.width) && item.width >= 0
        ? item.width
        : decodedStr.length * fontSize * 0.5;
    const bold = detectBoldFont(page, item.fontName, content.styles);
    const isRotated = Math.abs(b) > Math.abs(a) * 2 && Math.abs(c) > Math.abs(d) * 2;
    const span: PositionedSpan = {
      str: decodedStr,
      x,
      y,
      width,
      fontSize,
      bold,
      rotated: isRotated,
    };
    if (isRotated) {
      rotatedSpans.push(span);
    } else {
      horizontalSpans.push(span);
    }
  }

  const [pageLeft = 0, , pageRight = 0] = page.view;
  const edge = (pageRight - pageLeft) * 0.05;
  const spans = [...horizontalSpans, ...rotatedSpans.filter((span) =>
    !horizontalSpans.length || !/^\d{1,4}$/.test(span.str.trim()) ||
    (span.x > pageLeft + edge && span.x < pageRight - edge)
  )];

  if (spans.length === 0) return [];

  const buckets: Array<{ y: number; fontSize: number; items: PositionedSpan[] }> = [];
  const radicalSpans: PositionedSpan[] = [];
  for (const span of spans) {
    if (RADICAL_SPAN_RE.test(span.str.trim())) {
      radicalSpans.push(span);
      continue;
    }
    let target: { y: number; fontSize: number; items: PositionedSpan[] } | undefined;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const bucket of buckets) {
      if (bucket.items[0]?.rotated !== span.rotated) continue;
      const tol = Math.max(2.5, Math.min(bucket.fontSize, span.fontSize) * 0.45);
      const dist = Math.abs(span.y - bucket.y);
      if (dist <= tol && dist < bestDist) {
        bestDist = dist;
        target = bucket;
      }
    }
    if (target) {
      target.items.push(span);
      if (span.fontSize > target.fontSize) {
        target.fontSize = span.fontSize;
      }
    } else {
      buckets.push({ y: span.y, fontSize: span.fontSize, items: [span] });
    }
  }

  for (const span of radicalSpans) {
    let target: { y: number; fontSize: number; items: PositionedSpan[] } | undefined;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const bucket of buckets) {
      if (bucket.items[0]?.rotated !== span.rotated) continue;
      const refSize = Math.max(bucket.fontSize, span.fontSize);
      const dy = span.y - bucket.y;
      const lowerTol = Math.max(2.5, Math.min(bucket.fontSize, span.fontSize) * 0.45);
      const upperTol = Math.max(2.5, refSize * 1.15);
      if (dy >= -lowerTol && dy <= upperTol) {
        const dist = Math.abs(dy);
        if (dist < bestDist) {
          bestDist = dist;
          target = bucket;
        }
      }
    }
    if (target) {
      target.items.push(span);
    } else {
      buckets.push({ y: span.y, fontSize: span.fontSize, items: [span] });
    }
  }

  buckets.sort((left, right) => right.y - left.y);

  const lines: PdfLineInfo[] = [];
  for (const bucket of buckets) {
    bucket.items.sort((left, right) => left.x - right.x);
    let lineText = "";
    let prev: PositionedSpan | undefined;
    let firstNonEmptyBold: boolean | undefined;
    let boldChars = 0;
    let rotatedChars = 0;
    let totalChars = 0;

    for (const span of bucket.items) {
      const trimmedLen = span.str.trim().length;
      if (trimmedLen > 0) {
        if (firstNonEmptyBold === undefined) {
          firstNonEmptyBold = span.bold;
        }
        totalChars += trimmedLen;
        if (span.bold) boldChars += trimmedLen;
        if (span.rotated) rotatedChars += trimmedLen;
      }

      if (prev) {
        const gap = span.x - (prev.x + prev.width);
        const tabThreshold = Math.max(12, Math.max(prev.fontSize, span.fontSize) * 1.5);
        const spaceThreshold = Math.max(1.5, Math.min(prev.fontSize, span.fontSize) * 0.18);
        if (gap >= tabThreshold) {
          lineText = lineText.replace(/[ ]+$/, "") + "\t" + span.str.replace(/^[ ]+/, "");
        } else if (
          gap >= spaceThreshold &&
          !lineText.endsWith(" ") &&
          !lineText.endsWith("\t") &&
          !span.str.startsWith(" ")
        ) {
          lineText += " " + span.str;
        } else {
          lineText += span.str;
        }
      } else {
        lineText = span.str;
      }
      prev = span;
    }

    const cleaned = lineText.replace(/[ ]+\t/g, "\t").replace(/\t[ ]+/g, "\t").trim();
    if (!cleaned) continue;
    const isBold =
      firstNonEmptyBold === true || (totalChars > 0 && boldChars / totalChars >= 0.6);
    const isLineRotated = totalChars > 0 && rotatedChars / totalChars > 0.5;
    lines.push({
      text: cleaned,
      bold: isBold,
      y: bucket.y,
      fontSize: Math.round(bucket.fontSize * 100) / 100,
      ...(isLineRotated ? { rotated: true } : {}),
    });
  }

  return lines;
}

function inspectOperatorMetrics(
  opList: { fnArray: number[]; argsArray: unknown[] },
  ops: typeof PdfJsDist.OPS,
  pageArea: number,
  collectCurves: boolean,
  pageNumber: number,
  filename: string,
  curves: SpectrumCurve[],
  maxCurves: number,
): { drawingOpCount: number; rasterImageCount: number; hasLargeRasterImage: boolean } {
  let drawingOpCount = 0;
  let rasterImageCount = 0;
  let hasLargeRasterImage = false;
  let ctm: AffineMatrix = [1, 0, 0, 1, 0, 0];
  const stack: AffineMatrix[] = [];

  let currentPts: CurvePoint[] = [];
  const flushCurve = () => {
    if (!collectCurves || curves.length >= maxCurves) {
      currentPts = [];
      return;
    }
    if (currentPts.length >= 16) {
      const xs = currentPts.map((pt) => pt.x);
      const ys = currentPts.map((pt) => pt.y);
      const dx = Math.max(...xs) - Math.min(...xs);
      const dy = Math.max(...ys) - Math.min(...ys);
      if (dx > 20 && dy > 2) {
        let monotonic = 0;
        for (let k = 1; k < currentPts.length; k++) {
          const curr = currentPts[k];
          const prev = currentPts[k - 1];
          if (curr && prev && curr.x >= prev.x - 0.5) monotonic++;
        }
        const ratio = monotonic / (currentPts.length - 1);
        if (ratio > 0.72 || ratio < 0.28) {
          curves.push({
            id: `pdf-p${pageNumber}-c${curves.length + 1}`,
            label: `Page ${pageNumber} · Vector path #${curves.length + 1} (${currentPts.length} pts)`,
            source: filename,
            points: currentPts.slice(0, 600),
          });
        }
      }
    }
    currentPts = [];
  };

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];

    if (fn === ops.save) {
      stack.push([ctm[0], ctm[1], ctm[2], ctm[3], ctm[4], ctm[5]]);
    } else if (fn === ops.restore) {
      const popped = stack.pop();
      ctm = popped ?? [1, 0, 0, 1, 0, 0];
    } else if (fn === ops.transform && Array.isArray(args) && args.length >= 6) {
      const next: AffineMatrix = [
        Number(args[0]),
        Number(args[1]),
        Number(args[2]),
        Number(args[3]),
        Number(args[4]),
        Number(args[5]),
      ];
      if (next.every((v) => Number.isFinite(v))) {
        ctm = multiplyMatrix(ctm, next);
      }
    } else if (
      fn === ops.paintImageXObject ||
      fn === ops.paintInlineImageXObject ||
      fn === ops.paintImageMaskXObject ||
      fn === ops.paintImageXObjectRepeat ||
      fn === ops.paintInlineImageXObjectGroup
    ) {
      rasterImageCount++;
      const renderedArea = Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]);
      if (pageArea > 0 && renderedArea >= LARGE_RASTER_AREA_RATIO * pageArea) {
        hasLargeRasterImage = true;
      }
    } else if (fn === ops.constructPath && Array.isArray(args)) {
      if (typeof args[0] === "number" && Array.isArray(args[1])) {
        const packed = args[1][0] as Float32Array | number[] | undefined;
        if (packed && typeof packed.length === "number") {
          let pi = 0;
          while (pi < packed.length) {
            const drawOp = packed[pi++];
            if (drawOp === DRAW_OP_MOVE_TO) {
              const x = packed[pi++];
              const y = packed[pi++];
              if (collectCurves) {
                flushCurve();
                if (x !== undefined && y !== undefined) {
                  currentPts.push({ x, y });
                }
              }
            } else if (drawOp === DRAW_OP_LINE_TO) {
              const x = packed[pi++];
              const y = packed[pi++];
              drawingOpCount++;
              if (collectCurves && x !== undefined && y !== undefined) {
                currentPts.push({ x, y });
              }
            } else if (drawOp === DRAW_OP_CURVE_TO) {
              const x = packed[pi + 4];
              const y = packed[pi + 5];
              pi += 6;
              drawingOpCount++;
              if (collectCurves && x !== undefined && y !== undefined) {
                currentPts.push({ x, y });
              }
            } else if (drawOp === DRAW_OP_QUADRATIC_CURVE_TO) {
              const x = packed[pi + 2];
              const y = packed[pi + 3];
              pi += 4;
              drawingOpCount++;
              if (collectCurves && x !== undefined && y !== undefined) {
                currentPts.push({ x, y });
              }
            } else if (drawOp === DRAW_OP_CLOSE_PATH) {
              if (collectCurves) flushCurve();
            } else {
              break;
            }
          }
          if (collectCurves) flushCurve();
        }
      } else {
        const subOps = args[0] as number[] | undefined;
        const coords = args[1] as number[] | Float32Array | undefined;
        if (Array.isArray(subOps) && coords) {
          let ci = 0;
          const pushCoord = (xIdx: number, yIdx: number) => {
            const x = coords[xIdx];
            const y = coords[yIdx];
            if (x !== undefined && y !== undefined) {
              currentPts.push({ x, y });
            }
          };
          for (const sub of subOps) {
            if (sub === ops.moveTo) {
              if (collectCurves) {
                flushCurve();
                pushCoord(ci, ci + 1);
              }
              ci += 2;
            } else if (sub === ops.lineTo) {
              drawingOpCount++;
              if (collectCurves) pushCoord(ci, ci + 1);
              ci += 2;
            } else if (sub === ops.curveTo) {
              drawingOpCount++;
              if (collectCurves) pushCoord(ci + 4, ci + 5);
              ci += 6;
            } else if (sub === ops.curveTo2 || sub === ops.curveTo3) {
              drawingOpCount++;
              if (collectCurves) pushCoord(ci + 2, ci + 3);
              ci += 4;
            } else if (sub === ops.rectangle) {
              drawingOpCount++;
              if (collectCurves) flushCurve();
              ci += 4;
            } else if (sub === ops.closePath) {
              if (collectCurves) flushCurve();
            }
          }
          if (collectCurves) flushCurve();
        }
      }
    } else if (fn === ops.moveTo && Array.isArray(args)) {
      if (collectCurves) {
        flushCurve();
        currentPts.push({ x: Number(args[0]), y: Number(args[1]) });
      }
    } else if (fn === ops.lineTo && Array.isArray(args)) {
      drawingOpCount++;
      if (collectCurves) {
        currentPts.push({ x: Number(args[0]), y: Number(args[1]) });
      }
    } else if (
      fn === ops.curveTo ||
      fn === ops.curveTo2 ||
      fn === ops.curveTo3 ||
      fn === ops.rectangle
    ) {
      drawingOpCount++;
    } else if (
      fn === ops.stroke ||
      fn === ops.fill ||
      fn === ops.eoFill
    ) {
      if (collectCurves) flushCurve();
    }
  }
  if (collectCurves) flushCurve();

  return {
    drawingOpCount,
    rasterImageCount,
    hasLargeRasterImage,
  };
}

async function resolvePdfRuntime(): Promise<typeof PdfJsDist> {
  if (typeof window !== "undefined") {
    return loadPdfReader();
  }
  const nodeModuleId = ["pdfjs-dist", "legacy", "build", "pdf.mjs"].join("/");
  return (await import(nodeModuleId)) as typeof PdfJsDist;
}

export async function unpackPdfFile(
  buffer: ArrayBuffer,
  filename: string,
  maxRenderPages = 8,
  options?: PdfUnpackOptions,
): Promise<UnpackedPdf> {
  const pdf = await resolvePdfRuntime();
  const task = pdf.getDocument({
    data: new Uint8Array(buffer).slice(),
    isEvalSupported: false,
    useSystemFonts: true,
  });

  const doc = await task.promise;
  const pageCount = doc.numPages;
  const maxPages = options?.maxPages ?? DEFAULT_MAX_PAGES;
  const maxTextChars = options?.maxTextChars ?? DEFAULT_MAX_TEXT_CHARS;
  const preserveLayout = options?.preserveLayout ?? false;
  const collectPageMetrics = options?.collectPageMetrics ?? false;
  const maxCurvePages = options?.maxCurvePages ?? DEFAULT_MAX_CURVE_PAGES;
  const maxCurves = options?.maxCurves ?? DEFAULT_MAX_CURVES;
  const effectiveRenderPages = options?.maxRenderPages ?? maxRenderPages;

  const limitPages = Math.min(pageCount, Math.max(0, maxPages));
  const textParts: string[] = [];
  const pages: ExtractedPdfPage[] = [];
  const pagesMeta: ExtractedPdfPageMeta[] = [];
  const curves: SpectrumCurve[] = [];

  const ops = pdf.OPS;

  try {
    for (let p = 1; p <= limitPages; p++) {
      const page = await doc.getPage(p);
      const baseViewport = page.getViewport({ scale: 1 });
      const pageArea = baseViewport.width * baseViewport.height;
      const needCurves = p <= maxCurvePages && curves.length < maxCurves;
      const needOps = collectPageMetrics || preserveLayout || needCurves;

      let drawingOpCount = 0;
      let rasterImageCount = 0;
      let hasLargeRasterImage = false;

      if (needOps) {
        try {
          const opList = await page.getOperatorList();
          const metrics = inspectOperatorMetrics(
            opList,
            ops,
            pageArea,
            needCurves,
            p,
            filename,
            curves,
            maxCurves,
          );
          drawingOpCount = metrics.drawingOpCount;
          rasterImageCount = metrics.rasterImageCount;
          hasLargeRasterImage = metrics.hasLargeRasterImage;
        } catch {}
      }

      const content = await page.getTextContent();
      let pageText: string;
      let lines: PdfLineInfo[] = [];

      if (preserveLayout || collectPageMetrics) {
        lines = extractLayoutLines(page, content);
        pageText = lines.map((line) => line.text).join("\n");
      } else {
        const mathaCache = new Map<string, boolean>();
        pageText = content.items
          .map((item) => {
            if (!("str" in item)) return "";
            let isMatha = mathaCache.get(item.fontName);
            if (isMatha === undefined) {
              isMatha = detectTexMathaFont(page, item.fontName);
              mathaCache.set(item.fontName, isMatha);
            }
            return isMatha ? decodeTexMathaGlyphs(item.str) : item.str;
          })
          .join(" ");
      }
      textParts.push(pageText);

      if (collectPageMetrics) {
        drawingOpCount += countDingbatsGlyphs(page, content);
        pagesMeta.push({
          pageNumber: p,
          width: baseViewport.width,
          height: baseViewport.height,
          text: pageText,
          lines,
          drawingOpCount,
          rasterImageCount,
          hasLargeRasterImage,
        });
      }

      if (p <= effectiveRenderPages && typeof document !== "undefined") {
        const viewport = page.getViewport({ scale: 1.5 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext("2d");
        if (ctx) {
          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
          pages.push({
            pageNumber: p,
            width: canvas.width,
            height: canvas.height,
            imageDataUrl: canvas.toDataURL("image/png"),
          });
        }
      }
    }
  } finally {
    await doc.destroy();
  }

  const joinedText = textParts.join("\n\n");
  const textTruncated = joinedText.length > maxTextChars;
  const pageTruncated = limitPages < pageCount;
  const text = textTruncated ? joinedText.slice(0, maxTextChars) : joinedText;

  return {
    filename,
    pageCount,
    ...(options
      ? {
          extractedPageCount: limitPages,
          truncated: textTruncated || pageTruncated,
        }
      : {}),
    text,
    pages,
    ...(collectPageMetrics ? { pagesMeta } : {}),
    curves,
  };
}

export async function unpackDissertationPdf(
  buffer: ArrayBuffer,
  filename: string,
  options?: Omit<PdfUnpackOptions, "preserveLayout" | "collectPageMetrics"> & {
    preserveLayout?: boolean | undefined;
    collectPageMetrics?: boolean | undefined;
  },
): Promise<UnpackedPdf> {
  return unpackPdfFile(buffer, filename, options?.maxRenderPages ?? 0, {
    maxPages: options?.maxPages ?? Number.MAX_SAFE_INTEGER,
    maxTextChars: options?.maxTextChars ?? DISSERTATION_MAX_TEXT_CHARS,
    preserveLayout: options?.preserveLayout ?? true,
    collectPageMetrics: options?.collectPageMetrics ?? true,
    maxCurvePages: options?.maxCurvePages ?? 0,
    maxCurves: options?.maxCurves ?? DEFAULT_MAX_CURVES,
    maxRenderPages: options?.maxRenderPages ?? 0,
  });
}
