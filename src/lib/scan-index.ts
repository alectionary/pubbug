import { statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { paperChecks, type CheckedPaper } from "./paper-checks";
import { getProcessSlot } from "./process-cache";
import {
  isLatestScannerVersion,
  isScanSuiteId,
  SCAN_SUITE_ORDER,
  SCAN_SUITES,
  type ScanSuiteId,
} from "./domain/scan-registry";
import { alternatives, canCorrect, oneEdit, paperIndex, searchTerms } from "./domain/paper-search";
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
export type ScanSortMode = "relevance" | "checks" | "citations" | "recent" | "year";

export type ScanSearchOptions = {
  q?: string;
  suite?: ScanSuiteId | "";
  currency?: ScanCurrencyFilter;
  sort?: ScanSortMode;
  page?: number;
  limit?: number;
};

export type ScanSearchResult = {
  corrections?: string[];
  total: number;
  page: number;
  pages: number;
  limit: number;
  elapsedMs: number;
  papers: ScannedPaperRecord[];
};

const DEFAULT_DB_PATH = "/srv/pubbug-scans/scans.sqlite";
const STAT_TTL_MS = 2_000;
const BATCH_IN_CHUNK_SIZE = 400;
const PAPER_COLUMNS =
  "paper_key, doi, pmid, pmcid, title, journal, year, citations, passed_suites_count, latest_suites_count, outdated_suites_count, total_items_checked, last_scanned_at, scans_json";

type PreparedStatement = ReturnType<DatabaseSync["prepare"]>;
type PaperIdentifierColumn = "doi" | "pmcid" | "pmid";

type DbStatements = {
  metaStats: PreparedStatement;
  scanRuns: PreparedStatement;
  lookupByDoi: PreparedStatement;
  lookupByPmcid: PreparedStatement;
  lookupByPmid: PreparedStatement;
  ftsExists: PreparedStatement;
  termCandidates: PreparedStatement;
  batchDoi: Map<number, PreparedStatement>;
  batchPmcid: Map<number, PreparedStatement>;
  batchPmid: Map<number, PreparedStatement>;
};

type CachedDbEntry = {
  path: string;
  sig: string;
  checkedAt: number;
  db: DatabaseSync;
  stmts: DbStatements;
  stats?: ScanIndexStats;
};

type BundledScanIndex = {
  papers: ScannedPaperRecord[];
  byId: Map<string, ScannedPaperRecord>;
  stats: ScanIndexStats;
  runs: ScanRunRecord[];
};

const cachedDbSlot = getProcessSlot<CachedDbEntry | null>("scan-index:db");
const cachedBundledSlot = getProcessSlot<BundledScanIndex>("scan-index:bundled");
const bundledSearchSlot = getProcessSlot<ReturnType<typeof paperIndex<ScannedPaperRecord>>>(
  "scan-index:bundledSearch",
);

function resolveDbPath(): string {
  const configured = process.env.PUBBUG_SCANS_DB;
  if (configured !== undefined) return configured.trim();
  return DEFAULT_DB_PATH;
}

function preparePaperLookup(db: DatabaseSync, column: PaperIdentifierColumn, count?: number) {
  const match = count === undefined ? "= ? LIMIT 1" : `IN (${Array(count).fill("?").join(",")})`;
  return db.prepare(`SELECT ${PAPER_COLUMNS} FROM papers WHERE ${column} != '' AND ${column} ${match}`);
}

function createStatements(db: DatabaseSync): DbStatements {
  return {
    metaStats: db.prepare("SELECT value FROM meta WHERE key = 'stats'"),
    scanRuns: db.prepare(
      "SELECT run_id, suite_id, scanner_version, code_hash, scanned_at, papers_scanned, papers_passed, items_checked, source_label, digest FROM scan_runs ORDER BY scanned_at DESC, papers_passed DESC LIMIT ?",
    ),
    lookupByDoi: preparePaperLookup(db, "doi"),
    lookupByPmcid: preparePaperLookup(db, "pmcid"),
    lookupByPmid: preparePaperLookup(db, "pmid"),
    ftsExists: db.prepare("SELECT 1 FROM papers_fts WHERE papers_fts MATCH ? LIMIT 1"),
    termCandidates: db.prepare(`
      SELECT term, sum(doc) AS n FROM temp.search_terms
      WHERE term >= ? AND term < ? AND col IN ('title','journal') AND length(term) BETWEEN ? AND ?
      GROUP BY term ORDER BY n DESC LIMIT 1000
    `),
    batchDoi: new Map(),
    batchPmcid: new Map(),
    batchPmid: new Map(),
  };
}

function getBatchStatement(
  db: DatabaseSync,
  cache: Map<number, PreparedStatement>,
  column: PaperIdentifierColumn,
  count: number,
): PreparedStatement {
  const existing = cache.get(count);
  if (existing) return existing;
  const stmt = preparePaperLookup(db, column, count);
  if (cache.size < 64) cache.set(count, stmt);
  return stmt;
}

function getCachedDbEntry(): CachedDbEntry | null {
  const dbPath = resolveDbPath();
  if (!dbPath) return null;
  const now = Date.now();
  const existing = cachedDbSlot.value;
  if (existing && existing.path === dbPath && now - existing.checkedAt < STAT_TTL_MS) {
    return existing;
  }
  try {
    const st = statSync(dbPath);
    const sig = `${st.ino}:${st.mtimeMs}:${st.size}`;
    if (existing && existing.path === dbPath && existing.sig === sig) {
      existing.checkedAt = now;
      return existing;
    }
    if (existing) {
      try {
        existing.db.close();
      } catch {}
      cachedDbSlot.value = null;
    }
    const db = new DatabaseSync(dbPath, { readOnly: true });
    db.exec("CREATE VIRTUAL TABLE temp.search_terms USING fts5vocab(main, papers_fts, col)");
    db.exec("PRAGMA busy_timeout=200; PRAGMA query_only=ON; PRAGMA cache_size=-1000;");
    const entry: CachedDbEntry = { path: dbPath, sig, checkedAt: now, db, stmts: createStatements(db) };
    cachedDbSlot.value = entry;
    return entry;
  } catch {
    if (cachedDbSlot.value) {
      try {
        cachedDbSlot.value.db.close();
      } catch {}
      cachedDbSlot.value = null;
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
  if (cachedBundledSlot.value) return cachedBundledSlot.value;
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

  cachedBundledSlot.value = { papers, byId, stats, runs };
  return cachedBundledSlot.value;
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
    else if (lower.startsWith("pmid:") && lower.length > 5) pmids.add(lower.slice(5));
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
  const entry = getCachedDbEntry();
  if (!entry) return bundledFromPaperChecks().stats;
  if (entry.stats) return entry.stats;
  try {
    const row = entry.stmts.metaStats.get() as { value?: string } | undefined;
    if (row?.value) {
      const parsed = JSON.parse(row.value) as Omit<ScanIndexStats, "source">;
      const bySuite = emptySuiteStats();
      for (const sid of SCAN_SUITE_ORDER) {
        const stat = parsed.bySuite?.[sid];
        if (stat) bySuite[sid] = stat;
      }
      const stats: ScanIndexStats = {
        ...parsed,
        source: "sqlite",
        bySuite,
      };
      entry.stats = stats;
      return stats;
    }
  } catch {}
  return bundledFromPaperChecks().stats;
}

export function getScanRuns(limit = 50): ScanRunRecord[] {
  const entry = getCachedDbEntry();
  if (!entry) return bundledFromPaperChecks().runs.slice(0, limit);
  try {
    const rows = entry.stmts.scanRuns.all(limit) as Array<{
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

  const entry = getCachedDbEntry();
  if (!entry) {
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
      const row = entry.stmts.lookupByDoi.get(d) as DbPaperRow | undefined;
      if (row) return parsePaperRow(row);
    }
    for (const p of tokens.pmcids) {
      const row = entry.stmts.lookupByPmcid.get(p) as DbPaperRow | undefined;
      if (row) return parsePaperRow(row);
    }
    for (const m of tokens.pmids) {
      const row = entry.stmts.lookupByPmid.get(m) as DbPaperRow | undefined;
      if (row) return parsePaperRow(row);
    }
  } catch {
    return null;
  }
  return null;
}

function queryPaperBatch(
  entry: CachedDbEntry,
  column: PaperIdentifierColumn,
  values: string[],
  parsedByKey: Map<string, ScannedPaperRecord>,
): Map<string, ScannedPaperRecord> {
  const out = new Map<string, ScannedPaperRecord>();
  if (!values.length) return out;
  const cache =
    column === "doi"
      ? entry.stmts.batchDoi
      : column === "pmcid"
        ? entry.stmts.batchPmcid
        : entry.stmts.batchPmid;
  for (let i = 0; i < values.length; i += BATCH_IN_CHUNK_SIZE) {
    const chunk = values.slice(i, i + BATCH_IN_CHUNK_SIZE);
    const stmt = getBatchStatement(entry.db, cache, column, chunk.length);
    const rows = stmt.all(...chunk) as DbPaperRow[];
    for (const row of rows) {
      let record = parsedByKey.get(row.paper_key);
      if (!record) {
        record = parsePaperRow(row);
        parsedByKey.set(row.paper_key, record);
      }
      const field =
        column === "doi"
          ? row.doi.toLowerCase()
          : column === "pmcid"
            ? row.pmcid.toUpperCase()
            : row.pmid;
      if (field && !out.has(field)) out.set(field, record);
    }
  }
  return out;
}

export function batchLookupPaperScans(
  items: Array<{ key: string; raw: string; doi?: string | null; pmid?: string | null; pmcid?: string | null }>,
): Map<string, ScannedPaperRecord> {
  const result = new Map<string, ScannedPaperRecord>();
  if (!items.length) return result;

  const normalized = items.map((item) => ({
    key: item.key,
    tokens: normalizeLookupTokens(item.raw, {
      doi: item.doi ?? null,
      pmid: item.pmid ?? null,
      pmcid: item.pmcid ?? null,
    }),
  }));

  const entry = getCachedDbEntry();
  if (!entry) {
    const bundled = bundledFromPaperChecks();
    for (const item of normalized) {
      let hit: ScannedPaperRecord | undefined;
      for (const d of item.tokens.dois) {
        hit = bundled.byId.get(d);
        if (hit) break;
      }
      if (!hit) {
        for (const p of item.tokens.pmcids) {
          hit = bundled.byId.get(p.toLowerCase());
          if (hit) break;
        }
      }
      if (!hit) {
        for (const m of item.tokens.pmids) {
          hit = bundled.byId.get("pmid:" + m) ?? bundled.byId.get(m);
          if (hit) break;
        }
      }
      if (hit) result.set(item.key, hit);
    }
    return result;
  }

  try {
    const parsedByKey = new Map<string, ScannedPaperRecord>();
    const doiSet = new Set<string>();
    for (const item of normalized) {
      for (const d of item.tokens.dois) doiSet.add(d);
    }
    const byDoi = queryPaperBatch(entry, "doi", [...doiSet], parsedByKey);
    const unresolvedAfterDoi: typeof normalized = [];
    for (const item of normalized) {
      let hit: ScannedPaperRecord | undefined;
      for (const d of item.tokens.dois) {
        hit = byDoi.get(d);
        if (hit) break;
      }
      if (hit) result.set(item.key, hit);
      else unresolvedAfterDoi.push(item);
    }

    if (unresolvedAfterDoi.length) {
      const pmcidSet = new Set<string>();
      for (const item of unresolvedAfterDoi) {
        for (const p of item.tokens.pmcids) pmcidSet.add(p);
      }
      const byPmcid = queryPaperBatch(entry, "pmcid", [...pmcidSet], parsedByKey);
      const unresolvedAfterPmcid: typeof normalized = [];
      for (const item of unresolvedAfterDoi) {
        let hit: ScannedPaperRecord | undefined;
        for (const p of item.tokens.pmcids) {
          hit = byPmcid.get(p);
          if (hit) break;
        }
        if (hit) result.set(item.key, hit);
        else unresolvedAfterPmcid.push(item);
      }

      if (unresolvedAfterPmcid.length) {
        const pmidSet = new Set<string>();
        for (const item of unresolvedAfterPmcid) {
          for (const m of item.tokens.pmids) pmidSet.add(m);
        }
        const byPmid = queryPaperBatch(entry, "pmid", [...pmidSet], parsedByKey);
        for (const item of unresolvedAfterPmcid) {
          let hit: ScannedPaperRecord | undefined;
          for (const m of item.tokens.pmids) {
            hit = byPmid.get(m);
            if (hit) break;
          }
          if (hit) result.set(item.key, hit);
        }
      }
    }
  } catch {
    return result;
  }

  return result;
}

function scanClause(term: string) {
  const prefix = term.length >= 3 && !/\d/.test(term) ? "*" : "";
  return "(" + alternatives(term).map(word => '"' + word + '"' + prefix).join(" OR ") + ")";
}

function correctScanTerms(entry: CachedDbEntry, terms: string[], clauses: string[]) {
  const corrections: string[] = [];
  if (terms.length > 10) return corrections;
  const exists = entry.stmts.ftsExists;
  const lookup = entry.stmts.termCandidates;
  for (const [i, term] of terms.entries()) {
    if (!canCorrect(term) || exists.get(clauses[i] ?? scanClause(term))) continue;
    const prefix = term.slice(0, 2);
    const candidates = lookup.all(prefix, prefix + "{", term.length - 1, term.length + 1);
    const nearby = candidates.map(row => String(row.term)).filter(word => oneEdit(term, word)).slice(0, 4);
    if (!nearby.length) return [];
    corrections.push(...nearby);
    clauses[i] = "(" + nearby.map(word => '"' + word + '"').join(" OR ") + ")";
  }
  return corrections;
}

function orderByClause(sort: ScanSortMode): string {
  switch (sort) {
    case "citations":
      return "p.citations DESC, p.passed_suites_count DESC, p.year DESC, p.id ASC";
    case "recent":
      return "p.last_scanned_at DESC, p.passed_suites_count DESC, p.citations DESC, p.id ASC";
    case "year":
      return "p.year DESC, p.passed_suites_count DESC, p.citations DESC, p.id ASC";
    case "relevance":
    case "checks":
      return "p.passed_suites_count DESC, p.latest_suites_count DESC, p.citations DESC, p.year DESC, p.id ASC";
  }
}

export function searchScanIndex(options: ScanSearchOptions = {}): ScanSearchResult {
  const started = performance.now();
  const q = String(options.q ?? "").trim().slice(0, 240);
  const suite = options.suite && isScanSuiteId(options.suite) ? options.suite : "";
  const currency: ScanCurrencyFilter = options.currency ?? "all";
  const sort: ScanSortMode = options.sort ?? "relevance";
  const limit = Math.max(1, Math.min(50, Math.floor(options.limit ?? 20)));
  const requestedPage = Math.max(1, Math.floor(options.page ?? 1));

  const directId = q ? searchIdentifier(q) : "";
  const dbEntry = getCachedDbEntry();
  const db = dbEntry?.db ?? null;

  if (!db || !dbEntry) {
    const bundled = bundledFromPaperChecks().papers;
    const ranked = q && !directId
      ? (bundledSearchSlot.value ??= paperIndex(bundled, () => ({})))(q)
      : { rows: bundled, corrections: [] };
    const filtered = ranked.rows.filter((row) => {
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
      return true;
    });
    const sorted = sort === "relevance" && q ? filtered : filtered.toSorted((a, b) => {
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
      corrections: ranked.corrections,
      papers: sorted.slice(start, start + limit),
    };
  }

  try {
    const joins: string[] = [];
    const where: string[] = [];
    const params: Array<string | number> = [];
    const words = searchTerms(q);
    const year = words.find(token => /^(?:19|20)\d{2}$/.test(token));
    const terms = words.filter(token => token !== year);
    const clauses = terms.map(scanClause);
    let matchIndex = -1;
    let corrections: string[] = [];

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
      if (year) {
        where.push("p.year = ?");
        params.push(Number(year));
      }
      if (!year && !terms.length) {
        return {
          total: 0,
          page: 1,
          pages: 1,
          limit,
          elapsedMs: Math.max(0.1, Number((performance.now() - started).toFixed(1))),
          papers: [],
        };
      }
      if (terms.length) {
        joins.push("JOIN papers_fts ON papers_fts.rowid = p.id");
        where.push("papers_fts MATCH ?");
        matchIndex = params.length;
        params.push(clauses.join(" AND "));
      }
    }

    if (suite) {
      joins.push("JOIN paper_scans ps ON ps.paper_key = p.paper_key");
      where.push("ps.suite_id = ?");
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

    const textOnly = matchIndex >= 0 && !year && !suite && currency === "all";
    let total: number;
    if (!q && !suite && currency === "all") {
      total = getScanIndexStats().totalPapers;
    } else {
      const count = db.prepare(`SELECT count(*) AS n ${textOnly ? "FROM papers_fts" : fromClause} ${whereClause}`);
      total = Number(count.get(...params)?.n ?? 0);
      if (!total && matchIndex >= 0) {
        corrections = correctScanTerms(dbEntry, terms, clauses);
        if (corrections.length) {
          params[matchIndex] = clauses.join(" AND ");
          total = Number(count.get(...params)?.n ?? 0);
        }
      }
    }

    const order = sort === "relevance" && matchIndex >= 0
      ? "bm25(papers_fts, 8, 3, 0.1, 0.1, 0.1), p.id"
      : orderByClause(sort);
    const pages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(requestedPage, pages);
    const offset = (page - 1) * limit;

    const select = "SELECT p.paper_key, p.doi, p.pmid, p.pmcid, p.title, p.journal, p.year, p.citations, p.passed_suites_count, p.latest_suites_count, p.outdated_suites_count, p.total_items_checked, p.last_scanned_at, p.scans_json";
    const sql = textOnly && sort === "relevance"
      ? `WITH hits AS MATERIALIZED (
           SELECT rowid AS id, bm25(papers_fts, 8, 3, 0.1, 0.1, 0.1) AS score
           FROM papers_fts ${whereClause} ORDER BY score, rowid LIMIT ? OFFSET ?
         ) ${select} FROM hits JOIN papers p ON p.id = hits.id ORDER BY hits.score, p.id`
      : `${select} ${fromClause} ${whereClause} ORDER BY ${order} LIMIT ? OFFSET ?`;
    const rows = db
      .prepare(sql)
      .all(...params, limit, offset) as DbPaperRow[];

    return {
      total,
      page,
      pages,
      limit,
      elapsedMs: Math.max(0.1, Number((performance.now() - started).toFixed(1))),
      corrections: total ? corrections : [],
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
