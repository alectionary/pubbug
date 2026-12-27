import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";

const { searchReports } = require("@/lib/report-search");
const { reportDirectory } = require("@/lib/external-reports");

test("paper search accepts pasted identifiers and keeps finding numbers exact", () => {
  const doi = "10.1038/s41467-024-55782-x";
  const { pmid } = reportDirectory.find((p) => p.doi === doi);
  for (const q of [
    doi,
    "DOI: " + doi,
    "https://doi.org/" + doi.toUpperCase() + "?via=test",
    "https://pmc.ncbi.nlm.nih.gov/articles/PMC11718251/",
    "PMID: " + pmid,
    "https://pubmed.ncbi.nlm.nih.gov/" + pmid + "/",
  ]) {
    const results = searchReports({ q });
    assert.equal(results.total, 1, q);
    assert.equal(results.items[0].doi, doi);
  }
  assert.equal(searchReports({ q: doi + "7" }).total, 0);
  assert.equal(
    searchReports({ q: "#12455", source: "Audit Science" }).items[0].doi,
    "10.1038/s41598-026-56297-9",
  );
  assert.ok(
    searchReports({ q: "https://audit.science/finding/4634" }).items.some(
      (p) => p.doi === doi,
    ),
  );
});

test("source, topic and query must match the same report, counts are per paper", () => {
  const q = "10.1038/s41598-026-56297-9";
  const results = searchReports({
    q,
    source: "X discussion",
    multiple: "1",
    rechecked: "1",
  });
  assert.equal(results.total, 1);
  assert.equal(results.counts["Audit Science"], 1);
  assert.equal(results.counts.rng, undefined);
  assert.equal(results.items[0].links.length, 1);
  assert.equal(results.items[0].total, 2);
  assert.equal(
    searchReports({ q, source: "X discussion", topic: "rng" }).total,
    0,
  );
  assert.equal(
    searchReports({ q: "academia_ethic", source: "Audit Science" }).total,
    0,
  );
});

test("free text crosses fields and ranks a reviewed result before incidental mentions", () => {
  const results = searchReports({ q: "framework longitudinal grades" });
  assert.equal(results.items[0].doi, "10.1038/s41598-026-56297-9");
  assert.ok(
    searchReports({ q: "WOOD strength", rechecked: "1" }).items.some(
      (p) => p.doi === "10.1038/s41467-024-55782-x",
    ),
  );
});

test("pagination, sorting and sparse citations remain browsable", () => {
  const all = searchReports({});
  assert.equal(all.total, reportDirectory.length);
  assert.equal(all.counts.rechecked, searchReports({ rechecked: "1" }).total);
  const last = searchReports({ page: "9999999", sort: "newest" });
  assert.equal(last.page, all.pages);
  assert.equal(last.start + last.items.length, all.total);
  const byYear = searchReports({ period: "year-2025" });
  assert.equal(byYear.total, all.counts["year-2025"]);
  assert.ok(byYear.items.every((item) => item.year === 2025));
  const latest = searchReports({ sort: "newest", period: "recent" });
  assert.ok(
    latest.items.every(
      (p, i) => p.year >= 2020 && (!i || p.year <= latest.items[i - 1].year),
    ),
  );
  assert.equal(
    searchReports({ q: ["a", "b"], page: "-1", topic: "constructor" }).total,
    all.total,
  );
});

test("citations can be found by author, journal and title words in any order", () => {
  const match = searchReports({ q: "Shi wood communications Wang" });
  assert.ok(
    match.items.some((item) => item.doi === "10.1038/s41467-024-55782-x"),
  );
});

test("precompressed browser data reproduces server results, order, links and facet counts", async () => {
  const { gunzipSync } = await import("node:zlib");
  const { GET } = require("@/app/report-index/route");
  const { createReportSearch } = require("@/lib/report-engine");
  const response = GET();
  assert.equal(response.headers.get("Content-Type"), "application/gzip");
  const bytes = await response.arrayBuffer();
  const snapshot = JSON.parse(gunzipSync(Buffer.from(bytes)).toString());
  assert.equal(snapshot.version, process.env.PUBBUG_SHA || "dev");
  assert.equal(snapshot.papers.length, reportDirectory.length);
  const local = createReportSearch(snapshot);
  for (const params of [
    { q: "Shi wood communications Wang" },
    { q: "PMC11718251", source: "Audit Science", period: "year-2025" },
    { q: "#12455" },
    { q: "10.1038/s41467-024-55782-x" },
    { page: "2", sort: "title" },
    { rechecked: "1", multiple: "1" },
    { q: "image", topic: "images", sort: "oldest" },
    { q: "zx44893fff" },
  ])
    assert.deepEqual(local(params), searchReports(params));
});
