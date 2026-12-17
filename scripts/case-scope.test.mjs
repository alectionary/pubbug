import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { STATIC_CASES, unifiedCases } = require("../src/lib/ledger.ts");

const { pinReview } = require("../src/lib/pin-review.ts");

test("paper discussion and superseded revisions do not decide a case", () => {
  const c = STATIC_CASES.find(x => x.baseStatus === "open" && x.pbId && x.claimRevisionHash);
  const assessment = { doi: c.doi, location: c.location, outcome: "Verify" };
  const scope = pinReview({ ...assessment, caseId: c.caseId });
  assert.equal(scope.claimRevisionHash, c.claimRevisionHash);
  const read = (comment, reviews = []) => unifiedCases({ comments: [{ number: -1, comment }], reviews, queue: [] }).find(x => x.caseId === c.caseId);
  assert.equal(read(assessment).status, "open");
  assert.equal(pinReview({ ...assessment, caseId: "another-case" }), null);
  assert.equal(read({ ...assessment, ...scope, claimRevisionHash: "old" }).status, "open");
  assert.equal(read({ ...assessment, ...scope }).status, "reproduced");
  const mixed = read(assessment, [{ ...scope, finding: c.pbId, action: "Verify" }, { ...scope, finding: c.caseId, action: "Challenge" }]);
  assert.equal(mixed.status, "disputed");
  assert.equal(mixed.challenges, 1);
  assert.equal(mixed.reproductions, 1);
});

const { buildRecomputeRecordForCase } = require("../src/lib/domain/recompute.ts");
const { records } = require("../src/lib/challenge.ts");
const { board } = require("../src/lib/checks.ts");
test("Xia Table 5 placebo and injection-site pain have separate reviews", () => {
  const cases = unifiedCases();
  const placebo = cases.find(c => c.pbId === "PB-007");
  const pain = cases.find(c => c.slug === "xia-2021-bbibp-schedule-safety");
  assert.equal(placebo.doi.toLowerCase(), pain.doi.toLowerCase());
  const comm = { comments: [{number:1, comment:{doi:pain.doi,location:pain.location,caseId:pain.caseId,claimRevisionHash:pain.claimRevisionHash,outcome:"Challenge"}}], queue:[], reviews:[] };
  const reviewed = unifiedCases(comm);
  assert.equal(reviewed.find(c => c.caseId === pain.caseId).status,"disputed");
  assert.equal(reviewed.find(c => c.caseId === placebo.caseId).status,placebo.status);
  assert.deepEqual(buildRecomputeRecordForCase(placebo,comm).mismatch_standing,buildRecomputeRecordForCase(placebo).mismatch_standing);
  assert.equal(records(comm)[0].key,pain.slug);
  assert.equal(board(comm).find(c => c.slug === pain.slug).replies,1);
  assert.equal(board(comm).find(c => c.id === placebo.pbId).replies,0);
});
