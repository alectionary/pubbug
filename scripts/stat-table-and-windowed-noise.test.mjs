import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const {
  auditRegressionTable,
  pFromChi2,
  pFromF,
  pFromT,
  pFromZ,
  parseStatCell,
} = require("../src/lib/forensics/stat-table.ts");
const {
  clusterDuplicateGroups,
  scanWindowedScaledNoise,
} = require("../src/lib/forensics/windowed-noise.ts");
const { runDeterministicAudit } = require("../src/lib/forensics/audit.ts");
const { compareSpectraCurves, sweepSpectraPairs } = require(
  "../src/lib/forensics/spectra.ts",
);

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967295;
  };
}

test("stat-table exact distribution p-values match reference benchmarks", () => {
  // Student's t
  assert.ok(Math.abs(pFromT(1.96, 10000) - 0.05) < 5e-4);
  assert.ok(Math.abs(pFromT(2.58, 859) - 0.01004) < 5e-4);
  assert.ok(Math.abs(pFromT(2.11, 1208) - 0.03506) < 5e-4);
  assert.ok(Math.abs(pFromT(2.228139, 10) - 0.05) < 1e-5);
  assert.equal(pFromT(0, 100), 1);

  // Chi-square, F, and Z
  assert.ok(Math.abs(pFromChi2(3.841459, 1) - 0.05) < 1e-5);
  assert.ok(Math.abs(pFromChi2(56.8393, 4) - 1.335e-11) < 1e-12);
  assert.ok(Math.abs(pFromF(4.0, 2, 30) - 0.0288) < 5e-4);
  assert.ok(Math.abs(pFromZ(1.959964) - 0.05) < 1e-5);
});

test("parseStatCell normalizes Unicode minus, middots, and trailing stars", () => {
  assert.deepEqual(parseStatCell("−3.25**"), {
    raw: "−3.25**",
    value: -3.25,
    stars: 2,
    decimals: 2,
  });
  assert.deepEqual(parseStatCell("1.05*"), {
    raw: "1.05*",
    value: 1.05,
    stars: 1,
    decimals: 2,
  });
  assert.equal(parseStatCell("Reference"), null);
});

test("auditRegressionTable catches Wang-2020-style opposite signs, star flips, and p-values pasted into t", () => {
  // Modeled on Wang et al. (2020, Brain, Behavior, and Immunity, Table 4)
  const rows = [
    // Clean baseline rows establishing SE_Anxiety/SE_Stress ≈ 1.58 and SE_Depression/SE_Stress ≈ 1.30
    { rowLabel: "Cover mouth Always", outcome: "Stress", df: 1208, bRaw: "0.02", tRaw: "0.19" },
    { rowLabel: "Cover mouth Always", outcome: "Anxiety", df: 1208, bRaw: "−0.19", tRaw: "−1.15" },
    { rowLabel: "Cover mouth Always", outcome: "Depression", df: 1208, bRaw: "−0.09", tRaw: "−0.64" },
    { rowLabel: "Wash soap Always", outcome: "Stress", df: 1208, bRaw: "−0.34", tRaw: "−2.64**" },
    { rowLabel: "Wash soap Always", outcome: "Anxiety", df: 1208, bRaw: "−0.54", tRaw: "−2.63**" },
    { rowLabel: "Wash soap Always", outcome: "Depression", df: 1208, bRaw: "−0.39", tRaw: "−2.37*" },
    { rowLabel: "Wash cough Always", outcome: "Stress", df: 1208, bRaw: "−0.31", tRaw: "−3.42***" },
    { rowLabel: "Wash cough Always", outcome: "Anxiety", df: 1208, bRaw: "−0.63", tRaw: "−4.43***" },
    { rowLabel: "Wash cough Always", outcome: "Depression", df: 1208, bRaw: "−0.38", tRaw: "−3.32***" },
    { rowLabel: "Mask Always (S1)", outcome: "Stress", df: 1208, bRaw: "−0.21", tRaw: "−1.78" },
    { rowLabel: "Mask Always (S1)", outcome: "Anxiety", df: 1208, bRaw: "−0.43", tRaw: "−2.28*" },
    { rowLabel: "Mask Always (S1)", outcome: "Depression", df: 1208, bRaw: "−0.37", tRaw: "−2.44*" },
    // Survey 2 mask rows with opposite-sign B (1.05*, 0.85*) vs negative t, plus knife-edge t=-2.58*
    { rowLabel: "Mask Always (S2)", outcome: "Depression", df: 859, bRaw: "1.05*", tRaw: "−3.25**" },
    { rowLabel: "Mask Most (S2)", outcome: "Depression", df: 859, bRaw: "0.85*", tRaw: "−2.58*" },
    // Cautious alpha=0.05 miss (t=-2.11, p=0.035, no star)
    { rowLabel: "Wash cough Most", outcome: "Depression", df: 1208, bRaw: "−0.26", tRaw: "−2.11" },
    // Hours-at-home rows: impossible stars on small positive t AND implied SE outliers matching p-values
    { rowLabel: "Home [0-10]", outcome: "Stress", df: 1208, bRaw: "−0.16", tRaw: "−1.33" },
    { rowLabel: "Home [0-10]", outcome: "Anxiety", df: 1208, bRaw: "−0.15", tRaw: "0.43*" },
    { rowLabel: "Home [0-10]", outcome: "Depression", df: 1208, bRaw: "−0.21", tRaw: "0.16*" },
    { rowLabel: "Home (10-20]", outcome: "Stress", df: 1208, bRaw: "−0.03", tRaw: "−0.46" },
    { rowLabel: "Home (10-20]", outcome: "Depression", df: 1208, bRaw: "−0.08", tRaw: "0.33*" },
  ];

  const report = auditRegressionTable(rows, { referenceOutcome: "Stress" });

  assert.equal(report.signMismatches, 5);
  assert.equal(report.overstatedStars, 3);
  assert.equal(report.understatedStars, 1);
  assert.equal(report.alphaDecisionFlips, 4);

  // Knife-edge t = -2.58* at df = 859 (p = 0.01004) must NOT trigger a false star error
  const knifeEdge = report.findings.find(
    (f) => f.rowLabel === "Mask Most (S2)" && (f.kind === "overstated_star" || f.kind === "understated_star"),
  );
  assert.equal(knifeEdge, undefined);

  // Cautious alpha flip caught on t = -2.11
  const cautious = report.findings.find(
    (f) => f.rowLabel === "Wash cough Most" && f.kind === "understated_star",
  );
  assert.ok(cautious);
  assert.equal(cautious.alphaDecisionFlip, true);

  // Implied SE outliers caught on Home [0-10] Anxiety/Depression & Home (10-20] Depression, matching predicted p-values
  const seHits = report.findings.filter((f) => f.kind === "se_ratio_outlier");
  assert.equal(seHits.length, 3);
  assert.ok(seHits.every((h) => h.matchesPredictedPValue === true));
});

test("scanWindowedScaledNoise detects scaled localized shared noise + smooth curve and ignores independent noise", () => {
  const rng = makeRng(4242);
  const n = 450;
  const x = Array.from({ length: n }, (_, i) => 1000 + i * 2.5);
  const a = Array.from({ length: n }, (_, i) => 500 + 80 * Math.sin(i / 45) + (rng() - 0.5) * 40);
  const b = Array.from({ length: n }, (_, i) => 420 + 60 * Math.cos(i / 50) + (rng() - 0.5) * 40);

  // Inject Wang-2021-style scaled shared noise + smooth quadratic offset over indices 120..300 (k = 0.7416)
  for (let i = 120; i <= 300; i++) {
    const smooth = 120 + 0.15 * (i - 120) - 0.0004 * (i - 120) ** 2;
    b[i] = 0.7416 * a[i] + smooth;
  }

  const hits = scanWindowedScaledNoise(a, b, { xValues: x, windowSize: 50, stepSize: 25 });
  assert.equal(hits.length, 1);
  const seg = hits[0];
  assert.ok(Math.abs(seg.scaleFactor - 0.7416) < 0.002);
  assert.ok(seg.withinTolFraction > 0.9);
  assert.ok(seg.secondDiffR > 0.99);
  assert.ok(seg.startIndex >= 115 && seg.startIndex <= 150);
  assert.ok(seg.endIndex >= 275 && seg.endIndex <= 305);
  assert.ok(seg.xStart !== undefined && seg.xEnd !== undefined);

  // Negative control: completely independent noise yields 0 segments
  const c = Array.from({ length: n }, (_, i) => 300 + 50 * Math.sin(i / 30) + (rng() - 0.5) * 40);
  assert.equal(scanWindowedScaledNoise(a, c, { windowSize: 50, stepSize: 25 }).length, 0);

  // Negative control: flat/purely linear series must not trigger spurious shared-noise hits
  const lin1 = Array.from({ length: 200 }, (_, i) => 10 + 0.5 * i);
  const lin2 = Array.from({ length: 200 }, (_, i) => 25 + 0.9 * i);
  assert.equal(scanWindowedScaledNoise(lin1, lin2).length, 0);
});

test("clusterDuplicateGroups collapses Zhang-2019 15 raw pairs into 11 independent groups and tracks condition crossings", () => {
  const zhangPairs = [
    // 785 nm (7 raw pairs -> 5 groups, incl. triplet {Q, AC, AL})
    { sheet: "Fig 2d-785nm", a: "Q", b: "AL", conditionA: "5 min before", conditionB: "30 min after", scaleFactor: 2.12 },
    { sheet: "Fig 2d-785nm", a: "AL", b: "AC", conditionA: "30 min after", conditionB: "20 min before", scaleFactor: 1.045 },
    { sheet: "Fig 2d-785nm", a: "Q", b: "AC", conditionA: "5 min before", conditionB: "20 min before", scaleFactor: 2.2154 },
    { sheet: "Fig 2d-785nm", a: "P", b: "T", conditionA: "5 min before", conditionB: "5 min after", scaleFactor: 1.125 },
    { sheet: "Fig 2d-785nm", a: "AG", b: "AU", conditionA: "30 min before", conditionB: "960 min before", scaleFactor: 1.11 },
    { sheet: "Fig 2d-785nm", a: "AQ", b: "AW", conditionA: "60 min after", conditionB: "960 min after", scaleFactor: 1.0 },
    { sheet: "Fig 2d-785nm", a: "AB", b: "AI", conditionA: "20 min before", conditionB: "30 min before", scaleFactor: 1.0 },
    // 638 nm (7 raw pairs -> 5 groups, incl. triplet {AM, AN, AU})
    { sheet: "Fig 2d-638nm", a: "M", b: "AH", conditionA: "2 min after", conditionB: "30 min before", scaleFactor: 1.0 },
    { sheet: "Fig 2d-638nm", a: "V", b: "AR", conditionA: "10 min before", conditionB: "60 min after", scaleFactor: 1.09 },
    { sheet: "Fig 2d-638nm", a: "W", b: "AW", conditionA: "10 min before", conditionB: "960 min after", scaleFactor: 1.125 },
    { sheet: "Fig 2d-638nm", a: "Z", b: "AP", conditionA: "10 min after", conditionB: "60 min after", scaleFactor: 1.76 },
    { sheet: "Fig 2d-638nm", a: "AM", b: "AN", conditionA: "60 min before", conditionB: "60 min before", scaleFactor: 0.8636 },
    { sheet: "Fig 2d-638nm", a: "AM", b: "AU", conditionA: "60 min before", conditionB: "960 min before", scaleFactor: 1.0 },
    { sheet: "Fig 2d-638nm", a: "AN", b: "AU", conditionA: "60 min before", conditionB: "960 min before", scaleFactor: 1.158 },
    // 532 nm S2c (1 pair -> 1 group)
    { sheet: "Supp Fig 2c", a: "Q", b: "R", conditionA: "532 nm before", conditionB: "532 nm after", scaleFactor: 0.832 },
  ];

  const summary = clusterDuplicateGroups(zhangPairs);
  assert.equal(summary.rawPairCount, 15);
  assert.equal(summary.groupCount, 11);
  assert.equal(summary.crossConditionGroupCount, 11);

  const triplet785 = summary.groups.find(
    (g) => g.sheet === "Fig 2d-785nm" && g.members.length === 3,
  );
  assert.ok(triplet785);
  assert.deepEqual(triplet785.members, ["AC", "AL", "Q"]);
  assert.equal(triplet785.pairCount, 3);

  const triplet638 = summary.groups.find(
    (g) => g.sheet === "Fig 2d-638nm" && g.members.length === 3,
  );
  assert.ok(triplet638);
  assert.deepEqual(triplet638.members, ["AM", "AN", "AU"]);
  assert.equal(triplet638.pairCount, 3);
});

test("runDeterministicAudit wires scanRegressionTables live into audit_paper advancedChecks", async () => {
  const pastedTable = [
    "Table 4. Precautionary measures and mental health (N = 1210)",
    "Measure\tStress\t\tAnxiety\t\tDepression",
    "Category\tB\tt\tB\tt\tB\tt",
    "Cover mouth Always\t0.02\t0.19\t−0.19\t−1.15\t−0.09\t−0.64",
    "Wash soap Always\t−0.34\t−2.64**\t−0.54\t−2.63**\t−0.39\t−2.37*",
    "Wash cough Always\t−0.31\t−3.42***\t−0.63\t−4.43***\t−0.38\t−3.32***",
    "Mask Always\t−0.21\t−1.78\t−0.43\t−2.28*\t1.05*\t−3.25**",
    "Wash cough Most\t−0.17\t−1.78\t−0.44\t−2.87**\t−0.26\t−2.11",
    "Home [0-10]\t−0.16\t−1.33\t−0.15\t0.43*\t−0.21\t0.16*",
  ].join("\n");

  const audit = await runDeterministicAudit(pastedTable);
  assert.deepEqual(audit.coverage.detectorErrors, []);
  assert.equal(audit.coverage.tablesParsed, 1);

  const regFindings = audit.advancedChecks.filter((f) => f.detector === "regression_table");
  assert.ok(regFindings.some((f) => /sign mismatch/i.test(f.label) && f.excerpt.includes("1.05*")));
  assert.ok(regFindings.some((f) => /overstated/i.test(f.label) && f.excerpt.includes("0.43*")));
  // This table reports only N = 1210, so df is not known. The missing star on
  // t = −2.11 (p = 0.035 at df ≈ 1208) is not definitive without df, and the
  // "p-value pasted into t" SE claim also depends on df, so neither is surfaced.
  assert.ok(!regFindings.some((f) => /understated/i.test(f.label)));
  assert.ok(!regFindings.some((f) => /SE outlier/i.test(f.label)));

  // With df reported, both findings are surfaced as before.
  const withDf = await runDeterministicAudit(
    pastedTable.replace("(N = 1210)", "(N = 1210, df = 1208)"),
  );
  const dfFindings = withDf.advancedChecks.filter((f) => f.detector === "regression_table");
  assert.ok(dfFindings.some((f) => /understated/i.test(f.label) && f.excerpt.includes("−2.11")));
  assert.ok(dfFindings.some((f) => /SE outlier/i.test(f.label) && f.excerpt.includes("0.16*")));
});

test("compareSpectraCurves and sweepSpectraPairs wire windowed noise and duplicate groups live", () => {
  const rng = makeRng(202604);
  const n = 320;
  const x = Array.from({ length: n }, (_, i) => 1000 + i * 2);
  const aY = Array.from({ length: n }, (_, i) => 400 + 60 * Math.sin(i / 40) + (rng() - 0.5) * 35);
  const bY = Array.from({ length: n }, (_, i) => 350 + 50 * Math.cos(i / 45) + (rng() - 0.5) * 35);
  for (let i = 100; i <= 240; i++) {
    bY[i] = 0.7416 * aY[i] + (80 + 0.12 * (i - 100));
  }

  const curveA = { id: "a", label: "0.09 V", source: "test", points: x.map((xv, i) => ({ x: xv, y: aY[i] })) };
  const curveB = { id: "b", label: "0.29 V", source: "test", points: x.map((xv, i) => ({ x: xv, y: bY[i] })) };

  const cmp = compareSpectraCurves(curveA, curveB);
  assert.ok(cmp);
  assert.ok(cmp.windowedNoiseSegments && cmp.windowedNoiseSegments.length >= 1);
  assert.ok(Math.abs(cmp.windowedNoiseSegments[0].scaleFactor - 0.7416) < 0.01);

  // Sweep 5 curves containing a scaled triplet {T1, T2, T3} + 2 independent controls {C1, C2}
  const makeCurve = (id, label, ys) => ({
    id,
    label,
    source: "test",
    points: x.slice(0, 120).map((xv, i) => ({ x: xv, y: ys[i] })),
  });
  const base = aY.slice(0, 120);
  const ctrl1 = Array.from({ length: 120 }, (_, i) => 400 + 40 * Math.cos(i / 18) + (rng() - 0.5) * 35);
  const ctrl2 = Array.from({ length: 120 }, (_, i) => 380 + 30 * Math.sin(i / 14) + (rng() - 0.5) * 35);
  const sweep = sweepSpectraPairs([
    makeCurve("t1", "5 min before", base),
    makeCurve("t2", "20 min before", base.map((v) => v * 1.045)),
    makeCurve("t3", "30 min after", base.map((v) => v * 2.12)),
    makeCurve("c1", "Ctrl A", ctrl1),
    makeCurve("c2", "Ctrl B", ctrl2),
  ]);
  assert.equal(sweep.flaggedPairs.length, 3);
  assert.equal(sweep.duplicateGroups.rawPairCount, 3);
  assert.equal(sweep.duplicateGroups.groupCount, 1);
  assert.deepEqual(sweep.duplicateGroups.groups[0].members, [
    "20 min before",
    "30 min after",
    "5 min before",
  ]);
});

const { scanRegressionTables, auditRegressionTable: auditRegTableForDf } = require(
  "../src/lib/forensics/stat-table.ts",
);

function dfCaseTable(title) {
  return [
    title,
    "Variable\tB\tt",
    "Predictor X1\t0.42\t2.10",
    "Predictor X2\t0.10\t0.50",
    "Predictor X3\t0.30\t1.20",
    "",
  ].join("\n");
}

const starFindings = (audit) =>
  audit.advancedChecks.filter(
    (f) => f.detector === "regression_table" && /star/i.test(f.label),
  );

test("unreported df: N = 30, t = 2.10 unstarred gives no definitive star verdict", async () => {
  // Assumed df = N − 2 = 28 gives p = 0.0449, but a model with df = 10 gives p = 0.0621.
  const text = dfCaseTable("Table 2. Regression results (N = 30)");
  const audit = await runDeterministicAudit(text);
  assert.deepEqual(audit.coverage.detectorErrors, []);
  assert.equal(starFindings(audit).length, 0);

  // The table report keeps it as an undetermined note rather than a defect.
  const report = scanRegressionTables(text);
  assert.equal(report.tablesParsed, 1);
  const direct = auditRegTableForDf([
    { rowLabel: "Predictor X1", outcome: "Y", df: 28, dfKnown: false, bRaw: "0.42", tRaw: "2.10" },
  ]);
  const star = direct.findings.filter((f) => /star/.test(f.kind));
  assert.equal(star.length, 1);
  assert.equal(star[0].classification, "undetermined");
  assert.equal(direct.understatedStars, 0);
});

test("reported df = 10: N = 30, t = 2.10 unstarred is correct and not flagged", async () => {
  const audit = await runDeterministicAudit(
    dfCaseTable("Table 2. Regression results (N = 30, df = 10)"),
  );
  assert.deepEqual(audit.coverage.detectorErrors, []);
  assert.equal(starFindings(audit).length, 0);
});

test("reported df = 28: N = 30, t = 2.10 unstarred is flagged as a missing star (two-sided .05)", async () => {
  const audit = await runDeterministicAudit(
    dfCaseTable("Table 2. Regression results (N = 30, df = 28)"),
  );
  const stars = starFindings(audit);
  assert.equal(stars.length, 1);
  assert.match(stars[0].label, /understated significance star/);
  assert.match(stars[0].explanation, /df = 28/);
  assert.match(stars[0].computed, /p = 0\.0449/);
});

test("reported single-digit df is read instead of falling back to N − 2", async () => {
  // df = 8 reported: two-tailed p(2.10, 8) > .05, so no flag; previously "df = 8" was ignored and N − 2 = 28 used.
  const audit = await runDeterministicAudit(
    dfCaseTable("Table 2. Regression results (N = 30, df = 8)"),
  );
  assert.equal(starFindings(audit).length, 0);
});

test("unreported df: star verdicts that hold for every plausible df are still flagged", async () => {
  const overstated = [
    "Table 3. Regression results (N = 30)",
    "Variable\tB\tt",
    "Predictor X1\t0.42\t0.43*",
    "Predictor X2\t0.10\t0.50",
    "",
  ].join("\n");
  const a1 = await runDeterministicAudit(overstated);
  const s1 = starFindings(a1);
  assert.equal(s1.length, 1);
  assert.match(s1[0].label, /overstated/);
  assert.match(s1[0].explanation, /for any df/);

  // Unstarred t = 15.00 is significant even at df = 1 (p = 0.0424).
  const understated = [
    "Table 3. Regression results (N = 30)",
    "Variable\tB\tt",
    "Predictor X1\t3.00\t15.00",
    "Predictor X2\t0.10\t0.50",
    "",
  ].join("\n");
  const a2 = await runDeterministicAudit(understated);
  const s2 = starFindings(a2);
  assert.equal(s2.length, 1);
  assert.match(s2[0].label, /understated/);
  assert.match(s2[0].explanation, /for any df/);
});

test("scanRegressionTables skips non-regression single-letter peak tables (e.g. Coble b/t/a/m/c)", async () => {
  // Clean PDF layout: Sample | b | t | a | m | c (Coble 1996 DOM fluorescence peaks)
  const cleanPeakTable = [
    "Table S1.2.2 Peak picking results of field test compared to a milli-q (MQ)",
    "Sample\tb\tt\ta\tm\tc",
    "MQ\t0.00969\t0.0121\t0.0482\t0.0118\t0.00904",
    "FIELD TEST #1\t0.01464\t0.0226\t0.0390\t0.0180\t0.0113",
    "FIELD TEST #2\t-0.00304\t0.0125\t0.0331\t0.00712\t0.00620",
    "FIELD TEST #3\t0.0127\t-0.0067\t0.0398\t0.00754\t0.00522",
    "",
  ].join("\n");
  const cleanAudit = await runDeterministicAudit(cleanPeakTable);
  assert.deepEqual(
    cleanAudit.advancedChecks.filter((f) => f.detector === "regression_table"),
    [],
  );

  // Merged PDF header row layout with a numeric cell inside the header line
  const mergedPeakTable = [
    "Table S1.2.2 Peak picking results of field test compared to a milli-q (MQ)",
    "b\tt\t0.00969\tSample\ta\tm\tc",
    "MQ\t0.0121\t0.0482\t0.0118\t0.00904",
    "FIELD TEST #1\t0.01464\t0.0226\t0.0390\t0.0180\t0.0113",
    "FIELD TEST #2\t-0.00304\t0.0125\t0.0331\t0.00712\t0.00620",
    "FIELD TEST #3\t0.0127\t-0.0067\t0.0398\t0.00754\t0.00522",
    "",
  ].join("\n");
  const mergedAudit = await runDeterministicAudit(mergedPeakTable);
  assert.deepEqual(
    mergedAudit.advancedChecks.filter((f) => f.detector === "regression_table"),
    [],
  );

  // Positive control: genuine (B, t) regression table with sign mismatch still fires
  const genuineReg = [
    "Table 4. OLS Regression Model",
    "Predictor\tB\tt\tp",
    "Age\t-0.25\t2.10\t0.038",
    "Income\t0.40\t3.15\t0.002",
    "",
  ].join("\n");
  const regAudit = await runDeterministicAudit(genuineReg);
  const regHits = regAudit.advancedChecks.filter(
    (f) => f.detector === "regression_table" && /sign mismatch/i.test(f.label),
  );
  assert.equal(regHits.length, 1);
});
