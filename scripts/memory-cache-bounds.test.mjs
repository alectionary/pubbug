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
const nextConfig = require("../next.config.ts").default;
const mapSources = require("../src/lib/domain/map-sources.ts");
const openCitations = require("../src/lib/open-citations.ts");
const paperFetch = require("../src/lib/forensics/paper-fetch.ts");
const publicationMap = require("../src/lib/publication-map.ts");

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

test("next.config.ts caps Next.js incremental memory cache well below 50 MiB default", () => {
  assert.equal(typeof nextConfig.cacheMaxMemorySize, "number");
  assert.ok(nextConfig.cacheMaxMemorySize > 0);
  assert.ok(nextConfig.cacheMaxMemorySize <= 8 * 1024 * 1024);
});

test("map-sources fetches use cache no-store, share process-wide bounded caches, and cancel failed bodies", async (t) => {
  const live = process.env.PUBBUG_LIVE;
  t.after(() => {
    if (live === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = live;
  });
  process.env.PUBBUG_LIVE = "1";

  const registry = globalThis[Symbol.for("pubbug.processCache.v1")];
  assert.ok(registry instanceof Map);
  for (const key of [
    "map-sources:registryCache",
    "map-sources:registryLoads",
    "map-sources:workCache",
    "map-sources:workLoads",
    "map-sources:citingPageCache",
    "map-sources:citingPageLoads",
    "map-sources:europeCache",
    "map-sources:europeLoads",
    "map-sources:citationLists",
    "map-sources:citationLoads",
  ]) {
    assert.ok(registry.has(key), "missing process-cache key: " + key);
    registry.get(key).clear();
  }

  const calls = [];
  let cancelled = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes("api.crossref.org/works/")) {
      return Response.json({
        message: { DOI: "10.1000/cache-test", title: ["Cache Test"] },
      });
    }
    if (String(url).includes("api.openalex.org/works/https://doi.org/")) {
      return Response.json({
        id: "https://openalex.org/W999001",
        doi: "https://doi.org/10.1000/cache-test",
        ids: { pmid: "https://pubmed.ncbi.nlm.nih.gov/999001" },
        title: "Cache Test",
        publication_year: 2025,
      });
    }
    if (String(url).includes("api.openalex.org/works?filter=cites:W999001")) {
      return Response.json({
        meta: { count: 1 },
        results: [
          {
            id: "https://openalex.org/W999002",
            doi: "https://doi.org/10.1000/citer",
            title: "Citer",
            publication_year: 2026,
          },
        ],
      });
    }
    if (String(url).includes("europepmc/webservices/rest/MED/999001/citations")) {
      return Response.json({
        request: { id: "999001", source: "MED", offSet: 0 },
        hitCount: 1,
        citationList: {
          citation: [{ id: "999002", source: "MED", title: "EPMC Citer", pubYear: 2026 }],
        },
      });
    }
    return {
      ok: false,
      status: 503,
      headers: new Headers(),
      body: {
        cancel: async () => {
          cancelled += 1;
        },
      },
    };
  });

  const [cr1, cr2] = await Promise.all([
    mapSources.crossref("10.1000/cache-test"),
    mapSources.crossref("10.1000/cache-test"),
  ]);
  assert.equal(cr1?.DOI, "10.1000/cache-test");
  assert.equal(cr2?.DOI, "10.1000/cache-test");

  const [w1, w2] = await Promise.all([
    mapSources.resolveWork("10.1000/cache-test"),
    mapSources.resolveWork("10.1000/cache-test"),
  ]);
  assert.equal(w1?.id, "https://openalex.org/W999001");
  assert.equal(w2?.id, "https://openalex.org/W999001");

  const [cp1, cp2] = await Promise.all([
    mapSources.citingPage("https://openalex.org/W999001", 1),
    mapSources.citingPage("https://openalex.org/W999001", 1),
  ]);
  assert.equal(cp1?.meta.count, 1);
  assert.equal(cp2?.meta.count, 1);

  const [fb1, fb2] = await Promise.all([
    mapSources.fallbackPage("10.1000/cache-test", "999001", 1),
    mapSources.fallbackPage("10.1000/cache-test", "999001", 1),
  ]);
  assert.equal(fb1?.provider, "Europe PMC");
  assert.equal(fb2?.provider, "Europe PMC");

  assert.equal(calls.length, 4);
  for (const call of calls) {
    assert.equal(call.options?.cache, "no-store", "expected cache no-store for " + call.url);
    assert.equal(call.options?.next, undefined, "expected no next revalidate for " + call.url);
  }

  assert.equal(await mapSources.resolveWork("W123456"), null);
  assert.equal(cancelled, 1);
});

test("open-citations fetches use cache no-store and share bounded per-PMID and DOI caches", async (t) => {
  const live = process.env.PUBBUG_LIVE;
  t.after(() => {
    if (live === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = live;
  });
  process.env.PUBBUG_LIVE = "1";

  const registry = globalThis[Symbol.for("pubbug.processCache.v1")];
  assert.ok(registry instanceof Map);
  assert.ok(registry.has("open-citations:titleCache"));
  assert.ok(registry.has("open-citations:doiPmidCache"));
  registry.get("open-citations:titleCache").clear();
  registry.get("open-citations:doiPmidCache").clear();

  const calls = [];
  let cancelled = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes("DOI")) {
      if (String(url).includes("fail-body")) {
        return {
          ok: false,
          status: 503,
          headers: new Headers(),
          body: {
            cancel: async () => {
              cancelled += 1;
            },
          },
        };
      }
      return Response.json({
        hitCount: 1,
        resultList: { result: [{ id: "777001", source: "MED", doi: "10.1000/epmc-doi" }] },
      });
    }
    return Response.json({
      resultList: {
        result: [
          { id: "777001", source: "MED", title: "Primary Title", journalTitle: "J Test", pubYear: "2025" },
          { id: "777002", source: "MED", title: "Citing Title", journalTitle: "J Cite", pubYear: "2026" },
        ],
      },
    });
  });

  const firstIndex = { pmid: 777001, incoming: { links: [{ pmid: 777002 }] }, outgoing: { links: [] } };
  const primary1 = await openCitations.paperTitles(firstIndex);
  assert.equal(primary1.title, "Primary Title");
  assert.equal(firstIndex.incoming.links[0].title, "Citing Title");

  const secondIndex = { pmid: 777001, incoming: { links: [{ pmid: 777002 }] }, outgoing: { links: [] } };
  const primary2 = await openCitations.paperTitles(secondIndex);
  assert.equal(primary2.title, "Primary Title");
  assert.equal(secondIndex.incoming.links[0].title, "Citing Title");
  assert.equal(calls.length, 1);

  assert.equal(await openCitations.resolveCitationDoi("10.1000/epmc-doi"), 777001);
  assert.equal(await openCitations.resolveCitationDoi("10.1000/epmc-doi"), 777001);
  assert.equal(calls.length, 2);

  assert.equal(await openCitations.resolveCitationDoi("10.1000/fail-body"), 0);
  assert.equal(cancelled, 1);

  for (const call of calls) {
    assert.equal(call.options?.cache, "no-store", "expected cache no-store for " + call.url);
    assert.equal(call.options?.next, undefined, "expected no next revalidate for " + call.url);
  }
});

test("paper-fetch dossier cache and publication-map graph indexes share process-cache with bounded cap", () => {
  assert.ok(paperFetch.DOSSIER_CACHE_MAX <= 250);
  const registry = globalThis[Symbol.for("pubbug.processCache.v1")];
  assert.ok(registry instanceof Map);
  assert.ok(registry.has("paper-fetch:dossierCache"));
  assert.ok(registry.has("paper-fetch:dossierInFlight"));
  assert.ok(typeof publicationMap.publicationMap === "function");
  assert.ok(registry.has("publication-map:graphIndexes"));
});

test("externalReports index lookup does not pin raw audit-links or aliases in process-cache", () => {
  const registry = globalThis[Symbol.for("pubbug.processCache.v1")];
  assert.ok(registry instanceof Map);
  registry.delete("external-reports:auditLinks");
  registry.delete("external-reports:aliases");
  registry.delete("external-reports:index");

  const hit = externalReports.externalReports("10.1038/s41598-026-56297-9");
  assert.ok(hit);
  assert.ok(registry.has("external-reports:index"));
  assert.equal(registry.has("external-reports:auditLinks"), false);
  assert.equal(registry.has("external-reports:aliases"), false);
});
