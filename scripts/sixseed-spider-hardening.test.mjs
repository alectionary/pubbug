import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { scanMolbioViabilityElisaBounds } = tsReq(
  "../src/lib/forensics/field-molbio-struct.ts",
);
const { scanClinicalPhysioMetabolic } = tsReq(
  "../src/lib/forensics/field-bayesian-trials.ts",
);
const {
  scanClinicalAndMatrixTables,
  scanSummaryTableChiSquare,
  scanTableCountPercentAndArmSums,
  scanRowDenominatorCountPercentTables,
  scanPooledSdVarianceTables,
  scanSummaryOrderingTables,
  scanTabularOutOfRangePValues,
  scanProseRatioCiBounds,
  scanCorrelationMatrices,
  parseTablesFromText,
} = tsReq("../src/lib/forensics/clinical-tables.ts");
const { scanNumbers } = tsReq("../src/lib/forensics/numbers.ts");
const { runLogicChecks } = tsReq("../src/lib/forensics/logic-checks.ts");
const { scanSymmetricCiMidpoint } = tsReq("../src/lib/forensics/advanced.ts");
const { scanOmicsDegFdrClosure } = tsReq("../src/lib/forensics/field-eng-omics.ts");
const { scanMultipleTestingAdjustments } = tsReq(
  "../src/lib/forensics/peer-closures.ts",
);
const { analyzeCsvText } = tsReq("../src/lib/forensics/xray-sheet.ts");

test("1. molbio_viability_elisa_bounds skips epidemiological mortality counts while catching bioassay >100%", () => {
  const epiText = [
    "Table 1. All-cause and CVD mortality in Massachusetts death registry",
    "Sex\tAll-cause mortality (N = 707,836)\tCVD mortality (N = 236,320)",
    "Male\t325,433 (46.0%)\t108,846 (46.1%)",
    "Female\t382,389 (54.0%)\t127,468 (53.9%)",
    "",
    "Table 2. Excess mortality by urbanization",
    "Region\tObserved deaths\tExpected mortality\tExcess deaths",
    "Large Metro\t77,957\t86,441\t8,484",
  ].join("\n");
  assert.equal(scanMolbioViabilityElisaBounds(epiText).length, 0);

  const assayText = [
    "Table 1. MTT cell viability and cell death assay",
    "Treatment\tCell viability (%)\tCell death (%)",
    "Vehicle\t98.2 ± 1.5\t1.8 ± 0.4",
    "Drug 10 uM\t12.0 ± 1.0\t124.5 ± 2.0",
  ].join("\n");
  const hits = scanMolbioViabilityElisaBounds(assayText);
  assert.ok(hits.some((f) => /exceeds 100%/i.test(f.label)));
});

test("2. clinical_physio_metabolic skips P value / Overall P value columns in transposed lipid tables", () => {
  const text = [
    "Table 1. Baseline lipid biomarkers across quartiles",
    "Biomarker\tQ1\tQ2\tP value\tOverall P value",
    "Total cholesterol, mmol/L\t4.80\t5.10\t0.60\t0.40",
    "HDL-c, mmol/L\t1.35\t1.30\t0.58\t0.89",
    "LDL-c, mmol/L\t2.85\t3.10\t0.99\t0.48",
    "Triglycerides, mmol/L\t1.30\t1.50\t0.38\t0.25",
  ].join("\n");
  assert.equal(scanClinicalPhysioMetabolic(text).length, 0);

  const badLipid = [
    "Table 1. Fasting lipid profile",
    "Biomarker\tControl\tTreated\tP value",
    "Total cholesterol, mmol/L\t4.50\t4.20\t0.60",
    "HDL-c, mmol/L\t1.30\t1.80\t0.58",
    "LDL-c, mmol/L\t2.60\t3.60\t0.99",
    "Triglycerides, mmol/L\t1.20\t1.40\t0.38",
  ].join("\n");
  const hits = scanClinicalPhysioMetabolic(badLipid);
  assert.ok(hits.some((f) => /Lipid conservation violated/i.test(f.label)));
});

test("3. scanProseRatioCiBounds skips benign percent + 0-1 proportion CI while catching true outside-CI", () => {
  const benign =
    "Overall, 71% (95% CI 0.65-0.78) and 74% (95% CI: 0.61, 0.84) of participants completed screening.";
  assert.equal(scanProseRatioCiBounds(benign).length, 0);

  const realErr =
    "Overall, 71% (95% CI 45%-62%) of participants completed screening.";
  const hits = scanProseRatioCiBounds(realErr);
  assert.equal(hits.length, 1);
  assert.match(hits[0].label, /outside its own 95% CI/i);
});

test("4. scanSummaryOrderingTables skips IQR (Q1, Q3) width rows while catching median outside IQR", () => {
  const iqrWidth = parseTablesFromText(
    [
      "Table 1. Exposure distribution",
      "Statistic\tAll-cause\tCVD",
      "IQR (Q1, Q3)\t13.3 (58.3, 71.6)\t5.77 (5.33, 11.1)",
    ].join("\n"),
  );
  assert.equal(scanSummaryOrderingTables(iqrWidth).length, 0);

  const badMedian = parseTablesFromText(
    [
      "Table 1. Hormone levels",
      "Measure\tBaseline Median (IQR)\tMonth 6 Median (IQR)",
      "Testosterone (nmol/L)\t19.6 (19.8, 20.4)\t22.0 (18.0, 26.0)",
      "Estradiol (pmol/L)\t120.0 (95.0, 150.0)\t115.0 (90.0, 140.0)",
    ].join("\n"),
  );
  const hits = scanSummaryOrderingTables(badMedian);
  assert.equal(hits.length, 1);
  assert.match(hits[0].label, /Median sits outside/i);
});

test("5. clinical-tables normalizes leading down-arrow sign in inline CIs", () => {
  const benign = [
    "Table 1. Mean change with 95% CI",
    "Outcome\tChange (95% CI)",
    "IGF-1\t↓4.40 (-10.52, 1.73)",
  ].join("\n");
  const { findings } = scanClinicalAndMatrixTables(benign);
  assert.equal(
    findings.filter((f) => f.detector === "clinical_ci_p").length,
    0,
  );
});

test("6. scanSummaryTableChiSquare skips chi-square p-value columns", () => {
  const pColTable = parseTablesFromText(
    [
      "Table 3. Clinical outcomes",
      "Outcome\tArm A (n = 141)\tArm B (n = 361)\tChi-square P value",
      "Acute HF\t11 (7.8%)\t13 (3.6%)\t0.047",
      "Shock\t5 (3.5%)\t10 (2.8%)\t0.651",
    ].join("\n"),
  );
  assert.equal(scanSummaryTableChiSquare(pColTable).length, 0);

  const trueChiErr = parseTablesFromText(
    [
      "Table 3. Clinical outcomes",
      "Outcome\tArm A (n = 141)\tArm B (n = 361)\tχ²",
      "Acute HF\t11 (7.8%)\t13 (3.6%)\t18.50",
      "Shock\t5 (3.5%)\t10 (2.8%)\t0.21",
    ].join("\n"),
  );
  assert.equal(scanSummaryTableChiSquare(trueChiErr).length, 1);
});

test("7. scanTableCountPercentAndArmSums skips % of energy rows with parenthetical SD", () => {
  const energyTbl = parseTablesFromText(
    [
      "Table 3. Macronutrient intake",
      "Nutrient\tAll subjects, n = 334\tAdults, n = 260\tChildren, n = 74",
      "Carbohydrate (% of energy)\t44 (8)\t44 (8)\t46 (7)",
    ].join("\n"),
  );
  assert.equal(scanTableCountPercentAndArmSums(energyTbl).length, 0);
});

test("8. scanCorrelationMatrices reconstructs strict lower-triangular (k+1)x(k+1) matrices without row-shift FP", () => {
  const strictLower = parseTablesFromText(
    [
      "Table 2. Spearman correlations among covariates and HIV diagnosis rates",
      "Variable\tOverall HIV\tMale HIV\tFemale HIV\tPrison\tGINI\tPoverty",
      "Male HIV\t0.97**\t\t\t\t\t",
      "Female HIV\t0.72**\t0.65**\t\t\t\t",
      "Prison\t0.43**\t0.35**\t0.47**\t\t\t",
      "GINI\t0.39**\t0.43**\t0.20**\t-0.01\t\t",
      "Poverty\t0.66**\t0.61**\t0.69**\t0.57**\t0.30**\t",
      "Black Pop\t0.67**\t0.61**\t0.74**\t0.47**\t0.20**\t0.68**",
    ].join("\n"),
  );
  assert.equal(scanCorrelationMatrices(strictLower).length, 0);

  const impossibleStrictLower = parseTablesFromText(
    [
      "Table 2. Pearson correlation matrix",
      "Variable\tV1\tV2\tV3\tV4",
      "V2\t0.90\t\t\t",
      "V3\t0.90\t-0.90\t\t",
      "V4\t0.10\t0.10\t0.10\t",
      "V5\t0.10\t0.10\t0.10\t0.10",
    ].join("\n"),
  );
  const hits = scanCorrelationMatrices(impossibleStrictLower);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detector, "corr_matrix");
});

test("9. scanNumbers supports comma-formatted counts without truncating thousands digits", () => {
  const clean = "A total of 2,131 of 2499 (85 %) participants responded.";
  assert.equal(scanNumbers(clean).length, 0);

  const bad = "A total of 2,131 of 2,499 (55.0%) participants responded.";
  const hits = scanNumbers(bad);
  assert.equal(hits.length, 1);
  assert.deepEqual(hits[0].proof.inputs, [2131, 2499]);
});

test("10. logic-checks guards JATS stripped sci-notation p-values, within-group sex prevalence, and ### sig markers", () => {
  const jatsSci = "Macrophages showed GBP2 p=7.78 -5 , p adjust =0.02; GBP4 p=2.79 -6 .";
  assert.equal(
    runLogicChecks(jatsSci).filter((f) => f.detector === "impossible_metric_bound").length,
    0,
  );

  const sexPrev = [
    "364 (69.33%) were presumed female and 161 (30.67%) were presumed male at birth, the majority (484 [92.19%]) were born in Australia.",
    "Chest surgery was most common for transgender men (490 of 511 [95.9%]), head and neck for transgender women (137 of 229 [59.8%]).",
    "The majority of men (65.8%) and women (57.9%) reported multiple partners.",
    "Lifetime diagnosis of drug dependence (72% women and 71% men).",
    "Sex partners by gender: 61% male, 63% female, 47% transgender.",
  ].join("\n");
  assert.equal(
    runLogicChecks(sexPrev).filter((f) => f.detector === "percentage_sum_overflow").length,
    0,
  );

  const hashSig = [
    "Growth plate thickness/μm 66.5 ± 3.2 70.1 ± 2.5 34.9 ± 2.0 *** 52.8 ± 3.2 ### 42.0 ± 3.5 $",
    "Note: ### p < 0.001 vs model group.",
  ].join("\n");
  assert.equal(
    runLogicChecks(hashSig).filter((f) => f.detector === "impossible_metric_bound").length,
    0,
  );
});

test("11. scanSymmetricCiMidpoint uses propagated geometric rounding bounds for ratio CIs", () => {
  const text =
    "Wald 95% CI: Sensitivity ratio 1.25 (0.14, 10.94) was estimated across sites.";
  assert.equal(scanSymmetricCiMidpoint(text).length, 0);
});

test("12. omics_deg_fdr_closure and peer-closures skip multivariable regression Crude vs Adjusted p-value tables", () => {
  const regTable = [
    "Table 3. Multivariable logistic regression of risk factors",
    "Predictor\tCrude OR (95% CI)\tp-value\tAdjusted OR (95% CI)\tAdj p-value",
    "Tertiary education\t0.73 (0.42-1.24)\t0.242\t0.48 (0.18-1.27)\t0.139",
    "Urban residence\t1.40 (0.95-2.06)\t0.088\t1.85 (1.12-3.05)\t0.016",
    "Smoking\t1.20 (0.80-1.80)\t0.380\t1.55 (1.02-2.35)\t0.040",
    "Age > 40\t1.10 (0.75-1.61)\t0.625\t1.32 (0.88-1.98)\t0.178",
    "Comorbidity\t2.10 (1.20-3.67)\t0.009\t2.40 (1.35-4.26)\t0.003",
  ].join("\n");
  assert.equal(scanOmicsDegFdrClosure(regTable).length, 0);
  assert.equal(scanMultipleTestingAdjustments(regTable).length, 0);
});

test("13. xray-sheet guards GO count/fraction constant_ratio, Gene_Start/End, BED coords, footer leverage, and non-blood WBC rows", () => {
  const goCsv = [
    "Term,Target Genes in Term,Fraction of Targets in Term",
    ...Array.from({ length: 12 }, (_, i) => `GO:${i + 1},${i + 2},${((i + 2) / 144).toFixed(8)}`),
  ].join("\n");
  const goRep = analyzeCsvText(goCsv, "go_terms.csv");
  assert.equal(
    goRep.anomalies.filter((a) => a.kind === "constant_ratio").length,
    0,
  );

  const bedCsv = [
    "PeakGrp,PeakGrp,PeakGrp",
    ...Array.from({ length: 25 }, (_, i) => {
      const start = 100000 + i * 50000 + ((i * 7919) % 12000);
      return `chr1,${start},${start + 250 + (i % 7)}`;
    }),
  ].join("\n");
  const bedRep = analyzeCsvText(bedCsv, "macs2_peaks.csv");
  assert.equal(
    bedRep.anomalies.filter((a) => a.kind === "shifted_column").length,
    0,
  );

  const geneCoordCsv = [
    "Gene,Gene_Start,Gene_End,Transcript_Start,Transcript_End",
    ...Array.from({ length: 25 }, (_, i) => {
      const gs = 1000000 + i * 250000 + ((i * 104729) % 45000);
      return `G${i},${gs},${gs + 18000 + (i % 13) * 100},${gs + 120},${gs + 17500}`;
    }),
  ].join("\n");
  const geneRep = analyzeCsvText(geneCoordCsv, "eqtl_genes.csv");
  assert.equal(
    geneRep.anomalies.filter((a) => a.kind === "shifted_column").length,
    0,
  );

  const footerCsv = [
    "Region ID,body,sympathetic ganglion",
    "ENOR1,1,2",
    "ENOR2,2,1",
    "ENOR3,1,3",
    "ENOR4,3,1",
    "ENOR5,2,4",
    "ENOR6,1,1",
    "ENOR7,4,2",
    "ENOR8,2,2",
    "ENOR9,1,3",
    "total clone,133135,8611",
  ].join("\n");
  const footerRep = analyzeCsvText(footerCsv, "enor_counts.csv");
  assert.equal(
    footerRep.anomalies.filter((a) => a.kind === "shifted_column").length,
    0,
  );

  const protCsv = [
    "Phenotype,Phenotype_proteins,CPA_sig_Proteins",
    "WBC,2299,180",
    "Neutrophil,2296,175",
    "Eosinophil,2213,160",
    "Basophil,1868,120",
  ].join("\n");
  const protRep = analyzeCsvText(protCsv, "olink_phenotypes.csv");
  assert.equal(
    protRep.anomalies.filter((a) => a.kind === "hematology_subset_conservation").length,
    0,
  );
});

test("14. NEW/EXTENDED FN detectors catch Seed 1 negative APA p-value, Seed 1 pooled mean/SD, Seed 2 100x row %, and Seed 3 vertical pooled SD", () => {
  const seed1P = parseTablesFromText(
    [
      "Table 2. Regression Models",
      "Predictor\tb (SE)\td\tp",
      "Sexual minority\t-0.06 (0.01)\t-0.32\t.013",
      "Transgender\t-0.54 (0.04)\t1.21\t- 0.01",
      "Age\t0.02 (0.01)\t0.05\t.210",
    ].join("\n"),
  );
  const pHits = scanTabularOutOfRangePValues(seed1P);
  assert.equal(pHits.length, 1);
  assert.match(pHits[0].reported, /-0\.01/);

  const seed1T1 = parseTablesFromText(
    [
      "Table 1. Characteristics of N = 1,215 Participants, M (SD)",
      "Characteristic\tTotal M (SD)\tSexual Minority n = 253\tHeterosexual n = 962",
      "Age\t19.33 (1.30)\t19.40 (0.08)\t19.32 (0.04)",
      "Density\t.37 (.19)\t0.32 (0.16)\t0.38 (0.20)",
      "Network Size\t9.13 (1.83)\t9.08 (1.81)\t9.15 (1.84)",
      "Number of Components\t2.65 (1.49)\t2.56 (1.47)\t3.00 (1.50)",
    ].join("\n"),
  );
  const s1Hits = scanPooledSdVarianceTables(seed1T1);
  assert.ok(
    s1Hits.some((f) => /Pooled SD contradicts/i.test(f.label) && /Age/.test(f.excerpt)),
    "Expected Age SD vs SE mismatch to be caught",
  );
  assert.ok(
    s1Hits.some((f) => /Pooled mean contradicts/i.test(f.label) && /Components/.test(f.excerpt)),
    "Expected Number of Components pooled mean 2.65 vs 2.91 to be caught",
  );

  const seed2T2 = parseTablesFromText(
    [
      "Table 2. Discrimination measures by race",
      "Group\tTotal n\tMeasure 1 n\tMeasure 1 Missing\tMeasure 2 n\tMeasure 2 Missing",
      "White non-Hispanic\t478\t466 (97.5%)\t12 (2.5%)\t467 (97.7%)\t11 (0.02%)",
      "Person of color\t221\t199 (90.0%)\t22 (10.0%)\t197 (89.1%)\t24 (10.8%)",
    ].join("\n"),
  );
  const s2Hits = scanRowDenominatorCountPercentTables(seed2T2);
  assert.equal(s2Hits.length, 1);
  assert.match(s2Hits[0].reported, /11 \(0\.02%\)/);

  const seed3T2 = parseTablesFromText(
    [
      "Table 2. Barriers by willingness to screen",
      "Characteristic\tWould screen\tTotal",
      "Age, years\tmean (SD)\tmean (SD)",
      "30-45 years\t35.6 (4.5)\t35.9 (4.7)",
      "46-65 years\t55.3 (6.9)\t55.1 (6.6)",
      "Total\t45.9 (11.3)\t45.6 (8.9)",
    ].join("\n"),
  );
  const s3Hits = scanPooledSdVarianceTables(seed3T2);
  assert.equal(s3Hits.length, 1);
  assert.match(s3Hits[0].label, /law of total variance/i);
  assert.match(s3Hits[0].reported, /45\.6 \(8\.9\)/);

  const mixedDemoTbl = parseTablesFromText(
    [
      "Table 1. Participant demographics, mean (SD) or % (n)",
      "Characteristic\tTotal Sample\tWaitlist Control (n=20)\tImmediate Intervention (n=19)",
      "Age\t31.2 (5.4)\t30.5 (5.1)\t31.9 (5.7)",
      "Parenting\t28.2 (11)\t25 (5)\t31.6 (6)",
      "Non-Hispanic White\t20 (51.3)\t11 (55.0)\t9 (47.4)",
    ].join("\n"),
  );
  assert.equal(scanPooledSdVarianceTables(mixedDemoTbl).length, 0);
});
