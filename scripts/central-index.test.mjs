import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { require } from "./load-engine.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { NextRequest } = require("next/server");
const { searchReports } = require("@/lib/report-search");
const { createReportSearch } = require("@/lib/report-engine");
const { reportDirectory } = require("@/lib/external-reports");
const { STATIC_CASES, unifiedCases } = require("@/lib/ledger");
const { batchLookupDois } = require("@/lib/domain/clearinghouse");
const { runCitationIntegrityGate } = require("@/lib/domain/citation-gate");
const { runAntiFalsePositivePreflight } = require("@/lib/forensics/anti-fp");
const {
  AUDIT_FEED_SCHEMA,
  CENTRAL_INDEX_SCHEMA,
  batchLookupCentralIndex,
  formatLookupResultsCsv,
  formatLookupResultsNdjson,
  formatReportItemsCsv,
  formatReportItemsNdjson,
  getCentralIndexQueue,
  getCentralIndexSummary,
  validateAuditFeed,
} = require("@/lib/central-index");
const {
  GET: getReportIndexGzip,
  OPTIONS: optionsReportIndexGzip,
} = require("@/app/report-index/route");
const reportSearchRoute = require("@/app/api/report-search/route");
const v1IndexRoute = require("@/app/api/v1/index/route");
const v1IndexLookupRoute = require("@/app/api/v1/index/lookup/route");
const v1IndexSummaryRoute = require("@/app/api/v1/index/summary/route");
const v1IndexQueueRoute = require("@/app/api/v1/index/queue/route");
const v1IndexValidateFeedRoute = require("@/app/api/v1/index/validate-feed/route");
const mcpRoute = require("@/app/api/mcp/route");
const openapiRoute = require("@/app/openapi.json/route");
const llmsRoute = require("@/app/llms.txt/route");
const { buildA2AAgentCard } = require("@/lib/domain/agent-discovery");
const sitemap = require("@/app/sitemap").default;

test("report-engine supports excludeSource, minSources, unrechecked, journal, bounded limit, and matches /report-index gzip snapshot", async () => {
  const all = searchReports({});
  assert.equal(all.pageSize, 15);
  assert.equal(all.total, reportDirectory.length);

  const excluded = searchReports({ excludeSource: "Audit Science", limit: "25" });
  assert.equal(excluded.filters.excludeSource, "Audit Science");
  assert.equal(excluded.pageSize, 25);
  assert.ok(excluded.total > 0 && excluded.total < all.total);
  for (const item of excluded.items) {
    assert.equal(
      item.links.some((link) => link.source === "Audit Science"),
      false,
      item.id,
    );
  }

  const minThree = searchReports({ minSources: "3", sort: "sources", limit: "40" });
  assert.equal(minThree.filters.minSources, 3);
  assert.ok(minThree.total > 0);
  for (let i = 0; i < minThree.items.length; i += 1) {
    const item = minThree.items[i];
    assert.ok(item.sources >= 3, item.id);
    if (i > 0) {
      assert.ok(minThree.items[i - 1].sources >= item.sources);
    }
  }

  const unrechecked = searchReports({ unrechecked: "1", limit: "20" });
  const rechecked = searchReports({ rechecked: "1" });
  assert.equal(unrechecked.total + rechecked.total, all.total);
  assert.ok(unrechecked.items.every((item) => !item.recheck));
  assert.equal(searchReports({ rechecked: "1", unrechecked: "1" }).total, 0);

  const byJournal = searchReports({ journal: "Nature Communications", limit: "20" });
  assert.ok(byJournal.total > 0);
  assert.ok(
    byJournal.items.every((item) =>
      item.journal.toLowerCase().includes("nature communications"),
    ),
  );

  assert.equal(searchReports({ limit: "500" }).pageSize, 100);
  assert.equal(searchReports({ limit: "1" }).pageSize, 1);
  assert.equal(searchReports({ limit: "0" }).pageSize, 15);
  assert.equal(searchReports({ limit: "-4" }).pageSize, 15);

  const response = getReportIndexGzip();
  assert.equal(response.headers.get("Content-Type"), "application/gzip");
  const bytes = await response.arrayBuffer();
  const snapshot = JSON.parse(gunzipSync(Buffer.from(bytes)).toString("utf8"));
  const local = createReportSearch(snapshot);

  for (const params of [
    { excludeSource: "Audit Science", limit: "20" },
    { minSources: "2", unrechecked: "1", sort: "sources", limit: "30" },
    { minSources: "3", excludeSource: "Promontory Labs", limit: "25" },
    { journal: "Scientific Reports", topic: "numbers", limit: "10" },
    { unrechecked: "1", journal: "Nature", minSources: "2", page: "2", limit: "12" },
    { excludeSource: "Blacklight", rechecked: "1", limit: "100" },
  ]) {
    assert.deepEqual(local(params), searchReports(params), JSON.stringify(params));
  }
});

test("batchLookupCentralIndex normalizes identifiers, joins ledger cases, deduplicates with excludeSource, and marks absent DOIs honestly", () => {
  const indexedDoi = "10.1038/s41467-024-55782-x";
  const dirEntry = reportDirectory.find((p) => p.doi === indexedDoi);
  assert.ok(dirEntry);
  assert.ok(dirEntry.pmid);
  assert.ok(dirEntry.pmcid);

  const ledgerCase = STATIC_CASES.find((c) => c.doi && c.doi.startsWith("10."));
  assert.ok(ledgerCase);
  const novelDoi = "10.9999/pubbug-test-novel-2026";

  const res = batchLookupCentralIndex({
    identifiers: [
      indexedDoi,
      "https://doi.org/" + indexedDoi.toUpperCase() + "?utm=test",
      "PMID:" + dirEntry.pmid,
      dirEntry.pmcid,
      "https://pmc.ncbi.nlm.nih.gov/articles/" + dirEntry.pmcid + "/",
      ledgerCase.doi,
      novelDoi,
    ],
    excludeSource: "Audit Science",
  });

  assert.equal(res.schema, CENTRAL_INDEX_SCHEMA);
  assert.equal(res.excludeSource, "Audit Science");
  assert.equal(res.truncated, false);
  assert.match(res.scopeNote, /not a clean bill of health/i);
  assert.equal(res.queried, 5);

  const byNorm = new Map(res.results.map((r) => [r.normalizedId.toLowerCase(), r]));

  const doiRow = byNorm.get(indexedDoi.toLowerCase());
  assert.ok(doiRow);
  assert.equal(doiRow.indexed, true);
  assert.equal(doiRow.doi, indexedDoi);
  assert.equal(doiRow.pmid, dirEntry.pmid);
  assert.equal(doiRow.pmcid, dirEntry.pmcid);
  assert.ok(doiRow.pubbugRecheck);
  assert.equal(doiRow.alreadyCoveredByExcludedSource, doiRow.sources.includes("Audit Science"));
  assert.deepEqual(
    doiRow.otherSources,
    doiRow.sources.filter((s) => s !== "Audit Science"),
  );
  assert.equal(doiRow.otherSourceCount, doiRow.otherSources.length);

  const pmidRow = byNorm.get("pmid:" + dirEntry.pmid);
  assert.ok(pmidRow);
  assert.equal(pmidRow.indexed, true);
  assert.equal(pmidRow.doi, indexedDoi);

  const pmcRow = byNorm.get(dirEntry.pmcid.toLowerCase());
  assert.ok(pmcRow);
  assert.equal(pmcRow.indexed, true);
  assert.equal(pmcRow.doi, indexedDoi);

  const caseRow = byNorm.get(ledgerCase.doi.toLowerCase());
  assert.ok(caseRow);
  assert.equal(caseRow.statusSummary, "pubbug_case");
  assert.ok(caseRow.pubbugCases.length >= 1);
  assert.ok(
    caseRow.pubbugCases.some((c) => c.caseId === ledgerCase.caseId),
    ledgerCase.caseId,
  );

  const missingRow = byNorm.get(novelDoi.toLowerCase());
  assert.ok(missingRow);
  assert.equal(missingRow.indexed, false);
  assert.equal(missingRow.statusSummary, "not_indexed");
  assert.equal(missingRow.sourceCount, 0);
  assert.equal(missingRow.otherSourceCount, 0);
  assert.equal(missingRow.alreadyCoveredByExcludedSource, false);
  assert.match(missingRow.note, /not a clean bill of health/i);
  assert.ok(res.counts.notIndexed >= 1);
  assert.ok(res.counts.withPubbugCases >= 1);

  const aliasRes = batchLookupCentralIndex({
    identifiers: ["PMID:19654386", "10.2147/OTT.S262661"],
  });
  const aliasByNorm = new Map(
    aliasRes.results.map((r) => [r.normalizedId.toLowerCase(), r]),
  );
  const pmidAlias = aliasByNorm.get("pmid:19654386");
  assert.ok(pmidAlias);
  assert.equal(pmidAlias.indexed, true);
  assert.equal(pmidAlias.doi, "10.1001/jama.2009.1109");
  assert.ok(pmidAlias.sourceCount >= 1);

  const companionRow = aliasByNorm.get("10.2147/ott.s262661");
  assert.ok(companionRow);
  assert.equal(companionRow.doi?.toLowerCase(), "10.2147/ott.s262661");
  assert.ok(companionRow.pubbugCases.some((c) => c.caseId === "BSN-P-0D7628ED"));
  assert.ok(companionRow.paperUrl?.toLowerCase().includes("s262661"));

  const aliasFeed = validateAuditFeed({
    source: "Alias Feed Auditor",
    items: [
      {
        pmid: "19654386",
        url: "https://example.org/alias/1",
        topic: "numbers",
      },
    ],
  });
  assert.equal(aliasFeed.valid, true);
  assert.equal(aliasFeed.summary.overlappingPapersInIndex, 1);
  assert.equal(aliasFeed.summary.newPapersNotInIndex, 0);
});

test("getCentralIndexSummary totals, pairwise overlaps, sources, topics, and years are internally consistent", () => {
  const summary = getCentralIndexSummary();
  assert.equal(summary.schema, CENTRAL_INDEX_SCHEMA);
  assert.equal(summary.totals.papers, reportDirectory.length);
  assert.equal(
    summary.totals.singleSourcePapers + summary.totals.multiSourcePapers,
    summary.totals.papers,
  );
  assert.equal(
    summary.totals.twoSourcePapers +
      summary.totals.threeSourcePapers +
      summary.totals.fourPlusSourcePapers,
    summary.totals.multiSourcePapers,
  );
  assert.equal(
    summary.totals.recheckedPapers + summary.totals.unrecheckedPapers,
    summary.totals.papers,
  );
  assert.equal(summary.sources.length, summary.totals.sources);
  assert.ok(summary.totals.links >= summary.totals.papers);

  for (let i = 0; i < summary.sources.length; i += 1) {
    const src = summary.sources[i];
    assert.match(src.homepage, /^https:\/\//, src.name);
    assert.ok(src.papers > 0, src.name);
    assert.equal(src.uniquePapers + src.sharedPapers, src.papers, src.name);
    assert.ok(src.directoryHref.startsWith("/investigations/rechecks?source="), src.name);
    if (i > 0) {
      assert.ok(summary.sources[i - 1].papers >= src.papers);
    }
  }

  assert.ok(summary.pairwiseOverlaps.length > 0);
  for (let i = 0; i < summary.pairwiseOverlaps.length; i += 1) {
    const pair = summary.pairwiseOverlaps[i];
    assert.ok(pair.sharedPapers > 0);
    assert.ok(pair.jaccardPct >= 0 && pair.jaccardPct <= 100);
    if (i > 0) {
      assert.ok(summary.pairwiseOverlaps[i - 1].sharedPapers >= pair.sharedPapers);
    }
  }

  assert.ok(summary.topics.length > 0);
  assert.equal(summary.years.recent.length, 17);
  assert.equal(summary.years.recent[0].year, 2010);
  assert.equal(summary.years.recent[summary.years.recent.length - 1].year, 2026);
  assert.equal(
    summary.years.peakPapers,
    Math.max(...summary.years.recent.map((y) => y.papers)),
  );
  assert.equal(summary.endpoints.auditorHub, "https://pubbug.org/investigations/auditors");
  assert.equal(summary.endpoints.validateFeedApi, "https://pubbug.org/api/v1/index/validate-feed");
});

test("getCentralIndexQueue returns only un-rechecked papers meeting minSources sorted descending by source count", () => {
  const defaultQueue = getCentralIndexQueue({});
  assert.equal(defaultQueue.schema, CENTRAL_INDEX_SCHEMA);
  assert.equal(defaultQueue.filters.unrechecked, true);
  assert.equal(defaultQueue.filters.minSources, 2);
  assert.ok(defaultQueue.total > 0);
  assert.ok(defaultQueue.items.length > 0);
  for (let i = 0; i < defaultQueue.items.length; i += 1) {
    const item = defaultQueue.items[i];
    assert.equal(Boolean(item.recheck), false, item.id);
    assert.ok(item.sources >= 2, item.id);
    assert.match(item.paperRecordUrl, /^https:\/\/pubbug\.org\/api\/paper-record\//);
    if (i > 0) {
      assert.ok(defaultQueue.items[i - 1].sources >= item.sources);
    }
  }

  const strictQueue = getCentralIndexQueue({
    minSources: "3",
    excludeSource: "Blacklight",
    limit: "10",
  });
  assert.equal(strictQueue.filters.minSources, 3);
  assert.equal(strictQueue.filters.excludeSource, "Blacklight");
  assert.ok(strictQueue.items.length <= 10);
  for (const item of strictQueue.items) {
    assert.equal(Boolean(item.recheck), false, item.id);
    assert.ok(item.sources >= 3, item.id);
    assert.equal(
      item.links.some((link) => link.source === "Blacklight"),
      false,
      item.id,
    );
  }
});

test("validateAuditFeed validates JSON and NDJSON feeds, rejects invalid items, deduplicates links, and benchmarks novelty", () => {
  const indexedDoi = "10.1038/s41467-024-55782-x";
  const novelDoi = "10.9999/pubbug-test-novel-2026";

  const jsonResult = validateAuditFeed({
    schema: AUDIT_FEED_SCHEMA,
    source: "Test AI Auditor",
    homepage: "https://example.org",
    license: "CC0-1.0",
    generated_at: "2026-12-31T00:00:00Z",
    items: [
      {
        doi: indexedDoi,
        url: "https://example.org/reports/1",
        topic: "rng",
        detail: "RNG sequence match in Table S1",
      },
      {
        doi: indexedDoi,
        url: "https://example.org/reports/1",
        topic: "rng",
        detail: "Duplicate link",
      },
      {
        doi: novelDoi,
        url: "https://example.org/reports/2",
        topic: "stat",
        detail: "Percentage mismatch in Table 2",
      },
    ],
  });

  assert.equal(jsonResult.schema, AUDIT_FEED_SCHEMA);
  assert.equal(jsonResult.valid, true);
  assert.equal(jsonResult.issues.length, 0);
  assert.equal(jsonResult.summary.totalItems, 3);
  assert.equal(jsonResult.summary.validItems, 2);
  assert.equal(jsonResult.summary.invalidItems, 0);
  assert.equal(jsonResult.summary.duplicateItems, 1);
  assert.equal(jsonResult.summary.uniquePapers, 2);
  assert.equal(jsonResult.summary.overlappingPapersInIndex, 1);
  assert.equal(jsonResult.summary.newPapersNotInIndex, 1);
  assert.equal(jsonResult.summary.pubbugRecheckedOverlap, 1);
  assert.equal(jsonResult.summary.noveltyPct, 50);
  assert.ok(jsonResult.overlapByExistingSource.length >= 1);

  const ndjsonPayload = [
    JSON.stringify({
      doi: indexedDoi,
      source: "NDJSON Auditor",
      url: "https://example.org/ndjson/1",
      topic: "rng",
    }),
    JSON.stringify({
      doi: novelDoi,
      source: "NDJSON Auditor",
      url: "https://example.org/ndjson/2",
      topic: "images",
    }),
  ].join("\n");
  const ndjsonResult = validateAuditFeed(ndjsonPayload);
  assert.equal(ndjsonResult.valid, true);
  assert.equal(ndjsonResult.summary.validItems, 2);
  assert.equal(ndjsonResult.summary.overlappingPapersInIndex, 1);
  assert.equal(ndjsonResult.summary.newPapersNotInIndex, 1);
  assert.equal(ndjsonResult.summary.noveltyPct, 50);

  const invalidResult = validateAuditFeed({
    source: "Broken Auditor",
    homepage: "http://insecure.example.org",
    items: [
      {
        doi: novelDoi,
        url: "http://insecure.example.org/report/1",
      },
      {
        url: "https://example.org/report/2",
      },
      {
        doi: novelDoi,
        url: "https://example.org/report/3",
        body: "Copied full report prose is forbidden.",
      },
      {
        doi: novelDoi,
        url: "https://example.org/report/4",
        detail: "x".repeat(241),
      },
    ],
  });
  assert.equal(invalidResult.valid, false);
  assert.equal(invalidResult.summary.validItems, 0);
  assert.equal(invalidResult.summary.invalidItems, 4);
  const issueFields = new Set(invalidResult.issues.map((issue) => issue.field));
  assert.ok(issueFields.has("homepage"));
  assert.ok(issueFields.has("url"));
  assert.ok(issueFields.has("identifier"));
  assert.ok(issueFields.has("body"));
  assert.ok(issueFields.has("detail"));
});

test("CSV and NDJSON formatters serialize cleanly and neutralize CSV formula injection", () => {
  const sampleReportItem = {
    id: "10.9999/formula",
    href: "/paper/10.9999%2Fformula#external-reports",
    title: "=SUM(A1), \"quoted\"",
    journal: "+Journal",
    year: 2026,
    authors: "@Author",
    pmid: "",
    pmcid: "",
    recheck: null,
    sources: 1,
    doi: "10.9999/formula",
    links: [
      {
        url: "https://example.org/report/1",
        source: "Test Source",
        detail: "-LeadingDash",
        topic: "numbers",
      },
    ],
    total: 1,
  };

  const reportNdjson = formatReportItemsNdjson([sampleReportItem]);
  const parsedReport = JSON.parse(reportNdjson.trim());
  assert.equal(parsedReport.title, sampleReportItem.title);

  const reportCsv = formatReportItemsCsv([sampleReportItem]);
  const reportLines = reportCsv.trim().split("\n");
  assert.equal(reportLines.length, 2);
  assert.match(reportLines[0], /^id,doi,pmid,pmcid,title,journal,year,authors/);
  assert.ok(reportLines[1].includes("\"'=SUM(A1), \"\"quoted\"\"\""));
  assert.ok(reportLines[1].includes("'+Journal"));
  assert.ok(reportLines[1].includes("'@Author"));

  const lookupSample = batchLookupCentralIndex({
    identifiers: ["10.1038/s41467-024-55782-x", "10.9999/pubbug-test-novel-2026"],
  }).results;
  const injectedLookup = {
    ...lookupSample[1],
    title: "=HYPERLINK(\"https://evil.example\")",
    note: "@formula",
  };
  const lookupNdjson = formatLookupResultsNdjson([lookupSample[0], injectedLookup]);
  assert.equal(lookupNdjson.trim().split("\n").length, 2);

  const lookupCsv = formatLookupResultsCsv([lookupSample[0], injectedLookup]);
  const lookupLines = lookupCsv.trim().split("\n");
  assert.equal(lookupLines.length, 3);
  assert.match(lookupLines[0], /^query,normalized_id,indexed,status_summary/);
  assert.ok(lookupLines[2].includes("'=HYPERLINK("));
  assert.ok(lookupLines[2].includes("'@formula"));
});

test("OpenAPI, llms.txt, A2A agent card, and sitemap advertise the central audit index", async () => {
  const spec = await openapiRoute.GET().json();
  assert.equal(spec.openapi, "3.1.0");
  for (const routePath of [
    "/api/v1/index",
    "/api/v1/index/lookup",
    "/api/v1/index/summary",
    "/api/v1/index/queue",
    "/api/v1/index/validate-feed",
    "/api/report-search",
    "/report-index",
  ]) {
    assert.ok(spec.paths[routePath], "missing OpenAPI path " + routePath);
  }
  assert.ok(spec.paths["/api/v1/index"].get);
  const indexParams = new Set(
    spec.paths["/api/v1/index"].get.parameters.map((p) => p.name),
  );
  for (const param of [
    "q",
    "source",
    "excludeSource",
    "topic",
    "period",
    "journal",
    "minSources",
    "multiple",
    "rechecked",
    "unrechecked",
    "sort",
    "page",
    "limit",
    "format",
  ]) {
    assert.ok(indexParams.has(param), "missing /api/v1/index param " + param);
  }
  assert.ok(spec.paths["/api/v1/index/lookup"].get);
  assert.ok(spec.paths["/api/v1/index/lookup"].post);
  assert.ok(spec.paths["/api/v1/index/validate-feed"].post);

  const llmsText = await llmsRoute.GET().text();
  for (const snippet of [
    "Central Audit Index for AI Auditors",
    "https://pubbug.org/investigations/auditors",
    "https://pubbug.org/api/v1/index",
    "https://pubbug.org/api/v1/index/lookup",
    "https://pubbug.org/api/v1/index/queue",
    "https://pubbug.org/api/v1/index/summary",
    "https://pubbug.org/api/v1/index/validate-feed",
    "https://pubbug.org/report-index",
    "search_audit_index",
    "audit_index_lookup",
    "audit_index_summary",
    "validate_audit_feed",
    "pubbug://central-index",
    "node bin/pubbug.mjs index search|lookup|summary|queue|validate-feed",
  ]) {
    assert.ok(llmsText.includes(snippet), "llms.txt missing " + snippet);
  }

  const card = buildA2AAgentCard();
  assert.equal(
    card.interfaces.guides.centralIndex,
    "https://pubbug.org/investigations/auditors",
  );
  const skill = card.skills.find((item) => item.id === "central-audit-index");
  assert.ok(skill);
  assert.equal(skill.mcpTool, "audit_index_lookup");
  assert.equal(skill.httpEndpoint, "https://pubbug.org/api/v1/index/lookup");
  assert.deepEqual(skill.tags, [
    "central-index",
    "deduplication",
    "ai-auditors",
    "batch-lookup",
    "feed-validation",
  ]);

  const prevUrl = process.env.PUBBUG_STORE_URL;
  delete process.env.PUBBUG_STORE_URL;
  try {
    const entries = await sitemap();
    assert.ok(
      entries.some((entry) => entry.url === "https://pubbug.org/investigations/auditors"),
      "sitemap missing /investigations/auditors",
    );
  } finally {
    if (prevUrl !== undefined) process.env.PUBBUG_STORE_URL = prevUrl;
  }
});

test("REST v1 central index routes, CORS, exports, clearinghouse and citation gate enrichment work end to end", async () => {
  const indexedDoi = "10.1038/s41467-024-55782-x";
  const novelDoi = "10.9999/pubbug-test-novel-2026";

  const idxRes = v1IndexRoute.GET(
    new NextRequest(
      "https://pubbug.org/api/v1/index?excludeSource=Audit+Science&minSources=2&limit=5",
    ),
  );
  assert.equal(idxRes.status, 200);
  assert.equal(idxRes.headers.get("Access-Control-Allow-Origin"), "*");
  assert.ok(Number(idxRes.headers.get("X-Total-Count")) > 0);
  const idxJson = await idxRes.json();
  assert.equal(idxJson.schema, CENTRAL_INDEX_SCHEMA);
  assert.equal(idxJson.items.length, 5);
  assert.ok(idxJson.items.every((item) => item.sources >= 2));

  const idxCsv = v1IndexRoute.GET(
    new NextRequest("https://pubbug.org/api/v1/index?q=PMC11718251&format=csv"),
  );
  assert.match(idxCsv.headers.get("Content-Type") || "", /text\/csv/);
  assert.match(await idxCsv.text(), /10\.1038\/s41467-024-55782-x/);

  const lookupGet = await v1IndexLookupRoute.GET(
    new NextRequest(
      `https://pubbug.org/api/v1/index/lookup?ids=${encodeURIComponent(indexedDoi)},${encodeURIComponent(novelDoi)}&excludeSource=Audit+Science`,
    ),
  );
  assert.equal(lookupGet.status, 200);
  assert.equal(lookupGet.headers.get("Access-Control-Allow-Origin"), "*");
  const lookupJson = await lookupGet.json();
  assert.equal(lookupJson.queried, 2);
  assert.equal(lookupJson.counts.indexedInCentralIndex, 1);

  const lookupPost = await v1IndexLookupRoute.POST(
    new NextRequest("https://pubbug.org/api/v1/index/lookup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        identifiers: [indexedDoi, novelDoi],
        excludeSource: "Blacklight",
        format: "ndjson",
      }),
    }),
  );
  assert.equal(lookupPost.status, 200);
  assert.match(lookupPost.headers.get("Content-Type") || "", /application\/x-ndjson/);
  assert.equal((await lookupPost.text()).trim().split("\n").length, 2);

  const summaryRes = v1IndexSummaryRoute.GET();
  assert.equal(summaryRes.status, 200);
  assert.equal(summaryRes.headers.get("Access-Control-Allow-Origin"), "*");
  const summaryJson = await summaryRes.json();
  assert.equal(summaryJson.totals.papers, reportDirectory.length);

  const queueRes = await v1IndexQueueRoute.GET(
    new NextRequest("https://pubbug.org/api/v1/index/queue?minSources=3&limit=5"),
  );
  assert.equal(queueRes.status, 200);
  const queueJson = await queueRes.json();
  assert.ok(queueJson.items.length > 0);
  assert.ok(queueJson.items.every((item) => !item.recheck && item.sources >= 3));

  const feedRes = await v1IndexValidateFeedRoute.POST(
    new NextRequest("https://pubbug.org/api/v1/index/validate-feed", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        source: "Route Feed Test",
        items: [
          { doi: indexedDoi, url: "https://example.org/r/1", topic: "rng" },
          { doi: novelDoi, url: "https://example.org/r/2", topic: "numbers" },
        ],
      }),
    }),
  );
  assert.equal(feedRes.status, 200);
  const feedJson = await feedRes.json();
  assert.equal(feedJson.valid, true);
  assert.equal(feedJson.summary.noveltyPct, 50);

  const reportSearchCsv = reportSearchRoute.GET(
    new NextRequest("https://pubbug.org/api/report-search?q=PMC11718251&format=csv"),
  );
  assert.equal(reportSearchCsv.headers.get("Access-Control-Allow-Origin"), "*");
  assert.match(reportSearchCsv.headers.get("Content-Type") || "", /text\/csv/);

  const gzRes = getReportIndexGzip();
  assert.equal(gzRes.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(optionsReportIndexGzip().status, 204);

  const allCases = unifiedCases(null);
  const ch = batchLookupDois(allCases, [indexedDoi, novelDoi]);
  assert.equal(ch.externalLeadsMatched, 1);
  assert.ok(ch.results[indexedDoi].externalLeads.count >= 3);
  assert.equal(ch.results[novelDoi].externalLeads, null);

  const gate = await runCitationIntegrityGate({
    identifiers: [indexedDoi, novelDoi],
    cases: allCases,
    comm: null,
    live: false,
  });
  assert.equal(gate.summary.external_audit_leads, 1);
  assert.equal(gate.gate_verdict, "CLEAR_OF_KNOWN_RECORDS");
  const woodGate = [...gate.flagged, ...gate.unrecorded].find(
    (item) => item.normalized.toLowerCase() === indexedDoi,
  );
  assert.ok(woodGate?.external_audit_leads);
  assert.match(gate.markdown_brief, /external audit lead/i);
});

async function mcpRpc(method, params) {
  const req = new NextRequest("https://pubbug.org/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const res = await mcpRoute.POST(req);
  assert.equal(res.status, 200);
  return res.json();
}

test("MCP central index tools, resource, paper_record parity, and non-blocking preflight work cleanly", async () => {
  const prevLive = process.env.PUBBUG_LIVE;
  process.env.PUBBUG_LIVE = "0";
  try {
    const toolsResp = await mcpRpc("tools/list", {});
    const toolNames = new Set(toolsResp.result.tools.map((t) => t.name));
    for (const name of [
      "search_audit_index",
      "audit_index_lookup",
      "audit_index_summary",
      "validate_audit_feed",
    ]) {
      assert.ok(toolNames.has(name), "missing MCP tool " + name);
    }

    const resList = await mcpRpc("resources/list", {});
    assert.ok(
      resList.result.resources.some((r) => r.uri === "pubbug://central-index"),
    );

    const resRead = await mcpRpc("resources/read", { uri: "pubbug://central-index" });
    const resSummary = JSON.parse(resRead.result.contents[0].text);
    assert.equal(resSummary.totals.papers, reportDirectory.length);

    const searchCall = await mcpRpc("tools/call", {
      name: "search_audit_index",
      arguments: { excludeSource: "Audit Science", minSources: 2, limit: 3 },
    });
    const searchPayload = JSON.parse(searchCall.result.content[0].text);
    assert.equal(searchPayload.schema, CENTRAL_INDEX_SCHEMA);
    assert.equal(searchPayload.items.length, 3);

    const lookupCall = await mcpRpc("tools/call", {
      name: "audit_index_lookup",
      arguments: {
        identifiers: ["10.1038/s41467-024-55782-x", "10.9999/pubbug-test-novel-2026"],
        excludeSource: "Blacklight",
      },
    });
    const lookupPayload = JSON.parse(lookupCall.result.content[0].text);
    assert.equal(lookupPayload.counts.indexedInCentralIndex, 1);

    const summaryCall = await mcpRpc("tools/call", {
      name: "audit_index_summary",
      arguments: {},
    });
    const summaryPayload = JSON.parse(summaryCall.result.content[0].text);
    assert.equal(summaryPayload.totals.papers, reportDirectory.length);

    const feedCall = await mcpRpc("tools/call", {
      name: "validate_audit_feed",
      arguments: {
        manifest: {
          source: "MCP Feed Test",
          items: [
            {
              doi: "10.1038/s41467-024-55782-x",
              url: "https://example.org/mcp/1",
              topic: "rng",
            },
          ],
        },
      },
    });
    const feedPayload = JSON.parse(feedCall.result.content[0].text);
    assert.equal(feedPayload.valid, true);
    assert.equal(feedPayload.summary.overlappingPapersInIndex, 1);

    const paperRecCall = await mcpRpc("tools/call", {
      name: "paper_record",
      arguments: { id: "10.1038/s41598-026-56297-9", live: false },
    });
    const paperRecPayload = JSON.parse(paperRecCall.result.content[0].text);
    assert.equal(paperRecPayload.record, true);
    assert.equal(paperRecPayload.epistemic_standing, "no_claims_reviewed");
    assert.equal(paperRecPayload.cases.length, 0);
    assert.equal(paperRecPayload.external_reports.links.length, 2);

    const preflight = await runAntiFalsePositivePreflight(
      {
        doi: "10.1038/s41467-024-55782-x",
        lens: "Spreadsheet / Source Data",
        location: "Figure 6 source workbook",
        summary: "Checking prior lead visibility in preflight.",
        competingExplanationsTested: ["Checked +1 row shift control (0 matches)."],
      },
      null,
    );
    const extCheck = preflight.passed.find((c) => c.id === "external_audit_leads");
    assert.ok(extCheck);
    assert.equal(extCheck.outcome, "pass");
    assert.match(extCheck.detail, /Blacklight/);
  } finally {
    if (prevLive === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = prevLive;
  }
});

test("CLI pubbug index subcommands run offline for summary, search, lookup, queue, and validate-feed", () => {
  const env = { ...process.env, PUBBUG_OFFLINE_ONLY: "1" };

  const summaryOut = execFileSync("node", ["bin/pubbug.mjs", "index", "summary"], {
    cwd: ROOT,
    env,
    encoding: "utf8",
  });
  assert.equal(JSON.parse(summaryOut).totals.papers, reportDirectory.length);

  const searchOut = execFileSync(
    "node",
    [
      "bin/pubbug.mjs",
      "index",
      "search",
      "PMC11718251",
      "--format",
      "ndjson",
    ],
    { cwd: ROOT, env, encoding: "utf8" },
  );
  assert.equal(
    JSON.parse(searchOut.trim().split("\n")[0]).doi,
    "10.1038/s41467-024-55782-x",
  );

  const lookupOut = execFileSync(
    "node",
    [
      "bin/pubbug.mjs",
      "index",
      "lookup",
      "10.1038/s41467-024-55782-x",
      "10.9999/pubbug-test-novel-2026",
      "--exclude-source",
      "Audit Science",
    ],
    { cwd: ROOT, env, encoding: "utf8" },
  );
  const lookupParsed = JSON.parse(lookupOut);
  assert.equal(lookupParsed.counts.indexedInCentralIndex, 1);

  const queueOut = execFileSync(
    "node",
    ["bin/pubbug.mjs", "index", "queue", "--min-sources", "3", "--limit", "5"],
    { cwd: ROOT, env, encoding: "utf8" },
  );
  const queueParsed = JSON.parse(queueOut);
  assert.ok(queueParsed.items.length > 0);
  assert.ok(queueParsed.items.every((item) => !item.recheck && item.sources >= 3));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pubbug-feed-cli-"));
  const feedPath = path.join(tmpDir, "feed.ndjson");
  fs.writeFileSync(
    feedPath,
    JSON.stringify({
      doi: "10.1038/s41467-024-55782-x",
      source: "CLI Feed Auditor",
      url: "https://example.org/cli/1",
      topic: "rng",
    }) + "\n",
    "utf8",
  );
  try {
    const feedOut = execFileSync(
      "node",
      ["bin/pubbug.mjs", "index", "validate-feed", feedPath],
      { cwd: ROOT, env, encoding: "utf8" },
    );
    const feedParsed = JSON.parse(feedOut);
    assert.equal(feedParsed.valid, true);
    assert.equal(feedParsed.summary.overlappingPapersInIndex, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
