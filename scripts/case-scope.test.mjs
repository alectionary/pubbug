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

const store = require("../src/lib/store.ts");
const c = STATIC_CASES.find(row => row.pbId === "PB-007");
const pin = {caseId:c.caseId, claimRevisionHash:c.claimRevisionHash};
const note = (number, fields) => ({number, comment:{doi:c.doi, ...fields}});
const snapshot = {
  queue:[],
  comments:[
    note(6,{replyTo:5}), note(5,{replyTo:1}), note(1,pin),
    note(2,{}), note(3,{...pin,claimRevisionHash:"old"}),
    note(4,{...pin,caseId:"sibling"}), note(7,{...pin,replyTo:1,outcome:"Challenge"})
  ],
  reviews:[
    {...pin,number:8,finding:c.pbId,action:"Verify"},
    {...pin,number:9,finding:c.pbId,action:"Challenge",claimRevisionHash:"old"}
  ]
};

for (const path of ["cases/[id]", "v1/cases/[id]/packet"]) {
  test(path + " shows the current case thread and reviews only", async t => {
    t.mock.method(store,"community",async () => snapshot);
    const route = require("../src/app/api/" + path + "/route.ts");
    const result = await route.GET(null,{params:Promise.resolve({id:c.pbId})});
    const body = await result.json();
    assert.deepEqual(body.comments.map(row => row.number),[1,5,6,7]);
    assert.deepEqual(body.reviews.map(row => row.number),[8]);
  });
}

test("even a pinned reply stays discussion and cannot challenge a case", () => {
  const found = unifiedCases(snapshot).find(row => row.caseId === c.caseId);
  assert.equal(found.challenges,0);
  assert.equal(found.reproductions,1);
  assert.equal(found.commentCount,4);
  assert.deepEqual(buildRecomputeRecordForCase(c,snapshot).mismatch_standing,
    buildRecomputeRecordForCase(c,{...snapshot,comments:[]}).mismatch_standing);
});

test("the queue and next check agree across aliases and revisions", () => {
  const { currentReviewQueue } = require("../src/lib/ledger.ts");
  const { unansweredChecks } = require("../src/lib/checks.ts");
  const count = data => currentReviewQueue(data).find(row => row.id === c.pbId).publishedReviews;
  const available = data => unansweredChecks(data,"").some(row => c.aliases.includes(row.slug ?? row.id));
  const stale = {...snapshot,reviews:[snapshot.reviews[1]]};
  assert.equal(count(stale),0);
  assert.equal(available(stale),true);
  const updated = {...snapshot,reviews:[{...snapshot.reviews[0],finding:c.caseId}]};
  assert.equal(count(updated),1);
  assert.equal(available(updated),false);
  assert.equal(available({...updated,reviews:[{...updated.reviews[0],reviewLabel:"AI reviewed"}]}),true);
});

test("community reports keep nested discussion separate from their assessments", () => {
  const queue = [{number:10,created:1,draft:{doi:c.doi,location:c.location,proof:c.proof}}];
  const data = {queue,comments:[note(12,{replyTo:11}),note(11,{replyTo:10})],reviews:[
    {finding:"C-10",caseId:"C-11",action:"Challenge"},
    {finding:"C-10",caseId:"C-10",action:"Verify"}
  ]};
  const found = unifiedCases(data).find(row => row.caseId === "C-10");
  assert.equal(found.commentCount,2);
  assert.equal(found.status,"reproduced");
  assert.deepEqual(records(data).filter(row => row.key).map(row => row.outcome),["Verify"]);
});
