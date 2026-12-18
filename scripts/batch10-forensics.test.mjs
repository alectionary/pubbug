import test from "node:test";
import assert from "node:assert/strict";
import { require as tsRequire } from "./load-engine.mjs";

const { analyzeCsvText } = tsRequire("../src/lib/forensics/xray-sheet.ts");
const {
  parseTablesFromText,
  scanTablePointOutsideCi,
  scanWbcDifferentialSums,
  scanPrePostTriangleInequality,
  scanClinicalAndMatrixTables,
} = tsRequire("../src/lib/forensics/clinical-tables.ts");

test("Batch 10: BET P/P0, laser P(W/cm2), channel length(um), and dGOOH sweep axes do not false-flag cloned_column", () => {
  const csv = [
    "Relative pressure (P/P0),Uptake_A,Relative pressure (P/P0),Uptake_B,P(W/cm2),UCQY_A,P(W/cm2),UCQY_B,channel length(um),R_Ag,channel length(um),R_Cu,dGOOH,Y1,dGOOH,Y2",
    "0.05,12.1,0.05,18.4,10,0.41,10,0.62,2,110,2,95,3.2,0.5,3.2,0.8",
    "0.15,24.3,0.15,31.9,20,0.85,20,1.21,4,142,4,121,3.5,0.6,3.5,0.9",
    "0.30,36.8,0.30,45.2,40,1.42,40,2.04,6,178,6,149,3.8,0.7,3.8,1.0",
    "0.50,49.2,0.50,58.7,80,2.18,80,3.15,8,215,8,176,4.1,0.8,4.1,1.1",
    "0.70,63.5,0.70,74.1,160,3.05,160,4.38,10,251,10,204,4.4,0.9,4.4,1.2",
    "0.85,81.4,0.85,92.6,320,3.92,320,5.61,12,289,12,233,4.7,1.0,4.7,1.3",
    "0.95,104.2,0.95,119.3,640,4.75,640,6.82,14,327,14,262,5.0,1.1,5.0,1.4",
  ].join("\n");
  const report = analyzeCsvText(csv, "axes.csv");
  assert.equal(
    report.anomalies.filter((a) => a.kind === "cloned_column").length,
    0,
  );
});

test("Batch 10: stacked sub-row 95% CI detector catches estimate outside stacked interval and ignores valid rows", () => {
  const text = [
    "Table 2. Serum BDNF changes after intervention",
    "Time of measure\tProbiotic (n = 28)\tPrebiotic (n = 25)\tPlacebo (n = 25)\tP-value",
    "∆BDNF (ng/mL)\t0.095\t-0.056\t0.009\t< 0.001",
    "\t(0.056-0.134)\t(-0.096- -0.010)\t(-0.047- -0.039)\tPartial eta 0.262",
  ].join("\n");
  const hits = scanTablePointOutsideCi(parseTablesFromText(text));
  assert.equal(hits.length, 1);
  assert.ok(hits[0].excerpt.includes("0.009"));
  assert.ok(hits[0].computed.includes("-0.047"));
});

test("Batch 10: WBC differential sum catches Eosinpophils typo and skips Visit and Normal range columns", () => {
  const text = [
    "Table 3. Safety hematology parameters",
    "Lab parameter (Units)\tVisit\tPlacebo\tActive\tNormal range",
    "Lymphocytes (%)\tBaseline\t30 ± 0.06\t31 ± 0.06\t25 to 40",
    "Monocytes (%)\tBaseline\t0.0 ± 0.01\t0.0 ± 0.02\t0 to 10",
    "Neutrophils (%)\tBaseline\t60 ± 0.05\t60 ± 0.06\t40 to 75",
    "Basophils (%)\tBaseline\t0.0 ± 0.00\t0.0 ± 0.00\t0 to 1",
    "Eosinpophils (%)\tBaseline\t0.0 ± 0.01\t0.0 ± 0.01\t0 to 7",
  ].join("\n");
  const hits = scanWbcDifferentialSums(parseTablesFromText(text));
  assert.equal(hits.length, 2);
  assert.ok(hits[0].excerpt.includes("Placebo"));
  assert.ok(hits[1].excerpt.includes("Active"));
});

test("Batch 10: pre-post triangle inequality catches multi-arm +/- sub-header blocks and passes valid rows", () => {
  const text = [
    "Table 2. Changes in cardiometabolic markers",
    "Marker\tAnthocyanins (n = 80)\t\t\tPlacebo (n = 80)\t\t\tP",
    "\tBaseline\t12 Weeks\tChange\tBaseline\t12 Weeks\tChange\t",
    "HbA1c (%)\t6.13 ± 0.59\t5.84 ± 0.49\t-0.29 ± 0.35\t5.96 ± 0.61\t5.80 ± 0.61\t-0.16 ± 0.24\t0.005",
    "LDL-c/HDL-c\t1.33 ± 1.07\t1.71 ± 1.57\t0.18 ± 0.67\t1.34 ± 1.24\t1.70 ± 1.96\t0.24 ± 0.53\t0.537",
  ].join("\n");
  const hits = scanPrePostTriangleInequality(parseTablesFromText(text));
  assert.equal(hits.length, 1);
  assert.ok(hits[0].excerpt.includes("LDL-c/HDL-c"));
  assert.ok(hits[0].computed.includes("0.72"));

  const combined = scanClinicalAndMatrixTables(text);
  assert.ok(combined.findings.some((f) => f.id.startsWith("clin-tri-col-")));
});

test("Batch 10: exact divisibility-by-3 detector flags uniform factor-of-3 literal sheets and passes clean sheets", () => {
  const badRows = ["Sample,T0,T24,T48,T72"];
  for (let i = 1; i <= 6; i++) {
    const a = ((123457 + i * 713) * 3) / 1e6;
    const b = ((211112 + i * 521) * 3) / 1e6;
    const c = ((317203 + i * 419) * 3) / 1e6;
    const d = ((405113 + i * 617) * 3) / 1e6;
    badRows.push(`S${i},${a.toFixed(6)},${b.toFixed(6)},${c.toFixed(6)},${d.toFixed(6)}`);
  }
  const badRep = analyzeCsvText(badRows.join("\n"), "div3.csv");
  const badHits = badRep.anomalies.filter((a) => a.kind === "exact_divisor_pattern");
  assert.equal(badHits.length, 1);
  assert.ok(badHits[0].title.includes("24/24"));

  const cleanRows = ["Sample,T0,T24,T48,T72"];
  for (let i = 1; i <= 6; i++) {
    const a = (123457 + i * 713) / 1e6;
    const b = (211112 + i * 521) / 1e6;
    const c = (317203 + i * 418) / 1e6;
    const d = (405115 + i * 619) / 1e6;
    cleanRows.push(`S${i},${a.toFixed(6)},${b.toFixed(6)},${c.toFixed(6)},${d.toFixed(6)}`);
  }
  const cleanRep = analyzeCsvText(cleanRows.join("\n"), "clean.csv");
  assert.equal(
    cleanRep.anomalies.filter((a) => a.kind === "exact_divisor_pattern").length,
    0,
  );
});

test("Batch 10: recursive row-wise constant multiplier drag detector catches 1500/7 drag and skips normal growth", () => {
  const k = 1500 / 7;
  const bases = [14167.1, 3558.2, 1346.7, 2992.1, 32950.3, 15159.0, 8203.8, 17911.9];
  const dragCsv = [
    "Day,H1,H2,H3,H4,H5,H6,H7,H8",
    `1,${bases.map((v) => v.toFixed(2)).join(",")}`,
    `2,${bases.map((v) => (v * k).toFixed(2)).join(",")}`,
    `3,${bases.map((v) => (v * k * k).toFixed(2)).join(",")}`,
    `4,${bases.map((v) => (v * 1.4).toFixed(2)).join(",")}`,
  ].join("\n");
  const dragRep = analyzeCsvText(dragCsv, "drag.csv");
  const dragHits = dragRep.anomalies.filter((a) => a.kind === "recursive_row_drag");
  assert.equal(dragHits.length, 1);
  assert.ok(dragHits[0].title.includes("214.2857"));

  const cleanCsv = [
    "Day,H1,H2,H3,H4,H5,H6,H7,H8",
    `1,${bases.map((v) => v.toFixed(2)).join(",")}`,
    `2,${bases.map((v, i) => (v * (10 + i * 3)).toFixed(2)).join(",")}`,
    `3,${bases.map((v, i) => (v * (25 + i * 7)).toFixed(2)).join(",")}`,
  ].join("\n");
  const cleanRep = analyzeCsvText(cleanCsv, "normal.csv");
  assert.equal(
    cleanRep.anomalies.filter((a) => a.kind === "recursive_row_drag").length,
    0,
  );
});
