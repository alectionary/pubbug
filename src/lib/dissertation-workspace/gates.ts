import { existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  auditIncomingBundleFromStore,
  auditIncomingBundlePure,
  BUNDLE_SCHEMA,
  evaluateTwoHypothesisRubric,
  scanOutboundEgress,
  type BundleAuditResult,
} from "./gates-core";
import type { IncomingBundle, ThesisManifest, WorkspaceStore } from "./types";
import { isWorkspaceStore } from "./workspace-store";

export {
  auditIncomingBundleFromStore,
  auditIncomingBundlePure,
  BUNDLE_SCHEMA,
  evaluateTwoHypothesisRubric,
  scanOutboundEgress,
};

function alwaysFalse(_outRel: string): boolean {
  return false;
}

/**
 * Audits an incoming THESIS_WORKBENCH_BUNDLE_V1 payload before application.
 * Accepts either a filesystem projectDir string or a WorkspaceStore with hasSync().
 */
export function auditIncomingBundle(
  projectDirOrStore: string | WorkspaceStore | null | undefined,
  bundle: IncomingBundle,
  manifest: Partial<ThesisManifest> = {},
): BundleAuditResult {
  let fileExists: (outRel: string) => boolean = alwaysFalse;
  if (isWorkspaceStore(projectDirOrStore) && typeof projectDirOrStore.hasSync === "function") {
    fileExists = (outRel) => Boolean(projectDirOrStore.hasSync?.(outRel));
  } else if (projectDirOrStore && typeof projectDirOrStore === "string") {
    const rootDir = resolve(projectDirOrStore);
    fileExists = (outRel) => existsSync(resolve(rootDir, outRel));
  }
  return auditIncomingBundlePure(bundle, manifest, { fileExists });
}
