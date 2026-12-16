import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { scanPartialSeriesReuse } = require("../src/lib/forensics/partial-series.ts");
const { analyzeSheets } = require("../src/lib/forensics/spreadsheet.ts");
const { challengePanelMatch } = require("../src/lib/forensics/panel-challenge.ts");
const {
  SAMPLE_CLINICAL_TABLE_TEXT,
  scanClinicalAndMatrixTables,
} = require("../src/lib/forensics/clinical-tables.ts");
const { runDeterministicAudit } = require("../src/lib/forensics/audit.ts");
const { runAntiFalsePositivePreflight } = require("../src/lib/forensics/anti-fp.ts");
const { scanContextGuardrails } = require("../src/lib/forensics/advanced.ts");

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967295;
  };
}

test("partial-series detects cross-sheet row-shifted affine splice with boundary disagreement", () => {
  const rng = makeRng(2026);
  const baseA = Array.from({ length: 40 }, () => Number((10 + rng() * 90).toFixed(4)));
  const baseB = Array.from({ length: 45 }, () => Number((5 + rng() * 80).toFixed(4)));
  for (let k = 0; k < 20; k++) {
    baseB[12 + k] = Number((1.35 * baseA[6 + k] + 12.4).toFixed(6));
  }
  const report = scanPartialSeriesReuse([
    { sheet: "Fig2a", colLetter: "B", header: "Catalyst A", startRow: 2, values: baseA },
    { sheet: "Fig4c", colLetter: "D", header: "Catalyst B", startRow: 2, values: baseB },
  ]);
  assert.equal(report.matches.length, 1);
  const m = report.matches[0];
  assert.equal(m.n, 20);
  assert.equal(m.crossSheet, true);
  assert.equal(m.rowShifted, true);
  assert.equal(m.beforeDisagrees, true);
  assert.equal(m.afterDisagrees, true);
  assert.equal(m.possibleAxis, false);
  assert.equal(m.a.cells, "B8:B27");
  assert.equal(m.b.cells, "D14:D33");
  assert.ok(Math.abs(m.slope - 1.35) < 1e-4);
});

test("partial-series recovers quiet monotonic exact copies and tags axis headers", () => {
  const quiet = Array.from({ length: 24 }, (_, i) => Number((i * i * 0.13 + i * 0.71).toFixed(5)));
  const signalMatch = scanPartialSeriesReuse([
    { sheet: "Fig1", colLetter: "B", header: "Cumulative uptake", startRow: 2, values: quiet },
    { sheet: "Fig3", colLetter: "C", header: "Control uptake", startRow: 5, values: [...quiet] },
  ]);
  assert.equal(signalMatch.matches.length, 1);
  assert.equal(signalMatch.matches[0].exactCount, 24);
  assert.equal(signalMatch.matches[0].possibleAxis, false);

  const axisMatch = scanPartialSeriesReuse([
    { sheet: "Fig1", colLetter: "A", header: "Wavelength (nm)", startRow: 2, values: quiet },
    { sheet: "Fig3", colLetter: "A", header: "Wavelength (nm)", startRow: 2, values: [...quiet] },
  ]);
  assert.equal(axisMatch.matches.length, 1);
  assert.equal(axisMatch.matches[0].possibleAxis, true);

  const formulaRejected = scanPartialSeriesReuse([
    { sheet: "Fig1", colLetter: "B", header: "Raw", startRow: 2, values: quiet },
    { sheet: "Fig1", colLetter: "C", header: "Formula", startRow: 2, values: [...quiet], hasFormulaCells: true },
  ]);
  assert.equal(formulaRejected.matches.length, 0);
});

test("SourceDataChecker analyzeSheets catches cross-sheet literal splices", () => {
  const rng = makeRng(99);
  const colA = Array.from({ length: 26 }, () => Number((20 + rng() * 60).toFixed(4)));
  const colB = Array.from({ length: 30 }, () => Number((20 + rng() * 60).toFixed(4)));
  for (let k = 0; k < 18; k++) colB[5 + k] = colA[3 + k];
  const rep = analyzeSheets(
    [
      { name: "Sheet1", rows: [["Intensity A"], ...colA.map((v) => [v])] },
      { name: "Sheet2", rows: [["Intensity B"], ...colB.map((v) => [v])] },
    ],
    "cross-sheet.xlsx",
  );
  const splice = rep.findings.find((f) => f.kind === "partial_splice");
  assert.ok(splice);
  assert.equal(splice.sheet, "Sheet1");
  assert.equal(splice.sheetB, "Sheet2");
  assert.equal(splice.n, 18);
  assert.equal(splice.beforeDisagrees, true);
  assert.equal(splice.afterDisagrees, true);
});

test("panel pixel challenge separates true clones (direct & flipped) from gradients, flat targets, and overlaps", () => {
  const w = 160;
  const h = 120;
  const rng = makeRng(777);
  const data = new Float32Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = 40 + rng() * 170;

  for (let y = 0; y < 36; y++) {
    for (let x = 0; x < 36; x++) {
      data[(20 + y) * w + (90 + x)] = data[(20 + y) * w + (20 + x)];
    }
  }
  const img = { width: w, height: h, data };

  const direct = challengePanelMatch(
    img,
    img,
    { x: 20, y: 20, w: 36, h: 36 },
    { x: 90, y: 20, w: 36, h: 36 },
    { sameImage: true, minSupport: 256 },
  );
  assert.equal(direct.status, "beats_displaced_controls");
  assert.ok((direct.centerR ?? 0) > 0.99);
  assert.ok((direct.margin ?? 0) > 0.5);
  assert.ok((direct.quadrantMinR ?? 0) > 0.95);

  const flippedData = new Float32Array(data);
  for (let y = 0; y < 36; y++) {
    for (let x = 0; x < 36; x++) {
      flippedData[(65 + y) * w + (90 + x)] = data[(20 + y) * w + (20 + (35 - x))];
    }
  }
  const flipRes = challengePanelMatch(
    img,
    { width: w, height: h, data: flippedData },
    { x: 20, y: 20, w: 36, h: 36 },
    { x: 90, y: 65, w: 36, h: 36 },
    { sameImage: true, flipH: true, minSupport: 256 },
  );
  assert.equal(flipRes.status, "beats_displaced_controls");

  const overlap = challengePanelMatch(
    img,
    img,
    { x: 20, y: 20, w: 36, h: 36 },
    { x: 30, y: 25, w: 36, h: 36 },
    { sameImage: true },
  );
  assert.equal(overlap.status, "overlapping_bounds");

  const flat = { width: w, height: h, data: new Float32Array(w * h).fill(120) };
  const flatRes = challengePanelMatch(
    flat,
    flat,
    { x: 20, y: 20, w: 36, h: 36 },
    { x: 90, y: 20, w: 36, h: 36 },
    { sameImage: true },
  );
  assert.equal(flatRes.status, "flat_target");

  const gradData = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) gradData[y * w + x] = (x / w) * 200 + (y / h) * 40;
  }
  const gradImg = { width: w, height: h, data: gradData };
  const gradRes = challengePanelMatch(
    gradImg,
    gradImg,
    { x: 20, y: 20, w: 36, h: 36 },
    { x: 90, y: 20, w: 36, h: 36 },
    { sameImage: true },
  );
  assert.equal(gradRes.status, "inconclusive");
});

test("clinical table and correlation matrix detectors catch contradictions and enforce NET.md guards", async () => {
  const sample = scanClinicalAndMatrixTables(SAMPLE_CLINICAL_TABLE_TEXT);
  assert.equal(sample.tablesParsed, 3);
  const detectors = new Set(sample.findings.map((f) => f.detector));
  assert.ok(detectors.has("clinical_bayes"));
  assert.ok(detectors.has("clinical_rct_2x2"));
  assert.ok(detectors.has("corr_matrix"));

  const audit = await runDeterministicAudit(SAMPLE_CLINICAL_TABLE_TEXT);
  assert.equal(audit.coverage.scope, "pasted_text");
  assert.equal(audit.coverage.tablesParsed, 3);
  assert.deepEqual(audit.coverage.detectorErrors, []);

  const pooledTable = [
    "Table 3. Pooled and subgroup events",
    "Event\tOverall (n = 200)\tArm A (n = 100)\tArm B (n = 100)\tP value",
    "Fever\t22 (11.0%)\t12 (12.0%)\t10 (10.0%)\t0.001",
  ].join("\n");
  assert.equal(scanClinicalAndMatrixTables(pooledTable).findings.length, 0);

  const phaseDenomTable = [
    "Table 3. Phase-specific adverse events",
    "Event\tDrug (n = 100)\tPlacebo (n = 100)\tP value",
    "Rash\t12 (15.0%)\t10 (12.5%)\t0.001",
  ].join("\n");
  assert.equal(scanClinicalAndMatrixTables(phaseDenomTable).findings.length, 0);

  const fRowAndAdjustedTable = [
    "Table 4. Bonferroni-adjusted model",
    "Predictor\tOR\t95% CI\tAdjusted P",
    "F(1, 58)\t3.10\t0.80-1.10\t0.001",
    "Age\t1.02\t0.90-1.15\t0.001",
    "Euro\t0,48\t0.30-0.70\t0.001",
  ].join("\n");
  assert.equal(scanClinicalAndMatrixTables(fRowAndAdjustedTable).findings.length, 0);

  const validPsd = [
    "Table 5. Construct correlation matrix",
    "Construct\t1\t2\t3\t4",
    "1. A\t1.00\t0.40\t0.30\t0.20",
    "2. B\t0.40\t1.00\t0.35\t0.25",
    "3. C\t0.30\t0.35\t1.00\t0.30",
    "4. D\t0.20\t0.25\t0.30\t1.00",
  ].join("\n");
  assert.equal(scanClinicalAndMatrixTables(validPsd).findings.length, 0);
});

test("preflight enforces image displaced controls, spreadsheet literal provenance, and reference guardrails", async () => {
  const blockedImg = await runAntiFalsePositivePreflight(
    {
      lens: "Image / Blot",
      location: "Figure 3A vs 3B",
      summary: "Two blot regions have high correlation.",
      pixelChallenge: { centerR: 0.96, maxControlR: 0.95, quadrantMinR: 0.9 },
      competingExplanationsTested: ["Checked caption for shared control"],
    },
    null,
    { skipNetwork: true },
  );
  assert.equal(blockedImg.status, "BLOCK_LIKELY_FP");
  assert.ok(blockedImg.blockers.some((b) => b.id === "pixel-challenge"));

  const passedImg = await runAntiFalsePositivePreflight(
    {
      lens: "Image / Blot",
      location: "Figure 3A vs 3B",
      summary: "Non-overlapping patch in 3B matches 3A pixel-for-pixel.",
      pixelChallenge: { centerR: 0.992, maxControlR: 0.31, quadrantMinR: 0.97 },
      competingExplanationsTested: ["Verified caption states independent biological replicates"],
    },
    null,
    { skipNetwork: true },
  );
  assert.equal(passedImg.status, "PASS");

  const blockedFormula = await runAntiFalsePositivePreflight(
    {
      lens: "Spreadsheet / Source Data",
      location: "Sheet1!B2:B25",
      summary: "Column B matches Column A.",
      spreadsheetEvidence: { hasFormulaCells: true, literalCellCount: 24 },
      competingExplanationsTested: ["Checked headers"],
    },
    null,
    { skipNetwork: true },
  );
  assert.equal(blockedFormula.status, "BLOCK_LIKELY_FP");

  const warnedAxis = await runAntiFalsePositivePreflight(
    {
      lens: "Spreadsheet / Source Data",
      location: "Sheet1!A2:A25",
      summary: "Column A repeats across sheets.",
      spreadsheetEvidence: { hasFormulaCells: false, possibleAxis: true, literalCellCount: 24 },
      competingExplanationsTested: ["Checked labels"],
    },
    null,
    { skipNetwork: true },
  );
  assert.equal(warnedAxis.status, "WARN_CHECK_CONTEXT");

  const guardrails = scanContextGuardrails(
    "Solar irradiance was calibrated against ASTM G173-03 AM1.5G and adverse events were summarized in the safety population.",
  );
  assert.ok(guardrails.some((g) => g.kind === "reference_standard"));
  assert.ok(guardrails.some((g) => g.kind === "pooled_subgroup"));
});
