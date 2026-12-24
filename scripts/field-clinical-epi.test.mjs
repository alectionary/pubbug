import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeArr,
  computeRrr,
  computeNnt,
  computeRrFromRisks,
  computeLrNeg,
  computeDor,
  computeDorFromLrs,
  computeSomersDxyFromC,
  computeCFromSomersDxy,
  computeTotalNri,
  computeScaledBrier,
  computeLinsCcc,
  computeRepeatabilityCoeff,
  computeChi2UpperTail,
  scanEpiNntRiskClosure,
  scanEpiDiagnosticLrDor,
  scanEpiSurvivalKmClosure,
  scanEpiPredictionCalibration,
  scanEpiMetaForestClosure,
  scanEpiAgreementCccBa,
  scanFieldClinicalEpi,
} = tsReq("../src/lib/forensics/field-clinical-epi.ts");
const { scanClinicalAndMatrixTables } = tsReq("../src/lib/forensics/clinical-tables.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure Clinical Epidemiology & Biostatistics math helpers satisfy Altman, Bland, Harrell, Higgins, and Steyerberg identities", () => {
  assert.ok(Math.abs(computeArr(0.25, 0.15) - 0.1) < 1e-9);
  assert.ok(Math.abs(computeRrr(0.25, 0.15) - 0.4) < 1e-9);
  assert.ok(Math.abs(computeNnt(0.1) - 10) < 1e-9);
  assert.ok(Number.isNaN(computeNnt(0)));
  assert.ok(Math.abs(computeRrFromRisks(0.15, 0.25) - 0.6) < 1e-9);

  assert.ok(Math.abs(computeLrNeg(0.8, 0.9) - 2 / 9) < 1e-9);
  assert.ok(Math.abs(computeDor(0.8, 0.9) - 36) < 1e-9);
  assert.ok(Math.abs(computeDorFromLrs(8.0, 2 / 9) - 36) < 1e-9);

  assert.ok(Math.abs(computeSomersDxyFromC(0.75) - 0.5) < 1e-9);
  assert.ok(Math.abs(computeCFromSomersDxy(0.5) - 0.75) < 1e-9);
  assert.ok(Math.abs(computeTotalNri(0.12, 0.08) - 0.2) < 1e-9);
  assert.ok(Math.abs(computeScaledBrier(0.12, 0.24) - 0.5) < 1e-9);

  assert.ok(Math.abs(computeLinsCcc(0.9, 0.95) - 0.855) < 1e-9);
  assert.ok(Math.abs(computeRepeatabilityCoeff(1.0) - 1.959964 * Math.SQRT2) < 1e-6);

  assert.ok(Math.abs(computeChi2UpperTail(3.841459, 1) - 0.05) < 1e-4);
  assert.ok(Math.abs(computeChi2UpperTail(5.991465, 2) - 0.05) < 1e-4);
});

test("epi_nnt_risk_closure: catches NNT!=1/ARR, NNT<1, out-of-CI NNT, ARR!=|CER-EER|, and RRR mismatch (positive)", () => {
  const bad = [
    "The pooled relative risk corresponds to an absolute risk reduction of 3.6% and a number needed to treat (NNT) of 24.",
    "",
    "Table 2. Randomized clinical trial treatment effects",
    "Outcome\tCER (%)\tEER (%)\tARR (%)\tRRR (%)\tNNT (95% CI)",
    "Mortality\t20.0\t15.0\t5.0\t25.0\t12 (8 to 18)",
    "Stroke\t12.0\t8.0\t8.5\t33.3\t25 (15 to 40)",
    "Myocardial infarction\t10.0\t6.0\t4.0\t65.0\t25 (16 to 45)",
    "Impossible NNT\t50.0\t30.0\t20.0\t40.0\t0.20",
    "Out-of-CI NNT\t30.0\t20.0\t10.0\t33.3\t10 (14 to 22)",
  ].join("\n");
  const hits = scanEpiNntRiskClosure(bad);
  assert.ok(hits.length >= 6);
  assert.ok(hits.every((h) => h.detector === "epi_nnt_risk_closure"));
  assert.ok(hits.some((h) => /inline prose/.test(h.label)));
  assert.ok(hits.some((h) => /Mortality/.test(h.label) && /1 \/ ARR/.test(h.label)));
  assert.ok(hits.some((h) => /Stroke/.test(h.label) && /CER − EER/.test(h.label)));
  assert.ok(hits.some((h) => /Myocardial/.test(h.label) && /Relative risk reduction/.test(h.label)));
  assert.ok(hits.some((h) => /below 1/.test(h.label)));
  assert.ok(hits.some((h) => /outside its own finite 95% CI/.test(h.label)));
});

test("epi_nnt_risk_closure: 0 FPs on valid NNT tables, proportion vs percent vs per-1000 ARR, and infinity-crossing CIs (negative)", () => {
  const clean = [
    "Table 2. Randomized clinical trial summary",
    "Outcome\tCER (%)\tEER (%)\tARR (%)\tRRR (%)\tNNT (95% CI)",
    "Primary endpoint\t20.0\t15.0\t5.0\t25.0\t20 (12 to 45)",
    "Secondary endpoint\t10.0\t6.0\t4.0\t40.0\t25 (NNTB 15 to ∞ to NNTH 90)",
    "Proportion ARR row\t70.0\t10.0\t-0.60\t85.7\t1.67 (1.19-2.78)",
    "Small pct ARR row\t1.26\t0.50\t0.76\t60.3\t131",
    "",
    "Table 3. Screening benefit per 1,000 individuals",
    "Strategy\tARR\tNNT",
    "Treat positive\t6.54\t153 (87, 991)",
    "High benefit\t17.86\t56 (44, 83)",
  ].join("\n");
  assert.equal(scanEpiNntRiskClosure(clean).length, 0);
});

test("epi_diagnostic_lr_dor: catches LR-, DOR, and 2x2 TP/FP/FN/TN (both split and slash) contradictions (positive)", () => {
  const bad = [
    "Table 2. Single-center diagnostic accuracy study (STARD)",
    "Test\tSensitivity\tSpecificity\tLR+\tLR-\tDOR",
    "Assay A\t0.80\t0.90\t8.00\t0.55\t36.0",
    "Assay B\t0.80\t0.90\t8.00\t0.22\t12.0",
    "",
    "Table 3. Included 2x2 diagnostic counts",
    "Author\tTrue positive\tFalse positive\tFalse negative\tTrue negative\tSensitivity\tSpecificity\tAccuracy",
    "Zulian 2021\t37\t32\t7\t16\t84.09%\t37.33%\t57.61%",
    "Oura 2022\t1617\t22\t196\t237\t89.1%\t91.5%\t80.4%",
    "",
    "Table 4. Slash 2x2 diagnostic table",
    "Index\tTP/FP/FN/TN\tSensitivity (%)\tSpecificity (%)",
    "Marker X\t29/15/7/15\t80.6\t94.0",
  ].join("\n");
  const hits = scanEpiDiagnosticLrDor(bad);
  assert.ok(hits.length >= 5);
  assert.ok(hits.every((h) => h.detector === "epi_diagnostic_lr_dor"));
  assert.ok(hits.some((h) => /Negative likelihood ratio/.test(h.label)));
  assert.ok(hits.some((h) => /Diagnostic odds ratio/.test(h.label)));
  assert.ok(hits.some((h) => /Zulian 2021/.test(h.label) && /Specificity/.test(h.label)));
  assert.ok(hits.some((h) => /Oura 2022/.test(h.label) && /Accuracy/.test(h.label)));
  assert.ok(hits.some((h) => /Marker X/.test(h.label) && /Specificity/.test(h.label)));
});

test("epi_diagnostic_lr_dor: 0 FPs on valid STARD tables, decimal probs under (%) header, and pooled bivariate meta-analysis (negative)", () => {
  const clean = [
    "Table 1. Valid single-study STARD accuracy table",
    "Test\tTP\tFP\tFN\tTN\tSensitivity (%)\tSpecificity (%)\tLR+\tLR-\tDOR",
    "Study 1\t20\t4\t5\t79\t0.80 (0.59-0.93)\t0.95 (0.88-0.99)\t16.6\t0.21\t79.0",
    "Study 2\t37\t32\t7\t16\t84.09%\t33.33%\t1.26\t0.48\t2.64",
    "",
    "Table 2. Pooled bivariate random-effects meta-analysis summary (HSROC)",
    "Subgroup\tSensitivity\tSpecificity\tLR+\tLR-\tDOR",
    "Overall pooled\t0.82\t0.88\t6.10\t0.25\t35.2",
  ].join("\n");
  assert.equal(scanEpiDiagnosticLrDor(clean).length, 0);
});

test("epi_survival_km_closure: catches rising KM survival, falling CIF, rising number-at-risk, S+M!=100%, and out-of-CI median (positive)", () => {
  const bad = [
    "Table 2. Kaplan-Meier overall survival estimates",
    "Cohort\t1-year OS (%)\t3-year OS (%)\t5-year OS (%)",
    "Treatment\t82.0\t71.5\t78.4",
    "Number at risk\t120\t88\t95",
    "",
    "Table 3. Cumulative incidence of recurrence",
    "Group\t12-month cumulative incidence\t24-month cumulative incidence\t36-month cumulative incidence",
    "High risk\t18.5%\t29.0%\t21.2%",
    "",
    "Table 4. 5-year all-cause outcomes",
    "Arm\tOverall survival (%)\tAll-cause mortality (%)",
    "Arm A\t68.0\t22.0",
    "",
    "Table 5. Median survival",
    "Arm\tMedian OS (95% CI)",
    "Experimental\t14.2 (16.5-22.8)",
  ].join("\n");
  const hits = scanEpiSurvivalKmClosure(bad);
  assert.ok(hits.length >= 5);
  assert.ok(hits.every((h) => h.detector === "epi_survival_km_closure"));
  assert.ok(hits.some((h) => /survival increases/.test(h.label)));
  assert.ok(hits.some((h) => /Number at risk increases/.test(h.label)));
  assert.ok(hits.some((h) => /Cumulative incidence decreases/.test(h.label)));
  assert.ok(hits.some((h) => /do not sum to 100%/.test(h.label)));
  assert.ok(hits.some((h) => /Median survival lies outside/.test(h.label)));
});

test("epi_survival_km_closure: 0 FPs on valid KM, time-dependent AUC, conditional survival, and adjacent HR columns (negative)", () => {
  const clean = [
    "Table 1. Kaplan-Meier overall survival estimates",
    "Cohort\t1-year OS (%)\t3-year OS (%)\t5-year OS (%)\tMedian OS\tHR (95% CI)",
    "Treatment\t88.4\t74.2\t61.0\t36.9\t0.42 (0.18-0.99)",
    "Number at risk\t150\t112\t78\t-\t-",
    "",
    "Table 2. Time-dependent ROC discrimination",
    "Model\t1-year AUC (95% CI)\t3-year AUC (95% CI)\t5-year AUC (95% CI)",
    "DeepSurv\t0.693 (0.587-0.786)\t0.711 (0.658-0.767)\t0.742 (0.680-0.799)",
    "",
    "Table 3. Conditional survival estimates after surviving x years",
    "Horizon\t+1 year survived\t+3 years survived\t+5 years survived",
    "5-year conditional\t42.1%\t61.5%\t78.3%",
  ].join("\n");
  assert.equal(scanEpiSurvivalKmClosure(clean).length, 0);
});

test("epi_prediction_calibration: catches Brier>1, IPA>1, Somers D!=2C-1, NRI sum error, IDI>1, and O/E ratio mismatch (positive)", () => {
  const bad = [
    "In external validation, the Brier score was 1.38.",
    "",
    "Table 3. Clinical prediction model validation (TRIPOD)",
    "Model\tC-index\tSomers' D\tBrier score\tScaled Brier\tNRI\tNRI_events\tNRI_nonevents\tIDI\tObserved\tExpected\tO/E",
    "Model A\t0.780\t0.410\t1.15\t1.12\t0.320\t0.100\t0.080\t1.25\t40\t50\t1.15",
  ].join("\n");
  const hits = scanEpiPredictionCalibration(bad);
  assert.ok(hits.length >= 6);
  assert.ok(hits.every((h) => h.detector === "epi_prediction_calibration"));
  assert.ok(hits.some((h) => /Brier score outside/.test(h.label)));
  assert.ok(hits.some((h) => /Scaled Brier \/ IPA exceeds/.test(h.label)));
  assert.ok(hits.some((h) => /Somers' Dxy contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Total NRI contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /IDI\) outside/.test(h.label)));
  assert.ok(hits.some((h) => /O\/E ratio contradicts/.test(h.label)));
});

test("epi_prediction_calibration: 0 FPs on valid TRIPOD validation, percent Brier, scientific-notation Brier, and fold-change Brier (negative)", () => {
  const clean = [
    "The Brier score was 24.0% in validation, while rare-event Brier score was 7.06 × 10 −5 and 7.6×10⁻¹⁰; Brier score was 1.54- to 2.12-fold lower.",
    "",
    "Table 2. Clinical prediction validation",
    "Model\tHarrell's C-index\tSomers' D\tBrier score\tScaled Brier\tNRI\tNRI_events\tNRI_nonevents\tIDI\tObserved\tExpected\tO/E",
    "Model 1\t0.697\t0.395\t0.142\t0.28\t0.180\t0.110\t0.070\t0.045\t50\t50\t1.00",
  ].join("\n");
  assert.equal(scanEpiPredictionCalibration(clean).length, 0);
});

test("epi_meta_forest_closure: catches study weights!=100%, Events>Total, Event/N subtotal error, and Cochrane subgroup Chi2/p/I2 mismatch (positive)", () => {
  const bad = [
    "Test for subgroup differences: Chi² = 12.40, df = 1 (P = 0.45), I² = 20.0%.",
    "",
    "Table 3. Random-effects meta-analysis forest summary",
    "Study\tEvents\tTotal\tWeight (%)",
    "Smith 2020\t12\t50\t25.0",
    "Jones 2021\t18\t60\t30.0",
    "Lee 2022\t55\t50\t20.0",
    "Total\t70\t180\t100.0",
  ].join("\n");
  const hits = scanEpiMetaForestClosure(bad);
  assert.ok(hits.length >= 4);
  assert.ok(hits.every((h) => h.detector === "epi_meta_forest_closure"));
  assert.ok(hits.some((h) => /weights sum to/.test(h.label)));
  assert.ok(hits.some((h) => /Total Events\/N disagrees/.test(h.label)));
  assert.ok(hits.some((h) => /events exceed arm total N/.test(h.label)));
  assert.ok(hits.some((h) => /Cochrane subgroup heterogeneity/.test(h.label)));
  assert.ok(hits.some((h) => /Cochrane subgroup I²/.test(h.label)));
});

test("epi_meta_forest_closure: 0 FPs on valid RevMan forest tables, body-weight tables, and consistent subgroup Chi2 (negative)", () => {
  const clean = [
    "Test for subgroup differences: Chi² = 3.28, df = 2 (P = 0.19), I² = 39.0%.",
    "",
    "Table 2. Random-effects meta-analysis forest summary",
    "Study\tEvents\tTotal\tWeight (%)",
    "Smith 2020\t12\t50\t33.4",
    "Jones 2021\t18\t60\t36.6",
    "Lee 2022\t10\t50\t30.0",
    "Total\t40\t160\t100.0",
    "",
    "Table 3. Patient anthropometrics",
    "Group\tWeight (kg)\tBMI",
    "Arm A\t78.3\t26.1",
    "Arm B\t81.2\t27.4",
    "Total\t79.8\t26.8",
  ].join("\n");
  assert.equal(scanEpiMetaForestClosure(clean).length, 0);
});

test("epi_agreement_ccc_ba: catches |CCC|>|r|, CCC!=r*Cb, Cb>1, CCC outside CI, CR!=2.77*Sw, and prose BA SD_diff mismatch (positive)", () => {
  const bad = [
    "Bland-Altman analysis showed a mean bias of 1.20 ± 4.50 mmHg with 95% limits of agreement of -1.00 to 3.40 mmHg.",
    "",
    "Table 2. Method comparison agreement and repeatability",
    "Measure\tPearson r\tCb\tCCC (95% CI)\tWithin-subject SD\tRepeatability coefficient",
    "Metric A\t0.80\t0.90\t0.91 (0.85-0.95)\t2.00\t2.10",
    "Metric B\t0.90\t0.80\t0.88 (0.82-0.93)\t1.50\t4.16",
    "Metric C\t0.85\t1.15\t0.70 (0.75-0.88)\t1.00\t2.77",
  ].join("\n");
  const hits = scanEpiAgreementCccBa(bad);
  assert.ok(hits.length >= 6);
  assert.ok(hits.every((h) => h.detector === "epi_agreement_ccc_ba"));
  assert.ok(hits.some((h) => /\|CCC\| exceeds Pearson \|r\|/.test(h.label)));
  assert.ok(hits.some((h) => /CCC contradicts Pearson r × Cb/.test(h.label)));
  assert.ok(hits.some((h) => /Cb outside/.test(h.label)));
  assert.ok(hits.some((h) => /CCC lies outside its own 95% CI/.test(h.label)));
  assert.ok(hits.some((h) => /Repeatability Coefficient contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Prose Bland–Altman LoA half-width/.test(h.label)));
});

test("epi_agreement_ccc_ba: 0 FPs on valid Lin's CCC, Bland-Altman CR, and adjacent metric CI columns (negative)", () => {
  const clean = [
    "Bland-Altman analysis showed a mean bias of 1.20 ± 2.00 mmHg with 95% limits of agreement of -2.72 to 5.12 mmHg.",
    "",
    "Table 1. Method agreement summary",
    "Model\tCCC (95% CI)\tWeighted kappa (95% CI)\tPearson r\tCb\tWithin-subject SD\tRepeatability coefficient",
    "Gemini-2.5\t0.963 (0.951-0.973)\t0.824 (0.715-0.941)\t0.980\t0.983\t1.50\t4.16",
  ].join("\n");
  assert.equal(scanEpiAgreementCccBa(clean).length, 0);
});

test("Synthetic mutation recall suite (12 mutations across all 6 Field 6 detectors): 0% FP on clean baselines, 100% recall", () => {
  const cases = [
    {
      detector: "epi_nnt_risk_closure",
      clean: "The intervention yielded an absolute risk reduction of 4.0% and a number needed to treat (NNT) of 25.",
      mutated: "The intervention yielded an absolute risk reduction of 4.0% and a number needed to treat (NNT) of 14.",
    },
    {
      detector: "epi_nnt_risk_closure",
      clean: "Table 1. Trial\nOutcome\tCER (%)\tEER (%)\tARR (%)\tNNT\nDeath\t20.0\t12.0\t8.0\t13",
      mutated: "Table 1. Trial\nOutcome\tCER (%)\tEER (%)\tARR (%)\tNNT\nDeath\t20.0\t12.0\t15.0\t13",
    },
    {
      detector: "epi_diagnostic_lr_dor",
      clean: "Table 1. STARD diagnostic test\nTest\tSensitivity\tSpecificity\tLR+\tLR-\tDOR\nAssay\t0.80\t0.90\t8.00\t0.22\t36.0",
      mutated: "Table 1. STARD diagnostic test\nTest\tSensitivity\tSpecificity\tLR+\tLR-\tDOR\nAssay\t0.80\t0.90\t8.00\t0.65\t36.0",
    },
    {
      detector: "epi_diagnostic_lr_dor",
      clean: "Table 1. STARD 2x2 counts\nTest\tTP\tFP\tFN\tTN\tSensitivity (%)\tSpecificity (%)\nCRP\t37\t32\t7\t16\t84.09\t33.33",
      mutated: "Table 1. STARD 2x2 counts\nTest\tTP\tFP\tFN\tTN\tSensitivity (%)\tSpecificity (%)\nCRP\t37\t32\t7\t16\t84.09\t37.33",
    },
    {
      detector: "epi_survival_km_closure",
      clean: "Table 1. Kaplan-Meier survival\nGroup\t1-year OS (%)\t3-year OS (%)\t5-year OS (%)\nCohort A\t88.0\t74.0\t62.0",
      mutated: "Table 1. Kaplan-Meier survival\nGroup\t1-year OS (%)\t3-year OS (%)\t5-year OS (%)\nCohort A\t88.0\t74.0\t81.0",
    },
    {
      detector: "epi_survival_km_closure",
      clean: "Table 1. Kaplan-Meier risk table\nMetric\t0 months\t12 months\t24 months\nNumber at risk\t100\t78\t52",
      mutated: "Table 1. Kaplan-Meier risk table\nMetric\t0 months\t12 months\t24 months\nNumber at risk\t100\t78\t86",
    },
    {
      detector: "epi_prediction_calibration",
      clean: "Table 1. TRIPOD validation\nModel\tC-index\tSomers' D\tBrier score\nFull\t0.750\t0.500\t0.145",
      mutated: "Table 1. TRIPOD validation\nModel\tC-index\tSomers' D\tBrier score\nFull\t0.750\t0.320\t0.145",
    },
    {
      detector: "epi_prediction_calibration",
      clean: "Table 1. Reclassification\nModel\tNRI\tNRI_events\tNRI_nonevents\nNew\t0.210\t0.140\t0.070",
      mutated: "Table 1. Reclassification\nModel\tNRI\tNRI_events\tNRI_nonevents\nNew\t0.380\t0.140\t0.070",
    },
    {
      detector: "epi_meta_forest_closure",
      clean: "Table 1. Random-effects meta-analysis\nStudy\tEvents\tTotal\tWeight (%)\nA\t10\t50\t30.0\nB\t15\t60\t35.0\nC\t12\t50\t35.0\nTotal\t37\t160\t100.0",
      mutated: "Table 1. Random-effects meta-analysis\nStudy\tEvents\tTotal\tWeight (%)\nA\t10\t50\t30.0\nB\t15\t60\t35.0\nC\t12\t50\t15.0\nTotal\t37\t160\t100.0",
    },
    {
      detector: "epi_meta_forest_closure",
      clean: "Test for subgroup differences: Chi² = 2.44, df = 1 (P = 0.12), I² = 59.0%.",
      mutated: "Test for subgroup differences: Chi² = 2.44, df = 1 (P = 0.001), I² = 59.0%.",
    },
    {
      detector: "epi_agreement_ccc_ba",
      clean: "Table 1. Method agreement\nMeasure\tPearson r\tCb\tCCC\nFlow\t0.90\t0.92\t0.83",
      mutated: "Table 1. Method agreement\nMeasure\tPearson r\tCb\tCCC\nFlow\t0.80\t0.92\t0.91",
    },
    {
      detector: "epi_agreement_ccc_ba",
      clean: "Table 1. Bland-Altman repeatability\nMeasure\tWithin-subject SD\tRepeatability coefficient\nDiameter\t2.00\t5.54",
      mutated: "Table 1. Bland-Altman repeatability\nMeasure\tWithin-subject SD\tRepeatability coefficient\nDiameter\t2.00\t2.20",
    },
  ];

  let caught = 0;
  for (const c of cases) {
    assert.equal(scanFieldClinicalEpi(c.clean).length, 0, `Clean baseline FP for ${c.detector}`);
    const hits = scanFieldClinicalEpi(c.mutated).filter((h) => h.detector === c.detector);
    assert.ok(hits.length >= 1, `Mutation missed for ${c.detector}`);
    caught++;
  }
  assert.equal(caught, 12);
});

test("Disjoint -FP lane (clinical-tables.ts): fixes 5 structural FP classes across OA corpus with 0 TP loss", () => {
  const cleanEnDashAndHyphenCi = [
    "Table 2. Treatment effects (95% CI)",
    "Outcome\tEstimate (95% CI)\tP",
    "BMI Q1\t–7.3 (−13.4 to −1.2)\t0.02",
    "Postoperative pain\tSMD ‐0.30 (−0.51 to −0.09)\t0.017",
  ].join("\n");
  assert.equal(scanClinicalAndMatrixTables(cleanEnDashAndHyphenCi).findings.length, 0);

  const badDroppedMinusCi = [
    "Table 2. Treatment effects (95% CI)",
    "Outcome\tEstimate (95% CI)\tP",
    "Change at week 8\t4.81 (−10.31 to 0.70)\t0.09",
  ].join("\n");
  assert.ok(
    scanClinicalAndMatrixTables(badDroppedMinusCi).findings.some((f) => /outside its own 95% CI/.test(f.label)),
  );

  const clean2DecF1 = [
    "Table 2. Classification metrics",
    "Model\tAccuracy\tPPV\tSensitivity\tF1-score",
    "LMV\t0.93 [0.92–0.95]\t0.36 [0.26–0.47]\t0.55 [0.41–0.69]\t0.44 [0.42–0.45]",
    "Llama\t0.83\t0.66\t0.97\t0.79",
  ].join("\n");
  assert.equal(scanClinicalAndMatrixTables(clean2DecF1).findings.length, 0);

  const badF1ExceedsBound = [
    "Table 2. Classification metrics",
    "Model\tAccuracy\tPPV\tSensitivity\tF1-score",
    "IUC vs RUC\t0.929\t0.887\t0.883\t0.911",
  ].join("\n");
  assert.ok(
    scanClinicalAndMatrixTables(badF1ExceedsBound).findings.some((f) => /harmonic upper bound/.test(f.label)),
  );

  const cleanRelSensAndAdjOrCi = [
    "Table 3. Diagnostic meta-analysis",
    "Analysis\tSpecificity (95% CI)\tLR+ (95% CI)\tRelative sensitivity (95% CI)\tPooled logit (AUC) (95% CI)",
    "Overall\t0.38 (0.25–0.53)\t1.27 (0.92–1.73)\t0.784 (0.562–1.094)\t0.90 (0.56–1.24)",
    "",
    "Table 4. Autoantibody table",
    "Marker\tPPV\tNPV\tOdds ratio (95% CI)",
    "Isolated Ro52\t0.4\t0.5\t0.6 (0.3–1.2)",
  ].join("\n");
  assert.equal(scanClinicalAndMatrixTables(cleanRelSensAndAdjOrCi).findings.length, 0);

  const badProbCiAbove1 = [
    "Table 3. Diagnostic performance",
    "Model\tAUROC (95% CI)\tSpecificity",
    "MeltPro\t0.96 (0.91–1.02)\t0.88",
  ].join("\n");
  assert.ok(
    scanClinicalAndMatrixTables(badProbCiAbove1).findings.some((f) => /exceeds 1\.00/.test(f.label)),
  );

  const cleanAlleleAndRowNAndSubcols = [
    "Table 1. Baseline characteristics (mean (SD) or n (%))",
    "Characteristic\tTotal (N = 69)\tCorticosteroids (n = 38)\tPlacebo (n = 31)",
    "Male sex\t69\t29 (76)\t20 (65)",
    "ODI (%)\t52 (11)\t51 (12)\t53 (10)",
    "",
    "Table 2. Genetic allele frequencies",
    "Allele\tControls (n = 185) (%)\tCases (n = 150) (%)",
    "G allele\t102 (27.57)\t90 (30.00)",
    "",
    "Table 3. Spanning arm sub-columns",
    "Variable\tTotal (N = 909)\tAsymptomatic (n = 532)\t\tSymptomatic (n = 377)\t",
    "Female\t570 (62.7%)\t71 (53.4%)\t262 (65.7%)\t90 (56.6%)\t147 (67.4%)",
  ].join("\n");
  assert.equal(scanClinicalAndMatrixTables(cleanAlleleAndRowNAndSubcols).findings.length, 0);

  const badArmSumMismatch = [
    "Table 1. Cohort counts",
    "Characteristic\tTotal (N = 78)\tGroup A (n = 51)\tGroup B (n = 27)",
    "CCB, n (%)\t60 (76.9%)\t36 (70.6%)\t20 (74.1%)",
  ].join("\n");
  assert.ok(
    scanClinicalAndMatrixTables(badArmSumMismatch).findings.some((f) => /Total count does not equal sum/.test(f.label)),
  );

  const cleanEuroCommaAndQuartileRows = [
    "Table 1. Baseline characteristics",
    "Variable\tNon-rescue (n = 216)\tRescue (n = 100)",
    "Male n (%)\t135 (62,5)\t60 (60,0)",
    "",
    "Table 2. Quartile regression",
    "Quartile\tOR (95% CI)",
    "Q3\t2.90 (0.58-2.18)",
  ].join("\n");
  const summaryOrdHits = scanClinicalAndMatrixTables(cleanEuroCommaAndQuartileRows).findings.filter((f) =>
    /Median sits outside/.test(f.label),
  );
  assert.equal(summaryOrdHits.length, 0);

  const badMedianIqr = [
    "Table 1. Continuous biomarker (median, Q1-Q3)",
    "Variable\tDeath (median, IQR)\tAlive (median, IQR)",
    "CD68 (hotspot)\t514.00 (222.00-368.00)\t210.00 (150.00-290.00)",
  ].join("\n");
  assert.ok(
    scanClinicalAndMatrixTables(badMedianIqr).findings.some((f) => /Median sits outside/.test(f.label)),
  );
});

test("runDeterministicAudit wires scanFieldClinicalEpi cleanly and preserves EXAMPLE_TEXT 2 leads with 0 Field 6 hits", async () => {
  const exampleText =
    "Example only. For the 12 students, M = 3.43, n = 12. The test gave t(28) = 1.20, p = .004.";
  const exReport = await runDeterministicAudit(exampleText);
  assert.equal(exReport.coverage.detectorErrors.length, 0);
  assert.equal(scanFieldClinicalEpi(exampleText).length, 0);
  assert.equal(exReport.totalFlags, 2);

  const epiSample =
    "The pooled risk ratio corresponds to an absolute risk reduction of 3.6% and a number needed to treat (NNT) of 24.";
  const epiReport = await runDeterministicAudit(epiSample);
  assert.equal(epiReport.coverage.detectorErrors.length, 0);
  assert.ok(epiReport.advancedChecks.some((f) => f.detector === "epi_nnt_risk_closure"));
});

test("field-clinical-epi.ts: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve(import.meta.dirname, "../src/lib/forensics/field-clinical-epi.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+.*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  assert.ok(imports.every((i) => i.startsWith(".")));
  assert.equal(/^\s*\/\//m.test(src), false, "Inline // comments are disallowed");
  assert.equal(/\/\*/.test(src), false, "Inline /* */ comments are disallowed");
});
