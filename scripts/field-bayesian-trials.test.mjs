import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeBfReciprocal,
  computeLogBf,
  computePosteriorOdds,
  computePosteriorProbFromOdds,
  computeOddsFromProb,
  computeMcse,
  computeIcFromElpd,
  computeIcSeFromElpdSe,
  computeDic,
  computeRecistOrr,
  computeRecistDcr,
  computeFriedewaldLdlMgDl,
  computeFriedewaldLdlMmolL,
  computeMap,
  computeAnionGap,
  computeAtwaterKcal,
  computeBmi,
  scanBayesFactorOdds,
  scanBayesMcmcDiagnostics,
  scanBayesIcLooWaic,
  scanTrialOncologyRecist,
  scanTrialConsortPrisma,
  scanClinicalPhysioMetabolic,
  scanFieldBayesianTrials,
} = tsReq("../src/lib/forensics/field-bayesian-trials.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure Field 18 math helpers satisfy exact Bayesian, RECIST, and clinical physiological identities", () => {
  assert.ok(Math.abs(computeBfReciprocal(4.0) - 0.25) < 1e-12);
  assert.ok(Number.isNaN(computeBfReciprocal(0)));
  assert.ok(Math.abs(computeLogBf(Math.E ** 2, "ln") - 2) < 1e-12);
  assert.ok(Math.abs(computeLogBf(100, "log10") - 2) < 1e-12);
  assert.ok(Math.abs(computeLogBf(Math.E ** 3, "2ln") - 6) < 1e-12);
  assert.ok(Math.abs(computePosteriorOdds(0.5, 8) - 4) < 1e-12);
  assert.ok(Math.abs(computePosteriorProbFromOdds(4) - 0.8) < 1e-12);
  assert.ok(Math.abs(computeOddsFromProb(0.8) - 4) < 1e-12);
  assert.ok(Number.isNaN(computeOddsFromProb(1)));

  assert.ok(Math.abs(computeMcse(0.4, 400) - 0.02) < 1e-12);
  assert.ok(Number.isNaN(computeMcse(0.4, 0)));

  assert.ok(Math.abs(computeIcFromElpd(-152.4) - 304.8) < 1e-12);
  assert.ok(Math.abs(computeIcSeFromElpdSe(12.3) - 24.6) < 1e-12);
  assert.ok(Math.abs(computeDic(210.5, 8.2) - 218.7) < 1e-12);

  assert.equal(computeRecistOrr(12, 28), 40);
  assert.equal(computeRecistDcr(12, 28, 35), 75);

  assert.ok(Math.abs(computeFriedewaldLdlMgDl(200, 50, 150) - 120) < 1e-12);
  assert.ok(Number.isNaN(computeFriedewaldLdlMgDl(200, 50, 420)));
  assert.ok(Math.abs(computeFriedewaldLdlMmolL(5.2, 1.3, 2.2) - 2.9) < 1e-12);
  assert.ok(Number.isNaN(computeFriedewaldLdlMmolL(5.2, 1.3, 5.0)));

  assert.ok(Math.abs(computeMap(120, 80) - (80 + 40 / 3)) < 1e-12);
  assert.ok(Number.isNaN(computeMap(75, 80)));

  assert.equal(computeAnionGap(140, 104, 24), 12);
  assert.equal(computeAtwaterKcal(200, 100, 50), 1650);
  assert.equal(computeAtwaterKcal(200, 100, 50, 10), 1720);
  assert.ok(Math.abs(computeBmi(81, 1.8) - 25) < 1e-12);
});

test("bayes_factor_odds: catches BF reciprocity, log-BF, posterior odds, and model probability violations (positive)", () => {
  const bad = [
    "In Experiment 1, BF10 = 12.50 and BF01 = 0.25, with ln(BF10) = 4.10.",
    "With prior odds of 0.50 and BF10 = 8.00, the posterior odds was 6.50, and P(M1|y) = 1.18.",
    "",
    "Table 1. Bayesian model comparison (all candidate models)",
    "Model\tP(M)\tP(M|data)\tBF_M\tBF10\tBF01\tlog10(BF10)\t2 ln(BF10)",
    "M0 (Null)\t0.50\t0.15\t0.18\t1.00\t1.00\t0.00\t0.00",
    "M1 (Main)\t0.50\t0.65\t9.50\t10.00\t0.30\t2.50\t8.50",
    "",
    "Table 2. Posterior model probabilities exceeding unity",
    "Model\tP(M|y)\tBF10",
    "Model A\t0.62\t14.2",
    "Model B\t0.55\t-2.10",
  ].join("\n");
  const hits = scanBayesFactorOdds(bad);
  assert.ok(hits.length >= 8);
  assert.ok(hits.every((h) => h.detector === "bayes_factor_odds"));
  assert.ok(hits.some((h) => /reciprocity violated/.test(h.label)));
  assert.ok(hits.some((h) => /ln\(BF10\) contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /log10\(BF10\) contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Posterior odds contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Posterior model probability contradicts P\(M\) and BF_M/.test(h.label)));
  assert.ok(hits.some((h) => /outside \[0, 1\]/.test(h.label)));
  assert.ok(hits.some((h) => /Exhaustive posterior model probabilities sum/.test(h.label)));
  assert.ok(hits.some((h) => /sum to 1\.170/.test(h.label)));
  assert.ok(hits.some((h) => /negative Bayes factor/.test(h.label)));
});

test("bayes_factor_odds: 0 FPs on valid BF tables, ±0.5 ULP rounding, scientific notation, PIP, and truncated top-K BMA tables (negative)", () => {
  const clean = [
    "In Experiment 1, BF10 = 3.00 and BF01 = 0.33, with ln(BF10) = 1.10.",
    "With prior odds of 0.50 and BF10 = 8.00, the posterior odds was 4.00.",
    "",
    "Table 1. Valid JASP Bayesian model comparison (top 3 models shown)",
    "Model\tP(M)\tP(M|data)\tBF_M\tBF10\tBF01\tlog(BF10)",
    "M1\t0.10\t0.45\t7.36\t1.25 × 10^3\t8.00e-4\t7.13",
    "M2\t0.10\t0.25\t3.00\t100.0\t0.01\t2.00",
    "M3\t0.10\t0.12\t1.23\t12.0\t0.08\t2.48",
    "",
    "Table 2. Bayesian Model Averaging inclusion probabilities",
    "Predictor\tP(incl)\tP(incl|data)\tBF_incl",
    "Age\t0.50\t0.88\t7.33",
    "Sex\t0.50\t0.74\t2.85",
    "BMI\t0.50\t0.65\t1.86",
  ].join("\n");
  assert.equal(scanBayesFactorOdds(clean).length, 0);
});

test("bayes_mcmc_diagnostics: catches R-hat < 0.99, MCSE != SD/sqrt(ESS), inverted CrI, and out-of-CrI median/mean (positive)", () => {
  const bad = [
    "Convergence check yielded R-hat = 0.84 and posterior median = 1.45 (95% CrI [0.20, 0.95]).",
    "",
    "Table 2. Stan MCMC posterior parameter summary",
    "Parameter\tMean\tMedian\tSD\tMCSE\tESS\tRhat\t2.5%\t97.5%",
    "Intercept\t0.50\t0.51\t0.40\t0.095\t400\t1.00\t-0.28\t1.28",
    "Slope_X\t0.10\t0.92\t0.20\t0.010\t400\t0.72\t-0.30\t0.50",
    "Slope_Z\t1.85\t0.40\t0.30\t0.015\t400\t1.01\t0.85\t0.15",
    "Treatment\t2.40\t\t0.35\t0.018\t400\t1.00\t0.10\t1.10",
  ].join("\n");
  const hits = scanBayesMcmcDiagnostics(bad);
  assert.ok(hits.length >= 6);
  assert.ok(hits.every((h) => h.detector === "bayes_mcmc_diagnostics"));
  assert.ok(hits.some((h) => /R-hat below 0\.99/.test(h.label) && /inline prose/.test(h.label)));
  assert.ok(hits.some((h) => /R-hat below 0\.99/.test(h.label) && /Slope_X/.test(h.label)));
  assert.ok(hits.some((h) => /MCSE contradicts/.test(h.label) && /Intercept/.test(h.label)));
  assert.ok(hits.some((h) => /Posterior median lies outside/.test(h.label) && /Slope_X/.test(h.label)));
  assert.ok(hits.some((h) => /Inverted Bayesian credible interval/.test(h.label) && /Slope_Z/.test(h.label)));
  assert.ok(hits.some((h) => /Posterior mean lies outside/.test(h.label) && /Treatment/.test(h.label)));
});

test("bayes_mcmc_diagnostics: 0 FPs on valid Stan/brms tables, skewed positive Mean vs HDI, narrow 50% HDI, and R²/ΔR-hat (negative)", () => {
  const clean = [
    "All chains converged with R-hat < 1.01 (ΔR-hat = 0.002, R² = 0.64).",
    "For the right-skewed variance parameter tau, posterior mean = 0.48 (89% HDI [0.00, 0.35]) and posterior mean = 0.42 (50% HDI [0.01, 0.22]).",
    "",
    "Table 1. Valid brms posterior summary",
    "Parameter\tMean\tMedian\tSD\tMCSE\tBulk_ESS\tRhat\t95% HDI",
    "Intercept\t0.50\t0.49\t0.40\t0.020\t400\t1.00\t[-0.28, 1.28]",
    "Slope_X\t0.32\t0.31\t0.15\t0.011\t250\t0.999\t[0.03, 0.61]",
    "sigma_group\t0.65\t0.25\t0.80\t0.045\t400\t1.01\t[0.00, 0.55]",
  ].join("\n");
  assert.equal(scanBayesMcmcDiagnostics(clean).length, 0);
});

test("bayes_ic_loo_waic: catches WAIC, LOOIC, SE_IC, and DIC closure errors in column tables, row tables, and prose (positive)", () => {
  const bad = [
    "The hierarchical model achieved elpd_loo = -120.5 with LOOIC = 265.0; D_bar = 210.4, p_D = 12.6, and DIC = 240.0.",
    "",
    "Table 1. Bayesian model comparison (WAIC and LOOIC)",
    "Model\telpd_waic\tSE(elpd_waic)\tWAIC\tSE(WAIC)\telpd_loo\tLOOIC",
    "Model 1\t-150.0\t12.0\t330.0\t18.0\t-152.0 (11.5)\t304.0 (35.0)",
    "",
    "Table 2. loo package summary",
    "Metric\tEstimate\tSE",
    "elpd_loo\t-200.5\t15.2",
    "p_loo\t6.4\t1.1",
    "looic\t425.0\t22.0",
    "",
    "Table 3. WinBUGS DIC table",
    "Model\tD_bar\tpD\tDIC",
    "Random slope\t310.2\t14.8\t345.0",
  ].join("\n");
  const hits = scanBayesIcLooWaic(bad);
  assert.ok(hits.length >= 7);
  assert.ok(hits.every((h) => h.detector === "bayes_ic_loo_waic"));
  assert.ok(hits.some((h) => /WAIC contradicts −2 × elpd/.test(h.label)));
  assert.ok(hits.some((h) => /SE\(WAIC\) contradicts 2 × SE/.test(h.label)));
  assert.ok(hits.some((h) => /SE\(LOOIC\) contradicts 2 × SE/.test(h.label)));
  assert.ok(hits.some((h) => /LOOIC contradicts −2 × elpd/.test(h.label)));
  assert.ok(hits.some((h) => /DIC contradicts D̄ \+ pD/.test(h.label)));
});

test("bayes_ic_loo_waic: 0 FPs on valid WAIC/LOOIC/DIC tables, ±0.5 ULP rounding, diff columns, and D(theta_hat)+2*pD (negative)", () => {
  const clean = [
    "Patients with disseminated intravascular coagulation (DIC) were excluded.",
    "Model A had elpd_loo = -152.4 and LOOIC = 304.8; D_bar = 210.4, p_D = 12.6, DIC = 223.0.",
    "",
    "Table 1. Valid loo/waic model table",
    "Model\telpd_waic\tSE(elpd_waic)\tWAIC\tSE(WAIC)\tΔelpd_loo\tΔLOOIC",
    "Full\t-150.2\t12.3\t300.5\t24.6\t0.0\t0.0",
    "Reduced\t-156.8\t13.1\t313.6\t26.2\t-6.6\t13.2",
    "",
    "Table 2. Deviance at posterior mean (D_hat + 2*pD)",
    "Model\tDeviance\tpD\tDIC",
    "Base\t200.0\t10.0\t220.0",
  ].join("\n");
  assert.equal(scanBayesIcLooWaic(clean).length, 0);
});

test("trial_oncology_recist: catches RECIST ORR/DCR/CBR/sum>100%, PFS>OS with unit conversion, and Grade>=3 > All-Grade AE nesting (positive)", () => {
  const bad = [
    "In the phase II cohort, ORR was 48.0% (CR 10.0%, PR 26.0%), with median PFS of 14.5 months and median OS of 11.2 months.",
    "",
    "Table 2. Best overall RECIST v1.1 tumor response",
    "Arm\tCR\tPR\tSD\tPD\tORR\tDCR\tCBR",
    "Drug A (n = 50)\t5 (10.0%)\t15 (30.0%)\t18 (36.0%)\t15 (30.0%)\t24 (48.0%)\t32 (64.0%)\t42 (84.0%)",
    "",
    "Table 3. Survival endpoints (mixed units)",
    "Cohort\tMedian PFS (years)\tMedian OS (months)",
    "Arm B\t2.0\t18.0",
    "",
    "Table 4. Treatment-related adverse events",
    "Adverse Event\tDrug A (n=100)\t\tPlacebo (n=100)\t",
    "\tAny Grade n (%)\tGrade ≥3 n (%)\tAny Grade n (%)\tGrade ≥3 n (%)",
    "Neutropenia\t35 (35.0%)\t42 (42.0%)\t10 (10.0%)\t2 (2.0%)",
    "Fatigue\t40 (40.0%)\t5 (5.0%)\t25 (25.0%)\t30 (30.0%)",
  ].join("\n");
  const hits = scanTrialOncologyRecist(bad);
  assert.ok(hits.length >= 8);
  assert.ok(hits.every((h) => h.detector === "trial_oncology_recist"));
  assert.ok(hits.some((h) => /ORR count contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /DCR count contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Clinical benefit rate/.test(h.label)));
  assert.ok(hits.some((h) => /counts exceed arm N/.test(h.label)));
  assert.ok(hits.some((h) => /percentages exceed 100%/.test(h.label)));
  assert.ok(hits.some((h) => /median PFS > median OS/.test(h.label) && /Arm B/.test(h.label)));
  assert.ok(hits.some((h) => /Neutropenia/.test(h.label) && /Exceeds All-Grade/i.test(h.label)));
  assert.ok(hits.some((h) => /Fatigue/.test(h.label) && /Exceeds All-Grade/i.test(h.label)));
});

test("trial_oncology_recist: 0 FPs on valid RECIST with NE, durable CBR, myeloma VGPR/CRi, NR OS, Grade 1-2 vs 3-4, and cross-arm AEs (negative)", () => {
  const clean = [
    "Table 1. Valid RECIST v1.1 tumor response (CBR = CR + PR + durable SD ≥24 weeks)",
    "Response\tDrug A (n = 50)\tControl (n = 50)",
    "CR\t4 (8.0%)\t1 (2.0%)",
    "PR\t16 (32.0%)\t9 (18.0%)",
    "SD\t15 (30.0%)\t18 (36.0%)",
    "PD\t12 (24.0%)\t19 (38.0%)",
    "NE\t3 (6.0%)\t3 (6.0%)",
    "ORR\t20 (40.0%)\t10 (20.0%)",
    "DCR\t35 (70.0%)\t28 (56.0%)",
    "CBR\t28 (56.0%)\t18 (36.0%)",
    "",
    "Table 2. Multiple myeloma response (IWG criteria including sCR and VGPR)",
    "Arm\tCR\tPR\tVGPR\tORR",
    "Quadruplet\t20%\t15%\t30%\t65%",
    "",
    "Table 3. Survival outcomes with not-reached OS and unit conversion",
    "Arm\tMedian PFS (weeks)\tMedian OS (months)",
    "Arm 1\t36.0\t14.5",
    "Arm 2\t18.2\tNR (95% CI 19.0-NR)",
    "",
    "Table 4. Adverse events by mutually exclusive severity bands and multi-arm comparison",
    "Adverse Event\tGrade 1-2 n (%)\tGrade 3-4 n (%)",
    "Neutropenia\t12 (12.0%)\t38 (38.0%)",
    "",
    "Table 5. Multi-arm AE table (no cross-arm false positives)",
    "Adverse Event\tDrug A\t\tDrug B\t",
    "\tAny Grade n (%)\tGrade ≥3 n (%)\tAny Grade n (%)\tGrade ≥3 n (%)",
    "Anemia\t15 (15.0%)\t4 (4.0%)\t50 (50.0%)\t28 (28.0%)",
  ].join("\n");
  assert.equal(scanTrialOncologyRecist(clean).length, 0);
});

test("trial_consort_prisma: catches CONSORT eligibility/arm-sum/loss-to-followup and PRISMA 3-stage flow errors (positive)", () => {
  const bad = [
    "CONSORT flow: A total of 250 patients were assessed for eligibility, of whom 40 were excluded, leaving 200 patients randomized.",
    "A total of 200 patients were randomized to drug A (n = 95) or placebo (n = 95).",
    "Of 95 patients allocated to drug A, 8 were lost to follow-up and 4 discontinued intervention, leaving 88 patients analyzed.",
    "",
    "PRISMA flow: A total of 1,250 records were identified through database searching and 50 additional records through other sources. After removing 300 duplicates, 950 records were screened.",
    "950 records were screened, of which 800 were excluded, leaving 120 full-text articles assessed for eligibility.",
    "120 full-text articles were assessed for eligibility, 95 were excluded with reasons, and 35 studies were included in the systematic review.",
  ].join("\n");
  const hits = scanTrialConsortPrisma(bad);
  assert.ok(hits.length >= 6);
  assert.ok(hits.every((h) => h.detector === "trial_consort_prisma"));
  assert.ok(hits.some((h) => /CONSORT eligibility flow/.test(h.label)));
  assert.ok(hits.some((h) => /sum of allocated arms/.test(h.label)));
  assert.ok(hits.some((h) => /CONSORT follow-up subtraction/.test(h.label)));
  assert.ok(hits.some((h) => /PRISMA identification flow/.test(h.label)));
  assert.ok(hits.some((h) => /PRISMA screening flow/.test(h.label)));
  assert.ok(hits.some((h) => /PRISMA full-text flow/.test(h.label)));
});

test("trial_consort_prisma: 0 FPs on valid flows, ITT analysis, run-in attrition, PRISMA 2020 unretrieved reports, and multi-report studies (negative)", () => {
  const clean = [
    "CONSORT flow: A total of 250 patients were assessed for eligibility, of whom 50 were excluded (35 did not meet inclusion criteria, 25 declined consent), leaving 200 patients randomized.",
    "A total of 200 patients were randomized to drug A (n = 100) or placebo (n = 100).",
    "Of 100 patients allocated to drug A, 8 were lost to follow-up and 4 discontinued intervention, and all 100 patients were analyzed by intention-to-treat.",
    "Of 100 patients allocated to placebo, 6 were lost to follow-up and 4 discontinued intervention, leaving 90 patients analyzed.",
    "",
    "PRISMA 2020 flow: A total of 1,250 records were identified through database searching and 50 additional records through other sources. After removing 300 duplicates, 1,000 records were screened.",
    "1,000 records were screened, of which 850 were excluded and 10 reports were not retrieved, leaving 140 full-text articles assessed for eligibility.",
    "140 full-text articles were assessed for eligibility, 110 were excluded with reasons, and 22 studies (30 reports) were included in the systematic review and 15 in the meta-analysis.",
  ].join("\n");
  assert.equal(scanTrialConsortPrisma(clean).length, 0);
});

test("clinical_physio_metabolic: catches Friedewald LDL (mg/dL & mmol/L), LDL+HDL>TC, MAP, AG, Atwater, and individual BMI contradictions (positive)", () => {
  const bad = [
    "Patient 1 had SBP = 120 mmHg, DBP = 80 mmHg, MAP = 108 mmHg; Na = 140 mEq/L, Cl = 104 mEq/L, HCO3 = 24 mEq/L, anion gap = 22 mEq/L.",
    "A 45-year-old man with height 180 cm, weight 81 kg, and BMI 31.2 kg/m2 presented for checkup.",
    "",
    "Table 1. Fasting lipid profiles (Friedewald LDL, mg/dL)",
    "Group\tTC\tHDL\tTG\tLDL",
    "Cohort A\t200\t50\t150\t145",
    "Cohort B\t180\t60\t100\t145",
    "",
    "Table 2. European fasting lipids (Friedewald LDL, mmol/L)",
    "Group\tTC (mmol/L)\tHDL (mmol/L)\tTG (mmol/L)\tLDL (mmol/L)",
    "Control\t5.20\t1.30\t2.20\t3.65",
    "",
    "Table 3. Meal macronutrient composition",
    "Meal\tCarb (g)\tProtein (g)\tFat (g)\tEnergy (kcal)",
    "Formula X\t50\t20\t10\t750",
    "",
    "Table 4. Individual patient anthropometrics",
    "Patient\tWeight (kg)\tHeight (cm)\tBMI (kg/m2)",
    "Patient 1\t70.0\t175\t28.4",
    "Patient 2\t198 lb\t70 in\t20.5",
  ].join("\n");
  const hits = scanClinicalPhysioMetabolic(bad);
  assert.ok(hits.length >= 8);
  assert.ok(hits.every((h) => h.detector === "clinical_physio_metabolic"));
  assert.ok(hits.some((h) => /Mean arterial pressure contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Anion gap contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Friedewald LDL contradicts/.test(h.label) && /Cohort A/.test(h.label)));
  assert.ok(hits.some((h) => /Lipid conservation violated/.test(h.label) && /Cohort B/.test(h.label)));
  assert.ok(hits.some((h) => /Friedewald LDL contradicts/.test(h.label) && /Control/.test(h.label)));
  assert.ok(hits.some((h) => /Atwater/.test(h.label)));
  assert.ok(hits.some((h) => /Individual BMI contradicts/.test(h.label) && /Patient 1/.test(h.label)));
  assert.ok(hits.some((h) => /Individual BMI contradicts/.test(h.label) && /Patient 2/.test(h.label)));
});

test("clinical_physio_metabolic: 0 FPs on valid tables, direct LDL, TG>=400, oscillometric/median MAP, K-inclusive/corrected AG, fiber/kJ Atwater, and group-mean BMI (negative)", () => {
  const clean = [
    "Table 1. Valid fasting lipid means (Friedewald, mg/dL) and hypertriglyceridemia exclusion",
    "Group\tTC\tHDL\tTG\tLDL",
    "Valid mean\t200.4\t50.2\t150.0\t120.2",
    "High TG\t260.0\t40.0\t450.0\t140.0",
    "",
    "Table 2. Direct enzymatic LDL assay (mg/dL)",
    "Group\tTC\tHDL\tTG\tLDL",
    "Direct arm\t200\t50\t150\t138",
    "",
    "Table 3. Invasive arterial line hemodynamics (median, IQR)",
    "Group\tSBP\tDBP\tMAP",
    "ICU cohort\t120 (110-130)\t80 (72-88)\t102 (94-110)",
    "",
    "Table 4. Electrolytes with potassium-inclusive anion gap",
    "Group\tNa\tK\tCl\tHCO3\tAG",
    "Arm 1\t140\t4.2\t104\t24\t16.2",
    "",
    "Table 5. Albumin-corrected anion gap",
    "Group\tNa\tCl\tHCO3\tAG",
    "Hypoalbuminemia\t140\t104\t24\t19.0",
    "",
    "Table 6. High-fiber meal and kJ energy",
    "Meal\tCarb (g)\tFiber (g)\tProtein (g)\tFat (g)\tEnergy (kJ)",
    "High-fiber\t60\t20\t20\t10\t1422",
    "",
    "Table 7. Group baseline anthropometrics (Mean ± SD — must NOT trigger individual BMI check)",
    "Group\tWeight (kg)\tHeight (cm)\tBMI (kg/m2)",
    "Control (n = 50)\t80.0 ± 18.0\t170.0 ± 12.0\t29.8 ± 5.2",
  ].join("\n");
  assert.equal(scanClinicalPhysioMetabolic(clean).length, 0);
});

test("Synthetic mutation recall suite (12 mutations across all 6 Field 18 detectors): 0% FP on clean baselines, 100% recall", () => {
  const cases = [
    {
      detector: "bayes_factor_odds",
      clean: "Experiment 1 yielded BF10 = 8.00 and BF01 = 0.125.",
      mutated: "Experiment 1 yielded BF10 = 8.00 and BF01 = 0.450.",
    },
    {
      detector: "bayes_factor_odds",
      clean: "Table 1. All candidate models\nModel\tP(M)\tP(M|y)\tBF10\nM0\t0.50\t0.20\t1.00\nM1\t0.50\t0.80\t4.00",
      mutated: "Table 1. All candidate models\nModel\tP(M)\tP(M|y)\tBF10\nM0\t0.50\t0.55\t1.00\nM1\t0.50\t0.80\t4.00",
    },
    {
      detector: "bayes_mcmc_diagnostics",
      clean: "Table 1. Stan summary\nParam\tMean\tSD\tMCSE\tESS\tRhat\nbeta\t0.50\t0.40\t0.020\t400\t1.00",
      mutated: "Table 1. Stan summary\nParam\tMean\tSD\tMCSE\tESS\tRhat\nbeta\t0.50\t0.40\t0.110\t400\t1.00",
    },
    {
      detector: "bayes_mcmc_diagnostics",
      clean: "Table 1. Stan summary\nParam\tMedian\t2.5%\t97.5%\tRhat\nbeta\t0.45\t0.10\t0.80\t1.01",
      mutated: "Table 1. Stan summary\nParam\tMedian\t2.5%\t97.5%\tRhat\nbeta\t0.95\t0.10\t0.80\t1.01",
    },
    {
      detector: "bayes_ic_loo_waic",
      clean: "Table 1. Model fit\nModel\telpd_loo\tLOOIC\nM1\t-125.0\t250.0",
      mutated: "Table 1. Model fit\nModel\telpd_loo\tLOOIC\nM1\t-125.0\t280.0",
    },
    {
      detector: "bayes_ic_loo_waic",
      clean: "Table 1. DIC summary\nModel\tD_bar\tpD\tDIC\nM1\t300.0\t12.5\t312.5",
      mutated: "Table 1. DIC summary\nModel\tD_bar\tpD\tDIC\nM1\t300.0\t12.5\t340.0",
    },
    {
      detector: "trial_oncology_recist",
      clean: "Table 1. RECIST response\nArm\tCR\tPR\tSD\tPD\tORR\tDCR\nA (n = 40)\t4 (10.0%)\t12 (30.0%)\t14 (35.0%)\t10 (25.0%)\t16 (40.0%)\t30 (75.0%)",
      mutated: "Table 1. RECIST response\nArm\tCR\tPR\tSD\tPD\tORR\tDCR\nA (n = 40)\t4 (10.0%)\t12 (30.0%)\t14 (35.0%)\t10 (25.0%)\t22 (55.0%)\t30 (75.0%)",
    },
    {
      detector: "trial_oncology_recist",
      clean: "Table 1. Survival\nArm\tMedian PFS (months)\tMedian OS (months)\nArm A\t8.4\t16.2",
      mutated: "Table 1. Survival\nArm\tMedian PFS (months)\tMedian OS (months)\nArm A\t19.4\t16.2",
    },
    {
      detector: "trial_consort_prisma",
      clean: "A total of 180 patients were assessed for eligibility, of whom 30 were excluded, leaving 150 patients randomized.",
      mutated: "A total of 180 patients were assessed for eligibility, of whom 30 were excluded, leaving 135 patients randomized.",
    },
    {
      detector: "trial_consort_prisma",
      clean: "800 records were identified through PubMed. After removing 200 duplicates, 600 records were screened.",
      mutated: "800 records were identified through PubMed. After removing 200 duplicates, 540 records were screened.",
    },
    {
      detector: "clinical_physio_metabolic",
      clean: "Table 1. Hemodynamics\nGroup\tSBP\tDBP\tMAP\nArm A\t120\t80\t93.3",
      mutated: "Table 1. Hemodynamics\nGroup\tSBP\tDBP\tMAP\nArm A\t120\t80\t112.0",
    },
    {
      detector: "clinical_physio_metabolic",
      clean: "Table 1. Individual subjects\nPatient\tWeight (kg)\tHeight (cm)\tBMI\nPatient 1\t72.0\t180\t22.2",
      mutated: "Table 1. Individual subjects\nPatient\tWeight (kg)\tHeight (cm)\tBMI\nPatient 1\t72.0\t180\t27.8",
    },
  ];

  let caught = 0;
  for (const c of cases) {
    assert.equal(scanFieldBayesianTrials(c.clean).length, 0, `Clean baseline FP for ${c.detector}`);
    const hits = scanFieldBayesianTrials(c.mutated).filter((h) => h.detector === c.detector);
    assert.ok(hits.length >= 1, `Mutation missed for ${c.detector}`);
    caught++;
  }
  assert.equal(caught, 12);
});

test("runDeterministicAudit wires scanFieldBayesianTrials cleanly and preserves EXAMPLE_TEXT 2 leads with 0 Field 18 hits", async () => {
  const exampleText =
    "Example only. For the 12 students, M = 3.43, n = 12. The test gave t(28) = 1.20, p = .004.";
  const exReport = await runDeterministicAudit(exampleText);
  assert.equal(exReport.coverage.detectorErrors.length, 0);
  assert.equal(scanFieldBayesianTrials(exampleText).length, 0);
  assert.equal(exReport.totalFlags, 2);

  const bayesSample = "In Study 1, BF10 = 12.00 and BF01 = 0.40, with R-hat = 0.82.";
  const bayesReport = await runDeterministicAudit(bayesSample);
  assert.equal(bayesReport.coverage.detectorErrors.length, 0);
  assert.ok(bayesReport.advancedChecks.some((f) => f.detector === "bayes_factor_odds"));
  assert.ok(bayesReport.advancedChecks.some((f) => f.detector === "bayes_mcmc_diagnostics"));
});

test("field-bayesian-trials.ts: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve(import.meta.dirname, "../src/lib/forensics/field-bayesian-trials.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+.*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  assert.ok(imports.every((i) => i.startsWith(".")));
  assert.equal(/^\s*\/\//m.test(src), false, "Inline // comments are disallowed");
  assert.equal(/\/\*/.test(src), false, "Inline /* */ comments are disallowed");
});
