import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { parseTablesFromText, scanTablePointOutsideCi } = tsReq(
  "../src/lib/forensics/clinical-tables.ts",
);

test("clinical_ci_p suppresses Est/SE/[95% CI] FP (merged and adjacent cells) while keeping true out-of-CI point estimates", () => {
  // Mulder (2024) Table 2.2: Parameter | Est. | SE [95% CI] (Est ± 1.96*SE = [lo, hi])
  const mulderAdjacent = [
    "Parameter\tEst.\tSE 95% CI",
    "λWHO\t0.996\t0.057 [0.884, 1.108]",
    "λSC\t0.766\t0.096 [0.578, 0.954]",
    "λCF\t0.628\t0.092 [0.448, 0.808]",
    "λGS\t1.161\t0.099 [0.967, 1.355]",
  ].join("\n");
  const parsedAdj = parseTablesFromText(mulderAdjacent);
  assert.equal(parsedAdj.length, 1, "Expected Mulder adjacent-cell table to parse");
  assert.equal(
    scanTablePointOutsideCi(parsedAdj).filter((f) => f.detector === "clinical_ci_p").length,
    0,
    "Adjacent Est. + SE [95% CI] rows must not false-flag clinical_ci_p",
  );

  // Merged single-cell Est. SE [95% CI] layout
  const mulderMerged = [
    "Parameter\tEst. SE 95% CI\tp-value",
    "λWHO\t0.996 0.057 [0.884, 1.108]\t<.001",
    "λSC\t0.766 0.096 [0.578, 0.954]\t<.001",
    "λCF\t0.628 0.092 [0.448, 0.808]\t<.001",
    "λGS\t1.161 0.099 [0.967, 1.355]\t<.001",
  ].join("\n");
  const parsedMerged = parseTablesFromText(mulderMerged);
  assert.equal(parsedMerged.length, 1, "Expected Mulder merged-cell table to parse");
  assert.equal(
    scanTablePointOutsideCi(parsedMerged).filter((f) => f.detector === "clinical_ci_p").length,
    0,
    "Merged Est. SE [95% CI] rows must not false-flag clinical_ci_p",
  );

  // True out-of-CI point estimate MUST still be flagged CRITICAL
  const brokenTable = [
    "Parameter\tEst. 95% CI\tp-value",
    "β1\t0.150 [0.448, 0.808]\t0.001",
    "β2\t0.610 [0.450, 0.770]\t0.002",
    "β3\t0.510 [0.410, 0.610]\t0.003",
  ].join("\n");
  const parsedBroken = parseTablesFromText(brokenTable);
  assert.equal(parsedBroken.length, 1);
  const brokenFlags = scanTablePointOutsideCi(parsedBroken).filter(
    (f) => f.detector === "clinical_ci_p",
  );
  assert.equal(
    brokenFlags.length,
    1,
    "True out-of-CI point estimate must still trigger clinical_ci_p CRITICAL flag",
  );
});
