import {
  attachUpstreamStalenessFromStore,
  evaluateJobLineageFromStore,
  hashJobInputsAndCommandFromStore,
  type JobInputHashResult,
} from "./lineage-core";
import { NodeWorkspaceStore } from "./node-workspace-store";
import type {
  ChapterStaleness,
  ComputeJob,
  JobLineageResult,
  WorkspaceStore,
} from "./types";
import { isWorkspaceStore } from "./workspace-store";

export {
  attachUpstreamStalenessFromStore,
  evaluateJobLineageFromStore,
  hashJobInputsAndCommandFromStore,
};

function toStore(projectDirOrStore: string | WorkspaceStore): WorkspaceStore {
  return isWorkspaceStore(projectDirOrStore)
    ? projectDirOrStore
    : new NodeWorkspaceStore(projectDirOrStore);
}

export async function hashJobInputsAndCommand(
  projectDirOrStore: string | WorkspaceStore,
  job: ComputeJob,
): Promise<JobInputHashResult> {
  return hashJobInputsAndCommandFromStore(toStore(projectDirOrStore), job);
}

export async function evaluateJobLineage(
  projectDirOrStore: string | WorkspaceStore,
  job: ComputeJob,
): Promise<JobLineageResult> {
  return evaluateJobLineageFromStore(toStore(projectDirOrStore), job);
}

export async function attachUpstreamStaleness(
  projectDirOrStore: string | WorkspaceStore,
  chapterStaleness: ChapterStaleness,
  jobs: ComputeJob[] = [],
): Promise<ChapterStaleness> {
  return attachUpstreamStalenessFromStore(toStore(projectDirOrStore), chapterStaleness, jobs);
}
