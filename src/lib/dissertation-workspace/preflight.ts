import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { hashFilesCombined } from "./hash-graph";
import { NodeWorkspaceStore } from "./node-workspace-store";
import {
  buildCleanRehearsalEnv as buildCleanRehearsalEnvCore,
  isSupportedScript,
  scanProjectPreflightFromStore,
  scanScriptPreflightPure,
  SUPPORTED_SCRIPT_EXTENSIONS,
} from "./preflight-core";
import type {
  ComputeJob,
  PreflightFinding,
  ProjectPreflightReport,
  WorkspaceStore,
} from "./types";
import { isWorkspaceStore } from "./workspace-store";

const execFileAsync = promisify(execFile);

export {
  isSupportedScript,
  scanProjectPreflightFromStore,
  scanScriptPreflightPure,
  SUPPORTED_SCRIPT_EXTENSIONS,
};

export interface RehearsalRunSummary {
  runNumber: number;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  exitCode: number;
  combinedSha256: string;
  hashes: Record<string, string>;
  missingOutputs: string[];
  stdoutTail: string;
  stderrTail: string;
}

export interface JobRehearsalResult {
  jobId: string;
  chapter: string;
  deterministic: boolean;
  run1: RehearsalRunSummary;
  run2: RehearsalRunSummary;
  diffFiles: string[];
  envPolicy: {
    TZ: string;
    LC_ALL: string;
    LANG: string;
    PYTHONHASHSEED: string;
    networkProxiesStripped: boolean;
  };
  rehearsedAt: string;
}

function findRepoRoot(startDir: string): string | null {
  let cur = resolve(startDir);
  for (let i = 0; i < 5; i++) {
    if (existsSync(resolve(cur, ".git"))) return cur;
    const parent = resolve(cur, "..");
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

function makeDiskRefChecker(projectDir: string): (refPath: string) => boolean {
  const roots = [projectDir];
  const repoRoot = findRepoRoot(projectDir);
  if (repoRoot && repoRoot !== resolve(projectDir)) {
    roots.push(repoRoot);
  }
  return (refPath: string) => roots.some((baseDir) => existsSync(resolve(baseDir, refPath)));
}

export function scanScriptPreflight(
  relPath: string,
  content: string,
  options: { projectDir?: string | null; fileExists?: ((refPath: string) => boolean) | null } = {},
): PreflightFinding[] {
  const checker =
    typeof options.fileExists === "function"
      ? options.fileExists
      : options.projectDir
        ? makeDiskRefChecker(options.projectDir)
        : null;
  return scanScriptPreflightPure(relPath, content, { fileExists: checker });
}

export async function scanProjectPreflight(
  projectDirOrStore: string | WorkspaceStore,
  relPaths: string[],
): Promise<ProjectPreflightReport> {
  if (isWorkspaceStore(projectDirOrStore)) {
    return scanProjectPreflightFromStore(projectDirOrStore, relPaths);
  }
  const rootDir = resolve(projectDirOrStore);
  const store = new NodeWorkspaceStore(rootDir);
  return scanProjectPreflightFromStore(store, relPaths, {
    fileExists: makeDiskRefChecker(rootDir),
  });
}

export function buildCleanRehearsalEnv(
  baseEnv: Record<string, string | undefined> = process.env,
): Record<string, string | undefined> {
  return buildCleanRehearsalEnvCore(baseEnv);
}

async function executeRehearsalOnce(
  rootDir: string,
  command: string[],
  outputs: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
  runNumber: number,
): Promise<RehearsalRunSummary> {
  const startedAt = new Date().toISOString();
  const t0 = Date.now();

  let exitCode = 0;
  let stdout = "";
  let stderr = "";
  try {
    const exe = command[0] ?? "";
    const cmdArgs = command.slice(1);
    const res = await execFileAsync(exe, cmdArgs, {
      cwd: rootDir,
      env,
      timeout: timeoutMs,
      maxBuffer: 32 * 1024 * 1024,
    });
    stdout = res.stdout;
    stderr = res.stderr;
  } catch (err: unknown) {
    const rec = err as { code?: unknown; stdout?: unknown; stderr?: unknown; message?: unknown };
    exitCode = typeof rec?.code === "number" ? rec.code : 1;
    stdout = typeof rec?.stdout === "string" ? rec.stdout : "";
    stderr =
      typeof rec?.stderr === "string"
        ? rec.stderr
        : typeof rec?.message === "string"
          ? rec.message
          : String(err);
  }

  const durationMs = Date.now() - t0;
  const finishedAt = new Date().toISOString();
  const hashed = await hashFilesCombined(rootDir, outputs);

  return {
    runNumber,
    startedAt,
    finishedAt,
    durationMs,
    exitCode,
    combinedSha256: hashed.combinedSha256,
    hashes: hashed.hashes,
    missingOutputs: hashed.missing,
    stdoutTail: stdout.slice(-4000),
    stderrTail: stderr.slice(-4000),
  };
}

/**
 * Clean twice-run determinism rehearsal for a declared compute job.
 */
export async function rehearseJobDeterminism(
  projectDir: string,
  job: ComputeJob,
  options: { approve?: boolean; timeoutMs?: number } = {},
): Promise<JobRehearsalResult> {
  const approve = Boolean(options.approve);
  const timeoutMs = options.timeoutMs ?? 10 * 60 * 1000;
  const jobId = job?.id || "unknown";
  if (!approve) {
    throw new Error(
      `Refusing to rehearse job "${jobId}" without explicit approval. Re-run with approve: true after inspecting the command.`,
    );
  }
  if (!job || !Array.isArray(job.command) || job.command.length === 0 || !job.command[0]) {
    throw new Error(`Job "${jobId}" must declare a non-empty command array before rehearsal.`);
  }

  const rootDir = resolve(projectDir);
  const outputs: string[] = [...new Set((job.outputs || []).filter(Boolean))].toSorted();
  const env = buildCleanRehearsalEnv(process.env) as unknown as NodeJS.ProcessEnv;

  const run1 = await executeRehearsalOnce(rootDir, job.command, outputs, env, timeoutMs, 1);
  const run2 = await executeRehearsalOnce(rootDir, job.command, outputs, env, timeoutMs, 2);

  const diffFiles: string[] = [];
  for (const rel of outputs) {
    const h1 = run1.hashes[rel];
    const h2 = run2.hashes[rel];
    if (!h1 || !h2 || h1 !== h2) {
      diffFiles.push(rel);
    }
  }

  const deterministic =
    run1.exitCode === 0 &&
    run2.exitCode === 0 &&
    outputs.length > 0 &&
    diffFiles.length === 0 &&
    run1.missingOutputs.length === 0 &&
    run2.missingOutputs.length === 0;

  return {
    jobId: job.id,
    chapter: job.chapter || "",
    deterministic,
    run1,
    run2,
    diffFiles,
    envPolicy: {
      TZ: "UTC",
      LC_ALL: "C",
      LANG: "C",
      PYTHONHASHSEED: "0",
      networkProxiesStripped: true,
    },
    rehearsedAt: new Date().toISOString(),
  };
}
