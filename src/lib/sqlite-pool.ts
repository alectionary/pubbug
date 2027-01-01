import { statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { getProcessMap } from "./process-cache";

const STAT_TTL_MS = 2_000;
const MAX_DB_HANDLES = 16;
const MAX_PREPARED_PER_DB = 64;

export type SharedPrepared = ReturnType<DatabaseSync["prepare"]>;

export type SharedSqliteEntry = {
  sig: string;
  checkedAt: number;
  db: DatabaseSync;
  stmts: Map<string, SharedPrepared>;
};

const roPool = getProcessMap<string, SharedSqliteEntry>("sqlite:roPool");

export function closeSharedReadOnlyDb(path: string): void {
  const existing = roPool.get(path);
  if (!existing) return;
  roPool.delete(path);
  try {
    existing.db.close();
  } catch {}
}

export function getSharedReadOnlyDb(path: string, busyTimeoutMs = 350): SharedSqliteEntry | null {
  const now = Date.now();
  const existing = roPool.get(path);
  if (existing && now - existing.checkedAt < STAT_TTL_MS) return existing;
  try {
    const st = statSync(path);
    const sig = `${st.ino}:${st.mtimeMs}:${st.size}`;
    if (existing && existing.sig === sig) {
      existing.checkedAt = now;
      return existing;
    }
    if (existing) closeSharedReadOnlyDb(path);
    if (roPool.size >= MAX_DB_HANDLES) {
      const oldest = roPool.keys().next().value;
      if (oldest !== undefined) closeSharedReadOnlyDb(oldest);
    }
    const db = new DatabaseSync(path, { readOnly: true });
    db.exec(`PRAGMA busy_timeout=${busyTimeoutMs}; PRAGMA query_only=ON; PRAGMA cache_size=-1000;`);
    const entry: SharedSqliteEntry = { sig, checkedAt: now, db, stmts: new Map() };
    roPool.set(path, entry);
    return entry;
  } catch {
    if (existing) closeSharedReadOnlyDb(path);
    return null;
  }
}

export function prepareSharedStmt(entry: SharedSqliteEntry, sql: string): SharedPrepared {
  const existing = entry.stmts.get(sql);
  if (existing) return existing;
  const stmt = entry.db.prepare(sql);
  if (entry.stmts.size < MAX_PREPARED_PER_DB) entry.stmts.set(sql, stmt);
  return stmt;
}
