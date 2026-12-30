import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  buildChapterCacheKeyPayload,
  computeChapterCacheKeyAsync,
  evaluateChapterStalenessFromStore,
  hashFileListFromStore,
  hashFilesCombinedFromStore,
  type ChapterCacheKeyParams,
  type CombinedFileHashResult,
} from "./hash-graph-core";
import { NodeWorkspaceStore } from "./node-workspace-store";
import type { ChapterEntry, ChapterStaleness, WorkspaceStore } from "./types";
import { isWorkspaceStore } from "./workspace-store";

export {
  computeChapterCacheKeyAsync,
  evaluateChapterStalenessFromStore,
  hashFileListFromStore,
  hashFilesCombinedFromStore,
};

function toStore(projectDirOrStore: string | WorkspaceStore): WorkspaceStore {
  return isWorkspaceStore(projectDirOrStore)
    ? projectDirOrStore
    : new NodeWorkspaceStore(projectDirOrStore);
}

export async function sha256File(filePath: string): Promise<string> {
  const buf = await readFile(filePath);
  return createHash("sha256").update(buf).digest("hex");
}

export function sha256Text(text: string): string {
  return createHash("sha256").update(String(text)).digest("hex");
}

export async function hashFileList(
  projectDirOrStore: string | WorkspaceStore,
  relPaths: string[] | undefined,
): Promise<{ hashes: Record<string, string>; missing: string[] }> {
  return hashFileListFromStore(toStore(projectDirOrStore), relPaths);
}

export async function hashFilesCombined(
  projectDirOrStore: string | WorkspaceStore,
  relPaths: string[] | undefined,
): Promise<CombinedFileHashResult> {
  return hashFilesCombinedFromStore(toStore(projectDirOrStore), relPaths);
}

export async function evaluateChapterStaleness(
  projectDirOrStore: string | WorkspaceStore,
  chapter: ChapterEntry,
): Promise<ChapterStaleness> {
  return evaluateChapterStalenessFromStore(toStore(projectDirOrStore), chapter);
}

export function computeChapterCacheKey(params: ChapterCacheKeyParams): string {
  return sha256Text(buildChapterCacheKeyPayload(params));
}
