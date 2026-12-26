import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { scanSemFitIndices } = tsReq("../src/lib/forensics/sem-fit.ts");

test("scanSemFitIndices detects Satorra-Bentler H0-SCF substitution in transposed (models-as-columns) MLR fit tables", () => {
  // Kessels (2022, DOI 10.33540/1080) Table 3.2: transposed ML-CFA fit table with H0 LL correction factor
  const kesselsTable32 = [
    "Table 3.2: Model fit indices",
    "Model",
    "Fit index\tML-CFA\tML-CFA (Λw = Λb)\tML-CFA (sum score)",
    "Scaled χ2∗\t26.407\t28.187\t110.454",
    "Correction Factor\t1.7838\t1.9071\t1.7690",
    "Unscaled χ2\t30.559\t32.451\t172.719",
    "Scaled ∆χ2\t3.002\t84.218",
    "Unscaled ∆χ2\t1.892\t142.16",
    "RMSEA (90% CI)\t0.051 (0.028 - 0.075)\t0.040 (0.017 - 0.062)\t0.069 (0.056 - 0.083)",
    "SRMRwithin\t0.011\t0.011\t0.040",
    "SRMRbetween\t0.026\t0.022\t0.115",
    "Note. The ∆χ2 statistics are calculated relative to the ML-CFA. The correction factor is",
    "the scaling correction factor given in the Mplus output for the H0 model under the log",
    "likelihood estimates. The RMSEA is derived using the scaled χ2.",
    "∗ML-CFA: df = 10, p = 0.003; ML-CFA (Λw = Λb): df = 14, p = 0.013; ML-CFA (sum score):",
    "df = 28, p < 0.001.",
  ].join("\n");

  const hits = scanSemFitIndices(kesselsTable32).filter(
    (f) => f.detector === "sem_fit_algebra" && /Satorra-Bentler scaled Δχ²/.test(f.label),
  );
  assert.equal(hits.length, 2, `Expected 2 SB scaled diff findings, got ${JSON.stringify(hits)}`);
  assert.match(hits[0].reported, /3\.002/);
  assert.match(hits[0].computed, /1\.665/);
  assert.match(hits[0].explanation, /H0\/log-likelihood correction factor/);
  assert.match(hits[1].reported, /84\.218/);
  assert.match(hits[1].computed, /79\.439/);
  assert.match(hits[1].explanation, /H0\/log-likelihood correction factor/);
});

test("scanSemFitIndices passes clean transposed MLR fit table with true Satorra-Bentler scaled Δχ²", () => {
  const cleanTransposed = [
    "Table 3.2: Model fit indices (MLR)",
    "Fit index\tML-CFA\tML-CFA (Λw = Λb)\tML-CFA (sum score)",
    "Scaled χ2\t26.407\t28.187\t110.454",
    "df\t10\t14\t28",
    "Correction Factor\t1.7838\t1.9071\t1.7690",
    "Unscaled χ2\t30.559\t32.451\t172.719",
    "Scaled ∆χ2\t1.665\t79.439",
    "Unscaled ∆χ2\t1.892\t142.16",
  ].join("\n");

  const hits = scanSemFitIndices(cleanTransposed).filter(
    (f) => f.detector === "sem_fit_algebra" && /Satorra-Bentler scaled Δχ²/.test(f.label),
  );
  assert.equal(hits.length, 0, `Clean transposed SB table must produce 0 findings, got ${JSON.stringify(hits)}`);
});

test("scanSemFitIndices detects H0-SCF substitution in row-oriented MLR fit tables when Unscaled χ² is present", () => {
  const rowOrientedBug = [
    "Table 2. Nested MLR model comparisons (Satorra-Bentler scaled difference)",
    "Model\tScaled χ²\tUnscaled χ²\tdf\tCorrection Factor\tScaled Δχ²\tΔdf",
    "ML-CFA\t26.407\t30.559\t10\t1.7838\t—\t—",
    "ML-CFA (invariant)\t28.187\t32.451\t14\t1.9071\t3.002\t4",
    "ML-CFA (sum score)\t110.454\t172.719\t28\t1.7690\t84.218\t18",
  ].join("\n");

  const hits = scanSemFitIndices(rowOrientedBug).filter(
    (f) => f.detector === "sem_fit_algebra" && /Satorra-Bentler scaled Δχ²/.test(f.label),
  );
  assert.equal(hits.length, 2, `Expected 2 row-oriented SB findings, got ${JSON.stringify(hits)}`);
  assert.match(hits[0].explanation, /H0\/log-likelihood correction factor/);
  assert.match(hits[1].explanation, /H0\/log-likelihood correction factor/);

  // Same table with true SB values must produce 0 findings
  const rowOrientedClean = rowOrientedBug
    .replace("3.002", "1.665")
    .replace("84.218", "79.439");
  const cleanHits = scanSemFitIndices(rowOrientedClean).filter(
    (f) => f.detector === "sem_fit_algebra" && /Satorra-Bentler scaled Δχ²/.test(f.label),
  );
  assert.equal(cleanHits.length, 0, `Expected 0 findings on clean row-oriented table, got ${JSON.stringify(cleanHits)}`);
});
