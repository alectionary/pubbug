/**
 * Browser-pure Tier 2 WorkspaceStore backed by the File System Access API
 * (`window.showDirectoryPicker()`). Enables zero-copy live folder monitoring
 * on Chromium-based browsers while cleanly reporting capability support on
 * Safari/Firefox so callers fall back to Tier 1 IndexedDbWorkspaceStore.
 */
import type { WorkspaceStore } from "./types";
import { resolveContainedRelPath, sha256Bytes } from "./workspace-store";

export interface DirectoryHandleLike {
  readonly kind: "directory";
  readonly name: string;
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<DirectoryHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
  entries(): AsyncIterableIterator<[string, DirectoryHandleLike | FileHandleLike]>;
}

export interface FileHandleLike {
  readonly kind: "file";
  readonly name: string;
  getFile(): Promise<File>;
  createWritable?: () => Promise<{
    write(data: Uint8Array | string): Promise<void>;
    close(): Promise<void>;
  }>;
}

const SKIP_DIRS = new Set([".git", "node_modules", ".thesis-workbench", ".pubbug", ".next"]);

export function isFsAccessSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker ===
      "function"
  );
}

export async function pickLocalDirectoryHandle(): Promise<DirectoryHandleLike | null> {
  if (!isFsAccessSupported()) return null;
  const picker = (
    window as unknown as {
      showDirectoryPicker: (opts?: { mode?: "read" | "readwrite" }) => Promise<DirectoryHandleLike>;
    }
  ).showDirectoryPicker;
  try {
    return await picker({ mode: "read" });
  } catch {
    return null;
  }
}

export class FsAccessWorkspaceStore implements WorkspaceStore {
  readonly handle: DirectoryHandleLike;
  readonly rootName: string;

  constructor(handle: DirectoryHandleLike) {
    this.handle = handle;
    this.rootName = handle.name || "local-folder";
  }

  private async resolveFileHandle(
    relPath: string,
    create = false,
  ): Promise<FileHandleLike | null> {
    const clean = resolveContainedRelPath(relPath);
    if (!clean) return null;
    const parts = clean.split("/");
    const fileName = parts.pop();
    if (!fileName) return null;
    let dir: DirectoryHandleLike = this.handle;
    try {
      for (const part of parts) {
        dir = await dir.getDirectoryHandle(part, { create });
      }
      return await dir.getFileHandle(fileName, { create });
    } catch {
      return null;
    }
  }

  async exists(relPath: string): Promise<boolean> {
    const fh = await this.resolveFileHandle(relPath, false);
    return fh !== null;
  }

  async readBytes(relPath: string): Promise<Uint8Array | null> {
    const fh = await this.resolveFileHandle(relPath, false);
    if (!fh) return null;
    try {
      const file = await fh.getFile();
      return new Uint8Array(await file.arrayBuffer());
    } catch {
      return null;
    }
  }

  async readText(relPath: string): Promise<string | null> {
    const bytes = await this.readBytes(relPath);
    if (!bytes) return null;
    return new TextDecoder("utf-8").decode(bytes);
  }

  async writeBytes(relPath: string, bytes: Uint8Array): Promise<void> {
    const fh = await this.resolveFileHandle(relPath, true);
    if (!fh || typeof fh.createWritable !== "function") {
      throw new Error(`Folder handle is read-only or cannot write "${relPath}"`);
    }
    const writable = await fh.createWritable();
    await writable.write(bytes);
    await writable.close();
  }

  async writeText(relPath: string, content: string): Promise<void> {
    await this.writeBytes(relPath, new TextEncoder().encode(String(content ?? "")));
  }

  async listFiles(): Promise<string[]> {
    const out: string[] = [];
    const walk = async (dir: DirectoryHandleLike, prefix: string, depth: number): Promise<void> => {
      if (depth > 6) return;
      for await (const [name, entry] of dir.entries()) {
        if (name.startsWith(".") || SKIP_DIRS.has(name)) continue;
        const rel = prefix ? `${prefix}/${name}` : name;
        if (entry.kind === "directory") {
          await walk(entry, rel, depth + 1);
        } else {
          out.push(rel);
        }
      }
    };
    await walk(this.handle, "", 0);
    return out.toSorted();
  }

  async sha256(relPath: string): Promise<string | null> {
    const bytes = await this.readBytes(relPath);
    if (!bytes) return null;
    return sha256Bytes(bytes);
  }
}
