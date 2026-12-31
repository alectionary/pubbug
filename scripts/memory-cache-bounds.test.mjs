import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const processCache = require("../src/lib/process-cache.ts");
const runStreamStore = require("../src/lib/run-stream-store.ts");
const mirror = require("../src/lib/mirror.ts");
const externalReports = require("../src/lib/external-reports.ts");
const ledger = require("../src/lib/ledger.ts");
const paperChecks = require("../src/lib/paper-checks.ts");
const paperObservations = require("../src/lib/paper-observations.ts");
const workGraph = require("../src/lib/domain/work-graph.ts");

test("process-cache shares singletons across globalThis and bounds LRU maps", () => {
  const key = "test:singleton:" + Math.random().toString(36).slice(2);
  let calls = 0;
  const first = processCache.getProcessSingleton(key, () => ({ id: ++calls }));
  const second = processCache.getProcessSingleton(key, () => ({ id: ++calls }));
  assert.equal(first, second);
  assert.equal(calls, 1);

  const lru = new Map();
  processCache.setBoundedLru(lru, "a", 1, 3);
  processCache.setBoundedLru(lru, "b", 2, 3);
  processCache.setBoundedLru(lru, "c", 3, 3);
  assert.equal(processCache.touchBoundedLru(lru, "a"), 1);
  processCache.setBoundedLru(lru, "d", 4, 3);
  assert.deepEqual([...lru.keys()], ["c", "a", "d"]);
});

test("run-stream-store enforces MAX_RUN_STREAMS and prefers evicting unsubscribed streams", () => {
  const prefix = "cap-test-" + Math.random().toString(36).slice(2) + "-";
  const unsub = runStreamStore.subscribeRunStream(prefix + "0", () => {});
  try {
    for (let i = 0; i < runStreamStore.MAX_RUN_STREAMS + 12; i++) {
      runStreamStore.setRunStream(prefix + i, "payload-" + i);
    }
    assert.equal(runStreamStore.getRunStream(prefix + "0"), "payload-0");
    assert.equal(runStreamStore.getRunStream(prefix + "1"), "");
    assert.equal(
      runStreamStore.getRunStream(prefix + (runStreamStore.MAX_RUN_STREAMS + 11)),
      "payload-" + (runStreamStore.MAX_RUN_STREAMS + 11),
    );
  } finally {
    unsub();
    for (let i = 0; i < runStreamStore.MAX_RUN_STREAMS + 12; i++) {
      runStreamStore.clearRunStream(prefix + i);
    }
  }
});

test("mirror paper cache cap is bounded and shared via process-cache", () => {
  assert.ok(mirror.MAX_PAPER_CACHE <= 64);
  const registry = globalThis[Symbol.for("pubbug.processCache.v1")];
  assert.ok(registry instanceof Map);
  assert.ok(registry.has("mirror:paperCache"));
  assert.ok(registry.has("mirror:autoPaperCache"));
  assert.ok(registry.has("mirror:libraryDb"));
});

test("heavy static loaders register in globalThis process cache to prevent route-chunk duplication", () => {
  externalReports.getAuditLinks();
  externalReports.getReportCitations();
  void ledger.STATIC_CASES.length;
  paperChecks.loadPaperChecks();
  assert.ok(paperObservations.observedPapers.length > 0);
  assert.deepEqual([...paperObservations.observedPapers], paperObservations.observedPapers);
  workGraph.getWorkGraph();

  const registry = globalThis[Symbol.for("pubbug.processCache.v1")];
  assert.ok(registry instanceof Map);
  for (const expectedKey of [
    "external-reports:auditLinks",
    "external-reports:citations",
    "ledger:rawLedger",
    "ledger:staticCases",
    "paper-checks:rows",
    "work-graph:data",
  ]) {
    assert.ok(registry.has(expectedKey), "missing shared cache key: " + expectedKey);
  }
});
