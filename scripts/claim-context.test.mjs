import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { STATIC_CASES } = require("../src/lib/ledger.ts");
const { scopeOfFinding } = require("../src/lib/domain/scope.ts");
const contexts = require("../data/claim-context.json");

test("each answer has a current source and disappears when its basis changes", () => {
  for (const [id, answer] of Object.entries(contexts)) {
    const c = STATIC_CASES.find(row => row.caseId === id);
    assert.ok(c?.doi, id);
    assert.deepEqual(scopeOfFinding(c).context, answer, id);
    for (const change of [{ claimRevisionHash: "later" }, { origin: "community" }, { baseStatus: "withdrawn" }, { baseStatus: "overturned" }, { sourceStatus: "retracted" }, { impactWithdrawn: true }]) {
      assert.equal(scopeOfFinding({ ...c, ...change }).context, null);
    }
  }
});

test("checks from the same trial keep their distinct populations and endpoints", () => {
  const [placebo, pain] = ["BSN-P-D58EA847", "BSN-P-6D6418CF"].map(id => STATIC_CASES.find(c => c.caseId === id));
  assert.equal(placebo.doi, pain.doi);
  assert.match(scopeOfFinding(placebo).context.limit, /placebo groups/);
  assert.match(scopeOfFinding(pain).context.limit, /grade 1/);
});
