import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { parseIdentifier } = require("../src/lib/forensics/paper-fetch.ts");
const { runStatCheck } = require("../src/lib/forensics/statcheck.ts");

// ============================================================================
// 1. paper-fetch: PMC URL & bare PMCID identifier parsing
// ============================================================================

test("paper-fetch: parses pmc.ncbi.nlm.nih.gov, legacy ncbi.nlm.nih.gov/pmc, europepmc, and bare PMCIDs", () => {
  assert.deepEqual(
    parseIdentifier("https://pmc.ncbi.nlm.nih.gov/articles/PMC4059926/"),
    { source: "pmcid", value: "PMC4059926" },
  );
  assert.deepEqual(
    parseIdentifier("https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6016768/"),
    { source: "pmcid", value: "PMC6016768" },
  );
  assert.deepEqual(
    parseIdentifier("https://europepmc.org/article/PMC/PMC3157322"),
    { source: "pmcid", value: "PMC3157322" },
  );
  assert.deepEqual(parseIdentifier("pmc437139"), {
    source: "pmcid",
    value: "PMC437139",
  });
  assert.deepEqual(parseIdentifier("PMCID: PMC5889788"), {
    source: "pmcid",
    value: "PMC5889788",
  });
  // Existing formats unaffected
  assert.deepEqual(parseIdentifier("10.1038/ncomms5006"), {
    source: "doi",
    value: "10.1038/ncomms5006",
  });
  assert.deepEqual(parseIdentifier("https://arxiv.org/abs/1811.12231"), {
    source: "arxiv",
    value: "1811.12231",
  });
  assert.deepEqual(parseIdentifier("Some arbitrary manuscript paragraph mentioning PMC4059926 in prose."), {
    source: "raw",
    value: "Some arbitrary manuscript paragraph mentioning PMC4059926 in prose.",
  });
});

// ============================================================================
// 2. statcheck: non-APA df = k notation (PNAS / Nature / Ecology / Medicine)
//    Benchmarked against petergpt/big-paper-audit@7611748
// ============================================================================

test("statcheck: catches non-APA chi2, t, and F decision/value errors while passing consistent reports", () => {
  // Real big-paper-audit error patterns (10.1073/pnas.0905620106, 10.1073/pnas.1800042115)
  const chiErr = runStatCheck("Group proportions differed (χ² = 5.9, df = 2, P < 0.002).");
  assert.equal(chiErr.length, 1);
  assert.equal(chiErr[0].testType, "chi2");
  assert.equal(chiErr[0].isDecisionError, true);

  const chiReverseOrder = runStatCheck("Goodness of fit: df = 2, chi2 = 5.9, p < 0.002.");
  assert.equal(chiReverseOrder.length, 1);
  assert.equal(chiReverseOrder[0].isDecisionError, true);

  const tErr = runStatCheck(
    "All-enemy abundance (t = 1.96, df = 31, P < 0.05) and all-pest abundance (t = 2.12, df = 13, P < 0.05).",
  );
  assert.equal(tErr.length, 2);
  assert.ok(tErr.every((f) => f.testType === "t" && f.isDecisionError));

  const fErr = runStatCheck("ANOVA indicated an effect (F = 1.15, df = 2, 18, P = 0.001).");
  assert.equal(fErr.length, 1);
  assert.equal(fErr[0].testType, "F");
  assert.equal(fErr[0].isDecisionError, true);

  // Consistent non-APA statements produce 0 flags
  assert.equal(
    runStatCheck(
      "Consistent tests: χ² = 5.9, df = 2, P = 0.052; t = 2.50, df = 31, P = 0.018; F = 4.81, df = 2, 18, P = 0.021.",
    ).length,
    0,
  );
});

test("statcheck: non-APA anti-FP guards suppress Bonferroni-adjusted, one-tailed, PERMANOVA, and Monte Carlo exact p-values", () => {
  // Multi-test Bonferroni adjusted p > raw computed p must NOT flag
  assert.equal(
    runStatCheck("After Bonferroni correction, t = 3.20, df = 30, P = 0.032.").length,
    0,
  );
  // One-tailed test matching compP / 2 must NOT flag (t=1.96, df=31 => 2-tail 0.059, 1-tail 0.0295 < 0.05)
  assert.equal(
    runStatCheck("A one-tailed test confirmed the directional hypothesis (t = 1.96, df = 31, P < 0.05).").length,
    0,
  );
  // PERMANOVA pseudo-F must NOT flag
  assert.equal(
    runStatCheck("PERMANOVA on Bray-Curtis dissimilarities gave F = 1.15, df = 2, 18, P = 0.001.").length,
    0,
  );
  // Monte Carlo / permutation chi2 p-value must NOT flag
  assert.equal(
    runStatCheck("Using a Monte Carlo permutation test, χ² = 5.9, df = 2, P = 0.002.").length,
    0,
  );
});

// ============================================================================
// 3. statcheck: guarded bivariate R² + n check + multivariable/mixed/pseudo anti-FP guards
// ============================================================================

test("statcheck: catches bivariate R² + n inconsistencies while suppressing adjusted, pseudo, mixed-model, and multivariable R²", () => {
  // Real big-paper-audit pattern (10.1186/s40663-017-0103-1): R² = 0.082, n = 173 -> p = 0.000136 (contradicts P < 0.0001)
  const r2Err = runStatCheck(
    "Simple linear fit: R² = 0.082, n = 173, P < 0.0001 and R² = 0.026, P = 0.01, n = 173.",
  );
  assert.equal(r2Err.length, 2);

  // Consistent simple bivariate R² produces 0 flags
  assert.equal(
    runStatCheck("Simple correlation: R² = 0.082, n = 173, P = 0.00014.").length,
    0,
  );

  // Anti-FP guards: adjusted R², pseudo-R², marginal/conditional R², mixed models, and multiple regression MUST NOT flag!
  assert.equal(
    runStatCheck("Adjusted R² = 0.082, n = 173, P < 0.0001.").length,
    0,
  );
  assert.equal(
    runStatCheck("Nagelkerke pseudo-R² = 0.082, n = 173, P < 0.0001.").length,
    0,
  );
  assert.equal(
    runStatCheck("In a linear mixed-effects model (lmer), marginal R² = 0.082, n = 173, P < 0.0001.").length,
    0,
  );
  assert.equal(
    runStatCheck("In a multiple linear regression controlling for age and sex covariates, R² = 0.082, n = 173, P < 0.0001.").length,
    0,
  );
});
