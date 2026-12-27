import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { require } from "./load-engine.mjs";

const {
  SCAN_SUITE_ORDER,
  SCAN_SUITES,
  isLatestScannerVersion,
  isScanSuiteId,
  versionSpec,
} = require("@/lib/domain/scan-registry");

const {
  batchLookupPaperScans,
  formatScanBadgeSummary,
  getScanIndexStats,
  getScanRuns,
  lookupPaperScans,
  missingSuitesFor,
  searchScanIndex,
} = require("@/lib/scan-index");

function createFixtureDb(filePath) {
  const db = new DatabaseSync(filePath);
  db.exec(`
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE scan_runs (
      run_id TEXT PRIMARY KEY,
      suite_id TEXT NOT NULL,
      scanner_version TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      scanned_at TEXT NOT NULL,
      papers_scanned INTEGER NOT NULL,
      papers_passed INTEGER NOT NULL,
      items_checked INTEGER NOT NULL,
      source_label TEXT NOT NULL,
      digest TEXT NOT NULL
    );
    CREATE TABLE papers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      paper_key TEXT NOT NULL UNIQUE,
      doi TEXT NOT NULL DEFAULT '',
      pmid TEXT NOT NULL DEFAULT '',
      pmcid TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      journal TEXT NOT NULL DEFAULT '',
      year INTEGER NOT NULL DEFAULT 0,
      citations INTEGER NOT NULL DEFAULT 0,
      passed_suites_count INTEGER NOT NULL DEFAULT 0,
      latest_suites_count INTEGER NOT NULL DEFAULT 0,
      outdated_suites_count INTEGER NOT NULL DEFAULT 0,
      total_items_checked INTEGER NOT NULL DEFAULT 0,
      last_scanned_at TEXT NOT NULL DEFAULT '',
      suite_ids TEXT NOT NULL DEFAULT '',
      scans_json TEXT NOT NULL DEFAULT '[]'
    );
    CREATE TABLE paper_scans (
      paper_key TEXT NOT NULL,
      suite_id TEXT NOT NULL,
      scanner_version TEXT NOT NULL,
      is_latest INTEGER NOT NULL DEFAULT 0,
      scanned_at TEXT NOT NULL,
      run_id TEXT NOT NULL,
      code_hash TEXT NOT NULL DEFAULT '',
      items_checked INTEGER NOT NULL DEFAULT 0,
      items_unit TEXT NOT NULL DEFAULT 'items',
      details_json TEXT NOT NULL DEFAULT '{}',
      PRIMARY KEY (paper_key, suite_id)
    );
  `);

  const p1Scans = [
    {
      suiteId: "prng",
      version: "prng-v1.2",
      isLatest: true,
      scannedAt: "2026-12-25",
      runId: "rng-nextmix",
      codeHash: "03dd9b6e4964",
      itemsChecked: 18,
      itemsUnit: "series",
      details: { files: 2, families: 16, seeds: 97 },
    },
    {
      suiteId: "image-forensics",
      version: "image-v2.1",
      isLatest: true,
      scannedAt: "2026-12-25",
      runId: "img-blot-wave3",
      codeHash: "",
      itemsChecked: 6,
      itemsUnit: "figures",
      details: { figures: 6, panels: 42 },
    },
  ];
  const p2Scans = [
    {
      suiteId: "prng",
      version: "prng-v1.0",
      isLatest: false,
      scannedAt: "2026-12-24",
      runId: "rng-citedcpu",
      codeHash: "",
      itemsChecked: 9,
      itemsUnit: "series",
      details: { files: 1, families: 16, seeds: 97 },
    },
  ];

  db.prepare(
    "INSERT INTO papers(paper_key,doi,pmid,pmcid,title,journal,year,citations,passed_suites_count,latest_suites_count,outdated_suites_count,total_items_checked,last_scanned_at,suite_ids,scans_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  ).run(
    "10.1038/s41586-024-00001-x",
    "10.1038/s41586-024-00001-x",
    "39000001",
    "PMC11000001",
    "Mitochondrial dynamics in cardiac tissue repair",
    "Nature",
    2024,
    410,
    2,
    2,
    0,
    24,
    "2026-12-25",
    "image-forensics,prng",
    JSON.stringify(p1Scans),
  );
  db.prepare(
    "INSERT INTO papers(paper_key,doi,pmid,pmcid,title,journal,year,citations,passed_suites_count,latest_suites_count,outdated_suites_count,total_items_checked,last_scanned_at,suite_ids,scans_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  ).run(
    "10.1016/j.cell.2021.04.048",
    "10.1016/j.cell.2021.04.048",
    "34000002",
    "PMC8238499",
    "Chromatin accessibility across immune lineages",
    "Cell",
    2021,
    920,
    1,
    0,
    1,
    9,
    "2026-12-24",
    "prng",
    JSON.stringify(p2Scans),
  );

  for (const [key, scans] of [
    ["10.1038/s41586-024-00001-x", p1Scans],
    ["10.1016/j.cell.2021.04.048", p2Scans],
  ]) {
    for (const sc of scans) {
      db.prepare(
        "INSERT INTO paper_scans VALUES(?,?,?,?,?,?,?,?,?,?)",
      ).run(
        key,
        sc.suiteId,
        sc.version,
        sc.isLatest ? 1 : 0,
        sc.scannedAt,
        sc.runId,
        sc.codeHash,
        sc.itemsChecked,
        sc.itemsUnit,
        JSON.stringify(sc.details),
      );
    }
  }

  db.prepare("INSERT INTO scan_runs VALUES(?,?,?,?,?,?,?,?,?,?)").run(
    "rng-nextmix",
    "prng",
    "prng-v1.2",
    "03dd9b6e4964",
    "2026-12-25",
    6656,
    4100,
    82000,
    "Mixed OA workbook PRNG sweep",
    "abcdef1234567890",
  );
  db.prepare("INSERT INTO meta VALUES('stats', ?)").run(
    JSON.stringify({
      totalPapers: 2,
      totalSuitePasses: 3,
      multiSuitePapers: 1,
      allLatestPapers: 1,
      outdatedPapers: 1,
      totalRuns: 1,
      totalPapersScannedAcrossRuns: 6656,
      builtAt: "2026-12-25T22:00:00Z",
      bySuite: {
        prng: { passedCount: 2, latestCount: 1, outdatedCount: 1, itemsChecked: 27, runsCount: 1 },
        "image-forensics": { passedCount: 1, latestCount: 1, outdatedCount: 0, itemsChecked: 6, runsCount: 1 },
        "stat-consistency": { passedCount: 0, latestCount: 0, outdatedCount: 0, itemsChecked: 0, runsCount: 0 },
        "source-data": { passedCount: 0, latestCount: 0, outdatedCount: 0, itemsChecked: 0, runsCount: 0 },
        "pdf-forensics": { passedCount: 0, latestCount: 0, outdatedCount: 0, itemsChecked: 0, runsCount: 0 },
        "abstract-math": { passedCount: 0, latestCount: 0, outdatedCount: 0, itemsChecked: 0, runsCount: 0 },
      },
    }),
  );

  db.exec(`
    CREATE INDEX idx_papers_doi ON papers(doi) WHERE doi != '';
    CREATE INDEX idx_papers_pmid ON papers(pmid) WHERE pmid != '';
    CREATE INDEX idx_papers_pmcid ON papers(pmcid) WHERE pmcid != '';
    CREATE VIRTUAL TABLE papers_fts USING fts5(
      title, journal, doi, pmid, pmcid,
      content='papers', content_rowid='id',
      tokenize='unicode61 remove_diacritics 2'
    );
    INSERT INTO papers_fts(papers_fts) VALUES('rebuild');
  `);
  db.close();
}

test("scanner registry declares coherent suites and latest versions", () => {
  assert.equal(SCAN_SUITE_ORDER.length, 6);
  for (const id of SCAN_SUITE_ORDER) {
    assert.ok(isScanSuiteId(id));
    const spec = SCAN_SUITES[id];
    assert.ok(spec.versions.length >= 1);
    assert.ok(isLatestScannerVersion(id, spec.latestVersion));
    assert.equal(versionSpec(id, spec.latestVersion)?.latest, true);
  }
  assert.equal(isScanSuiteId("unknown"), false);
  assert.equal(isLatestScannerVersion("prng", "prng-v1.0"), false);
});

test("bundled fallback works when scans.sqlite is absent", () => {
  const prev = process.env.PUBBUG_SCANS_DB;
  process.env.PUBBUG_SCANS_DB = "";
  try {
    const stats = getScanIndexStats();
    assert.equal(stats.source, "bundled");
    assert.ok(stats.totalPapers > 4000);
    const hit = lookupPaperScans("10.1136/bmj.d7894");
    assert.ok(hit);
    assert.ok(hit.passedSuitesCount >= 1);
    const res = searchScanIndex({ q: "prostate biopsy", limit: 10 });
    assert.ok(res.total >= 1);
    assert.ok(res.papers.some((p) => p.doi === "10.1136/bmj.d7894"));
  } finally {
    if (prev === undefined) delete process.env.PUBBUG_SCANS_DB;
    else process.env.PUBBUG_SCANS_DB = prev;
  }
});

test("single and batch paper identifiers use all three partial indexes, including misses", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pubbug-scan-plans-"));
  const dbPath = join(dir, "scans.sqlite");
  const prev = process.env.PUBBUG_SCANS_DB;
  t.after(() => {
    if (prev === undefined) delete process.env.PUBBUG_SCANS_DB;
    else process.env.PUBBUG_SCANS_DB = prev;
    rmSync(dir, { recursive: true, force: true });
  });
  createFixtureDb(dbPath);
  const db = new DatabaseSync(dbPath);
  db.exec("INSERT INTO papers(paper_key) VALUES('unknown-identifiers')");
  t.after(() => db.close());
  process.env.PUBBUG_SCANS_DB = dbPath;
  const prepare = t.mock.method(DatabaseSync.prototype, "prepare");
  const ids = [
    "10.1038/s41586-024-00001-x", "10.9999/missing", "PMC8238499",
    "PMC99999887", "PMID:39000001", "PMID:99999887",
  ];
  const hits = batchLookupPaperScans(ids.map((raw) => ({ key: raw, raw })));
  assert.equal(hits.size, 3);
  for (const id of ids) assert.deepEqual(hits.get(id) ?? null, lookupPaperScans(id), id);
  const queries = prepare.mock.calls.map((call) => call.arguments[0]).filter((sql) => /FROM papers WHERE/i.test(sql));
  prepare.mock.restore();
  const plans = queries.map((sql) => {
    const params = Array(sql.split("?").length - 1).fill("unmatched");
    const plan = db.prepare("EXPLAIN QUERY PLAN " + sql).all(...params);
    return plan.map((row) => row.detail).join(" ");
  });
  assert.deepEqual(
    plans.map((detail) => /SEARCH papers USING (?:COVERING )?INDEX idx_papers_(\w+)/.exec(detail)?.[1] ?? detail).toSorted(),
    ["doi", "doi", "pmcid", "pmcid", "pmid", "pmid"],
  );
  assert.equal(lookupPaperScans("PMID:"), null);
});

test("SQLite scan index supports fast lookup, FTS5 search, suite/currency filters, and badge summaries", () => {
  const dir = mkdtempSync(join(tmpdir(), "pubbug-scans-test-"));
  const dbPath = join(dir, "scans.sqlite");
  createFixtureDb(dbPath);
  const prev = process.env.PUBBUG_SCANS_DB;
  process.env.PUBBUG_SCANS_DB = dbPath;
  try {
    const stats = getScanIndexStats();
    assert.equal(stats.source, "sqlite");
    assert.equal(stats.totalPapers, 2);
    assert.equal(stats.multiSuitePapers, 1);

    const byDoi = lookupPaperScans("https://doi.org/10.1038/S41586-024-00001-X");
    assert.ok(byDoi);
    assert.equal(byDoi.pmcid, "PMC11000001");
    assert.equal(byDoi.passedSuitesCount, 2);
    assert.equal(byDoi.outdatedSuitesCount, 0);
    assert.equal(formatScanBadgeSummary(byDoi), "2 scans passed · latest");
    assert.equal(missingSuitesFor(byDoi).length, 4);

    const byPmc = lookupPaperScans("PMC8238499");
    assert.ok(byPmc);
    assert.equal(byPmc.doi, "10.1016/j.cell.2021.04.048");
    assert.equal(byPmc.outdatedSuitesCount, 1);
    assert.equal(formatScanBadgeSummary(byPmc), "1 scan passed");

    const byPmid = lookupPaperScans("PMID:39000001");
    assert.equal(byPmid?.doi, byDoi.doi);

    const fts = searchScanIndex({ q: "mitochondrial cardiac" });
    assert.equal(fts.total, 1);
    assert.equal(fts.papers[0]?.doi, "10.1038/s41586-024-00001-x");

    const typo = searchScanIndex({ q: "mitochodnrial 2024 cardiac", suite: "prng" });
    assert.equal(typo.total, 1);
    assert.deepEqual(typo.corrections, ["mitochondrial"]);
    assert.equal(searchScanIndex({ q: "cardiac 2021" }).total, 0);
    assert.equal(searchScanIndex({ q: "cardiac", suite: "image-forensics" }).total, 1);
    assert.equal(searchScanIndex({ q: "PMC11000002" }).total, 0);
    assert.equal(searchScanIndex({ q: "cardiac", suite: "source-data" }).total, 0);

    const latestOnly = searchScanIndex({ suite: "prng", currency: "latest" });
    assert.equal(latestOnly.total, 1);
    assert.equal(latestOnly.papers[0]?.doi, "10.1038/s41586-024-00001-x");

    const outdatedOnly = searchScanIndex({ suite: "prng", currency: "outdated" });
    assert.equal(outdatedOnly.total, 1);
    assert.equal(outdatedOnly.papers[0]?.doi, "10.1016/j.cell.2021.04.048");

    const multiOnly = searchScanIndex({ currency: "multi" });
    assert.equal(multiOnly.total, 1);

    const byCitations = searchScanIndex({ sort: "citations" });
    assert.equal(byCitations.papers[0]?.doi, "10.1016/j.cell.2021.04.048");

    const runs = getScanRuns(10);
    assert.equal(runs.length, 1);
    assert.equal(runs[0]?.runId, "rng-nextmix");
  } finally {
    if (prev === undefined) delete process.env.PUBBUG_SCANS_DB;
    else process.env.PUBBUG_SCANS_DB = prev;
    rmSync(dir, { recursive: true, force: true });
  }
});
