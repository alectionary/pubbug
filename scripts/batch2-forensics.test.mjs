import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { analyzeCsvText } = require("../src/lib/forensics/xray-sheet.ts");
const { scanRegressionCi } = require("../src/lib/forensics/advanced.ts");
const { scanClinicalAndMatrixTables } = require("../src/lib/forensics/clinical-tables.ts");

test("shifted_column suppresses single-row ULOQ leverage false positives while keeping real affine locks", () => {
  const rows = ["Sample,AnalyteA,AnalyteB"];
  const aVals = [0.11, 0.03, 0.19, 0.07, 0.57, 0.28, 0.10, 0.35, 5.03, 0.03, 3.21, 0.17, 1.90, 1.74, 1.79, 0.29];
  const bVals = [0.80, 0.25, 0.20, 0.05, 1.82, 1.86, 3.23, 7.27, 10.03, 0.12, 15.62, 0.28, 3.23, 4.19, 3.09, 3.48];
  for (let i = 0; i < aVals.length; i++) {
    rows.push(`Pt-${i + 1},${aVals[i]},${bVals[i]}`);
  }
  // Unlabeled extreme upper-limit row (4x ratio, 4 orders of magnitude larger)
  rows.push(",7812.500008,31249.999998");
  const report = analyzeCsvText(rows.join("\n"), "olink_uloq_leverage.csv");
  const shifted = report.anomalies.filter((a) => a.kind === "shifted_column");
  assert.equal(shifted.length, 0);

  // Genuine affine-scaled noisy pair must still be detected
  const realRows = ["Idx,SeriesA,SeriesB"];
  const base = [12.4, 18.9, 14.1, 25.6, 19.3, 31.2, 22.8, 16.5, 29.4, 21.7, 15.2, 27.8, 20.1, 33.5, 17.9, 24.3];
  for (let i = 0; i < base.length; i++) {
    realRows.push(`${i + 1},${base[i].toFixed(4)},${(base[i] * 1.5625 - 4.25).toFixed(4)}`);
  }
  const realRep = analyzeCsvText(realRows.join("\n"), "real_affine.csv");
  assert.ok(realRep.anomalies.some((a) => a.kind === "shifted_column"));
});

test("normalized sibling columns are skipped while exact constant error bars remain CRITICAL", () => {
  const rows = ["TwoTheta,Intensity,Normalized intensity,Rate,Error"];
  const inten = [120, 154, 132, 298, 210, 415, 360, 190, 512, 275, 188, 341, 229, 460, 310, 175];
  const maxI = Math.max(...inten);
  const rates = [110.2, 145.6, 128.4, 162.8, 139.0, 154.4, 171.2, 148.8, 166.4, 152.0, 141.6, 158.2, 163.4, 149.8, 155.6, 160.2];
  for (let i = 0; i < inten.length; i++) {
    const norm = (inten[i] / maxI).toFixed(6);
    const err = (rates[i] * 0.05).toFixed(6);
    rows.push(`${(5 + i * 0.02).toFixed(2)},${inten[i]},${norm},${rates[i]},${err}`);
  }
  const report = analyzeCsvText(rows.join("\n"), "pxrd_and_errorbars.csv");
  const normFps = report.anomalies.filter(
    (a) =>
      (a.kind === "shifted_column" || a.kind === "constant_ratio") &&
      a.location.includes("B:B") &&
      a.location.includes("C:C"),
  );
  assert.equal(normFps.length, 0);
  const errHits = report.anomalies.filter(
    (a) => a.kind === "constant_ratio" && a.location.includes("D:D") && a.location.includes("E:E"),
  );
  assert.equal(errHits.length, 1);
  assert.equal(errHits[0].severity, "CRITICAL");
});

test("simplex_mixture flags convex 3-donor linear mixing and ignores independent profiles", () => {
  const basis1 = [23.7, 136.2, 83.7, 0.81, 412.5, 19.4, 65.2, 11.8, 240.1, 8.9, 53.6, 102.4, 34.7, 17.5];
  const basis2 = [26.7, 321.9, 476.4, 0.71, 145.0, 88.2, 22.1, 49.3, 62.5, 31.4, 140.8, 28.9, 91.2, 64.1];
  const basis3 = [58.9, 175.2, 359.1, 3.20, 690.3, 12.6, 154.7, 8.4, 510.2, 5.2, 19.3, 215.6, 14.8, 9.7];
  const weights = [
    [0.37, 0.34, 0.29],
    [0.25, 0.22, 0.53],
    [0.10, 0.20, 0.70],
    [0.05, 0.40, 0.55],
    [0.04, 0.60, 0.36],
    [0.02, 0.83, 0.15],
    [0.21, 0.77, 0.02],
    [0.46, 0.52, 0.02],
    [0.67, 0.32, 0.01],
    [0.86, 0.14, 0.00],
  ];
  const header = ["Sample", ...basis1.map((_, j) => `Cytokine_${j + 1}`)].join(",");
  const mixRows = [header];
  for (let i = 0; i < weights.length; i++) {
    const [w1, w2, w3] = weights[i];
    const vals = basis1.map((_, j) => {
      const noise = 1 + 0.02 * Math.sin(i * 3.1 + j * 1.7);
      return ((w1 * basis1[j] + w2 * basis2[j] + w3 * basis3[j]) * noise).toFixed(4);
    });
    mixRows.push(`Healthy Donor-${i + 1},${vals.join(",")}`);
  }
  mixRows.push(`Healthy Donor-11,${basis1.join(",")}`);
  mixRows.push(`Healthy Donor-12,${basis2.join(",")}`);
  mixRows.push(`Healthy Donor-13,${basis3.join(",")}`);

  const mixReport = analyzeCsvText(mixRows.join("\n"), "mixed_donors.csv");
  const mixHits = mixReport.anomalies.filter((a) => a.kind === "simplex_mixture");
  assert.equal(mixHits.length, 1);
  assert.equal(mixHits[0].severity, "CRITICAL");

  // Independent negative control with diverse orthogonal-ish vectors
  const indRows = [header];
  for (let i = 0; i < 13; i++) {
    const vals = basis1.map((_, j) => {
      const v = 5 + ((i * 37 + j * 53 + i * j * 11) % 97) * (1 + (j % 4) * 3.7);
      return (v + 0.137 * ((i + 1) * (j + 2))).toFixed(4);
    });
    indRows.push(`Patient-${i + 1},${vals.join(",")}`);
  }
  const indReport = analyzeCsvText(indRows.join("\n"), "independent_patients.csv");
  assert.equal(indReport.anomalies.filter((a) => a.kind === "simplex_mixture").length, 0);
});

test("constant_group_sd and exact_sum_modulus detect standardized synthetic blocks without false positives", () => {
  // Standardized 4-replicate control blocks with exact popSD = 0.0600
  const sdCsv = [
    "Protein,C1,C2,C3,C4,K1,K2",
    "P1,1.0939,1.0073,0.9635,0.9352,0.8812,0.9124",
    "P2,0.9298,0.9792,0.9961,1.0950,0.9411,1.0123",
    "P3,1.0500,0.9024,1.0487,0.9990,0.6576,0.6901",
    "P4,0.8988,1.0121,1.0489,1.0402,1.0429,1.0359",
  ].join("\n");
  const sdRep = analyzeCsvText(sdCsv, "const_sd.csv");
  assert.equal(sdRep.anomalies.filter((a) => a.kind === "constant_group_sd").length, 1);

  // 8-replicate KO sums landing on exact 0.1 multiples
  const sumCsv = [
    "Protein,C1,C2,C3,C4,C5,C6,C7,K1,K2,K3,K4,K5,K6,K7,K8",
    "S1,0.9641,0.9954,1.0446,1.0000,0.9227,1.0423,0.9588,1.0361,1.0064,1.1037,0.9867,0.9203,0.9810,0.9399,1.0258",
    "S2,0.9472,1.0776,0.9544,0.9788,1.0387,0.9308,1.0078,0.9517,1.0439,1.0020,1.0576,1.1434,1.1110,0.9650,0.9254",
    "S3,0.8268,1.0245,1.0286,1.1571,0.8470,0.9424,1.1429,0.9318,0.9580,1.1358,0.9965,1.1307,1.2027,1.0053,0.9392",
    "S4,0.9995,1.0060,0.9355,0.9982,1.0024,0.9332,1.1104,1.0060,0.9345,1.0239,1.0360,1.0671,1.0653,0.9205,0.9467",
    "S5,0.9246,1.0305,0.9370,1.0380,1.0593,0.9458,1.0481,0.9657,0.9611,0.9381,1.0216,1.0773,0.9365,1.0668,1.0330",
    "S6,1.0441,1.1043,0.9843,0.9558,0.9482,0.9524,0.9937,0.8884,0.8383,0.8671,0.7920,0.6805,0.8068,0.7106,0.8162",
  ].join("\n");
  const sumRep = analyzeCsvText(sumCsv, "exact_sum.csv");
  assert.equal(sumRep.anomalies.filter((a) => a.kind === "exact_sum_modulus").length, 1);

  // Clean negative control: varying SDs and non-constrained sums
  const cleanCsv = [
    "Protein,C1,C2,C3,C4,C5,C6,C7,K1,K2,K3,K4,K5,K6,K7,K8",
    "N1,0.8761,0.9941,1.1299,0.9123,1.0412,0.8921,1.0715,0.7395,0.4418,0.4660,0.5214,0.6132,0.4891,0.5517,0.4932",
    "N2,1.0096,0.9852,1.0052,0.9711,1.0324,0.9944,1.0112,0.4709,0.4764,0.3377,0.4125,0.3911,0.4482,0.3719,0.4226",
    "N3,1.0655,0.9557,0.9788,0.8914,1.1422,0.9311,1.0355,0.5937,0.5550,0.2572,0.4819,0.5123,0.3944,0.4671,0.5188",
    "N4,1.1272,0.9734,0.8995,1.0411,0.9182,1.0871,0.9533,0.4514,0.4393,0.3117,0.3881,0.4215,0.3672,0.4098,0.3711",
  ].join("\n");
  const cleanRep = analyzeCsvText(cleanCsv, "clean_blots.csv");
  assert.equal(cleanRep.anomalies.filter((a) => a.kind === "constant_group_sd").length, 0);
  assert.equal(cleanRep.anomalies.filter((a) => a.kind === "exact_sum_modulus").length, 0);
});

test("scanRegressionCi catches comma-separated spelled-out log-asymmetric relative risk CIs and ignores symmetric ones", () => {
  const text =
    "Subgroup A showed lower risk (relative risk 0.416, 95% CI 0.152-0.637, P = 0.001), whereas secondary outcome was earlier extubation (relative risk 1.27, 95% CI 1.01-1.60, P = 0.040).";
  const hits = scanRegressionCi(text);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].severity, "HIGH");
  assert.match(hits[0].explanation, /Altman-Bland CI width implies p/);
});

test("scanClinicalAndMatrixTables flags F1 == Accuracy above harmonic bound and Kappa > Accuracy while skipping SD tables", () => {
  const text = [
    "Table 7 Model evaluation (10CV)",
    "Model\tAccuracy\tRecall\tF1 Index\tKappa\tPrecision",
    "LR\t0.719\t0.674\t0.719\t0.357\t0.615",
    "RF\t0.577\t0.505\t0.577\t0.017\t0.386",
    "Good\t0.981\t0.984\t0.980\t0.962\t0.977",
    "",
    "Table 8 Comparison",
    "Model\tAccuracy\tRecall\tF1 Index\tKappa\tPrecision",
    "BadKappa\t0.967\t0.941\t0.970\t0.972\t1.000",
    "",
    "Table 12 Standard deviation test",
    "Model\tAccuracy\tRecall\tF1 Index\tKappa\tPrecision",
    "LR\t0.052\t0.070\t0.071\t0.143\t0.363",
    "NB\t0.060\t0.069\t0.071\t0.137\t0.525",
  ].join("\n");
  const { findings } = scanClinicalAndMatrixTables(text);
  const f1Hits = findings.filter((f) => f.label.includes("F1 equals Accuracy"));
  const kappaHits = findings.filter((f) => f.label.includes("kappa exceeds Accuracy"));
  assert.equal(f1Hits.length, 2);
  assert.equal(kappaHits.length, 1);
  assert.equal(findings.length, 3);
});
