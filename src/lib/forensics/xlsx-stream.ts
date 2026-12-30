export const LARGE_SHEET_UNCOMPRESSED_BYTES = 50_000_000;
export const LARGE_SHEET_COMPRESSED_BYTES = 15_000_000;
export const MAX_STREAM_ENTRY_COMPRESSED_BYTES = 250_000_000;
export const DEFAULT_STREAM_MAX_ROWS = 400;
export const DEFAULT_STREAM_MAX_UNCOMPRESSED_BYTES = 8 * 1024 * 1024;
export const DEFAULT_STREAM_CHUNK_BYTES = 64 * 1024;
const MAX_SINGLE_ROW_CHARS = 2 * 1024 * 1024;

export type XlsxZipEntry = {
  name: string;
  compression: number;
  compSize: number;
  uncompSize: number;
  localOffset: number;
};

export type StreamedSheetSummary = {
  sheet: string;
  uncompressedBytes: number;
  compressedBytes: number;
  sampledRows: number;
  bytesInflated: number;
  truncated: boolean;
};

export type StreamWorksheetOptions = {
  maxRows?: number;
  maxUncompressedBytes?: number;
  chunkBytes?: number;
};

export type StreamWorksheetResult = {
  sampledRows: number;
  bytesInflated: number;
  truncated: boolean;
};

export function isOversizedWorksheetEntry(
  entry: Pick<XlsxZipEntry, "compSize" | "uncompSize">,
  uncompressedThreshold = LARGE_SHEET_UNCOMPRESSED_BYTES,
  compressedThreshold = LARGE_SHEET_COMPRESSED_BYTES,
): boolean {
  return (
    entry.uncompSize > uncompressedThreshold ||
    entry.compSize > compressedThreshold
  );
}

function readZip64Fields(
  view: DataView,
  extraOffset: number,
  extraLen: number,
  uncompSize: number,
  compSize: number,
  localOffset: number,
): { uncompSize: number; compSize: number; localOffset: number } {
  let u = uncompSize;
  let c = compSize;
  let l = localOffset;
  let ptr = extraOffset;
  const end = extraOffset + extraLen;
  while (ptr + 4 <= end) {
    const headerId = view.getUint16(ptr, true);
    const dataSize = view.getUint16(ptr + 2, true);
    ptr += 4;
    if (ptr + dataSize > end) break;
    if (headerId === 0x0001) {
      let fieldPtr = ptr;
      const fieldEnd = ptr + dataSize;
      if (u === 0xffffffff && fieldPtr + 8 <= fieldEnd) {
        u = Number(view.getBigUint64(fieldPtr, true));
        fieldPtr += 8;
      }
      if (c === 0xffffffff && fieldPtr + 8 <= fieldEnd) {
        c = Number(view.getBigUint64(fieldPtr, true));
        fieldPtr += 8;
      }
      if (l === 0xffffffff && fieldPtr + 8 <= fieldEnd) {
        l = Number(view.getBigUint64(fieldPtr, true));
      }
      break;
    }
    ptr += dataSize;
  }
  return { uncompSize: u, compSize: c, localOffset: l };
}

export function listXlsxZipEntries(buffer: ArrayBuffer): Map<string, XlsxZipEntry> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const entries = new Map<string, XlsxZipEntry>();
  if (bytes.length < 22) return entries;

  let eocd = -1;
  for (
    let i = bytes.length - 22;
    i >= Math.max(0, bytes.length - 65558);
    i--
  ) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) return entries;

  const cdSize = view.getUint32(eocd + 12, true);
  let cdOffset = view.getUint32(eocd + 16, true);
  const cdEnd = Math.min(bytes.length, cdOffset + cdSize);
  const decoder = new TextDecoder("utf-8");

  let count = 0;
  while (cdOffset + 46 <= cdEnd && count < 1024) {
    count++;
    if (view.getUint32(cdOffset, true) !== 0x02014b50) break;
    const compression = view.getUint16(cdOffset + 10, true);
    const rawCompSize = view.getUint32(cdOffset + 20, true);
    const rawUncompSize = view.getUint32(cdOffset + 24, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const rawLocalOffset = view.getUint32(cdOffset + 42, true);
    const nameStart = cdOffset + 46;
    const extraStart = nameStart + nameLen;
    if (extraStart + extraLen + commentLen > bytes.length) break;

    const name = decoder.decode(bytes.subarray(nameStart, extraStart));
    const resolved =
      rawUncompSize === 0xffffffff ||
      rawCompSize === 0xffffffff ||
      rawLocalOffset === 0xffffffff
        ? readZip64Fields(
            view,
            extraStart,
            extraLen,
            rawUncompSize,
            rawCompSize,
            rawLocalOffset,
          )
        : {
            uncompSize: rawUncompSize,
            compSize: rawCompSize,
            localOffset: rawLocalOffset,
          };

    cdOffset = extraStart + extraLen + commentLen;
    entries.set(name, {
      name,
      compression,
      compSize: resolved.compSize,
      uncompSize: resolved.uncompSize,
      localOffset: resolved.localOffset,
    });
  }
  return entries;
}

export function sliceZipEntryPayload(
  bytes: Uint8Array,
  view: DataView,
  entry: XlsxZipEntry,
): Uint8Array | null {
  if (entry.localOffset < 0 || entry.localOffset + 30 > bytes.length) {
    return null;
  }
  if (view.getUint32(entry.localOffset, true) !== 0x04034b50) {
    return null;
  }
  const lNameLen = view.getUint16(entry.localOffset + 26, true);
  const lExtraLen = view.getUint16(entry.localOffset + 28, true);
  const dataStart = entry.localOffset + 30 + lNameLen + lExtraLen;
  const dataEnd = dataStart + entry.compSize;
  if (dataStart < 0 || dataEnd > bytes.length || dataEnd < dataStart) {
    return null;
  }
  return bytes.subarray(dataStart, dataEnd);
}

/**
 * Incrementally decompresses a worksheet XML ZIP entry using the standard
 * Web Streams DecompressionStream API (zero external dependencies; works in
 * browsers, Next.js, and standalone pubbug-mcp) and invokes `onRow` for each
 * complete `<row ...>...</row>` element inside `<sheetData>`, stopping as soon
 * as `maxRows` rows or `maxUncompressedBytes` of inflated XML are processed.
 */
export async function streamXlsxWorksheetRows(
  buffer: ArrayBuffer,
  entry: XlsxZipEntry,
  onRow: (rowAttrs: string, rowInner: string, rowIndex: number) => boolean | void,
  options: StreamWorksheetOptions = {},
): Promise<StreamWorksheetResult> {
  const maxRows = Math.max(1, options.maxRows ?? DEFAULT_STREAM_MAX_ROWS);
  const maxUncompressedBytes = Math.max(
    65_536,
    options.maxUncompressedBytes ?? DEFAULT_STREAM_MAX_UNCOMPRESSED_BYTES,
  );
  const compressionRatio =
    entry.compression === 8 && entry.compSize > 0 && entry.uncompSize > entry.compSize
      ? entry.uncompSize / entry.compSize
      : 1;
  const adaptiveChunk = Math.max(
    1024,
    Math.min(
      DEFAULT_STREAM_CHUNK_BYTES,
      Math.floor(DEFAULT_STREAM_CHUNK_BYTES / Math.max(1, compressionRatio)),
    ),
  );
  const chunkBytes = Math.max(1024, options.chunkBytes ?? adaptiveChunk);

  if (entry.compSize > MAX_STREAM_ENTRY_COMPRESSED_BYTES) {
    return { sampledRows: 0, bytesInflated: 0, truncated: true };
  }
  if (entry.compression !== 0 && entry.compression !== 8) {
    return { sampledRows: 0, bytesInflated: 0, truncated: false };
  }

  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const payload = sliceZipEntryPayload(bytes, view, entry);
  if (!payload) {
    return { sampledRows: 0, bytesInflated: 0, truncated: false };
  }

  const decoder = new TextDecoder("utf-8");
  let carry = "";
  let inSheetData = false;
  let reachedSheetDataEnd = false;
  let stoppedEarly = false;
  let sampledRows = 0;
  let bytesInflated = 0;

  const processTextChunk = (text: string) => {
    if (!text || stoppedEarly || reachedSheetDataEnd) return;
    carry += text;

    if (!inSheetData) {
      const sdIdx = carry.indexOf("<sheetData");
      if (sdIdx === -1) {
        if (carry.length > 32) {
          carry = carry.slice(carry.length - 32);
        }
        return;
      }
      const sdOpenEnd = carry.indexOf(">", sdIdx + 10);
      if (sdOpenEnd === -1) {
        carry = carry.slice(sdIdx);
        return;
      }
      if (carry[sdOpenEnd - 1] === "/") {
        reachedSheetDataEnd = true;
        carry = "";
        return;
      }
      inSheetData = true;
      carry = carry.slice(sdOpenEnd + 1);
    }

    let pos = 0;
    while (pos < carry.length) {
      const rowStart = carry.indexOf("<row", pos);
      const sdEnd = carry.indexOf("</sheetData>", pos);
      if (sdEnd !== -1 && (rowStart === -1 || sdEnd < rowStart)) {
        reachedSheetDataEnd = true;
        carry = "";
        return;
      }
      if (rowStart === -1) {
        const keepFrom = Math.max(pos, carry.length - 16);
        carry = carry.slice(keepFrom);
        return;
      }
      if (rowStart + 4 >= carry.length) {
        carry = carry.slice(rowStart);
        return;
      }
      const nextCh = carry[rowStart + 4];
      if (
        nextCh !== " " &&
        nextCh !== "\t" &&
        nextCh !== "\r" &&
        nextCh !== "\n" &&
        nextCh !== ">" &&
        nextCh !== "/"
      ) {
        pos = rowStart + 4;
        continue;
      }

      const openEnd = carry.indexOf(">", rowStart + 4);
      if (openEnd === -1) {
        carry = carry.slice(rowStart);
        if (carry.length > MAX_SINGLE_ROW_CHARS) {
          stoppedEarly = true;
          carry = "";
        }
        return;
      }
      if (carry[openEnd - 1] === "/") {
        pos = openEnd + 1;
        continue;
      }

      const closeIdx = carry.indexOf("</row>", openEnd + 1);
      if (closeIdx === -1) {
        carry = carry.slice(rowStart);
        if (carry.length > MAX_SINGLE_ROW_CHARS) {
          stoppedEarly = true;
          carry = "";
        }
        return;
      }

      const rowAttrs = carry.slice(rowStart + 4, openEnd);
      const rowInner = carry.slice(openEnd + 1, closeIdx);
      pos = closeIdx + 6;
      sampledRows++;
      const keepGoing = onRow(rowAttrs, rowInner, sampledRows);
      if (keepGoing === false || sampledRows >= maxRows) {
        stoppedEarly = true;
        carry = "";
        return;
      }
    }

    if (pos > 0) {
      carry = carry.slice(pos);
    }
  };

  if (entry.compression === 0) {
    for (let off = 0; off < payload.byteLength; off += chunkBytes) {
      if (stoppedEarly || reachedSheetDataEnd) break;
      const endOff = Math.min(payload.byteLength, off + chunkBytes);
      const isLast = endOff >= payload.byteLength;
      const slice = payload.subarray(off, endOff);
      bytesInflated += slice.byteLength;
      processTextChunk(decoder.decode(slice, { stream: !isLast }));
      if (!reachedSheetDataEnd && bytesInflated >= maxUncompressedBytes) {
        stoppedEarly = true;
      }
    }
  } else {
    if (typeof DecompressionStream === "undefined") {
      return { sampledRows: 0, bytesInflated: 0, truncated: false };
    }
    let off = 0;
    const source = new ReadableStream<Uint8Array<ArrayBuffer>>({
      pull(controller) {
        if (stoppedEarly || reachedSheetDataEnd || off >= payload.byteLength) {
          controller.close();
          return;
        }
        const endOff = Math.min(payload.byteLength, off + chunkBytes);
        const copy = new Uint8Array(endOff - off);
        copy.set(payload.subarray(off, endOff));
        off = endOff;
        controller.enqueue(copy);
      },
    });
    const ds = new DecompressionStream("deflate-raw");
    const reader = source.pipeThrough(ds).getReader();
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          processTextChunk(decoder.decode());
          break;
        }
        if (value) {
          bytesInflated += value.byteLength;
          processTextChunk(decoder.decode(value, { stream: true }));
          if (!reachedSheetDataEnd && bytesInflated >= maxUncompressedBytes) {
            stoppedEarly = true;
          }
          if (stoppedEarly || reachedSheetDataEnd) {
            await reader.cancel().catch(() => {});
            break;
          }
        }
      }
    } catch {
      await reader.cancel().catch(() => {});
      stoppedEarly = true;
    }
  }

  return {
    sampledRows,
    bytesInflated,
    truncated: stoppedEarly && !reachedSheetDataEnd,
  };
}
