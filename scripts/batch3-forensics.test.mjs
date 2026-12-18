import assert from "node:assert/strict";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import { require } from "./load-engine.mjs";

const {
  analyzeCsvText,
  analyzeXlsxBuffer,
  isPhysicalAxisHeader,
  isBenignSdSemPair,
} = require("../src/lib/forensics/xray-sheet.ts");
const { analyzeColumns } = require("../src/lib/forensics/supplement.ts");
const { parseCsvCurves } = require("../src/lib/forensics/spectra.ts");
const { extractBiocDocumentText } = require("../src/lib/forensics/paper-fetch.ts");
const {
  bhatiaDavisMaxSd,
  scanClinicalAndMatrixTables,
} = require("../src/lib/forensics/clinical-tables.ts");

test("isPhysicalAxisHeader suppresses spectroscopy/electrochemistry axes while retaining intensity columns", () => {
  assert.equal(isPhysicalAxisHeader("SP-Cu2O · κ (Å-1)"), true);
  assert.equal(isPhysicalAxisHeader("-1.0-10min · R+α (Åκ)"), true);
  assert.equal(isPhysicalAxisHeader("-0.1 V · Raman shift (cm-1)"), true);
  assert.equal(isPhysicalAxisHeader("NP-Cu · Potential (V vs. RHE)"), true);
  assert.equal(isPhysicalAxisHeader("SP-Cu · Potential (V vs. Hg/Hg2SO4)"), true);
  assert.equal(isPhysicalAxisHeader("hν (eV)"), true);
  assert.equal(isPhysicalAxisHeader("Time (h)"), true);

  assert.equal(isPhysicalAxisHeader("Air-30h / CuH · Intensity (arb. units)"), false);
  assert.equal(isPhysicalAxisHeader("Duration of anesthesia (min)"), false);
  assert.equal(isPhysicalAxisHeader("Mouse body weight (g)"), false);

  const pts = [
    [100.3, 152],
    [101.9, 189],
    [103.4, 241],
    [105.2, 310],
    [106.8, 287],
    [108.7, 198],
    [110.1, 143],
    [112.0, 129],
  ];
  const csv = [
    "Scan1 · Raman shift (cm-1),Scan1 · Intensity (arb. units),Scan2 · Raman shift (cm-1),Scan2 · Intensity (arb. units)",
    ...pts.map(([x, y]) => `${x},${y},${x},${y}`),
  ].join("\n");
  const rep = analyzeCsvText(csv, "raman.csv");
  const clones = rep.anomalies.filter((a) => a.kind === "cloned_column");
  assert.equal(clones.length, 1);
  assert.match(clones[0].title, /Intensity/);
});

test("isBenignSdSemPair suppresses SD/SEM and 1/sqrt(n) typo pairs without hiding arm scaling", () => {
  assert.equal(isBenignSdSemPair("STD", "SEM", 0.5, 0, 1, 10), true);
  assert.equal(isBenignSdSemPair("STD", "SMEM", 1 / Math.sqrt(5), 0, 1, 10), true);
  assert.equal(isBenignSdSemPair("STD", "SMEM", 0.5, 0, 2, 10), true);

  assert.equal(isBenignSdSemPair("Control", "Treated", 0.5, 0, 1, 10), false);
  assert.equal(isBenignSdSemPair("Mean", "STD", 0.03, 0, 1, 10), false);
  assert.equal(isBenignSdSemPair("IPM", "LNP", 0.99, 0, 1, 10), false);
  assert.equal(isBenignSdSemPair("STD", "Group B", 0.5, 0, 1, 10), false);

  const sds = [
    12.4, 18.9, 7.2, 24.1, 15.6, 31.0, 9.8, 21.3, 14.5, 27.4,
    11.1, 19.2, 8.6, 26.5, 16.0, 22.8,
  ];
  const csv = [
    "Row,STD,SMEM",
    ...sds.map((sd, i) => `R${i + 1},${sd},${sd / Math.sqrt(5)}`),
  ].join("\n");
  const rep = analyzeCsvText(csv, "sd_smem.csv");
  assert.equal(rep.anomalies.length, 0);

  const sup = analyzeColumns(
    [
      { sheet: "S1", name: "STD", values: sds, rowIndices: sds.map((_, i) => i + 2) },
      {
        sheet: "S1",
        name: "SMEM",
        values: sds.map((sd) => sd / Math.sqrt(4)),
        rowIndices: sds.map((_, i) => i + 2),
      },
    ],
    { fileName: "sd_smem.xlsx", sheetCount: 1 },
  );
  assert.equal(sup.pairHits.length, 0);
});

test("keyboard_digit_run flags sequential adjacent-digit strings and leaves random-digit controls clean", () => {
  const kbdVals = [
    "10724.9334563723",
    "10725.2345632285",
    "2681.19958983296",
    "4586.15400836089",
    "711.514819067303",
    "2721.54532987200",
    "231.353254666464",
    "421.765439876543",
    "102.435298765430",
    "107.765432854250",
    "3999.97319272632",
    "547.569181035206",
    "654.321789654321",
    "95.6572625694342",
    "128.433441887447",
  ];
  const cleanVals = [
    "16.1900773946493",
    "15.9506461331551",
    "15.4708506871506",
    "14.7499988435245",
    "14.2695561933434",
    "16.9031518486985",
    "12.0939710327471",
    "8.18618295127390",
    "14.0231429512294",
    "5.70180381425145",
    "13.0622343918989",
    "9.16987843231687",
    "18.8142232400539",
    "1.60512261145209",
    "9.41493794817745",
  ];
  const csv = [
    "Sample,IL-6,TNF-alpha",
    ...kbdVals.map((v, i) => `S${i + 1},${v},${cleanVals[i]}`),
  ].join("\n");
  const rep = analyzeCsvText(csv, "cytokines.csv");
  const hits = rep.anomalies.filter((a) => a.kind === "keyboard_digit_run");
  assert.equal(hits.length, 1);
  assert.match(hits[0].title, /IL-6/);
  assert.equal(hits[0].severity, "MEDIUM");
});

test("rounding-aware constant_ratio catches rounded 0.99x arm scaling and fixed_triplet_ratios catches repeating multipliers", () => {
  const ipm = [
    23.6, 22.4, 25.1, 24.2, 25.1, 25.7, 26.5, 26.8,
    26.9, 27.4, 28.0, 27.5, 28.3, 29.1, 29.6, 30.2, 30.8,
  ];
  const csvRatio = [
    "Day,IPM,LNP",
    ...ipm.map((w, i) => `${i * 5},${w.toFixed(1)},${(Math.round(0.99 * w * 10) / 10).toFixed(1)}`),
  ].join("\n");
  const repRatio = analyzeCsvText(csvRatio, "weights.csv");
  const ratioHits = repRatio.anomalies.filter((a) => a.kind === "constant_ratio");
  assert.equal(ratioHits.length, 1);
  assert.match(ratioHits[0].title, /round\(0\.99/);

  const base = [0.93, 0.6, 2.61, 4.81, 10.1, 0.47, 0.73, 1.75, 3.06, 9.93, 12.0, 35.0];
  const tpls = [
    [1.13, 0.87],
    [1.13, 0.87],
    [0.912, 1.098],
    [1.13, 0.87],
    [1.13, 0.87],
    [1.13, 0.87],
    [1.13, 0.87],
    [0.912, 1.098],
    [1.13, 0.87],
    [1.13, 0.87],
    [1.13, 0.87],
    [1.13, 0.87],
  ];
  const csvTrip = [
    "Cell,LNP_1,LNP_2,LNP_3",
    ...base.map(
      (b, i) =>
        `C${i + 1},${b},${(b * tpls[i][0]).toFixed(3)},${(b * tpls[i][1]).toFixed(3)}`,
    ),
  ].join("\n");
  const repTrip = analyzeCsvText(csvTrip, "flow.csv");
  const tripHits = repTrip.anomalies.filter((a) => a.kind === "fixed_triplet_ratios");
  assert.equal(tripHits.length, 1);

  const csvFlank = [
    "Scan,38.93,39.01,39.09",
    ...base.map(
      (b, i) => `T${i + 1},${(b * 100).toFixed(2)},${(b * 110).toFixed(2)},${(b * 116).toFixed(2)}`,
    ),
  ].join("\n");
  const repFlank = analyzeCsvText(csvFlank, "flank.csv");
  assert.equal(
    repFlank.anomalies.filter((a) => a.kind === "fixed_triplet_ratios").length,
    0,
  );
});

test("clinical-tables catches 100% Sens with <100% NPV and Bhatia-Davis bounded-scale violations without FP on legal bounds", () => {
  const diagTable = [
    "Table 3. Diagnostic accuracy",
    "Cohort\tSensitivity\tSpecificity\tPPV\tNPV\tAUC",
    "DLRE >=F2 Training\t100.0%\t97.7%\t99.5%\t51.2%\t0.98",
    "APRI >=F2 Validation\t50.0%\t76.2%\t89.1%\t28.1%\t0.60",
  ].join("\n");
  const diagRes = scanClinicalAndMatrixTables(diagTable);
  const rounded = scanClinicalAndMatrixTables(diagTable.replace("100.0%", "99.96%"));
  assert.equal(rounded.findings.some((f) => /zero-FN/.test(f.label)), false);
  const endpoint = diagRes.findings.find((f) => /zero-FN/.test(f.label));
  assert.equal(endpoint?.severity, "MEDIUM");
  assert.equal(endpoint?.proof, undefined);
  assert.match(endpoint.explanation, /rounding/i);
  assert.ok(
    diagRes.findings.some((f) => /zero-FN identity/i.test(f.label)),
    "Expected zero-FN NPV violation for Sens=100%, NPV=51.2%",
  );
  assert.ok(
    diagRes.findings.some((f) => /balanced-accuracy ROC bound/i.test(f.label)),
    "Expected ROC convex-hull violation for APRI 0.60 < 0.631",
  );

  const xuSemTable = [
    "Table 1. Baseline characteristics (mean ± SEM)",
    "Variable\tGroup M (n = 38)\tGroup S (n = 36)",
    "MMSE score\t26.8 ± 2.4\t28.4 ± 2.1",
  ].join("\n");
  const xuRes = scanClinicalAndMatrixTables(xuSemTable);
  assert.equal(
    xuRes.findings.filter((f) => /Bhatia–Davis/i.test(f.label)).length,
    2,
  );

  const maxAge1 = bhatiaDavisMaxSd(73.5, 65, 80, 168);
  const maxAge2 = bhatiaDavisMaxSd(76.2, 65, 80, 170);
  assert.ok(maxAge1 !== null && 7.1 <= maxAge1);
  assert.ok(maxAge2 !== null && 6.3 <= maxAge2);

  const boundaryTable = [
    "Table 2. Post-operative outcomes (mean ± SD)",
    "Variable\tArm A (n = 30)\tArm B (n = 30)",
    "SpO2 (%)\t100.0 ± 0.5\t99.9 ± 0.8",
    "MMSE score\t30.0 ± 0.5\t0.0 ± 0.5",
  ].join("\n");
  const boundaryRes = scanClinicalAndMatrixTables(boundaryTable);
  assert.equal(boundaryRes.tablesParsed, 1);
  assert.equal(
    boundaryRes.findings.filter((f) => /Bhatia–Davis/i.test(f.label)).length,
    0,
  );

  const boundaryImpossibleTable = [
    "Table 2b. Impossible boundary SD (mean ± SD)",
    "Variable\tArm A (n = 30)\tArm B (n = 30)",
    "MMSE score\t30.0 ± 3.0\t29.5 ± 0.8",
  ].join("\n");
  const boundaryImpRes = scanClinicalAndMatrixTables(boundaryImpossibleTable);
  assert.equal(boundaryImpRes.tablesParsed, 1);
  const boundaryHits = boundaryImpRes.findings.filter((f) => /Bhatia–Davis/i.test(f.label));
  assert.equal(boundaryHits.length, 1);
  assert.match(boundaryHits[0].computed, /1\.245/);
});

function buildMinimalZip(entries) {
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[i] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name, "utf8");
    const raw = Buffer.from(text, "utf8");
    const comp = deflateRawSync(raw);
    const crc = crc32(raw);
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    locals.push(local, comp);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centrals.push(central);
    offset += local.length + comp.length;
  }
  const centralSize = centrals.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(centrals.length, 8);
  eocd.writeUInt16LE(centrals.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  const out = Buffer.concat([...locals, ...centrals, eocd]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

test("parseWorksheet recognizes self-closing shared formulas and suppresses formula/stacked-normalized FPs", async () => {
  const rawVals = [
    9230.04, 22313.81, 9807.14, 6952.05, 19837.79, 14382.29,
    24022.86, 13606.68, 19845.69, 14080.88, 17078.01, 13200.74,
  ];
  const rowsXml = [
    `<row r="1"><c r="A1" t="inlineStr"><is><t>Raw Band</t></is></c><c r="B1" t="inlineStr"><is><t>Ratio Shared</t></is></c><c r="C1" t="inlineStr"><is><t>Literal Scaled</t></is></c></row>`,
    ...rawVals.map((v, i) => {
      const r = i + 2;
      const fTag =
        i === 0
          ? `<f t="shared" ref="B2:B13" si="0">A2/10000</f>`
          : `<f t="shared" si="0"/>`;
      return `<row r="${r}"><c r="A${r}"><v>${v}</v></c><c r="B${r}">${fTag}<v>${(v / 10000).toFixed(8)}</v></c><c r="C${r}"><v>${(v * 0.5).toFixed(6)}</v></c></row>`;
    }),
  ].join("");
  const xlsxAb = buildMinimalZip({
    "xl/workbook.xml": `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="WB" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData></worksheet>`,
  });
  const rep = await analyzeXlsxBuffer(xlsxAb, "shared_formula.xlsx");
  assert.equal(rep.summary.formulaCount, 12);
  assert.equal(
    rep.anomalies.some((a) => a.location.includes("B:B")),
    false,
    "Shared-formula column B must not trigger shifted_column or constant_ratio FPs",
  );
  assert.equal(
    rep.anomalies.some((a) => a.kind === "constant_ratio" && a.location.includes("C:C")),
    true,
    "Literal scaled column C must still be flagged",
  );

  const stackedCsv = [
    "Top A,Top B",
    "1.1,2.2",
    ",",
    "HSP90 GAPDH Normalized,HSP90 Fold Change",
    ...rawVals.map((v) => `${v},${(v / 13753.85).toFixed(8)}`),
  ].join("\n");
  const stackedRep = analyzeCsvText(stackedCsv, "stacked_norm.csv");
  assert.equal(
    stackedRep.anomalies.filter(
      (a) => a.kind === "shifted_column" || a.kind === "constant_ratio",
    ).length,
    0,
  );
});

test("physical X-axis guard handles generic Energy (eV) and unlabelled sibling X-axis columns", () => {
  assert.equal(isPhysicalAxisHeader("W/O Pyridine · Energy (eV)"), true);
  assert.equal(isPhysicalAxisHeader("Sample A · Energy (keV)"), true);

  const pts = [
    [100.3, 152],
    [101.9, 189],
    [103.4, 241],
    [105.2, 310],
    [106.8, 287],
    [108.7, 198],
    [110.1, 143],
    [112.0, 129],
  ];
  const csv = [
    "0.1 V · Raman Shift (cm-1),0.1 V · Intensity,,0 V · Intensity",
    ...pts.map(([x, y]) => `${x},${y},${x},${y}`),
  ].join("\n");
  const rep = analyzeCsvText(csv, "raman_unlabelled_x.csv");
  const clones = rep.anomalies.filter((a) => a.kind === "cloned_column");
  assert.equal(clones.length, 1);
  assert.match(clones[0].title, /Intensity/);
});

test("parseCsvCurves skips Fitting curve blocks and right-carried fitting banners while keeping measured blocks", () => {
  const rows = [
    "Measured,, ,Fitting curve,, , , , ,Raw spectra,,",
    "x,y (measured), ,x,y (fit1),y (fit2), ,x,y (fit3),x,y (raw1),y (raw2)",
  ];
  for (let i = 0; i < 12; i++) {
    const x = (100 + i * 2.5).toFixed(2);
    const ym = (Math.sin(i * 0.7) * 10 + 20).toFixed(4);
    const f1 = Math.exp(-i * 0.1).toFixed(5);
    const f2 = (2 * Math.exp(-i * 0.1)).toFixed(5);
    const f3 = (3 * Math.exp(-i * 0.1)).toFixed(5);
    const r1 = (Math.cos(i * 0.6) * 15 + 30).toFixed(4);
    const r2 = (Math.sin(i * 1.1) * 8 + 12).toFixed(4);
    rows.push(`${x},${ym},,${x},${f1},${f2},,${x},${f3},${x},${r1},${r2}`);
  }
  const curves = parseCsvCurves(rows.join("\n"), "stdp.csv");
  const labels = curves.map((c) => c.label);
  assert.equal(
    labels.some((l) => /fit/i.test(l)),
    false,
    `Expected Fitting curve blocks to be excluded, got: ${labels.join(", ")}`,
  );
  assert.ok(labels.length >= 1, "Expected non-fitting measured/raw curves to be preserved");
});

test("extractBiocDocumentText preserves tab-delimited JATS tables and signals fallback when tables are flattened", () => {
  const tableXml = `<table-wrap><label>Table 2</label><table><thead><tr><th>Variable</th><th>Arm A (n = 30)</th><th>Arm B (n = 30)</th></tr></thead><tbody><tr><td>MMSE score</td><td>30.0 ± 3.0</td><td>29.5 ± 0.8</td></tr></tbody></table></table-wrap>`;
  const withXml = extractBiocDocumentText(
    {
      id: "PMC9999999",
      passages: [
        { infons: { section_type: "INTRO" }, text: "Methods text." },
        { infons: { section_type: "TABLE", type: "table", xml: tableXml }, text: "flattened text" },
        { infons: { section_type: "REF" }, text: "Ignored reference." },
      ],
    },
    "PMC9999999",
  );
  assert.equal(withXml.hasTablePassages, true);
  assert.equal(withXml.hasTabDelimitedTables, true);
  assert.equal(withXml.text.includes("Ignored reference"), false);
  const scan = scanClinicalAndMatrixTables(withXml.text);
  assert.equal(scan.tablesParsed, 1);
  assert.equal(
    scan.findings.some((f) => /Bhatia–Davis/i.test(f.label)),
    true,
  );

  const flattenedOnly = extractBiocDocumentText(
    {
      id: "9999999",
      passages: [
        { infons: { section_type: "TABLE", type: "table" }, text: "Variable Arm A Arm B MMSE 30.0 29.5" },
      ],
    },
    "PMC9999999",
  );
  assert.equal(flattenedOnly.hasTablePassages, true);
  assert.equal(flattenedOnly.hasTabDelimitedTables, false);
});
