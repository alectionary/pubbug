/**
 * Shared browser-pure dissertation workspace constants and TypeScript interfaces.
 * Zero `node:*` imports, zero `Buffer`, zero `process.*` — shared by `/author-review`
 * (IndexedDB / FileSystemDirectoryHandle) and `pubbug dissertation` (Node CLI).
 */

export const MANIFEST_FILENAME = "thesis.yaml";
export const STATE_DIRNAME = ".thesis-workbench";

export type WorkflowMode = "author_draft" | "external_replication";

export type ChapterStatus =
  | "planned"
  | "drafting"
  | "ready"
  | "verified"
  | "stale";

export type DisagreementStatus =
  | "open"
  | "fixed_in_prose"
  | "fixed_in_code"
  | "explained"
  | "deferred";

export type BindingState =
  | "in_sync"
  | "stale"
  | "upstream_stale"
  | "missing_output"
  | "unpinned";

export type JobLineageState =
  | "in_sync"
  | "upstream_stale"
  | "missing_inputs"
  | "never_run";

export const VALID_MODES: ReadonlySet<string> = new Set<WorkflowMode>([
  "author_draft",
  "external_replication",
]);

export const VALID_CHAPTER_STATUSES: ReadonlySet<string> = new Set<ChapterStatus>([
  "planned",
  "drafting",
  "ready",
  "verified",
  "stale",
]);

export const VALID_DISAGREEMENT_STATUSES: ReadonlySet<string> = new Set<DisagreementStatus>([
  "open",
  "fixed_in_prose",
  "fixed_in_code",
  "explained",
  "deferred",
]);

export interface ExhibitBinding {
  exhibit: string;
  produced_by_job?: string | null | undefined;
  output_files: string[];
  pinned_output_sha256?: string | null | undefined;
}

export interface EvaluatedBinding extends ExhibitBinding {
  produced_by_job: string | null;
  current_output_sha256: string | null;
  pinned_output_sha256: string | null;
  missing_files: string[];
  file_hashes: Record<string, string>;
  state: BindingState;
  upstream_state?: JobLineageState | null | undefined;
  upstream_job_id?: string | null | undefined;
}

export interface ChapterEntry {
  id: string;
  title?: string | undefined;
  status: string;
  sources: string[];
  supplements: string[];
  checks?: string[] | undefined;
  bindings: ExhibitBinding[];
  lean_dirs?: string[] | undefined;
  segment_id?: string | undefined;
  verified_at?: string | undefined;
  verified_source_sha256?: string | undefined;
}

export interface JobRehearsalSummary {
  deterministic?: boolean | undefined;
  runs?: number | undefined;
  diff_files?: string[] | undefined;
  rehearsed_at?: string | undefined;
  checked_at?: string | undefined;
  checkedAt?: string | undefined;
  ran_at?: string | undefined;
  ranAt?: string | undefined;
}

export interface ComputeJob {
  id: string;
  chapter: string;
  runtime?: string | undefined;
  command: string[];
  inputs: string[];
  depends?: string[] | undefined;
  outputs: string[];
  design_count?: number | undefined;
  run_count?: number | undefined;
  seeds_detected?: boolean | undefined;
  last_run_at?: string | undefined;
  last_exit_code?: number | undefined;
  last_inputs_sha256?: string | undefined;
  last_command_sha256?: string | undefined;
  last_rehearsal?: JobRehearsalSummary | undefined;
}

export interface DisagreementHypothesis {
  side?: string | undefined;
  statement?: string | undefined;
  tested?: boolean | undefined;
  outcome?: string | undefined;
}

export interface DisagreementEntry {
  id: string;
  chapter?: string | undefined;
  exhibit?: string | undefined;
  reported?: string | undefined;
  computed?: string | undefined;
  status: string;
  resolution?: string | undefined;
  source_detector?: string | undefined;
  hypotheses?: DisagreementHypothesis[] | undefined;
  evidence_image?: string | undefined;
  evidence_caption?: string | undefined;
  page?: number | undefined;
  source_file?: string | undefined;
  ai_assisted?: boolean | undefined;
  by?: string | undefined;
  decision?: { by?: string | undefined; summary?: string | undefined } | undefined;
}

export interface BlockerEntry {
  id?: string | undefined;
  chapter?: string | undefined;
  kind?: string | undefined;
  source_path?: string | undefined;
  fallback?: string | undefined;
  reason?: string | undefined;
  sufficient_statistics?: unknown;
  source_detector?: string | undefined;
  ai_assisted?: boolean | undefined;
  by?: string | undefined;
  decision?: { by?: string | undefined; summary?: string | undefined } | undefined;
}

export interface AiHistoryEntry {
  applied_at?: string | undefined;
  appliedAt?: string | undefined;
  backend?: string | undefined;
  summary?: string | undefined;
  files_written?: number | undefined;
  files?: string[] | undefined;
  filesWritten?: string[] | undefined;
  jobs?: string[] | undefined;
  disagreements?: string[] | undefined;
  blockers?: string[] | undefined;
  downgraded_count?: number | undefined;
  downgradedCount?: number | undefined;
}

export interface EngineManifestConfig {
  provider?: string | undefined;
  pubbug_bin?: string | undefined;
  allow_network: boolean;
  pubbug_version?: string | undefined;
  engine_hash?: string | undefined;
}

export interface ExpectedSampleInvariant {
  label: string;
  n: number;
  chapters: string[];
}

export interface ThesisManifest {
  schema_version: number;
  version?: number | undefined;
  title: string;
  author: string;
  doi?: string | undefined;
  mode: WorkflowMode;
  root_document: string;
  engine: EngineManifestConfig;
  chapters: ChapterEntry[];
  jobs: ComputeJob[];
  invariants: {
    expected_samples: ExpectedSampleInvariant[];
    allow_partial_chapters: boolean;
  };
  disagreements: DisagreementEntry[];
  blockers: BlockerEntry[];
  ai_history?: AiHistoryEntry[] | undefined;
}

export interface EngineInfo {
  name: string;
  pubbugVersion: string;
  engineHash: string;
  schemaVersion: number;
  capabilities: string[];
  resolvedPath: string;
}

export interface PubBugEngineAdapter {
  getEngineInfo(): Promise<EngineInfo>;
  dissertationInventory(filePath: string): Promise<unknown>;
  dissertationAudit(
    filePath: string,
    options?: { chapterIds?: string[]; planPath?: string },
  ): Promise<{ exitCode: number; report: unknown }>;
  verifyPath(
    targetPath: string,
  ): Promise<{ exitCode: number; report: Record<string, unknown>; stderr: string }>;
  validateCoverage(
    inventoryPath: string | null | undefined,
    options?: {
      planPath?: string;
      disagreementsPath?: string;
      availabilityPath?: string;
      mode?: string;
    },
  ): Promise<{ exitCode: number; validation: Record<string, unknown> }>;
  leanAudit(
    leanDir: string,
    options?: { inventoryPath?: string; theoremMapPath?: string; strict?: boolean },
  ): Promise<{ exitCode: number; report: Record<string, unknown> }>;
  pdfLinksAudit(
    pdfPath: string,
    options?: {
      strict?: boolean;
      flagMutableGitBlobs?: boolean;
      checkUnresolvedTexTokens?: boolean;
    },
  ): Promise<{ exitCode: number; report: Record<string, unknown> }>;
}

export interface IncomingBundle {
  schema?: string | undefined;
  summary?: string | undefined;
  files?: Array<{ path: string; content: string }> | undefined;
  jobs?: Array<Record<string, unknown>> | undefined;
  bindings?: Array<Record<string, unknown>> | undefined;
  disagreements?: Array<Record<string, unknown>> | undefined;
  blockers?: Array<Record<string, unknown>> | undefined;
}

export interface WorkspaceStore {
  exists(relPath: string): Promise<boolean>;
  readBytes(relPath: string): Promise<Uint8Array | null>;
  readText(relPath: string): Promise<string | null>;
  writeText?(relPath: string, content: string): Promise<void>;
  writeBytes?(relPath: string, bytes: Uint8Array): Promise<void>;
  listFiles?(): Promise<string[]>;
  sha256?(relPath: string): Promise<string | null>;
  hasSync?(relPath: string): boolean;
}

export interface ChapterStaleness {
  chapterId: string;
  sourcesCombinedSha256: string;
  supplementsCombinedSha256: string;
  missingSources: string[];
  missingSupplements: string[];
  bindings: EvaluatedBinding[];
  staleCount: number;
  missingOutputCount: number;
  unpinnedCount: number;
  upstreamStaleCount?: number | undefined;
  isStale: boolean;
  jobLineage?: JobLineageResult[] | undefined;
}

export interface JobLineageResult {
  jobId: string;
  chapter: string;
  state: JobLineageState;
  inputsChanged: boolean;
  commandChanged: boolean;
  currentInputsSha256: string;
  pinnedInputsSha256: string | null;
  currentCommandSha256: string;
  pinnedCommandSha256: string | null;
  missingInputs: string[];
}

export interface SkippedSectionSpan {
  id: string;
  title: string;
  startPage: number;
  endPage: number;
  pageCount: number;
}

export interface PageCoverageSummary {
  source?: string | undefined;
  sources?: string[] | undefined;
  totalPages: number;
  skippedPages: number;
  auditedPages: number;
  skippedRatio: number;
  skippedPct: number;
  skippedSections: SkippedSectionSpan[];
}

export interface CoverageWarning {
  code: "high_skipped_pages";
  severity: "HIGH";
  skippedPages: number;
  totalPages: number;
  skippedPct: number;
  thresholdPct: number;
  sources: string[];
  skippedSections: SkippedSectionSpan[];
  message: string;
}

export interface ChapterBindingCoverage {
  chapterId: string;
  detectedCount: number;
  boundCount: number;
  unboundCount: number;
  coverageRatio: number | null;
  boundExhibits: string[];
  unboundExhibits: string[];
}

export interface ProjectBindingCoverage {
  detectedCount: number;
  boundCount: number;
  unboundCount: number;
  coverageRatio: number | null;
  chapters: ChapterBindingCoverage[];
}

export interface PreflightFinding {
  file: string;
  line: number;
  rule: string;
  category: "defect" | "normalization";
  severity: "P0" | "P1" | "P2" | "P3";
  message: string;
  losslessFixHint: string;
}

export interface ProjectPreflightReport {
  scannedFiles: string[];
  findings: PreflightFinding[];
  summary: {
    total: number;
    defects: number;
    normalizations: number;
    p0: number;
    p1: number;
    p2: number;
    p3: number;
  };
}

export interface CheckFinding {
  id?: string | undefined;
  chapterId?: string | undefined;
  page?: number | undefined;
  source?: string | undefined;
  detector: string;
  severity: string;
  label: string;
  excerpt?: string | undefined;
  rawMatch?: string | undefined;
  explanation?: string | undefined;
  assumption?: string | undefined;
  proof?: unknown;
}

export interface SampleAlert {
  chapterId: string;
  kind: string;
  severity: string;
  label?: string | undefined;
  expectedN?: number | undefined;
  observedNs?: number[] | undefined;
  message: string;
}

export interface ChapterInventorySnapshot {
  items?: Array<Record<string, unknown>> | undefined;
  statements?: Array<Record<string, unknown>> | undefined;
  seeds?: Array<Record<string, unknown>> | undefined;
  chapters?: Array<Record<string, unknown>> | undefined;
  summary?: Record<string, unknown> | undefined;
}

export interface RawChapterReportSummary {
  totals?: {
    totalPages?: number | undefined;
    skippedPages?: number | undefined;
    consistentChecks?: number | undefined;
    totalFlags?: number | undefined;
  } | undefined;
  auditedAt?: string | undefined;
  filteredChapterIds?: string[] | undefined;
  batched?: boolean | undefined;
  pageCoverage?: PageCoverageSummary | undefined;
}

export interface LastCheckChapter {
  chapterId: string;
  title?: string | undefined;
  status?: string | undefined;
  skipped?: boolean | undefined;
  skipReason?: string | undefined;
  cached?: boolean | undefined;
  cacheKey?: string | undefined;
  staleness?: ChapterStaleness | undefined;
  bindingCoverage?: ChapterBindingCoverage | undefined;
  totalFlags: number;
  consistentChecks?: number | undefined;
  extractionWarnings?: unknown[] | undefined;
  findings?: CheckFinding[] | undefined;
  inventory?: ChapterInventorySnapshot | null | undefined;
  rawReports?: Record<string, RawChapterReportSummary> | undefined;
  checkedAt?: string | undefined;
}

export interface LastCheckReport {
  projectDir?: string | undefined;
  title?: string | undefined;
  mode?: WorkflowMode | undefined;
  checkedAt?: string | undefined;
  engine?: EngineInfo | {
    pubbugVersion?: string | undefined;
    engineHash?: string | undefined;
  } | undefined;
  chapters?: LastCheckChapter[] | undefined;
  preflight?: ProjectPreflightReport | undefined;
  coverage_warning?: CoverageWarning | null | undefined;
  rollup?: {
    exhibitsTotal?: number | undefined;
    statementsTotal?: number | undefined;
    seedsTotal?: number | undefined;
    totalFlags?: number | undefined;
    totalConsistentChecks?: number | undefined;
    totalStaleBindings?: number | undefined;
    sampleAlerts?: SampleAlert[] | undefined;
    extractionWarnings?: unknown[] | undefined;
    bindingCoverage?: ProjectBindingCoverage | undefined;
    pageCoverage?: PageCoverageSummary | undefined;
    coverage_warning?: CoverageWarning | null | undefined;
  } | undefined;
}

export interface StatusChapter extends ChapterEntry {
  declaredStatus?: string | undefined;
  staleness: ChapterStaleness;
  bindingCoverage?: ChapterBindingCoverage | undefined;
  openDisagreements: number;
  blockers?: number | undefined;
  verifiedAt?: string | null | undefined;
}

export interface WorkspaceStatus {
  projectDir?: string | undefined;
  manifestPath?: string | undefined;
  manifest: Partial<ThesisManifest> & {
    title?: string | undefined;
    author?: string | undefined;
    mode?: string | undefined;
    jobs?: ComputeJob[] | undefined;
    disagreements?: DisagreementEntry[] | undefined;
    blockers?: BlockerEntry[] | undefined;
    ai_history?: AiHistoryEntry[] | undefined;
  };
  chapters: StatusChapter[];
  lastCheck?: LastCheckReport | null | undefined;
  validation?: { valid: boolean; errors: string[] } | undefined;
  bindingCoverage?: ProjectBindingCoverage | null | undefined;
  pageCoverage?: PageCoverageSummary | null | undefined;
  coverage_warning?: CoverageWarning | null | undefined;
  summary: {
    totalChapters: number;
    verified: number;
    stale: number;
    upstreamStaleBindings?: number | undefined;
    drafting: number;
    ready: number;
    planned: number;
    openDisagreements: number;
    totalBlockers?: number | undefined;
  };
}
