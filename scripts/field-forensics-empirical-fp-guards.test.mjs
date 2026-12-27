import test from "node:test";
import assert from "node:assert/strict";
import { require as tsReq } from "./load-engine.mjs";

const { scanMlRegressionMetrics } = tsReq("../src/lib/forensics/field-ml-benchmarks.ts");
const { scanEngEePowerRf } = tsReq("../src/lib/forensics/field-ee-cheme-sys.ts");
const { scanEconOlsFitDiagnostics } = tsReq("../src/lib/forensics/field-econometrics.ts");
const { scanMlIcReplay } = tsReq("../src/lib/forensics/psychometrics-wave6.ts");
const { scanSocContingencyOr } = tsReq("../src/lib/forensics/field-sociology.ts");

test("field-ml-benchmarks: suppresses PERMANOVA/adonis2 tables and shifted rows in ml-r2-gt1 while preserving true R2 > 1 TPs", () => {
  const permanova = [
    "Table 5.6. PERMANOVA (adonis2) community composition results.",
    "Factor\tDf\tSumOfSqs\tR2\tF\tPr(>F)",
    "Habitat\t2\t4.54\t0.06\t1.93\t0.001",
    "Urban vs Natural\t1.93\t0.09\t0.001",
    "Total\t104\t80.82\t1.00",
  ].join("\n");
  assert.equal(scanMlRegressionMetrics(permanova).length, 0);

  const trueTp = [
    "Table 2. Regression benchmark metrics.",
    "Model\tRMSE\tMAE\tR2",
    "XGBoost\t0.42\t0.31\t1.24",
  ].join("\n");
  const out = scanMlRegressionMetrics(trueTp);
  assert.equal(out.some((f) => f.id.startsWith("ml-r2-gt1-")), true);
});

test("field-ml-benchmarks: suppresses floating PDF superscript in prose RMSE < MAE while preserving genuine RMSE < MAE TPs", () => {
  const pdfSuperscript =
    "With an average MAE\n2\nof 0.024 m, MSE of 0.0020 m and RMSE of 0.044 m, the model produced accurate water depth predictions.";
  assert.equal(scanMlRegressionMetrics(pdfSuperscript).length, 0);

  const trueTp =
    "The regression model achieved an MAE of 0.420 and an RMSE of 0.310 across the held-out test set.";
  const out = scanMlRegressionMetrics(trueTp);
  assert.equal(out.some((f) => f.id.startsWith("ml-prose-rmse-lt-mae-")), true);
});

test("field-ee-cheme-sys: requires AC/electrical context for bare cos(phi) power-factor checks while keeping AC PF TPs", () => {
  const sphericalCoords = [
    "Table 3.1. Spherical coordinate transformation factors.",
    "Grid\tr\tcos φ\tθ",
    "Node 1\t1.0\t2.0\t0.5",
  ].join("\n");
  assert.equal(scanEngEePowerRf(sphericalCoords).length, 0);

  const acPowerTable = [
    "Table 4.2. Three-phase AC inverter active power and power factor measurements.",
    "Load\tP (kW)\tS (kVA)\tcos φ",
    "Case A\t12.0\t10.0\t1.20",
  ].join("\n");
  const out = scanEngEePowerRf(acPowerTable);
  assert.equal(out.some((f) => f.id.startsWith("ee-pf-oob-")), true);
});

test("field-econometrics: suppresses column-shifted signed R2 rows read as MSE/RMSE while preserving true MSE != RMSE^2 TPs", () => {
  const shiftedTable = [
    "Table 2. Satellite regression performance across countries.",
    "Country\tModel\tN\tMAE\tMSE\tRMSE\tR2\tAdj R2",
    "United States\tFull\t84\t0.0197\t0.0009\t0.0292\t-0.6164\t-0.7975",
    "Ethiopia\t84\t0.0127\t0.0002\t0.0154\t0.0915\t0.3592",
  ].join("\n");
  assert.equal(scanEconOlsFitDiagnostics(shiftedTable).length, 0);

  const trueTp = [
    "Table 3. Forecast error comparison.",
    "Model\tMSE\tRMSE",
    "OLS\t0.2500\t0.5000",
    "Ridge\t0.2500\t0.8500",
  ].join("\n");
  const out = scanEconOlsFitDiagnostics(trueTp);
  assert.equal(out.some((f) => f.id.startsWith("econ-ols-rmse-")), true);
});

test("psychometrics-wave6: suppresses R MASS::stepAIC OLS tables with Resid. Df / Resid. Dev while keeping ML AIC != -2LL+2k TPs", () => {
  const stepAic = [
    "Table S2.7. Backward stepwise selection (MASS::stepAIC).",
    "Step\tDf\tDeviance\tResid. Df\tResid. Dev\tAIC",
    "- Temperature\t1\t318.125\t33\t64028.127\t275.408",
    "- Soil moisture\t1\t3496.249\t34\t67524.376\t275.322",
  ].join("\n");
  assert.equal(scanMlIcReplay(stepAic).length, 0);

  const trueTp = [
    "Table 4. ML model fit comparison.",
    "Model\tDeviance\tk\tAIC",
    "M1\t200.00\t5\t240.00",
  ].join("\n");
  const out = scanMlIcReplay(trueTp);
  assert.equal(out.some((f) => f.id.startsWith("psych-ic-aick-")), true);
});

test("field-sociology: suppresses R vegan::anova.cca inertia Chi-square tables while keeping genuine contingency chi2 TPs", () => {
  const veganCca = [
    "Table S2.11. Permutation test for CCA (vegan::anova.cca).",
    "Term\tDf\tChi-square\tF\tp-value",
    "Plant richness\t1\t0.003\t2.45\t0.009",
    "Soil pH\t1\t0.006\t4.12\t0.003",
  ].join("\n");
  assert.equal(scanSocContingencyOr(veganCca).length, 0);

  const trueTp = [
    "Table 5. Contingency table goodness-of-fit test.",
    "Variable\tChi-square\tdf\tp-value",
    "Region\t0.12\t4\t0.001",
  ].join("\n");
  const out = scanSocContingencyOr(trueTp);
  assert.equal(out.some((f) => f.id.startsWith("soc-chi2-")), true);
});
