import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";

const { reviewCalculations } = require("@/lib/domain/calculation-review");
const { inspect } = require("@/app/notebook/check");
const { runDeterministicAudit } = require("@/lib/forensics/audit");

test("paper, local and manuscript checks agree on the calculations that passed", async () => {
  const text = "3 of 8 (37.5%) returned. 12 × 4 = 48. The result was z = 1.96, p = .050. OR 1.20 (95% CI 0.80–1.80). Total scores M = 3.42, n = 12.";
  const report = await runDeterministicAudit(text);
  assert.equal(report.totalFlags, 0);
  assert.deepEqual(report.calculationReview, reviewCalculations(text).calculationReview);
  assert.equal(report.calculationReview.inconclusive, 0);
  const local = inspect([text], false);
  assert.deepEqual(local.matches.map(({where, ...match}) => match), report.calculationReview.matches);
  assert.deepEqual(local.matches.map(row => row.quote), [
    "3 of 8 (37.5%)", "12 × 4 = 48", "z = 1.96, p = .050", "OR 1.20 (95% CI 0.80–1.80)", "M = 3.42, n = 12",
  ]);
  assert.equal(local.matches.find(row => row.label === "Percentage").reason, "37.5% from the counts");
});

test("repeated, flagged and inconclusive results cannot inflate the pass count", async () => {
  const text = "3 of 8 (37.5%). 3 of 8 (37.5%). 1 of 5 (40%). z = 1.96, p = .050. z = 1.96, p = .050. t(28) = 1.20, p = .004. M = 3.43, n = 12.";
  const report = await runDeterministicAudit(text);
  assert.deepEqual(report.calculationReview.matches.map(row => row.quote), ["3 of 8 (37.5%)", "z = 1.96, p = .050"]);
  assert.deepEqual([report.numberChecks.length, report.statChecks.length, report.grimChecks.length], [1,1,1]);
  assert.equal(report.totalFlags, 3);
  assert.equal(report.calculationReview.inconclusive, 0);
  for (const sentence of [
    "50% of 200 patients", "Weighted responses were 3 of 8 (37.5%).",
    "A one-sided test gave z = 1.96, p = .050.", "For age in seconds, M = 3.42, n = 12.",
  ]) {
    const { matches, inconclusive } = reviewCalculations(sentence).calculationReview;
    assert.equal(matches.length, 0, sentence);
    assert.equal(inconclusive, 1, sentence);
  }
});

test("a run with no eligible numbers earns no ticks", async () => {
  const report = await runDeterministicAudit("This article describes the research question in plain language.");
  assert.ok(report.coverage.detectorsRun > 0);
  assert.equal(report.totalFlags, 0);
  assert.deepEqual(report.calculationReview, { matches: [], inconclusive: 0 });
});
