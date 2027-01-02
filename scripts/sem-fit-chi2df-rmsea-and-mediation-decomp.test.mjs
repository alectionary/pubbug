import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { scanSemFitIndices } = tsReq("../src/lib/forensics/sem-fit.ts");

test("scanSemFit detects impossible chi2/df vs RMSEA even across PDF wrapped Unicode chi", () => {
  const sample = [
    "Data were collected from a final sample of 702 elementary school students (n = 702).",
    "2.3.1 Family Organization",
    "Fit indices included \u{1D712}",
    "2",
    "/df = 2.018, RMSEA = 0.056, CFI = 0.942, TLI = 0.931.",
    "2.3.3 Mindfulness",
    "Factor analyses indicated robust psychometric properties. Fit indices included \u{1D712}",
    "2",
    "/df",
    "= 22.049, RMSEA = 0.057, CFI = 0.941, TLI = 0.930, GFI = 0.941, IFI = 0.942.",
  ].join("\n");

  const hits = scanSemFitIndices(sample).filter((f) =>
    f.id.startsWith("sem-chi2-df-ratio-rmsea-"),
  );
  assert.equal(hits.length, 1, `Expected exactly 1 chi2/df-RMSEA alert, got ${JSON.stringify(hits)}`);
  assert.ok(hits[0]?.reported.includes("22.049") && hits[0]?.reported.includes("0.057"));
});

test("scanSemFit does not false-positive on valid chi2/df-RMSEA or split-half CFA subsamples", () => {
  const clean = [
    "A total of 702 participants completed the survey (n = 702).",
    "CFA on the validation half yielded χ2/df = 2.018, RMSEA = 0.056, CFI = 0.942.",
    "For the full-sample scale, χ2/df = 1.740, RMSEA = 0.048, CFI = 0.952.",
    "Under robust ML (MLR), χ2/df = 12.50, RMSEA = 0.062.",
  ].join("\n");

  const hits = scanSemFitIndices(clean).filter((f) =>
    f.id.startsWith("sem-chi2-df-ratio-rmsea-"),
  );
  assert.equal(hits.length, 0, `Expected 0 alerts on clean/MLR inputs, got ${JSON.stringify(hits)}`);
});

test("scanSemFit detects linear mediation table Direct + Indirect != Total mismatch", () => {
  const table6 = [
    "Table 6: Mediating effect of proactive coping and mindfulness between family organization and resilience.",
    "Model Path Effect",
    "Boot SE",
    "95% Confident Interval Ratio of Indirect to Total Effect",
    "Boot CI Lower Limit Boot CI Upper Limit",
    "Direct Effect",
    "Family Organization → Resilience 0.292 0.036 0.221 0.363 42.88% -",
    "Indirect Effect",
    "Path 1: Family Organization → Mindfulness →",
    "Resilience",
    "0.282 0.027 0.242 0.348 41.41% 96.60%",
    "Path 2: Family Organization → Proactive Coping →",
    "Resilience",
    "0.022 0.020 − 0.017 0.063",
    "Path 3: Family Organization → Proactive Coping →",
    "Mindfulness → Resilience",
    "0.073 0.013 0.049 0.100 10.72% 25.00%",
    "Total Effect 0.681 0.027 0.630 0.734 - -",
  ].join("\n");

  const hits = scanSemFitIndices(table6).filter((f) =>
    f.id.startsWith("sem-mediation-decomp-"),
  );
  assert.equal(hits.length, 1, `Expected 1 mediation decomposition mismatch, got ${JSON.stringify(hits)}`);
  assert.ok(hits[0]?.reported.includes("0.669") && hits[0]?.reported.includes("0.681"));
});

test("scanSemFit stays quiet on exact linear mediation tables and multiplicative odds-ratio mediation", () => {
  const cleanLinear = [
    "Table 4: Mediating effect of coping.",
    "Model Path Effect Boot SE Boot CI Lower Limit Boot CI Upper Limit",
    "Direct Effect 0.292 0.036 0.221 0.363",
    "Indirect Effect",
    "Path 1: X -> M1 -> Y 0.282 0.027 0.242 0.348",
    "Path 2: X -> M2 -> Y 0.022 0.020 -0.017 0.063",
    "Path 3: X -> M1 -> M2 -> Y 0.073 0.013 0.049 0.100",
    "Total Effect 0.669 0.027 0.618 0.720",
  ].join("\n");

  const oddsRatioMed = [
    "Table 5: Causal mediation analysis using logistic regression (odds ratio scale).",
    "Model Path Effect Boot SE Boot CI Lower Limit Boot CI Upper Limit",
    "Direct Effect 1.40 0.12 1.18 1.66",
    "Indirect Effect 1.25 0.08 1.10 1.42",
    "Total Effect 1.75 0.15 1.48 2.07",
  ].join("\n");

  const hits1 = scanSemFitIndices(cleanLinear).filter((f) => f.id.startsWith("sem-mediation-"));
  const hits2 = scanSemFitIndices(oddsRatioMed).filter((f) => f.id.startsWith("sem-mediation-"));
  assert.equal(hits1.length, 0, `Unexpected hit on clean linear mediation: ${JSON.stringify(hits1)}`);
  assert.equal(hits2.length, 0, `Unexpected hit on odds-ratio mediation: ${JSON.stringify(hits2)}`);
});

test("scanSemFit detects mediation point estimate outside Boot CI and deduplicates Total Indirect subtotal", () => {
  const withSubtotalAndBadCi = [
    "Table 7: Mediation analysis with total indirect subtotal.",
    "Model Path Effect Boot SE Boot CI Lower Limit Boot CI Upper Limit",
    "Direct Effect 0.300 0.040 0.220 0.380",
    "Indirect Effect",
    "Path 1: X -> M1 -> Y 0.120 0.025 0.070 0.170",
    "Path 2: X -> M2 -> Y 0.080 0.020 0.110 0.150",
    "Total Indirect Effect 0.200 0.030 0.140 0.260",
    "Total Effect 0.500 0.045 0.410 0.590",
  ].join("\n");

  const decompHits = scanSemFitIndices(withSubtotalAndBadCi).filter((f) =>
    f.id.startsWith("sem-mediation-decomp-"),
  );
  const ciHits = scanSemFitIndices(withSubtotalAndBadCi).filter((f) =>
    f.id.startsWith("sem-mediation-ci-"),
  );
  assert.equal(decompHits.length, 0, `Subtotal must not be double-counted: ${JSON.stringify(decompHits)}`);
  assert.equal(ciHits.length, 1, `Expected 1 CI enclosure hit, got ${JSON.stringify(ciHits)}`);
});
