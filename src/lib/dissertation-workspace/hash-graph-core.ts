import type {
  BindingState,
  ChapterEntry,
  ChapterStaleness,
  EvaluatedBinding,
  WorkspaceStore,
} from "./types";
import { sha256Bytes, sha256TextAsync } from "./workspace-store";

export interface FileHashListResult {
  hashes: Record<string, string>;
  missing: string[];
}

export interface CombinedFileHashResult extends FileHashListResult {
  combinedSha256: string;
}

export interface ChapterCacheKeyParams {
  chapterId: string;
  sourcesSha256: string;
  supplementsSha256: string;
  checks?: string[] | undefined;
  engineHash: string;
  leanSha256?: string | undefined;
  rootDocSha256?: string | undefined;
}

export async function hashFileListFromStore(
  store: WorkspaceStore,
  relPaths: readonly string[] | undefined,
): Promise<FileHashListResult> {
  const hashes: Record<string, string> = {};
  const missing: string[] = [];
  const sorted = [...new Set((relPaths || []).filter(Boolean))].toSorted();

  for (const rel of sorted) {
    if (typeof store.sha256 === "function") {
      const digest = await store.sha256(rel);
      if (digest) {
        hashes[rel] = digest;
      } else {
        missing.push(rel);
      }
      continue;
    }
    const bytes = await store.readBytes(rel);
    if (bytes) {
      hashes[rel] = await sha256Bytes(bytes);
    } else {
      missing.push(rel);
    }
  }

  return { hashes, missing };
}

export async function hashFilesCombinedFromStore(
  store: WorkspaceStore,
  relPaths: readonly string[] | undefined,
): Promise<CombinedFileHashResult> {
  const { hashes, missing } = await hashFileListFromStore(store, relPaths);
  const parts: string[] = [];
  for (const rel of Object.keys(hashes).toSorted()) {
    parts.push(`${rel}:${hashes[rel] ?? ""}\n`);
  }
  for (const rel of missing) {
    parts.push(`MISSING:${rel}\n`);
  }
  const combinedSha256 = await sha256TextAsync(parts.join(""));
  return {
    combinedSha256,
    hashes,
    missing,
  };
}

export async function evaluateChapterStalenessFromStore(
  store: WorkspaceStore,
  chapter: Partial<ChapterEntry> & { id: string },
): Promise<ChapterStaleness> {
  const bindingResults: EvaluatedBinding[] = [];
  let staleCount = 0;
  let missingOutputCount = 0;
  let unpinnedCount = 0;

  for (const binding of chapter.bindings || []) {
    const outputFiles = binding.output_files || [];
    const { combinedSha256, hashes, missing } = await hashFilesCombinedFromStore(store, outputFiles);
    const pinned = binding.pinned_output_sha256 || "";

    let state: BindingState = "in_sync";
    if (outputFiles.length === 0 || missing.length > 0) {
      state = "missing_output";
      missingOutputCount++;
    } else if (!pinned) {
      state = "unpinned";
      unpinnedCount++;
    } else if (pinned !== combinedSha256) {
      state = "stale";
      staleCount++;
    }

    bindingResults.push({
      exhibit: binding.exhibit,
      produced_by_job: binding.produced_by_job || null,
      output_files: outputFiles,
      current_output_sha256: missing.length === 0 && outputFiles.length > 0 ? combinedSha256 : null,
      pinned_output_sha256: pinned || null,
      missing_files: missing,
      file_hashes: hashes,
      state,
    });
  }

  const sourceInfo = await hashFilesCombinedFromStore(store, chapter.sources || []);
  const supplementInfo = await hashFilesCombinedFromStore(store, chapter.supplements || []);

  const sourceChanged = Boolean(
    chapter.verified_source_sha256 &&
      chapter.verified_source_sha256 !== sourceInfo.combinedSha256,
  );
  const isStale = sourceChanged || staleCount > 0 || chapter.status === "stale";
  return {
    chapterId: chapter.id,
    sourcesCombinedSha256: sourceInfo.combinedSha256,
    supplementsCombinedSha256: supplementInfo.combinedSha256,
    missingSources: sourceInfo.missing,
    missingSupplements: supplementInfo.missing,
    bindings: bindingResults,
    staleCount,
    missingOutputCount,
    unpinnedCount,
    isStale,
  };
}

export function buildChapterCacheKeyPayload({
  chapterId,
  sourcesSha256,
  supplementsSha256,
  checks,
  engineHash,
  leanSha256,
  rootDocSha256 = "",
}: ChapterCacheKeyParams): string {
  const normalizedChecks = [...(checks || [])].toSorted().join(",");
  return JSON.stringify({
    chapterId,
    sourcesSha256,
    supplementsSha256,
    checks: normalizedChecks,
    engineHash,
    leanSha256,
    rootDocSha256,
  });
}

export async function computeChapterCacheKeyAsync(
  params: ChapterCacheKeyParams,
): Promise<string> {
  return sha256TextAsync(buildChapterCacheKeyPayload(params));
}
