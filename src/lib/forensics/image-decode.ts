import { inflateSync } from "node:zlib";
import { rgbaToGray, type GrayImage } from "./panel-challenge";

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePngToGray(buf: Uint8Array): GrayImage {
  if (buf.length < 33) throw new Error("PNG buffer too short.");
  for (let i = 0; i < 8; i++) {
    if (buf[i] !== PNG_SIG[i]) throw new Error("Not a valid PNG signature.");
  }
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette: Uint8Array | null = null;
  const idatChunks: Uint8Array[] = [];

  let offset = 8;
  while (offset + 12 <= buf.length) {
    const len = view.getUint32(offset, false);
    const type = String.fromCharCode(
      buf[offset + 4] ?? 0,
      buf[offset + 5] ?? 0,
      buf[offset + 6] ?? 0,
      buf[offset + 7] ?? 0,
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > buf.length) break;
    if (type === "IHDR" && len >= 13) {
      width = view.getUint32(dataStart, false);
      height = view.getUint32(dataStart + 4, false);
      bitDepth = buf[dataStart + 8] ?? 0;
      colorType = buf[dataStart + 9] ?? 0;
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

  if (!width || !height) throw new Error("Missing PNG IHDR dimensions.");
  if (width * height > 25_000_000) throw new Error("Image exceeds 25 megapixel limit.");
  if (interlace !== 0) throw new Error("Interlaced PNG requires sharp decoder.");
  if (bitDepth !== 8 && bitDepth !== 16) {
    throw new Error(`Unsupported PNG bit depth ${bitDepth}.`);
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
  if (!channels) throw new Error(`Unsupported PNG color type ${colorType}.`);

  const totalIdat = idatChunks.reduce((s, c) => s + c.length, 0);
  const compressed = new Uint8Array(totalIdat);
  let pos = 0;
  for (const chunk of idatChunks) {
    compressed.set(chunk, pos);
    pos += chunk.length;
  }
  const raw = inflateSync(compressed);
  const bytesPerSample = bitDepth / 8;
  const bpp = channels * bytesPerSample;
  const stride = width * bpp;
  if (raw.length < height * (stride + 1)) {
    throw new Error("Truncated PNG scanlines.");
  }

  let prevRow = new Uint8Array(stride);
  let curRow = new Uint8Array(stride);
  const gray = new Float32Array(width * height);
  const isGray = colorType === 0 || colorType === 4;
  const isRgb = colorType === 2 || colorType === 6;
  const isPalette = colorType === 3 && palette !== null;

  for (let y = 0; y < height; y++) {
    const rowIn = y * (stride + 1) + 1;
    const filter = raw[rowIn - 1] ?? 0;
    if (filter === 0) {
      curRow.set(raw.subarray(rowIn, rowIn + stride));
    } else if (filter === 1) {
      for (let x = 0; x < bpp; x++) curRow[x] = raw[rowIn + x] ?? 0;
      for (let x = bpp; x < stride; x++) {
        curRow[x] = ((raw[rowIn + x] ?? 0) + (curRow[x - bpp] ?? 0)) & 0xff;
      }
    } else if (filter === 2) {
      for (let x = 0; x < stride; x++) {
        curRow[x] = ((raw[rowIn + x] ?? 0) + (prevRow[x] ?? 0)) & 0xff;
      }
    } else if (filter === 3) {
      for (let x = 0; x < bpp; x++) {
        curRow[x] = ((raw[rowIn + x] ?? 0) + ((prevRow[x] ?? 0) >> 1)) & 0xff;
      }
      for (let x = bpp; x < stride; x++) {
        const a = curRow[x - bpp] ?? 0;
        const b = prevRow[x] ?? 0;
        curRow[x] = ((raw[rowIn + x] ?? 0) + ((a + b) >> 1)) & 0xff;
      }
    } else if (filter === 4) {
      for (let x = 0; x < bpp; x++) {
        const b = prevRow[x] ?? 0;
        curRow[x] = ((raw[rowIn + x] ?? 0) + paethPredictor(0, b, 0)) & 0xff;
      }
      for (let x = bpp; x < stride; x++) {
        const a = curRow[x - bpp] ?? 0;
        const b = prevRow[x] ?? 0;
        const c = prevRow[x - bpp] ?? 0;
        curRow[x] = ((raw[rowIn + x] ?? 0) + paethPredictor(a, b, c)) & 0xff;
      }
    } else {
      curRow.set(raw.subarray(rowIn, rowIn + stride));
    }

    const grayRow = y * width;
    if (isGray) {
      for (let x = 0; x < width; x++) {
        gray[grayRow + x] = curRow[x * bpp] ?? 0;
      }
    } else if (isRgb) {
      const gOff = bytesPerSample;
      const bOff = 2 * bytesPerSample;
      for (let x = 0; x < width; x++) {
        const p = x * bpp;
        gray[grayRow + x] =
          0.299 * (curRow[p] ?? 0) +
          0.587 * (curRow[p + gOff] ?? 0) +
          0.114 * (curRow[p + bOff] ?? 0);
      }
    } else if (isPalette && palette) {
      for (let x = 0; x < width; x++) {
        const idx = (curRow[x * bpp] ?? 0) * 3;
        gray[grayRow + x] =
          0.299 * (palette[idx] ?? 0) +
          0.587 * (palette[idx + 1] ?? 0) +
          0.114 * (palette[idx + 2] ?? 0);
      }
    }

    const tmp = prevRow;
    prevRow = curRow;
    curRow = tmp;
  }

  return { width, height, data: gray };
}

export async function decodeImageBufferToGray(buf: Uint8Array): Promise<GrayImage> {
  const isPng = buf.length >= 8 && PNG_SIG.every((byte, idx) => buf[idx] === byte);
  let pngErr: unknown = null;
  if (isPng) {
    try {
      return decodePngToGray(buf);
    } catch (err) {
      pngErr = err;
    }
  }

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
    return rgbaToGray(
      new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      info.width,
      info.height,
    );
  } catch {
    if (pngErr !== null) {
      throw pngErr instanceof Error
        ? pngErr
        : new Error("Failed to decode PNG image.");
    }
    throw new Error(
      "Unsupported image format in this runtime. Provide a PNG image or install sharp for JPEG/WebP decoding.",
    );
  }
}
