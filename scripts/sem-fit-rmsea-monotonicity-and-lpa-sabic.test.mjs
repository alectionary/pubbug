import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { scanSemFitIndices } = tsReq("../src/lib/forensics/sem-fit.ts");

test("scanSemFit detects inverted/outside RMSEA bracketed CI in space-delimited SEM tables", () => {
  const table4 = [
    "Table 4",
    "Model Fit Comparing Hypothesized CFA and Three Alternatives",
    "Model χ 2 df CFI TLI RMSEA RMSEA CI MD Δχ 2 df Δχ2 p Δχ2 ΔCFI ΔTLI ΔRMSEA",
    "Hypoth: Higher Order 2009.178 371 0.943 0.937 0.049 [.047, .051] 180.862 a 9 <.001 -0.008 -0.008 0.003",
    "Alt 1: Correlated Factors 1772.769 362 0.951 0.945 0.046 [.044, .048] 985.876 - - - - -",
    "Alt 2: Uncorrelated Factors 23418.85 377 0.192 0.130 0.181 [.179, .183] 5392.856 b 15 <.001 -0.759 -0.815 0.135",
    "Alt 3: Single Factor 3162.856 377 0.902 0.895 0.063 [.069, .065] 791.051 c 6 <.001 -0.041 -0.042 0.014",
    "Note. All models estimated using WLSMV.",
  ].join("\n");

  const hits = scanSemFitIndices(table4).filter((f) => f.id.startsWith("sem-tbl-rmsea-ci-"));
  assert.equal(hits.length, 1, `Expected 1 inverted RMSEA CI hit, got ${JSON.stringify(hits)}`);
  assert.ok(hits[0]?.reported.includes("0.063") && hits[0]?.reported.includes(".069"));
});

test("scanSemFit detects estimator-agnostic RMSEA vs (chi2, df) monotonicity violations on same subsample", () => {
  const table2 = [
    "Table 2",
    "Model Fit Indices Comparison",
    "c hi -",
    "square",
    "df RMSEA RMSEA",
    "(90%CI)",
    "CFI SRMR",
    "M. 1. 1st. 2827.015 895 0.067 0.064-0.069 0.713 0.102",
    "M. 2. 1st. 4242.156 881 0.062 0.060-0.065 0.747 0.088",
    "M. 3. 1st. 4080.463 902 0.085 0.082-0.088 0.528 0.096",
    "M. 2. 2nd. 2707.057 881 0.065 0.062-0.068 0.729 0.099",
    "Note. CFA Model 1-3.",
  ].join("\n");

  const hits = scanSemFitIndices(table2).filter((f) => f.id.startsWith("sem-rmsea-mono-"));
  assert.equal(hits.length, 1, `Expected 1 RMSEA monotonicity hit on M. 2. 1st, got ${JSON.stringify(hits)}`);
  assert.ok(hits[0]?.reported.includes("4242.156") && hits[0]?.reported.includes("0.062"));

  // Negative control: different subsamples (1st vs 2nd) must NOT be compared against each other
  const crossSubsample = [
    "Table 2",
    "Model\tχ²\tdf\tRMSEA\tCFI",
    "M1 1st\t2800.0\t880\t0.068\t0.850",
    "M1 2nd\t3200.0\t880\t0.055\t0.870",
  ].join("\n");
  assert.equal(
    scanSemFitIndices(crossSubsample).filter((f) => f.id.startsWith("sem-rmsea-mono-")).length,
    0,
    "Distinct subsamples with different N must not trigger RMSEA monotonicity",
  );
});

test("scanSemFit detects SABIC >= BIC and negative LMR in space-delimited wrapped PDF mixture tables", () => {
  const lpaTable3 = [
    "Table 3: Model Fit Statistics for Models Comparing 1 through 6 Profiles for Trauma Variables",
    "# of",
    "Groups",
    "AIC BIC Ad BIC Entropy VLMR P value Lo Mendell P value",
    "1 50757.1",
    "62",
    "50900.939 50811.998",
    "2 30906.3",
    "98",
    "31065.038 30963.401 .990 -15988.421 .001 1118.370 .001",
    "3 30389.9",
    "10",
    "30598.125 30464.727 .985 -15421.199 .07 528.886 .07",
    "4 29858.5",
    "25",
    "30116.315 29951.155 .993 -15152.955 .02 543.572 .02",
    "5 29898.0",
    "93",
    "30205.458 30008.537 .992 .15152.955 .03 528.022 .04",
    "6 29568.3",
    "91",
    "29696.646 29696.648 .976 -14675.01 .88 -73.318 .88",
    "AIC = Akaike's Information Criterion",
  ].join("\n");

  const sabicHits = scanSemFitIndices(lpaTable3).filter((f) => f.id.startsWith("sem-lpa-sabic-"));
  const lmrHits = scanSemFitIndices(lpaTable3).filter((f) => f.id.startsWith("sem-lpa-neg-lmr-"));
  assert.equal(sabicHits.length, 1, `Expected 1 space-delimited SABIC>=BIC hit, got ${JSON.stringify(sabicHits)}`);
  assert.ok(sabicHits[0]?.reported.includes("29696.648"));
  assert.equal(lmrHits.length, 1, `Expected 1 negative LMR hit, got ${JSON.stringify(lmrHits)}`);
  assert.ok(lmrHits[0]?.reported.includes("-73.318"));
});
