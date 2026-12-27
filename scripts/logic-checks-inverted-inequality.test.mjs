import assert from "node:assert/strict";
import test from "node:test";
import { runLogicChecks } from "../src/lib/forensics/logic-checks.ts";

test("impossible_metric_bound flags inverted chained inequalities like 0.1 < SP <= -1", () => {
  const text = [
    "Table 4 Lithofacies GR & SP log standard deviation cutoffs.",
    "Clean Sand\tGR\t≤ -0.75",
    "Silty Sand\tGR\t-0.75 < GR ≤ 0.25",
    "Clay\tGR\t> 0.25",
    "Clean Sand\tSP\t≤ -1",
    "Silty Sand\tSP\t0.1 < SP ≤ -1",
    "Clay\tSP\t> 0.1",
  ].join("\n");

  const hits = runLogicChecks(text).filter(
    (f) => f.detector === "impossible_metric_bound" && f.label.includes("chained inequality"),
  );
  assert.equal(hits.length, 1, `Expected 1 inverted chained inequality hit, got ${JSON.stringify(hits)}`);
  assert.equal(hits[0]?.reported, "0.1 < SP ≤ -1");
  assert.equal(hits[0]?.severity, "HIGH");
});

test("impossible_metric_bound catches descending inverted chains and strict equal-endpoint empty sets", () => {
  const text = "Thresholds: 1.5 >= pH > 2.5 and 0 < alpha < 0.";
  const hits = runLogicChecks(text).filter(
    (f) => f.detector === "impossible_metric_bound" && f.label.includes("chained inequality"),
  );
  assert.equal(hits.length, 2, `Expected 2 inverted chained inequality hits, got ${JSON.stringify(hits)}`);
});

test("impossible_metric_bound allows valid Unicode-minus intervals, fractions, and scientific notation", () => {
  const clean = [
    "Repelling branch MR = {−1 < x < 1}, −1 < a < 1, and (b) − 1 < a < 1.",
    "Valid cutoff: -0.75 < GR ≤ 0.25 and 10 >= score >= 2.",
    "Fraction and power expressions: 1/2 < x < 1 and 1 < y < 1 × 10^3 and 0 < z < 1e-5.",
  ].join("\n");

  const hits = runLogicChecks(clean).filter(
    (f) => f.detector === "impossible_metric_bound" && f.label.includes("chained inequality"),
  );
  assert.equal(hits.length, 0, `Valid inequalities must not false-flag, got ${JSON.stringify(hits)}`);
});
