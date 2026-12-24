import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const {
  PROOF_METHODS,
  PROOF_OPERATORS,
  ProofSchema,
  DraftSchema,
  blank,
  calculate,
  isProofMethod,
  isProofOperator,
  methods,
  missingFields,
  normalizeIdentifier,
  pFromFisher2x2,
  validate,
} = require("../src/lib/proof.ts");

test("PROOF_METHODS stays in 1-to-1 lockstep with methods table", () => {
  assert.deepEqual([...PROOF_METHODS].toSorted(), Object.keys(methods).toSorted());
  for (const method of PROOF_METHODS) {
    assert.equal(isProofMethod(method), true);
    assert.ok(methods[method].length >= 2);
  }
  for (const bad of ["", "unknown", "constructor", "__proto__", "toString", 42, null]) {
    assert.equal(isProofMethod(bad), false);
  }
  for (const op of PROOF_OPERATORS) assert.equal(isProofOperator(op), true);
  for (const bad of ["==", "!=", "~", "", null]) assert.equal(isProofOperator(bad), false);
});

test("every proof method exercises match, mismatch, and invalid-input rejection", () => {
  const cases = [
    ["product", [12, 15], "180", "190", [12]],
    ["ratio", [9, 4], "2.25", "2.50", [9, 0]],
    ["percent", [15, 60], "25", "30", [70, 60]],
    ["sum", [14, 29], "43", "45", [14]],
    ["sum4", [10, 20, 30, 40], "100", "105", [10, 20, 30]],
    ["difference", [50, 18], "32", "29", [50]],
    ["f1Bound", [0.41, 0.87, 2], "0.56", "0.65", [1.2, 0.87, 2]],
    ["accuracyRange", [0.79, 0.85, 2], "0.82", "0.91", [0.79, 85, 2]],
    ["ciBound", [0.88, 1.53], "1.20", "2.24", [1.53, 0.88]],
    ["oddsRatio2x2", [20, 10, 10, 20], "4.0", "1.5", [20, 0, 10, 20]],
    ["fisher2x2", [86, 128, 45, 62], "0.506", "0.001", [130, 128, 45, 62]],
    ["ppv", [84, 45, 32.2], "42.0", "81.1", [84, 45, 132]],
    ["npv", [100, 97.7, 83.8], "100.0", "51.2", [100, 97.7, -5]],
    ["frequency", [286], "99.7", "99.8", [1]],
    ["grim", [12], "3.42", "3.43", [0]],
    ["closureFeasibility", [3.0, 2, 10, 1, 5], "1.05", "0.25", [3.0, 2, 1, 1, 5]],
    ["eta", [11.36, 1, 58], "0.1638", "0.42", [-1, 1, 58]],
    ["t", [2, 10], "0.0734", "0.01", [2, 0]],
    ["F", [11.36, 1, 58], "0.0013", "0.05", [11.36, 0, 58]],
    ["chi2", [3.841459, 1], "0.05", "0.001", [3.84, 0]],
    ["r", [0.5, 10], "0.0979", "0.001", [1.5, 10]],
    ["z", [1.96], "0.05", "0.001", [Infinity]],
    ["sum3", [25, 35, 40], "100", "92", [25, 35]],
    ["product3", [0.9, 0.85, 0.95], "0.7268", "0.85", [0.9, 0.85]],
    ["reciprocal", [0.25], "4", "6.5", [0]],
    ["veFromRatio", [0.2], "80", "65", [-0.1]],
    ["diceIou", [0.6], "0.75", "0.88", [1.2]],
    ["log2FoldChange", [2], "4", "6.5", [45]],
    ["negLog10P", [0.001], "3", "5.2", [0]],
    ["halfLifeRate", [0.1], "6.93", "10.5", [0]],
    ["gibbsFreeEnergy", [-30, 298.15, -50], "-15.09", "-25.0", [-30, 0, -50]],
    ["shannonEvenness", [1.5, 10], "0.651", "0.85", [1.5, 1]],
    ["nseRsr", [0.5], "0.75", "0.40", [-0.2]],
    ["kge", [0.9, 0.9, 1.0], "0.859", "0.50", [1.5, 0.9, 1.0]],
    ["olsAdjR2", [0.5, 100, 4], "0.479", "0.62", [0.5, 5, 4]],
    ["did2x2", [10, 18, 12, 14], "6", "11", [10, 18, 12]],
  ];

  assert.deepEqual(
    cases.map((c) => c[0]).toSorted(),
    [...PROOF_METHODS].toSorted(),
  );

  for (const [method, inputs, okVal, badVal, invalidInputs] of cases) {
    const okRun = calculate({ method, inputs, reported: okVal, operator: "=" });
    assert.equal(okRun.inconclusive, false, `${method} ok inconclusive`);
    assert.equal(okRun.mismatch, false, `${method} ok mismatch`);

    const badRun = calculate({ method, inputs, reported: badVal, operator: "=" });
    assert.equal(badRun.inconclusive, false, `${method} bad inconclusive`);
    assert.equal(badRun.mismatch, true, `${method} bad mismatch`);

    assert.throws(
      () => calculate({ method, inputs: invalidInputs, reported: okVal, operator: "=" }),
      `${method} should reject invalid inputs`,
    );
  }
});

test("normalizeIdentifier canonicalizes DOIs, URLs, PMIDs, and arXiv IDs", () => {
  assert.equal(normalizeIdentifier(" https://doi.org/10.1038/s41586-024-00001-1 "), "10.1038/s41586-024-00001-1");
  assert.equal(normalizeIdentifier("https://dx.doi.org/10.1055/a-2870-7457"), "10.1055/a-2870-7457");
  assert.equal(normalizeIdentifier("doi: 10.1055/a-2870-7457"), "10.1055/a-2870-7457");
  assert.equal(normalizeIdentifier("pmid:42344379"), "PMID:42344379");
  assert.equal(normalizeIdentifier("https://pubmed.ncbi.nlm.nih.gov/42344379/"), "PMID:42344379");
  assert.equal(normalizeIdentifier("arXiv:2401.12345v2"), "10.48550/arXiv.2401.12345");
  assert.equal(normalizeIdentifier("https://arxiv.org/pdf/2401.12345v1"), "10.48550/arXiv.2401.12345");
  assert.equal(normalizeIdentifier("  unrecognized text  "), "unrecognized text");
});

test("pFromFisher2x2 validates integer bounds and computes exact probabilities", () => {
  assert.ok(Number.isNaN(pFromFisher2x2(-1, 10, 5, 10)));
  assert.ok(Number.isNaN(pFromFisher2x2(11, 10, 5, 10)));
  assert.ok(Number.isNaN(pFromFisher2x2(1.5, 10, 5, 10)));
  assert.ok(Number.isNaN(pFromFisher2x2(1, 0, 0, 10)));
  assert.equal(pFromFisher2x2(0, 10, 0, 10), 1);
  assert.ok(Math.abs(pFromFisher2x2(86, 128, 45, 62) - 0.506) < 0.01);
});

test("ProofSchema, DraftSchema, missingFields, and validate reject bad payloads", () => {
  assert.equal(ProofSchema.safeParse(blank.proof).success, true);
  assert.equal(
    ProofSchema.safeParse({ ...blank.proof, method: "constructor" }).success,
    false,
  );
  assert.equal(
    ProofSchema.safeParse({ ...blank.proof, operator: "==" }).success,
    false,
  );
  assert.equal(
    ProofSchema.safeParse({ ...blank.proof, inputs: [NaN, 1] }).success,
    false,
  );
  assert.equal(DraftSchema.safeParse(blank).success, true);

  assert.deepEqual(missingFields(blank), [
    "Paper DOI or PMID",
    "Location",
    "Source values",
    "Assumptions",
  ]);

  const validDraft = {
    doi: "10.1055/a-2870-7457",
    location: "Table 2",
    excerpt: "99.7% of 52 patients",
    assumption: "Assumes unweighted whole-person counts.",
    agent: "",
    proof: { method: "frequency", inputs: [52], reported: "99.7", operator: "=" },
  };
  assert.equal(validate(validDraft).mismatch, true);

  assert.throws(
    () =>
      validate({
        ...validDraft,
        proof: { method: "frequency", inputs: [286], reported: "99.7", operator: "=" },
      }),
    /consistent/,
  );

  assert.throws(
    () =>
      validate({
        ...validDraft,
        proof: { method: "frequency", inputs: [1000], reported: "99.7", operator: "=" },
      }),
    /precision cannot resolve/,
  );
});
