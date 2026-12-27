import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { community, store } = require("../src/lib/store.ts");
const endpoint = "http://127.0.0.1:3978";
process.env.PUBBUG_STORE_KEY = "isolated-test";
process.env.PUBBUG_STORE_URL = endpoint;
process.env.PUBBUG_LIVE = "0";

test("overlapping readers share only the current public snapshot", async (t) => {
  let reads = 0;
  let writes = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, endpoint);
    if (JSON.parse(init.body).op !== "public") return Response.json(++writes);
    return Response.json({ entries: [], pendingCount: ++reads });
  });
  const snapshots = await Promise.all(Array.from({ length: 32 }, () => community()));
  assert.equal(reads, 1);
  assert.ok(snapshots.every(snapshot => snapshot === snapshots[0]));
  const responses = await Promise.all([store({ op: "save" }), store({ op: "save" })]);
  assert.deepEqual(await Promise.all(responses.map(r => r.json())), [1, 2]);
  assert.equal((await community()).pendingCount, 2);
});

test("a failed wave releases the store body and lets the next read recover", async (t) => {
  let calls = 0;
  let cancelled = 0;
  t.mock.method(globalThis, "fetch", async () => ++calls === 1
    ? new Response(new ReadableStream({ cancel() { cancelled++; } }), { status: 503 })
    : Response.json({ entries: [] }));
  const wave = await Promise.allSettled([community(), community()]);
  assert.deepEqual(wave.map(r => r.status), ["rejected", "rejected"]);
  assert.equal(cancelled, 1);
  assert.equal((await community()).submissionCount, 0);
  assert.equal(calls, 2);
});

test("citation data disappears with its public record and failed responses are closed", async (t) => {
  process.env.PUBBUG_LIVE = "1";
  const doi = "10.1234/fixture-390";
  const draft = {
    doi, location: "Table 1", excerpt: "Mean 3.44, n = 12",
    assumption: "Integer responses", agent: "",
    proof: { method: "grim", inputs: [12], operator: "=", reported: "3.44" },
  };
  let entries = [{ number: 1, handle: "fixture", draft }];
  let queries = 0;
  let cancelled = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url === endpoint) return Response.json({ entries });
    if (++queries === 1) return Response.json({ results: [{ doi, cited_by_count: 7 }] });
    return new Response(new ReadableStream({ cancel() { cancelled++; } }), { status: 429 });
  });
  await community();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await community()).queue[0].draft.meta.citations, 7);
  assert.equal((await community()).queue[0].draft.meta.citations, 7);
  assert.equal(queries, 1);
  entries = [];
  await community();
  entries = [{ number: 2, handle: "fixture", draft }];
  assert.equal((await community()).queue[0].draft.meta?.citations, undefined);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(queries, 2);
  assert.equal(cancelled, 1);
});
