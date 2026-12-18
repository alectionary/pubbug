import test from "node:test";
import assert from "node:assert/strict";
import { require as tsRequire } from "./load-engine.mjs";

const {
  parseTablesFromText,
  scanPooledSdVarianceTables,
  scanSummaryTableChiSquare,
  scanTableCountPercentAndArmSums,
  scanProseRatioCiBounds,
  scanSummaryOrderingTables,
  scanClinicalAndMatrixTables,
} = tsRequire("../src/lib/forensics/clinical-tables.ts");

test("Peer sweep: dual SD/SEM guard suppresses pooled SEM rows while keeping truly impossible pooled dispersion", () => {
  const text = [
    "Table 1. Baseline characteristics",
    "Variable\tTotal (n = 44)\tGinger (n = 23)\tPlacebo (n = 21)",
    "Age, y\t45.22 ± 1.55\t45.45 ± 2.31\t45.0 ± 2.20",
    "Height, cm\t164.21 ± 1.71\t168.33 ± 2.06\t159.71 ± 2.07",
    "Energy, kcal\t2329.92 ± 61.15\t2447.52 ± 82.88\t2201.13 ± 73.17",
    "MET, h/d\t31.47 ± 0.60\t32.02 ± 4.10\t30.88 ± 1.07",
  ].join("\n");
  const hits = scanPooledSdVarianceTables(parseTablesFromText(text));
  assert.equal(hits.length, 1);
  assert.ok(hits[0].excerpt.includes("MET, h/d"));
});

test("Peer sweep: 2x2 summary-table chi-square catches significance-flipping mismatches and passes exact Pearson/Yates rows", () => {
  const text = [
    "Table 3. Demographic comparison",
    "Variable\tNAT-FM (n = 84)\tTAU (n = 85)\tχ²",
    "Cohabitating, n (%)\t38 (45.2)\t69 (81.2)\t1.84",
    "Labor assets, n (%)\t43 (51.2)\t40 (47.1)\t18.52",
    "Valid exact row, n (%)\t42 (50.0)\t43 (50.6)\t0.01",
    "Valid Yates row, n (%)\t27 (32.1)\t41 (48.2)\t3.91",
  ].join("\n");
  const hits = scanSummaryTableChiSquare(parseTablesFromText(text));
  assert.equal(hits.length, 2);
  assert.ok(hits.every((h) => h.severity === "CRITICAL"));
  assert.ok(hits[0].excerpt.includes("Cohabitating"));
  assert.ok(hits[1].excerpt.includes("Labor assets"));
});

test("Peer sweep: count-percent catches impossible denominator > column N and arm-sum mismatch while passing valid & missing-data rows", () => {
  const text = [
    "Table 1. Baseline counts",
    "Variable\tTotal (n = 44)\tArm A (n = 23)\tArm B (n = 21)",
    "RF positive, n (%)\t22 (50.0%)\t10 (43.5%)\t12 (57.1%)",
    "Impossible denom, n (%)\t22 (50.0%)\t12 (30.0%)\t10 (47.6%)",
    "Missingness higher pct, n (%)\t18 (45.0%)\t10 (50.0%)\t8 (44.4%)",
    "Smoker No\t41\t20\t20",
    "Alcohol No\t30\t16\t14",
  ].join("\n");
  const hits = scanTableCountPercentAndArmSums(parseTablesFromText(text));
  const cntHits = hits.filter((h) => h.id.startsWith("clin-cntpct-"));
  const sumHits = hits.filter((h) => h.id.startsWith("clin-armsum-"));
  assert.equal(cntHits.length, 1);
  assert.ok(cntHits[0].excerpt.includes("Impossible denom"));
  assert.equal(sumHits.length, 1);
  assert.ok(sumHits[0].excerpt.includes("Smoker No"));
});

test("Peer sweep: prose ratio-CI bounds catches dropped-decimal and out-of-interval prose CIs while passing valid prose CIs", () => {
  const text = [
    "Multivariable regression showed OR, 598 [95% CI, 0.491-0.727] for stroke.",
    "Higher education was protective (OR = 0.46, 95% CI: 0.63–0.85).",
    "Age remained consistent (aHR = 1.42, 95% CI: 1.18-1.71).",
  ].join(" ");
  const hits = scanProseRatioCiBounds(text);
  assert.equal(hits.length, 2);
  assert.ok(hits[0].reported.includes("598"));
  assert.ok(hits[1].reported.includes("0.46"));

  const combined = scanClinicalAndMatrixTables(text);
  assert.equal(
    combined.findings.filter((f) => f.id.startsWith("clin-prose-ci-")).length,
    2,
  );
});

test("Peer sweep: summary ordering catches median outside IQR/range and ignores valid median (IQR) and mean (SD) rows", () => {
  const text = [
    "Table 2. Continuous outcomes",
    "Variable\tIntervention\tControl",
    "Hospital stay, median (IQR)\t12.5 (4.0–8.0)\t6.0 (4.0–8.0)",
    "Age, mean (SD)\t55.0 (12.0–15.0)\t54.0 (11.0–14.0)",
  ].join("\n");
  const hits = scanSummaryOrderingTables(parseTablesFromText(text));
  assert.equal(hits.length, 1);
  assert.ok(hits[0].excerpt.includes("12.5 (4.0-8.0)"));
});
