import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeRubinTotalVariance,
  computeRubinRiv,
  computeRubinLambdaFromRiv,
  computeRubinFmiFiniteDf,
  computeRubinRelativeEfficiency,
  computeLittleMcarP,
  scanRubinVariance,
  scanRubinRivFmi,
  scanRubinRe,
  scanLittleMcarReplay,
  scanPsychometricsWave12Enders,
} = tsReq("../src/lib/forensics/psychometrics-wave12-enders.ts");

test("Pure Wave 12 Enders math helpers satisfy Rubin's Rules and Little's MCAR identities", () => {
  const t5 = computeRubinTotalVariance(0.003021, 0.001115, 5);
  assert.ok(Math.abs(t5 - 0.004359) < 1e-6);
  assert.ok(Number.isNaN(computeRubinTotalVariance(-0.1, 0.2, 5)));
  assert.ok(Number.isNaN(computeRubinTotalVariance(0.1, 0.2, 1)));

  const riv5 = computeRubinRiv(0.003021, 0.001115, 5);
  assert.ok(Math.abs(riv5 - 0.4429) < 1e-3);
  assert.ok(Number.isNaN(computeRubinRiv(0, 0.1, 5)));

  const lam = computeRubinLambdaFromRiv(0.443073);
  assert.ok(Math.abs(lam - 0.307034) < 1e-5);
  const gamma = computeRubinFmiFiniteDf(0.443073, 42.431);
  assert.ok(Math.abs(gamma - 0.33754) < 1e-4);
  assert.ok(gamma > lam);

  const re5 = computeRubinRelativeEfficiency(0.33754, 5);
  assert.ok(Math.abs(re5 - 0.936761) < 1e-5);
  assert.ok(Number.isNaN(computeRubinRelativeEfficiency(1.2, 5)));

  assert.ok(Math.abs(computeLittleMcarP(16.211, 16) - 0.438334) < 1e-5);
  assert.ok(Math.abs(computeLittleMcarP(1234.17, 1127) - 0.01381) < 1e-4);
  assert.ok(Math.abs(computeLittleMcarP(3942.082, 3807) - 0.06205) < 1e-4);
  assert.ok(Math.abs(computeLittleMcarP(50000, 50100) - 0.62325) < 1e-3);
  assert.ok(Number.isNaN(computeLittleMcarP(-1, 5)));
});

test("psych_rubin_variance: flags T < W, impossible T for any m >= 2, m mismatch, and SE != sqrt(T) (positive)", () => {
  const badTable = [
    "Variance Information (5 Imputations)",
    "Variable\tVariance\t\t\tDF\tRelative Increase in Variance\tFraction Missing Information\tRelative Efficiency",
    "\tBetween\tWithin\tTotal\t\t\t\t",
    "VarA\t0.001115\t0.003021\t0.002500\t41.96\t0.443073\t0.337540\t0.936761",
    "VarB\t0.001000\t0.003000\t0.005500\t40.00\t0.400000\t0.300000\t0.943396",
    "VarC\t0.000756\t0.013659\t0.014453\t80.302\t0.058117\t0.055225\t0.997246",
  ].join("\n");
  const hits = scanRubinVariance(badTable);
  assert.equal(hits.length, 3);
  assert.ok(hits.every((h) => h.detector === "psych_rubin_variance"));
  assert.ok(hits.some((h) => /VarA/.test(h.label) && h.severity === "CRITICAL"));
  assert.ok(hits.some((h) => /VarB/.test(h.label) && /impossible for any m/.test(h.label)));
  assert.ok(hits.some((h) => /VarC/.test(h.label) && /m = 5/.test(h.label)));

  const badSeTable = [
    "Table 4. Multiple imputation pooled standard errors (Rubin's rules)",
    "Parameter\tWithin SE\tTotal SE",
    "Age\t0.140\t0.110",
  ].join("\n");
  const seHits = scanRubinVariance(badSeTable);
  assert.equal(seHits.length, 1);
  assert.equal(seHits[0]?.severity, "CRITICAL");
});

test("psych_rubin_variance: 0 FPs on valid SAS MIANALYZE, SPSS, and non-MI ANOVA tables (negative)", () => {
  const cleanTables = [
    "Variance Information (5 Imputations)",
    "Variable\tVariance\t\t\tDF\tRelative Increase in Variance\tFraction Missing Information\tRelative Efficiency",
    "\tBetween\tWithin\tTotal\t\t\t\t",
    "INCOME\t0.001115\t0.003021\t0.004360\t41.96\t0.443073\t0.337540\t0.936761",
    "Parameter Estimates (5 Imputations)",
    "Variable\tMean\tStd Error\t95% Confidence Limits\t\tDF",
    "INCOME\t10.014665\t0.066028\t9.881411\t10.14792\t41.96",
    "",
    "Table 6. Variance Information (30 imputations)",
    "\tWithin\tBetween\tTotal\tRelative Variance Increase\tFraction of Missing Information\tRelative Efficiency",
    "CBVI\t0.0076\t0.0031\t0.0108\t0.4251\t0.3026\t0.99",
    "Age\t0.0001\t0\t0.0001\t0.0807\t0.075\t0.9975",
    "",
    "Table 2. One-way ANOVA Sum of Squares (multiple imputation dataset)",
    "Source\tWithin-group\tBetween-group\tTotal",
    "Score\t120.5\t45.2\t165.7",
  ].join("\n");
  assert.equal(scanRubinVariance(cleanTables).length, 0);
});

test("psych_rubin_riv_fmi: flags FMI > 1, FMI < RIV/(1+RIV), and RIV != (T-W)/W (positive)", () => {
  const badTable = [
    "Table 3. Multiple imputation diagnostics (Rubin's rules)",
    "Parameter\tWithin\tBetween\tTotal\tRIV\tFMI",
    "X1\t0.0100\t0.0050\t0.0155\t0.550\t1.250",
    "X2\t0.0100\t0.0050\t0.0155\t0.550\t0.200",
    "X3\t0.0100\t0.0050\t0.0155\t0.120\t0.107",
  ].join("\n");
  const hits = scanRubinRivFmi(badTable);
  assert.equal(hits.length, 3);
  assert.ok(hits.every((h) => h.detector === "psych_rubin_riv_fmi"));
  assert.ok(hits.some((h) => /X1/.test(h.label) && /outside \[0, 1\]/.test(h.label)));
  assert.ok(hits.some((h) => /X2/.test(h.label) && /FMI contradicts RIV/.test(h.label)));
  assert.ok(hits.some((h) => /X3/.test(h.label) && /RIV contradicts/.test(h.label)));

  const badProse =
    "For the primary regression slope after multiple imputation, RIV = 0.80 and FMI = 0.25.";
  assert.equal(scanRubinRivFmi(badProse).length, 1);
});

test("psych_rubin_riv_fmi: 0 FPs on valid finite-df FMI, simulation-average tables, and Fat Mass Index / E-FMI (negative)", () => {
  const cleanText = [
    "Table 4. Multivariable regression with multiple imputation",
    "Parameter\tEstimate\tSE\tFraction of Missing Information (FMI)\tRelative Increase in Variance (RIV)",
    "Intercept\t0.617\t0.078\t0.485\t0.779",
    "Ferritin\t0.025\t0.070\t0.548\t0.983",
    "Transferrin\t-0.052\t0.064\t0.755\t2.35",
    "",
    "Table 3. Simulation results across 50 replications (multiple imputation)",
    "Method\tRB\tCR\tAL\tRE\tFMI\tRVI",
    "MVN\t23.37\t0.50\t13.279\t0.970\t0.61\t34.75",
    "",
    "Table 1. Body composition and Fat Mass Index (FMI, kg/m2) after multiple imputation",
    "Group\tFMI",
    "Cases\t8.42",
    "",
    "In multiple imputation diagnostics, maximum FMI was 0.38, with an average RVI of 0.19.",
    "Energy FMI (E-FMI)\t0.854\t> 0.20",
  ].join("\n");
  assert.equal(scanRubinRivFmi(cleanText).length, 0);
});

test("psych_rubin_re: flags RE > 1, RE impossible for any m >= 2, and exact m mismatch (positive)", () => {
  const badTable = [
    "Variance Information (5 Imputations)",
    "Variable\tFraction Missing Information\tRelative Efficiency",
    "A\t0.337540\t1.080000",
    "B\t0.100000\t0.880000",
    "C\t0.055225\t0.997246",
  ].join("\n");
  const hits = scanRubinRe(badTable);
  assert.equal(hits.length, 3);
  assert.ok(hits.every((h) => h.detector === "psych_rubin_re"));
  assert.ok(hits.some((h) => /A/.test(h.label) && /outside/.test(h.label)));
  assert.ok(hits.some((h) => /B/.test(h.label) && /too low/.test(h.label)));
  assert.ok(hits.some((h) => /C/.test(h.label) && /m = 5/.test(h.label)));

  const badProse =
    "With m = 20 imputations, albumin had a fraction of missing information of 0.242 and a relative efficiency of 0.920.";
  assert.equal(scanRubinRe(badProse).length, 1);
});

test("psych_rubin_re: 0 FPs on valid Rubin RE and estimator-ratio RE > 1 simulation tables (negative)", () => {
  const cleanText = [
    "Variance Information (5 Imputations)",
    "Variable\tFraction Missing Information\tRelative Efficiency",
    "INCOME\t0.337540\t0.936761",
    "",
    "Table 2. Simulation results comparing Gold Standard, Naive, Complete Case, and Imputation",
    "N\tBias\tESE\tRE",
    "387\t-0.003\t0.001\t1.76",
    "",
    "Table 4. Impact of PS adj. vs No adj. variance ratio",
    "Parameter\t(C) No adj.\t(D) PS adj.\t(D/C) Relative efficiency",
    "High-dose\t0.060\t0.048\t1.25",
  ].join("\n");
  assert.equal(scanRubinRe(cleanText).length, 0);
});

test("psych_little_mcar_replay: flags decision flips and p-value errors in prose and tables (positive)", () => {
  const badProse = [
    "Little’s Missing Completely at Random (MCAR) Test failed to reject the MCAR hypothesis, χ²(1127) = 1234.17, p = 0.607.",
    "We performed Little's MCAR (Little, 1988) test to assess missing data. Results supported that missing values are MCAR (χ²(16) = 16.211, p = .944).",
    "Little's MCAR test showed χ² = 28.46, df = 24, p = 0.16.",
  ].join("\n\n");
  const hits = scanLittleMcarReplay(badProse);
  assert.equal(hits.length, 3);
  assert.ok(hits.every((h) => h.detector === "psych_little_mcar_replay"));
  assert.ok(hits.some((h) => /decision flip/.test(h.label) && h.severity === "CRITICAL"));
  assert.ok(hits.some((h) => /0\.4383/.test(h.computed)));
  assert.ok(hits.some((h) => /0\.2411/.test(h.computed)));

  const badTable = [
    "Table 1. Little's MCAR test results",
    "Scale\tChi-square\tdf\tp-value",
    "Wave 1\t85.84\t48\t0.420",
  ].join("\n");
  const tblHits = scanLittleMcarReplay(badTable);
  assert.equal(tblHits.length, 1);
  assert.equal(tblHits[0]?.severity, "CRITICAL");
});

test("psych_little_mcar_replay: 0 FPs on accurate small/large-df Little's MCAR tests and normed chi2/df (negative)", () => {
  const cleanProse = [
    "Little's MCAR test was non-significant, χ²(3807) = 3942.082, p = 0.062.",
    "Little's MCAR test rejected the null hypothesis (χ² = 23.8, df = 5, p < 0.001).",
    "Little's MCAR test indicated data were MCAR, χ²(119) = 120.00, p = .457.",
    "Little's MCAR test for emotion regulation was not significant, χ² = 69.779, df = 94, p = 0.971.",
    "Little's MCAR test yielded normed χ²/df = 1.12, p = .31.",
    "Little's MCAR test was non-significant (p = .34); CFA fit showed χ²(48) = 120.5, p < .001.",
  ].join("\n\n");
  assert.equal(scanLittleMcarReplay(cleanProse).length, 0);
});

test("psychometrics-wave12-enders: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve("src/lib/forensics/psychometrics-wave12-enders.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+[^;]+from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  assert.ok(
    imports.every((spec) => spec?.startsWith("./") || spec?.startsWith("../")),
    `Unexpected non-local imports: ${imports.join(", ")}`,
  );
  assert.equal(/^\s*\/\/|\/\*[\s\S]*?\*\//m.test(src), false, "Inline code comments should not be present");
  assert.equal(scanPsychometricsWave12Enders("").length, 0);
});
