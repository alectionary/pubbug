/**
 * Shared PubBug engine version, deterministic hash, and capability discovery.
 * Used by both `bin/pubbug.mjs version --json` and `InProcessPubBugEngineAdapter`.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { EngineInfo } from "./types";

const ENGINE_HASH_INPUTS = [
  "package.json",
  "bin/pubbug.mjs",
  "bin/dissertation.mjs",
  "src/lib/forensics/audit.ts",
  "src/lib/forensics/dissertation-inventory.ts",
  "src/lib/forensics/offline-dossier.ts",
  "src/lib/forensics/pdf-extract.ts",
] as const;

export function findPubBugRepoRoot(startDir?: string): string {
  const candidates: string[] = [];
  if (startDir) candidates.push(resolve(startDir));
  if (typeof __dirname === "string" && __dirname) {
    candidates.push(resolve(__dirname, "..", "..", ".."));
  }
  candidates.push(resolve(process.cwd()));

  for (const base of candidates) {
    let cur = base;
    for (let i = 0; i < 6; i++) {
      if (existsSync(join(cur, "package.json")) && existsSync(join(cur, "bin", "pubbug.mjs"))) {
        return cur;
      }
      const parent = dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  }
  return candidates[0] ?? resolve(process.cwd());
}

export async function computeEngineInfo(rootDir = findPubBugRepoRoot()): Promise<EngineInfo> {
  const absRoot = resolve(rootDir);
  let pkgName = "pubbug";
  let pkgVersion = "0.0.0";
  const pkgPath = join(absRoot, "package.json");
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(await readFile(pkgPath, "utf8")) as {
        name?: string;
        version?: string;
      };
      if (pkg.name) pkgName = String(pkg.name);
      if (pkg.version) pkgVersion = String(pkg.version);
    } catch {
      // keep defaults
    }
  }

  const hasher = createHash("sha256");
  for (const relPath of ENGINE_HASH_INPUTS) {
    const absPath = join(absRoot, relPath);
    if (existsSync(absPath)) {
      hasher.update(`${relPath}\0`);
      hasher.update(await readFile(absPath));
      hasher.update("\0");
    }
  }
  const engineHash = hasher.digest("hex").slice(0, 16);

  const capabilities: string[] = [
    "verify",
    "dissertation",
    "dissertation-chapter-filter",
    "dissertation-workspace",
    "offline-lock",
    "reanalyze",
    "reproduce",
    "revision",
  ];
  if (existsSync(join(absRoot, "bin", "digitize.mjs"))) capabilities.push("digitize");
  if (existsSync(join(absRoot, "src", "lib", "forensics", "lean-audit.ts"))) {
    capabilities.push("lean-audit");
  }
  if (existsSync(join(absRoot, "src", "lib", "forensics", "pdf-links-audit.ts"))) {
    capabilities.push("pdf-links");
  }

  return {
    name: pkgName,
    pubbugVersion: pkgVersion,
    engineHash,
    schemaVersion: 1,
    capabilities,
    resolvedPath: join(absRoot, "bin", "pubbug.mjs"),
  };
}
