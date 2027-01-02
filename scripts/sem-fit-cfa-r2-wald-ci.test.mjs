import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";

const { scanSemFitIndices } = require("@/lib/forensics/sem-fit.ts");

test("CFA simple-structure R² vs β² flags copy-pasted R² and corrupted loading", () => {
  const sample = `
Table 19.
Standardized Beta Weights, Standard Errors, and R² for Final CFA Factor 2: Parent-Child Interaction.
Item Label β S.E. R
2
How often did your child ask you to read books? .738 .026 .545
How many times have you read to child in the past week? .863 .024 .744
Number of child's favorite books (up to three)? .472 .033 .744
Number of books parent read to child in past week? .682 .043 .465
In the past week, told child a story? .698 .050 .487
`;
  const hits = scanSemFitIndices(sample).filter((f) => f.id.startsWith("sem-cfa-r2-"));
  assert.equal(hits.length, 1);
  assert.equal(hits[0].severity, "CRITICAL");
  assert.match(hits[0].reported, /\.472.*\.744/);
  assert.match(hits[0].computed, /0\.223/);
});

test("CFA R² vs β² ignores multiple regression and bifactor/ESEM tables (zero FP)", () => {
  const regression = `
Table 3. Multiple Regression Predicting Resilience
Predictor β S.E. R²
Age .210 .040 .312
Income .340 .050 .420
Support .410 .045 .510
Self-efficacy .520 .038 .601
`;
  const bifactor = `
Table 4. Bifactor CFA Standardized Loadings and R²
Item Label β S.E. R²
Item 1 .500 .030 .550
Item 2 .450 .032 .490
Item 3 .600 .028 .680
Item 4 .550 .029 .610
`;
  assert.equal(scanSemFitIndices(regression).filter((f) => f.id.startsWith("sem-cfa-r2-")).length, 0);
  assert.equal(scanSemFitIndices(bifactor).filter((f) => f.id.startsWith("sem-cfa-r2-")).length, 0);
});

test("Negative Wald χ² flags signed z-values in both horizontal and stacked PDF tables", () => {
  const horizontal = `
Table 4. Multinomial logistic regression
Variable\tb\tSE\tWald χ²\tOR\t95% CI\tp
Self-efficacy\t-0.37\t0.05\t-7.34\t0.69\t(0.63, 0.76)\t<0.001
Social support\t-0.12\t0.04\t-3.08\t0.88\t(0.82, 0.96)\t0.002
Age >= 50\t0.21\t0.63\t0.34\t1.24\t(0.36, 4.26)\t0.737
`;
  const stacked = `
TABLE 4
Multinomial logistic regression analysis (N = 315).
b
SE
Wald
c
2
OR
95%
CI
p
-value
Self-efficacy
-0.37
0.05
-7.34
0.69
(0.63, 0.76)
<0.001
Social support
-0.12
0.04
-3.08
0.88
(0.82, 0.96)
0.002
`;
  const hHits = scanSemFitIndices(horizontal).filter((f) => f.id.startsWith("sem-neg-wald-"));
  const sHits = scanSemFitIndices(stacked).filter((f) => f.id.startsWith("sem-neg-wald-"));
  assert.equal(hHits.length, 1);
  assert.equal(hHits[0].severity, "CRITICAL");
  assert.equal(sHits.length, 1);
  assert.equal(sHits[0].severity, "CRITICAL");
  assert.match(sHits[0].computed, /2\/2 match signed z/);
});

test("Negative Wald χ² ignores Δχ² difference columns and Wald z columns (zero FP)", () => {
  const safe = `
Table 5. Model Comparison
Model\tb\tSE\tWald z\tΔχ²\tp
M1\t-0.37\t0.05\t-7.34\t-1.20\t<0.001
`;
  assert.equal(scanSemFitIndices(safe).filter((f) => f.id.startsWith("sem-neg-wald-")).length, 0);
});

test("Inline β outside 95% CI spanning zero despite p < .001 fires and skips consistent or mixed-scale CIs", () => {
  const bad =
    "The direct effect d is at line 71 (β = . 25 [-.093; .019], p < . 001), whereas total effect e is significant (β = . 52 [.425; .583], p < . 001).";
  const mixedScaleOk =
    "The path from X to Y was significant (β = 0.25 [1.10, 2.40], p < .001).";
  const nonSigOk =
    "The path was non-significant (β = -.02 [-.087; .056], p = .668).";
  const hits = scanSemFitIndices(bad).filter((f) => f.id.startsWith("sem-inline-beta-ci-"));
  assert.equal(hits.length, 1);
  assert.equal(hits[0].severity, "HIGH");
  assert.equal(scanSemFitIndices(mixedScaleOk).filter((f) => f.id.startsWith("sem-inline-beta-ci-")).length, 0);
  assert.equal(scanSemFitIndices(nonSigOk).filter((f) => f.id.startsWith("sem-inline-beta-ci-")).length, 0);
});
