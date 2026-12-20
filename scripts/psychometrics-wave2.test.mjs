import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeYoudenJ,
  computeAdjustedR2,
  computeDeltaF,
  computeRaschReliability,
  computeRaschStrata,
  computeKr21,
  scanYoudenCutScore,
  scanHierarchicalRegression,
  scanRaschSeparation,
  scanInterraterAndKr,
  scanPsychometricsWave2,
} = tsReq("../src/lib/forensics/psychometrics-wave2.ts");

test("Pure psychometric wave-2 math helpers satisfy textbook identities", () => {
  assert.ok(Math.abs(computeYoudenJ(0.72, 0.73) - 0.45) < 1e-9);
  assert.ok(Number.isNaN(computeYoudenJ(1.2, 0.5)));

  // Adjusted R² for R² = 0.073, N = 323 (df1=5, df2=317) -> 0.05838
  assert.ok(Math.abs(computeAdjustedR2(0.073, 323, 5) - 0.0583785489) < 1e-6);
  assert.ok(Number.isNaN(computeAdjustedR2(0.5, 6, 5)));

  // Hierarchical ΔF
  const fFull = computeDeltaF(0.512, 0.512, 8, 8, 125);
  assert.ok(Math.abs(fFull - 15.21311475) < 1e-5);

  // Rasch R = G²/(1+G²) and Strata = (4G+1)/3
  assert.ok(Math.abs(computeRaschReliability(1.59) - 0.71656132) < 1e-6);
  assert.ok(Math.abs(computeRaschStrata(1.59) - 2.45333333) < 1e-6);
  assert.ok(Number.isNaN(computeRaschReliability(-0.5)));

  // KR-21
  const kr21 = computeKr21(20, 14, 3.5);
  assert.ok(kr21 > 0.6 && kr21 < 0.8);
  assert.ok(Number.isNaN(computeKr21(1, 0.5, 0.5)));
});

test("psych_youden_cutscore: flags tabular and prose Youden's J contradictions (positive)", () => {
  const badTable = [
    "Table 3. ROC Cut-off performance",
    "Cut-Off Score\tSensitivity (%)\tSpecificity (%)\tYouden Index\tPPV (%)",
    "≥ 12\t70.7%\t74.3%\t0.550\t68.2%",
    "≥ 14\t80.0%\t75.0%\t0.550\t72.1%",
  ].join("\n");
  const hits = scanYoudenCutScore(badTable);
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.detector, "psych_youden_cutscore");
  assert.match(hits[0]?.computed ?? "", /0\.450/);

  const badProse =
    "At the optimal cut-off, sensitivity was 80.0% and specificity was 75.0%, yielding Youden's J = 0.70.";
  const proseHits = scanYoudenCutScore(badProse);
  assert.equal(proseHits.length, 1);
  assert.equal(proseHits[0]?.detector, "psych_youden_cutscore");
});

test("psych_youden_cutscore: 0 FPs on valid tables, threshold columns, and cut-off source labels (negative)", () => {
  const cleanTable = [
    "Cut-Off Score\tSensitivity (%)\tSpecificity (%)\tYouden Index\tYouden cut-off",
    "≥ 12\t70.7%\t74.3%\t0.450\t11.15",
    "≥ 14\t80.0%\t75.0%\t0.550\t13.80",
    "",
    "Marker\tCut-off value\tCut-off Source\tSensitivity (95% CI)\tSpecificity (95% CI)",
    "AMA-M2\t>0.2 U\tYouden\t76.0 (56.6, 88.5)\t96.0 (91.5, 98.2)",
  ].join("\n");
  assert.equal(scanYoudenCutScore(cleanTable).length, 0);

  const cleanProse =
    "At the optimal threshold, sensitivity = 80.0%, specificity = 75.0%, and Youden's J = 0.55.";
  assert.equal(scanYoudenCutScore(cleanProse).length, 0);
});

test("psych_hierarchical_regression: flags Adj R² > R², non-monotonic R², ΔR² errors, and R² vs F(df1, df2) (positive)", () => {
  const badColTable = [
    "Table 2. Hierarchical multiple regression",
    "Step\tR²\tAdjusted R²\tΔR²\tF",
    "Step 1\t0.180\t0.210\t0.180\t12.4",
    "Step 2\t0.150\t0.130\t0.050\t9.8",
    "Step 3\t0.320\t0.300\t0.090\t18.1",
  ].join("\n");
  const colHits = scanHierarchicalRegression(badColTable);
  assert.ok(colHits.some((f) => /Adjusted R² exceeds R²/i.test(f.label)));
  assert.ok(colHits.some((f) => /decreases across steps/i.test(f.label)));
  assert.ok(colHits.some((f) => /ΔR² contradicts R² subtraction/i.test(f.label)));

  // Row-oriented multi-panel table modeled on PMC11521349
  const badRowTable = [
    "Table 4. Hierarchical regression",
    "β Step 1\tβ Step 2\tβ Step 3\tβ Step 1\tβ Step 2\tβ Step 3",
    "R²\t0.132\t0.205\t0.309\t0.011\t0.243\t0.249",
    "ΔR²\t0.104*\t0.346***\t0.366***\t0.001\t0.225***\t0.233***",
  ].join("\n");
  const rowHits = scanHierarchicalRegression(badRowTable);
  assert.ok(rowHits.some((f) => f.severity === "CRITICAL" && /ΔR² exceeds cumulative R²/i.test(f.label)));
  assert.ok(rowHits.some((f) => /ΔR² contradicts R² subtraction/i.test(f.label)));

  // Prose R² vs F(df1, df2) modeled on PMC13427252
  const badProse =
    "Final model (Step 3): Total R 2 =0.512, Adjusted R 2 =0.484, F(8, 116)=18.45, p<0.001.";
  const proseHits = scanHierarchicalRegression(badProse);
  assert.equal(proseHits.length, 1);
  assert.equal(proseHits[0]?.detector, "psych_hierarchical_regression");
  assert.match(proseHits[0]?.reported ?? "", /R² = 0\.512/);
  assert.match(proseHits[0]?.computed ?? "", /15\.21/);
});

test("psych_hierarchical_regression: 0 FPs on valid OLS prose, multi-panel resets, and non-OLS F-tests (negative)", () => {
  const validProse = [
    "Model 1 (control variables) R 2 = 0.073; Adjusted R 2 = 0.058; F (5, 317) = 4.99; p < 0.001.",
    "The regression was significant (R² = 0.543; Adjusted R² = 0.543; Overall F(1, 603) = 717.309, p < 0.001).",
    "Adding block 2 yielded ΔR² = 0.048, F-change(2, 120) = 6.10, p = 0.003.",
    "Logistic regression had Nagelkerke R² = 0.31, Wald F(4, 200) = 5.20, p < 0.001.",
    "In the HC3 robust regression, R² = 0.24, F(3, 180) = 11.40, p < 0.001.",
  ].join("\n");
  assert.equal(scanHierarchicalRegression(validProse).length, 0);

  // Side-by-side clean 2-panel row table where Panel 2 Step 1 > Panel 1 Step 3
  const cleanMultiPanel = [
    "Variable\tStep 1\tStep 2\tStep 1\tStep 2",
    "R²\t0.100\t0.150\t0.250\t0.310",
    "Adjusted R²\t0.090\t0.135\t0.240\t0.295",
    "ΔR²\t0.100\t0.050\t0.250\t0.060",
  ].join("\n");
  assert.equal(scanHierarchicalRegression(cleanMultiPanel).length, 0);
});

test("psych_rasch_separation: flags column, row-oriented Winsteps, and prose G <-> R contradictions (positive)", () => {
  // Modeled on PMC13789624 Table 6 Safety row
  const badColTable = [
    "Rasch reliability indices for DOHM2.0.",
    "\tPerson reliability index\tItem reliability index\tPerson separation statistic (Strata)\tItem separation statistic (Strata)\tCronbach alpha",
    "Privacy and freedom\t0.70\t0.97\t1.53 (2.37)\t5.28 (7.37)\t0.78",
    "Safety\t0.75\t0.91\t1.59 (2.45)\t3.10 (4.47)\t0.81",
    "Social\t0.68\t0.96\t1.46 (2.28)\t5.07 (7.09)\t0.76",
  ].join("\n");
  const colHits = scanRaschSeparation(badColTable);
  assert.equal(colHits.length, 1);
  assert.equal(colHits[0]?.detector, "psych_rasch_separation");
  assert.match(colHits[0]?.reported ?? "", /1\.59.*0\.75/);

  const badRowTable = [
    "Winsteps Rasch summary",
    "Metric\tScale A\tScale B",
    "Item reliability\t0.92\t0.65",
    "Item separation\t3.40\t2.50",
  ].join("\n");
  const rowHits = scanRaschSeparation(badRowTable);
  assert.equal(rowHits.length, 1);
  assert.match(rowHits[0]?.reported ?? "", /2\.50.*0\.65/);

  const badProse =
    "In the Rasch analysis, person separation was 2.50 and person reliability was 0.60.";
  assert.equal(scanRaschSeparation(badProse).length, 1);
});

test("psych_rasch_separation: 0 FPs on valid Winsteps tables, PCA residual rows, and mixed Real/Model prose (negative)", () => {
  const cleanTables = [
    "Winsteps Rasch summary across domains",
    "Metric\tDomain 1\tDomain 2\tDomain 3",
    "Item reliability\t0.99\t0.97\t0.95",
    "Item separation\t9.78\t5.51\t4.47",
    "Person reliability\t0.88\t0.82\t0.75",
    "Person separation\t2.75\t2.15\t1.72",
    "",
    "Subscale\tPerson reliability\tPerson separation",
    "Prop. Var\t0.32\t0.14",
    "Prop. explained\t0.65\t0.35",
  ].join("\n");
  assert.equal(scanRaschSeparation(cleanTables).length, 0);

  const mixedRealModelProse =
    "In the Rasch Winsteps output, Real person separation was 1.80 while Model person reliability was 0.85.";
  assert.equal(scanRaschSeparation(mixedRealModelProse).length, 0);
});

test("psych_interrater_kr: flags unweighted κ > P_o and KR-21 > KR-20, skips weighted κ (positive + negative)", () => {
  const badTable = [
    "Item\tPercent agreement\tCohen's kappa",
    "Rating 1\t82.0%\t0.64",
    "Rating 2\t72.0%\t0.85",
  ].join("\n");
  const tableHits = scanInterraterAndKr(badTable);
  assert.equal(tableHits.length, 1);
  assert.equal(tableHits[0]?.detector, "psych_interrater_kr");
  assert.equal(tableHits[0]?.severity, "CRITICAL");

  const badProse =
    "Unweighted Cohen's kappa was 0.84 while observed agreement was 76.0%. Internal consistency showed KR-21 = 0.86 and KR-20 = 0.78.";
  const proseHits = scanInterraterAndKr(badProse);
  assert.equal(proseHits.length, 2);

  // Negative controls: weighted quadratic kappa (PMC13880932) and valid KR-21 <= KR-20
  const cleanWeighted = [
    "The 2 annotators showed substantial agreement. Cohen κ with quadratic weighting was 0.69 and observed agreement was 62.0%.",
    "Internal consistency was acceptable with KR-21 = 0.72 and KR-20 = 0.81.",
    "Item\tObserved agreement\tWeighted kappa",
    "Drawing\t62.0%\t0.69",
  ].join("\n");
  assert.equal(scanInterraterAndKr(cleanWeighted).length, 0);
});

test("psychometrics-wave2: pure MIT TypeScript with zero external package imports", () => {
  const srcPath = path.resolve("src/lib/forensics/psychometrics-wave2.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+[^;]+from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  assert.ok(
    imports.every((spec) => spec?.startsWith("./") || spec?.startsWith("../")),
    `Unexpected non-local imports: ${imports.join(", ")}`,
  );
  assert.equal(scanPsychometricsWave2("").length, 0);
});
