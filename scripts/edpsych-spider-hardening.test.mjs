import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { runLogicChecks } = tsReq("../src/lib/forensics/logic-checks.ts");
const { scanClinicalAndMatrixTables } = tsReq("../src/lib/forensics/clinical-tables.ts");
const { runStatCheck } = tsReq("../src/lib/forensics/statcheck.ts");
const { scanEffectTToDR } = tsReq("../src/lib/forensics/psychometrics-wave14-effects.ts");

test("1. logic-checks: skips probability fractions P = 3/4 and P = 3/2 while still catching p > 1", () => {
  const fpText = [
    "Students were asked to recognize impossible problems (N=5, R=2, P=3/2, What is P^R*(1-P)^(N-R)?).",
    "For the coin-toss task, binomial probability P = 3/4 was compared against empirical proportion.",
  ].join("\n");
  const fpHits = runLogicChecks(fpText).filter((f) => f.detector === "impossible_metric_bound");
  assert.equal(fpHits.length, 0, `Expected 0 FPs on fraction probabilities, got: ${JSON.stringify(fpHits)}`);

  const tpHits = runLogicChecks("ANOVA revealed a main effect, F(1, 242) = 8.73, p = 8.73, η² = 0.04.").filter(
    (f) => f.detector === "impossible_metric_bound",
  );
  assert.equal(tpHits.length, 1, "Genuine out-of-range p = 8.73 must still be flagged");
});

test("2. logic-checks: exempts ML Accuracy vs Recall identical rows while flagging unrelated duplicate rows", () => {
  const mlWeightedTable = [
    "Table 7. Near-transfer training performance (weighted averaging across classes).",
    "Metric\tDataset\tCat1\tCat2\tCat3\tCat4\tCat5\tCat6",
    "Accuracy\tTraining\t0.92\t0.91\t1.00\t0.77\t0.94\t0.94",
    "Precision\tTraining\t0.93\t0.91\t0.99\t0.66\t0.95\t0.88",
    "Recall\tTraining\t0.92\t0.91\t1.00\t0.77\t0.94\t0.94",
  ].join("\n");
  const fpHits = runLogicChecks(mlWeightedTable).filter((f) => f.detector === "duplicate_numeric_row");
  assert.equal(fpHits.length, 0, `Expected 0 FPs on weighted-avg Accuracy/Recall identity, got: ${JSON.stringify(fpHits)}`);

  const copyPasteTable = [
    "Table 2. Cognitive test scores across conditions.",
    "Task\tGroup\tC1\tC2\tC3\tC4\tC5",
    "Retention\tVR\t0.92\t0.91\t0.84\t0.77\t0.94",
    "Transfer\tVR\t0.92\t0.91\t0.84\t0.77\t0.94",
  ].join("\n");
  const tpHits = runLogicChecks(copyPasteTable).filter((f) => f.detector === "duplicate_numeric_row");
  assert.equal(tpHits.length, 1, "Unrelated duplicate numeric rows must still be flagged");
});

test("3. logic-checks: catches explicit significance claim paired with non-significant bare p >= 0.10 while ignoring negated/contrast clauses", () => {
  const tpText =
    "Consistent with hypothesis 1, post hoc Tukey tests (at p < 0.05) show that for the n-back test 4-back trials, the designed group had a higher percentage correct than the control group (mean difference = 3.823, p = 0.178).";
  const tpHits = runLogicChecks(tpText).filter(
    (f) => f.detector === "threshold_contradiction" && f.severity === "CRITICAL",
  );
  assert.equal(tpHits.length, 1, `Expected 1 polarity contradiction on Tukey p = 0.178, got: ${JSON.stringify(tpHits)}`);

  const cleanText = [
    "The effect was statistically significant (p = 0.178e-3).",
    "The effect was statistically significant (p = 0.178 × 10^-3).",
    "The effect was statistically significant (p = 0.178 × 10⁻³).",
    "There was no statistically significant difference between the groups (mean difference = 1.20, p = 0.34).",
    "A chi-square test showed that there were no\nstatistically significant differences between the groups, χ2(3, N = 113) = 5.95, p = .114.",
    "Post hoc Tukey tests (at p < 0.05) showed a significant difference for group A (p = 0.029), whereas group B did not differ (p = 0.188).",
    "Levene's test was not statistically significant (p = 0.42), confirming homogeneity of variance.",
  ].join("\n\n");
  const fpHits = runLogicChecks(cleanText).filter(
    (f) => f.detector === "threshold_contradiction" && f.severity === "CRITICAL",
  );
  assert.equal(fpHits.length, 0, `Expected 0 FPs on negated/contrast clauses, got: ${JSON.stringify(fpHits)}`);
});

test("4. psychometrics-wave14-effects: catches APA inline independent-samples t(df)/d violating imbalance-proof lower bound while guarding paired/Welch/unlabeled contexts", () => {
  const tpText =
    "Hypothesis 3. An independent-samples t-test showed that the groups significantly differed on the pipetting knowledge test, t(91) = -3.773, p = 0.001, d = -0.729.";
  const tpHits = scanEffectTToDR(tpText);
  assert.equal(tpHits.length, 1, `Expected 1 imbalance-proof t/d floor violation, got: ${JSON.stringify(tpHits)}`);

  const validBalanced =
    "An independent-samples t-test showed that the groups differed on pipetting errors, t(91) = 3.773, p < 0.001, d = 0.784.";
  assert.equal(scanEffectTToDR(validBalanced).length, 0, "Balanced d = 0.784 for t(91) = 3.773 must pass");

  const validLeveneWelch =
    "An independent-samples t-test was run. Levene's test was violated; adjusting df gave t(71) = 2.012, p = 0.048, d = 0.42.";
  assert.equal(scanEffectTToDR(validLeveneWelch).length, 0, "Levene-violated Welch t-test must not trigger equal-variance floor");

  const validPaired =
    "A paired-samples t-test on pretest to posttest scores showed t(91) = 3.773, p < 0.001, d = 0.39.";
  assert.equal(scanEffectTToDR(validPaired).length, 0, "Paired-samples t-test must not trigger independent-t lower bound");
});

test("5. clinical-tables: catches Pretest/Posttest/Gain mean closure mismatches when sibling rows satisfy Gain = Post - Pre", () => {
  const gainBugTable = [
    "Table 2. Means and standard deviations on pretest, posttest, and gain score by group.",
    "Skill\tGroup\tPretest\tPosttest\tGain",
    "n-back (% correct)\tDesigned\t75.26 (9.60)\t77.76 (10.82)\t2.50 (7.51)",
    "n-back (% correct)\tAction\t78.07 (10.39)\t79.67 (11.69)\t1.59 (6.38)",
    "n-back (RT)\tDesigned\t0.30 (0.07)\t0.77 (0.27)\t-0.04 (0.16)",
    "n-back (RT)\tAction\t0.21 (0.05)\t0.86 (0.32)\t0.08 (0.18)",
  ].join("\n");
  const tpHits = scanClinicalAndMatrixTables(gainBugTable).findings.filter((f) =>
    f.id.startsWith("clin-gain-"),
  );
  assert.equal(tpHits.length, 2, `Expected 2 Pre/Post/Gain mismatches, got: ${JSON.stringify(tpHits)}`);

  const ancovaTable = [
    "Table 3. Adjusted ANCOVA least-squares means for pretest, posttest, and change score.",
    "Skill\tGroup\tPretest\tPosttest\tChange",
    "Retention\tTreatment\t10.00 (2.0)\t14.00 (2.1)\t3.10 (1.8)",
    "Retention\tControl\t10.50 (2.0)\t11.50 (2.0)\t1.60 (1.7)",
  ].join("\n");
  const fpHits = scanClinicalAndMatrixTables(ancovaTable).findings.filter((f) =>
    f.id.startsWith("clin-gain-"),
  );
  assert.equal(fpHits.length, 0, "Adjusted ANCOVA tables must be excluded");
});

test("6. statcheck: suppresses rank-based robust ANOVA t-tests and documented r(N) notation while preserving true errors", () => {
  const rankRobustFp =
    "There were no significant interaction effects on perceived negative emotions (analysed via rank-based robust ANOVA), t(151) = -0.73, p = 0.09.";
  assert.equal(runStatCheck(rankRobustFp).length, 0, "Rank-based robust ANOVA t-test must not be flagged by parametric Student t");

  const rSampleSizeFp =
    "There were 25 participants in the text-only condition. Use of representation-based cues was significantly associated with draw accuracy, r(25) = 0.43, p = 0.033.";
  assert.equal(runStatCheck(rSampleSizeFp).length, 0, "Documented r(N) notation matching df = N - 2 must not be flagged");

  const trueRError =
    "In a sample of 25 participants, cue use correlated with comprehension, r(25) = 0.43, p = 0.25.";
  assert.equal(runStatCheck(trueRError).length, 1, "True r decision error (p = 0.25 vs exact 0.025/0.032) must still be flagged");
});
