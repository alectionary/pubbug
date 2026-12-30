import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { require } from "./load-engine.mjs";

const {
  LARGE_SHEET_UNCOMPRESSED_BYTES,
  isOversizedWorksheetEntry,
  listXlsxZipEntries,
  streamXlsxWorksheetRows,
} = require("../src/lib/forensics/xlsx-stream.ts");

const {
  analyzeColumns,
  generatePrngSequence,
  parseXlsxBuffer,
} = require("../src/lib/forensics/supplement.ts");

const {
  generateMatlabRandSequence,
  generateMatlabRandnSequence,
  mergePrngHits,
  scanXlsxMatlabPrng,
} = require("../src/lib/forensics/matlab-ziggurat-prng.ts");

const { analyzeXlsxBuffer } = require("../src/lib/forensics/xray-sheet.ts");

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildXlsxArchive(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const f of files) {
    const method = f.method ?? 8;
    const nameBuf = Buffer.from(f.name, "utf8");
    const payload = method === 8 ? deflateRawSync(f.data) : f.data;
    const crc = crc32(f.data);

    const lh = Buffer.alloc(30 + nameBuf.length);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(payload.length, 18);
    lh.writeUInt32LE(f.data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(lh, 30);
    localParts.push(lh, payload);

    const ch = Buffer.alloc(46 + nameBuf.length);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(payload.length, 20);
    ch.writeUInt32LE(f.data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    nameBuf.copy(ch, 46);
    centralParts.push(ch);

    offset += lh.length + payload.length;
  }
  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  const full = Buffer.concat([...localParts, cdBuf, eocd]);
  return full.buffer.slice(full.byteOffset, full.byteOffset + full.byteLength);
}

function buildOversizedSingleSheetXlsx({
  sheetName,
  prefixRowsXml,
  targetUncompressedBytes,
  method = 8,
}) {
  const header =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetData>`;
  const footer = `</sheetData><rowBreaks count="0"/></worksheet>`;
  const padRow =
    `<row r="999999"><c r="A999999"><v>1</v></c><c r="B999999"><v>2</v></c>` +
    `<c r="C999999"><v>3</v></c><c r="D999999"><v>4</v></c><c r="E999999"><v>5</v></c>` +
    `<c r="F999999"><v>6</v></c><c r="G999999"><v>7</v></c><c r="H999999"><v>8</v></c></row>`;

  const prefixBuf = Buffer.from(header + prefixRowsXml, "utf8");
  const footerBuf = Buffer.from(footer, "utf8");
  const padBuf = Buffer.from(padRow, "utf8");
  const padNeeded = Math.max(
    0,
    targetUncompressedBytes - prefixBuf.length - footerBuf.length,
  );
  const padCount = Math.ceil(padNeeded / padBuf.length);
  const parts = [prefixBuf];
  const blockCount = 256;
  const blockBuf = Buffer.concat(Array.from({ length: blockCount }, () => padBuf));
  let remaining = padCount;
  while (remaining >= blockCount) {
    parts.push(blockBuf);
    remaining -= blockCount;
  }
  for (let i = 0; i < remaining; i++) parts.push(padBuf);
  parts.push(footerBuf);
  const sheetData = Buffer.concat(parts);

  return buildXlsxArchive([
    {
      name: "xl/workbook.xml",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        "utf8",
      ),
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
        "utf8",
      ),
    },
    {
      name: "xl/worksheets/sheet1.xml",
      data: sheetData,
      method,
    },
  ]);
}

test("Streams >50 MB uncompressed .xlsx sheet to detect MATLAB MT19937(5489) and NumPy PRNGs without full inflation", async () => {
  const matlabCol = generateMatlabRandSequence(5489, 270)
    .slice(10, 260)
    .map((u) => Math.round(1000 * u));
  const numpyCol = generatePrngSequence("numpy_rand", 42, 250).map((u) =>
    Number((10 + 5 * u).toFixed(6)),
  );
  // Clean non-PRNG measurements duplicated across C and D to verify streamedPrefix skips pairHits
  const cleanCol = Array.from({ length: 250 }, (_, i) =>
    Number((50 + 0.17 * i + Math.sin(i * 0.37) * 3.1 + Math.cos(i * 0.13) * 1.4).toFixed(4)),
  );

  const rows = [
    `<row r="1">` +
      `<c r="A1" t="inlineStr"><is><t>Patient_A</t></is></c>` +
      `<c r="B1" t="inlineStr"><is><t>NumPy_Col</t></is></c>` +
      `<c r="C1" t="inlineStr"><is><t>Clean_1</t></is></c>` +
      `<c r="D1" t="inlineStr"><is><t>Clean_2</t></is></c>` +
      `</row>`,
  ];
  for (let i = 0; i < 250; i++) {
    const r = i + 2;
    rows.push(
      `<row r="${r}">` +
        `<c r="A${r}"><v>${matlabCol[i]}</v></c>` +
        `<c r="B${r}"><v>${numpyCol[i]}</v></c>` +
        `<c r="C${r}"><v>${cleanCol[i]}</v></c>` +
        `<c r="D${r}"><v>${cleanCol[i]}</v></c>` +
        `</row>`,
    );
  }

  const targetBytes = LARGE_SHEET_UNCOMPRESSED_BYTES + 2_000_000;
  const xlsxAb = buildOversizedSingleSheetXlsx({
    sheetName: "Extended Data Fig 2c",
    prefixRowsXml: rows.join(""),
    targetUncompressedBytes: targetBytes,
  });

  const entries = listXlsxZipEntries(xlsxAb);
  const sheetEntry = entries.get("xl/worksheets/sheet1.xml");
  assert.ok(sheetEntry, "sheet1.xml ZIP entry must exist");
  assert.ok(
    sheetEntry.uncompSize > LARGE_SHEET_UNCOMPRESSED_BYTES,
    `Expected >50 MB uncompressed sheet, got ${sheetEntry.uncompSize}`,
  );
  assert.equal(isOversizedWorksheetEntry(sheetEntry), true);

  const parsed = await parseXlsxBuffer(xlsxAb);
  assert.equal(parsed.streamedSheets.length, 1);
  assert.equal(parsed.streamedSheets[0].sheet, "Extended Data Fig 2c");
  assert.ok(parsed.streamedSheets[0].uncompressedBytes > LARGE_SHEET_UNCOMPRESSED_BYTES);
  assert.equal(parsed.streamedSheets[0].truncated, true);
  assert.ok(
    parsed.streamedSheets[0].bytesInflated < 2_000_000,
    `Expected streaming early stop under 2 MB, inflated ${parsed.streamedSheets[0].bytesInflated}`,
  );

  const report = analyzeColumns(parsed.columns, {
    fileName: "oversized_prng.xlsx",
    sheetCount: parsed.sheetCount,
    streamedSheets: parsed.streamedSheets,
  });
  // Streamed prefix columns must not produce speculative full-column pairHits
  assert.equal(report.pairHits.length, 0);
  const numpyHit = report.prngHits.find(
    (h) => h.column === "NumPy_Col" && h.family === "numpy_rand" && h.seed === 42,
  );
  assert.ok(numpyHit, "Must detect NumPy seed=42 in >50 MB streamed sheet");

  // Detect MATLAB MT19937(5489) via both pre-parsed columns and standalone scanXlsxMatlabPrng
  const matlabHitsWithCols = await scanXlsxMatlabPrng(xlsxAb, parsed.columns);
  const combined = mergePrngHits(report.prngHits, matlabHitsWithCols);
  const matlabHit = combined.find(
    (h) =>
      h.column === "Patient_A" &&
      h.family === "matlab_rand" &&
      h.seed === 5489 &&
      h.offset === 10,
  );
  assert.ok(matlabHit, "Must detect MATLAB MT19937(5489) offset=10 in >50 MB sheet");
  assert.ok(matlabHit.r > 0.99999, `Expected r > 0.99999, got ${matlabHit.r}`);

  const standaloneHits = await scanXlsxMatlabPrng(xlsxAb);
  assert.ok(
    standaloneHits.some(
      (h) => h.column === "Patient_A" && h.seed === 5489 && h.offset === 10,
    ),
    "Standalone scanXlsxMatlabPrng(buffer) must also detect oversized vertical columns",
  );
  assert.ok(
    !combined.some((h) => h.column === "Clean_1" || h.column === "Clean_2"),
    "Clean columns must not trigger PRNG false positives",
  );

  // Full-grid xray-sheet skips >50 MB uncompressed sheet cleanly without throwing
  const xray = await analyzeXlsxBuffer(xlsxAb, "oversized_prng.xlsx");
  assert.equal(xray.sheets.length, 0);
});

test("Streams horizontal MATLAB Ziggurat randn rows inside a >50 MB uncompressed sheet", async () => {
  const rowVals = generateMatlabRandnSequence(5489, 28)
    .slice(8, 24)
    .map((z) => Number((2.5 + 0.05 * z).toFixed(8)));
  const cols = "BCDEFGHIJKLMNOPQ".split("");
  const rowXml =
    `<row r="3">` +
    `<c r="A3" t="inlineStr"><is><t>Ziggurat_Row</t></is></c>` +
    rowVals.map((v, idx) => `<c r="${cols[idx]}3"><v>${v}</v></c>`).join("") +
    `</row>`;

  const xlsxAb = buildOversizedSingleSheetXlsx({
    sheetName: "HugeHorizontal",
    prefixRowsXml: rowXml,
    targetUncompressedBytes: LARGE_SHEET_UNCOMPRESSED_BYTES + 1_000_000,
  });

  const hits = await scanXlsxMatlabPrng(xlsxAb);
  const hit = hits.find(
    (h) =>
      h.sheet === "HugeHorizontal" &&
      h.orientation === "row" &&
      h.family === "matlab_randn" &&
      h.seed === 5489 &&
      h.offset === 8,
  );
  assert.ok(hit, "Must detect horizontal MATLAB Ziggurat row in >50 MB sheet");
  assert.equal(hit.range, "B3:Q3");
  assert.ok(hit.r > 0.999999);
});

test("streamXlsxWorksheetRows handles tiny chunk boundaries, self-closing rows, non-row tags, and STORE entries", async () => {
  const randVals = generatePrngSequence("python_random", 7, 50);
  const rowsXml = [
    `<row r="1"><c r="A1" t="inlineStr"><is><t>Café_α_Series</t></is></c><c r="B1" t="inlineStr"><is><t>Formula_Col</t></is></c></row>`,
    `<row r="2"/>`,
    ...randVals.map(
      (v, idx) =>
        `<row r="${idx + 3}"><c r="A${idx + 3}"><v>${v}</v></c>` +
        (idx === 0
          ? `<c r="B${idx + 3}"><f>RAND()</f><v>0.42</v></c>`
          : `<c r="B${idx + 3}"><v>${(idx + 1) * 1.5}</v></c>`) +
        `</row>`,
    ),
  ].join("");

  const xlsxAb = buildOversizedSingleSheetXlsx({
    sheetName: "ChunkBoundary",
    prefixRowsXml: rowsXml,
    targetUncompressedBytes: 120_000,
    method: 0,
  });

  const entry = listXlsxZipEntries(xlsxAb).get("xl/worksheets/sheet1.xml");
  assert.ok(entry);

  const seenRows = [];
  const res = await streamXlsxWorksheetRows(
    xlsxAb,
    entry,
    (attrs) => {
      seenRows.push(attrs);
    },
    { maxRows: 35, chunkBytes: 4096 },
  );
  assert.equal(res.sampledRows, 35);
  assert.equal(res.truncated, true);
  assert.ok(seenRows[0].includes('r="1"'));
  // Self-closing <row r="2"/> is skipped; next non-empty row is r="3"
  assert.ok(seenRows[1].includes('r="3"'));

  const parsed = await parseXlsxBuffer(xlsxAb, {
    largeSheetUncompressedBytes: 50_000,
    maxStreamRows: 40,
  });
  assert.equal(parsed.streamedSheets.length, 1);
  assert.equal(parsed.formulaHits.length, 1);
  assert.equal(parsed.formulaHits[0].formula, "RAND()");
  const report = analyzeColumns(parsed.columns, {
    fileName: "store_stream.xlsx",
    sheetCount: parsed.sheetCount,
    formulaHits: parsed.formulaHits,
  });
  assert.ok(
    report.prngHits.some(
      (h) =>
        h.column === "Café_α_Series" &&
        h.family === "python_random" &&
        h.seed === 7,
    ),
    "Must preserve UTF-8 headers and detect python_random on STORE streaming path",
  );
});
