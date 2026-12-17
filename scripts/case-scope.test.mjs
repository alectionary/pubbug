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

test("replies follow their parent without counting as reviews or crossing case boundaries", () => {
  const { caseDiscussion } = require("../src/lib/review-scope.ts");
  const c = STATIC_CASES.find(row => row.pbId === "PB-007");
  const sibling = STATIC_CASES.find(row => row.doi === c.doi && row.caseId !== c.caseId);
  const note = (number, fields) => ({number, comment: {doi:c.doi, ...fields}});
  const comments = [
    note(5,{replyTo:4}), note(4,{replyTo:3}),
    note(3,{caseId:c.caseId, claimRevisionHash:c.claimRevisionHash}),
    note(6,{replyTo:3,claimRevisionHash:"old"}), note(7,{replyTo:3,doi:"other"}),
    note(8,{replyTo:3,outcome:"Verify"})
  ];
  assert.deepEqual(caseDiscussion(c,comments).map(row => row.number),[3,4,5]);
  assert.deepEqual(caseDiscussion(sibling,comments),[]);
});
