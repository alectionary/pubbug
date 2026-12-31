import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { NextRequest } = require("next/server");
const { STATIC_CASES, currentReviewQueue } = require("../src/lib/ledger.ts");
const { appliesTo, communityScope, createScopeMatcher } = require("../src/lib/review-scope.ts");
const { records } = require("../src/lib/challenge.ts");
const store = require("../src/lib/store.ts");
const communityRoute = require("../src/app/api/community/route.ts");
const casesRoute = require("../src/app/api/cases/route.ts");

test("createScopeMatcher matches linear appliesTo across findings, pins, comments, and community reports", () => {
  const sample = STATIC_CASES.find((c) => c.pbId && c.claimRevisionHash);
  const sibling = STATIC_CASES.find((c) => c.doi === sample.doi && c.caseId !== sample.caseId);
  const queue = [
    {
      number: 901,
      handle: "tester",
      status: "published",
      created: 1700000000000,
      draft: {
        doi: sample.doi,
        location: "Table 1",
        excerpt: "Excerpt",
        assumption: "Assumption",
        agent: "",
        proof: { method: "grim", inputs: [10], operator: "=", reported: "3.44" },
      },
    },
  ];
  const targets = [...STATIC_CASES, ...queue.map(communityScope)];
  const matcher = createScopeMatcher(targets);
  const entries = [
    { number: 1, created: 100, finding: sample.pbId, caseId: sample.caseId, claimRevisionHash: sample.claimRevisionHash, action: "Verify" },
    { number: 2, created: 101, finding: sample.slug, caseId: sample.caseId, claimRevisionHash: sample.claimRevisionHash, action: "Challenge" },
    { number: 3, created: 102, finding: sample.caseId, caseId: sample.caseId, claimRevisionHash: "stale-hash", action: "Verify" },
    { number: 4, created: 103, finding: "C-901", caseId: "C-901", action: "Verify" },
    { number: 5, created: 104, finding: "C-901", caseId: "C-999", action: "Challenge" },
    { number: 6, created: 105, comment: { doi: sample.doi, caseId: sample.caseId, claimRevisionHash: sample.claimRevisionHash, outcome: "Verify" } },
    { number: 7, created: 106, comment: { doi: "10.9999/wrong", caseId: sample.caseId, claimRevisionHash: sample.claimRevisionHash, outcome: "Verify" } },
    { number: 8, created: 107, comment: { doi: sample.doi, claimRevisionHash: sample.claimRevisionHash } },
    { number: 9, created: 108, comment: { doi: sample.doi } },
    ...(sibling ? [{ number: 10, created: 109, comment: { doi: sibling.doi, caseId: sibling.caseId, claimRevisionHash: sibling.claimRevisionHash } }] : []),
  ];
  for (const entry of entries) {
    assert.equal(matcher.find(entry), targets.find((c) => appliesTo(c, entry)));
  }
});

test("/api/community caches default and inbox snapshots, honors ETag 304, and invalidates on new snapshot", async (t) => {
  const sample = STATIC_CASES.find((c) => c.pbId && c.claimRevisionHash);
  const baseComment = (number, body) => ({
    number,
    handle: "tester",
    status: "published",
    created: 1700000000000 + number,
    publishedAt: 1700000000000 + number,
    comment: {
      doi: sample.doi,
      kind: "statistical",
      location: "Table 1",
      excerpt: "Sample excerpt",
      body,
      agent: "",
      caseId: sample.caseId,
      claimRevisionHash: sample.claimRevisionHash,
      outcome: "Verify",
    },
  });
  const snap1 = {
    queue: [],
    reviews: [],
    comments: [baseComment(1, "first body")],
    people: [],
    editorialCount: 0,
    submissionCount: 1,
    profiles: [],
    pendingCount: 0,
    registrations30d: 1,
    viaInvite30d: 0,
  };
  const snap2 = {
    ...snap1,
    comments: [baseComment(1, "first body"), baseComment(2, "second body")],
    submissionCount: 2,
  };
  let current = snap1;
  t.mock.method(store, "community", async () => current);

  const r1 = await communityRoute.GET(new NextRequest("https://pubbug.org/api/community"));
  assert.equal(r1.status, 200);
  const etag1 = r1.headers.get("etag");
  assert.ok(etag1 && etag1.startsWith('W/"'));
  const d1 = await r1.json();
  assert.equal(d1.comments.length, 1);
  assert.equal(d1.updates.length, 1);
  assert.ok(Array.isArray(d1.curatedUpdates));
  assert.ok(Array.isArray(d1.reviewQueue));
  assert.equal(records(snap1).length, 1);
  assert.ok(currentReviewQueue(snap1).length > 0);

  const r304 = await communityRoute.GET(
    new NextRequest("https://pubbug.org/api/community", { headers: { "if-none-match": etag1 } }),
  );
  assert.equal(r304.status, 304);

  const inbox1 = await communityRoute.GET(new NextRequest("https://pubbug.org/api/community?mode=inbox"));
  assert.equal(inbox1.status, 200);
  const inboxEtag1 = inbox1.headers.get("etag");
  assert.ok(inboxEtag1);
  const inbox304 = await communityRoute.GET(
    new NextRequest("https://pubbug.org/api/community?mode=inbox", { headers: { "if-none-match": inboxEtag1 } }),
  );
  assert.equal(inbox304.status, 304);

  current = snap2;
  const r2 = await communityRoute.GET(
    new NextRequest("https://pubbug.org/api/community", { headers: { "if-none-match": etag1 } }),
  );
  assert.equal(r2.status, 200);
  assert.notEqual(r2.headers.get("etag"), etag1);
  const d2 = await r2.json();
  assert.equal(d2.comments.length, 2);
});

test("/api/cases caches pre-encoded bodies with ETag 304 and invalidates on new snapshot", async (t) => {
  const snap1 = {
    queue: [],
    reviews: [],
    comments: [],
    people: [],
    editorialCount: 0,
    submissionCount: 0,
    profiles: [],
    pendingCount: 0,
    registrations30d: 0,
    viaInvite30d: 0,
  };
  const snap2 = {
    ...snap1,
    queue: [
      {
        number: 777,
        handle: "tester",
        status: "published",
        created: 1700000000000,
        publishedAt: 1700000000000,
        score: 2,
        run: { ok: true },
        draft: {
          doi: "10.1234/cases-cache-test",
          location: "Table 2",
          excerpt: "Mean 3.44, n = 12",
          assumption: "Integer scale",
          agent: "",
          proof: { method: "grim", inputs: [12], operator: "=", reported: "3.44" },
        },
      },
    ],
  };
  let current = snap1;
  t.mock.method(store, "community", async () => current);

  const r1 = await casesRoute.GET(new NextRequest("https://pubbug.org/api/cases"));
  assert.equal(r1.status, 200);
  const etag1 = r1.headers.get("etag");
  assert.ok(etag1 && etag1.startsWith('W/"'));
  const d1 = await r1.json();

  const r304 = await casesRoute.GET(
    new NextRequest("https://pubbug.org/api/cases", { headers: { "if-none-match": etag1 } }),
  );
  assert.equal(r304.status, 304);

  const prior1 = await casesRoute.GET(new NextRequest("https://pubbug.org/api/cases?view=prior"));
  assert.equal(prior1.status, 200);
  const priorEtag1 = prior1.headers.get("etag");
  const prior304 = await casesRoute.GET(
    new NextRequest("https://pubbug.org/api/cases?view=prior", { headers: { "if-none-match": priorEtag1 } }),
  );
  assert.equal(prior304.status, 304);

  current = snap2;
  const r2 = await casesRoute.GET(
    new NextRequest("https://pubbug.org/api/cases", { headers: { "if-none-match": etag1 } }),
  );
  assert.equal(r2.status, 200);
  assert.notEqual(r2.headers.get("etag"), etag1);
  const d2 = await r2.json();
  assert.equal(d2.count, d1.count + 1);
});
