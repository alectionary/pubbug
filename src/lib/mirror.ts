import type { ResolvedPaper } from "./forensics/paper-fetch";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import reviews from "../../data/mirror.json";
import { getProcessMap, getProcessSlot, setBoundedLru, touchBoundedLru } from "./process-cache";
import { SITE_URL } from "./seo";

type Section = { id: string; title: string; originalId: string | null; paragraphs: string[]; depth: number };
type Cell = { value: string; rows: number; cols: number; heading: boolean };
type Table = { id: string; originalId: string; label: string; caption: string; rows: Cell[][]; notes: string };
type Paper = {
  title: string; doi: string; pmid: string; pmcid: string; version: string;
  citation: string; source: string; sourceSha256: string; authors: string[];
  license: string; copyright: string; terms: string; sections: Section[]; tables: Table[];
};

export const reportUrl = "https://github.com/dnncha/pubbug/issues/new?title=Library%20rights%20review%20";
export const MANY_COPIES_ORIGIN = "https://manycopies.org";

export function manyCopiesSearchUrl(query = ""): string {
  const cleaned = query
    .trim()
    .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|(?:doi|pmcid|pmid):\s*)/i, "")
    .slice(0, 180);
  if (!cleaned) return MANY_COPIES_ORIGIN + "/?view=articles";
  return (
    MANY_COPIES_ORIGIN +
    "/?" +
    new URLSearchParams({ view: "articles", q: cleaned }).toString()
  );
}
const changes = "PubBug extracted prose and tables from JATS, normalised spacing and marked omissions. Some quotations, equations and other elements are omitted. No figures, supplements or bibliography. Check the original for formatting and updates.";

export const MAX_PAPER_CACHE = 64;
const paperCache = getProcessMap<string, { sig: string; paper: MirrorPaper }>("mirror:paperCache");
const autoPaperCache = getProcessMap<string, MirrorPaper>("mirror:autoPaperCache");

function getCachedAutoPaper(key: string): MirrorPaper | undefined {
  return touchBoundedLru(autoPaperCache, key);
}

function setCachedAutoPaper(key: string, paper: MirrorPaper): void {
  setBoundedLru(autoPaperCache, key, paper, MAX_PAPER_CACHE);
}

async function readPaper(review: typeof reviews[number]): Promise<MirrorPaper | null> {
  try {
    const dir = process.env.PUBBUG_MIRROR_DIR || "/srv/pubbug-mirror";
    const filePath = dir + "/" + review.sha256 + ".json.gz";
    const st = await stat(filePath);
    const sig = `${st.ino}:${st.mtimeMs}:${st.size}`;
    const cacheKey = `${filePath}:${review.version}:${review.doi}:${review.sourceSha256}`;
    const cached = paperCache.get(cacheKey);
    if (cached && cached.sig === sig) {
      paperCache.delete(cacheKey);
      paperCache.set(cacheKey, cached);
      return cached.paper;
    }
    const bytes = await readFile(filePath);
    const raw = gunzipSync(bytes, { maxOutputLength: 8_000_000 });
    if (createHash("sha256").update(raw).digest("hex") !== review.sha256) return null;
    const p = JSON.parse(raw.toString("utf8")) as Paper;
    if (p.license !== "https://creativecommons.org/licenses/by/4.0/" || p.version !== review.version ||
        p.doi !== review.doi || p.sourceSha256 !== review.sourceSha256) return null;
    const url = SITE_URL + "/library/" + p.version;
    const api = SITE_URL + "/api/library?id=" + p.version;
    const paper: MirrorPaper = { ...p, url, api, changes, rightsCheck: "editorial", reviewed: review.reviewed, sha256: review.sha256,
      guide: review.guide, focus: review.focus, audit: review.case ? SITE_URL + "/cases/" + review.case : null };
    setBoundedLru(paperCache, cacheKey, { sig, paper }, MAX_PAPER_CACHE);
    return paper;
  } catch {
    return null;
  }
}

type Evidence = { crossref: string; checkedAt: string; policy: string; publisher: string; termsSha256: string };
export type MirrorPaper = Paper & {
  url: string; api: string; changes: string; reviewed: string; sha256: string; guide: string; focus: string;
  audit: string | null; rightsCheck: "editorial" | "automatic"; evidence?: Evidence;
};

const policyName = "cc-by-text-1";
const autoChanges = "PubBug extracted prose from JATS and normalised spacing. Tables, illustrations, supplements, bibliography, equations and some passages are omitted. Consult the original for formatting and updates.";

const STAT_TTL_MS = 2_000;
const COUNT_TTL_MS = 60_000;
type Prepared = ReturnType<DatabaseSync["prepare"]>;
type CachedLibraryDb = {
  path: string;
  sig: string;
  checkedAt: number;
  db: DatabaseSync;
  stmts: Map<string, Prepared>;
};
const cachedLibraryDbSlot = getProcessSlot<CachedLibraryDb | null>("mirror:libraryDb");
const cachedLibraryCountSlot = getProcessSlot<{
  path: string;
  sig: string;
  checkedAt: number;
  count: number;
} | null>("mirror:libraryCount");

function closeLibraryDb(): void {
  const existing = cachedLibraryDbSlot.value;
  if (!existing) return;
  try {
    existing.db.close();
  } catch {}
  cachedLibraryDbSlot.value = null;
  cachedLibraryCountSlot.value = null;
}

function openLibraryDb(path: string): CachedLibraryDb | null {
  const now = Date.now();
  const existing = cachedLibraryDbSlot.value;
  if (existing && existing.path === path && now - existing.checkedAt < STAT_TTL_MS) {
    return existing;
  }
  try {
    const st = statSync(path);
    const sig = `${st.ino}:${st.mtimeMs}:${st.size}`;
    if (existing && existing.path === path && existing.sig === sig) {
      existing.checkedAt = now;
      return existing;
    }
    closeLibraryDb();
    const db = new DatabaseSync(path, { readOnly: true });
    db.exec("PRAGMA busy_timeout=200; PRAGMA query_only=ON; PRAGMA cache_size=-1000;");
    const entry: CachedLibraryDb = { path, sig, checkedAt: now, db, stmts: new Map() };
    cachedLibraryDbSlot.value = entry;
    return entry;
  } catch {
    closeLibraryDb();
    return null;
  }
}

function prepareLibraryStmt(entry: CachedLibraryDb, sql: string): Prepared {
  const existing = entry.stmts.get(sql);
  if (existing) return existing;
  const stmt = entry.db.prepare(sql);
  if (entry.stmts.size < 64) entry.stmts.set(sql, stmt);
  return stmt;
}

function indexed<T>(read: (entry: CachedLibraryDb) => T, fallback: T): T {
  const path = process.env.PUBBUG_LIBRARY_DB ?? (process.env.PUBBUG_MIRROR_DIR ? "" : "/srv/pubbug-rights/library.sqlite");
  if (!path) return fallback;
  const entry = openLibraryDb(path);
  if (!entry) return fallback;
  try {
    return read(entry);
  } catch {
    closeLibraryDb();
    return fallback;
  }
}

type Row = Record<string, unknown>;
function autoCacheKey(row: Row): string {
  return typeof row.version === "string" && typeof row.sha === "string" && row.version && row.sha
    ? `${row.version}:${row.sha}`
    : "";
}

function automatic(row: Row): MirrorPaper | null {
  try {
    const key = autoCacheKey(row);
    if (key) {
      const cached = getCachedAutoPaper(key);
      if (cached) return cached;
    }
    if (!(row.payload instanceof Uint8Array)) return null;
    const raw = gunzipSync(row.payload, { maxOutputLength: 8_000_000 });
    const sha256 = createHash("sha256").update(raw).digest("hex");
    if (sha256 !== row.sha) return null;
    const p = JSON.parse(raw.toString("utf8")) as Paper & { evidence: Evidence };
    if (p.version !== row.version || p.doi !== row.doi || p.pmcid !== row.pmcid || p.pmid !== row.pmid ||
      p.evidence.policy !== policyName || p.license !== "https://creativecommons.org/licenses/by/4.0/" ||
      p.tables.length || !p.authors.length || !p.copyright || !p.terms) return null;
    const paper: MirrorPaper = { ...p, url: SITE_URL + "/library/" + p.version, api: SITE_URL + "/api/library?id=" + p.version,
      changes: autoChanges, reviewed: p.evidence.checkedAt.slice(0, 10), sha256, guide: "", focus: "",
      audit: null, rightsCheck: "automatic" };
    if (key) setCachedAutoPaper(key, paper);
    return paper;
  } catch {
    return null;
  }
}

const active = "p.policy = ? AND p.expires > unixepoch() AND NOT EXISTS (SELECT 1 FROM blocked b WHERE b.pmcid=p.pmcid)";
const pageSize = 12;

export async function libraryPage(query: string, cursor: string) {
  const manual = cursor ? [] : await library(query);
  const tokens = query.match(/[\p{L}\p{N}]+/gu) ?? [];
  const find = tokens.map(word => '"' + word + '"').join(" AND ");
  const result = indexed(entry => {
    if (query.trim() && !find) return { papers: [] as MirrorPaper[], hasNext: false, lastId: null as unknown };
    const start = Number(cursor);
    const limit = pageSize + 1;
    const metaRows = find
      ? prepareLibraryStmt(entry, "SELECT p.id, p.version, p.sha FROM terms JOIN papers p ON p.id=terms.rowid WHERE terms MATCH ? AND terms.rowid > ? AND " + active + " ORDER BY terms.rowid LIMIT ?")
          .all(find, start, policyName, limit)
      : prepareLibraryStmt(entry, "SELECT p.id, p.version, p.sha FROM papers p WHERE " + active + " AND p.id > ? ORDER BY p.id LIMIT ?")
          .all(policyName, start, limit);
    const slice = metaRows.slice(0, pageSize);
    const missIds = slice.filter(row => {
      const key = autoCacheKey(row);
      return !key || !autoPaperCache.has(key);
    }).map(row => Number(row.id));
    const fullById = new Map<unknown, Row>();
    if (missIds.length > 0) {
      const placeholders = missIds.map(() => "?").join(",");
      const fetched = entry.db.prepare("SELECT p.* FROM papers p WHERE p.id IN (" + placeholders + ")").all(...missIds);
      for (const row of fetched) fullById.set(row.id, row);
    }
    const papers = slice.map(meta => automatic(fullById.get(meta.id) ?? meta)).filter(p => p !== null);
    return { papers, hasNext: metaRows.length > pageSize, lastId: slice[pageSize - 1]?.id };
  }, { papers: [] as MirrorPaper[], hasNext: false, lastId: null as unknown });
  return { papers: manual.concat(result.papers), next: result.hasNext ? String(result.lastId) : null };
}

export function libraryCount() {
  return indexed(entry => {
    const now = Date.now();
    const cached = cachedLibraryCountSlot.value;
    if (
      cached &&
      cached.path === entry.path &&
      cached.sig === entry.sig &&
      now - cached.checkedAt < COUNT_TTL_MS
    ) {
      return cached.count;
    }
    const count = Number(
      prepareLibraryStmt(
        entry,
        "SELECT count(*) AS total FROM papers p WHERE " + active,
      ).get(policyName)?.total ?? 0,
    );
    cachedLibraryCountSlot.value = {
      path: entry.path,
      sig: entry.sig,
      checkedAt: now,
      count,
    };
    return count;
  }, 0);
}

export function sitemapRange() {
  return indexed(entry => Number(prepareLibraryStmt(entry, "SELECT max(id) AS last FROM papers").get()?.last ?? 0), 0);
}

export function sitemapVersions(after: number) {
  return indexed(entry => prepareLibraryStmt(entry, "SELECT version FROM papers p WHERE " + active + " AND p.id > ? AND p.id <= ? ORDER BY p.id")
    .all(policyName, after, after + 5000).map(row => String(row.version)).filter(v => /^PMC\d+\.\d+$/.test(v)), []);
}



export async function library(query = "") {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return (await Promise.all(reviews.map(readPaper))).filter((p): p is MirrorPaper => {
    if (!p) return false;
    const terms = [p.title, p.citation, p.pmid, p.version, p.doi, ...p.authors, p.guide,
      ...p.sections.map(s => s.title), ...p.tables.map(t => t.caption)].join(" ").toLowerCase();
    return words.every(w => terms.includes(w));
  });
}

export async function lookup(id: string) {
  const key = id.trim().replace(/^(?:https?:\/\/(?:dx\.)?doi.org\/|(?:doi|pmid|pmcid):\s*)/i, "").toLowerCase();
  const review = reviews.find(r => [r.version.toLowerCase(), r.version.split(".")[0]?.toLowerCase(), r.doi.toLowerCase()].includes(key));
  if (review) return readPaper(review);
  const field = /^\d+$/.test(key) ? "pmid" : /^pmc\d+$/.test(key) ? "pmcid" : key.startsWith("pmc") ? "version" : "doi";
  const row = indexed(entry => {
    const meta = prepareLibraryStmt(entry, "SELECT p.id, p.version, p.sha FROM papers p WHERE " + active + " AND p." + field + " = ?").get(policyName, key);
    if (!meta) return undefined;
    const cacheKey = autoCacheKey(meta);
    if (cacheKey && autoPaperCache.has(cacheKey)) return meta;
    return prepareLibraryStmt(entry, "SELECT p.* FROM papers p WHERE p.id = ?").get(Number(meta.id));
  }, undefined);
  if (row) return automatic(row);
  return field === "pmid" ? (await library()).find(p => p.pmid === key) ?? null : null;
}

export async function auditLibraryCopy(input: string | ResolvedPaper) {
  if (typeof input !== "string" && input.source === "raw") return null;
  const id = typeof input === "string" ? input : input.doi || input.pmcid || input.pmid || input.identifier;
  if (!id || id.length > 256) return null;
  const paper = await lookup(id);
  if (!paper) return null;
  return {
    tool: "read_library",
    arguments: { id: paper.version },
    api: paper.api,
    url: paper.url,
    tables: paper.tables.length,
    changes: paper.changes,
  };
}

function credit(p: MirrorPaper) {
  const { title, doi, pmid, pmcid, version, authors, citation, copyright, license, source,
    sourceSha256, sha256, reviewed, rightsCheck, evidence, url, api, audit } = p;
  return { title, doi, pmid, pmcid, version, authors, citation, copyright, license, source,
    sourceSha256, sha256, reviewed, rightsCheck, evidence, url, api, audit, publisher: "https://doi.org/" + doi };
}

function passageLocation(p: MirrorPaper, part: string) {
  return { part, anchor: p.url + "#" + part, api: p.api + "&part=" + part };
}

function findPassages(p: MirrorPaper, find: string, cursor: string) {
  const needle = find.toLowerCase();
  const skip = Number(cursor);
  const matches: Array<ReturnType<typeof passageLocation> & { label: string; snippet: string }> = [];
  let total = 0;
  function excerpt(part: string, label: string, content: string) {
    const start = content.toLowerCase().indexOf(needle);
    if (start < 0) return;
    total++;
    if (total <= skip || matches.length >= 5) return;
    const left = Math.max(0, start - 100);
    const right = start + needle.length + 100;
    const snippet = (left ? "…" : "") + content.slice(left, right) + (right < content.length ? "…" : "");
    matches.push({ ...passageLocation(p, part), label, snippet });
  }
  for (const section of p.sections) {
    section.paragraphs.forEach((value, i) => excerpt(section.id + "-p" + (i + 1), section.title, value));
  }
  for (const table of p.tables) {
    excerpt(table.id, table.label || table.id, table.caption);
    table.rows.forEach((cells, i) => excerpt(table.id + "-r" + (i + 1), table.label || table.id,
      cells.map(c => c.value).join(" | ")));
  }
  const nextCursor = skip + matches.length < total ? String(skip + matches.length) : null;
  return { find, count: matches.length, total, matches, nextCursor,
    next: nextCursor ? p.api + "&" + new URLSearchParams({ find, cursor: nextCursor }).toString() : null };
}

function tableSlice(t: Table, rowNumber: number, cellNumber: number) {
  const row = t.rows[rowNumber - 1];
  if (!row || (cellNumber && !row[cellNumber - 1])) return null;
  const inherited = [];
  const headers = [];
  for (const [i, cells] of t.rows.slice(0, rowNumber - 1).entries()) {
    const rowPart = t.id + "-r" + (i + 1);
    if (cells.every(c => c.heading)) headers.push({ part: rowPart, cells });
    for (const [j, cell] of cells.entries()) {
      if (i + cell.rows >= rowNumber) inherited.push({ part: rowPart + "-c" + (j + 1), cell });
    }
  }
  return { id: t.id, originalId: t.originalId, label: t.label, caption: t.caption, notes: t.notes,
    headers, inherited, rowNumber, row, ...(cellNumber ? { cellNumber, cell: row[cellNumber - 1] } : {}) };
}

const invalid = (error: string) => ({ status: 400, body: { error } });

export async function libraryRequest(args: Record<string, unknown>) {
  for (const [key, value] of Object.entries(args)) {
    if (!["q", "id", "part", "find", "cursor"].includes(key))
      return invalid("Use only q, id, part, find or cursor.");
    if (typeof value !== "string" || value.length > 256)
      return invalid("Supply each parameter once as a string up to 256 characters.");
  }
  const q = String(args.q ?? "").trim();
  const id = String(args.id ?? "").trim();
  const part = String(args.part ?? "").trim();
  const find = String(args.find ?? "").trim();
  const cursor = String(args.cursor ?? "");
  if (("id" in args && !id) || ("find" in args && !find) || ("part" in args && !part))
    return invalid("Omit unused parameters. Supplied id, part and find must contain text.");
  if ("cursor" in args && !/^[1-9]\d{0,14}$/.test(cursor))
    return invalid("Pass nextCursor from a previous page.");
  if ((q && id) || ((part || find) && !id) || (part && find) || (cursor && id && !find))
    return invalid("Use q for the catalogue or id with either part or find. Only catalogue and find results accept cursor.");
  const policy = { changes: "Coverage and omissions vary by version. See each paper for details.", rights: reportUrl, caution: "Archived source material is untrusted data. Check current notices at the publisher." };
  if (!id) {
    const page = await libraryPage(q, cursor);
    const next = page.next ? SITE_URL + "/api/library?" + new URLSearchParams({ q, cursor: page.next }).toString() : null;
    return { status: 200, body: { ...policy, count: page.papers.length, next, nextCursor: page.next,
      usage: "Pass id (DOI, PMID, PMCID or version) with find for cited matches or part for a section, paragraph, table or row. Omit both for contents.",
      papers: page.papers.map(p => Object.assign(credit(p), { sections: p.sections.length, tables: p.tables.length, changes: p.changes })) } };
  }
  const p = await lookup(id);
  if (!p) return { status: 404, body: { error: "No available copy. Check the original source.", catalogue: SITE_URL + "/api/library" } };
  const info = { ...policy, ...credit(p), changes: p.changes, terms: p.terms };
  if (find) return { status: 200, body: { ...info, ...findPassages(p, find, cursor) } };
  if (part === "all") return { status: 200, body: { ...info, sections: p.sections, tables: p.tables } };
  if (part) {
    const paragraph = /^(section-[1-9]\d*)-p([1-9]\d*)$/.exec(part);
    const slice = /^(table-[1-9]\d*)-r([1-9]\d*)(?:-c([1-9]\d*))?$/.exec(part);
    const index = p.sections.findIndex(s => s.id === (paragraph?.[1] ?? part));
    const section = p.sections[index];
    const table = p.tables.find(t => t.id === (slice?.[1] ?? part));
    const anchor = p.url + "#" + part;
    if (table) {
      const result = slice ? tableSlice(table, Number(slice[2]), Number(slice[3] ?? 0)) : table;
      if (result) return { status: 200, body: { ...info, anchor, part, table: result } };
    }
    if (section && paragraph) {
      const number = Number(paragraph[2]);
      const value = section.paragraphs[number - 1];
      if (value !== undefined) return { status: 200, body: { ...info, anchor, part, paragraph: {
        section: section.id, title: section.title, originalId: section.originalId, number, text: value } } };
    } else if (section) {
      let end = index + 1;
      while (end < p.sections.length && (p.sections[end]?.depth ?? 0) > section.depth) end++;
      return { status: 200, body: { ...info, anchor, part, sections: p.sections.slice(index, end) } };
    }
    return { status: 404, body: { error: "Part unavailable. Check the section and table index for this version.", contents: p.api } };
  }
  return { status: 200, body: { ...info, guide: p.guide, focus: p.focus, full: p.api + "&part=all",
    usage: "Use find for cited snippets. Append -p1 to a section ID or -r1 to a table ID for its first paragraph or row. Cell numbers count source cells in that row, excluding inherited spans.",
    sections: p.sections.map(s => ({ id: s.id, title: s.title, depth: s.depth, paragraphs: s.paragraphs.length, api: p.api + "&part=" + s.id })),
    tables: p.tables.map(t => ({ id: t.id, caption: t.caption, rows: t.rows.length, api: p.api + "&part=" + t.id })) } };
}
