/**
 * Node.js filesystem WorkspaceStore adapter implementing the same contract as
 * MemoryWorkspaceStore (and browser IndexedDB / FileSystemAccess stores),
 * with strict root-directory and symlink containment.
 */
import { createHash } from "node:crypto";
import { existsSync, realpathSync, statSync } from "node:fs";
import { mkdir, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { WorkspaceStore } from "./types";
import { normalizeRelPath, resolveContainedRelPath } from "./workspace-store";

const SKIP_WALK_DIRS = new Set([".git", "node_modules", ".thesis-workbench", ".pubbug"]);

function isInsideRoot(rootReal: string, targetReal: string): boolean {
  const rel = relative(rootReal, targetReal);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

export class NodeWorkspaceStore implements WorkspaceStore {
  readonly rootDir: string;
  private rootReal: string;

  constructor(projectDir: string) {
    this.rootDir = resolve(projectDir);
    this.rootReal = existsSync(this.rootDir) ? realpathSync(this.rootDir) : this.rootDir;
  }

  private getRootRealSync(): string {
    if (existsSync(this.rootDir)) {
      this.rootReal = realpathSync(this.rootDir);
    }
    return this.rootReal;
  }

  private async getRootReal(): Promise<string> {
    if (existsSync(this.rootDir)) {
      this.rootReal = await realpath(this.rootDir);
    }
    return this.rootReal;
  }

  tryResolvePath(relPath: string): string | null {
    const cleanRel = resolveContainedRelPath(relPath);
    if (!cleanRel) return null;
    const candidate = resolve(this.rootDir, cleanRel);
    const rel = relative(this.rootDir, candidate);
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) return null;
    return candidate;
  }

  resolvePath(relPath: string): string {
    const candidate = this.tryResolvePath(relPath);
    if (!candidate) {
      throw new Error(`Workspace path escapes root or is invalid: "${relPath}"`);
    }
    return candidate;
  }

  hasSync(relPath: string): boolean {
    const abs = this.tryResolvePath(relPath);
    if (!abs || !existsSync(abs)) return false;
    try {
      const rootReal = this.getRootRealSync();
      const targetReal = realpathSync(abs);
      if (!isInsideRoot(rootReal, targetReal)) return false;
      return statSync(targetReal).isFile();
    } catch {
      return false;
    }
  }

  async exists(relPath: string): Promise<boolean> {
    const abs = this.tryResolvePath(relPath);
    if (!abs || !existsSync(abs)) return false;
    try {
      const rootReal = await this.getRootReal();
      const targetReal = await realpath(abs);
      if (!isInsideRoot(rootReal, targetReal)) return false;
      return (await stat(targetReal)).isFile();
    } catch {
      return false;
    }
  }

  async readBytes(relPath: string): Promise<Uint8Array | null> {
    if (!(await this.exists(relPath))) return null;
    const buf = await readFile(this.resolvePath(relPath));
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  async readText(relPath: string): Promise<string | null> {
    if (!(await this.exists(relPath))) return null;
    return readFile(this.resolvePath(relPath), "utf8");
  }

  private async assertSafeWriteTarget(relPath: string): Promise<string> {
    const abs = this.resolvePath(relPath);
    const rootReal = await this.getRootReal();
    let ancestor = dirname(abs);
    while (!existsSync(ancestor)) {
      const parent = dirname(ancestor);
      if (parent === ancestor) break;
      ancestor = parent;
    }
    if (existsSync(ancestor)) {
      const ancestorReal = await realpath(ancestor);
      if (ancestorReal !== rootReal && !isInsideRoot(rootReal, ancestorReal)) {
        throw new Error(`Write target escapes workspace root via symlink: "${relPath}"`);
      }
    }
    if (existsSync(abs)) {
      const targetReal = await realpath(abs);
      if (!isInsideRoot(rootReal, targetReal)) {
        throw new Error(`Write target escapes workspace root via symlink: "${relPath}"`);
      }
    }
    return abs;
  }

  async writeText(relPath: string, content: string): Promise<void> {
    const abs = await this.assertSafeWriteTarget(relPath);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, String(content ?? ""), "utf8");
  }

  async writeBytes(relPath: string, bytes: Uint8Array): Promise<void> {
    const abs = await this.assertSafeWriteTarget(relPath);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, bytes);
  }

  async listFiles(): Promise<string[]> {
    const out: string[] = [];
    const walk = async (dir: string): Promise<void> => {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      const sorted = entries.toSorted((a, b) => a.name.localeCompare(b.name));
      for (const entry of sorted) {
        if (entry.isDirectory()) {
          if (SKIP_WALK_DIRS.has(entry.name)) continue;
          await walk(join(dir, entry.name));
        } else if (entry.isFile()) {
          out.push(normalizeRelPath(relative(this.rootDir, join(dir, entry.name))));
        }
      }
    };
    await walk(this.rootDir);
    return out.toSorted();
  }

  async sha256(relPath: string): Promise<string | null> {
    if (!(await this.exists(relPath))) return null;
    const buf = await readFile(this.resolvePath(relPath));
    return createHash("sha256").update(buf).digest("hex");
  }
}
