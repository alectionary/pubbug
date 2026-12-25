import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { runLogicChecks } = tsReq("../src/lib/forensics/logic-checks.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("logic-checks flags impossible df=0 chi-square difference tests while ignoring saturated χ²(0)=0", () => {
  const text =
    "A model with three factors fit worse than a four-factor within model (Δ χ2(0) = 156.008, p < .001).";
  const hits = runLogicChecks(text).filter((f) => f.detector === "impossible_metric_bound");
  assert.equal(hits.length, 1);
  assert.match(hits[0].label, /Zero degrees of freedom/i);
  assert.match(hits[0].reported, /156\.008/);

  // Saturated model with χ²(0) = 0.000, p = 1.000 must not false-flag:
  const saturated = "The saturated path model had exact fit (χ²(0) = 0.000, p = 1.000).";
  const cleanHits = runLogicChecks(saturated).filter((f) => f.detector === "impossible_metric_bound");
  assert.equal(cleanHits.length, 0);
});

test("runDeterministicAudit deduplicates psych_little_mcar_replay when statcheck already flagged the same prose χ²(df)", async () => {
  const text =
    "Missing values were completely at random according to Little's MCAR test (χ2(5) = 4.005, p = .568), so cases were dropped.";
  const report = await runDeterministicAudit(text, null);
  assert.equal(report.statChecks.length, 1, "Expected statcheck to flag Little's MCAR χ²(5)=4.005, p=.568");
  assert.equal(
    report.advancedChecks.filter((f) => f.detector === "psych_little_mcar_replay").length,
    0,
    "Expected redundant psych_little_mcar_replay finding to be deduplicated when statcheck already flagged the same χ²(df)",
  );
});
