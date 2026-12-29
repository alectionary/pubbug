/**
 * Browser-pure Tier 1 WorkspaceStore backed by IndexedDB (`pubbug.dissertation.workspace.v1`).
 * Persists large multi-chapter drafts, scripts, and outputs locally across reloads
 * with zero network traffic. Gracefully falls back to MemoryWorkspaceStore when
 * IndexedDB is unavailable (e.g., restricted private-browsing contexts or tests).
 */
import type { WorkspaceStore } from "./types";
import {
  MemoryWorkspaceStore,
  resolveContainedRelPath,
  sha256Bytes,
} from "./workspace-store";

export const IDB_WORKSPACE_DB_NAME = "pubbug.dissertation.workspace.v1";
const IDB_STORE_NAME = "files";
const IDB_VERSION = 1;

interface StoredFileRecord {
  key: string;
  projectId: string;
  relPath: string;
  bytes: Uint8Array;
  updatedAt: number;
}

function openWorkspaceDb(): Promise<IDBDatabase | null> {
  if (typeof globalThis.indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolvePromise) => {
    try {
      const req = globalThis.indexedDB.open(IDB_WORKSPACE_DB_NAME, IDB_VERSION);
      req.addEventListener("upgradeneeded", () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          const store = db.createObjectStore(IDB_STORE_NAME, { keyPath: "key" });
          store.createIndex("byProject", "projectId", { unique: false });
        }
      });
      req.addEventListener("success", () => resolvePromise(req.result));
      req.addEventListener("error", () => resolvePromise(null));
    } catch {
      resolvePromise(null);
    }
  });
}

export class IndexedDbWorkspaceStore implements WorkspaceStore {
  readonly projectId: string;
  private readonly fallback = new MemoryWorkspaceStore();
  private dbPromise: Promise<IDBDatabase | null> | null = null;

  constructor(projectId = "default") {
    this.projectId = String(projectId || "default");
  }

  private getDb(): Promise<IDBDatabase | null> {
    if (!this.dbPromise) {
      this.dbPromise = openWorkspaceDb();
    }
    return this.dbPromise;
  }

  private makeKey(cleanRel: string): string {
    return `${this.projectId}::${cleanRel}`;
  }

  async exists(relPath: string): Promise<boolean> {
    const clean = resolveContainedRelPath(relPath);
    if (!clean) return false;
    const bytes = await this.readBytes(clean);
    return bytes !== null;
  }

  async readBytes(relPath: string): Promise<Uint8Array | null> {
    const clean = resolveContainedRelPath(relPath);
    if (!clean) return null;
    const db = await this.getDb();
    if (!db) return this.fallback.readBytes(clean);
    const key = this.makeKey(clean);
    return new Promise((resolvePromise) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, "readonly");
        const req = tx.objectStore(IDB_STORE_NAME).get(key);
        req.addEventListener("success", () => {
          const rec = req.result as StoredFileRecord | undefined;
          if (!rec || !rec.bytes) {
            resolvePromise(null);
            return;
          }
          resolvePromise(
            rec.bytes instanceof Uint8Array ? rec.bytes : new Uint8Array(rec.bytes),
          );
        });
        req.addEventListener("error", () => resolvePromise(null));
      } catch {
        resolvePromise(null);
      }
    });
  }

  async readText(relPath: string): Promise<string | null> {
    const bytes = await this.readBytes(relPath);
    if (!bytes) return null;
    return new TextDecoder("utf-8").decode(bytes);
  }

  async writeBytes(relPath: string, bytes: Uint8Array): Promise<void> {
    const clean = resolveContainedRelPath(relPath);
    if (!clean) {
      throw new Error(`Workspace path escapes root or is invalid: "${relPath}"`);
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const db = await this.getDb();
    if (!db) {
      await this.fallback.writeBytes(clean, copy);
      return;
    }
    const record: StoredFileRecord = {
      key: this.makeKey(clean),
      projectId: this.projectId,
      relPath: clean,
      bytes: copy,
      updatedAt: Date.now(),
    };
    await new Promise<void>((resolvePromise, rejectPromise) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, "readwrite");
        tx.objectStore(IDB_STORE_NAME).put(record);
        tx.addEventListener("complete", () => resolvePromise());
        tx.addEventListener("error", () =>
          rejectPromise(tx.error ?? new Error("IndexedDB write failed")),
        );
      } catch (err) {
        rejectPromise(err);
      }
    });
  }

  async writeText(relPath: string, content: string): Promise<void> {
    const encoded = new TextEncoder().encode(String(content ?? ""));
    await this.writeBytes(relPath, encoded);
  }

  async deleteFile(relPath: string): Promise<void> {
    const clean = resolveContainedRelPath(relPath);
    if (!clean) return;
    const db = await this.getDb();
    if (!db) return;
    const key = this.makeKey(clean);
    await new Promise<void>((resolvePromise) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, "readwrite");
        tx.objectStore(IDB_STORE_NAME).delete(key);
        tx.addEventListener("complete", () => resolvePromise());
        tx.addEventListener("error", () => resolvePromise());
      } catch {
        resolvePromise();
      }
    });
  }

  async clearProject(): Promise<void> {
    const files = await this.listFiles();
    for (const rel of files) {
      await this.deleteFile(rel);
    }
  }

  async listFiles(): Promise<string[]> {
    const db = await this.getDb();
    if (!db) return this.fallback.listFiles();
    return new Promise((resolvePromise) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, "readonly");
        const index = tx.objectStore(IDB_STORE_NAME).index("byProject");
        const req = index.getAll(IDBKeyRange.only(this.projectId));
        req.addEventListener("success", () => {
          const rows = (req.result as StoredFileRecord[] | undefined) ?? [];
          const out: string[] = [];
          for (const row of rows) {
            if (row?.relPath) out.push(row.relPath);
          }
          resolvePromise(out.toSorted());
        });
        req.addEventListener("error", () => resolvePromise([]));
      } catch {
        resolvePromise([]);
      }
    });
  }

  async sha256(relPath: string): Promise<string | null> {
    const bytes = await this.readBytes(relPath);
    if (!bytes) return null;
    return sha256Bytes(bytes);
  }
}
