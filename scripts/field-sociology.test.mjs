import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeIncidenceRate,
  computeBic,
  computePanelRho,
  computeAustinSmd,
  scanSocSurvivalPyRate,
  scanSocBicLlReplay,
  scanSocContingencyOr,
  scanSocInequalityBounds,
  scanSocPanelR2Bounds,
  scanSocPropensityBalance,
  scanFieldSociology,
} = tsReq("../src/lib/forensics/field-sociology.ts");

const { scanClinicalAndMatrixTables } = tsReq("../src/lib/forensics/clinical-tables.ts");

test("Pure Sociology math helpers satisfy incidence rate, BIC, panel rho, and Austin SMD identities", () => {
  assert.ok(Math.abs(computeIncidenceRate(59, 14107, 100000) - 418.232) < 0.01);
  assert.ok(Number.isNaN(computeIncidenceRate(10, 0, 1000)));

  assert.ok(Math.abs(computeBic(1000, 5, 1000) - (1000 + 5 * Math.log(1000))) < 1e-6);
  assert.ok(Number.isNaN(computeBic(1000, 5, 1)));

  assert.ok(Math.abs(computePanelRho(933.683, 1673.525) - 0.23738) < 1e-4);
  assert.ok(Math.abs(computePanelRho(3, 4, false) - 0.36) < 1e-6);
  assert.ok(Math.abs(computePanelRho(3, 7, true) - 0.3) < 1e-6);
  assert.ok(Number.isNaN(computePanelRho(0, 0)));

  assert.ok(Math.abs(computeAustinSmd(62.6, 13.9, 51.6, 18.0) - 0.68403) < 1e-4);
  assert.ok(Number.isNaN(computeAustinSmd(10, 0, 12, 0)));
});

test("soc_survival_py_rate: flags incidence rate mismatch and crude IRR contradiction (positive)", () => {
  const txt = [
    "Table 2. Unadjusted incidence rates per 1,000 person-years and crude IRR by education.",
    "Education\tEvents\tPerson-years\tRate per 1,000 PY\tCrude IRR",
    "College\t100\t10000\t10.00\tRef",
    "Some college\t150\t10000\t15.00\t1.50",
    "High school\t250\t20000\t125.00\t1.25",
    "Less than HS\t200\t10000\t20.00\t0.75",
  ].join("\n");
  const hits = scanSocSurvivalPyRate(txt);
  assert.ok(hits.some((h) => h.detector === "soc_survival_py_rate" && h.label.includes("incidence rate contradicts")));
  assert.ok(hits.some((h) => h.detector === "soc_survival_py_rate" && h.label.includes("Crude IRR contradicts")));
});

test("soc_survival_py_rate: 0 FPs on valid person-year rates, PY in thousands, and age-standardized rates (negative)", () => {
  const validTbl = [
    "Table 2. Incidence rates per 100,000 person-years.",
    "Group\tEvents\tPerson-years\tIncidence rate per 100,000 person-years",
    "Overall\t59\t14,107\t418.23",
    "Primary\t160\t148,337\t107.86",
  ].join("\n");
  assert.equal(scanSocSurvivalPyRate(validTbl).length, 0);

  const ageStdTbl = [
    "Table 3. Age-standardized mortality rates per 100,000 person-years.",
    "Group\tDeaths\tPerson-years\tAge-standardized rate per 100,000 PY",
    "Urban\t100\t50000\t342.10",
    "Rural\t150\t50000\t210.50",
  ].join("\n");
  assert.equal(scanSocSurvivalPyRate(ageStdTbl).length, 0);
});

test("soc_bic_ll_replay: flags BIC < -2LL, BIC < AIC, and BIC != -2LL + k*ln(N) (positive)", () => {
  const txt = [
    "Table 1. Fit indices for event-history models (N = 1000).",
    "Model\tLog-Likelihood\tParameters\tAIC\tBIC",
    "Model A\t-500.00\t5\t1010.00\t980.00",
    "Model B\t-113395.1\t201\t2271192.2\t228225.0",
    "Model C\t-480.00\t8\t976.00\t1295.26",
  ].join("\n");
  const hits = scanSocBicLlReplay(txt);
  assert.ok(hits.some((h) => h.label.includes("smaller than −2 × Log-Likelihood")));
  assert.ok(hits.some((h) => h.label.includes("smaller than AIC")));
  assert.ok(hits.some((h) => h.label.includes("contradicts −2LL + k·ln(N)")));
});

test("soc_bic_ll_replay: 0 FPs on exact Stata/R GLM BIC, k+1 intercept convention, and SABIC tables (negative)", () => {
  const validStata = [
    "Table 2. Logistic regression model comparison (N = 1020).",
    "Model\tLL\tdf\tAIC\tBIC\tSSA-BIC",
    "I\t-7869.380\t24\t15788.76\t15911.95\t15832.55",
    "II\t-7607.206\t33\t15282.41\t15449.95\t15341.96",
  ].join("\n");
  assert.equal(scanSocBicLlReplay(validStata).length, 0);

  const validCox = [
    "Table 3. Cox proportional hazards model comparison (N = 16,428).",
    "Model\tLog-Likelihood\tdf\tAIC\tBIC",
    "Cox PH\t-102162.25\t28\t204380.5\t204596.3",
  ].join("\n");
  assert.equal(scanSocBicLlReplay(validCox).length, 0);
});

test("soc_contingency_or: flags log-linear G2 p-value mismatch and row-wise crude OR contradiction (positive)", () => {
  const g2Txt = [
    "Table 4. Log-linear social mobility models.",
    "Model\tG2\tdf\tp-value",
    "Independence\t42.50\t9\t0.412",
    "Quasi-independence\t7.20\t6\t0.303",
  ].join("\n");
  assert.ok(scanSocContingencyOr(g2Txt).some((h) => h.label.includes("χ²/G² statistic contradicts")));

  const orTxt = [
    "Table 5. Educational attainment and homeownership.",
    "Education\tCases\tControls\tCrude OR",
    "College\t40\t160\tRef",
    "Some college\t60\t140\t1.71",
    "High school\t80\t120\t0.85",
  ].join("\n");
  assert.ok(scanSocContingencyOr(orTxt).some((h) => h.label.includes("Row-wise crude OR contradicts")));
});

test("soc_contingency_or: 0 FPs on SEM delta-chi2 invariance tables, adjusted ORs, and valid counts (negative)", () => {
  const invTxt = [
    "Table 3. Chi-Squared Difference Testing of Multiple Groups Models.",
    "Model\tdf\tχ2\tΔχ2\tp",
    "Factor Loadings + Intercepts\t24\t63.319\t0.021\t0.986",
    "Factor Loadings + Intercepts + Beta\t30\t68.675\t5.738\t0.453",
  ].join("\n");
  assert.equal(scanSocContingencyOr(invTxt).length, 0);

  const validOr = [
    "Table 5. Educational attainment and homeownership.",
    "Education\tCases\tControls\tCrude OR",
    "College\t40\t160\tRef",
    "High school\t80\t120\t2.67",
  ].join("\n");
  assert.equal(scanSocContingencyOr(validOr).length, 0);
});

test("soc_inequality_bounds: flags out-of-bounds Gini/Dissimilarity, CI outside bounds, and quintile sum/monotonicity errors (positive)", () => {
  const boundTxt = [
    "Table 6. Regional income inequality indices.",
    "Region\tGini coefficient\tDissimilarity index\tAtkinson index",
    "North\t0.34\t0.42\t0.18",
    "South\t1.41\t-0.12\t0.24",
  ].join("\n");
  const bHits = scanSocInequalityBounds(boundTxt);
  assert.ok(bHits.some((h) => h.label.includes("Gini coefficient outside mathematical bounds")));
  assert.ok(bHits.some((h) => h.label.includes("Dissimilarity index outside mathematical bounds")));

  const quintTxt = [
    "Table 7. Household income shares by quintile (%).",
    "Year\tQ1\tQ2\tQ3\tQ4\tQ5",
    "2010\t4.5\t10.2\t15.8\t23.5\t35.0",
    "2020\t4.1\t18.5\t12.1\t23.0\t42.3",
  ].join("\n");
  const qHits = scanSocInequalityBounds(quintTxt);
  assert.ok(qHits.some((h) => h.label.includes("do not sum to 100%")));
  assert.ok(qHits.some((h) => h.label.includes("violate Lorenz monotonicity")));

  const proseTxt = "The national Gini coefficient was 0.42 (95% CI: 0.45 to 0.51) across households.";
  assert.ok(scanSocInequalityBounds(proseTxt).some((h) => h.label.includes("falls outside its printed 95% CI")));
});

test("soc_inequality_bounds: 0 FPs on valid Gini/Theil/Concentration tables, year subheaders, and stacked leave-one-out panels (negative)", () => {
  const validTxt = [
    "Table 1. Inequality indices by year.",
    "Region\tGini index (95% CI)\tTheil index\tConcentration index",
    "\t1990\t2021\t2021",
    "Global\t0.57 (0.38 to 0.69)\t0.22\t-0.18",
    "Leave-one-unit-out influence on the 2022 Gini coefficient.",
    "Unit excluded\tGini without unit\tDifference from full sample",
    "Region A\t0.178\t-0.032",
  ].join("\n");
  assert.equal(scanSocInequalityBounds(validTxt).length, 0);
});

test("soc_panel_r2_bounds: flags panel R2 > 1 and xtreg rho != sigma_u^2 / (sigma_u^2 + sigma_e^2) (positive)", () => {
  const txt = [
    "Table 8. Random-effects GLS panel regression (xtreg).",
    "Statistic\tModel 1\tModel 2",
    "Within R²\t0.412\t1.150",
    "Between R²\t0.620\t0.680",
    "Overall R²\t0.510\t0.560",
    "sigma_u\t3.00\t4.00",
    "sigma_e\t4.00\t3.00",
    "rho\t0.360\t0.250",
  ].join("\n");
  const hits = scanSocPanelR2Bounds(txt);
  assert.ok(hits.some((h) => h.label.includes("outside [0, 1]")));
  assert.ok(hits.some((h) => h.label.includes("contradicts σ_u² / (σ_u² + σ_e²)")));
});

test("soc_panel_r2_bounds: 0 FPs on exact Stata xtreg output and valid panel tables (negative)", () => {
  const validXtreg = [
    "Table 9. Random-effects GLS regression (xtreg).",
    "Statistic\tModel 1\tModel 2",
    "Within R²\t0.7336\t0.7926",
    "Between R²\t0.9200\t0.2982",
    "Overall R²\t0.7361\t0.3104",
    "sigma_u\t933.683\t0.1244",
    "sigma_e\t1673.525\t0.0148",
    "rho\t0.237\t0.986",
  ].join("\n");
  assert.equal(scanSocPanelR2Bounds(validXtreg).length, 0);
});

test("soc_propensity_balance: flags continuous/binary SMD contradictions and IPW ESS > N (positive)", () => {
  const smdTxt = [
    "Table 10. Baseline characteristics after propensity score matching.",
    "Characteristic\tTreated (n = 44)\tControl (n = 88)\tSMD",
    "Age, years (mean ± SD)\t38.9 ± 12.4\t39.1 ± 11.8\t0.02",
    "Stimulation intensity\t113.4 ± 8.1\t115.9 ± 7.4\t0.12",
    "Female, n (%)\t25 (56.8%)\t30 (34.1%)\t0.04",
  ].join("\n");
  const hits = scanSocPropensityBalance(smdTxt);
  assert.ok(hits.some((h) => h.label.includes("SMD contradicts group means and SDs")));
  assert.ok(hits.some((h) => h.label.includes("Binary covariate SMD contradicts")));

  const essTxt = [
    "Table 11. Inverse probability weighting (IPW) sample summary.",
    "Group\tN\tESS",
    "Treated\t400\t485.2",
    "Control\t600\t488.1",
  ].join("\n");
  assert.ok(scanSocPropensityBalance(essTxt).some((h) => h.label.includes("ESS) exceeds actual sample size N")));
});

test("soc_propensity_balance: 0 FPs on valid Austin SMD, Max SMD multi-arm tables, ASD diagnostic groups, and Bayesian MCMC ESS (negative)", () => {
  const validPsm = [
    "Table 1. Cohort characteristics before and after propensity score matching.",
    "Variable\tBefore TTCA (n = 210)\tBefore ORIF (n = 24,130)\tBefore Std Diff\tAfter TTCA (n = 210)\tAfter ORIF (n = 210)\tAfter Std Diff",
    "Age, years (mean ± SD)\t62.6 ± 13.9\t51.6 ± 18.0\t0.6827\t62.6 ± 13.9\t63.8 ± 13.6\t0.0873",
    "Female, n (%)\t128 (61.0%)\t16,908 (70.1%)\t0.1927\t128 (61.0%)\t130 (61.9%)\t0.0196",
  ].join("\n");
  assert.equal(scanSocPropensityBalance(validPsm).length, 0);

  const multiArmMaxSmd = [
    "Table 2. Baseline characteristics across three groups.",
    "Characteristic\tGroup A (n = 537)\tGroup B (n = 400)\tGroup C (n = 1003)\tMaximal SMD",
    "Age (years)\t67.4 ± 11.5\t66.3 ± 11.8\t65.9 ± 11.1\t0.128",
  ].join("\n");
  assert.equal(scanSocPropensityBalance(multiArmMaxSmd).length, 0);

  const asdTable = [
    "Table 3. Sociodemographic characteristics by diagnostic group.",
    "Measure\tDLD (N = 64)\tLD (N = 13)\tASD (N = 21)\tp-value",
    "Age in years (mean ± SD)\t7.28 (1.25)\t10.38 (2.06)\t10.57 (1.96)\t<0.001",
  ].join("\n");
  assert.equal(scanSocPropensityBalance(asdTable).length, 0);

  const mcmcEss = [
    "Table 4. Bayesian MCMC posterior diagnostics (Stan, 4000 draws).",
    "Parameter\tN\tESS",
    "Beta_1\t200\t1840",
  ].join("\n");
  assert.equal(scanSocPropensityBalance(mcmcEss).length, 0);
});

test("clinical-tables FP hardening: eliminates European decimal-comma SMD, SMD %, Sensitivity Analysis AOR, P for interaction, SmartPLS unsigned |t|, and BDHS weighted % FPs with 0 TP loss", () => {
  const euroSmdFp = [
    "Table 1. Effect sizes.",
    "Outcome\tHedges' g\tCohen f2\tSMD, %",
    "Row 1\t0,128\t0,030\t-26.1",
  ].join("\n");
  const euroRes = scanClinicalAndMatrixTables(euroSmdFp);
  assert.equal(euroRes.findings.filter((f) => f.detector === "meta_extreme_smd").length, 0);

  const realSmdTp = [
    "Table 1. Meta-analysis summary.",
    "Study\tN\tCohen's d",
    "Study A\t40\t41.9",
    "Study B\t55\t0.42",
  ].join("\n");
  assert.ok(
    scanClinicalAndMatrixTables(realSmdTp).findings.some((f) => f.detector === "meta_extreme_smd"),
  );

  const sensAnalysisFp = [
    "Table 2. Sensitivity analysis regression.",
    "Variable\tSensitivity Analysis AOR (95% CI)\tSpecific milk-protein IgE",
    "Overweight\t0.93 (0.70–1.23)\t0.85 (0.72–0.98)",
    "LR- (95% CI)\t0.95 (0.80–1.10)\t0.97 (0.92–1.03)",
  ].join("\n");
  assert.equal(
    scanClinicalAndMatrixTables(sensAnalysisFp).findings.filter((f) =>
      f.label.includes("Bounded [0, 1]"),
    ).length,
    0,
  );

  const realAucTp = [
    "Table 2. Diagnostic accuracy.",
    "Model\tN\tAUC (95% CI)",
    "Model 1\t120\t0.95 (0.88–1.09)",
    "Model 2\t120\t0.82 (0.74–0.90)",
  ].join("\n");
  assert.ok(
    scanClinicalAndMatrixTables(realAucTp).findings.some((f) =>
      f.label.includes("Bounded [0, 1]"),
    ),
  );

  const interactionPFp = [
    "Table 3. Stratified odds ratios.",
    "Group\tOR (95% CI)\tP for interaction",
    "Hispanic\t1.43 (1.35–1.52)\t0.594",
    "NHPI\t2.85 (1.61–5.07)\t0.377",
  ].join("\n");
  assert.equal(
    scanClinicalAndMatrixTables(interactionPFp).findings.filter((f) =>
      f.label.includes("Strong 95% CI"),
    ).length,
    0,
  );

  const smartPlsFp = [
    "Table 4. Structural model bootstrapping estimation.",
    "Path\tβ\tt-stat\tp-value",
    "A -> B\t-0.197\t3.912\t<0.001",
    "A -> C\t-0.351\t9.312\t<0.001",
    "C -> D\t0.295\t10.716\t<0.001",
  ].join("\n");
  assert.equal(
    scanClinicalAndMatrixTables(smartPlsFp).findings.filter((f) =>
      f.label.includes("opposite signs"),
    ).length,
    0,
  );

  const realSignFlipTp = [
    "Table 4. OLS regression.",
    "Predictor\tB\tt\tp",
    "Age\t-0.25\t-3.10\t0.002",
    "Income\t-0.40\t4.85\t<0.001",
    "Education\t0.30\t3.50\t0.001",
  ].join("\n");
  assert.ok(
    scanClinicalAndMatrixTables(realSignFlipTp).findings.some((f) =>
      f.label.includes("opposite signs"),
    ),
  );

  const weightedSurveyFp = [
    "Table 1. Characteristics of adults, BDHS 2022 (weighted percentages).",
    "Characteristic\tOverall (N = 13,760)\tHypertensive (n = 2,894)",
    "18–34\t5,601 (40.7%)\t410 (13.8%)",
  ].join("\n");
  assert.equal(
    scanClinicalAndMatrixTables(weightedSurveyFp).findings.filter(
      (f) => f.detector === "clinical_rct_2x2",
    ).length,
    0,
  );
});

test("field-sociology: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve("src/lib/forensics/field-sociology.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^import\s+.*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  assert.ok(imports.every((i) => i.startsWith("./") || i.startsWith("../")));
  assert.equal(/^\s*\/\//m.test(src), false);
  assert.equal(/\/\*/.test(src), false);
  assert.equal(scanFieldSociology("").length, 0);
});
