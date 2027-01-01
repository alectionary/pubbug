import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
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
const literature = require("../src/lib/domain/literature.ts");
const discussionRss = require("../src/lib/domain/discussion-rss.ts");
const authorshipRoute = require("../src/app/api/authorship/route.ts");
const storeMod = require("../src/lib/store.ts");
const reportSearch = require("../src/lib/report-search.ts");
const reportSnapshotMod = require("../src/lib/report-snapshot.ts");
const centralIndex = require("../src/lib/central-index.ts");
const greatAiAudit = require("../src/lib/great-ai-audit.ts");
const sourceStatus = require("../src/lib/source-status.ts");
const homeData = require("../src/lib/home-data.ts");
const checksMod = require("../src/lib/checks.ts");
const missionsServer = require("../src/lib/missions-server.ts");
const sqlitePool = require("../src/lib/sqlite-pool.ts");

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

function walkSourceFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkSourceFiles(full, out);
    else if (/\.(ts|tsx|js|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

test("no server fetch under src/ uses Next.js fetch-cache revalidate or force-cache", () => {
  const offenders = [];
  for (const file of walkSourceFiles("src")) {
    const text = readFileSync(file, "utf8");
    if (/\bnext\s*:\s*\{[^}]*\brevalidate\b/.test(text) || /\bcache\s*:\s*["']force-cache["']/.test(text)) {
      offenders.push(file);
    }
  }
  assert.deepEqual(offenders, []);
});

test("literature fetches use cache no-store, share process-wide bounded cache, dedup in-flight, and cancel failed bodies", async (t) => {
  const originalEnv = process.env;
  process.env = {
    ...originalEnv,
    PUBBUG_LIVE: "1",
    PUBBUG_STORE_KEY: "test-key",
    PUBBUG_LITERATURE_URL: "https://store.pubbug.org/",
  };
  t.after(() => {
    process.env = originalEnv;
  });

  const registry = globalThis[Symbol.for("pubbug.processCache.v1")];
  assert.ok(registry instanceof Map);
  assert.ok(registry.has("literature:scanCache"));
  assert.ok(registry.has("literature:scanLoads"));
  registry.get("literature:scanCache").clear();
  registry.get("literature:scanLoads").clear();

  const calls = [];
  let cancelled = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes("FAIL-CASE")) {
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
      provider: "OpenAlex",
      caseId: "CASE-CACHE-1",
      doi: "10.1000/lit-cache",
      revision: "rev1",
      total: 1,
      indexed: 1,
      checked: 1,
      pending: 0,
      partial: false,
      updated: "2026-12-31T00:00:00+00:00",
      candidates: 0,
      examples: [],
    });
  });

  const c = { caseId: "CASE-CACHE-1", doi: "10.1000/lit-cache", claimRevisionHash: "rev1" };
  const [first, second] = await Promise.all([
    literature.literatureFor(c),
    literature.literatureFor(c),
  ]);
  assert.equal(first?.caseId, "CASE-CACHE-1");
  assert.equal(second?.caseId, "CASE-CACHE-1");
  const third = await literature.literatureFor(c);
  assert.equal(third?.caseId, "CASE-CACHE-1");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options?.cache, "no-store");
  assert.equal(calls[0].options?.next, undefined);

  const failed = await literature.literatureFor({
    caseId: "FAIL-CASE",
    doi: "10.1000/fail",
    claimRevisionHash: "rev1",
  });
  assert.equal(failed, null);
  assert.equal(cancelled, 1);
});

test("discussion-rss publisherFeed uses cache no-store, shares bounded projected cache, and never caches incomplete responses", async (t) => {
  const registry = globalThis[Symbol.for("pubbug.processCache.v1")];
  assert.ok(registry instanceof Map);
  assert.ok(registry.has("discussion-rss:batchCache"));
  assert.ok(registry.has("discussion-rss:batchLoads"));
  registry.get("discussion-rss:batchCache").clear();
  registry.get("discussion-rss:batchLoads").clear();

  const calls = [];
  let failOnce = true;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url: String(url), options });
    if (failOnce) {
      failOnce = false;
      return new Response("busy", { status: 429 });
    }
    return Response.json({
      message: {
        DOI: "10.1000/rss-bound",
        title: ["RSS Bound Paper"],
        "container-title": ["Journal Test"],
        reference: Array.from({ length: 50 }, (_, i) => ({ DOI: "10.1000/ref-" + i })),
        "updated-by": [
          { DOI: "10.1000/rss-notice", label: "Correction", updated: { timestamp: 1707868800000 } },
        ],
      },
    });
  });

  const missed = await discussionRss.publisherFeed(new Set(["10.1000/rss-bound"]), "");
  assert.equal(missed.incomplete, true);
  assert.equal(calls.length, 1);

  const [a, b] = await Promise.all([
    discussionRss.publisherFeed(new Set(["10.1000/rss-bound"]), ""),
    discussionRss.publisherFeed(new Set(["10.1000/rss-bound"]), ""),
  ]);
  assert.equal(a.incomplete, false);
  assert.equal(b.incomplete, false);
  assert.equal(a.items.length, 1);
  assert.equal(calls.length, 2);

  const c = await discussionRss.publisherFeed(new Set(["10.1000/rss-bound"]), "");
  assert.equal(c.incomplete, false);
  assert.equal(calls.length, 2);

  for (const call of calls) {
    assert.equal(call.options?.cache, "no-store");
    assert.equal(call.options?.next, undefined);
  }
  const cachedEntry = [...registry.get("discussion-rss:batchCache").values()][0];
  assert.ok(cachedEntry);
  assert.equal("reference" in cachedEntry.rows[0], false);
});

test("api/authorship uses cache no-store, shares bounded cache, and cancels failed bodies", async (t) => {
  const prevLive = process.env.PUBBUG_LIVE;
  process.env.PUBBUG_LIVE = "1";
  t.after(() => {
    if (prevLive === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = prevLive;
  });

  const registry = globalThis[Symbol.for("pubbug.processCache.v1")];
  assert.ok(registry instanceof Map);
  assert.ok(registry.has("authorship:fetchCache"));
  assert.ok(registry.has("authorship:fetchLoads"));
  registry.get("authorship:fetchCache").clear();
  registry.get("authorship:fetchLoads").clear();

  t.mock.method(storeMod, "community", async () => ({
    comments: [
      {
        number: 99123,
        anonymous: false,
        status: "published",
        comment: {
          authorDeclared: true,
          kind: "author-response",
          doi: "10.1000/auth-cache-test",
          body: "Author ORCID https://orcid.org/0000-0002-1825-0097",
        },
      },
      {
        number: 99124,
        anonymous: false,
        status: "published",
        comment: {
          authorDeclared: true,
          kind: "author-response",
          doi: "10.1000/auth-fail-test",
          body: "Author ORCID https://orcid.org/0000-0002-1825-0097",
        },
      },
    ],
  }));

  const calls = [];
  let cancelled = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes("auth-fail-test")) {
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
    if (String(url).includes("api.crossref.org")) {
      return Response.json({
        message: {
          DOI: "10.1000/auth-cache-test",
          author: [{ ORCID: "https://orcid.org/0000-0002-1825-0097" }],
        },
      });
    }
    return Response.json({
      "researcher-url": [
        { url: { value: "https://pubbug.org/records/99123" } },
      ],
    });
  });

  const [r1, r2] = await Promise.all([
    authorshipRoute.GET(new Request("https://pubbug.org/api/authorship?record=99123")),
    authorshipRoute.GET(new Request("https://pubbug.org/api/authorship?record=99123")),
  ]);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal((await r1.json()).matched, true);
  assert.equal((await r2.json()).matched, true);
  assert.equal(calls.length, 2);

  const r3 = await authorshipRoute.GET(new Request("https://pubbug.org/api/authorship?record=99123"));
  assert.equal(r3.status, 200);
  assert.equal(calls.length, 2);

  for (const call of calls) {
    assert.equal(call.options?.cache, "no-store");
    assert.equal(call.options?.next, undefined);
  }

  const failed = await authorshipRoute.GET(new Request("https://pubbug.org/api/authorship?record=99124"));
  assert.equal(failed.status, 503);
  assert.ok(cancelled >= 1);
});

test("multi-chunk server caches register in process-cache so routes share one in-memory copy", () => {
  const snap1 = reportSnapshotMod.reportSnapshot();
  const snap2 = reportSnapshotMod.reportSnapshot();
  assert.equal(snap1.papers, snap2.papers);

  reportSearch.searchReports({});
  centralIndex.getCentralIndexSummary();
  centralIndex.batchLookupCentralIndex({ identifiers: ["10.1038/s41598-026-56297-9"] });
  greatAiAudit.buildGreatAiAuditData();
  sourceStatus.resetSourceStatusCache();
  homeData.getHomeSnapshotBundle(null);
  checksMod.board(null);
  missionsServer.resetMemoryMissionsForTest();

  const registry = globalThis[Symbol.for("pubbug.processCache.v1")];
  assert.ok(registry instanceof Map);
  for (const key of [
    "report-snapshot:originals",
    "report-snapshot:data",
    "report-search:fn",
    "central-index:snapshotMeta",
    "central-index:summary",
    "great-ai-audit:data",
    "source-status:state",
    "home-data:snapshotBundle",
    "checks:staticIndexes",
    "missions-server:state",
    "run-stream-store:streams",
    "run-stream-store:listeners",
  ]) {
    assert.ok(registry.has(key), "missing shared process-cache key: " + key);
  }
});

test("ops/pubbug-web@.service leaves native and page-cache headroom below MemoryHigh", () => {
  const unit = readFileSync("ops/pubbug-web@.service", "utf8");
  assert.match(unit, /MALLOC_ARENA_MAX=2/);
  const oldSpace = Number(/--max-old-space-size=(\d+)/.exec(unit)?.[1] ?? 0);
  const semiSpace = Number(/--max-semi-space-size=(\d+)/.exec(unit)?.[1] ?? 0);
  const memoryHigh = Number(/MemoryHigh=(\d+)M/.exec(unit)?.[1] ?? 0);
  assert.ok(oldSpace > 0 && memoryHigh > 0);
  assert.ok(
    memoryHigh - oldSpace >= 256,
    `expected at least 256 MiB headroom below MemoryHigh (${memoryHigh}M), got old-space ${oldSpace}M`,
  );
  assert.ok(semiSpace > 0 && semiSpace <= 16, `expected bounded --max-semi-space-size <= 16, got ${semiSpace}`);
});

test("sqlite-pool shares one read-only SQLite handle per database path across modules", () => {
  const dir = mkdtempSync(join(tmpdir(), "pubbug-sqlite-pool-"));
  const dbPath = join(dir, "shared.db");
  try {
    const writer = new DatabaseSync(dbPath);
    writer.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, val TEXT); INSERT INTO items VALUES (1, 'ok');");
    writer.close();

    const first = sqlitePool.getSharedReadOnlyDb(dbPath);
    const second = sqlitePool.getSharedReadOnlyDb(dbPath);
    assert.ok(first);
    assert.equal(first, second);
    const row = sqlitePool.prepareSharedStmt(first, "SELECT val FROM items WHERE id = ?").get(1);
    assert.equal(row?.val, "ok");

    const registry = globalThis[Symbol.for("pubbug.processCache.v1")];
    assert.ok(registry instanceof Map);
    assert.ok(registry.has("sqlite:roPool"));
    sqlitePool.closeSharedReadOnlyDb(dbPath);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
