import { getProcessMap, setBoundedLru, touchBoundedLru } from "../process-cache";
import type { ColumnData, PrngHit } from "./supplement";
import {
  isOversizedWorksheetEntry,
  LARGE_SHEET_COMPRESSED_BYTES,
  LARGE_SHEET_UNCOMPRESSED_BYTES,
  listXlsxZipEntries,
  sliceZipEntryPayload,
  streamXlsxWorksheetRows,
  type XlsxZipEntry,
} from "./xlsx-stream";

export type MatlabPrngFamily = "matlab_randn" | "matlab_rand";

export type MatlabPrngHit = Omit<PrngHit, "family"> & {
  family: MatlabPrngFamily;
  orientation: "column" | "row";
  range?: string;
};

export type AnyPrngHit = PrngHit | MatlabPrngHit;

export type NumericSeries = {
  sheet: string;
  name: string;
  values: number[];
  orientation: "column" | "row";
  range?: string;
};

export const MATLAB_COMMON_SEEDS: readonly number[] = [
  ...Array.from({ length: 101 }, (_, i) => i),
  123,
  200,
  256,
  314,
  420,
  500,
  777,
  1000,
  1024,
  1234,
  1337,
  2020,
  2021,
  2022,
  2023,
  2024,
  2025,
  2026,
  4242,
  5489,
  9999,
  12345,
  54321,
  123456,
  123456789,
];

const ZIGGURAT_TAIL = 3.654152885361009;
const ZIGGURAT_AREA = 0.004928673233974658;
const TWO_POW_NEG_52 = 2 ** -52;

const ZIGGURAT_WIDTH = new Float64Array(257);
const ZIGGURAT_DENSITY = new Float64Array(257);

(function initZigguratTable() {
  const tailDensity = Math.exp(-0.5 * ZIGGURAT_TAIL * ZIGGURAT_TAIL);
  ZIGGURAT_WIDTH[0] = 0;
  ZIGGURAT_WIDTH[255] = ZIGGURAT_TAIL;
  ZIGGURAT_WIDTH[256] = ZIGGURAT_AREA / tailDensity;
  for (let j = 254; j >= 1; j--) {
    const nextW = ZIGGURAT_WIDTH[j + 1] ?? ZIGGURAT_TAIL;
    ZIGGURAT_WIDTH[j] = Math.sqrt(
      -2 * Math.log(ZIGGURAT_AREA / nextW + Math.exp(-0.5 * nextW * nextW)),
    );
  }
  for (let j = 0; j <= 255; j++) {
    const w = ZIGGURAT_WIDTH[j] ?? 0;
    ZIGGURAT_DENSITY[j] = Math.exp(-0.5 * w * w);
  }
  ZIGGURAT_DENSITY[256] = 0;
})();

export class MatlabMT19937 {
  private mt = new Uint32Array(624);
  private index = 624;

  constructor(seed: number) {
    this.seedInt(seed);
  }

  private at(idx: number): number {
    return this.mt[idx] ?? 0;
  }

  private seedInt(s: number) {
    this.mt[0] = s >>> 0;
    for (let i = 1; i < 624; i++) {
      const prevVal = this.at(i - 1);
      const prev = prevVal ^ (prevVal >>> 30);
      this.mt[i] = (Math.imul(1812433253, prev) + i) >>> 0;
    }
    this.index = 624;
  }

  private twist() {
    for (let i = 0; i < 624; i++) {
      const y =
        (this.at(i) & 0x80000000) + (this.at((i + 1) % 624) & 0x7fffffff);
      let next = this.at((i + 397) % 624) ^ (y >>> 1);
      if (y & 1) next ^= 0x9908b0df;
      this.mt[i] = next >>> 0;
    }
    this.index = 0;
  }

  nextUint32(): number {
    if (this.index >= 624) this.twist();
    let y = this.at(this.index++);
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }

  nextDouble(): number {
    const a = this.nextUint32() >>> 5;
    const b = this.nextUint32() >>> 6;
    return (a * 67108864.0 + b) / 9007199254740992.0;
  }

  nextZigguratNormal(): number {
    while (true) {
      const a = this.nextUint32();
      const b = this.nextUint32();
      const layer = (b >>> 24) + 1;
      const wLayer = ZIGGURAT_WIDTH[layer] ?? ZIGGURAT_TAIL;
      const wPrev = ZIGGURAT_WIDTH[layer - 1] ?? 0;
      const signedU =
        ((a >>> 3) * 16777216 + (b & 0x00ffffff)) * TWO_POW_NEG_52 - 1.0;
      const z = signedU * wLayer;
      if (Math.abs(z) < wPrev) {
        return z;
      }
      if (layer === 256) {
        while (true) {
          const u1 = Math.max(1e-300, this.nextDouble());
          const u2 = Math.max(1e-300, this.nextDouble());
          const x = -Math.log(u1) / ZIGGURAT_TAIL;
          const y = -Math.log(u2);
          if (2.0 * y >= x * x) {
            return z < 0 ? -(ZIGGURAT_TAIL + x) : ZIGGURAT_TAIL + x;
          }
        }
      }
      const fLayer = ZIGGURAT_DENSITY[layer] ?? 0;
      const fPrev = ZIGGURAT_DENSITY[layer - 1] ?? 1;
      const v = this.nextDouble();
      if (fLayer + v * (fPrev - fLayer) < Math.exp(-0.5 * z * z)) {
        return z;
      }
    }
  }
}

const PRNG_CACHE_MAX = 128;
const PRNG_MAX_CACHED_LEN = 65_536;
const prngCache = getProcessMap<string, Float64Array>("forensics:matlab:prngCache");

function getMatlabSequence(
  family: MatlabPrngFamily,
  seed: number,
  length: number,
): Float64Array {
  const key = `${family}:${seed}`;
  const cached = touchBoundedLru(prngCache, key);
  if (cached && cached.length >= length) {
    return cached;
  }
  const targetLen =
    cached && length <= PRNG_MAX_CACHED_LEN
      ? Math.min(PRNG_MAX_CACHED_LEN, Math.max(length, cached.length * 2))
      : length;
  const mt = new MatlabMT19937(seed);
  const out = new Float64Array(targetLen);
  if (family === "matlab_randn") {
    for (let i = 0; i < targetLen; i++) out[i] = mt.nextZigguratNormal();
  } else {
    for (let i = 0; i < targetLen; i++) out[i] = mt.nextDouble();
  }
  if (targetLen <= PRNG_MAX_CACHED_LEN) {
    setBoundedLru(prngCache, key, out, PRNG_CACHE_MAX);
  }
  return out;
}

export function generateMatlabRandnSequence(
  seed: number,
  length: number,
): number[] {
  return Array.from(
    getMatlabSequence("matlab_randn", seed, length).subarray(0, length),
  );
}

export function generateMatlabRandSequence(
  seed: number,
  length: number,
): number[] {
  return Array.from(
    getMatlabSequence("matlab_rand", seed, length).subarray(0, length),
  );
}

function looksMonotonicGrid(values: number[]): boolean {
  if (values.length < 6) return false;
  const v0 = values[0];
  const v1 = values[1];
  if (v0 === undefined || v1 === undefined) return false;
  const d0 = v1 - v0;
  if (Math.abs(d0) < 1e-12) return false;
  for (let i = 2; i < Math.min(values.length, 40); i++) {
    const cur = values[i];
    const prev = values[i - 1];
    if (cur === undefined || prev === undefined) return false;
    if (Math.abs(cur - prev - d0) > Math.max(1e-5, Math.abs(d0) * 1e-3)) {
      return false;
    }
  }
  return true;
}

function buildMatlabReproCommand(
  family: MatlabPrngFamily,
  seed: number,
  n: number,
  offset: number,
  slope: number,
  intercept: number,
  exactDirect: boolean,
): string {
  const fn = family === "matlab_randn" ? "randn" : "rand";
  const total = n + offset;
  const slice = offset > 0 ? `x = x(${offset + 1}:${total}); ` : "";
  const transform = exactDirect
    ? "disp(x)"
    : `disp(${slope.toPrecision(6)} * x + ${intercept.toPrecision(6)})`;
  return `matlab -batch "rng(${seed}, 'twister'); x = ${fn}(1, ${total}); ${slice}${transform}"`;
}

type PreparedSeries = {
  series: NumericSeries;
  key: string;
  n: number;
  my: number;
  syy: number;
  rangeY: number;
  yNorm: Float64Array;
  threshold: number;
  subIdx: Int32Array;
  subYNorm: Float64Array;
  minSubR: number;
};

function prepareSeries(series: NumericSeries): PreparedSeries | null {
  if (series.values.length < 8) return null;
  const n = Math.min(series.values.length, 250);
  const sampleSlice = series.values.slice(0, Math.min(n, 60));
  if (new Set(sampleSlice).size < 6) return null;
  if (looksMonotonicGrid(series.values)) return null;

  let sy = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = series.values[i] ?? 0;
    sy += v;
    if (v < minY) minY = v;
    if (v > maxY) maxY = v;
  }
  const my = sy / n;
  const rangeY = maxY - minY;
  if (rangeY <= 1e-12) return null;

  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dy = (series.values[i] ?? 0) - my;
    syy += dy * dy;
  }
  if (syy <= 1e-18) return null;

  const invNorm = 1 / Math.sqrt(syy);
  const yNorm = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    yNorm[i] = ((series.values[i] ?? 0) - my) * invNorm;
  }

  const threshold = n >= 12 ? 0.999 : 0.9999;

  let subIdx = new Int32Array(0);
  let subYNorm = new Float64Array(0);
  let minSubR = -1;
  if (n > 20) {
    const order = Array.from({ length: n }, (_, i) => i).toSorted(
      (a, b) => (series.values[a] ?? 0) - (series.values[b] ?? 0),
    );
    const chosen = [...order.slice(0, 4), ...order.slice(n - 4)];
    let subSum = 0;
    for (const idx of chosen) subSum += series.values[idx] ?? 0;
    const subMy = subSum / chosen.length;
    let subSyy = 0;
    for (const idx of chosen) {
      const d = (series.values[idx] ?? 0) - subMy;
      subSyy += d * d;
    }
    const energyFrac = subSyy / syy;
    const maxErr2 = 2 * (1 - threshold);
    if (subSyy > 1e-18 && energyFrac > maxErr2) {
      minSubR = Math.sqrt(Math.max(0, 1 - maxErr2 / energyFrac)) - 1e-4;
      subIdx = Int32Array.from(chosen);
      const subInv = 1 / Math.sqrt(subSyy);
      subYNorm = new Float64Array(chosen.length);
      for (let k = 0; k < chosen.length; k++) {
        subYNorm[k] = ((series.values[chosen[k] ?? 0] ?? 0) - subMy) * subInv;
      }
    }
  }

  return {
    series,
    key: `${series.orientation}::${series.sheet}::${series.name}`,
    n,
    my,
    syy,
    rangeY,
    yNorm,
    threshold,
    subIdx,
    subYNorm,
    minSubR,
  };
}

export function scanMatlabPrngSeries(
  seriesList: NumericSeries[],
  extraSeeds: number[] = [],
  options: {
    maxOffset?: number;
    families?: MatlabPrngFamily[];
    maxSeries?: number;
  } = {},
): MatlabPrngHit[] {
  const maxOffset = Math.max(0, Math.min(64, options.maxOffset ?? 24));
  const maxSeries = Math.max(1, options.maxSeries ?? 4000);
  const families: Array<{ key: MatlabPrngFamily; label: string }> = (
    options.families ?? ["matlab_randn", "matlab_rand"]
  ).map((key) => ({
    key,
    label:
      key === "matlab_randn"
        ? "MATLAB MT19937 Ziggurat normal (randn)"
        : "MATLAB MT19937 uniform (rand)",
  }));

  const prepared: PreparedSeries[] = [];
  for (const s of seriesList) {
    if (prepared.length >= maxSeries) break;
    const p = prepareSeries(s);
    if (p) prepared.push(p);
  }
  if (!prepared.length) return [];

  const seeds = [
    ...new Set([
      ...MATLAB_COMMON_SEEDS,
      ...extraSeeds.filter((s) => Number.isInteger(s) && s >= 0),
    ]),
  ];

  let maxN = 0;
  for (const p of prepared) if (p.n > maxN) maxN = p.n;
  const maxCheckLen = Math.min(250, maxN);

  const hits: MatlabPrngHit[] = [];
  const matchedKeys = new Set<string>();

  for (const seed of seeds) {
    for (const fam of families) {
      const seq = getMatlabSequence(fam.key, seed, maxCheckLen + maxOffset);
      for (const p of prepared) {
        if (matchedKeys.has(p.key)) continue;
        const {
          series,
          n,
          my,
          syy,
          rangeY,
          yNorm,
          threshold,
          subIdx,
          subYNorm,
          minSubR,
        } = p;

        let sx = 0;
        let sx2 = 0;
        for (let i = 0; i < n; i++) {
          const xi = seq[i] ?? 0;
          sx += xi;
          sx2 += xi * xi;
        }

        for (let offset = 0; offset <= maxOffset; offset++) {
          if (offset > 0) {
            const outX = seq[offset - 1] ?? 0;
            const inX = seq[offset + n - 1] ?? 0;
            sx += inX - outX;
            sx2 += inX * inX - outX * outX;
          }
          const sxx = sx2 - (sx * sx) / n;
          if (sxx <= 1e-18) continue;

          if (minSubR > 0) {
            const sm = subIdx.length;
            let subSx = 0;
            let subSx2 = 0;
            let subDot = 0;
            for (let k = 0; k < sm; k++) {
              const xv = seq[(subIdx[k] ?? 0) + offset] ?? 0;
              subSx += xv;
              subSx2 += xv * xv;
              subDot += xv * (subYNorm[k] ?? 0);
            }
            const subSxx = subSx2 - (subSx * subSx) / sm;
            if (subSxx <= 1e-18) continue;
            if (Math.abs(subDot / Math.sqrt(subSxx)) < minSubR) continue;
          }

          let dot = 0;
          for (let i = 0; i < n; i++) {
            dot += (seq[offset + i] ?? 0) * (yNorm[i] ?? 0);
          }
          const r = dot / Math.sqrt(sxx);
          if (Math.abs(r) < threshold) continue;

          const mx = sx / n;
          const sxy = dot * Math.sqrt(syy);
          const slope = sxy / sxx;
          const intercept = my - slope * mx;
          let maxResidual = 0;
          let maxDirect = 0;
          for (let i = 0; i < n; i++) {
            const xi = seq[offset + i] ?? 0;
            const yi = series.values[i] ?? 0;
            const res = Math.abs(yi - (slope * xi + intercept));
            if (res > maxResidual) maxResidual = res;
            const dir = Math.abs(yi - xi);
            if (dir > maxDirect) maxDirect = dir;
          }

          if (maxResidual > Math.max(1e-3, rangeY * 0.015)) continue;

          const exactDirect =
            maxDirect <= 1e-3 &&
            Math.abs(slope - 1) <= 1e-2 &&
            Math.abs(intercept) <= 1e-2;
          const sampleN = Math.min(6, n);
          const sampleGenerated = Array.from(
            seq.subarray(offset, offset + sampleN),
            (v) => (exactDirect ? v : slope * v + intercept),
          );

          const hit: MatlabPrngHit = {
            sheet: series.sheet,
            column: series.name,
            family: fam.key,
            familyLabel: fam.label,
            orientation: series.orientation,
            seed,
            offset,
            count: n,
            r,
            slope,
            intercept,
            maxResidual,
            exactDirect,
            reproCommand: buildMatlabReproCommand(
              fam.key,
              seed,
              n,
              offset,
              slope,
              intercept,
              exactDirect,
            ),
            sampleGenerated,
            sampleObserved: series.values.slice(0, sampleN),
          };
          if (series.range !== undefined) {
            hit.range = series.range;
          }
          hits.push(hit);
          matchedKeys.add(p.key);
          break;
        }
      }
    }
  }
  return hits;
}

export function columnsToNumericSeries(columns: ColumnData[]): NumericSeries[] {
  return columns.map((c) => ({
    sheet: c.sheet,
    name: c.name,
    values: c.values,
    orientation: "column",
  }));
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  void writer.write(copy).then(() => writer.close());
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const ch of chunks) {
    out.set(ch, pos);
    pos += ch.byteLength;
  }
  return out;
}

async function inflateZipEntryText(
  bytes: Uint8Array,
  view: DataView,
  entry: XlsxZipEntry,
  decoder: TextDecoder,
): Promise<string | null> {
  const raw = sliceZipEntryPayload(bytes, view, entry);
  if (!raw) return null;
  if (entry.compression === 0) {
    return decoder.decode(raw);
  }
  if (entry.compression === 8) {
    const inflated = await inflateRaw(raw);
    return decoder.decode(inflated);
  }
  return null;
}

function unescapeXml(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function colLettersToIndex(ref: string): number {
  let n = 0;
  for (let i = 0; i < ref.length; i++) {
    n = n * 26 + (ref.charCodeAt(i) - 64);
  }
  return n - 1;
}

function parseRowInnerCells(
  rowInner: string,
  sharedStrings: string[],
  rowLabels: Map<number, { colIdx: number; text: string }>,
  rowCells: Map<
    number,
    Array<{ colIdx: number; colLetters: string; value: number }>
  >,
  colHeaders?: Map<number, string>,
  colValues?: Map<number, number[]>,
  maxColValues = 400,
): void {
  for (const cellMatch of rowInner.matchAll(
    /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
  )) {
    const attrs = cellMatch[1] ?? "";
    const inner = cellMatch[2] ?? "";
    if (!inner) continue;
    const ref = attrs.match(/\br="([A-Z]+)(\d+)"/);
    const colLetters = ref?.[1];
    const rowStr = ref?.[2];
    if (!colLetters || !rowStr) continue;
    const rowNum = Number(rowStr);
    const colIdx = colLettersToIndex(colLetters);
    const cellType = attrs.match(/\bt="([^"]+)"/)?.[1] || "";
    const vText = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];

    if (
      cellType === "s" ||
      cellType === "str" ||
      cellType === "inlineStr"
    ) {
      let label = "";
      if (cellType === "s" && vText !== undefined) {
        label = sharedStrings[Number(vText)] || "";
      } else if (cellType === "inlineStr") {
        const inlineText = inner.match(/<t\b[^>]*>([\s\S]*?)<\/t>/)?.[1];
        label = inlineText !== undefined ? unescapeXml(inlineText) : "";
      } else if (vText !== undefined) {
        label = unescapeXml(vText);
      }
      const trimmed = label.trim().slice(0, 48);
      if (trimmed) {
        const existing = rowLabels.get(rowNum);
        if (!existing || colIdx < existing.colIdx) {
          rowLabels.set(rowNum, { colIdx, text: trimmed.slice(0, 40) });
        }
        if (
          colHeaders &&
          rowNum <= 3 &&
          !Number.isFinite(Number(trimmed)) &&
          !colHeaders.has(colIdx)
        ) {
          colHeaders.set(colIdx, trimmed);
        }
      }
      continue;
    }

    if (vText === undefined) continue;
    const num = Number(vText);
    if (!Number.isFinite(num)) continue;
    const list = rowCells.get(rowNum) || [];
    list.push({ colIdx, colLetters, value: num });
    rowCells.set(rowNum, list);

    if (colValues) {
      const colList = colValues.get(colIdx) || [];
      if (colList.length < maxColValues) {
        colList.push(num);
      }
      colValues.set(colIdx, colList);
    }
  }
}

async function parseXlsxSeriesWithStreaming(
  buffer: ArrayBuffer,
  maxRowsPerSheet = 120,
  maxXmlRowsPerSheet = 400,
  options: {
    includeOversizedColumns?: boolean;
    largeSheetUncompressedBytes?: number;
    largeSheetCompressedBytes?: number;
  } = {},
): Promise<{ rowSeries: NumericSeries[]; oversizedColSeries: NumericSeries[] }> {
  const zipEntries = listXlsxZipEntries(buffer);
  if (!zipEntries.size) return { rowSeries: [], oversizedColSeries: [] };

  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder("utf-8");
  const uncompressedThreshold =
    options.largeSheetUncompressedBytes ?? LARGE_SHEET_UNCOMPRESSED_BYTES;
  const compressedThreshold =
    options.largeSheetCompressedBytes ?? LARGE_SHEET_COMPRESSED_BYTES;

  const readSmallEntry = async (name: string): Promise<string | undefined> => {
    const entry = zipEntries.get(name);
    if (!entry) return undefined;
    if (isOversizedWorksheetEntry(entry, uncompressedThreshold, compressedThreshold)) {
      return undefined;
    }
    const text = await inflateZipEntryText(bytes, view, entry, decoder);
    return text ?? undefined;
  };

  const sharedStrings: string[] = [];
  const ssXml = await readSmallEntry("xl/sharedStrings.xml");
  if (ssXml) {
    for (const si of ssXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
      const siInner = si[1] ?? "";
      const parts = [...siInner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(
        (m) => unescapeXml(m[1] ?? ""),
      );
      sharedStrings.push(parts.join(""));
    }
  }

  const sheetMeta: Array<{ name: string; target: string }> = [];
  const wbXml = (await readSmallEntry("xl/workbook.xml")) || "";
  const relsXml = (await readSmallEntry("xl/_rels/workbook.xml.rels")) || "";
  const relMap = new Map<string, string>();
  for (const r of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = r[0].match(/\bId="([^"]+)"/)?.[1];
    const target = r[0].match(/\bTarget="([^"]+)"/)?.[1];
    if (id && target) {
      const cleanTarget = target.replace(/^\/+/, "");
      relMap.set(
        id,
        cleanTarget.startsWith("xl/") ? cleanTarget : "xl/" + cleanTarget,
      );
    }
  }
  for (const sh of wbXml.matchAll(/<sheet\b[^>]*>/g)) {
    const name = unescapeXml(sh[0].match(/\bname="([^"]+)"/)?.[1] || "Sheet");
    const rId = sh[0].match(/\br:id="([^"]+)"/)?.[1] || "";
    const target = relMap.get(rId);
    if (target) sheetMeta.push({ name, target });
  }
  if (!sheetMeta.length) {
    for (const key of zipEntries.keys()) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/.test(key)) {
        sheetMeta.push({ name: key.split("/").pop() || "Sheet", target: key });
      }
    }
  }

  const rowSeries: NumericSeries[] = [];
  const oversizedColSeries: NumericSeries[] = [];

  for (const { name: sheetName, target } of sheetMeta) {
    const entry = zipEntries.get(target);
    if (!entry) continue;

    const rowLabels = new Map<number, { colIdx: number; text: string }>();
    const rowCells = new Map<
      number,
      Array<{ colIdx: number; colLetters: string; value: number }>
    >();
    const oversized = isOversizedWorksheetEntry(
      entry,
      uncompressedThreshold,
      compressedThreshold,
    );
    const colHeaders =
      oversized && options.includeOversizedColumns
        ? new Map<number, string>()
        : undefined;
    const colValues =
      oversized && options.includeOversizedColumns
        ? new Map<number, number[]>()
        : undefined;

    if (oversized) {
      await streamXlsxWorksheetRows(
        buffer,
        entry,
        (_rowAttrs, rowInner) => {
          parseRowInnerCells(
            rowInner,
            sharedStrings,
            rowLabels,
            rowCells,
            colHeaders,
            colValues,
            maxXmlRowsPerSheet,
          );
        },
        { maxRows: maxXmlRowsPerSheet },
      );
    } else {
      const xml = await inflateZipEntryText(bytes, view, entry, decoder);
      if (!xml) continue;
      let scannedRows = 0;
      for (const rowMatch of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
        if (scannedRows >= maxXmlRowsPerSheet) break;
        scannedRows++;
        parseRowInnerCells(
          rowMatch[2] ?? "",
          sharedStrings,
          rowLabels,
          rowCells,
        );
      }
    }

    if (colValues) {
      for (const [colIdx, vals] of colValues) {
        if (vals.length < 8) continue;
        oversizedColSeries.push({
          sheet: sheetName,
          name: colHeaders?.get(colIdx) || `Column ${colIdx + 1}`,
          values: vals,
          orientation: "column",
        });
      }
    }

    let addedForSheet = 0;
    const sortedRows = [...rowCells.entries()].toSorted((a, b) => a[0] - b[0]);
    for (const [rowNum, cells] of sortedRows) {
      if (addedForSheet >= maxRowsPerSheet) break;
      if (cells.length < 8) continue;
      cells.sort((a, b) => a.colIdx - b.colIdx);

      let runStart = 0;
      for (let i = 1; i <= cells.length; i++) {
        const prev = cells[i - 1];
        const cur = cells[i];
        const contiguous =
          cur !== undefined &&
          prev !== undefined &&
          cur.colIdx === prev.colIdx + 1;
        if (!contiguous) {
          const runLen = i - runStart;
          if (runLen >= 8) {
            const first = cells[runStart];
            const last = cells[i - 1];
            if (first && last) {
              const range = `${first.colLetters}${rowNum}:${last.colLetters}${rowNum}`;
              const labelInfo = rowLabels.get(rowNum);
              const labelPrefix =
                labelInfo && labelInfo.colIdx < first.colIdx
                  ? `${labelInfo.text} (${range})`
                  : `Row ${rowNum} (${range})`;
              rowSeries.push({
                sheet: sheetName,
                name: labelPrefix,
                values: cells.slice(runStart, i).map((c) => c.value),
                orientation: "row",
                range,
              });
              addedForSheet++;
            }
          }
          runStart = i;
        }
      }
    }
  }

  return { rowSeries, oversizedColSeries };
}

export async function parseXlsxHorizontalSeries(
  buffer: ArrayBuffer,
  maxRowsPerSheet = 120,
  maxXmlRowsPerSheet = 400,
): Promise<NumericSeries[]> {
  const { rowSeries } = await parseXlsxSeriesWithStreaming(
    buffer,
    maxRowsPerSheet,
    maxXmlRowsPerSheet,
  );
  return rowSeries;
}

export function parseDelimitedHorizontalSeries(
  text: string,
  sheetName = "Pasted data",
  maxRows = 250,
): NumericSeries[] {
  const lines = text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const firstLine = lines[0];
  if (firstLine === undefined) return [];
  const delimiter = firstLine.includes("\t")
    ? "\t"
    : firstLine.includes(",")
      ? ","
      : firstLine.includes(";")
        ? ";"
        : /\s+/;

  const series: NumericSeries[] = [];
  for (let r = 0; r < lines.length && series.length < maxRows; r++) {
    const line = lines[r];
    if (!line) continue;
    const rawCells =
      typeof delimiter === "string"
        ? line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ""))
        : line.split(delimiter).map((c) => c.trim());
    if (rawCells.length < 8) continue;

    let label = "";
    const run: number[] = [];
    for (let c = 0; c < rawCells.length; c++) {
      const cell = rawCells[c] ?? "";
      if (cell === "") {
        if (run.length >= 8) break;
        run.length = 0;
        continue;
      }
      const num = Number(cell);
      if (Number.isFinite(num)) {
        run.push(num);
      } else {
        if (run.length >= 8) break;
        if (!label && run.length === 0) label = cell.slice(0, 40);
        run.length = 0;
      }
    }
    if (run.length >= 8) {
      series.push({
        sheet: sheetName,
        name: label ? `${label} (Row ${r + 1})` : `Row ${r + 1}`,
        values: run,
        orientation: "row",
      });
    }
  }
  return series;
}

export function mergePrngHits(
  baseHits: PrngHit[],
  matlabHits: MatlabPrngHit[],
): AnyPrngHit[] {
  const seen = new Set(
    baseHits.map((h) => `${h.sheet}::${h.column}::${h.seed}::${h.offset}`),
  );
  const out: AnyPrngHit[] = [...baseHits];
  for (const hit of matlabHits) {
    const key = `${hit.sheet}::${hit.column}::${hit.seed}::${hit.offset}`;
    if (hit.family === "matlab_rand" && seen.has(key)) continue;
    seen.add(key);
    out.push(hit);
  }
  return out;
}

export async function scanXlsxMatlabPrng(
  buffer: ArrayBuffer,
  columns: ColumnData[] = [],
  extraSeeds: number[] = [],
): Promise<MatlabPrngHit[]> {
  const { rowSeries, oversizedColSeries } = await parseXlsxSeriesWithStreaming(
    buffer,
    120,
    400,
    { includeOversizedColumns: true },
  );
  const colSeries = columnsToNumericSeries(columns);
  const existingCols = new Set(colSeries.map((c) => `${c.sheet}::${c.name}`));
  for (const extra of oversizedColSeries) {
    if (!existingCols.has(`${extra.sheet}::${extra.name}`)) {
      colSeries.push(extra);
    }
  }
  return scanMatlabPrngSeries([...rowSeries, ...colSeries], extraSeeds);
}

export function scanDelimitedMatlabPrng(
  text: string,
  sheetName: string,
  columns: ColumnData[] = [],
  extraSeeds: number[] = [],
): MatlabPrngHit[] {
  const rowSeries = parseDelimitedHorizontalSeries(text, sheetName);
  const colSeries = columnsToNumericSeries(columns);
  return scanMatlabPrngSeries([...colSeries, ...rowSeries], extraSeeds);
}
