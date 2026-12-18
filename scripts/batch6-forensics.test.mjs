import assert from "node:assert/strict";
import test from "node:test";
import zlib from "node:zlib";
import { require } from "./load-engine.mjs";

const { jatsToText } = require("../src/lib/forensics/paper-fetch.ts");
const { runLogicChecks } = require("../src/lib/forensics/logic-checks.ts");
const {
  scanClinicalAndMatrixTables,
} = require("../src/lib/forensics/clinical-tables.ts");
const {
  analyzeCsvText,
  analyzeXlsxBuffer,
} = require("../src/lib/forensics/xray-sheet.ts");

function buildMinimalXlsx(sheets) {
  const files = new Map();
  files.set(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` +
      sheets
        .map(
          (s, i) =>
            `<sheet name="${s.name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
        )
        .join("") +
      `</sheets></workbook>`,
  );
  files.set(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      sheets
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join("") +
      `</Relationships>`,
  );
  sheets.forEach((s, i) => {
    files.set(
      `xl/worksheets/sheet${i + 1}.xml`,
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${s.rowsXml}</sheetData></worksheet>`,
    );
  });

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const [name, content] of files.entries()) {
    const nameBuf = Buffer.from(name, "utf8");
    const rawBuf = Buffer.from(content, "utf8");
    const compBuf = zlib.deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    const lh = Buffer.alloc(30 + nameBuf.length);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(compBuf.length, 18);
    lh.writeUInt32LE(rawBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    nameBuf.copy(lh, 30);

    const ch = Buffer.alloc(46 + nameBuf.length);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(compBuf.length, 20);
    ch.writeUInt32LE(rawBuf.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt32LE(offset, 42);
    nameBuf.copy(ch, 46);

    localParts.push(lh, compBuf);
    centralParts.push(ch);
    offset += lh.length + compBuf.length;
  }
  const cdSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.size, 8);
  eocd.writeUInt16LE(files.size, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(offset, 16);

  const out = Buffer.concat([...localParts, ...centralParts, eocd]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

test("jatsToText preserves empty self-closing <td/>, colspan, and rowspan alignment without column-shift FPs", () => {
  const jats = `
    <article>
      <front><article-meta><article-id pub-id-type="pmc">PMC9900001</article-id></article-meta></front>
      <body>
        <table-wrap>
          <label>Table 1</label>
          <caption><p>Diagnostic performance across training and validation cohorts</p></caption>
          <table>
            <thead>
              <tr><th colspan="2"/><th>AUC</th><th>Sensitivity (%)</th><th>Specificity (%)</th><th>PPV (%)</th><th>NPV (%)</th><th>LR+</th></tr>
            </thead>
            <tbody>
              <tr><td rowspan="2">Model A</td><td>Train</td><td>0.92 (0.88–0.96)</td><td>88.0</td><td>90.0</td><td>89.8</td><td>88.2</td><td>8.80</td></tr>
              <tr><td>Valid</td><td>0.90 (0.85–0.95)</td><td>86.0</td><td>88.0</td><td>87.8</td><td>86.3</td><td>7.17</td></tr>
              <tr><td>Model B</td><td/><td>0.91 (0.86–0.96)</td><td>85.0</td><td>89.0</td><td>88.5</td><td>85.6</td><td>7.73</td></tr>
            </tbody>
          </table>
        </table-wrap>
      </body>
    </article>
  `;
  const text = jatsToText(jats, "PMC9900001");
  const res = scanClinicalAndMatrixTables(text);
  assert.equal(res.tablesParsed, 1);
  assert.equal(res.findings.length, 0);
});

test("scanBayesDiagnosticTables skips pooled meta-analysis and multi-class/CV tables while keeping single-cohort checks", () => {
  const pooledMeta = [
    "Table 1. Summary estimates of pooled speciality diagnostic accuracy metrics",
    "Modality\tDiagnosis\tAUC\t95% CI\tI 2\tSensitivity\t95% CI\tI 2\tSpecificity\t95% CI\tI 2\tPPV\t95% CI\tI 2\tNPV\t95% CI\tI 2\tAccuracy\t95% CI\tI 2",
    "RFP\tDR\t0.939\t0.920–0.958\t99.9\t0.976\t0.975–0.977\t99.9\t0.902\t0.889–0.916\t99.0\t0.810\t0.700–0.920\t98.0\t0.950\t0.910–0.990\t97.0\t0.985\t0.970–0.999\t99.1",
  ].join("\n");
  const pooledHits = scanClinicalAndMatrixTables(pooledMeta).findings.filter(
    (f) => f.detector === "clinical_bayes",
  );
  assert.equal(pooledHits.length, 0);

  const cvMulti = [
    "Table 2. Tenfold cross-validation multi-class diagnostic metrics",
    "Class\tSensitivity\tSpecificity\tPPV\tNPV\tAccuracy",
    "Macro average\t80.0%\t85.0%\t88.0%\t50.0%\t91.0%",
  ].join("\n");
  assert.equal(
    scanClinicalAndMatrixTables(cvMulti).findings.filter((f) => f.detector === "clinical_bayes")
      .length,
    0,
  );

  const singleCohort = [
    "Table 3. PHQ cut-off threshold analysis in primary care",
    "Test\tSensitivity\tSpecificity\tPPV\tNPV",
    "PHQ-9\t81.3%\t85.3%\t44.2%\t38.9%",
  ].join("\n");
  assert.equal(
    scanClinicalAndMatrixTables(singleCohort).findings.filter(
      (f) => f.detector === "clinical_bayes",
    ).length,
    1,
  );
});

test("scanDuplicateNumericRows ignores prose captions and alphanumeric model IDs while keeping data-table clones", () => {
  const proseAndIds = [
    "Association between physical health status in the past 14 days and psychological impact of COVID-19 (n = 1210, p = 0.05).",
    "Association between mental health status in the past 14 days and psychological impact of COVID-19 (n = 1210, p = 0.05).",
    "Gu et al. 2018\t3D CNN\tNo\t1186\tNodules\tLUNA16\tTenfold cross validation",
    "Li et al. 2018\t3D CNN\tNo\t1186\tNodules\tLUNA16\tRandom split",
  ].join("\n");
  assert.equal(
    runLogicChecks(proseAndIds).filter((f) => f.detector === "duplicate_numeric_row").length,
    0,
  );

  const realDup = [
    "Model A\t0.945\t0.947\t0.887\t0.972",
    "Model B\t0.945\t0.947\t0.887\t0.972",
  ].join("\n");
  assert.equal(
    runLogicChecks(realDup).filter((f) => f.detector === "duplicate_numeric_row").length,
    1,
  );
});

test("scanRct2x2Tables sibling-calibrated alpha=0.05 checks flag false-sig and hidden-sig contradictions without uncalibrated FPs", () => {
  const calibrated = [
    "Table 3. Treatment outcomes by intention-to-treat analysis",
    "Outcome\tArm A (n=129)\tArm B (n=130)\tp-value",
    "Complete response\t112 (86.8)\t100 (76.9)\t0.114",
    "Persistence\t10 (7.8)\t21 (16.2)\t0.037",
    "Progression\t7 (5.4)\t9 (6.9)\t0.617",
    "Systemic\t13 (10.1)\t7 (5.4)\t0.029",
  ].join("\n");
  const hits = scanClinicalAndMatrixTables(calibrated).findings.filter(
    (f) => f.detector === "clinical_rct_2x2",
  );
  assert.equal(hits.length, 2);
  assert.ok(hits.some((h) => /Complete response/.test(h.excerpt) && h.severity === "HIGH"));
  assert.ok(hits.some((h) => /Systemic/.test(h.excerpt) && h.severity === "CRITICAL"));

  const uncalibrated = [
    "Table 4. Single-row covariate-adjusted comparison",
    "Outcome\tArm A (n=129)\tArm B (n=130)\tp-value",
    "Systemic\t13 (10.1)\t7 (5.4)\t0.029",
  ].join("\n");
  assert.equal(
    scanClinicalAndMatrixTables(uncalibrated).findings.filter(
      (f) => f.detector === "clinical_rct_2x2",
    ).length,
    0,
  );
});

test("scanProbabilityCiBounds catches >1.00 upper 95% CIs on [0,1] metrics and ignores legal CIs, percentages, and ratios", () => {
  const tbl = [
    "Table 1. Pooled diagnostic accuracy",
    "Modality\tSensitivity\t95% CI\tPPV\t95% CI\tOdds Ratio\t95% CI",
    "OCT\t0.996\t0.985–1.008\t0.953\t0.774–1.133\t1.45\t1.02–2.06",
    "MRI\t0.920\t0.880–0.960\t0.890\t0.830–0.950\t0.85\t0.60–1.20",
    "CT\t96.0%\t92.0–99.0\t91.0%\t85.0–97.0\t1.10\t0.80–1.50",
  ].join("\n");
  const hits = scanClinicalAndMatrixTables(tbl).findings.filter((f) =>
    /exceeds 1\.00/i.test(f.label),
  );
  assert.equal(hits.length, 2);
  assert.ok(hits.some((h) => h.reported.includes("1.008")));
  assert.ok(hits.some((h) => h.reported.includes("1.133")));
});

test("scanAnovaEtaSquaredTables checks partial eta-squared against prose F(df1, df2) and passes consistent tables", () => {
  const bad = [
    "The mixed-design ANOVA showed significant effects of group, F(1, 58) = 94.35, p < 0.001, time, F(1, 58) = 10.89, p = 0.002, and interaction, F(1, 58) = 8.37, p = 0.005.",
    "",
    "Table 2. Mixed-design ANOVA outcomes",
    "Source\t\tSS\tdf\tMS\tF\tSig.\tPartial eta squared",
    "Achievement\tGroup\t836.18\t1\t836.18\t94.35\t0.00\t0.81",
    "\tTime\t73.12\t1\t73.12\t10.89\t0.00\t0.27",
    "\tGroup x Time\t56.54\t1\t56.54\t8.37\t0.00\t0.23",
  ].join("\n");
  const badHits = scanClinicalAndMatrixTables(bad).findings.filter(
    (f) => f.detector === "anova_eta",
  );
  assert.equal(badHits.length, 3);
  assert.equal(badHits[0].proof?.method, "eta");
  assert.deepEqual(badHits[0].proof?.inputs, [94.35, 1, 58]);

  const good = [
    "ANOVA showed F(1, 58) = 94.35 and F(1, 58) = 10.89.",
    "",
    "Table 2. Consistent ANOVA outcomes",
    "Source\tSS\tdf\tMS\tF\tSig.\tPartial eta squared",
    "Group\t836.18\t1\t836.18\t94.35\t0.00\t0.62",
    "Time\t73.12\t1\t73.12\t10.89\t0.00\t0.16",
  ].join("\n");
  assert.equal(
    scanClinicalAndMatrixTables(good).findings.filter((f) => f.detector === "anova_eta").length,
    0,
  );
});

test("scanCrossTableDuplicatedColumns flags verbatim duplicated mean (spread) columns across tables and passes distinct tables", () => {
  const dup = [
    "Table 1. Baseline clinical data",
    "Variable\tIntervention (n=28)\tControl (n=73)\tP",
    "Blood sugar\t141.10 (9.20)\t152.41 (8.71)\t0.41",
    "Na\t138.10 (1.90)\t139.32 (1.74)\t0.52",
    "K\t4.21 (0.12)\t4.00 (0.1)\t0.31",
    "BUN\t32.40 (3.80)\t35.17 (4.10)\t0.60",
    "Cr\t1.15 (0.21)\t1.29 (0.24)\t0.48",
    "Alb\t3.20 (0.18)\t3.41 (0.15)\t0.22",
    "HCT\t34.50 (1.20)\t36.12 (1.40)\t0.33",
    "Ca\t8.40 (0.25)\t8.62 (0.21)\t0.49",
    "MAP\t81.20 (2.10)\t83.45 (2.30)\t0.51",
    "",
    "Table 2. Post-intervention clinical outcomes",
    "Variable\tIntervention After\tControl After\tP",
    "Blood sugar\t152.41 (8.71)\t142.27 (5.35)\t0.69",
    "Na\t139.32 (1.74)\t140.99 (1.08)\t0.27",
    "K\t4.00 (0.1)\t4.14 (0.06)\t0.01",
    "BUN\t35.17 (4.10)\t43.19 (2.50)\t0.03",
    "Cr\t1.29 (0.24)\t1.68 (0.15)\t0.02",
    "Alb\t3.41 (0.15)\t3.12 (0.19)\t0.11",
    "HCT\t36.12 (1.40)\t33.80 (1.10)\t0.14",
    "Ca\t8.62 (0.21)\t8.35 (0.18)\t0.19",
    "MAP\t83.45 (2.30)\t79.80 (2.05)\t0.08",
  ].join("\n");
  const dupHits = scanClinicalAndMatrixTables(dup).findings.filter(
    (f) => f.detector === "cross_table_dup",
  );
  assert.equal(dupHits.length, 1);
  assert.equal(dupHits[0].severity, "CRITICAL");

  const distinct = dup.replace(/Table 2[\s\S]*/, [
    "Table 2. Post-intervention clinical outcomes",
    "Variable\tIntervention After\tControl After\tP",
    "Blood sugar\t129.11 (7.14)\t142.27 (5.35)\t0.69",
    "Na\t137.44 (1.52)\t140.99 (1.08)\t0.27",
    "K\t3.85 (0.09)\t4.14 (0.06)\t0.01",
    "BUN\t28.90 (3.11)\t43.19 (2.50)\t0.03",
    "Cr\t1.04 (0.19)\t1.68 (0.15)\t0.02",
    "Alb\t3.65 (0.12)\t3.12 (0.19)\t0.11",
    "HCT\t38.20 (1.15)\t33.80 (1.10)\t0.14",
    "Ca\t8.95 (0.17)\t8.35 (0.18)\t0.19",
    "MAP\t86.10 (1.95)\t79.80 (2.05)\t0.08",
  ].join("\n"));
  assert.equal(
    scanClinicalAndMatrixTables(distinct).findings.filter((f) => f.detector === "cross_table_dup")
      .length,
    0,
  );
});

test("xray-sheet unlabelled monotonic axis guard drops headerless (X, Y) axis clones while keeping shifted Y signals", () => {
  const rows = [];
  for (let i = 0; i < 40; i++) {
    const x = Number((51.338 + i * 1.8427 - i * i * 0.00018).toFixed(4));
    const y1 = Number((9400 + 2500 * Math.sin(i * 0.31) + (i % 5) * 37).toFixed(2));
    const y2 = Number((5100 + 1800 * Math.cos(i * 0.27) + (i % 7) * 29).toFixed(2));
    const y3 = Number((y1 - 6500).toFixed(2));
    rows.push(`${x},${y1},${x},${y2},${x},${y3}`);
  }
  const rep = analyzeCsvText(rows.join("\n"), "raman_headerless.csv");
  assert.equal(rep.anomalies.filter((a) => a.kind === "cloned_column").length, 0);
  const shifted = rep.anomalies.filter((a) => a.kind === "shifted_column");
  assert.equal(shifted.length, 1);
  assert.match(shifted[0].location, /B:B & F:F/);
});

test("xray-sheet expands shared formulas and detects backcalc_formula and constant_multiplier_formula without benign FPs", async () => {
  const backcalcRows = [
    `<row r="1"><c r="A1" t="inlineStr"><is><t>Rep1</t></is></c><c r="B1" t="inlineStr"><is><t>Rep2</t></is></c><c r="C1" t="inlineStr"><is><t>Rep3</t></is></c><c r="D1" t="inlineStr"><is><t>Mean</t></is></c></row>`,
    `<row r="2"><c r="A2"><v>10.2</v></c><c r="B2"><v>11.4</v></c><c r="C2"><f t="shared" ref="C2:C4" si="0">D2*3-(A2+B2)</f><v>11.4</v></c><c r="D2"><v>11.0</v></c></row>`,
    `<row r="3"><c r="A3"><v>12.1</v></c><c r="B3"><v>13.0</v></c><c r="C3"><f t="shared" si="0"/><v>10.9</v></c><c r="D3"><v>12.0</v></c></row>`,
    `<row r="4"><c r="A4"><v>9.5</v></c><c r="B4"><v>10.5</v></c><c r="C4"><f t="shared" si="0"/><v>10.0</v></c><c r="D4"><v>10.0</v></c></row>`,
  ].join("");

  const multRows = [
    `<row r="1"><c r="A1" t="inlineStr"><is><t>Control</t></is></c><c r="B1" t="inlineStr"><is><t>Treated</t></is></c><c r="C1" t="inlineStr"><is><t>HalfControl</t></is></c></row>`,
    `<row r="2"><c r="A2"><v>100</v></c><c r="B2"><f t="shared" ref="B2:B5" si="1">A2*0.973</f><v>97.3</v></c><c r="C2"><f>A2*0.50</f><v>50</v></c></row>`,
    `<row r="3"><c r="A3"><v>110</v></c><c r="B3"><f t="shared" si="1"/><v>107.03</v></c><c r="C3"><f>A3*0.50</f><v>55</v></c></row>`,
    `<row r="4"><c r="A4"><v>120</v></c><c r="B4"><f t="shared" si="1"/><v>116.76</v></c><c r="C4"><f>A4*0.50</f><v>60</v></c></row>`,
    `<row r="5"><c r="A5"><v>130</v></c><c r="B5"><f t="shared" si="1"/><v>126.49</v></c><c r="C5"><f>A5*0.50</f><v>65</v></c></row>`,
  ].join("");

  const buf = buildMinimalXlsx([
    { name: "Backcalc", rowsXml: backcalcRows },
    { name: "ConstMult", rowsXml: multRows },
  ]);
  const rep = await analyzeXlsxBuffer(buf, "synthetic_formulas.xlsx");

  const bc = rep.anomalies.filter((a) => a.kind === "backcalc_formula");
  assert.equal(bc.length, 1);
  assert.equal(bc[0].cells.length, 3);

  const cm = rep.anomalies.filter((a) => a.kind === "constant_multiplier_formula");
  assert.equal(cm.length, 1);
  assert.equal(cm[0].cells.length, 4);
  assert.ok(!cm[0].cells.some((ref) => ref.startsWith("C")));
});

test("xray-sheet detects sheet-wide adjacent_key_walk and multi-modulus shared_decimal_tails with clean negative controls", () => {
  const walkCsv = [
    "Sample,GroupA,GroupB",
    "S1,0.12345,0.65432",
    "S2,0.23456,0.76543",
    "S3,0.34567,0.87654",
    "S4,0.45678,0.98765",
    "S5,0.54321,0.43210",
  ].join("\n");
  const walkRep = analyzeCsvText(walkCsv, "walk.csv");
  assert.equal(walkRep.anomalies.filter((a) => a.kind === "adjacent_key_walk").length, 1);

  const cleanWalkCsv = [
    "Sample,GroupA,GroupB",
    "S1,0.19472,0.83715",
    "S2,0.50826,0.26194",
    "S3,0.73951,0.49270",
    "S4,0.38164,0.91638",
    "S5,0.62593,0.14805",
  ].join("\n");
  const cleanWalkRep = analyzeCsvText(cleanWalkCsv, "clean_walk.csv");
  assert.equal(cleanWalkRep.anomalies.filter((a) => a.kind === "adjacent_key_walk").length, 0);

  const tailsCsv = [
    "Day,Mod001_A,Mod001_B,Mod1_A,Mod1_B",
    "1,0.11473,0.15473,12.83914,15.83914",
    "2,0.28917,0.31917,14.19482,19.19482",
    "3,0.47261,0.52261,11.62749,13.62749",
    "4,0.63849,0.69849,16.40837,20.40837",
    "5,0.81524,0.88524,13.95163,18.95163",
    "6,0.94186,1.02186,15.27418,21.27418",
    "7,0.52693,0.55693,10.74295,12.74295",
  ].join("\n");
  const tailsRep = analyzeCsvText(tailsCsv, "tails.csv");
  const tailHits = tailsRep.anomalies.filter((a) => a.kind === "shared_decimal_tails");
  assert.equal(tailHits.length, 2);
  assert.ok(tailHits.some((h) => h.title.includes("0.01")));
  assert.ok(tailHits.some((h) => h.title.includes("1.0")));

  const rounded3dpCsv = [
    "Day,ColA,ColB",
    "1,12.1450,15.1450",
    "2,14.2830,19.2830",
    "3,11.6270,13.6270",
    "4,16.4080,20.4080",
    "5,13.9510,18.9510",
    "6,15.2740,21.2740",
    "7,10.7420,12.7420",
  ].join("\n");
  assert.equal(
    analyzeCsvText(rounded3dpCsv, "rounded3dp.csv").anomalies.filter(
      (a) => a.kind === "shared_decimal_tails",
    ).length,
    0,
  );
});
