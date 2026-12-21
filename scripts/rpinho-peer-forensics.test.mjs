import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";

const { analyzeCsvText } = require("../src/lib/forensics/xray-sheet.ts");
const {
  parseTablesFromText,
  scanTableCountPercentAndArmSums,
  scanProseRatioCiBounds,
  pctFitsAnySubDenominator,
} = require("../src/lib/forensics/clinical-tables.ts");
const {
  checkGrimmerExact,
  hasUnambiguousIntegerScaleCue,
  runGrimScan,
} = require("../src/lib/forensics/grim.ts");
const {
  validateRefereeRubric,
  runAntiFalsePositivePreflight,
} = require("../src/lib/forensics/anti-fp.ts");

test("xray-sheet: affine shifted_column suppresses monotonic smooth curves and model fits while keeping oscillating clones", () => {
  const monoRows = ["X,CurveA,CurveB"];
  for (let i = 0; i < 28; i++) {
    const a = 1 + i * 0.4 + Math.pow(i * 0.05, 2) + (i % 2 === 0 ? 1e-4 : -1e-4);
    const b = 2.001 * a - 0.0787;
    monoRows.push(`${i},${a.toFixed(6)},${b.toFixed(6)}`);
  }
  const monoReport = analyzeCsvText(monoRows.join("\n"), "monotonic.csv");
  assert.equal(
    monoReport.anomalies.filter((a) => a.kind === "shifted_column").length,
    0,
    "Monotonic curves with <3 direction reversals must not trigger affine shifted_column",
  );

  const oscRows = ["X,SpectraA,SpectraB"];
  const wave = [
    1.12, 3.45, 2.01, 5.89, 1.74, 4.33, 2.18, 6.42, 3.05, 5.11, 1.92, 4.78,
    2.66, 5.95, 1.54, 4.19, 2.87, 6.03,
  ];
  for (let i = 0; i < wave.length; i++) {
    const a = wave[i];
    const b = 1.25 * a + 0.5;
    oscRows.push(`${i},${a.toFixed(6)},${b.toFixed(6)}`);
  }
  const oscReport = analyzeCsvText(oscRows.join("\n"), "oscillating.csv");
  assert.ok(
    oscReport.anomalies.some((a) => a.kind === "shifted_column"),
    "Oscillating non-monotonic affine clones must still be caught",
  );

  const fitRows = ["X,Experimental,Model_Fit"];
  for (let i = 0; i < wave.length; i++) {
    const a = wave[i];
    const b = 1.25 * a + 0.5;
    fitRows.push(`${i},${a.toFixed(6)},${b.toFixed(6)}`);
  }
  const fitReport = analyzeCsvText(fitRows.join("\n"), "fit.csv");
  assert.equal(
    fitReport.anomalies.filter((a) => a.kind === "shifted_column").length,
    0,
    "Model/Fit header pairs must not trigger affine shifted_column",
  );

  const stackedLines = [];
  for (let p = 0; p < 5; p++) {
    stackedLines.push(`Assay Panel ${p + 1},,,,,,,`);
    stackedLines.push("Conc.,0,80,160,310,390,470,550");
    stackedLines.push(`0uM,${(0.08 + p * 0.002).toFixed(4)},${(0.081 + p * 0.001).toFixed(4)},${(0.085 - p * 0.001).toFixed(4)},${(0.091 + p * 0.003).toFixed(4)},${(0.092 - p * 0.002).toFixed(4)},${(0.094 + p * 0.001).toFixed(4)},${(0.096 - p * 0.001).toFixed(4)}`);
    stackedLines.push(`1uM,${(0.07 + p * 0.003).toFixed(4)},${(0.072 - p * 0.002).toFixed(4)},${(0.075 + p * 0.001).toFixed(4)},${(0.078 - p * 0.001).toFixed(4)},${(0.081 + p * 0.002).toFixed(4)},${(0.083 - p * 0.001).toFixed(4)},${(0.086 + p * 0.002).toFixed(4)}`);
    stackedLines.push(",,,,,,,");
  }
  const stackedReport = analyzeCsvText(stackedLines.join("\n"), "stacked.csv");
  assert.equal(
    stackedReport.anomalies.filter((a) => a.kind === "shifted_column").length,
    0,
    "Stacked horizontal time-axis header rows must not create vertical affine shifted_column FPs",
  );
});

test("xray-sheet: detects identical horizontal row series while skipping LLOQ/control rows", () => {
  const csv = [
    "Analyte,R1,R2,R3,R4,R5,R6,R7,R8,R9",
    "CCL4,-28.859,-6.558,23.176,-9.208,-33.735,-11.037,22.510,10.067,-14.321",
    "CCL5,-28.859,-6.558,23.176,-9.208,-33.735,-11.037,22.510,10.067,-14.321",
    "LLOQ,0.029,0.238,30.517,0.953,0.119,0.542,0.190,0.059,0.771",
    "Lowest quantifiable level,0.029,0.238,30.517,0.953,0.119,0.542,0.190,0.059,0.771",
  ].join("\n");
  const rep = analyzeCsvText(csv, "cytokines.csv");
  const hdups = rep.anomalies.filter((a) => a.kind === "duplicate_data_rows");
  assert.equal(hdups.length, 1);
  assert.match(hdups[0].title, /CCL4.*CCL5/);
});

test("clinical-tables: exact-rational T2 percentage check distinguishes impossible values from missing-data T1", () => {
  assert.equal(pctFitsAnySubDenominator(9, 33, "24.2"), false);
  assert.equal(pctFitsAnySubDenominator(44, 168, "27.9"), false);
  assert.equal(pctFitsAnySubDenominator(24, 78, "30.1"), false);
  assert.equal(pctFitsAnySubDenominator(15, 72, "20.9"), false);
  assert.equal(pctFitsAnySubDenominator(24, 78, "30.8"), true);
  assert.equal(pctFitsAnySubDenominator(24, 78, "32.0"), true);

  const tableText = [
    "=== TABLE 1: Outcomes ===",
    "Outcome | Placebo (n = 78) | BCG (n = 72)",
    "All respiratory infections, no. (%) | 24 (30.1) | 6 (8.3)",
    "Missingness compatible, no. (%) | 24 (32.0) | 15 (20.8)",
  ].join("\n");
  const tables = parseTablesFromText(tableText);
  const findings = scanTableCountPercentAndArmSums(tables);
  assert.equal(findings.length, 1);
  assert.match(findings[0].reported, /24 \(30\.1\)/);
});

test("clinical-tables: prose difference CI check catches sign-dropped SMD outside CI and skips mean +/- SD", () => {
  const txt = [
    "Oats improved LDL-C (standard mean difference, 0.57 [95% CI, -0.84 to -0.31]).",
    "Valid summary (standard mean difference, 0.28±0.06 [95% CI, 0.16-0.40]).",
    "Valid negative SMD (SMD, -0.57 [95% CI, -0.84 to -0.31]).",
  ].join(" ");
  const findings = scanProseRatioCiBounds(txt);
  assert.equal(findings.length, 1);
  assert.match(findings[0].excerpt, /0\.57/);
});

test("grim: exact parity GRIMMER and ambiguous acronym context guard", () => {
  assert.equal(checkGrimmerExact("3.20", "0.45", 5).possible, true);
  assert.equal(checkGrimmerExact("3.20", "0.62", 5).possible, false);
  assert.equal(checkGrimmerExact("3.20", "0.70", 5).possible, true);
  assert.equal(hasUnambiguousIntegerScaleCue("Brain MRS choline ratio M = 2.15"), false);
  assert.equal(hasUnambiguousIntegerScaleCue("Modified Rankin Scale mRS score M = 2.15"), true);
  assert.equal(hasUnambiguousIntegerScaleCue("Baseline NIHSS total M = 6.13, SD = 1.42, n = 15"), true);
  const scan = runGrimScan("Baseline NIHSS score showed M = 3.20, SD = 0.62, n = 5.");
  assert.ok(scan.some((f) => f.id.startsWith("grimmer-")));
});

test("anti-fp: four-question clean-room referee rubric enforces concrete evidence", async () => {
  const bad = validateRefereeRubric({
    controls: "no",
    contradicting: "<fill in>",
    labels: "checked",
    cleanRoom: "Recomputed from raw Table 1 in paper.pdf page 4.",
  });
  assert.equal(bad.passed, false);
  assert.deepEqual(bad.unsupported, ["controls", "contradicting", "labels"]);

  const good = validateRefereeRubric({
    controls: "Checked sibling clean columns B-E in MOESM4.xlsx (0 matches).",
    contradicting: "No rows dropped; all 120 rows verified via `node scripts/check.mjs`.",
    labels: 'Verified printed header "Placebo (n=78)" directly on PDF page 5.',
    cleanRoom: "Recomputed 24/78 = 30.77% from raw table counts in PMC7462457.xml.",
  });
  assert.equal(good.passed, true);

  const pfWarn = await runAntiFalsePositivePreflight(
    {
      lens: "Math / Tables",
      location: "Table 2, row 4",
      summary: "Printed percentage 24 (30.1%) disagrees with column denominator n = 78.",
      competingExplanationsTested: ["Checked missing-data denominators N' in [24, 78]; none yields 30.1%."],
      refereeRubric: { controls: "no", contradicting: "none", labels: "ok", cleanRoom: "yes" },
    },
    null,
    { skipNetwork: true },
  );
  assert.ok(pfWarn.warnings.some((w) => w.id === "referee-rubric"));

  const pfPass = await runAntiFalsePositivePreflight(
    {
      lens: "Math / Tables",
      location: "Table 2, row 4",
      summary: "Printed percentage 24 (30.1%) disagrees with column denominator n = 78.",
      competingExplanationsTested: ["Checked missing-data denominators N' in [24, 78]; none yields 30.1%."],
      refereeRubric: {
        controls: "Sibling row 6/72 = 8.3% matches exactly in Table 2.",
        contradicting: "Verified all 78 placebo subjects in CONSORT Fig 1; 0 excluded.",
        labels: 'Verified header "Placebo (N = 78)" on PDF page 6.',
        cleanRoom: "Recomputed 24/78 = 30.77% from raw counts in PMC7462457.xml.",
      },
    },
    null,
    { skipNetwork: true },
  );
  assert.ok(pfPass.passed.some((p) => p.id === "referee-rubric"));
});
