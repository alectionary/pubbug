import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { scanClinicalAndMatrixTables, scanEstimateSeRatioTables } = tsReq(
  "../src/lib/forensics/clinical-tables.ts",
);

test("scanEstimateSeRatioTables catches dual-panel Mplus Est/SE transcription errors across section headers and skips 999.000 fixed loadings", () => {
  const mplusDualPanel = [
    "Table 4",
    "Unstandardized and Standardized Model Estimates",
    "Unstandardized\tStandardized",
    "Estimate\tSE\tEst/SE\tP\tEstimate\tSE\tEst/SE\tP",
    "PSS BY",
    "Significant Others\t1.000\t.000\t999.000\t999.000\t.797\t.032\t25.192\t.000",
    "Family\t1.062\t.051\t20.739\t.000\t.846\t.027\t21.870\t.000",
    "Friends\t1.117\t.048\t23.214\t.000\t.890\t.021\t42.126\t.000",
    "PD BY",
    "PD Parcel 1\t1.000\t.000\t999.000\t999.000\t.614\t.034\t18.002\t.000",
    "PD Parcel 2\t1.252\t.080\t15.736\t.000\t.768\t.027\t28.640\t.000",
    "PD Parcel 3\t1.375\t.079\t17.452\t.000\t.844\t.020\t42.206\t.000",
  ].join("\n");

  const hits = scanEstimateSeRatioTables(mplusDualPanel);
  assert.equal(hits.length, 1, "Expected exactly 1 mismatch (Family Standardized 21.870)");
  assert.equal(hits[0].detector, "estimate_se_z");
  assert.equal(hits[0].severity, "CRITICAL");
  assert.match(hits[0].excerpt, /Standardized/);
  assert.match(hits[0].excerpt, /Family/);
  assert.match(hits[0].reported, /21\.870/);
  assert.match(hits[0].computed, /31\.333/);

  // Also wired into scanClinicalAndMatrixTables
  const viaWrapper = scanClinicalAndMatrixTables(mplusDualPanel).findings.filter(
    (f) => f.detector === "estimate_se_z",
  );
  assert.equal(viaWrapper.length, 1);
});

test("scanEstimateSeRatioTables catches lavaan single-panel magnitude and sign errors (tab, pipe, and space-aligned)", () => {
  const lavaanTable = [
    "Table 2. Structural path estimates (lavaan)",
    "Path\tEstimate\tStd.Err\tz-value\tP(>|z|)",
    "X1 -> Y\t0.412\t0.064\t6.438\t0.000",
    "X2 -> Y\t-0.310\t0.072\t-4.306\t0.000",
    "X3 -> Y\t0.520\t0.080\t6.500\t0.000",
    "X4 -> Y\t-0.420\t0.080\t5.250\t0.000",
    "X5 -> Y\t0.640\t0.040\t6.000\t0.000",
  ].join("\n");

  const hits = scanEstimateSeRatioTables(lavaanTable);
  assert.equal(hits.length, 2, "Expected both sign flip (X4) and magnitude mismatch (X5)");
  assert.ok(hits.some((h) => h.excerpt.includes("X4") && /sign/i.test(h.label)));
  assert.ok(hits.some((h) => h.excerpt.includes("X5") && h.severity === "CRITICAL"));

  // Markdown pipe table
  const pipeTable = [
    "| Parameter | Estimate | SE | Est/SE | p |",
    "| --- | --- | --- | --- | --- |",
    "| Item 1 | 0.800 | 0.040 | 20.000 | .000 |",
    "| Item 2 | 0.720 | 0.036 | 20.000 | .000 |",
    "| Item 3 | 0.827 | 0.827 | 34.744 | .000 |",
  ].join("\n");
  const pipeHits = scanEstimateSeRatioTables(pipeTable);
  assert.equal(pipeHits.length, 1);
  assert.match(pipeHits[0].excerpt, /Item 3/);

  // Space-aligned console output
  const spaceTable = [
    "Parameter      Estimate    Std.Err   z-value   P(>|z|)",
    "Item 1         1.100       0.055     20.000    0.000",
    "Item 2         0.950       0.050     19.000    0.000",
    "Item 3         1.380       0.115     2.018     0.000",
  ].join("\n");
  const spaceHits = scanEstimateSeRatioTables(spaceTable);
  assert.equal(spaceHits.length, 1);
  assert.match(spaceHits[0].excerpt, /Item 3/);
});

test("scanEstimateSeRatioTables skips standardized-beta-with-unstandardized-SE, Wald chi2, unsigned |t|, and rounding-feasible rows", () => {
  // 1. Standardized beta next to unstandardized SE and t (panel consistency gate skips)
  const mixedScale = [
    "Predictor\tβ\tSE\tt\tp",
    "Age\t0.24\t0.04\t2.15\t.032",
    "Income\t0.41\t0.11\t4.82\t.000",
    "Stress\t-0.38\t0.09\t-5.10\t.000",
    "Support\t0.19\t0.07\t1.98\t.048",
  ].join("\n");
  assert.equal(scanEstimateSeRatioTables(mixedScale).length, 0);

  // 2. Wald chi-square = (B / SE)^2 placed in a t/z/C.R. column
  const waldSq = [
    "Predictor\tB\tSE\tz\tp",
    "Var1\t0.60\t0.20\t9.00\t.003",
    "Var2\t0.80\t0.20\t16.00\t.000",
    "Var3\t-0.50\t0.25\t4.00\t.046",
    "Var4\t1.00\t0.25\t16.00\t.000",
  ].join("\n");
  assert.equal(scanEstimateSeRatioTables(waldSq).length, 0);

  // 3. Unsigned |t| column where all negative b have positive |t|
  const unsignedT = [
    "Predictor\tb\tSE\tt\tp",
    "X1\t-0.40\t0.10\t4.00\t.000",
    "X2\t-0.60\t0.12\t5.00\t.000",
    "X3\t0.50\t0.10\t5.00\t.000",
    "X4\t-0.30\t0.10\t3.00\t.003",
  ].join("\n");
  assert.equal(scanEstimateSeRatioTables(unsignedT).length, 0);

  // 4. Rounding-feasible coarse precision and SE = .00 precision floor
  const coarseRounding = [
    "Parameter\tEstimate\tSE\tEst/SE\tp",
    "Item 1\t0.85\t0.03\t30.00\t.000",
    "Item 2\t0.70\t0.03\t23.33\t.000",
    "Item 3\t0.60\t0.00\t18.50\t.000",
    "Item 4\t0.90\t0.04\t22.50\t.000",
  ].join("\n");
  assert.equal(scanEstimateSeRatioTables(coarseRounding).length, 0);
});
