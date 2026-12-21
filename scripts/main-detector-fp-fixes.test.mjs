import test from "node:test";
import assert from "node:assert/strict";
import { require as tsReq } from "./load-engine.mjs";

const { runLogicChecks } = tsReq("../src/lib/forensics/logic-checks.ts");
const { scanClinicalAndMatrixTables } = tsReq("../src/lib/forensics/clinical-tables.ts");
const { scanSemAdvanced, scanSemIndirectEffects, scanSemReliabilityBounds } = tsReq(
  "../src/lib/forensics/sem-advanced.ts",
);
const { scanSemFitIndices } = tsReq("../src/lib/forensics/sem-fit.ts");
const { scanPsychometrics } = tsReq("../src/lib/forensics/psychometrics.ts");
const { scanPsychometricsWave2 } = tsReq("../src/lib/forensics/psychometrics-wave2.ts");
const { scanMultilevelIcc } = tsReq("../src/lib/forensics/psychometrics-wave5.ts");
const { scanSymmetricCiMidpoint, scanRegressionCi } = tsReq("../src/lib/forensics/advanced.ts");

test("logic-checks: skips scientific-notation and percentage p-values while keeping impossible p-values", () => {
  const valid = [
    "Low anxiety, t = 17.895, p = 3.047 × 10 −62; LC–MS/MS: p = 5.8 × 10 − 11; p = 1.50 × 10 –9.",
    "Higher R², t(52) = 8.348, p = 3.60e –11. Prevalence p = 7.25%. Arrow ULS3 → GAD1 (p = 81.62%).",
    "Mean difference d HR = 1.23 BPM with sd H R = 9.85 BPM. Factor correlation exceeded 1.0 (r = 1.012), inadmissible.",
    "AOR = 0.09, 95%CI: 0.01, 0. 20; OR 0.27, 95% CI 0.16 to 0. 45; 95% CI 10,000 bootstrapped confidence intervals.",
    "252 (35.0%) were male and 468 (65.0%) were female, 498 (69.2%) were undergraduate students.",
    "Male conditional indirect effect [95% bootstrap CI] Female conditional indirect effect [95% bootstrap CI].",
    "80% of men with prostate cancer, 50%–75% of women with breast cancer; men 66% within margin and women 86% within margin.",
  ].join("\n");
  const cleanHits = runLogicChecks(valid);
  assert.equal(cleanHits.length, 0);

  const bad = [
    "Direct effect (β = -0.02, p = -0.15). F(1, 113) = 1.80, p = 1.18.",
    "The cohort was 64.0% male and 48.0% female.",
    "95% CI: 3.10 to 1.40.",
  ].join("\n");
  const badHits = runLogicChecks(bad);
  assert.ok(badHits.some((f) => f.detector === "impossible_metric_bound" && f.reported === "p = -0.15"));
  assert.ok(badHits.some((f) => f.detector === "impossible_metric_bound" && f.reported === "p = 1.18"));
  assert.ok(badHits.some((f) => f.detector === "percentage_sum_overflow"));
  assert.ok(badHits.some((f) => f.detector === "impossible_metric_bound" && f.reported === "[3.10, 1.40]"));
});

test("logic-checks: duplicate_numeric_row skips captions, footnotes, and mean-centered rows while keeping true table duplicates", () => {
  const clean = [
    "Table 1  Characteristics of women aged 15–49 years, MICS 2022–23 (N = 12,578)",
    "Table 2  Institutional delivery among women aged 15–49 years, MICS 2022–23 (N = 12,578)",
    "Note:\tN = 627\t* p < 0.05\t** p < 0.01\t*** p < 0.001",
    "Notes:\tN = 627\t* p < 0.05\t** p < 0.01\t*** p < 0.001",
    "Displacement (M)\t0.211\t0.031\t6.92\t< 0.001\t[0.151,0.271]",
    "Mean\t0.211\t0.031\t6.92\t< 0.001\t[0.151,0.271]",
    "First-order model\t170.14\t149\t0.113\t1.14\t0.986\t0.984",
    "Second-order model\t170.14\t149\t0.113\t1.14\t0.986\t0.984",
  ].join("\n");
  assert.equal(
    runLogicChecks(clean).filter((f) => f.detector === "duplicate_numeric_row").length,
    0,
  );

  const dup = [
    "Drug A\t12.4\t18.7\t24.1\t31.9",
    "Drug B\t12.4\t18.7\t24.1\t31.9",
  ].join("\n");
  assert.equal(
    runLogicChecks(dup).filter((f) => f.detector === "duplicate_numeric_row").length,
    1,
  );
});

test("clinical-tables: fixes Mean±SD (CI), B vs β CI pairing, M/SD corr_matrix offset, thousands commas, R×C blocks, and delta accuracy", () => {
  const valid = [
    "Table 1. Segmentation consistency",
    "Source\tDSC\tHD95\tICC",
    "PoolNet\t0.779 ± 0.028 (0.769–0.790)\t6.035 ± 0.630 (5.800–6.271)\t0.897 ± 0.021 (0.889–0.904)",
    "",
    "Table 2. Mediation analysis",
    "Path\tβ\tB\t95% CI for B\tSE\tp",
    "AWSE → AA\t−0.585\t−0.387\t[−0.436, −0.339]\t0.025\t< 0.001",
    "AA → AID\t0.335\t0.424\t[0.318, 0.529]\t0.054\t< 0.001",
    "",
    "Table 3. Means, SDs, and correlations",
    "Variable\tM\tSD\t1\t2\t3\t4",
    "Individual-level\t\t\t\t\t\t",
    "1. Closeness\t3.57\t0.80\t1\t\t\t",
    "2. Discord\t2.32\t0.63\t−0.52\t1\t\t",
    "3. Stress\t1.46\t0.84\t−0.40\t0.44\t1\t",
    "4. Depression\t0.98\t0.98\t−0.39\t0.38\t0.68\t1",
    "",
    "Table 4. Variance components",
    "Source\tdf\tSS\tMS\tVariance",
    "Person\t144\t4,675\t32.47\t0.150",
    "Item\t359\t165,310.9\t460.476\t22.332",
    "",
    "Table 5. Care home cohorts",
    "Characteristic\t01/2023 N=41,480\t07/2023 N=43,508",
    "Minority\t29 (0.1%)\t31 (0.1%)",
    "",
    "Table 6. Multi-category leiomyoma count",
    "Count\tGroup A (n = 28)\tGroup B (n = 86)\tp-value",
    "1\t17 (60.7)\t30 (34.9)\t",
    "2–4\t9 (32.1)\t34 (39.5)\t0.007",
    "≥5\t2 (7.1)\t22 (25.6)\t",
    "",
    "Table 7. Accuracy on a 1–5 scale; Δ with 95% CI.",
    "Model\tBase\tΔ Accuracy (95% CI)\tHallucination",
    "Mistral\t3.40\t0.94 (0.58–1.30)\t0.10",
    "",
    "Table 8. Effect sizes",
    "Variable\tCohen's d [95% CI]/ χ² (df)\tp",
    "Ethnicity\t7.48* (2)\t0.02",
    "",
    "Table 9. Pairwise A",
    "Measure\tHPPD M(SD) (n = 8)\tCtrl A M(SD)",
    ...Array.from({ length: 8 }, (_, k) => `Item ${k + 1}\t${(10 + k).toFixed(1)} (2.${k})\t${(15 + k).toFixed(1)} (3.${k})`),
    "",
    "Table 10. Pairwise B",
    "Measure\tHPPD M(SD) (N = 8)\tCtrl B M(SD)",
    ...Array.from({ length: 8 }, (_, k) => `Item ${k + 1}\t${(10 + k).toFixed(1)} (2.${k})\t${(20 + k).toFixed(1)} (4.${k})`),
  ].join("\n");
  assert.equal(scanClinicalAndMatrixTables(valid).findings.length, 0);

  const bad = [
    "Table 1. Regression",
    "Factor\tAOR (95% CI)\tp",
    "Middle\t0.98 (1.24-1.87)\t0.01",
    "",
    "Table 2. ANOVA",
    "Source\tdf\tSS\tMS",
    "Total\t766\t539.000\t1.421",
  ].join("\n");
  const badHits = scanClinicalAndMatrixTables(bad).findings;
  assert.ok(badHits.some((f) => f.detector === "clinical_ci_p"));
  assert.ok(badHits.some((f) => f.detector === "anova_eta"));
});

test("sem-advanced, sem-fit, psychometrics, and symmetric-ci: eliminate structural FPs while preserving TPs", () => {
  const validSem = [
    "Table 1. Path estimates",
    "Path\tEstimate\tSE\tC.R.\tp",
    "Constant\t0.000\t0.029\t0.000\t1.000",
    "X → M\t0.320\t0.040\t8.000\t0.000",
    "M → Y\t0.240\t0.060\t4.000\t0.000",
    "Bootstrap\tEffect\tBootSE\tBootLLCI\tBootULCI",
    "Indirect\t0.314\t0.104\t0.141\t0.558",
    "",
    "Table 2. Reliability",
    "Construct\tItems\tα\tMean inter-item r\tCR\tAVE\tICC(1)",
    "Job autonomy\t3\t.830\t.620\t.831\t.621\t",
    "CFA_BIF Detachment (specific)\t8\t.948\t.016\t.016\t.029\t.100",
    "",
    "Table 3. Fit indices",
    "Model\tχ²\tdf\tCFI\tTLI\tRMSEA\tSRMR",
    "Configural\t100.0\t50\t0.960\t0.950\t0.045\t0.030",
    "Difference\t12.0\t5\t−0.011\t−0.015\t−0.008\t0.005",
    "",
    "Table 4. Content validity (N = 6 experts)",
    "Item\tI-CVI",
    "Item 1\t1.000",
    "Item 2\t0.833",
    "S-CVI/Ave\t0.986",
    "",
    "Table 5. Measurement invariance",
    "Comparison\tχ²\tdf\tp\tCFI\tRMSEA",
    "Scalar against configural\t63.33\t72\t0.76\t0.990\t0.010",
    "Scalar against metric\t20.75\t29\t0.87\t0.990\t0.010",
    "",
    "Table 6. Parallel hierarchical moderation models",
    "Predictor\tM1\tM2\tM3\tM4",
    "X\t0.30\t0.28\t0.27\t0.27",
    "OPO\t\t\t-0.19\t",
    "PE\t\t\t\t-0.20",
    "R²\t0.023\t0.319\t0.352\t0.355",
    "ΔR²\t\t0.297\t0.033\t0.035",
  ].join("\n");
  assert.equal(scanSemAdvanced(validSem).length, 0);
  assert.equal(scanSemFitIndices(validSem).length, 0);
  assert.equal(scanPsychometrics(validSem).length, 0);
  assert.equal(scanPsychometricsWave2(validSem).length, 0);

  const bootMedProse =
    "Using Hayes PROCESS macro with 5,000 bootstrap samples, the moderated mediation conditional indirect effect was b = −0.059, 95% CI [−0.177, 0.003].";
  assert.equal(scanSymmetricCiMidpoint(bootMedProse).length, 0);
});

test("pass-2 FP fixes: weighted kappa, meta I²=0, linear β+OR, verified SMD, nearest RMSEA χ², rounding-box OR CI, CTT multi-SD/TE, and attrition/duprow guards", () => {
  const validClin = [
    "Table 1. Three-Class Triage Performance by LLM",
    "Model\tAccuracy\t95% CI\tMacro F1\tWeighted Kappa\t95% CI",
    "Kimi\t88.67%\t81.33–95.33\t85.27%\t0.912\t0.849–0.960",
    "",
    "Table 2. Meta-analysis for determinants of poor sleep quality",
    "Determinants\tNumber of studies\tOR (95% CI)\tHeterogeneity I² (%)\tp value",
    "Sex\t4\t2.95 (2.21, 3.93)\t0\t0.881",
    "",
    "Table 3. Univariate linear regression analysis for the AHI (dependent variable).",
    "Independent Variable\tβ Coefficient\tOR (95% CI)\tp Value",
    "NC\t2.312\t1.67 (1.55–1.81)\t<0.001",
    "",
    "Table 4. Pre/post intervention health behavior",
    "Group\tPre-intervention\tPost-intervention\tCohen’s d\t95% CI",
    "Intervention (n = 244)\t57.86 ± 11.72\t123.01 ± 9.90\t6.01\t[5.59, 6.42]",
    "",
    "Table 5. Mean Difference Test Result",
    "Variable\tMean±Sd\tNormality p\tTest p",
    "Diff PEF (mL/s)\t−915.00±1,084.55\t0.024\t0.000*",
    "Diff FVC (mL)\t−88.96±260.48\t0.002\t0.047*",
    "Diff FEV1 (mL)\t−119.31±265.98\t0.001\t0.002*",
    "",
    "Table 6. Agreement and kappa",
    "Outcome\tMethod\tSymmetry Test, P Value\tAgreement\tκ (95% CI)",
    "LCS eligibility\tStructured vs manual\t<.0001\t45.8%\t0.008 (−0.02, 0.04)",
    "",
    "Table 7. Build-up scoring",
    "Scale\tPoints taken due to starting item (range)",
    "Cognitive\t6 (1-5)",
  ].join("\n");
  assert.equal(scanClinicalAndMatrixTables(validClin).findings.length, 0);

  const validProse = [
    "Model 1 fit well [chi-square(269) = 735.1, RMSEA = 0.058], Model 2 had [chi-square(272) = 1195.8, CFI = 0.815, TLI = 0.796, RMSEA = 0.082] with N = 512.",
  ].join("\n");
  assert.equal(scanSemFitIndices(validProse).length, 0);

  assert.equal(scanRegressionCi("Risk was lower (OR 0.9, 95% CI 0.87 to 1.05).").length, 0);
  assert.ok(scanRegressionCi("Risk was higher (OR 4.74, 95% CI 1.03–6.67).").length > 0);

  const validCtt = [
    "Standard error of measurement (SEM) and MDC.",
    "Scale\tM\tSD\tα\tM\tSD\tω\tα\tSEm\tM T\tSD T",
    "INF\t2.84\t2.04\t0.22\t2.91\t1.99\t0.02\t0.08\t9.60\t50.76\t7.79",
    "",
    "Sprint\tMean ± SD\tICC\tTE (90% CI)\tSEM\tMDC 95",
    "0–20 m\t3.09 ± 0.13\t0.95\t0.016\t0.029\t0.057",
  ].join("\n");
  assert.equal(scanPsychometrics(validCtt).length, 0);

  const validLogic = [
    "The numbers of participants from T1 to T5 were 850, 824, 791, 755, and 718, with retention rates of 100.0% to 84.5% and cumulative attrition of 15.53%.",
    "Sample-size planning considered 30–40 classes and 25–35% attrition.",
    "Neoadjuvant\t4\t645\t0.379\t0.001\t48.9%",
    "Stratified MPR: Neoadjuvant\t4\t645\t0.379\t0.001\t48.9%",
    "Marketing, PR\t4 (2.30%)\t1 (1.12%)\t3 (3.57%)",
    "No qualification\t4 (2.30%)\t1 (1.12%)\t3 (3.57%)",
    "ICC, absolute agreement\t0.79\t(0.75, 0.83)\t< 0.001",
    "ICC, consistency\t0.79\t(0.75, 0.83)\t< 0.001",
    "Teeth, n\t43\t35\t26\t104",
    "Outcome\tNon-restored (n = 43)\tComposite (n = 35)\tRMGIC (n = 26)\tTotal (n = 104)",
  ].join("\n");
  assert.equal(runLogicChecks(validLogic).length, 0);
});

test("Pass 3 triage edge cases: DEFT=sqrt(DEFF), packed multi-<p> loadings, and stacked indirect sub-headers with zero TP loss", () => {
  const deftConsistent = [
    "Table 2. Aggregation statistics and multilevel justification",
    "Classroom-level construct\tICC(1)\tICC(2)\trwg\tDesign effect\tAggregation decision",
    "Reflective-dialogic classroom climate\t0.18\t0.78\t0.91\t1.95\tSupported",
  ].join("\n");
  assert.equal(scanMultilevelIcc(deftConsistent).length, 0);

  const explicitLinearDeffViolation = [
    "Table 5. Interclass correlation coefficients",
    "Variable\tICC(1)\tICC(2)\tDesign effect",
    "Psychological need satisfaction\t0.12\t0.73\t2.10",
    "Autonomous motivation\t0.10\t0.71\t1.96",
    "Student wellness (T2)\t0.09\t0.69\t1.84",
    "Note: Design effect was calculated as 1 + (average cluster size - 1) × ICC(1).",
  ].join("\n");
  assert.equal(scanMultilevelIcc(explicitLinearDeffViolation).length, 3);

  const packedValidAve = [
    "Table 2. Overall reliability of the constructs and factor loadings",
    "Construct\tItems\tFactor loading\tSMC\tCronbach's alpha\tCR\tAVE",
    "Team creativity\tTC1\t0.910\t0.828\t0.926\t0.942\t0.731",
    "[36]\tTC2\t0.879\t0.773\t\t\t",
    "\tTC3\t0.876\t0.767\t\t\t",
    "\tTC4\t0.875\t0.766\t\t\t",
    "\tTC5 TC6\t0.802 0.782\t0.643 0.612\t\t\t",
  ].join("\n");
  assert.equal(scanSemReliabilityBounds(packedValidAve).length, 0);

  const packedCorruptedAve = packedValidAve.replace("\t0.731", "\t0.610");
  const packedHits = scanSemReliabilityBounds(packedCorruptedAve);
  assert.equal(packedHits.length, 1);
  assert.ok(packedHits[0]?.label.includes("k=6"));

  const stackedIndirectValid = [
    "Table 5. Results of the moderated mediation effect analysis.",
    "IC\tEffect\tSE\tt\tp\tLLCI\tULCI",
    "Direct effect\t0.22\t0.05\t4.41\t0.00\t0.12\t0.32",
    "Conditional indirect effects\tIFC\t\tEffect\tBootSE\tBootLLCI\tBootULCI",
    "VE1\tMEAN-SD\t\t0.12\t0.03\t0.06\t0.17",
    "VE2\tMEAN\t\t0.14\t0.03\t0.08\t0.20",
    "VE3\tMEAN+SD\t\t0.16\t0.04\t0.09\t0.24",
    "\t\t\tIndex\tBootSE\tBootLLCI\tBootULCI",
    "Index of moderated mediation\t\t\t0.02\t0.01\t0.01\t0.06",
    "Direct effect\t0.22\t0.05\t4.41\t0.00\t0.12\t0.32",
    "Conditional indirect effects\tFC\t\tEffect\tBootSE\tBootLLCI\tBootULCI",
    "VE1\tMEAN-SD\t\t0.10\t0.03\t0.04\t0.16",
  ].join("\n");
  assert.equal(scanSemIndirectEffects(stackedIndirectValid).length, 0);

  const realOutsideCi = [
    "Table 3. Conditional indirect effect analysis",
    "Level\tEffect\tBootSE\tBootLLCI\tBootULCI",
    "M - 1 SD\t-0.05\t0.03\t-0.11\t-0.08",
  ].join("\n");
  const indirectHits = scanSemIndirectEffects(realOutsideCi);
  assert.ok(indirectHits.some((f) => f.label.includes("outside its own confidence interval")));
});
