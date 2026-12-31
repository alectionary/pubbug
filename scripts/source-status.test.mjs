import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { NextRequest } = require("next/server");
const sourceStatusRoute = require("../src/app/api/source-status/route.ts");
const {
  BUNSEN_LEDGER_URL,
  MAX_SOURCE_LEDGER_BYTES,
  SOURCE_STATUS_TTL_MS,
  loadBunsenSourceIndex,
  resetSourceStatusCache,
} = require("../src/lib/source-status.ts");
const { STATIC_CASES } = require("../src/lib/ledger.ts");

const sample = STATIC_CASES.find((row) => row.origin === "bunsen" && row.claimRevisionHash);
assert.ok(sample, "expected at least one Bunsen case with claimRevisionHash");
const sibling = STATIC_CASES.find(
  (row) => row.origin === "bunsen" && row.claimRevisionHash && row.caseId !== sample.caseId,
);
assert.ok(sibling, "expected a second Bunsen case with claimRevisionHash");

function makeLedger(overrides = {}) {
  return {
    schema: "bunsen.case.ledger.v1",
    cases: [
      {
        caseId: sample.caseId,
        claimRevisionHash: sample.claimRevisionHash,
        doi: sample.doi,
        status: sample.sourceStatus || sample.baseStatus,
        ...overrides[sample.caseId],
      },
      {
        caseId: sibling.caseId,
        claimRevisionHash: "changed-hash-for-test",
        doi: sibling.doi,
        status: sibling.sourceStatus || sibling.baseStatus,
        ...overrides[sibling.caseId],
      },
    ],
  };
}

test("/api/source-status bypasses Next.js 2MB data cache, deduplicates concurrent reads, and caches within TTL", async (t) => {
  resetSourceStatusCache();
  const prevLive = process.env.PUBBUG_LIVE;
  process.env.PUBBUG_LIVE = "1";
  let calls = 0;
  const seenInits = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, BUNSEN_LEDGER_URL);
    seenInits.push(init);
    calls++;
    await new Promise((r) => setTimeout(r, 15));
    return Response.json(makeLedger());
  });
  try {
    const wave = await Promise.all([
      sourceStatusRoute.GET(new NextRequest(`https://pubbug.org/api/source-status?case=${sample.caseId}`)),
      sourceStatusRoute.GET(new NextRequest(`https://pubbug.org/api/source-status?case=${sibling.caseId}`)),
      sourceStatusRoute.GET(new NextRequest("https://pubbug.org/api/source-status")),
      sourceStatusRoute.GET(new NextRequest(`https://pubbug.org/api/source-status?case=${sample.caseId}`)),
    ]);
    assert.equal(calls, 1);
    assert.equal(seenInits[0]?.cache, "no-store");
    assert.equal(seenInits[0]?.next, undefined);
    const [rSample, rSibling, rAll] = await Promise.all(wave.map((r) => r.json()));
    assert.equal(wave[0].status, 200);
    assert.equal(rSample.changed, false);
    assert.equal(rSibling.changed, true);
    assert.equal(rAll.checked >= 2, true);
    assert.ok(rAll.differences.some((d) => d.id === sibling.caseId));

    const cached = await sourceStatusRoute.GET(
      new NextRequest(`https://pubbug.org/api/source-status?case=${sample.caseId}`),
    );
    assert.equal(cached.status, 200);
    assert.equal(calls, 1);

    let clock = 1000;
    resetSourceStatusCache();
    await loadBunsenSourceIndex(() => clock);
    assert.equal(calls, 2);
    clock += SOURCE_STATUS_TTL_MS - 1;
    await loadBunsenSourceIndex(() => clock);
    assert.equal(calls, 2);
    clock += 2;
    await loadBunsenSourceIndex(() => clock);
    assert.equal(calls, 3);
  } finally {
    resetSourceStatusCache();
    if (prevLive === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = prevLive;
  }
});

test("/api/source-status cancels failed or oversize upstream streams and recovers on retry", async (t) => {
  resetSourceStatusCache();
  const prevLive = process.env.PUBBUG_LIVE;
  process.env.PUBBUG_LIVE = "1";
  let cancelled = 0;
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    if (calls === 1) {
      return new Response(
        new ReadableStream({
          cancel() {
            cancelled++;
          },
        }),
        { status: 503 },
      );
    }
    if (calls === 2) {
      return new Response(
        new ReadableStream({
          cancel() {
            cancelled++;
          },
        }),
        { status: 200, headers: { "content-length": String(MAX_SOURCE_LEDGER_BYTES + 1) } },
      );
    }
    return Response.json(makeLedger());
  });
  try {
    const failed = await sourceStatusRoute.GET(
      new NextRequest(`https://pubbug.org/api/source-status?case=${sample.caseId}`),
    );
    assert.equal(failed.status, 503);
    assert.equal(cancelled, 1);
    const oversize = await sourceStatusRoute.GET(
      new NextRequest(`https://pubbug.org/api/source-status?case=${sample.caseId}`),
    );
    assert.equal(oversize.status, 503);
    assert.equal(cancelled, 2);
    const recovered = await sourceStatusRoute.GET(
      new NextRequest(`https://pubbug.org/api/source-status?case=${sample.caseId}`),
    );
    assert.equal(recovered.status, 200);
    assert.equal((await recovered.json()).changed, false);
    assert.equal(calls, 3);
  } finally {
    resetSourceStatusCache();
    if (prevLive === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = prevLive;
  }
});

test("/api/source-status returns 404 for unknown case and 503 when offline", async () => {
  resetSourceStatusCache();
  const prevLive = process.env.PUBBUG_LIVE;
  process.env.PUBBUG_LIVE = "0";
  try {
    const missing = await sourceStatusRoute.GET(
      new NextRequest("https://pubbug.org/api/source-status?case=NO-SUCH-CASE"),
    );
    assert.equal(missing.status, 404);
    const offline = await sourceStatusRoute.GET(
      new NextRequest(`https://pubbug.org/api/source-status?case=${sample.caseId}`),
    );
    assert.equal(offline.status, 503);
  } finally {
    resetSourceStatusCache();
    if (prevLive === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = prevLive;
  }
});
