import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  fisherAtanh,
  computeFisherZDiff,
  computeFisherRCi,
  computeCorrelationDet3,
  computeCorrelationTriangleBounds,
  computeSteigerZ,
  computeDunnClarkZ,
  computeMengRosenthalRubinZ,
  computeWilliamsT,
  computeHotellingT,
  scanFisherRDiff,
  scanFisherRCi,
  scanSteigerDepCorr,
  scanCorrRToR2,
  scanPsychometricsWave16Corr,
} = tsReq("../src/lib/forensics/psychometrics-wave16-corr.ts");
const { runLogicChecks } = tsReq("../src/lib/forensics/logic-checks.ts");
const { runStatCheck } = tsReq("../src/lib/forensics/statcheck.ts");

test("Pure Wave 16 correlation math helpers satisfy Fisher, Steiger, MRR, Williams, Hotelling, and triangle identities", () => {
  assert.ok(Math.abs(fisherAtanh(0.5) - 0.5493061443) < 1e-7);
  assert.ok(Number.isNaN(fisherAtanh(1)));
  assert.ok(Number.isNaN(fisherAtanh(-1.05)));

  const zDiff = computeFisherZDiff(0.399, 505, 0.156, 347);
  assert.ok(Math.abs(zDiff - 3.7885) < 1e-3);
  const zFieller = computeFisherZDiff(0.399, 505, 0.156, 347, "fieller");
  assert.ok(zFieller < zDiff);
  const zBw = computeFisherZDiff(0.399, 505, 0.156, 347, "bonett_wright");
  assert.ok(zBw < zDiff);
  assert.ok(Number.isNaN(computeFisherZDiff(0.5, 3, 0.2, 50)));

  const ci = computeFisherRCi(0.59, 5);
  assert.ok(ci !== null);
  assert.ok(Math.abs(ci.lo - -0.6095) < 1e-3);
  assert.ok(Math.abs(ci.hi - 0.9682) < 1e-3);
  assert.equal(computeFisherRCi(1.0, 50), null);

  const steiger = computeSteigerZ(0.369, 0.203, 0.524, 145);
  const dc = computeDunnClarkZ(0.369, 0.203, 0.524, 145);
  const mrr = computeMengRosenthalRubinZ(0.369, 0.203, 0.524, 145);
  const wil = computeWilliamsT(0.369, 0.203, 0.524, 145);
  const hot = computeHotellingT(0.369, 0.203, 0.524, 145);
  assert.ok(Math.abs(mrr - 2.139) < 0.01);
  assert.ok(Math.abs(steiger - 2.14) < 0.05);
  assert.ok(Math.abs(dc - 2.14) < 0.05);
  assert.ok(Math.abs(wil - 2.17) < 0.05);
  assert.ok(Math.abs(hot - 2.17) < 0.05);

  const bounds = computeCorrelationTriangleBounds(0.8, 0.8);
  assert.ok(bounds !== null);
  assert.ok(Math.abs(bounds.lo - 0.28) < 1e-6);
  assert.ok(Math.abs(bounds.hi - 1.0) < 1e-6);
  assert.ok(computeCorrelationDet3(0.8, -0.3, 0.8) < 0);
  assert.ok(computeCorrelationDet3(0.8, 0.5, 0.8) > 0);
});

test("psych_fisher_r_diff: flags impossible Fisher z, p-value mismatch, and stacked/prose discrepancies (positive)", () => {
  const badTable = [
    "Table 2. Independent subgroup correlation comparisons (Fisher's r-to-z test)",
    "Index\tGroup A r (n = 100)\tGroup B r (n = 100)\tFisher z\tp value",
    "Marker 1\t0.60\t0.10\t1.20\t0.230",
    "Marker 2\t0.50\t0.45\t0.45\t0.012",
  ].join("\n");
  const tblHits = scanFisherRDiff(badTable);
  assert.ok(tblHits.some((h) => h.detector === "psych_fisher_r_diff" && /Marker 1/.test(h.label)));
  assert.ok(tblHits.some((h) => h.detector === "psych_fisher_r_diff" && /Marker 2/.test(h.label)));

  const badStack = [
    "DFA1 vs PTH—by cardiac involvement (between-group test: Fisher z p = 0.002)\t\t\t\t",
    "No cardiac involvement\t274\t−0.228\t0.0001\t−0.337 to −0.113",
    "Cardiac involvement\t84\t−0.078\t0.483\t−0.288 to 0.139",
  ].join("\n");
  const stackHits = scanFisherRDiff(badStack);
  assert.equal(stackHits.length, 1);
  assert.equal(stackHits[0]?.severity, "CRITICAL");

  const badProse =
    "The correlation was higher in men (r = 0.72, n = 120) than in women (r = 0.20, n = 120), Fisher's z = 1.15, p = 0.250.";
  const proseHits = scanFisherRDiff(badProse);
  assert.equal(proseHits.length, 1);
  assert.equal(proseHits[0]?.detector, "psych_fisher_r_diff");
});

test("psych_fisher_r_diff: 0 FPs on valid Fisher z tables, partial correlations, single atanh(r), and Bonferroni-adjusted p (negative)", () => {
  const cleanText = [
    "Table 3. Subgroup Spearman correlations and Fisher z comparison",
    "Index\tBRAF+ ρ\tBRAF− ρ\tFisher z\tP value",
    "NLR\t0.399\t0.156\t3.777\t< 0.001",
    "SII\t0.416\t0.179\t3.739\t< 0.001",
    "LMR\t−0.281\t−0.242\t−0.595\t0.552",
    "BRAF-positive n = 505, BRAF-negative n = 347. Spearman ρ.",
    "",
    "Table 4. Subgroup Fisher z comparison with embedded CI",
    "Marker\tNormal Weight (n = 89), Rho (95% CI); p\tOverweight/Obese (n = 61), Rho (95% CI); p\tp for Difference (Fisher z)",
    "CRP\t−0.05 (−0.26 to 0.16); 0.64\t−0.11 (−0.36 to 0.14); 0.38\t0.71",
    "SII\t0.67 (0.52 to 0.78); <0.001\t0.62 (0.41 to 0.76); <0.001\t0.63",
    "",
    "DFA1 vs PTH—by cardiac involvement (between-group test: Fisher z p = 0.224)\t\t\t\t",
    "No cardiac involvement\t274\t−0.228\t0.0001\t−0.337 to −0.113",
    "Cardiac involvement\t84\t−0.078\t0.483\t−0.288 to 0.139",
    "",
    "Table 5. Single-correlation Fisher z transform",
    "Pair\tr\tFisher z\tp value",
    "A-B\t0.38\t0.40\t0.020",
    "",
    "In the sensitivity analysis, partial Spearman correlations were compared (r = 0.45, n = 100 vs r = 0.10, n = 100), Fisher's z = 2.10, Bonferroni-adjusted p = 0.18.",
    "The LF/HF correlation was stronger without cardiac involvement (r = 0.307, p = 0.001, n = 119) than with cardiac involvement (r = 0.026, p = 0.889, n = 31), Fisher's z = 1.38, p = 0.167.",
  ].join("\n");
  assert.equal(scanFisherRDiff(cleanText).length, 0);
});

test("psych_fisher_r_ci: flags out-of-bounds, non-containment, off-center Fisher-z midpoint, and impossible width (positive)", () => {
  const badSamples = [
    "Table 5. Day-pair correlations\nPair\tn\tr\t95% CI\tp\nW1 D5/W2 D1\t5\t+0.59\t0.61 to +0.97\t0.290",
    "At Day 42, correlations were r = −0.81 (95% CI [−0.87, 0.72]) for the APPLY sample.",
    "Diagnostic delay correlated with a lower communication score (r = 0.28, 95% CI −0.42 to −0.13, p < 0.001).",
    "Table 2. Concurrent validity\nMeasure\tPearson's r (r, p) [95%CI]\nNOD (n = 40)\t0.900 *** (<0.001) [0.887, 0.965]",
    "The Pearson correlation was r(98) = 0.40, 95% CI [0.37, 0.43], p < 0.001.",
    "The correlation was r = 0.55, 95% CI [0.20, 1.25].",
  ];
  for (const sample of badSamples) {
    const hits = scanFisherRCi(sample);
    assert.ok(hits.length >= 1, `Expected hit on: ${sample}`);
    assert.ok(hits.every((h) => h.detector === "psych_fisher_r_ci"));
  }
});

test("psych_fisher_r_ci: 0 FPs on valid Fisher/Spearman CIs, bootstrap CIs, simulation parameters, and adjacent d(95% CI) columns (negative)", () => {
  const cleanText = [
    "Table 1. Valid Spearman and Pearson correlation CIs",
    "Comparison\tρ (Rho)\t95% CI\tp-Value",
    "Endoscopy vs CT (n = 146)\t0.63\t0.50 to 0.74\t<0.0001",
    "Endoscopy vs LMS\t0.76\t0.63 to 0.86\t<0.0001",
    "",
    "Table 2. Effect size table where r is adjacent to Cohen's d (95% CI)",
    "Domain\tr\tCohen's d (95% CI)",
    "Knowledge\t0.67\t0.71 (-0.06 to 1.48)",
    "Hand\t0.93\t1.48 (0.71-2.25)",
    "",
    "Using 5,000 BCa bootstrap resamples, the correlation was r = 0.72, 95% CI [0.51, 0.82].",
    "The difference reversed in favor of MELO at N = 150 and ρ = 0.80, 95% CI [−0.0138, −0.0044].",
    "Correlation was present in both sexes (women ρ = 0.57, 95% CI 0.45–0.66; men ρ = 0.49, 95% CI 0.14–0.75, n = 29).",
    "Subgroup correlation without cardiac involvement (r = −0.228, p = 0.0001, n = 274) vs with cardiac involvement (r = −0.078, 95% CI −0.288 to 0.139, p = 0.483, n = 84).",
  ].join("\n");
  assert.equal(scanFisherRCi(cleanText).length, 0);
});

test("psych_steiger_dep_corr: flags Steiger/MRR/Williams statistic & p-value mismatches in tables and prose (positive)", () => {
  const badMengTable = [
    "Table 5. Two-tailed dependent-correlation (Meng) comparisons.",
    "Comparison\tr1\tr2\tr12\tN\tMeng z\tTwo-Tailed p",
    "M–L (Total)\t0.369\t0.203\t0.524\t145\t4.150\t0.001",
    "S–L (Total)\t0.227\t0.203\t0.080\t145\t0.217\t0.012",
  ].join("\n");
  const mengHits = scanSteigerDepCorr(badMengTable);
  assert.ok(mengHits.some((h) => h.detector === "psych_steiger_dep_corr" && /M[-–]L/.test(h.label)));
  assert.ok(mengHits.some((h) => h.detector === "psych_steiger_dep_corr" && /S[-–]L/.test(h.label)));

  const badWilliamsTable = [
    "Table 6. Dependent correlation comparison using Williams' t test (cocor)",
    "Outcomes\tWilliams t\tdf\tp",
    "BBT vs UEFM\t2.450\t40\t0.280",
  ].join("\n");
  const wilHits = scanSteigerDepCorr(badWilliamsTable);
  assert.equal(wilHits.length, 1);

  const badProse =
    "Using Steiger's test for dependent correlations (N = 145, r12 = 0.369, r13 = 0.203, r23 = 0.524), the difference was Z = 0.55 (p = 0.582).";
  const proseHits = scanSteigerDepCorr(badProse);
  assert.equal(proseHits.length, 1);

  const badParenZ =
    "Steiger's Z of 2.82 (p = 0.340) indicated a large discrepancy.";
  assert.equal(scanSteigerDepCorr(badParenZ).length, 1);
});

test("psych_steiger_dep_corr: 0 FPs on valid Meng/Williams tables, toxicology Williams trend tests, and zero overlap with statcheck (negative)", () => {
  const cleanText = [
    "Table 5. Direction-harmonized two-tailed dependent-correlation (Meng) comparisons.",
    "Comparison\tr1\tr2\tr12\tN\tMeng z\tTwo-Tailed p\tAdjustment",
    "S–M (Total)\t0.227\t0.369\t0.113\t145\t−1.364\t0.173\tUnadjusted",
    "S–L (Total)\t0.227\t0.203\t0.080\t145\t0.217\t0.828\tUnadjusted",
    "M–L (Total)\t0.369\t0.203\t0.524\t145\t2.139\t0.032\tUnadjusted",
    "",
    "Table 6. Williams' t dependent correlation test",
    "Outcomes\tΔρ\t95% CI for Δρ\tWilliams t\tdf\tp\tBH-Adjusted p",
    "BBT versus UEFM\t0.001\t[−0.32, 0.52]\t0.003\t11\t0.997\t0.997",
    "MAL-AOU versus MAL-QOM\t0.19\t[−0.02, 0.86]\t2.126\t11\t0.057\t0.086",
    "",
    "Brain weight, non-perfused offspring (g)\t\tWilliams' test\t\tDunnett's test",
    "Dose\tMean ± SD\tWilliams t\tdf\tp",
    "10 mg/kg\t1.954 ± 0.022\t3.105\t87\t0.3164",
    "",
    "Using Steiger's test (N = 145, r12 = 0.369, r13 = 0.203, r23 = 0.524), the difference was Z = 2.14, p = 0.032.",
  ].join("\n");
  assert.equal(scanSteigerDepCorr(cleanText).length, 0);

  const statcheckOverlapCase = "Steiger's test yielded z = 2.82, p = 0.340.";
  assert.ok(runStatCheck(statcheckOverlapCase).length >= 1);
  assert.equal(scanSteigerDepCorr(statcheckOverlapCase).length, 0);
});

test("psych_corr_r_to_r2: flags bivariate r vs r²/R² errors and 3-variable correlation-triangle violations (positive)", () => {
  const badTable = [
    "Table 2. Bivariate correlation analysis between automated and manual methods.",
    "S. No\tParameter\tR\tR 2\tAnova (p value)",
    "2\tEnd diastolic volume\t0.92\t0.81\t< 0.001",
    "5\tMitral regurgitation\t0.92\t0.88\t< 0.001",
  ].join("\n");
  const tblHits = scanCorrRToR2(badTable);
  assert.equal(tblHits.length, 2);
  assert.ok(tblHits.every((h) => h.detector === "psych_corr_r_to_r2"));

  const badProseR2 =
    "The pressure gradient across the LVOT demonstrated near-perfect alignment (R = 0.99, R 2 = 0.873, p < 0.001).";
  assert.equal(scanCorrRToR2(badProseR2).length, 1);

  const badSharedVar =
    "Trait anxiety and stress were positively correlated (r = 0.40, explaining 35% of the variance).";
  assert.equal(scanCorrRToR2(badSharedVar).length, 1);

  const badTriangleIdx =
    "In the full sample, the three pairwise correlations were r12 = 0.85, r23 = 0.85, and r13 = -0.20.";
  const triIdxHits = scanCorrRToR2(badTriangleIdx);
  assert.equal(triIdxHits.length, 1);
  assert.equal(triIdxHits[0]?.severity, "CRITICAL");

  const badTriangleNamed =
    "In the same cohort, the correlation between Anxiety and Depression was r = 0.82, between Depression and Stress was r = 0.84, and between Anxiety and Stress was r = -0.15.";
  assert.equal(scanCorrRToR2(badTriangleNamed).length, 1);
});

test("psych_corr_r_to_r2: 0 FPs on valid bivariate r/R², multiple-regression R², approximate shared variance, and pairwise-deleted triples (negative)", () => {
  const cleanText = [
    "Table 1. Bivariate convergent validity",
    "Measure\tScale\tPearson r\tSpearman ρ\tR2\t95% CI\tp-value",
    "WST-Q-M-A\tFEW\t0.754\t0.751\t0.569\t[0.52, 0.89]\t< 0.01",
    "WST-Q-P-A\tFEW\t0.864\t0.861\t0.746\t[0.69, 0.94]\t< 0.01",
    "",
    "Table 2. Hierarchical multiple linear regression with 4 predictors",
    "Predictor\tr\tR2\tAdjusted R2",
    "Age\t0.22\t0.41\t0.39",
    "",
    "Depression correlated with fatigue (r = .505, corresponding to approximately 25% shared variance).",
    "In multiple regression with three covariates, age correlated with income (r = 0.25, R2 = 0.44).",
    "In the full sample, r12 = 0.70, r23 = 0.65, and r13 = 0.40.",
    "With pairwise deletion due to missing data, r12 = 0.85, r23 = 0.85, and r13 = -0.20.",
  ].join("\n");
  assert.equal(scanCorrRToR2(cleanText).length, 0);
});

test("Wave 16 mutation recall: 0% FP on clean baselines and 100% recall across all 4 detectors", () => {
  const cleanBaselines = [
    [
      "Table 1. Fisher r-to-z group comparison",
      "Marker\tGroup 1 r (n = 150)\tGroup 2 r (n = 150)\tFisher z\tp value",
      "X1\t0.55\t0.25\t3.10\t0.002",
    ].join("\n"),
    "In the validation sample, r(98) = 0.60, 95% CI [0.46, 0.71], p < 0.001.",
    [
      "Table 2. Meng-Rosenthal-Rubin dependent correlation comparison",
      "Pair\tr1\tr2\tr12\tN\tMeng z\tTwo-Tailed p",
      "A–B\t0.369\t0.203\t0.524\t145\t2.139\t0.032",
    ].join("\n"),
    [
      "Table 3. Bivariate correlation and variance explained",
      "Scale\tPearson r\tR2",
      "S1\t0.800\t0.640",
    ].join("\n"),
    "Pairwise correlations on the same sample were r12 = 0.75, r23 = 0.75, and r13 = 0.45.",
  ];
  for (const clean of cleanBaselines) {
    assert.equal(scanPsychometricsWave16Corr(clean).length, 0);
  }

  const mutations = [
    {
      detector: "psych_fisher_r_diff",
      text: [
        "Table 1. Fisher r-to-z group comparison",
        "Marker\tGroup 1 r (n = 150)\tGroup 2 r (n = 150)\tFisher z\tp value",
        "X1\t0.55\t0.25\t0.90\t0.368",
      ].join("\n"),
    },
    {
      detector: "psych_fisher_r_ci",
      text: "In the validation sample, r(98) = 0.60, 95% CI [0.65, 0.79], p < 0.001.",
    },
    {
      detector: "psych_fisher_r_ci",
      text: "In the validation sample, r(98) = 0.60, 95% CI [0.58, 0.62], p < 0.001.",
    },
    {
      detector: "psych_steiger_dep_corr",
      text: [
        "Table 2. Meng-Rosenthal-Rubin dependent correlation comparison",
        "Pair\tr1\tr2\tr12\tN\tMeng z\tTwo-Tailed p",
        "A–B\t0.369\t0.203\t0.524\t145\t0.420\t0.674",
      ].join("\n"),
    },
    {
      detector: "psych_corr_r_to_r2",
      text: [
        "Table 3. Bivariate correlation and variance explained",
        "Scale\tPearson r\tR2",
        "S1\t0.800\t0.490",
      ].join("\n"),
    },
    {
      detector: "psych_corr_r_to_r2",
      text: "Pairwise correlations on the same sample were r12 = 0.75, r23 = 0.75, and r13 = -0.25.",
    },
  ];
  let detected = 0;
  for (const m of mutations) {
    const hits = scanPsychometricsWave16Corr(m.text);
    assert.ok(
      hits.some((h) => h.detector === m.detector),
      `Mutation missed for ${m.detector}`,
    );
    detected++;
  }
  assert.equal(detected, mutations.length);
});

test("Wave 16 triage logic hardening: skips unspecified-CI Spearman right-skewed CI while keeping dropped-minus-sign and explicit Fisher-z violations", () => {
  const spearmanUnspecified =
    "Table 2. Correlation analysis (n = 40)\nMetric\tSpearman's ρ\t95% CI\nPressure\t0.900\t[0.887, 0.965]";
  assert.equal(scanPsychometricsWave16Corr(spearmanUnspecified).length, 0);

  const droppedMinusSign =
    "Results showed strong negative correlation (r = -0.81, 95% CI [-0.87, 0.72]).";
  assert.ok(
    scanPsychometricsWave16Corr(droppedMinusSign).some((f) => f.detector === "psych_fisher_r_ci"),
  );

  const explicitFisherSpearmanBad =
    "Using Fisher r-to-z transformation, Spearman's ρ = 0.900, 95% CI [0.887, 0.965].";
  assert.ok(
    scanPsychometricsWave16Corr(explicitFisherSpearmanBad).some(
      (f) => f.detector === "psych_fisher_r_ci",
    ),
  );
});

test("logic-checks FP hardening: eliminates Unicode sci-p, -log10 p, partial eta2_p, Heywood r, PK AUC, sex-pct cross-pair, attrition citations, and duprow FPs with 0 TP loss", () => {
  const cleanFpCases = [
    "Group difference (t(402) = −3.61, p = 3.46 × 10⁻⁴), SKCM (p = 1.3e‐61), ABI (P = 4.60 × 10⁻ 22), CD4+ T cells (r = 0.72; p = 10 −19).",
    "Pathway enrichment (−log 10 adjusted p = 3.0). Main effect F(1,13) = 35.77, p < .001 and ƞ 2 p = 73.",
    "The inter-factor correlation was excessively high (r = 1.012), indicating statistical non-distinguishability; another pair exceeded unity (r = 1.014).",
    "Cabozantinib arm showed higher symptom burden (AUC=10.2) versus mitoxantrone-prednisone (AUC=8.7; difference: 1.5, p=0.024).",
    "Among participants, 44.14% were male, 55.86% were female, 84.98% were college students. Positive attitude for girls (99.6%) and boys (98.3%).",
    "In the men's network, 26 of 45 possible edges (57.8%) were non-zero, whereas in the women's network, 28 of 45 possible edges (62.2%) were non-zero.",
    "Based on network analysis (21 core nodes and 231 total parameters [24]), patients were excluded [25].",
    "Stereotypes Climate (ST_L2)\t−0.20***\t0.05\t−4\t<0.001\nSC Climate (SC_L2)\t0.20***\t0.05\t4\t<0.001",
    "Jump\tDevice\tn\tBias (cm)\t95% LoA (cm)\tICC(2,1)\t95% CI\tSEM (cm)\tMDC 95 (cm)\nDevice\tJump\tn\tBias S2-S1 (cm)\t95% LoA (cm)\tICC(2,1)\t95% CI\tSEM (cm)\tMDC 95 (cm)\tCV%",
    "Cardiopulmonary function\t5\t115\t114\t0.59 (0.20 to 0.99)\t51\t0.08\t2.94\nRegion\tOver all\t5\t115\t114\t0.59 (0.20 to 0.99)\t51\t0.08\t2.94",
    "Easy to do\tNo Yes\t0 (0.0)\t64 (100.0)\nComfortable\tNo Yes\t0 (0.0)\t64 (100.0)",
    "PCC-AAL82\t0.71\t[0.42, 0.87]\t< 0.001\nmPFC-AAL8\t0.71\t[0.42, 0.87]\t< 0.001",
    "Item4\t4\t4\t4\t4\t4\t3\t13\t1\t14\t1.00\tperfect\nItem6\t4\t4\t4\t4\t4\t3\t13\t1\t14\t1.00\tperfect",
    "TT\t1\tCMJ\t0.423\t−0.650\t<0.001\nCMJ\t1\tTT\t0.423\t−0.650\t<0.001",
  ].join("\n");
  assert.equal(runLogicChecks(cleanFpCases).length, 0);

  const preservedTps = [
    "Direct effect on NSSI (β = -0.02, p = -0.15, 95% CI: −0.34, 0.29).",
    "Consumer emotions [F(1,113) = 1.80, p = 1.18].",
    "Main effect of session was not significant (p = 4.14).",
    "Effect sizes were similar for students (r = 1.31, p < 0.01) and general population (rr = 1.35, p < 0.01).",
    "The scale demonstrated significant discrimination (AUC = 85, p < .001, 95% CI: .77, .93).",
    "The cohort was 64.0% male and 48.0% female.",
    "A minimum sample size of 100 participants is required for EFA. Considering an anticipated attrition rate of 20.00%, at least 120 participants were necessary.",
    "AIC\t4621.763\t1875.429\t4412.355\t1863.381\nBIC\t4621.763\t1875.429\t4412.355\t1863.381",
  ].join("\n");
  const tpHits = runLogicChecks(preservedTps);
  assert.ok(tpHits.some((h) => h.reported === "p = -0.15"));
  assert.ok(tpHits.some((h) => h.reported === "p = 1.18"));
  assert.ok(tpHits.some((h) => h.reported === "p = 4.14"));
  assert.ok(tpHits.some((h) => h.reported === "r = 1.31"));
  assert.ok(tpHits.some((h) => h.reported === "AUC = 85"));
  assert.ok(tpHits.some((h) => h.detector === "percentage_sum_overflow"));
  assert.ok(tpHits.some((h) => h.detector === "attrition_inflation"));
  assert.ok(tpHits.some((h) => h.detector === "duplicate_numeric_row"));
});

test("psychometrics-wave16-corr: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve("src/lib/forensics/psychometrics-wave16-corr.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+.*from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  assert.ok(imports.length > 0);
  assert.ok(imports.every((imp) => imp?.startsWith(".")));
  assert.equal(/^\s*\/\//m.test(src), false);
  assert.equal(/\/\*/.test(src), false);
  assert.equal(scanPsychometricsWave16Corr("").length, 0);
});
