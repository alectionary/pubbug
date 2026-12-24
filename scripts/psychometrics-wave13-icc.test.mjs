import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeIccAverageFromSingle,
  computeIccSingleFromAverage,
  computeIccF,
  computeIccPFromF,
  computeKappaFromPoPe,
  scanIccSingleAverage,
  scanIccConsistencyAgreement,
  scanIccFReplay,
  scanKappaPoPe,
  scanPsychometricsWave13Icc,
} = tsReq("../src/lib/forensics/psychometrics-wave13-icc.ts");

const { scanClinicalAndMatrixTables } = tsReq("../src/lib/forensics/clinical-tables.ts");

test("Pure Wave 13 ICC & Kappa math helpers satisfy Shrout–Fleiss, McGraw–Wong, and Cohen/Fleiss identities", () => {
  const avg4 = computeIccAverageFromSingle(0.375, 4);
  assert.ok(Math.abs(avg4 - 0.705882) < 1e-5);
  assert.ok(Math.abs(computeIccSingleFromAverage(avg4, 4) - 0.375) < 1e-6);

  const avgNeg = computeIccAverageFromSingle(-0.149, 2);
  assert.ok(Math.abs(avgNeg - -0.350176) < 1e-4);
  assert.ok(Number.isNaN(computeIccAverageFromSingle(0.5, 1)));

  assert.ok(Math.abs(computeIccF(0.375, 4, false) - 3.4) < 1e-6);
  assert.ok(Math.abs(computeIccF(0.70588235, 4, true) - 3.4) < 1e-5);
  assert.ok(Number.isNaN(computeIccF(1.0, 2, true)));

  assert.ok(Math.abs(computeIccPFromF(1.135, 77, 77) - 0.2899) < 1e-3);
  assert.ok(Math.abs(computeIccPFromF(2.028, 24, 24) - 0.045) < 1e-3);
  assert.ok(Math.abs(computeIccPFromF(0.75, 24, 24) - 0.756) < 1e-3);
  assert.ok(Number.isNaN(computeIccPFromF(-1, 10, 10)));

  assert.ok(Math.abs(computeKappaFromPoPe(0.9184, 0.7666) - 0.650386) < 1e-5);
  assert.ok(Math.abs(computeKappaFromPoPe(0.9439, 0.8813) - 0.52738) < 1e-4);
  assert.ok(Number.isNaN(computeKappaFromPoPe(0.9, 1.0)));
});

test("psych_icc_single_avg: flags Average < Single, Spearman–Brown mismatch, ICC > 1, and one-way lower bound (positive)", () => {
  const badTables = [
    "Table 1. Inter-rater ICC (two-way mixed, consistency)",
    "\tIntraclass Correlation\t95% Confidence Interval\t\tF Test with True Value 0\t\t\t",
    "\t\tLower Bound\tUpper Bound\tValue\tdf1\tdf2\tSig",
    "Single Measures\t0.850\t0.750\t0.910\t12.333\t29\t29\t0.000",
    "Average Measures\t0.720\t0.600\t0.820\t12.333\t29\t29\t0.000",
    "",
    "Table 2. Pairwise AI ratings with true Spearman-Brown mismatch",
    "AI\tPair\tIndividual ICC (2, 1), 95% CI\tAverage ICC (2, 5), 95% CI",
    "1\t2\t0.528 (0.234, 0.735)\t0.600 (0.310, 0.790)",
    "",
    "Table 3. One-way random-effects ICC (k = 3)",
    "Item\tICC(1,1)\tICC(1,3)",
    "Item 1\t-0.650\t-0.900",
    "Item 2\t0.920\t1.080",
  ].join("\n");

  const hits = scanIccSingleAverage(badTables);
  assert.equal(hits.length, 4);
  assert.ok(hits.every((h) => h.detector === "psych_icc_single_avg"));
  assert.ok(hits.some((h) => /Average-measure ICC < Single-measure ICC/.test(h.label)));
  assert.ok(hits.some((h) => /Spearman–Brown link/.test(h.label)));
  assert.ok(hits.some((h) => /−1\/\(k−1\)/.test(h.label)));
  assert.ok(hits.some((h) => /exceeds theoretical maximum 1\.0/.test(h.label)));
});

test("psych_icc_single_avg: 0 FPs on valid positive/negative SPSS tables and multilevel Bliese ICC(1)/ICC(2) (negative)", () => {
  const cleanTables = [
    "Table 2. Inter-examiner ICC (two-way mixed)",
    "Intraclass correlation\t\t\t95% confidence interval\t\tF-test with true value 0\t\t\t",
    "\t\t\tLower boundary\tUpper boundary\tValue\tDF1\tDF2\tp",
    "T1\tSingle measure\t0.375\t0.176\t0.599\t3.404\t24\t72\t0.000",
    "\tAverage measure\t0.706\t0.461\t0.857\t3.404\t24\t72\t0.000",
    "E2\tSingle measure\t-0.149\t-0.534\t0.268\t0.750\t24\t24\t0.756",
    "\tAverage measure\t-0.350\t-2.289\t0.422\t0.750\t24\t24\t0.756",
    "",
    "Table 3. Multilevel aggregation ICC(1) and ICC(2) with Bliese design effect (DEFF)",
    "Scale\tICC(1)\tICC(2)\tDEFF",
    "Climate\t0.20\t0.71\t3.80",
  ].join("\n");
  assert.equal(scanIccSingleAverage(cleanTables).length, 0);
});

test("psych_icc_consistency_agreement: flags ICC(A) > ICC(C) beyond MS_C=0 bound, ICC outside CI, reversed CI, and CI > 1.0 (positive)", () => {
  const badTables = [
    "Table 4. Absolute-agreement and consistency ICC (N = 40)",
    "Variable\tAbsolute agreement (95% CI)\tConsistency (95% CI)",
    "Score A\t0.92 (0.86, 0.96)\t0.78 (0.68, 0.85)",
    "",
    "Table 5. Intraclass correlation coefficients (ICCs) for gait parameters.",
    "Gait Parameter\tSystem\tICC\t95% Confidence Interval\t\tp-Value",
    "\t\t\tLower\tUpper\t",
    "Stride Length\tSensors\t0.32\t−0.185\t2.070\t0.005",
    "Balance\tSensors\t0.64\t0.720\t0.890\t<0.001",
    "Cadence\tSensors\t0.80\t0.910\t0.650\t<0.001",
  ].join("\n");
  const hits = scanIccConsistencyAgreement(badTables);
  assert.equal(hits.length, 4);
  assert.ok(hits.every((h) => h.detector === "psych_icc_consistency_agreement"));
  assert.ok(hits.some((h) => /exceeds Consistency ICC/.test(h.label)));
  assert.ok(hits.some((h) => /upper bound exceeds 1\.0/.test(h.label)));
  assert.ok(hits.some((h) => /outside its own 95% CI/.test(h.label)));
  assert.ok(hits.some((h) => /reversed bounds/.test(h.label)));
});

test("psych_icc_consistency_agreement: 0 FPs on valid McGraw–Wong tables, small-n MS_C < MS_E, and Bland–Altman LoA columns (negative)", () => {
  const cleanTables = [
    "Table 4. Absolute-agreement and consistency-of-agreement ICCs (N = 25)",
    "Measured variable\tICC\t",
    "\tAbsolute agreement (95% CI)\tConsistency agreement (95% CI)",
    "LVEDV (mL)\t0.96 (0.92, 0.98)\t0.96 (0.93, 0.98)",
    "LVESV (mL)\t0.88 (0.84, 0.93)\t0.92 (0.87, 0.95)",
    "Small-n close means\t0.81 (0.62, 0.91)\t0.80 (0.60, 0.90)",
    "",
    "Table 5. Reliability and Bland–Altman Limits of Agreement",
    "Variable\tICC (95% CI)\tBias (SD)\tLower LoA\tUpper LoA",
    "TBW (L)\t0.98 (0.97 to 0.99)\t1.17 (1.45)\t-1.66\t4.01",
    "",
    "Table 6. Different subsets (not comparable)",
    "Method\tICC",
    "Video scores (Consistency)\t0.830",
    "Video scores without nonverbal components (Absolute agreement)\t0.894",
  ].join("\n");
  assert.equal(scanIccConsistencyAgreement(cleanTables).length, 0);
});

test("psych_icc_f_replay: flags F-test p-value decision flips, ICC↔F contradictions, and ICC>0 with F<1 (positive)", () => {
  const badTables = [
    "Table 3. Intraclass correlation across channels",
    "Variable\tComparison\tICC\tF\tdf1\tdf2\tp\tCI95%",
    "Peak frequency\t3 vs. 7\t0.064\t1.135\t77\t77\t0.029\t[-0.16, 0.28]",
    "Peak power\t1 vs. 2\t0.450\t0.620\t29\t29\t0.890\t[0.10, 0.70]",
    "",
    "Table 4. Two-way mixed consistency ICC",
    "\tICC\tLower Bound\tUpper Bound\tValue\tdf1\tdf2\tSig",
    "Single Measures\t0.600\t0.400\t0.750\t12.000\t29\t29\t0.000",
    "Average Measures\t0.800\t0.650\t0.900\t18.500\t29\t29\t0.000",
  ].join("\n");
  const hits = scanIccFReplay(badTables);
  assert.equal(hits.length, 4);
  assert.ok(hits.every((h) => h.detector === "psych_icc_f_replay"));
  assert.ok(hits.some((h) => /decision flip/.test(h.label) && h.severity === "CRITICAL"));
  assert.ok(hits.some((h) => /sign contradicts F-ratio/.test(h.label)));
  assert.ok(hits.some((h) => /Single-measure ICC contradicts F-statistic/.test(h.label)));
  assert.ok(hits.some((h) => /Average-measure ICC contradicts F-statistic/.test(h.label)));
});

test("psych_icc_f_replay: 0 FPs on Test Value > 0, valid Absolute Agreement with rater bias, between-group F(1,df2), and multi-group SPSS headers (negative)", () => {
  const cleanTables = [
    "Inter-rater reliability used a two-way mixed-effects model with absolute agreement and single measures.",
    "Table 1. ICC with non-zero null (F Test with True Value 0.5)",
    "\tICC\tLower Bound\tUpper Bound\tValue\tdf1\tdf2\tSig",
    "Single Measures\t0.750\t0.600\t0.860\t2.333\t29\t29\t0.012",
    "",
    "Table 2. Absolute agreement ICC with rater mean shift (MS_C > MS_E)",
    "\tIntraclass Correlation\t95% Confidence Interval\t\tF Test with True Value 0\t\t\t",
    "\t\tLower Bound\tUpper Bound\tValue\tdf1\tdf2\tSig",
    "Single Measures\t0.892\t0.760\t0.967\t67.784\t9\t45\t0.000",
    "Average Measures\t0.980\t0.950\t0.994\t67.784\t9\t45\t0.000",
    "",
    "Table 3. Between-group comparison alongside ICC",
    "Variable\tGroup A\tGroup B\tF (df1, df2)\tp-value\tICC",
    "Angle\t4.89 ± 2.17\t5.01 ± 2.13\t0.002 (1, 41.31)\t0.965\t0.34",
    "",
    "Table 4. Multi-group SPSS ICC layout",
    "Single Measures\tClinical group n = 15\t\t\t\t\t\tControl group n = 13\t\t\t\t\t",
    "\tICC\t95% CI\t\tF Test\t\t\t\t95% CI\t\tF Test\t\t",
    "\t\t\tValue\tdf1\tdf2\tp\tICC\t\tValue\tdf1\tdf2\tp",
    "Risk quality\t0.946\t0.849-0.981\t34.70\t14\t14\t0.000\t0.983\t0.949-0.994\t119.381\t12\t12\t0.000",
  ].join("\n");
  assert.equal(scanIccFReplay(cleanTables).length, 0);
});

test("psych_kappa_po_pe: flags column/row/prose (Po, Pe, κ) mismatches, κ > 1, and CI violations (positive)", () => {
  const badContent = [
    "Table 3. Inter-rater agreement for FAI",
    "FAI Type\tObserved Agreement\tExpected Agreement\tKappa\tStandard Error\tz\tp",
    "Cam\t91.84%\t76.66%\t0.65\t0.09\t6.87\t0.000",
    "Overall\t94.39%\t88.13%\t0.81\t0.98\t8.10\t0.000",
    "",
    "Table 4. Agreement between MST and NUTRISCORE",
    "Variable\tValue",
    "Observed agreement (po)\t0.780",
    "Expected agreement (pe)\t0.660",
    "Cohen's kappa (κ)\t0.481",
    "",
    "Table 5. Kappa bounds and CI checks",
    "Tumor\tKappa (κ)\t95% CI",
    "Digestive lymphomas\t0.85\t0.69–1.05",
    "Misplaced\t0.50\t0.60–0.80",
    "Impossible\t1.12\t0.95–1.20",
    "",
    "In prose, inter-rater reliability showed observed agreement = 80.0%, expected agreement = 50.0%, and Cohen's kappa = 0.82.",
  ].join("\n");
  const hits = scanKappaPoPe(badContent);
  assert.equal(hits.length, 6);
  assert.ok(hits.every((h) => h.detector === "psych_kappa_po_pe"));
  assert.ok(hits.some((h) => /Overall/.test(h.label) && h.severity === "CRITICAL"));
  assert.ok(hits.some((h) => /Value/.test(h.label) && /0\.3529/.test(h.computed)));
  assert.ok(hits.some((h) => /upper bound exceeds 1\.0/.test(h.label)));
  assert.ok(hits.some((h) => /outside its own 95% CI/.test(h.label)));
  assert.ok(hits.some((h) => /outside theoretical bounds/.test(h.label)));
  assert.ok(hits.some((h) => /prose/.test(h.label)));
});

test("psych_kappa_po_pe: 0 FPs on valid weighted/unweighted kappa tables, PABAK/Gwet AC1, adjacent inline-CI columns, and multi-item section summaries (negative)", () => {
  const cleanContent = [
    "Table 1. Valid weighted kappa (Stata)",
    "Method\tObserved agreement\tExpected agreement by chance\tWeighted kappa\tSE\tz\tp",
    "Lateral cephalogram\t95.83%\t67.10%\t0.8734\t0.1269\t6.88\t<0.0001",
    "",
    "Table 2. PABAK and Gwet's AC1 (excluded)",
    "Item\tObserved agreement\tExpected agreement\tPABAK\tGwet's AC1",
    "Symptom 1\t85.0%\t70.0%\t0.70\t0.78",
    "",
    "Table 3. Adjacent columns with their own inline 95% CIs",
    "Model\tAccuracy (95% CI)\tKappa (95% CI)",
    "Model A\t0.90 (0.88-0.93)\t0.83 (0.80-0.86)",
    "",
    "Table 4. Multi-item questionnaire section summary",
    "Section\tVariable type\tCohen's κ (95% CI)\tObserved agreement (%)\tExpected agreement (%)",
    "Section 5 (Indirect costs)\tMixed (categorical + continuous)\t0.71 (0.60–0.80)\t81\t21",
  ].join("\n");
  assert.equal(scanKappaPoPe(cleanContent).length, 0);
});

test("clinical-tables FP hardening: eliminates F(df1,df2), SE/p (95% CI), row-pct pooled N, bare-pct arm-sum, cross-outcome β/OR, FMI zero-arm, multi-panel AUC, M [IQR], and integer n(%) xtab FPs with 0 TP loss", () => {
  const cleanTables = [
    "Table 1. ICC and Welch F(df1, df2) columns",
    "Measure\tICC (A,1)\t95% CI\tF (df1, df2)\tp",
    "SPPB total\t0.893\t0.791–0.947\t17.9 (30, 30.8)\t<0.001",
    "",
    "Table 2. SE (95% CI), p-value (95% CI), and inline p = x [CI]",
    "Outcome\tEstimate\tSE (95% CI)\tp-value (95% confidence interval)\tStatistic",
    "Class\t0.73\t0.08 (0.56, 0.89)\t0.93 [-0.0017–0.0019]\tt(98.6) = -1.13 p = 0.26 [-0.30 to 0.08]",
    "",
    "Table 3. Row percentages with Total (n = 1000) column",
    "Variable\tTotal (n = 1000) (%)\tVI (n = 555)\tNon-VI (n = 445)\tp",
    "Married\t818 (81.80%)\t431 (52.69%)\t387 (47.31%)\t0.01",
    "",
    "Table 4. Bare percentage rows in 3-arm table",
    "Variable\tAll charts (N = 320)\tSite-specific (N = 220)\tOA (N = 100)",
    "Sex (Male) %\t88\t88\t89",
    "Black\t17\t20\t12",
    "",
    "Table 5. Different outcomes side-by-side (continuous β vs binary OR)",
    "Decile\tQOF points (APC coefficient)\tPatient satisfaction score (APC coefficient)\tCQC rating (Odds ratio, 95% CI)",
    "1 (most deprived)\t-0.754\t-0.109\t1.017 (0.644, 1.607)",
    "",
    "Table 6. Multiple imputation diagnostics alongside OR",
    "Variable\tAny HT (n = 126)\tNo HT (n = 409)\tOR (95% CI)\tp-Value\tFMI\tRIV\tRE",
    "AF history\t62 (49.2%)\t80 (19.6%)\t3.808 (2.508–5.783)\t<0.001\t0\t0\t1",
    "",
    "Table 7. Multi-panel diagnostic performance (Panel A AUC, Panel B Threshold)",
    "Panel A. Discrimination\t\t\t\t\t",
    "Model\tAUC (95% CI)\tSensitivity (%)\tSpecificity (%)\tPPV (%)\tNPV (%)",
    "Logistic\t0.827 (0.791–0.862)\t73.7\t76.9\t86.8\t58.6",
    "Panel B. Thresholds\t\t\t\t\t",
    "Cohort\tThreshold\tSensitivity (%)\tSpecificity (%)\tPPV (%)\tNPV (%)",
    "Internal\t0.513\t90.0\t54.8\t80.4\t72.7",
    "",
    "Table 8. Mean with IQR in header (M [IQR])",
    "Construct\tItems Answered per Student M [IQR]\tScored",
    "Creativity\t4.92 [5, 5]\t99.1%",
  ].join("\n");
  assert.equal(scanClinicalAndMatrixTables(cleanTables).findings.length, 0);

  const truePositiveTables = [
    "Table 1. Same-model β and OR mismatch",
    "Predictor\tβ (SE)\tOR\t95% CI",
    "Smoking\t1.50 (0.20)\t1.50\t1.10–2.10",
    "",
    "Table 2. Genuine impossible count-percent and arm-sum mismatch",
    "Variable\tTotal (n = 44)\tArm A (n = 23)\tArm B (n = 21)",
    "Event, n (%)\t22 (50.0%)\t12 (30.0%)\t10 (47.6%)",
    "Smoker No\t41\t20\t20",
    "",
    "Table 3. Genuine inline CI error",
    "Factor\tAOR (95% CI)\tp",
    "Exposure\t0.98 (1.24–1.87)\t0.01",
  ].join("\n");
  const tpHits = scanClinicalAndMatrixTables(truePositiveTables).findings;
  assert.ok(tpHits.some((f) => f.detector === "clinical_beta_ratio"));
  assert.ok(tpHits.some((f) => f.id.startsWith("clin-cntpct-")));
  assert.ok(tpHits.some((f) => f.id.startsWith("clin-armsum-")));
  assert.ok(tpHits.some((f) => f.detector === "clinical_ci_p"));
});

test("Wave 13 triage logic hardening: pairwise 2-rater ICC rows and exact symmetric untruncated Wald kappa CIs while preserving real violations", () => {
  const pairwiseIccValid = [
    "Table 1. Inter-rater reliability among five AI evaluations",
    "AI\t\tIndividual ICC (2, 1), 95% CI\tAverage ICC (2, 5), 95% CI",
    "1\t2\t0.865 (0.746, 0.931)\t0.927 (0.854, 0.964)",
    "1\t3\t0.891 (0.791, 0.945)\t0.943 (0.883, 0.972)",
  ].join("\n");
  assert.equal(scanPsychometricsWave13Icc(pairwiseIccValid).length, 0);

  const pairwiseIccBroken = [
    "Table 1. Inter-rater reliability among five AI evaluations",
    "AI\t\tIndividual ICC (2, 1), 95% CI\tAverage ICC (2, 5), 95% CI",
    "1\t2\t0.865 (0.746, 0.931)\t0.700 (0.550, 0.850)",
  ].join("\n");
  assert.ok(scanPsychometricsWave13Icc(pairwiseIccBroken).length >= 1);

  const symWaldKappa = [
    "Table 2. Inter-rater Cohen's kappa",
    "Rater pair\tCohen's kappa\t95% CI",
    "Rater 1 vs 2\t0.759\t0.453–1.06",
    "Rater 2 vs 3\t0.91\t0.66–1.17",
  ].join("\n");
  assert.equal(scanPsychometricsWave13Icc(symWaldKappa).length, 0);

  const asymBadKappaCi = [
    "Table 2. Inter-rater Cohen's kappa",
    "Rater pair\tCohen's kappa\t95% CI",
    "Rater 1 vs 2\t0.75\t0.65–1.35",
  ].join("\n");
  assert.ok(scanPsychometricsWave13Icc(asymBadKappaCi).some((f) => f.detector === "psych_kappa_po_pe"));
});

test("psychometrics-wave13-icc: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve("src/lib/forensics/psychometrics-wave13-icc.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+[^;]+from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  assert.ok(
    imports.every((spec) => spec?.startsWith("./") || spec?.startsWith("../")),
    `Unexpected non-local imports: ${imports.join(", ")}`,
  );
  assert.equal(
    /^\s*\/\/|\/\*[\s\S]*?\*\//m.test(src),
    false,
    "Inline code comments should not be present",
  );
  assert.equal(scanPsychometricsWave13Icc("").length, 0);
});
