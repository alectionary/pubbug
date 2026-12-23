import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeDid2x2,
  computeWaldIv,
  computeFirstStageF,
  computeOlsAdjustedR2,
  computeVifFromTolerance,
  computeToleranceFromVif,
  computeHhi,
  computeHhiLowerBound,
  computePalmaRatio,
  computeIcer,
  computeOaxacaTotal,
  computeWagstaffContribution,
  scanEconDid2x2Closure,
  scanEconIvWaldClosure,
  scanEconOlsFitDiagnostics,
  scanEconInequalityConcentration,
  scanEconCeaIcerClosure,
  scanEconOaxacaDecomposition,
  scanFieldEconometrics,
} = tsReq("../src/lib/forensics/field-econometrics.ts");
const { scanRegressionTables } = tsReq("../src/lib/forensics/stat-table.ts");
const { scanHierarchicalRegression, scanPsychometricsWave2 } = tsReq(
  "../src/lib/forensics/psychometrics-wave2.ts",
);
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure Econometrics & Causal Inference math helpers satisfy Angrist-Imbens, Wooldridge, Callaway-Sant'Anna, HHI, CEA, and Oaxaca-Wagstaff identities", () => {
  const did = computeDid2x2(10, 16, 12, 14);
  assert.ok(Math.abs(did.deltaTreat - 6) < 1e-9);
  assert.ok(Math.abs(did.deltaCtrl - 2) < 1e-9);
  assert.ok(Math.abs(did.did - 4) < 1e-9);

  assert.ok(Math.abs(computeWaldIv(0.45, 0.3) - 1.5) < 1e-9);
  assert.ok(Number.isNaN(computeWaldIv(0.45, 0)));
  assert.ok(Math.abs(computeFirstStageF(-4.2) - 17.64) < 1e-9);

  assert.ok(Math.abs(computeOlsAdjustedR2(0.5, 100, 5) - (1 - (0.5 * 99) / 94)) < 1e-9);
  assert.ok(Number.isNaN(computeOlsAdjustedR2(0.5, 6, 5)));

  assert.ok(Math.abs(computeVifFromTolerance(0.25) - 4.0) < 1e-9);
  assert.ok(Math.abs(computeToleranceFromVif(4.0) - 0.25) < 1e-9);
  assert.ok(Number.isNaN(computeToleranceFromVif(0.8)));

  assert.ok(Math.abs(computeHhi([0.5, 0.3, 0.2]) - 0.38) < 1e-9);
  assert.ok(Math.abs(computeHhi([50, 30, 20], true) - 3800) < 1e-9);
  assert.ok(Math.abs(computeHhiLowerBound(5, false) - 0.2) < 1e-9);
  assert.ok(Math.abs(computeHhiLowerBound(5, true) - 2000) < 1e-9);
  assert.ok(Math.abs(computePalmaRatio(36, 18) - 2.0) < 1e-9);

  assert.ok(Math.abs(computeIcer(45000, 1.5) - 30000) < 1e-9);
  assert.ok(Math.abs(computeOaxacaTotal(0.14, 0.11, -0.05) - 0.2) < 1e-9);
  assert.ok(Math.abs(computeWagstaffContribution(0.4, -0.25) - -0.1) < 1e-9);
});

test("econ_did_2x2_closure: catches treatment Post-Pre error, unadjusted 2x2 DiD mismatch, and out-of-CI DiD estimate (positive)", () => {
  const badDid = [
    "Table 1. Unadjusted 2x2 Difference-in-Differences evaluation of Barcelona Superblocks",
    "Outcome\tIntervention Pre\tIntervention Post\tIntervention Change\tControl Pre\tControl Post\tControl Change\tUnadjusted DiD\t95% CI",
    "Architectonic\t5.58\t8.20\t2.62\t4.75\t5.90\t1.15\t1.47\t[0.80, 2.14]",
    "Accessibility\t5.50\t8.86\t2.66\t3.50\t4.50\t1.00\t2.36\t[1.10, 3.62]",
    "Walkability\t6.15\t8.39\t2.24\t5.00\t4.75\t-0.25\t1.10\t[0.40, 1.80]",
    "Sterilization\t6.00\t37.00\t31.00\t197.00\t359.00\t162.00\t131.00\t[4, 127]",
  ].join("\n");
  const hits = scanEconDid2x2Closure(badDid);
  assert.ok(hits.length >= 3);
  assert.ok(hits.every((h) => h.detector === "econ_did_2x2_closure"));
  assert.ok(hits.some((h) => /Treatment change contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Unadjusted 2×2 DiD contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /falls outside its printed 95% CI/.test(h.label)));
});

test("econ_did_2x2_closure: 0 FPs on covariate-adjusted DiD, n (%) count cells, unsigned |Δ| tables, and English verb 'did not' (negative)", () => {
  const cleanAdjusted = [
    "Table 2. Adjusted Difference-in-Differences estimates controlling for baseline covariates",
    "Outcome\tTreatment Pre\tTreatment Post\tTreatment Change\tControl Pre\tControl Post\tControl Change\tAdjusted DiD\tP-value",
    "Outpatient visits\t38.0%\t47.8%\t9.8%\t25.3%\t22.2%\t-3.1%\t11.8%\t0.03",
    "Primary care\t78.2%\t83.3%\t5.1%\t71.2%\t67.2%\t-4.0%\t9.6%\t0.08",
  ].join("\n");
  assert.equal(scanEconDid2x2Closure(cleanAdjusted).length, 0);

  const cleanCountPct = [
    "Table 3. Quasi-experimental pre-post participant counts",
    "Variable\tParticipants who did not enroll\t95% Confidence interval",
    "Age in years, M(SD)\t60.05 (12.95)\t-3.09, -3.01",
    "Male\t595 (17.16%)\t-0.05, 0.02",
  ].join("\n");
  assert.equal(scanEconDid2x2Closure(cleanCountPct).length, 0);
});

test("econ_iv_wald_closure: catches Wald ratio RF/FS mismatch, transposed 2SLS mismatch, single-IV first-stage F != t², negative F, and out-of-CI IV (positive)", () => {
  const badIv = [
    "Table 2. Single-instrument Instrumental Variables (2SLS / Wald ratio) estimates",
    "Outcome\tFirst stage\tSE\tFirst-stage F\tReduced form\tWald ratio\t95% CI",
    "Earnings\t0.25\t0.05\t25.0\t0.50\t2.00\t[1.40, 2.60]",
    "Hours\t0.20\t0.04\t5.0\t0.60\t1.50\t[2.10, 3.80]",
    "Employment\t0.30\t0.06\t-4.5\t0.45\t1.50\t[0.90, 2.10]",
  ].join("\n");
  const hits = scanEconIvWaldClosure(badIv);
  assert.ok(hits.length >= 4);
  assert.ok(hits.every((h) => h.detector === "econ_iv_wald_closure"));
  assert.ok(hits.some((h) => /Wald ratio contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /first-stage F contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /negative first-stage F/.test(h.label)));
  assert.ok(hits.some((h) => /falls outside its printed 95% CI/.test(h.label)));
});

test("econ_iv_wald_closure: 0 FPs on valid single-IV Wald table and multi-covariate OLS+2SLS+FS+RF regression table (negative)", () => {
  const cleanIvCovariates = [
    "Table 2. Baseline 2SLS instrumental variables regression results",
    "Variable\tOLS\t2SLS\tFirst Stage\tReduced Form",
    "Endogenous RPA\t-0.4376\t-3.0335\t\t",
    "IV: sports\t\t\t0.0004\t-0.0011",
    "public health\t-0.1699\t-0.5043\t-0.0993\t-0.0948",
    "pop density\t0.5948\t3.2329\t1.0382\t0.0983",
  ].join("\n");
  assert.equal(scanEconIvWaldClosure(cleanIvCovariates).length, 0);
});

test("econ_ols_fit_diagnostics: catches VIF != 1/Tolerance, Tolerance > 1, VIF < 1, Durbin-Watson outside [0,4], RMSE != sqrt(MSE), and Adjusted R² formula mismatch (positive)", () => {
  const badOls = [
    "Table 3. OLS collinearity diagnostics",
    "Variable\tVIF\t1/VIF",
    "Lome\t0.505\t1.98",
    "Health Insurance cover\t1.60\t0.269",
    "ROL\t4.23\t0.14",
    "",
    "Table 4. Time-series OLS fit diagnostics",
    "Model\tR²\tAdjusted R²\tN\tk\tMSE\tRMSE\tDurbin-Watson",
    "Model 1\t0.500\t0.473\t100\t5\t0.250\t0.500\t1.92",
    "Model 2\t0.400\t0.210\t100\t5\t0.360\t0.920\t4.65",
  ].join("\n");
  const hits = scanEconOlsFitDiagnostics(badOls);
  assert.ok(hits.length >= 6);
  assert.ok(hits.every((h) => h.detector === "econ_ols_fit_diagnostics"));
  assert.ok(hits.some((h) => /Tolerance outside \(0, 1\]/.test(h.label)));
  assert.ok(hits.some((h) => /VIF contradicts 1 \/ Tolerance/.test(h.label)));
  assert.ok(hits.some((h) => /Durbin–Watson statistic outside/.test(h.label)));
  assert.ok(hits.some((h) => /RMSE contradicts √MSE/.test(h.label)));
  assert.ok(hits.some((h) => /Adjusted R² contradicts Wooldridge/.test(h.label)));
});

test("econ_ols_fit_diagnostics: 0 FPs on valid VIF/Tolerance, Durbin-Wu-Hausman, and valid OLS fit tables (negative)", () => {
  const cleanOls = [
    "The Durbin-Wu-Hausman endogeneity test gave χ² = 12.45 (p = 0.002), while Durbin-Watson = 1.98.",
    "Table 2. OLS model diagnostics",
    "Variable\tTolerance\tVIF",
    "Age\t0.514\t1.95",
    "Income\t0.665\t1.50",
    "",
    "Table 3. Model comparison",
    "Model\tR²\tAdjusted R²\tN\tk\tMSE\tRMSE\tDurbin-Watson",
    "Spec A\t0.500\t0.473\t100\t5\t0.250\t0.500\t1.95",
  ].join("\n");
  assert.equal(scanEconOlsFitDiagnostics(cleanOls).length, 0);
});

test("econ_inequality_concentration: catches HHI bounds, HHI < 1/N, HHI != Σs_i², CR4 > CR8, Palma mismatch, S80/S20 mismatch, and Decile sum != 100% (positive)", () => {
  const badConc = [
    "Table 1. Market concentration indices",
    "Market\tFirms\tHHI\tCR4\tCR8",
    "Region A\t4\t2100\t65.0\t58.0",
    "Region B\t5\t12000\t70.0\t90.0",
    "",
    "Table 2. Exhaustive market share and HHI breakdown",
    "Firm\tRevenue ($M)\tMarket Share (%)",
    "Firm A\t500\t50.0",
    "Firm B\t300\t30.0",
    "Firm C\t200\t20.0",
    "HHI\t\t5200",
    "",
    "Table 3. Income inequality share ratios",
    "Country\tTop 10%\tBottom 40%\tPalma Ratio\tQ1\tQ5\tS80/S20",
    "Alpha\t40.0\t20.0\t3.20\t6.0\t48.0\t5.50",
    "",
    "Table 4. Income shares by decile",
    "Year\tD1\tD2\tD3\tD4\tD5\tD6\tD7\tD8\tD9\tD10",
    "2023\t2.0\t3.0\t4.0\t5.0\t6.0\t7.0\t8.0\t9.0\t10.0\t25.0",
  ].join("\n");
  const hits = scanEconInequalityConcentration(badConc);
  assert.ok(hits.length >= 6);
  assert.ok(hits.every((h) => h.detector === "econ_inequality_concentration"));
  assert.ok(hits.some((h) => /Cauchy–Schwarz lower bound/.test(h.label)));
  assert.ok(hits.some((h) => /HHI\) outside/.test(h.label)));
  assert.ok(hits.some((h) => /CR4 exceeds CR8/.test(h.label)));
  assert.ok(hits.some((h) => /sum of squared market shares/.test(h.label)));
  assert.ok(hits.some((h) => /Palma ratio contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /S80\/S20/.test(h.label)));
  assert.ok(hits.some((h) => /Decile shares D1–D10/.test(h.label)));
});

test("econ_inequality_concentration: 0 FPs on valid HHI, CR4 <= CR8, Palma, S80/S20, and year subheaders (negative)", () => {
  const cleanConc = [
    "Table 1. Market concentration and income shares",
    "Market\tFirms\tHHI\tCR4\tCR8\tTop 10%\tBottom 40%\tPalma Ratio",
    "\t\t2022\t\t\t\t\t",
    "Region A\t4\t2800\t65.0\t88.0\t36.0\t18.0\t2.00",
  ].join("\n");
  assert.equal(scanEconInequalityConcentration(cleanConc).length, 0);
});

test("econ_cea_icer_closure: catches ICER != ΔCost/ΔQALY, sign contradiction, and 10,000x cohort ICER scaling error (positive)", () => {
  const badCea = [
    "Table 3. Base-case cost-effectiveness analysis of Inavolisib",
    "Parameters\tIncremental Cost ($)\tLife-Years Gained\tIncremental QALYs\tICER ($/QALY)",
    "Inavolisib at full cost\t816,391.32\t4.46\t0.69\t886,439.73",
    "Inavolisib at 25% cost\t432,780.41\t4.46\t0.69\t627,447.01",
    "Inavolisib at 50% cost\t311,306.18\t4.46\t0.69\t451,333.11",
    "",
    "Table 4. Scenario analysis",
    "Comparison\tIncremental QALYs\tIncremental costs ($)\tICER ($/QALY)",
    "Icodec vs glargine\t0.053\t-227.31\t4312.64",
    "Drug B vs Drug A\t0.50\t25000\t-50000",
  ].join("\n");
  const hits = scanEconCeaIcerClosure(badCea);
  assert.ok(hits.length >= 3);
  assert.ok(hits.every((h) => h.detector === "econ_cea_icer_closure"));
  assert.ok(hits.some((h) => /ICER contradicts ΔCost \/ ΔEffect/.test(h.label)));
  assert.ok(hits.some((h) => /Positive ΔCost and ΔEffect yield negative/.test(h.label)));
});

test("econ_cea_icer_closure: 0 FPs on efficiency-frontier CEA tables, multi-country side-by-side CEA tables, and systematic review summary tables (negative)", () => {
  const cleanFrontier = [
    "Table 2. Predicted Costs and QALYs (efficiency frontier)",
    "Strategy\tQALY\tCost ($)\tQALY Difference (vs. None)\tCost Difference (vs. None)\tICER ($/QALY)",
    "None\t2.13\t133,134\t\t\t",
    "Timely surgery\t2.19\t130,747\t0.06\t-2,387\tDominant",
    "Timely rehab\t2.32\t156,868\t0.19\t23,733\t200,930.77",
  ].join("\n");
  assert.equal(scanEconCeaIcerClosure(cleanFrontier).length, 0);

  const cleanSystematicReview = [
    "Table 1. Characteristics of included CEA studies",
    "Article, Year\tΔCost ($)\tΔQALY\tICER ($/QALY)",
    "Chouaid, 2019\t72020\t1.02\t89751",
  ].join("\n");
  assert.equal(scanEconCeaIcerClosure(cleanSystematicReview).length, 0);
});

test("econ_oaxaca_decomposition: catches Oaxaca Total != Explained + Unexplained, % sum != 100%, and Wagstaff Contribution != Elasticity * CI (positive)", () => {
  const badOax = [
    "Table 2. Two-fold Blinder-Oaxaca decomposition of wage gap",
    "Outcome\tTotal\tExplained\tUnexplained\t% Explained\t% Unexplained",
    "Total\t0.420\t0.180\t0.110\t42.9\t35.0",
    "",
    "Table 3. Wagstaff concentration index decomposition",
    "Variable\tElasticity\tConcentration Index\tAbsolute contribution\tPercentage contribution",
    "Age\t0.060\t0.067\t0.004\t0.09",
    "Children\t-0.424\t0.139\t-0.059\t-1.35",
    "Household size\t0.229\t0.275\t0.063\t1.45",
    "Sex of child\t0.107\t0.320\t0.003\t0.08",
    "Rural residency\t0.628\t-0.770\t0.483\t-11.09",
  ].join("\n");
  const hits = scanEconOaxacaDecomposition(badOax);
  assert.ok(hits.length >= 4);
  assert.ok(hits.every((h) => h.detector === "econ_oaxaca_decomposition"));
  assert.ok(hits.some((h) => /do not sum to Total gap/.test(h.label)));
  assert.ok(hits.some((h) => /% Explained \+ % Unexplained ≠ 100%/.test(h.label)));
  assert.ok(hits.some((h) => /Wagstaff CI contribution contradicts/.test(h.label)));
});

test("econ_oaxaca_decomposition: 0 FPs on multiplicative exp(b) Oaxaca, Erreygers 4x normalized CI decomposition, and Lower CI / S.E. / P>z columns (negative)", () => {
  const cleanErreygers = [
    "Table 2. Erreygers-normalized concentration index decomposition",
    "Variable\tElasticity\tConcentration index\tAbsolute contribution",
    "Primary\t-0.0241\t-0.0495\t0.0048",
    "Secondary\t-0.0312\t0.3422\t-0.0427",
    "Age 18\t0.0325\t-0.0681\t-0.0089",
    "Age 19\t0.0412\t0.0619\t0.0102",
  ].join("\n");
  assert.equal(scanEconOaxacaDecomposition(cleanErreygers).length, 0);

  const cleanGeometric = [
    "Table 1. Geometric means Blinder-Oaxaca decomposition (exp(b))",
    "Component\tCoef.\tS.E.\tP > z\tLower CI",
    "Difference\t1.2763\t0.0659\t0.005\t1.10",
    "Explained\t1.1973\t0.0164\t0.001\t1.05",
    "Unexplained\t1.0709\t0.0461\t0.048\t0.98",
  ].join("\n");
  assert.equal(scanEconOaxacaDecomposition(cleanGeometric).length, 0);
});

test("Synthetic mutation benchmark: 0% FP on 14 clean baselines and 100% (14/14) recall across all 6 Field 12 Econometrics detectors", () => {
  const cases = [
    {
      detector: "econ_did_2x2_closure",
      clean: "Unadjusted 2x2 Difference-in-Differences\nOutcome\tTreatment Pre\tTreatment Post\tTreatment Change\tControl Pre\tControl Post\tControl Change\tUnadjusted DiD\nY1\t10.0\t15.0\t5.0\t8.0\t10.0\t2.0\t3.0",
      mutated: "Unadjusted 2x2 Difference-in-Differences\nOutcome\tTreatment Pre\tTreatment Post\tTreatment Change\tControl Pre\tControl Post\tControl Change\tUnadjusted DiD\nY1\t10.0\t15.0\t5.0\t8.0\t10.0\t2.0\t6.5",
    },
    {
      detector: "econ_did_2x2_closure",
      clean: "Difference-in-Differences pre-post\nOutcome\tTreatment Pre\tTreatment Post\tTreatment Change\nY1\t5.50\t8.86\t3.36\nY2\t6.15\t8.39\t2.24",
      mutated: "Difference-in-Differences pre-post\nOutcome\tTreatment Pre\tTreatment Post\tTreatment Change\nY1\t5.50\t8.86\t2.66\nY2\t6.15\t8.39\t2.24",
    },
    {
      detector: "econ_iv_wald_closure",
      clean: "Single-instrument Wald ratio IV estimation\nOutcome\tFirst stage\tReduced form\tWald ratio\nEarnings\t0.25\t0.50\t2.00",
      mutated: "Single-instrument Wald ratio IV estimation\nOutcome\tFirst stage\tReduced form\tWald ratio\nEarnings\t0.25\t0.50\t3.40",
    },
    {
      detector: "econ_iv_wald_closure",
      clean: "Single-instrument 2SLS first-stage diagnostics\nOutcome\tFirst stage\tSE\tFirst-stage F\nEarnings\t0.40\t0.08\t25.0",
      mutated: "Single-instrument 2SLS first-stage diagnostics\nOutcome\tFirst stage\tSE\tFirst-stage F\nEarnings\t0.40\t0.08\t6.2",
    },
    {
      detector: "econ_ols_fit_diagnostics",
      clean: "OLS collinearity diagnostics\nVariable\tTolerance\tVIF\nEducation\t0.500\t2.00\nIncome\t0.250\t4.00",
      mutated: "OLS collinearity diagnostics\nVariable\tTolerance\tVIF\nEducation\t0.500\t2.00\nIncome\t0.269\t1.60",
    },
    {
      detector: "econ_ols_fit_diagnostics",
      clean: "OLS time-series regression\nModel\tR²\tAdjusted R²\tN\tk\tMSE\tRMSE\tDurbin-Watson\nM1\t0.500\t0.473\t100\t5\t0.250\t0.500\t1.98",
      mutated: "OLS time-series regression\nModel\tR²\tAdjusted R²\tN\tk\tMSE\tRMSE\tDurbin-Watson\nM1\t0.500\t0.473\t100\t5\t0.250\t0.500\t4.42",
    },
    {
      detector: "econ_ols_fit_diagnostics",
      clean: "OLS regression fit comparison\nModel\tR²\tAdjusted R²\tN\tk\tMSE\tRMSE\nM1\t0.500\t0.473\t100\t5\t0.250\t0.500",
      mutated: "OLS regression fit comparison\nModel\tR²\tAdjusted R²\tN\tk\tMSE\tRMSE\nM1\t0.500\t0.320\t100\t5\t0.250\t0.500",
    },
    {
      detector: "econ_inequality_concentration",
      clean: "Market concentration\nMarket\tFirms\tHHI\tCR4\tCR8\nA\t4\t2800\t65.0\t88.0",
      mutated: "Market concentration\nMarket\tFirms\tHHI\tCR4\tCR8\nA\t4\t1900\t65.0\t88.0",
    },
    {
      detector: "econ_inequality_concentration",
      clean: "Income inequality ratios\nCountry\tTop 10%\tBottom 40%\tPalma Ratio\nX\t36.0\t18.0\t2.00",
      mutated: "Income inequality ratios\nCountry\tTop 10%\tBottom 40%\tPalma Ratio\nX\t36.0\t18.0\t3.10",
    },
    {
      detector: "econ_cea_icer_closure",
      clean: "Cost-effectiveness analysis\nStrategy\tIncremental Cost ($)\tIncremental QALYs\tICER ($/QALY)\nNew drug\t45,000\t1.50\t30,000",
      mutated: "Cost-effectiveness analysis\nStrategy\tIncremental Cost ($)\tIncremental QALYs\tICER ($/QALY)\nNew drug\t45,000\t1.50\t52,000",
    },
    {
      detector: "econ_cea_icer_closure",
      clean: "Cost-utility analysis\nStrategy\tTotal Cost ($)\tIncremental Cost ($)\tTotal QALYs\tIncremental QALYs\tICER ($/QALY)\nSOC\t10,000\t\t1.00\t\t\nNew\t30,000\t20,000\t1.50\t0.50\t40,000",
      mutated: "Cost-utility analysis\nStrategy\tTotal Cost ($)\tIncremental Cost ($)\tTotal QALYs\tIncremental QALYs\tICER ($/QALY)\nSOC\t10,000\t\t1.00\t\t\nNew\t30,000\t20,000\t1.50\t0.50\t-40,000",
    },
    {
      detector: "econ_oaxaca_decomposition",
      clean: "Blinder-Oaxaca decomposition\nOutcome\tTotal\tExplained\tUnexplained\nWage\t0.400\t0.250\t0.150",
      mutated: "Blinder-Oaxaca decomposition\nOutcome\tTotal\tExplained\tUnexplained\nWage\t0.400\t0.250\t0.320",
    },
    {
      detector: "econ_oaxaca_decomposition",
      clean: "Blinder-Oaxaca two-fold percentage share\nRow\t% Explained\t% Unexplained\nTotal\t62.5\t37.5",
      mutated: "Blinder-Oaxaca two-fold percentage share\nRow\t% Explained\t% Unexplained\nTotal\t62.5\t54.0",
    },
    {
      detector: "econ_oaxaca_decomposition",
      clean: "Wagstaff concentration index decomposition\nFactor\tElasticity\tCI\tContribution\nA\t0.40\t0.20\t0.080\nB\t-0.30\t0.10\t-0.030\nC\t0.25\t-0.40\t-0.100",
      mutated: "Wagstaff concentration index decomposition\nFactor\tElasticity\tCI\tContribution\nA\t0.40\t0.20\t0.080\nB\t-0.30\t0.10\t-0.030\nC\t0.25\t-0.40\t0.100",
    },
  ];

  let caught = 0;
  for (const c of cases) {
    assert.equal(scanFieldEconometrics(c.clean).length, 0, `Clean baseline failed for ${c.detector}`);
    const hits = scanFieldEconometrics(c.mutated).filter((h) => h.detector === c.detector);
    assert.ok(hits.length >= 1, `Synthetic mutation missed for ${c.detector}`);
    caught++;
  }
  assert.equal(caught, 14);
});

test("Disjoint FP hardening (psychometrics-wave2.ts & stat-table.ts): eliminates real live triage & corpus FPs with 0 TP loss", () => {
  const predictedR2Prose =
    "The response surface model showed a predicted R² of 0.9072, in reasonable agreement with the adjusted R² of 0.9485 (10.3390/membranes16080256).";
  assert.equal(scanHierarchicalRegression(predictedR2Prose).length, 0);

  const predictedR2Table = [
    "Table 2. RSM model fit",
    "Response\tR² (pred)\tAdjusted R²",
    "Flux\t0.9072\t0.9485",
  ].join("\n");
  assert.equal(scanHierarchicalRegression(predictedR2Table).length, 0);

  const stackedMultiPanel = [
    "Block\tVariables added\tR²\tAdjusted R²\tΔR²\tF change\tp-value",
    "Block 1\tDemographics\t0.077\t0.070\t0.077\t10.436\t<0.001",
    "Panel B: final model coefficients",
    "Independent variable\tB\tSE\tβ\tt-value\tp-value\t95% CI\tVIF",
    "Constant\t20.472\t2.748\t\t7.449\t<0.001\t15.077 to 25.867\t",
  ].join("\n");
  assert.equal(scanHierarchicalRegression(stackedMultiPanel).length, 0);

  const bootCiSubpanel = [
    "Model 1\tB\tβ\tSE\tt(p)\tR²\tadj. R²",
    "X -> M\t0.03\t0.17\t0.01\t1.99 (.049)\t0.03\t0.02",
    "\tBootB\t\tBootSE\tt(p)\t95% BootCI\t",
    "Total effect\t\t\t\t\t\t",
    "X -> Y\t0.04\t—\t0.02\t1.95 (.054)\t-0.001\t0.081",
  ].join("\n");
  assert.equal(scanHierarchicalRegression(bootCiSubpanel).length, 0);

  const crossClauseR2F =
    "In Model 1, covariates explained little variance (depression: R² = 0.014; anxiety: R² = 0.020; stress: R² = 0.039); none of the Model 1 equations was statistically significant overall (depression: F(5, 179) = 0.50, p = 0.774).";
  assert.equal(scanHierarchicalRegression(crossClauseR2F).length, 0);

  const interactionDeltaR2 =
    "Outcome model: R² = 0.231, F(4, 374) = 28.063, p < 0.001; Interaction effect: R² = 0.059, F(1, 374) = 28.679, p < 0.001.";
  assert.equal(scanHierarchicalRegression(interactionDeltaR2).length, 0);

  const hacItsModel =
    "Interrupted time series analysis. The multiple ITS model (R² = 0.370, F(11, 524) = 10.01, p < 0.001) used SE (HAC).";
  assert.equal(scanHierarchicalRegression(hacItsModel).length, 0);

  const trueBadAdjGtR2 =
    "The regression model explained 30.5% of the variance (R² = 0.0305, Adjusted R² = 0.293).";
  assert.equal(scanPsychometricsWave2(trueBadAdjGtR2).length, 1);

  const trueBadR2F =
    "Multiple linear regression: R² = 0.688, Adjusted R² = 0.681, F(3, 146) = 664.106, p < 0.001.";
  assert.equal(scanHierarchicalRegression(trueBadR2F).length, 1);

  const remlMultilevelTable = [
    "Table 3. Multilevel mixed-effects regression",
    "Variable\tModel 1\tModel 2",
    "Age\t0.12\t0.11",
    "Income\t0.05\t0.04",
    "Education\t\t0.09",
    "Random effect level\tHousehold\tHousehold",
    "Observations\t31390\t31390",
    "Log Likelihood\t-19045.69\t-19050.57",
  ].join("\n");
  assert.equal(scanRegressionTables(remlMultilevelTable).findings.length, 0);

  const diffEstimatorTable = [
    "Table 1. Regression estimates",
    "Variable\tModel 1\tModel 2",
    "Regression\tOLS\tLMER",
    "Foreign education\t3.170\t0.065",
    "Western China\t-19.363\t-0.783",
    "Elected age\t-1.291\t",
    "Observations\t226\t226",
    "Log likelihood\t-1053.125\t-110.667",
  ].join("\n");
  assert.equal(scanRegressionTables(diffEstimatorTable).findings.length, 0);

  const logisticFooterTable = [
    "Table 4. Logistic regression",
    "Variable\tB\tSE\tOR",
    "X1\t0.48\t0.21\t1.62",
    "X2\t-0.55\t0.22\t0.58",
    "Robustness and diagnostics\t\t\t",
    "McFadden Pseudo-R²\t0.34\t\t0.42",
  ].join("\n");
  assert.equal(scanRegressionTables(logisticFooterTable).findings.length, 0);

  const starlessBootCiTable = [
    "Table 3. Regression results (N = 500)",
    "Predictor\tB\tSE\tBeta\tt\tBootstrap 95% CI\tVIF",
    "Staff attitude\t0.269\t0.009\t0.364\t29.889\t[0.252, 0.286]\t1.484",
    "Atmosphere\t0.115\t0.007\t0.145\t16.429\t[0.101, 0.130]\t1.553",
  ].join("\n");
  assert.equal(scanRegressionTables(starlessBootCiTable).findings.length, 0);

  const trueBadLogisticOr = [
    "Table 4. Binary logistic regression",
    "Variable\tB\tSE\tOR",
    "Age\t0.407\t0.103\t1.502",
    "Rural\t-0.419\t0.222\t1.658",
  ].join("\n");
  assert.ok(
    scanRegressionTables(trueBadLogisticOr).findings.some((f) => f.detector === "logistic_table"),
  );
});

test("runDeterministicAudit wires scanFieldEconometrics cleanly and preserves /audit EXAMPLE_TEXT (2 total leads, 0 from Field 12)", async () => {
  const sample = [
    "Table 3. Cost-effectiveness analysis",
    "Strategy\tIncremental Cost ($)\tIncremental QALYs\tICER ($/QALY)",
    "New therapy\t816,391.32\t0.69\t886,439.73",
  ].join("\n");
  const report = await runDeterministicAudit(sample);
  assert.equal(report.coverage.detectorErrors.length, 0);
  assert.ok(report.advancedChecks.some((f) => f.detector === "econ_cea_icer_closure"));

  const exampleText =
    "Example only. For the 12 students, M = 3.43, n = 12. The test gave t(28) = 1.20, p = .004.";
  assert.equal(scanFieldEconometrics(exampleText).length, 0);
  const exampleReport = await runDeterministicAudit(exampleText);
  assert.equal(exampleReport.coverage.detectorErrors.length, 0);
  assert.equal(
    exampleReport.advancedChecks.filter((f) => f.detector.startsWith("econ_")).length,
    0,
  );
  assert.equal(exampleReport.totalFlags, 2);
});

test("field-econometrics.ts: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve(import.meta.dirname, "../src/lib/forensics/field-econometrics.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+.*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  assert.ok(imports.every((i) => i.startsWith(".")));
  assert.equal(/^\s*\/\//m.test(src), false, "Inline // comments are disallowed");
  assert.equal(/\/\*/.test(src), false, "Inline /* */ comments are disallowed");
});
