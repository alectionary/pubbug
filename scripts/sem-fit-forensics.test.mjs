import test from "node:test";
import assert from "node:assert/strict";
import { require as tsReq } from "./load-engine.mjs";

const {
  nMoments,
  cfaDf,
  srmrToRmsea,
  rmseaToSrmr,
  computeRmsea,
  computeCfi,
  computeTli,
  scanSemFitIndices,
} = tsReq("../src/lib/forensics/sem-fit.ts");
const { runLogicChecks } = tsReq("../src/lib/forensics/logic-checks.ts");

test("MIT cosminfit-py helpers compute exact CFA df, moments, and population SRMR-RMSEA mapping", () => {
  assert.equal(nMoments(10), 55);
  assert.equal(nMoments(10, "offdiag"), 45);
  assert.equal(cfaDf(4, 1), 2);
  assert.equal(cfaDf(10, 2), 34);
  assert.ok(Math.abs(srmrToRmsea(0.08, 4, 2) - 0.1788854) < 1e-5);
  assert.ok(Math.abs(rmseaToSrmr(0.06, 10, cfaDf(10, 1)) - 0.0478634) < 1e-5);
  assert.ok(Math.abs(computeRmsea(120, 50, 200) - 0.083876) < 1e-5);
  assert.equal(computeCfi(40, 50, 500, 66), 1);
  assert.ok(computeTli(40, 50, 500, 66) > 1);
});

test("sem-fit detects RMSEA mismatch from chi2, df, N and impossible CFI/SRMR/df bounds", () => {
  const badRmsea =
    "Confirmatory factor analysis (N = 200) showed acceptable fit: χ²(50) = 180.0, CFI = 0.94, RMSEA = 0.042, SRMR = 0.05.";
  // True ML RMSEA = sqrt((180 - 50) / (50 * 199)) = 0.1143 vs reported 0.042
  const hits = scanSemFitIndices(badRmsea);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detector, "sem_fit_algebra");
  assert.equal(hits[0].severity, "CRITICAL");
  assert.ok(hits[0].computed.includes("0.1143"));

  const impossibleBounds =
    "The structural equation model yielded CFI = 1.08, TLI = 1.03, RMSEA = -0.02, SRMR = 0.04, df = -3.";
  const boundHits = scanSemFitIndices(impossibleBounds);
  assert.equal(boundHits.length, 3);
  assert.ok(boundHits.some((h) => h.reported.includes("CFI = 1.08")));
  assert.ok(boundHits.some((h) => h.reported.includes("RMSEA = -0.02")));
  assert.ok(boundHits.some((h) => h.reported.includes("df = -3")));
  // TLI = 1.03 must NOT be flagged
  assert.ok(!boundHits.some((h) => h.reported.includes("TLI")));
});

test("sem-fit negative controls: skips valid ML, robust/WLSMV/MLR, multi-group invariance, and delta indices", () => {
  const validMl =
    "CFA (N = 200): χ²(50) = 120.0, CFI = 0.96, TLI = 1.02, RMSEA = 0.084, SRMR = 0.04.";
  assert.equal(scanSemFitIndices(validMl).length, 0);

  const robustWlsmv =
    "Ordinal CFA estimated with WLSMV (N = 200) yielded scaled χ²(50) = 180.0, CFI = 0.94, RMSEA = 0.042.";
  assert.equal(scanSemFitIndices(robustWlsmv).length, 0);

  const multiGroup =
    "Multi-group measurement invariance (configural model, N = 400): χ²(100) = 240.0, RMSEA = 0.084, ΔCFI = -0.008, ΔRMSEA = -0.004.";
  assert.equal(scanSemFitIndices(multiGroup).length, 0);
});

test("sem-fit detects CAIC < BIC impossibility and cross-variable-set FIML BIC comparison (Fear et al. 2015)", () => {
  const fearTable1Valid = [
    "Table 1 Comparison of baseline models",
    "CAIC\t18196.00\t18137.85\t18152.94\t566.67\t562.75\t543.93",
    "BIC\t18140.00\t18102.85\t18114.94\t507.67\t524.75\t502.93",
  ].join("\n");
  assert.equal(scanSemFitIndices(fearTable1Valid).length, 0);

  const invertedCaicBic = [
    "Table 1 Comparison of baseline models",
    "CAIC\t498.10\t510.20",
    "BIC\t507.67\t524.75",
  ].join("\n");
  const icHits = scanSemFitIndices(invertedCaicBic);
  assert.equal(icHits.length, 2);
  assert.equal(icHits[0].detector, "sem_fit_algebra");

  const fearVarsetText =
    "In our structural equation modeling (SEM) framework, all expressed genes in the DSPR (7,411) and CEGS (8,810) datasets were added one at a time to all possible locations in the sex hierarchy GRN, and putative genes were identified by assessing model fit (BIC) compared to the baseline model.";
  const varsetHits = scanSemFitIndices(fearVarsetText);
  assert.equal(varsetHits.length, 1);
  assert.equal(varsetHits[0].detector, "sem_ic_comparability");
  assert.equal(varsetHits[0].severity, "HIGH");

  // Negative control: adding paths/edges among the SAME observed variables must NOT trigger sem_ic_comparability
  const nestedEdgesText =
    "In our SEM, all possible new paths between genes already in the baseline model were individually added and each model fit was compared to the baseline model using BIC.";
  assert.equal(scanSemFitIndices(nestedEdgesText).length, 0);
});

test("logic-checks detects Fear et al. (2015) FDR threshold contradiction and CAIC/AICc misdefinition without colliding distinct pipelines", () => {
  const fearText = [
    "Results: A gene was considered differentially expressed if an exonic region showed differential expression in the same direction for both control comparisons (Berlin and Canton S), with an FDR ≤ 0.05.",
    "Methods: CAIC is a small sample version of AIC which should be used when sample size is much smaller than the number of parameters being estimated.",
    "Methods: A gene was considered differentially expressed if it had an exonic region with a FDR ≤ 0.2 in both control comparisons.",
  ].join("\n\n");

  const hits = runLogicChecks(fearText);
  const detectors = new Set(hits.map((h) => h.detector));
  assert.ok(detectors.has("threshold_contradiction"));
  assert.ok(detectors.has("ic_definition_slip"));

  // Negative control: distinct pipelines (GGN FDR 0.2 vs differential expression FDR 0.05) must NOT trigger
  const distinctPipelines = [
    "Results: Differentially expressed genes in the dsx knockout were called at FDR ≤ 0.05.",
    "Methods: Graphical Gaussian network (GGN) edges were selected using an FDR cutoff of 0.2.",
  ].join("\n\n");
  const cleanHits = runLogicChecks(distinctPipelines).filter(
    (h) => h.detector === "threshold_contradiction",
  );
  assert.equal(cleanHits.length, 0);
});
