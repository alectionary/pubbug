import test from "node:test";
import assert from "node:assert/strict";
import { require as tsRequire } from "./load-engine.mjs";

const { analyzeCsvText } = tsRequire("../src/lib/forensics/xray-sheet.ts");
const { runLogicChecks } = tsRequire("../src/lib/forensics/logic-checks.ts");
const {
  parseTablesFromText,
  scanAnovaMeanSquareTables,
  scanNegativeRSquaredTables,
  scanWbcDifferentialSums,
  scanPooledSdVarianceTables,
  scanClinicalAndMatrixTables,
} = tsRequire("../src/lib/forensics/clinical-tables.ts");

test("Batch 9: Arrhenius 1000/T and Temp. (C) axis guard suppresses axis clones", () => {
  const csv = [
    "1000/T (K-1),Conductivity_A,1000/T (K-1),Conductivity_B,Temp. (°C),Temp. (°C)",
    "2.114,0.121,2.114,0.198,200,200",
    "2.207,0.109,2.207,0.175,180,180",
    "2.309,0.095,2.309,0.152,160,160",
    "2.421,0.081,2.421,0.131,140,140",
    "2.544,0.068,2.544,0.112,120,120",
    "2.681,0.054,2.681,0.094,100,100",
    "2.833,0.041,2.833,0.077,80,80",
  ].join("\n");
  const report = analyzeCsvText(csv, "arrhenius.csv");
  const clones = report.anomalies.filter((a) => a.kind === "cloned_column");
  assert.equal(clones.length, 0);
});

test("Batch 9: underscore Test_Time(s) axis guard suppresses shared time axes while keeping replicate clones", () => {
  const csv = [
    "Test_Time(s),Capacity_Cell1,Test_Time(s),Capacity_Cell2",
    "10,156.534,10,156.534",
    "20,152.670,20,152.670",
    "30,149.112,30,149.112",
    "40,145.889,40,145.889",
    "50,142.304,50,142.304",
    "60,139.771,60,139.771",
    "70,136.445,70,136.445",
  ].join("\n");
  const report = analyzeCsvText(csv, "cycler.csv");
  const clones = report.anomalies.filter((a) => a.kind === "cloned_column");
  assert.equal(clones.length, 1);
  assert.ok(clones[0].title.includes("Capacity_Cell1"));
  assert.ok(!clones[0].title.includes("Test_Time"));
});

test("Batch 9: genomic Start/End fixed-window guard suppresses peak intervals but catches real shifted columns", () => {
  const genomicCsv = [
    "Chr,Start,End,Signal",
    "chr1,10000000,10000512,4.21",
    "chr1,25400000,25400890,6.83",
    "chr1,41850000,41850640,3.19",
    "chr2,12300000,12300755,8.44",
    "chr2,55900000,55900610,5.02",
    "chr3,88100000,88100820,7.61",
    "chr4,99200000,99200690,2.95",
  ].join("\n");
  const genomicRep = analyzeCsvText(genomicCsv, "peaks.csv");
  assert.equal(
    genomicRep.anomalies.filter((a) => a.kind === "shifted_column").length,
    0,
  );

  const realShiftCsv = [
    "Sample,Control_Intensity,Treated_Intensity",
    "S1,10.42,15.42",
    "S2,18.77,23.77",
    "S3,14.13,19.13",
    "S4,22.95,27.95",
    "S5,11.68,16.68",
    "S6,16.51,21.51",
    "S7,19.84,24.84",
  ].join("\n");
  const realShiftRep = analyzeCsvText(realShiftCsv, "shifted.csv");
  assert.equal(
    realShiftRep.anomalies.filter((a) => a.kind === "shifted_column").length,
    1,
  );
});

test("Batch 9: duplicate_numeric_row skips same-metric cross-table reprints while keeping distinct row labels", () => {
  const reprintText = [
    "Table 3. Clearance by modality",
    "Metric\tCVVH\tCVVHD\tCVVHDF\tP",
    "Estimated clearance ( K E ), ml/kg/hour, median (IQR)\t26.2 [23.0-36.2]\t21.9 [19.6-27.4]\t16.1 [12.8-19.3]\t<0.001",
    "",
    "Table 4. Secondary clearance outcomes",
    "Metric\tCVVH\tCVVHD\tCVVHDF\tP",
    "Estimated clearance KE, ml/kg/h, median (IQR)\t26.2 [23.0-36.2]\t21.9 [19.6-27.4]\t16.1 [12.8-19.3]\t<0.001",
    "REL\t0.615\t0.650\t0.503\t0.615",
    "LR\t0.615\t0.650\t0.503\t0.615",
  ].join("\n");
  const hits = runLogicChecks(reprintText).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(hits.length, 1);
  assert.ok(hits[0].excerpt.includes("REL"));
  assert.ok(hits[0].excerpt.includes("LR"));
});

test("Batch 9: ANOVA SS / df != MS detector flags 10x MS mismatch and skips exact rows", () => {
  const text = [
    "Table 2. One-way ANCOVA summary",
    "Outcome\tSum of Squares\tdf\tMean Square\tF\tp",
    "STAI\t5802.310\t2\t2901.155\t18.16\t<0.001",
    "BRCS\t10.552\t2\t52.760\t6.40\t0.002",
    "PHQ-9\t328.400\t2\t164.200\t5.12\t0.006",
  ].join("\n");
  const hits = scanAnovaMeanSquareTables(parseTablesFromText(text));
  assert.equal(hits.length, 1);
  assert.ok(hits[0].excerpt.includes("BRCS"));
  assert.ok(hits[0].computed.includes("5.276"));
});

test("Batch 9: negative r^2 detector flags unadjusted negative r^2 and excludes Adjusted/Delta R^2", () => {
  const badText = [
    "Table 2. Bivariate associations with travel time",
    "Variable\tStatistic\tp-value",
    "Age\tr2 = -0.18\t0.02",
    "Distance\tr2 = -0.43\t<0.001",
    "Income\tr2 = 0.21\t0.01",
  ].join("\n");
  const badHits = scanNegativeRSquaredTables(parseTablesFromText(badText));
  assert.equal(badHits.length, 1);
  assert.ok(badHits[0].reported.includes("2 negative"));

  const cleanText = [
    "Table 3. Hierarchical regression Adjusted R2",
    "Model\tAdjusted R2\tp-value",
    "Step 1\tr2 = -0.04\t0.41",
    "Delta R2\tr2 = -0.02\t0.55",
  ].join("\n");
  assert.equal(scanNegativeRSquaredTables(parseTablesFromText(cleanText)).length, 0);
});

test("Batch 9: 5-part WBC differential sum detector flags <94% sums and passes 100% panels", () => {
  const badText = [
    "Table 7. Hematological safety parameters",
    "Parameter\tCurcumin Pre\tCurcumin Post\tControl Pre",
    "Neutrophils (%)\t53.40\t54.10\t62.00",
    "Lymphocytes (%)\t26.18\t26.22\t30.00",
    "Eosinophils (%)\t2.10\t2.15\t3.00",
    "Monocytes (%)\t3.10\t3.05\t4.50",
    "Basophils (%)\t0.00\t0.00\t0.50",
  ].join("\n");
  const hits = scanWbcDifferentialSums(parseTablesFromText(badText));
  assert.equal(hits.length, 2);
  assert.ok(hits[0].reported.includes("84.78%"));
  assert.ok(hits[1].reported.includes("85.52%"));
});

test("Batch 9: pooled-SD variance identity detector flags impossible pooled SD and passes exact rows", () => {
  const text = [
    "Table 1. Baseline participant characteristics",
    "Variable\tAll (n = 23)\tPPT (n = 11)\tMED (n = 12)",
    "Age (years)\t53.5 ± 8.7\t52.6 ± 8.7\t54.3 ± 9.0",
    "Cholesterol (mg/dL)\t194.2 ± 87.2\t197.4 ± 43.4\t191.2 ± 42.3",
    "HDL (mg/dL)\t43.4 ± 20.1\t42.2 ± 9.2\t44.5 ± 8.6",
  ].join("\n");
  const hits = scanPooledSdVarianceTables(parseTablesFromText(text));
  assert.equal(hits.length, 2);
  assert.ok(hits[0].excerpt.includes("Cholesterol"));
  assert.ok(hits[1].excerpt.includes("HDL"));

  const combined = scanClinicalAndMatrixTables(text);
  assert.ok(combined.findings.some((f) => f.id.startsWith("pooled-sd-")));
});

test("Batch 9: fuel-cell Joule-law P = I*V detector flags +5% inflated triplet and passes clean unit-scaled sibling", () => {
  const lines = [
    "Current density (A/cm2),Cell voltage (V),Power density (W/cm2),Current density (mA/cm2),Voltage (V),Power density (mW/cm2)",
  ];
  for (let k = 1; k <= 14; k++) {
    const iA = 0.1 * k;
    const v = 0.95 - 0.03 * k;
    const pBad = iA * v * 1.05;
    const iMa = iA * 1000;
    const pCleanMw = iA * v * 1000;
    lines.push(
      `${iA.toFixed(3)},${v.toFixed(4)},${pBad.toFixed(5)},${iMa.toFixed(1)},${v.toFixed(4)},${pCleanMw.toFixed(3)}`,
    );
  }
  const report = analyzeCsvText(lines.join("\n"), "fuel_cell.csv");
  const jouleHits = report.anomalies.filter((a) => a.kind === "joule_power_mismatch");
  assert.equal(jouleHits.length, 1);
  assert.equal(jouleHits[0].location, "fuel_cell!A:C");
  assert.ok(jouleHits[0].title.includes("1.0500"));
});
