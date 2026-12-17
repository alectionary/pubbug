import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { STATIC_CASES, unifiedCases, assessmentCase } = require("../src/lib/ledger.ts");

test("paper discussion never decides an unrelated case", () => {
  const c = STATIC_CASES.find(x => x.baseStatus === "open" && x.pbId && x.caseId !== x.pbId);
  const assessment = { doi: c.doi, location: c.location, outcome: "Verify" };
  const read = (comment, reviews = []) => unifiedCases({ comments: [{ comment }], reviews, queue: [] }).find(x => x.caseId === c.caseId);
  assert.equal(read({ ...assessment, location: "An unrelated table" }).status, "open");
  assert.equal(read({ ...assessment, caseId: "another-case" }).status, "open");
  assert.equal(read({ ...assessment, replyTo: 1 }).status, "open");
  assert.equal(read({ ...assessment, caseId: c.caseId }).status, "reproduced");
  const mixed = read(assessment, [{ finding: c.pbId, action: "Verify" }, { finding: c.caseId, action: "Challenge" }]);
  assert.equal(mixed.status, "disputed");
  assert.equal(mixed.challenges, 1);
  assert.ok(mixed.reproductions >= 1);
});

test("legacy checks require one unambiguous location", () => {
  const c = STATIC_CASES.find(x => x.doi && x.location && !x.pbId);
  const comment = { doi: c.doi, location: c.location, outcome: "Verify" };
  assert.equal(assessmentCase(comment)?.caseId, c.caseId);
  assert.equal(assessmentCase({ ...comment, doi: "10.0000/other", caseId: c.caseId }), undefined);
});
