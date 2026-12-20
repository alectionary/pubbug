import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";
const { attachAssessments, editorialFingerprint } = require("../src/lib/editorial.ts");
const row = { number: 42, created: 123, status: "published", comment: { doi: "10.1/test", body: "Trial group A" } };
const review = { fingerprint: editorialFingerprint(row), date: "2026-12-20", method: "panel", decision: "limited", reason: "Only one table supports the comparison.", next: "Check the denominators in the second table." };
test("only the exact public submission gets the editorial note and human votes stay separate", () => {
  const result = entry => attachAssessments([entry], {42: review})[0];
  assert.equal(result(row).editorial.reason, review.reason);
  assert.equal(result(row).reviewLabel, undefined);
  for (const change of [{created:124},{status:"declined"},{number:43},{comment:{...row.comment,body:"Changed"}}]) {
    assert.equal(result({...row,...change,editorial:review}).editorial, undefined);
  }
  assert.equal(attachAssessments([row],{42:{...review,decision:"approved"}})[0].editorial, undefined);
});
