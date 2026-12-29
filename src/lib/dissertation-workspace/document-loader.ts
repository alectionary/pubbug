/**
 * Shared Node.js dissertation document loader and Lean project file collector.
 * Supports PDF (via PubBug's pdf-extract), contained recursive LaTeX (\input/\include/\subfile),
 * Word .docx (via PubBug's fflate-based extractLocalDocxText), and Markdown/Quarto/plain text.
 */
import { createHash } from "node:crypto";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { unpackDissertationPdf, type UnpackedPdf } from "../forensics/pdf-extract";
import { extractLocalDocxText } from "../local-dossier";

const TEX_INCLUDE_RE = /\\(input|include|subfile)\s*\{([^}]+)\}/g;
const MAX_TEX_EXPANSIONS = 256;
const LEAN_SKIP_DIRS = new Set([".git", "node_modules", ".lake"]);

export interface LoadedInputDocument {
  input: UnpackedPdf | string;
  filename: string;
  sourceSha256: string;
}

export interface LeanAuditFileInput {
  name: string;
  content: string;
}

function stripUnescapedTexComment(line: string): string {
  for (let i = 0; i < line.length; i++) {
    if (line[i] !== "%") continue;
    let backslashes = 0;
    for (let j = i - 1; j >= 0 && line[j] === "\\"; j--) {
      backslashes++;
    }
    if (backslashes % 2 === 0) {
      return line.slice(0, i);
    }
  }
  return line;
}

function isContainedWithin(rootDir: string, targetPath: string): boolean {
  const rel = relative(rootDir, targetPath);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

async function resolveContainedTexTarget(
  rawTarget: string,
  rootRealDir: string,
  currentDir: string,
): Promise<string | null> {
  const cleaned = rawTarget.trim().replace(/^["']|["']$/g, "");
  if (!cleaned || cleaned.startsWith("/") || cleaned.startsWith("\\")) {
    return null;
  }
  const withExt = extname(cleaned) ? cleaned : `${cleaned}.tex`;
  const searchDirs = currentDir === rootRealDir ? [rootRealDir] : [rootRealDir, currentDir];
  for (const baseDir of searchDirs) {
    const candidate = resolve(baseDir, withExt);
    if (!isContainedWithin(rootRealDir, candidate)) {
      continue;
    }
    try {
      const realCandidate = await realpath(candidate);
      if (!isContainedWithin(rootRealDir, realCandidate)) {
        continue;
      }
      return realCandidate;
    } catch {
      continue;
    }
  }
  return null;
}

async function expandTexFileRecursive(
  filePath: string,
  rootRealDir: string,
  visited: Set<string>,
  state: { expansions: number },
): Promise<string> {
  const realFile = await realpath(filePath);
  if (visited.has(realFile) || state.expansions >= MAX_TEX_EXPANSIONS) {
    return "";
  }
  visited.add(realFile);
  state.expansions++;

  const rawText = await readFile(realFile, "utf8");
  const currentDir = dirname(realFile);
  const rawLines = rawText.replace(/\r\n?/g, "\n").split("\n");
  const outLines: string[] = [];

  for (const rawLine of rawLines) {
    const activePart = stripUnescapedTexComment(rawLine);
    const matches = [...activePart.matchAll(TEX_INCLUDE_RE)];
    if (matches.length === 0) {
      outLines.push(rawLine);
      continue;
    }

    let cursor = 0;
    let expandedLine = "";
    for (const m of matches) {
      const matchStart = m.index ?? 0;
      const directive = m[1];
      const targetSpec = m[2] ?? "";
      expandedLine += activePart.slice(cursor, matchStart);
      cursor = matchStart + m[0].length;

      const resolvedPath = await resolveContainedTexTarget(targetSpec, rootRealDir, currentDir);
      if (!resolvedPath || visited.has(resolvedPath)) {
        continue;
      }
      const nested = await expandTexFileRecursive(resolvedPath, rootRealDir, visited, state);
      if (directive === "include") {
        expandedLine += `\n\f\n${nested}\n\f\n`;
      } else {
        expandedLine += nested;
      }
    }
    expandedLine += activePart.slice(cursor);
    outLines.push(expandedLine);
  }

  return outLines.join("\n");
}

export async function loadInputDocument(filePath: string): Promise<LoadedInputDocument> {
  const absPath = resolve(filePath);
  const rawBytes = await readFile(absPath);
  const sourceSha256 = createHash("sha256").update(rawBytes).digest("hex");
  const filename = basename(absPath);
  const ext = extname(absPath).toLowerCase();

  if (ext === ".pdf") {
    const ab = rawBytes.buffer.slice(
      rawBytes.byteOffset,
      rawBytes.byteOffset + rawBytes.byteLength,
    );
    const unpacked = await unpackDissertationPdf(ab, filename);
    return { input: unpacked, filename, sourceSha256 };
  }

  if (ext === ".docx") {
    const bytes = new Uint8Array(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
    const extracted = extractLocalDocxText(bytes);
    return { input: extracted.text, filename, sourceSha256 };
  }

  if (ext === ".tex") {
    const rootRealDir = await realpath(dirname(absPath));
    const expanded = await expandTexFileRecursive(
      absPath,
      rootRealDir,
      new Set<string>(),
      { expansions: 0 },
    );
    return { input: expanded, filename, sourceSha256 };
  }

  return { input: rawBytes.toString("utf8"), filename, sourceSha256 };
}

export async function collectLeanAuditFiles(targetPath: string): Promise<LeanAuditFileInput[]> {
  const absTarget = resolve(targetPath);
  const info = await stat(absTarget);
  if (info.isFile()) {
    const content = await readFile(absTarget, "utf8");
    return [{ name: basename(absTarget), content }];
  }

  const collected: LeanAuditFileInput[] = [];
  async function walk(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    const sorted = entries.toSorted((a, b) => a.name.localeCompare(b.name));
    for (const entry of sorted) {
      if (entry.isDirectory()) {
        if (LEAN_SKIP_DIRS.has(entry.name)) continue;
        await walk(join(dir, entry.name));
      } else if (entry.isFile()) {
        const lower = entry.name.toLowerCase();
        if (
          lower.endsWith(".lean") ||
          entry.name === "lake-manifest.json" ||
          entry.name === "lean-toolchain"
        ) {
          const full = join(dir, entry.name);
          const relName = relative(absTarget, full).split("\\").join("/");
          const content = await readFile(full, "utf8");
          collected.push({ name: relName, content });
        }
      }
    }
  }
  await walk(absTarget);
  return collected;
}
