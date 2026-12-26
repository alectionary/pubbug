import { statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { paperChecks, type CheckedPaper } from "./paper-checks";
import {
  isLatestScannerVersion,
  isScanSuiteId,
  SCAN_SUITE_ORDER,
  SCAN_SUITES,
  type ScanSuiteId,
} from "./domain/scan-registry";
import { searchIdentifier } from "./domain/paper-directory";

export type PaperScanPass = {
  suiteId: ScanSuiteId;
  version: string;
  isLatest: boolean;
  scannedAt: string;
  runId: string;
  codeHash: string;
  itemsChecked: number;
  itemsUnit: string;
  details: Record<string, unknown>;
};

export type ScannedPaperRecord = {
  paperKey: string;
  doi: string;
  pmid: string;
  pmcid: string;
  title: string;
  journal: string;
  year: number;
  citations: number;
  passedSuitesCount: number;
  latestSuitesCount: number;
  outdatedSuitesCount: number;
  totalItemsChecked: number;
  lastScannedAt: string;
  scans: PaperScanPass[];
};

export type SuiteCoverageStats = {
  passedCount: number;
  latestCount: number;
  outdatedCount: number;
  itemsChecked: number;
  runsCount: number;
};

export type ScanIndexStats = {
  source: "sqlite" | "bundled";
  totalPapers: number;
  totalSuitePasses: number;
  multiSuitePapers: number;
  allLatestPapers: number;
  outdatedPapers: number;
  totalRuns: number;
  totalPapersScannedAcrossRuns: number;
  builtAt: string;
  bySuite: Record<ScanSuiteId, SuiteCoverageStats>;
};

export type ScanRunRecord = {
  runId: string;
  suiteId: ScanSuiteId;
  scannerVersion: string;
  codeHash: string;
  scannedAt: string;
  papersScanned: number;
  papersPassed: number;
  itemsChecked: number;
  sourceLabel: string;
  digest: string;
};

export type ScanCurrencyFilter = "all" | "latest" | "outdated" | "multi";
export type ScanSortMode = "checks" | "citations" | "recent" | "year";

export type ScanSearchOptions = {
  q?: string;
  suite?: ScanSuiteId | "";
  currency?: ScanCurrencyFilter;
  sort?: ScanSortMode;
  page?: number;
  limit?: number;
};

export type ScanSearchResult = {
  total: number;
  page: number;
  pages: number;
  limit: number;
  elapsedMs: number;
  papers: ScannedPaperRecord[];
};

const DEFAULT_DB_PATH = "/srv/pubbug-scans/scans.sqlite";

let cachedDb: { path: string; sig: string; db: DatabaseSync } | null = null;
let cachedBundled:
  | {
      papers: ScannedPaperRecord[];
      byId: Map<string, ScannedPaperRecord>;
      stats: ScanIndexStats;
      runs: ScanRunRecord[];
    }
  | null = null;

function resolveDbPath(): string {
  const configured = process.env.PUBBUG_SCANS_DB;
  if (configured !== undefined) return configured.trim();
  return DEFAULT_DB_PATH;
}

function openScanDb(): DatabaseSync | null {
  const dbPath = resolveDbPath();
  if (!dbPath) return null;
  try {
    const st = statSync(dbPath);
    const sig = `${st.ino}:${st.mtimeMs}:${st.size}`;
    if (cachedDb && cachedDb.path === dbPath && cachedDb.sig === sig) {
      return cachedDb.db;
    }
    if (cachedDb) {
      try {
        cachedDb.db.close();
      } catch {}
      cachedDb = null;
    }
    const db = new DatabaseSync(dbPath, { readOnly: true });
    db.exec("PRAGMA busy_timeout=200; PRAGMA query_only=ON;");
    cachedDb = { path: dbPath, sig, db };
    return db;
  } catch {
    if (cachedDb) {
      try {
        cachedDb.db.close();
      } catch {}
      cachedDb = null;
    }
    return null;
  }
}

function emptySuiteStats(): Record<ScanSuiteId, SuiteCoverageStats> {
  return {
    prng: { passedCount: 0, latestCount: 0, outdatedCount: 0, itemsChecked: 0, runsCount: 0 },
    "image-forensics": { passedCount: 0, latestCount: 0, outdatedCount: 0, itemsChecked: 0, runsCount: 0 },
    "stat-consistency": { passedCount: 0, latestCount: 0, outdatedCount: 0, itemsChecked: 0, runsCount: 0 },
    "source-data": { passedCount: 0, latestCount: 0, outdatedCount: 0, itemsChecked: 0, runsCount: 0 },
    "pdf-forensics": { passedCount: 0, latestCount: 0, outdatedCount: 0, itemsChecked: 0, runsCount: 0 },
    "abstract-math": { passedCount: 0, latestCount: 0, outdatedCount: 0, itemsChecked: 0, runsCount: 0 },
  };
}

function bundledFromPaperChecks() {
  if (cachedBundled) return cachedBundled;
  const papers: ScannedPaperRecord[] = [];
  const byId = new Map<string, ScannedPaperRecord>();
  const bySuite = emptySuiteStats();
  let totalSuitePasses = 0;
  let multiSuitePapers = 0;
  let allLatestPapers = 0;
  let outdatedPapers = 0;

  for (const row of paperChecks as CheckedPaper[]) {
    const doi = row.doi ? row.doi.toLowerCase() : "";
    const pmcid = row.pmcid ? row.pmcid.toUpperCase() : "";
    const pmid = row.pmid || "";
    const paperKey = doi || pmcid || (pmid ? "PMID:" + pmid : "");
    if (!paperKey) continue;
    const scans: PaperScanPass[] = [];
    if (row.matches.length > 0) {
      scans.push({
        suiteId: "abstract-math",
        version: "abstract-v1.0",
        isLatest: isLatestScannerVersion("abstract-math", "abstract-v1.0"),
        scannedAt: "2026-12-20",
        runId: "pubbug-abstract-2026-12-20",
        codeHash: row.digest ? row.digest.slice(0, 16) : "",
        itemsChecked: row.matches.length,
        itemsUnit: "calculations",
        details: {
          labels: [...new Set(row.matches.map((m) => m.label))],
          sample: row.matches.slice(0, 3),
          notice: Boolean(row.notice),
        },
      });
    }
    if (row.source === "panel" || row.source === "observatory") {
      const version = row.source === "panel" ? "stats-v1.0" : "stats-v2.0";
      scans.push({
        suiteId: "stat-consistency",
        version,
        isLatest: isLatestScannerVersion("stat-consistency", version),
        scannedAt: row.date || (row.source === "panel" ? "2026-12-15" : "2026-12-18"),
        runId: row.source === "panel" ? "bunsen-panel-2026-12-15" : "bunsen-observatory-2026-12-18",
        codeHash: "",
        itemsChecked: Math.max(1, row.tables),
        itemsUnit: row.tables ? "tables" : "article",
        details: { tables: row.tables, detectors: row.tables ? 7 : 1 },
      });
    }
    if (!scans.length) continue;
    const latestSuitesCount = scans.filter((s) => s.isLatest).length;
    const outdatedSuitesCount = scans.length - latestSuitesCount;
    const lastScannedAt = scans.map((s) => s.scannedAt).toSorted().at(-1) ?? "";
    const record: ScannedPaperRecord = {
      paperKey,
      doi,
      pmid,
      pmcid,
      title: row.title,
      journal: row.journal,
      year: Number.parseInt(row.year, 10) || 0,
      citations: 0,
      passedSuitesCount: scans.length,
      latestSuitesCount,
      outdatedSuitesCount,
      totalItemsChecked: scans.reduce((acc, s) => acc + s.itemsChecked, 0),
      lastScannedAt,
      scans,
    };
    papers.push(record);
    if (doi) byId.set(doi, record);
    if (pmcid) byId.set(pmcid.toLowerCase(), record);
    if (pmid) {
      byId.set("pmid:" + pmid, record);
      byId.set(pmid, record);
    }
    totalSuitePasses += scans.length;
    if (scans.length >= 2) multiSuitePapers++;
    if (outdatedSuitesCount === 0) allLatestPapers++;
    else outdatedPapers++;
    for (const sc of scans) {
      const st = bySuite[sc.suiteId];
      st.passedCount++;
      if (sc.isLatest) st.latestCount++;
      else st.outdatedCount++;
      st.itemsChecked += sc.itemsChecked;
    }
  }

  bySuite["abstract-math"].runsCount = 1;
  bySuite["stat-consistency"].runsCount = 2;
  papers.sort(
    (a, b) =>
      b.passedSuitesCount - a.passedSuitesCount ||
      b.latestSuitesCount - a.latestSuitesCount ||
      b.totalItemsChecked - a.totalItemsChecked ||
      b.year - a.year ||
      a.title.localeCompare(b.title, "en"),
  );

  const runs: ScanRunRecord[] = [
    {
      runId: "pubbug-abstract-2026-12-20",
      suiteId: "abstract-math",
      scannerVersion: "abstract-v1.0",
      codeHash: "",
      scannedAt: "2026-12-20",
      papersScanned: bySuite["abstract-math"].passedCount,
      papersPassed: bySuite["abstract-math"].passedCount,
      itemsChecked: bySuite["abstract-math"].itemsChecked,
      sourceLabel: "PubBug abstract verification",
      digest: "bundled",
    },
    {
      runId: "bunsen-observatory-2026-12-18",
      suiteId: "stat-consistency",
      scannerVersion: "stats-v2.0",
      codeHash: "",
      scannedAt: "2026-12-18",
      papersScanned: bySuite["stat-consistency"].passedCount,
      papersPassed: bySuite["stat-consistency"].passedCount,
      itemsChecked: bySuite["stat-consistency"].itemsChecked,
      sourceLabel: "Bunsen literature observatory",
      digest: "bundled",
    },
  ];

  const stats: ScanIndexStats = {
    source: "bundled",
    totalPapers: papers.length,
    totalSuitePasses,
    multiSuitePapers,
    allLatestPapers,
    outdatedPapers,
    totalRuns: runs.length,
    totalPapersScannedAcrossRuns: papers.length,
    builtAt: "2026-12-20T00:00:00Z",
    bySuite,
  };

  cachedBundled = { papers, byId, stats, runs };
  return cachedBundled;
}

type DbPaperRow = {
  paper_key: string;
  doi: string;
  pmid: string;
  pmcid: string;
  title: string;
  journal: string;
  year: number;
  citations: number;
  passed_suites_count: number;
  latest_suites_count: number;
  outdated_suites_count: number;
  total_items_checked: number;
  last_scanned_at: string;
  scans_json: string;
};

function parsePaperRow(row: DbPaperRow): ScannedPaperRecord {
  let rawScans: PaperScanPass[] = [];
  try {
    const parsed = JSON.parse(row.scans_json) as Array<Partial<PaperScanPass>>;
    rawScans = parsed
      .filter((item): item is Partial<PaperScanPass> & { suiteId: ScanSuiteId } =>
        Boolean(item.suiteId && isScanSuiteId(item.suiteId)),
      )
      .map((item) => {
        const version = String(item.version ?? "");
        return {
          suiteId: item.suiteId,
          version,
          isLatest: isLatestScannerVersion(item.suiteId, version),
          scannedAt: String(item.scannedAt ?? ""),
          runId: String(item.runId ?? ""),
          codeHash: String(item.codeHash ?? ""),
          itemsChecked: Number(item.itemsChecked ?? 0),
          itemsUnit: String(item.itemsUnit ?? "items"),
          details: (item.details && typeof item.details === "object" ? item.details : {}) as Record<
            string,
            unknown
          >,
        };
      });
  } catch {
    rawScans = [];
  }
  const latestSuitesCount = rawScans.filter((s) => s.isLatest).length;
  const outdatedSuitesCount = rawScans.length - latestSuitesCount;
  return {
    paperKey: row.paper_key,
    doi: row.doi,
    pmid: row.pmid,
    pmcid: row.pmcid,
    title: row.title,
    journal: row.journal,
    year: row.year,
    citations: row.citations,
    passedSuitesCount: rawScans.length || row.passed_suites_count,
    latestSuitesCount,
    outdatedSuitesCount,
    totalItemsChecked: row.total_items_checked,
    lastScannedAt: row.last_scanned_at,
    scans: rawScans,
  };
}

function normalizeLookupTokens(raw: string, aliases?: { doi?: string | null; pmid?: string | null; pmcid?: string | null }) {
  const dois = new Set<string>();
  const pmids = new Set<string>();
  const pmcids = new Set<string>();

  const ingest = (val?: string | null) => {
    if (!val) return;
    const trimmed = val.trim();
    if (!trimmed) return;
    const parsed = searchIdentifier(trimmed) || trimmed;
    const lower = parsed.toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//, "");
    if (lower.startsWith("10.")) dois.add(lower);
    else if (lower.startsWith("pmid:")) pmids.add(lower.slice(5));
    else if (/^\d{5,9}$/.test(lower)) pmids.add(lower);
    else if (/^pmc\d{4,10}$/i.test(lower)) pmcids.add(lower.toUpperCase());
  };

  ingest(raw);
  if (aliases?.doi) ingest(aliases.doi);
  if (aliases?.pmid) ingest("PMID:" + aliases.pmid.replace(/^pmid:/i, ""));
  if (aliases?.pmcid) ingest(aliases.pmcid);

  return {
    dois: [...dois],
    pmids: [...pmids],
    pmcids: [...pmcids],
  };
}

export function getScanIndexStats(): ScanIndexStats {
  const db = openScanDb();
  if (!db) return bundledFromPaperChecks().stats;
  try {
    const row = db.prepare("SELECT value FROM meta WHERE key = 'stats'").get() as
      | { value?: string }
      | undefined;
    if (row?.value) {
      const parsed = JSON.parse(row.value) as Omit<ScanIndexStats, "source">;
      const bySuite = emptySuiteStats();
      for (const sid of SCAN_SUITE_ORDER) {
        const entry = parsed.bySuite?.[sid];
        if (entry) bySuite[sid] = entry;
      }
      return {
        ...parsed,
        source: "sqlite",
        bySuite,
      };
    }
  } catch {}
  return bundledFromPaperChecks().stats;
}

export function getScanRuns(limit = 50): ScanRunRecord[] {
  const db = openScanDb();
  if (!db) return bundledFromPaperChecks().runs.slice(0, limit);
  try {
    const rows = db
      .prepare(
        "SELECT run_id, suite_id, scanner_version, code_hash, scanned_at, papers_scanned, papers_passed, items_checked, source_label, digest FROM scan_runs ORDER BY scanned_at DESC, papers_passed DESC LIMIT ?",
      )
      .all(limit) as Array<{
      run_id: string;
      suite_id: string;
      scanner_version: string;
      code_hash: string;
      scanned_at: string;
      papers_scanned: number;
      papers_passed: number;
      items_checked: number;
      source_label: string;
      digest: string;
    }>;
    return rows
      .filter((r) => isScanSuiteId(r.suite_id))
      .map((r) => ({
        runId: r.run_id,
        suiteId: r.suite_id as ScanSuiteId,
        scannerVersion: r.scanner_version,
        codeHash: r.code_hash,
        scannedAt: r.scanned_at,
        papersScanned: r.papers_scanned,
        papersPassed: r.papers_passed,
        itemsChecked: r.items_checked,
        sourceLabel: r.source_label,
        digest: r.digest,
      }));
  } catch {
    return bundledFromPaperChecks().runs.slice(0, limit);
  }
}

export function lookupPaperScans(
  identifier: string,
  aliases?: { doi?: string | null; pmid?: string | null; pmcid?: string | null },
): ScannedPaperRecord | null {
  const tokens = normalizeLookupTokens(identifier, aliases);
  if (!tokens.dois.length && !tokens.pmids.length && !tokens.pmcids.length) return null;

  const db = openScanDb();
  if (!db) {
    const bundled = bundledFromPaperChecks();
    for (const d of tokens.dois) {
      const hit = bundled.byId.get(d);
      if (hit) return hit;
    }
    for (const p of tokens.pmcids) {
      const hit = bundled.byId.get(p.toLowerCase());
      if (hit) return hit;
    }
    for (const m of tokens.pmids) {
      const hit = bundled.byId.get("pmid:" + m) ?? bundled.byId.get(m);
      if (hit) return hit;
    }
    return null;
  }

  try {
    for (const d of tokens.dois) {
      const row = db
        .prepare(
          "SELECT paper_key, doi, pmid, pmcid, title, journal, year, citations, passed_suites_count, latest_suites_count, outdated_suites_count, total_items_checked, last_scanned_at, scans_json FROM papers WHERE doi = ? LIMIT 1",
        )
        .get(d) as DbPaperRow | undefined;
      if (row) return parsePaperRow(row);
    }
    for (const p of tokens.pmcids) {
      const row = db
        .prepare(
          "SELECT paper_key, doi, pmid, pmcid, title, journal, year, citations, passed_suites_count, latest_suites_count, outdated_suites_count, total_items_checked, last_scanned_at, scans_json FROM papers WHERE pmcid = ? LIMIT 1",
        )
        .get(p) as DbPaperRow | undefined;
      if (row) return parsePaperRow(row);
    }
    for (const m of tokens.pmids) {
      const row = db
        .prepare(
          "SELECT paper_key, doi, pmid, pmcid, title, journal, year, citations, passed_suites_count, latest_suites_count, outdated_suites_count, total_items_checked, last_scanned_at, scans_json FROM papers WHERE pmid = ? LIMIT 1",
        )
        .get(m) as DbPaperRow | undefined;
      if (row) return parsePaperRow(row);
    }
  } catch {
    return null;
  }
  return null;
}

export function batchLookupPaperScans(
  items: Array<{ key: string; raw: string; doi?: string | null; pmid?: string | null; pmcid?: string | null }>,
): Map<string, ScannedPaperRecord> {
  const result = new Map<string, ScannedPaperRecord>();
  if (!items.length) return result;
  for (const item of items) {
    const hit = lookupPaperScans(item.raw, {
      doi: item.doi ?? null,
      pmid: item.pmid ?? null,
      pmcid: item.pmcid ?? null,
    });
    if (hit) result.set(item.key, hit);
  }
  return result;
}

function buildFtsQuery(raw: string): string {
  const tokens = raw
    .trim()
    .match(/[\p{L}\p{N}]+/gu)
    ?.filter((t) => t.length >= 2)
    .slice(0, 8);
  if (!tokens || !tokens.length) return "";
  return tokens.map((word) => '"' + word.replaceAll('"', "") + '"*').join(" AND ");
}

function orderByClause(sort: ScanSortMode): string {
  switch (sort) {
    case "citations":
      return "p.citations DESC, p.passed_suites_count DESC, p.year DESC, p.id ASC";
    case "recent":
      return "p.last_scanned_at DESC, p.passed_suites_count DESC, p.citations DESC, p.id ASC";
    case "year":
      return "p.year DESC, p.passed_suites_count DESC, p.citations DESC, p.id ASC";
    case "checks":
      return "p.passed_suites_count DESC, p.latest_suites_count DESC, p.citations DESC, p.year DESC, p.id ASC";
  }
}

export function searchScanIndex(options: ScanSearchOptions = {}): ScanSearchResult {
  const started = performance.now();
  const q = String(options.q ?? "").trim().slice(0, 240);
  const suite = options.suite && isScanSuiteId(options.suite) ? options.suite : "";
  const currency: ScanCurrencyFilter = options.currency ?? "all";
  const sort: ScanSortMode = options.sort ?? "checks";
  const limit = Math.max(1, Math.min(50, Math.floor(options.limit ?? 20)));
  const requestedPage = Math.max(1, Math.floor(options.page ?? 1));

  const directId = q ? searchIdentifier(q) : "";
  const db = openScanDb();

  if (!db) {
    const bundled = bundledFromPaperChecks().papers;
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const filtered = bundled.filter((row) => {
      if (suite && !row.scans.some((s) => s.suiteId === suite)) return false;
      if (currency === "latest" && row.outdatedSuitesCount > 0) return false;
      if (currency === "outdated" && row.outdatedSuitesCount === 0) return false;
      if (currency === "multi" && row.passedSuitesCount < 2) return false;
      if (directId) {
        const norm = directId.toLowerCase();
        return (
          row.doi === norm ||
          row.pmcid.toLowerCase() === norm ||
          ("pmid:" + row.pmid) === norm ||
          row.pmid === norm
        );
      }
      if (!terms.length) return true;
      const hay = `${row.title} ${row.journal} ${row.year} ${row.doi} ${row.pmcid} ${row.pmid}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
    const sorted = [...filtered].toSorted((a, b) => {
      if (sort === "citations") return b.citations - a.citations || b.passedSuitesCount - a.passedSuitesCount;
      if (sort === "recent") return b.lastScannedAt.localeCompare(a.lastScannedAt) || b.passedSuitesCount - a.passedSuitesCount;
      if (sort === "year") return b.year - a.year || b.passedSuitesCount - a.passedSuitesCount;
      return b.passedSuitesCount - a.passedSuitesCount || b.latestSuitesCount - a.latestSuitesCount || b.totalItemsChecked - a.totalItemsChecked;
    });
    const total = sorted.length;
    const pages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(requestedPage, pages);
    const start = (page - 1) * limit;
    return {
      total,
      page,
      pages,
      limit,
      elapsedMs: Math.max(0.1, Number((performance.now() - started).toFixed(1))),
      papers: sorted.slice(start, start + limit),
    };
  }

  try {
    const joins: string[] = [];
    const where: string[] = [];
    const params: Array<string | number> = [];

    if (directId) {
      const tokens = normalizeLookupTokens(directId);
      const idConds: string[] = [];
      for (const d of tokens.dois) {
        idConds.push("p.doi = ?");
        params.push(d);
      }
      for (const p of tokens.pmcids) {
        idConds.push("p.pmcid = ?");
        params.push(p);
      }
      for (const m of tokens.pmids) {
        idConds.push("p.pmid = ?");
        params.push(m);
      }
      if (idConds.length) where.push("(" + idConds.join(" OR ") + ")");
    } else if (q) {
      const fts = buildFtsQuery(q);
      if (!fts) {
        return {
          total: 0,
          page: 1,
          pages: 1,
          limit,
          elapsedMs: Math.max(0.1, Number((performance.now() - started).toFixed(1))),
          papers: [],
        };
      }
      joins.push("JOIN papers_fts ON papers_fts.rowid = p.id");
      where.push("papers_fts MATCH ?");
      params.push(fts);
    }

    if (suite) {
      joins.push("JOIN paper_scans ps ON ps.paper_key = p.paper_key AND ps.suite_id = ?");
      params.push(suite);
      if (currency === "latest") where.push("ps.is_latest = 1");
      else if (currency === "outdated") where.push("ps.is_latest = 0");
      else if (currency === "multi") where.push("p.passed_suites_count >= 2");
    } else {
      if (currency === "latest") where.push("p.outdated_suites_count = 0");
      else if (currency === "outdated") where.push("p.outdated_suites_count > 0");
      else if (currency === "multi") where.push("p.passed_suites_count >= 2");
    }

    const fromClause = "FROM papers p " + joins.join(" ");
    const whereClause = where.length ? "WHERE " + where.join(" AND ") : "";

    let total: number;
    if (!q && !suite && currency === "all") {
      total = getScanIndexStats().totalPapers;
    } else {
      const countRow = db
        .prepare(`SELECT count(*) AS n ${fromClause} ${whereClause}`)
        .get(...params) as { n?: number } | undefined;
      total = Number(countRow?.n ?? 0);
    }

    const pages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(requestedPage, pages);
    const offset = (page - 1) * limit;

    const rows = db
      .prepare(
        `SELECT p.paper_key, p.doi, p.pmid, p.pmcid, p.title, p.journal, p.year, p.citations, p.passed_suites_count, p.latest_suites_count, p.outdated_suites_count, p.total_items_checked, p.last_scanned_at, p.scans_json ${fromClause} ${whereClause} ORDER BY ${orderByClause(sort)} LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset) as DbPaperRow[];

    return {
      total,
      page,
      pages,
      limit,
      elapsedMs: Math.max(0.1, Number((performance.now() - started).toFixed(1))),
      papers: rows.map(parsePaperRow),
    };
  } catch {
    return {
      total: 0,
      page: 1,
      pages: 1,
      limit,
      elapsedMs: Math.max(0.1, Number((performance.now() - started).toFixed(1))),
      papers: [],
    };
  }
}

export function missingSuitesFor(record: ScannedPaperRecord): ScanSuiteId[] {
  const present = new Set(record.scans.map((s) => s.suiteId));
  return SCAN_SUITE_ORDER.filter((id) => !present.has(id));
}

export function formatScanBadgeSummary(record: ScannedPaperRecord): string {
  const n = record.passedSuitesCount;
  const unit = n === 1 ? "scan passed" : "scans passed";
  if (record.outdatedSuitesCount === 0) {
    return `${n} ${unit} · latest`;
  }
  return `${n} ${unit}`;
}

export function suiteLabelWithVersion(pass: PaperScanPass): string {
  const spec = SCAN_SUITES[pass.suiteId];
  return `${spec.shortName} ${pass.version}`;
}
