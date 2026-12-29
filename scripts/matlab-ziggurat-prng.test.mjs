import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { require } from "./load-engine.mjs";

const {
  MATLAB_COMMON_SEEDS,
  MatlabMT19937,
  generateMatlabRandnSequence,
  generateMatlabRandSequence,
  scanMatlabPrngSeries,
  parseDelimitedHorizontalSeries,
  scanDelimitedMatlabPrng,
  scanXlsxMatlabPrng,
  mergePrngHits,
} = require("../src/lib/forensics/matlab-ziggurat-prng.ts");

const { generatePrngSequence } = require("../src/lib/forensics/supplement.ts");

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

function buildMinimalXlsx(sheets) {
  const files = [];
  const wbSheets = [];
  const rels = [];
  for (let i = 0; i < sheets.length; i++) {
    const sh = sheets[i];
    const idx = i + 1;
    wbSheets.push(`<sheet name="${sh.name}" sheetId="${idx}" r:id="rId${idx}"/>`);
    rels.push(
      `<Relationship Id="rId${idx}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx}.xml"/>`,
    );
    const rowsXml = sh.rows
      .map((row) => {
        const cellsXml = row.cells
          .map((cell) => {
            if (typeof cell.value === "number") {
              return `<c r="${cell.ref}"><v>${cell.value}</v></c>`;
            }
            return `<c r="${cell.ref}" t="inlineStr"><is><t>${cell.value}</t></is></c>`;
          })
          .join("");
        return `<row r="${row.rowNum}">${cellsXml}</row>`;
      })
      .join("");
    files.push({
      name: `xl/worksheets/sheet${idx}.xml`,
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData></worksheet>`,
        "utf8",
      ),
    });
  }
  files.push({
    name: "xl/workbook.xml",
    data: Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${wbSheets.join("")}</sheets></workbook>`,
      "utf8",
    ),
  });
  files.push({
    name: "xl/_rels/workbook.xml.rels",
    data: Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`,
      "utf8",
    ),
  });

  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const f of files) {
    const nameBuf = Buffer.from(f.name, "utf8");
    const comp = deflateRawSync(f.data);
    const crc = crc32(f.data);
    const lh = Buffer.alloc(30 + nameBuf.length);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(f.data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(lh, 30);
    localParts.push(lh, comp);

    const ch = Buffer.alloc(46 + nameBuf.length);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(f.data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    nameBuf.copy(ch, 46);
    centralParts.push(ch);

    offset += lh.length + comp.length;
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

test("MATLAB_COMMON_SEEDS includes MT19937 default seed 5489", () => {
  assert.ok(MATLAB_COMMON_SEEDS.includes(0));
  assert.ok(MATLAB_COMMON_SEEDS.includes(12));
  assert.ok(MATLAB_COMMON_SEEDS.includes(5489));
});

test("MatlabMT19937 Ziggurat normal handles full distribution including wedge and tail draws", () => {
  const mt = new MatlabMT19937(5489);
  const draws = [];
  for (let i = 0; i < 6000; i++) {
    const z = mt.nextZigguratNormal();
    assert.ok(Number.isFinite(z), "Ziggurat normal draw must be finite");
    draws.push(z);
  }
  const mean = draws.reduce((a, b) => a + b, 0) / draws.length;
  const variance =
    draws.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (draws.length - 1);
  assert.ok(Math.abs(mean) < 0.05, `Expected mean near 0, got ${mean}`);
  assert.ok(Math.abs(variance - 1) < 0.08, `Expected variance near 1, got ${variance}`);
  assert.ok(
    draws.some((z) => Math.abs(z) > 3.654152885361009),
    "Expected at least one tail draw beyond Ziggurat tail cutoff 3.65415",
  );
});

test("Detects BSN-P-FB5520FC (10.1038/s41467-023-43958-w Figure S38) horizontal MATLAB Ziggurat rows in .xlsx", async () => {
  // Exact replay values from Figure S38 B5:M5 (seed=5489, offset=12, 0.75+0.01*z) and B8:M8 (seed=12, offset=0, 0.61+0.01*z)
  const row5 = generateMatlabRandnSequence(5489, 24)
    .slice(12)
    .map((z) => 0.75 + 0.01 * z);
  const row8 = generateMatlabRandnSequence(12, 12).map((z) => 0.61 + 0.01 * z);

  // Clean sibling row (non-PRNG smooth curve) must produce 0 FPs
  const cleanRow = [0.612, 0.635, 0.648, 0.671, 0.684, 0.701, 0.719, 0.728, 0.742, 0.751, 0.768, 0.781];

  const cols = "BCDEFGHIJKLM".split("");
  const xlsxAb = buildMinimalXlsx([
    {
      name: "Figure S38",
      rows: [
        {
          rowNum: 5,
          cells: [
            { ref: "A5", value: "Dataset A" },
            ...row5.map((v, i) => ({ ref: `${cols[i]}5`, value: v })),
          ],
        },
        {
          rowNum: 8,
          cells: [
            { ref: "A8", value: "Dataset B" },
            ...row8.map((v, i) => ({ ref: `${cols[i]}8`, value: v })),
          ],
        },
        {
          rowNum: 11,
          cells: [
            { ref: "A11", value: "Clean control" },
            ...cleanRow.map((v, i) => ({ ref: `${cols[i]}11`, value: v })),
          ],
        },
      ],
    },
  ]);

  const hits = await scanXlsxMatlabPrng(xlsxAb);
  assert.equal(hits.length, 2, `Expected exactly 2 MATLAB Ziggurat hits, got ${hits.length}`);

  const h5 = hits.find((h) => h.range === "B5:M5");
  assert.ok(h5, "Must detect Row 5 (B5:M5)");
  assert.equal(h5.family, "matlab_randn");
  assert.equal(h5.orientation, "row");
  assert.equal(h5.seed, 5489);
  assert.equal(h5.offset, 12);
  assert.ok(h5.r > 0.999999, `Expected r > 0.999999, got ${h5.r}`);
  assert.ok(h5.maxResidual < 1e-12, `Expected maxResidual < 1e-12, got ${h5.maxResidual}`);
  assert.ok(Math.abs(h5.slope - 0.01) < 1e-12);
  assert.ok(Math.abs(h5.intercept - 0.75) < 1e-12);

  const h8 = hits.find((h) => h.range === "B8:M8");
  assert.ok(h8, "Must detect Row 8 (B8:M8)");
  assert.equal(h8.family, "matlab_randn");
  assert.equal(h8.orientation, "row");
  assert.equal(h8.seed, 12);
  assert.equal(h8.offset, 0);
  assert.ok(h8.r > 0.999999);
  assert.ok(h8.maxResidual < 1e-12);
  assert.ok(Math.abs(h8.slope - 0.01) < 1e-12);
  assert.ok(Math.abs(h8.intercept - 0.61) < 1e-12);
});

test("Detects vertical columns and delimited horizontal rows for matlab_randn and matlab_rand", () => {
  const colVals = generateMatlabRandnSequence(42, 16).map((z) => 12.5 + 1.8 * z);
  const colHits = scanMatlabPrngSeries([
    { sheet: "Sheet1", name: "Replicate_A", values: colVals, orientation: "column" },
  ]);
  assert.equal(colHits.length, 1);
  assert.equal(colHits[0].family, "matlab_randn");
  assert.equal(colHits[0].seed, 42);
  assert.equal(colHits[0].offset, 0);

  const randVals = generateMatlabRandSequence(5489, 20)
    .slice(6)
    .map((u) => Number((100 + 25 * u).toFixed(6)));
  const csv = `Metric,${randVals.join(",")}`;
  const parsedRows = parseDelimitedHorizontalSeries(csv, "table.csv");
  assert.equal(parsedRows.length, 1);
  const csvHits = scanDelimitedMatlabPrng(csv, "table.csv");
  assert.equal(csvHits.length, 1);
  assert.equal(csvHits[0].family, "matlab_rand");
  assert.equal(csvHits[0].seed, 5489);
  assert.equal(csvHits[0].offset, 6);
  assert.equal(csvHits[0].orientation, "row");
});

test("Zero false positives on NumPy polar-normal, monotonic grids, constant rows, and real measurements", () => {
  const numpyPolar = generatePrngSequence("numpy_randn", 42, 20);
  const monotonic = Array.from({ length: 20 }, (_, i) => 10 + i * 2.5);
  const constant = Array.from({ length: 15 }, () => 4.2);
  const measured = [
    11.42, 12.08, 11.79, 13.15, 12.64, 11.93, 12.41, 13.02, 12.18, 11.67,
    12.88, 12.55, 11.84, 12.73, 12.29, 13.44,
  ];
  const hits = scanMatlabPrngSeries([
    { sheet: "S", name: "numpy_polar", values: numpyPolar, orientation: "column" },
    { sheet: "S", name: "monotonic", values: monotonic, orientation: "row" },
    { sheet: "S", name: "constant", values: constant, orientation: "row" },
    { sheet: "S", name: "measured", values: measured, orientation: "row" },
  ]);
  assert.equal(hits.length, 0, `Expected 0 false positives, got ${JSON.stringify(hits)}`);
});

test("mergePrngHits deduplicates overlapping matlab_rand column hits while keeping matlab_randn and row hits", () => {
  const baseHit = {
    sheet: "S1",
    column: "ColA",
    family: "numpy_rand",
    familyLabel: "NumPy MT19937 uniform (np.random.rand)",
    seed: 7,
    offset: 0,
    count: 12,
    r: 1,
    slope: 1,
    intercept: 0,
    maxResidual: 0,
    exactDirect: true,
    reproCommand: "python3 ...",
    sampleGenerated: [0.1],
    sampleObserved: [0.1],
  };
  const dupRand = { ...baseHit, family: "matlab_rand", orientation: "column" };
  const rowZiggurat = {
    ...baseHit,
    column: "Row 5 (B5:M5)",
    family: "matlab_randn",
    orientation: "row",
    seed: 5489,
    offset: 12,
  };
  const merged = mergePrngHits([baseHit], [dupRand, rowZiggurat]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].family, "numpy_rand");
  assert.equal(merged[1].family, "matlab_randn");
});
