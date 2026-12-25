import test from "node:test";
import assert from "node:assert/strict";
import { require as tsReq } from "./load-engine.mjs";

const {
  parseTablesFromText,
  scanClinicalAndMatrixTables,
  scanBoundedScaleVariance,
} = tsReq("../src/lib/forensics/clinical-tables.ts");
const { scanCarlisleBaseline } = tsReq("../src/lib/forensics/advanced.ts");

test("clinical-tables: skips infinity-crossing NNT CIs (PMC5794882 FP) while preserving real CI contradictions (PMC5518919 TP)", () => {
  const pmc5794882NntTable = [
    "Table 3. Responder analysis and Number Needed to Treat (95% CI).",
    "Subgroup\tFolinic acid\tPlacebo\tARR (95% CI)\tUnadjusted OR (95% CI)\tP\tNumber needed to treat",
    "Overall\t15 (65%)\t6 (24%)\t41% (13%, 63%)\t5.9 (1.7, 20.9)\t0.01\t2.4 (1.6, 7.7)",
    "Negative\t5 (50%)\t2 (29%)\t21% (−27%, 60%)\t2.5 (0.3, 19.5)\t0.32\t4.7 (1.5, −4.1)",
    "High\t9 (64%)\t3 (30%)\t34% (−4%, 72%)\t4.2 (0.73, 23.9)\t0.11\t2.9 (1.4, −27.6)",
  ].join("\n");
  const nntRes = scanClinicalAndMatrixTables(pmc5794882NntTable);
  assert.equal(nntRes.findings.length, 0);

  const separateColNntTable = [
    "Table 2. Treatment benefit (NNT and 95% CI).",
    "Outcome\tNNT\t95% CI\tP",
    "Remission\t4.7\t1.5 to -4.1\t0.32",
    "Response\t2.9\t1.4 to -27.6\t0.11",
  ].join("\n");
  assert.equal(scanClinicalAndMatrixTables(separateColNntTable).findings.length, 0);

  const pmc5518919RealTp = [
    "Table 4. Baseline to post 8-week biomarker levels (GM ratio [95% CI]).",
    "Biomarker (n; active:placebo)\tProbiotic GM\tPlacebo GM\tProbiotic vs placebo [95% CI]\tp",
    "CRP (55; 24:31)\t0.83\t0.88\t0.93 [0.72, 1.57]\t0.75",
    "IL-6 (62; 29:33)\t1.10\t0.93\t1.20 [0.66, 1.05]\t0.12",
  ].join("\n");
  const tpRes = scanClinicalAndMatrixTables(pmc5518919RealTp);
  assert.ok(tpRes.findings.some((f) => /outside its own 95% CI/.test(f.label)));

  const realReversedCi = [
    "Table 2. Adjusted regression effects (95% CI).",
    "Predictor\tOR (95% CI)\tP",
    "Exposure\t1.80 (2.40, 1.15)\t0.02",
  ].join("\n");
  assert.ok(
    scanClinicalAndMatrixTables(realReversedCi).findings.some((f) =>
      /Reversed 95% CI bounds/.test(f.label),
    ),
  );
});

test("scanBoundedScaleVariance: catches APA Mean (SD), separate M/SD + N, and fixed-domain psychology scales with 0 acronym/convention FPs", () => {
  const badApaPsychTable = [
    "Table 1. Baseline clinical depression and anxiety outcomes, Mean (SD).",
    "Measure\tMBCT (n = 40)\tWaitlist (n = 40)",
    "PHQ-9\t24.0 (9.5)\t14.2 (4.1)",
    "BDI-II\t55.0 (24.0)\t28.4 (8.2)",
    "STAI-S\t74.0 (22.0)\t48.1 (9.3)",
    "MADRS\t54.0 (20.5)\t26.0 (6.4)",
  ].join("\n");
  const badHits = scanBoundedScaleVariance(parseTablesFromText(badApaPsychTable));
  assert.equal(badHits.length, 4);
  assert.ok(badHits.some((f) => f.label.includes("PHQ-9")));
  assert.ok(badHits.some((f) => f.label.includes("BDI-II")));
  assert.ok(badHits.some((f) => f.label.includes("STAI-S/T")));
  assert.ok(badHits.some((f) => f.label.includes("MADRS")));

  const badSeparateColsTable = [
    "Table 2. Psychometric summary statistics.",
    "Scale\tN\tM\tSD",
    "GAD-7\t50\t19.0\t7.8",
    "RSES\t50\t37.0\t13.5",
  ].join("\n");
  const sepHits = scanBoundedScaleVariance(parseTablesFromText(badSeparateColsTable));
  assert.equal(sepHits.length, 2);
  assert.ok(sepHits.some((f) => f.label.includes("GAD-7")));
  assert.ok(sepHits.some((f) => f.label.includes("RSES")));

  const cleanPsychAndCollisionTable = [
    "Table 1. Characteristics, Mean (SD) or n (%).",
    "Variable\tActive (n = 40)\tControl (n = 40)",
    "PHQ-9\t14.2 (4.8)\t13.9 (5.1)",
    "PHQ-9 >= 10, n (%)\t15 (37.5)\t16 (40.0)",
    "GAD-7 change from baseline\t-4.2 (6.1)\t-1.1 (5.8)",
    "DASS-21 Depression\t22.0 (11.5)\t20.5 (10.8)",
    "DASS-21 Total\t65.0 (25.0)\t62.0 (24.0)",
    "STAI Total\t98.0 (18.0)\t95.0 (17.5)",
    "RSES\t28.0 (6.2)\t19.0 (5.5)",
    "BAI (Body Adiposity Index)\t32.0 (19.0)\t31.5 (18.5)",
    "ISI (inter-stimulus interval, ms)\t500 (120)\t500 (115)",
    "Financial audit score\t18.0 (14.5)\t19.0 (15.0)",
  ].join("\n");
  assert.equal(
    scanBoundedScaleVariance(parseTablesFromText(cleanPsychAndCollisionTable)).length,
    0,
  );
});

test("scanCarlisleBaseline: supports APA Mean (SD) and general 2-arm psychology RCT Table 1s while skipping observational/SEM/outcome/categorical tables", () => {
  const suspiciousApaRct = [
    "Participants were randomly assigned to mindfulness-based cognitive therapy (MBCT) or wait-list control (WLC).",
    "Table 1. Baseline demographic and clinical characteristics, Mean (SD).",
    "Variable\tMBCT (n = 40)\tWLC (n = 40)",
    "Age (years)\t34.12 (8.40)\t34.15 (8.35)",
    "Education (years)\t15.20 (2.10)\t15.18 (2.15)",
    "PHQ-9\t14.50 (4.20)\t14.48 (4.18)",
    "GAD-7\t11.30 (3.80)\t11.33 (3.75)",
    "BDI-II\t24.10 (6.50)\t24.14 (6.45)",
    "PSQI\t9.40 (3.10)\t9.38 (3.12)",
    "PSS-10\t22.80 (5.20)\t22.82 (5.15)",
    "SWLS\t18.60 (4.90)\t18.57 (4.95)",
    "Female\t24 (60.0)\t25 (62.5)",
  ].join("\n");
  const simHits = scanCarlisleBaseline(suspiciousApaRct);
  assert.equal(simHits.length, 1);
  assert.match(simHits[0].label, /unusually similar/i);

  const imbalancedApaRct = [
    "In this randomized controlled trial, participants received CBT or sham training.",
    "Table 1. Baseline participant characteristics, M (SD).",
    "Variable\tCBT (n = 50)\tSham (n = 50)",
    "Age\t31.2 (5.0)\t38.9 (5.2)",
    "PHQ-9\t10.1 (2.5)\t15.8 (2.7)",
    "GAD-7\t8.2 (2.2)\t13.4 (2.5)",
    "BDI-II\t18.0 (4.1)\t27.5 (4.3)",
    "PSQI\t6.5 (1.8)\t10.4 (2.0)",
    "PSS-10\t16.2 (3.0)\t23.8 (3.2)",
    "SWLS\t24.5 (3.5)\t17.1 (3.4)",
  ].join("\n");
  const imbHits = scanCarlisleBaseline(imbalancedApaRct);
  assert.equal(imbHits.length, 1);
  assert.match(imbHits[0].label, /unusually imbalanced/i);

  const observationalCohort = [
    "This observational cross-sectional case-control study compared depressed and healthy adults.",
    "Table 1. Baseline participant characteristics, Mean (SD).",
    "Variable\tDepressed (n = 50)\tHealthy (n = 50)",
    "Age\t31.2 (5.0)\t38.9 (5.2)",
    "PHQ-9\t18.1 (2.5)\t2.8 (1.7)",
    "GAD-7\t14.2 (2.2)\t2.4 (1.5)",
    "BDI-II\t28.0 (4.1)\t4.5 (2.3)",
    "PSQI\t11.5 (1.8)\t4.4 (1.6)",
    "PSS-10\t26.2 (3.0)\t11.8 (3.2)",
    "SWLS\t14.5 (3.5)\t27.1 (3.4)",
  ].join("\n");
  assert.equal(scanCarlisleBaseline(observationalCohort).length, 0);

  const followUpOutcomeTable = [
    "Participants were randomized to CBT or waitlist.",
    "Table 2. Post-treatment follow-up outcomes, Mean (SD).",
    "Variable\tCBT (n = 50)\tWaitlist (n = 50)",
    "PHQ-9\t6.1 (2.5)\t15.8 (2.7)",
    "GAD-7\t5.2 (2.2)\t13.4 (2.5)",
    "BDI-II\t10.0 (4.1)\t27.5 (4.3)",
    "PSQI\t5.5 (1.8)\t10.4 (2.0)",
    "PSS-10\t12.2 (3.0)\t23.8 (3.2)",
    "SWLS\t26.5 (3.5)\t17.1 (3.4)",
  ].join("\n");
  assert.equal(scanCarlisleBaseline(followUpOutcomeTable).length, 0);

  const semBaselineTable = [
    "Participants were randomized to CBT or waitlist.",
    "Table 1. Baseline characteristics, Mean (SEM).",
    "Variable\tCBT (n = 50)\tWaitlist (n = 50)",
    "Age\t31.2 (0.7)\t35.9 (0.7)",
    "PHQ-9\t10.1 (0.4)\t13.8 (0.4)",
    "GAD-7\t8.2 (0.3)\t11.4 (0.3)",
    "BDI-II\t18.0 (0.6)\t22.5 (0.6)",
    "PSQI\t6.5 (0.3)\t9.4 (0.3)",
    "PSS-10\t16.2 (0.5)\t20.8 (0.5)",
  ].join("\n");
  assert.equal(scanCarlisleBaseline(semBaselineTable).length, 0);

  const categoricalOnlyTable = [
    "Participants were randomized to CBT or waitlist.",
    "Table 1. Baseline demographic characteristics, Mean (SD) or n (%).",
    "Variable\tCBT (n = 40)\tWaitlist (n = 40)",
    "Female\t24 (60.0)\t24 (60.0)",
    "Employed\t28 (70.0)\t28 (70.0)",
    "Married\t20 (50.0)\t20 (50.0)",
    "College\t30 (75.0)\t30 (75.0)",
    "Prior therapy\t16 (40.0)\t16 (40.0)",
    "Medication\t12 (30.0)\t12 (30.0)",
    "Urban\t32 (80.0)\t32 (80.0)",
  ].join("\n");
  assert.equal(scanCarlisleBaseline(categoricalOnlyTable).length, 0);

  const ageStratifiedSecondaryRct = [
    "This secondary analysis pooled two randomized controlled trials comparing rTMS protocols.",
    "Table 1. Baseline demographic characteristics, Mean (SD).",
    "Variable\tYounger adults (age < 60, n = 120)\tOlder adults (age >= 60, n = 90)",
    "Age\t41.7 (10.9)\t66.1 (5.88)",
    "Education\t16.3 (3.19)\t15.5 (2.66)",
    "Medication trials\t1.62 (0.88)\t2.12 (1.41)",
    "PHQ-9\t18.4 (4.1)\t15.2 (3.9)",
    "GAD-7\t12.8 (3.7)\t9.9 (3.4)",
    "PSQI\t11.2 (3.2)\t9.1 (2.9)",
    "BMI\t26.1 (5.1)\t28.9 (4.8)",
  ].join("\n");
  assert.equal(scanCarlisleBaseline(ageStratifiedSecondaryRct).length, 0);

  const mendelianRandCaseControl = [
    "A prior Mendelian randomization study supported a causal link between gut microbiota and AN.",
    "Table 1. Baseline demographic and clinical characteristics.",
    "Variable\tAN (n = 30)\tHC (n = 30)",
    "Age\t25.43 ± 6.51\t26.37 ± 5.14",
    "Height\t160.87 ± 5.09\t160.43 ± 4.56",
    "Weight\t43.40 ± 6.23\t54.42 ± 6.18",
    "BMI\t16.75 ± 2.11\t21.12 ± 1.98",
    "BDI-II\t24.10 ± 8.40\t4.20 ± 3.10",
    "STAI-S\t52.30 ± 9.20\t31.40 ± 6.50",
    "STAI-T\t55.10 ± 8.80\t33.10 ± 6.80",
  ].join("\n");
  assert.equal(scanCarlisleBaseline(mendelianRandCaseControl).length, 0);
});
