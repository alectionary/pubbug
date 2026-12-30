/**
 * Browser-pure upstream compute-lineage DAG evaluator built on WorkspaceStore
 * + Web Crypto SHA-256 (ZERO `node:*` imports).
 */
import type {
  ChapterStaleness,
  ComputeJob,
  EvaluatedBinding,
  JobLineageResult,
  JobLineageState,
  WorkspaceStore,
} from "./types";
import { hashFilesCombinedFromStore } from "./hash-graph-core";
import { normalizeRelPath, sha256TextAsync } from "./workspace-store";

const UPSTREAM_SEVERITY: Record<JobLineageState, number> = {
  upstream_stale: 3,
  missing_inputs: 2,
  never_run: 1,
  in_sync: 0,
};

export interface JobInputHashResult {
  inputsSha256: string;
  commandSha256: string;
  inputHashes: Record<string, string>;
  missingInputs: string[];
  inputFiles: string[];
}

function collectJobInputFiles(job: Partial<ComputeJob> | null | undefined): string[] {
  const combined = [
    ...(Array.isArray(job?.inputs) ? job.inputs : []),
    ...(Array.isArray(job?.depends) ? job.depends : []),
  ]
    .filter(Boolean)
    .map(String);
  return [...new Set(combined)].toSorted();
}

export async function hashJobInputsAndCommandFromStore(
  store: WorkspaceStore,
  job: Partial<ComputeJob> | null | undefined,
): Promise<JobInputHashResult> {
  const inputFiles = collectJobInputFiles(job);
  const { combinedSha256, hashes, missing } = await hashFilesCombinedFromStore(store, inputFiles);
  const normalizedCommand = Array.isArray(job?.command) ? job.command.map(String) : [];
  const commandSha256 = await sha256TextAsync(JSON.stringify(normalizedCommand));

  return {
    inputsSha256: combinedSha256,
    commandSha256,
    inputHashes: hashes,
    missingInputs: missing,
    inputFiles,
  };
}

export async function evaluateJobLineageFromStore(
  store: WorkspaceStore,
  job: Partial<ComputeJob> | null | undefined,
): Promise<JobLineageResult> {
  const { inputsSha256, commandSha256, missingInputs } = await hashJobInputsAndCommandFromStore(
    store,
    job,
  );

  const pinnedInputsSha256 = job?.last_inputs_sha256 ? String(job.last_inputs_sha256) : null;
  const pinnedCommandSha256 = job?.last_command_sha256 ? String(job.last_command_sha256) : null;
  const inputsChanged = Boolean(pinnedInputsSha256 && pinnedInputsSha256 !== inputsSha256);
  const commandChanged = Boolean(pinnedCommandSha256 && pinnedCommandSha256 !== commandSha256);

  let state: JobLineageState = "in_sync";
  if (missingInputs.length > 0) {
    state = "missing_inputs";
  } else if (!job?.last_run_at && !pinnedInputsSha256 && !pinnedCommandSha256) {
    state = "never_run";
  } else if (inputsChanged || commandChanged) {
    state = "upstream_stale";
  }

  return {
    jobId: job?.id || "",
    chapter: job?.chapter || "",
    state,
    inputsChanged,
    commandChanged,
    currentInputsSha256: inputsSha256,
    pinnedInputsSha256,
    currentCommandSha256: commandSha256,
    pinnedCommandSha256,
    missingInputs,
  };
}

function findMatchingJobsForBinding(
  binding: EvaluatedBinding,
  jobs: ComputeJob[],
): ComputeJob[] {
  if (binding.produced_by_job) {
    const byId = jobs.find((j) => j.id === binding.produced_by_job);
    if (byId) return [byId];
  }

  const bindingOutputs = new Set(
    (binding.output_files || []).map(normalizeRelPath).filter(Boolean),
  );
  if (bindingOutputs.size === 0) return [];

  return jobs.filter((job) =>
    (job.outputs || []).some((out) => bindingOutputs.has(normalizeRelPath(out))),
  );
}

export async function attachUpstreamStalenessFromStore(
  store: WorkspaceStore,
  chapterStaleness: ChapterStaleness,
  jobs: ComputeJob[] = [],
): Promise<ChapterStaleness & { upstreamStaleCount: number; jobLineage: JobLineageResult[] }> {
  const jobList = Array.isArray(jobs) ? jobs : [];
  const originalBindings = Array.isArray(chapterStaleness.bindings)
    ? chapterStaleness.bindings
    : [];

  const relevantJobIds = new Set<string>();
  const bindingCandidates = originalBindings.map((binding) => {
    const matched = findMatchingJobsForBinding(binding, jobList);
    for (const job of matched) {
      relevantJobIds.add(job.id);
    }
    return matched;
  });

  if (chapterStaleness.chapterId) {
    for (const job of jobList) {
      if (job.chapter === chapterStaleness.chapterId) {
        relevantJobIds.add(job.id);
      }
    }
  }

  const lineageByJobId = new Map<string, JobLineageResult>();
  const jobLineage: JobLineageResult[] = [];
  for (const job of jobList) {
    if (!relevantJobIds.has(job.id) || lineageByJobId.has(job.id)) continue;
    const evaluated = await evaluateJobLineageFromStore(store, job);
    lineageByJobId.set(job.id, evaluated);
    jobLineage.push(evaluated);
  }

  let upstreamStaleCount = 0;
  let isStale = Boolean(chapterStaleness.isStale);

  const enrichedBindings: EvaluatedBinding[] = [];
  for (let idx = 0; idx < originalBindings.length; idx++) {
    const binding = originalBindings[idx];
    if (!binding) continue;
    const matchedJobs = bindingCandidates[idx] || [];
    let chosenLineage: JobLineageResult | null = null;

    for (const job of matchedJobs) {
      const candidate = lineageByJobId.get(job.id);
      if (!candidate) continue;
      if (
        !chosenLineage ||
        UPSTREAM_SEVERITY[candidate.state] > UPSTREAM_SEVERITY[chosenLineage.state]
      ) {
        chosenLineage = candidate;
      }
    }

    const upstreamState = chosenLineage ? chosenLineage.state : null;
    const upstreamJobId = chosenLineage ? chosenLineage.jobId : null;
    let nextState = binding.state;

    if (upstreamState === "upstream_stale") {
      upstreamStaleCount++;
      if (binding.state === "in_sync") {
        nextState = "upstream_stale";
        isStale = true;
      }
    } else if (
      upstreamState === "missing_inputs" &&
      (binding.state === "in_sync" || binding.state === "unpinned")
    ) {
      upstreamStaleCount++;
    }

    enrichedBindings.push({
      ...binding,
      state: nextState,
      upstream_state: upstreamState,
      upstream_job_id: upstreamJobId,
    });
  }

  return {
    ...chapterStaleness,
    bindings: enrichedBindings,
    upstreamStaleCount,
    isStale,
    jobLineage,
  };
}
