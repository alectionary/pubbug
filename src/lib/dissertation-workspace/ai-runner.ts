import { execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, extname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { applyBundle, BUNDLE_SCHEMA, extractBundleFromText } from "./ai-helper";
import { DEFAULT_DOSSIER_FILENAME } from "./dossier";
import { STATE_DIRNAME } from "./manifest";
import { getProjectStatus } from "./orchestrator";
import type { PubBugEngineAdapter, WorkspaceStatus } from "./types";

const execFileAsync = promisify(execFile);

const SETTINGS_DIR = join(homedir(), ".thesis-workbench");
const SETTINGS_FILE = join(SETTINGS_DIR, "settings.json");

export interface HarnessInvocation {
  cmd: string;
  args: string[];
  stdin: string | null;
}

export interface HarnessSpec {
  id: string;
  name: string;
  binaries: string[];
  streamFormat?: string;
  buildInvocation(binPath: string, prompt: string): HarnessInvocation;
}

export interface AiSettings {
  geminiApiKey?: string;
  geminiModel?: string;
  preferredHarness?: string;
}

export interface DetectedHarness {
  id: string;
  name: string;
  kind: "harness";
  path: string;
}

interface NeedsSetupError extends Error {
  needsSetup?: boolean;
}

export const HARNESS_SPECS: HarnessSpec[] = [
  {
    id: "antigravity",
    name: "Google Antigravity (Gemini)",
    binaries: ["agy"],
    streamFormat: "agy-ndjson",
    buildInvocation(binPath: string, prompt: string): HarnessInvocation {
      return {
        cmd: binPath,
        args: [
          "-p",
          prompt,
          "--disable-slash-commands",
          "--effort",
          "medium",
          "--output-format",
          "stream-json",
        ],
        stdin: null,
      };
    },
  },
  {
    id: "gemini",
    name: "Gemini CLI",
    binaries: ["gemini"],
    buildInvocation(binPath: string, prompt: string): HarnessInvocation {
      return { cmd: binPath, args: ["-p", prompt], stdin: null };
    },
  },
  {
    id: "claude",
    name: "Claude Code",
    binaries: ["claude"],
    buildInvocation(binPath: string, prompt: string): HarnessInvocation {
      return { cmd: binPath, args: ["-p"], stdin: prompt };
    },
  },
  {
    id: "codex",
    name: "Codex",
    binaries: ["codex"],
    buildInvocation(binPath: string, prompt: string): HarnessInvocation {
      return { cmd: binPath, args: ["exec", "-"], stdin: prompt };
    },
  },
  {
    id: "grokbuild",
    name: "GrokBuild",
    binaries: ["grokbuild", "grok"],
    buildInvocation(binPath: string, prompt: string): HarnessInvocation {
      return { cmd: binPath, args: ["-p", prompt], stdin: null };
    },
  },
  {
    id: "opencode",
    name: "OpenCode",
    binaries: ["opencode"],
    buildInvocation(binPath: string, prompt: string): HarnessInvocation {
      return { cmd: binPath, args: ["run", prompt], stdin: null };
    },
  },
];

export async function loadSettings(settingsPath = SETTINGS_FILE): Promise<AiSettings> {
  try {
    const raw = await readFile(settingsPath, "utf8");
    return JSON.parse(raw) as AiSettings;
  } catch {
    return {};
  }
}

export async function saveSettings(
  patch: Partial<AiSettings>,
  settingsPath = SETTINGS_FILE,
): Promise<AiSettings> {
  const dir = resolve(settingsPath, "..");
  await mkdir(dir, { recursive: true });
  const prev = await loadSettings(settingsPath);
  const next: AiSettings = { ...prev, ...patch };
  await writeFile(settingsPath, JSON.stringify(next, null, 2), "utf8");
  try {
    await chmod(settingsPath, 0o600);
  } catch {
    // Windows ignores POSIX chmod
  }
  return next;
}

let cachedSearchPath: string | null = null;

async function getFullSearchPath(): Promise<string> {
  if (cachedSearchPath) return cachedSearchPath;
  const home = homedir();
  const extraDirs =
    process.platform === "win32"
      ? [
          join(home, ".local", "bin"),
          join(process.env.APPDATA || join(home, "AppData", "Roaming"), "npm"),
          join(home, ".bun", "bin"),
        ]
      : [
          join(home, ".local", "bin"),
          join(home, ".claudia", "codex-app", "bin"),
          join(home, ".npm-global", "bin"),
          join(home, ".bun", "bin"),
          join(home, "Library", "pnpm"),
          join(home, "bin"),
          "/opt/homebrew/bin",
          "/usr/local/bin",
        ];

  let shellPath = "";
  if (process.platform !== "win32") {
    const userShell = process.env.SHELL || "/bin/zsh";
    try {
      const { stdout } = await execFileAsync(userShell, ["-lc", 'printf "%s" "$PATH"'], {
        timeout: 2500,
      });
      shellPath = stdout.trim();
    } catch {
      // ignore if login shell unavailable
    }
  }

  const parts = [
    ...shellPath.split(delimiter),
    ...(process.env.PATH || "").split(delimiter),
    ...extraDirs,
  ].filter(Boolean);

  cachedSearchPath = [...new Set(parts)].join(delimiter);
  return cachedSearchPath;
}

function resolveBinaryInPath(binName: string, searchPath: string): string | null {
  const exts = process.platform === "win32" ? [".cmd", ".exe", ".bat", ""] : [""];
  for (const dir of searchPath.split(delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const full = join(dir, `${binName}${ext}`);
      if (existsSync(full)) return full;
    }
  }
  return null;
}

export async function detectAiBackends(
  options: {
    settingsPath?: string;
    searchPath?: string;
    env?: Record<string, string | undefined>;
  } = {},
) {
  const settingsPath = options.settingsPath ?? SETTINGS_FILE;
  const env = options.env ?? process.env;
  const settings = await loadSettings(settingsPath);
  const searchPath =
    options.searchPath !== undefined ? options.searchPath : await getFullSearchPath();
  const harnesses: DetectedHarness[] = [];

  for (const spec of HARNESS_SPECS) {
    let foundPath: string | null = null;
    for (const bin of spec.binaries) {
      foundPath = resolveBinaryInPath(bin, searchPath);
      if (foundPath) break;
    }
    if (foundPath) {
      harnesses.push({
        id: spec.id,
        name: spec.name,
        kind: "harness",
        path: foundPath,
      });
    }
  }

  const envKey = env.GEMINI_API_KEY || env.GOOGLE_API_KEY || "";
  const savedKey = settings.geminiApiKey || "";
  const hasApiKey = Boolean(envKey || savedKey);

  const preferred = settings.preferredHarness || "";
  const defaultId =
    (preferred && harnesses.some((h) => h.id === preferred) && preferred) ||
    (preferred === "gemini_api" && hasApiKey && "gemini_api") ||
    harnesses[0]?.id ||
    (hasApiKey ? "gemini_api" : "none");

  return {
    configured: harnesses.length > 0 || hasApiKey,
    defaultBackend: defaultId,
    harnesses,
    hasGeminiApiKey: hasApiKey,
    geminiModel: settings.geminiModel || "gemini-2.5-flash",
  };
}

function buildAutonomousPrompt(
  status: WorkspaceStatus | null | undefined,
  options: { mode?: string } = {},
): string {
  const manifest = status?.manifest || {};
  const isExtended = options.mode === "extended";
  const chapterList = (manifest.chapters || [])
    .map((c) => `- ${c.id}: ${c.title} (status=${c.status}, sources=${(c.sources || []).join(", ")})`)
    .join("\n");
  const existingFindings = (status?.lastCheck?.chapters || [])
    .flatMap((c) =>
      (c.findings || []).map((f) => `- [${c.chapterId}] (${f.detector}) ${f.label}: ${f.excerpt || ""}`),
    )
    .slice(0, 40)
    .join("\n");
  const extendedInstructions = isExtended
    ? [
        "EXTENDED REPLICATION STUDY GOALS:",
        "- Locate every printed summary-statistic, descriptive (M/SD/N/skewness/kurtosis), ANOVA/regression, model-fit (chi2/df/CFI/RMSEA/AIC/BIC/SABIC), and correlation/covariance matrix table in the dissertation.",
        "- Digitize the key printed summary tables into clean CSV files under `simulation/` (summary statistics only — never raw participant rows).",
        "- Write a self-contained, zero-manual-intervention verification/replication script under `simulation/` (prefer Python 3 standard library or R `lavaan` if installed) that independently recomputes the reported test statistics, p-values, weighted subgroup means, SPSS skewness/kurtosis SEs, model-fit indices, and correlation-matrix positive definiteness, writing `outputs/comparison.csv` (and `outputs/matrix_checks.csv` when correlation/covariance matrices exist).",
        "- Register the compute job under `jobs` and bind the relevant tables under `bindings` so the user can execute & 2x-rehearse the replication study locally in one click.",
        "",
      ]
    : [];

  return [
    "You are an expert quantitative methodologist and reproducibility auditor running inside Thesis Workbench.",
    `Inspect the dissertation source file(s) in this project folder and return ONE JSON object matching ${BUNDLE_SCHEMA}.`,
    "",
    `Dissertation: ${manifest.title || "Untitled"}`,
    ...(manifest.doi ? [`DOI: ${manifest.doi}`] : []),
    `Mode: ${manifest.mode || "author_draft"}${isExtended ? " (Extended Replication Study)" : ""}`,
    `Chapters:\n${chapterList || "- (single document)"}`,
    existingFindings
      ? `Existing deterministic PubBug findings:\n${existingFindings}`
      : "No prior deterministic flags yet.",
    "",
    ...extendedInstructions,
    "STRICT SCIENTIFIC RULES:",
    '1. For every discrepancy or notable statistical claim you inspect, apply the Two-Hypothesis Rule: test Hypothesis 1 (side: "ours" — could an estimator difference, rounding rule, missing raw-data scaling factor, or formula choice explain it?) BEFORE Hypothesis 2 (side: "draft" — transcription or calculation error in the dissertation).',
    '2. Valid disagreement `status` values are strictly: "open", "explained", "fixed_in_prose", "fixed_in_code", or "deferred". Leave status as "open" for any discrepancy whose verification script has not been executed locally yet.',
    "3. Never fabricate computed numbers from models you did not execute. If a printed summary table (e.g. correlation matrix + SDs + N) allows refitting models in R (lavaan) or Python, write a clean self-contained script under `simulation/` + declare the job under `jobs` + bind its output CSV under `bindings`.",
    "4. Identify any software/data blockers (e.g. Mplus/SPSS raw data unavailable) and explicitly note whether printed sufficient statistics exist.",
    "5. Do NOT write or modify files directly on disk — simply inspect the files and end your reply with ONE fenced ```json block matching this exact schema (Thesis Workbench applies the bundle safely for the user):",
    "```json",
    JSON.stringify({
      schema: BUNDLE_SCHEMA,
      summary: "Concise 1-sentence summary of what you audited and created",
      files: [
        {
          path: "simulation/refit.R",
          content: "# Optional self-contained R/Python refit script or extracted CSV",
        },
      ],
      jobs: [
        {
          id: "refit-r",
          chapter: manifest.chapters?.[0]?.id || "ch-1",
          command: ["Rscript", "simulation/refit.R"],
          inputs: ["simulation/refit.R"],
          outputs: ["outputs/comparison.csv"],
          design_count: 1,
          run_count: 0,
        },
      ],
      bindings: [
        {
          chapter: manifest.chapters?.[0]?.id || "ch-1",
          exhibit: "Model Fit Table",
          produced_by_job: "refit-r",
          output_files: ["outputs/comparison.csv"],
        },
      ],
      disagreements: [
        {
          id: "dis-1",
          chapter: manifest.chapters?.[0]?.id || "ch-1",
          exhibit: "Exact table or page",
          reported: "Value printed in dissertation",
          computed: "Recomputed value or formula check",
          status: "open",
          hypotheses: [
            {
              side: "ours",
              statement: "Hypothesis 1 (check our assumptions/formula first)",
              tested: true,
              outcome: "Result",
            },
            {
              side: "draft",
              statement: "Hypothesis 2 (check dissertation text/table)",
              tested: true,
              outcome: "Result",
            },
          ],
          resolution: "Plain-English verdict",
        },
      ],
      blockers: [
        {
          id: "blk-1",
          chapter: manifest.chapters?.[0]?.id || "ch-1",
          kind: "engine_fallback",
          source_path: "Original software / unavailable raw data",
          fallback: "R lavaan / sufficient-statistics refit",
          sufficient_statistics: {
            found: true,
            what: "Printed summary table if found",
            sufficient: true,
            why: "What it can/cannot recover",
          },
          decision: {
            by: "ai-harness",
            date: new Date().toISOString().slice(0, 10),
            summary: "Recommended path",
          },
        },
      ],
    }),
    "```",
  ].join("\n");
}

function describeAgyTool(st: Record<string, unknown>): string {
  const toolInfo = (st.tool_info && typeof st.tool_info === "object" ? st.tool_info : {}) as {
    name?: string;
    parameters?: Record<string, unknown>;
  };
  const name = String(st.tool_name || toolInfo.name || "tool");
  const p = toolInfo.parameters || {};
  const rawPath =
    p.AbsolutePath || p.Path || p.TargetFile || p.DirectoryPath || p.SearchDirectory || "";
  const shortPath = rawPath ? String(rawPath).split(/[\\/]/).slice(-2).join("/") : "";

  if (name === "view_file" || name === "read_file") {
    return shortPath ? `Reading ${shortPath}` : "Reading dissertation file";
  }
  if (name === "list_dir" || name === "find_by_name") {
    return shortPath ? `Listing files in ${shortPath}` : "Listing project files";
  }
  if (name === "grep_search") {
    return p.Query ? `Searching for "${String(p.Query).slice(0, 48)}"` : "Searching dissertation text";
  }
  if (name === "run_command") {
    const cmd = String(p.CommandLine || "").trim().replace(/\s+/g, " ");
    return cmd
      ? `Running: ${cmd.slice(0, 72)}${cmd.length > 72 ? "…" : ""}`
      : "Running local inspection command";
  }
  if (
    name === "write_to_file" ||
    name === "replace_file_content" ||
    name === "multi_replace_file_content"
  ) {
    return shortPath ? `Drafting ${shortPath}` : "Drafting update";
  }
  return `Using ${name.replace(/_/g, " ")}${shortPath ? ` (${shortPath})` : ""}`;
}

export interface SpawnRunnerOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdinText: string | null | undefined;
  timeoutMs?: number;
  idleTimeoutMs?: number;
  onProgress?: ((msg: string) => void) | undefined;
  onChild?: ((child: ChildProcess) => void) | undefined;
  streamFormat?: string;
}

export function runSpawnWithStdin(
  cmd: string,
  args: string[],
  options: SpawnRunnerOptions,
): Promise<{ exitCode: number | null; stdout: string; stderr: string }> {
  const timeoutMs = options.timeoutMs ?? 900_000;
  const idleTimeoutMs = options.idleTimeoutMs ?? 300_000;
  const streamFormat = options.streamFormat ?? "text";

  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(cmd, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    options.onChild?.(child);
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let settled = false;
    let ndjsonBuf = "";
    let finalResponseFromJson = "";
    let streamedText = "";
    let lastLoggedStepKey = "";
    let loggedResponseStart = false;
    let nextStreamMilestone = 1500;

    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        clearTimeout(hardTimer);
        child.kill("SIGTERM");
        rejectPromise(
          new Error(`Local harness had no activity for ${Math.round(idleTimeoutMs / 1000)}s.`),
        );
      }, idleTimeoutMs);
    };

    const hardTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      if (idleTimer) clearTimeout(idleTimer);
      child.kill("SIGTERM");
      rejectPromise(
        new Error(`Local harness reached ${Math.round(timeoutMs / 60000)}-minute safety limit.`),
      );
    }, timeoutMs);
    resetIdleTimer();

    child.stdout.on("data", (d: Buffer) => {
      resetIdleTimer();
      outChunks.push(d);
      const chunkStr = d.toString("utf8");
      if (streamFormat === "agy-ndjson") {
        ndjsonBuf += chunkStr;
        const lines = ndjsonBuf.split("\n");
        ndjsonBuf = lines.pop() || "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("{")) continue;
          try {
            const ev = JSON.parse(trimmed) as {
              event?: string;
              step_update?: Record<string, unknown>;
              result?: { response?: string };
            };
            if (ev.event === "init") {
              options.onProgress?.("Connected to Google Antigravity (Gemini)");
            } else if (ev.event === "step_update") {
              const st = ev.step_update || {};
              if (st.step_type === "tool") {
                const desc = describeAgyTool(st);
                const key = `${String(st.step_index)}:${String(st.state)}`;
                if (st.state === "ACTIVE" && key !== lastLoggedStepKey) {
                  lastLoggedStepKey = key;
                  options.onProgress?.(`${desc}...`);
                } else if (
                  st.state === "DONE" &&
                  typeof st.duration_seconds === "number" &&
                  key !== lastLoggedStepKey
                ) {
                  lastLoggedStepKey = key;
                  options.onProgress?.(
                    `Finished ${desc.toLowerCase()} (${st.duration_seconds.toFixed(1)}s)`,
                  );
                } else if (st.state === "WAITING" && key !== lastLoggedStepKey) {
                  lastLoggedStepKey = key;
                  options.onProgress?.(`Waiting on permission for ${desc}`);
                }
              } else if (typeof st.text_delta === "string" && st.text_delta) {
                streamedText += st.text_delta;
                if (!loggedResponseStart) {
                  loggedResponseStart = true;
                  options.onProgress?.("Writing structured findings & Two-Hypothesis bundle...");
                } else if (streamedText.length >= nextStreamMilestone) {
                  options.onProgress?.(
                    `Writing structured bundle (${(streamedText.length / 1024).toFixed(1)} KB)...`,
                  );
                  nextStreamMilestone += 2000;
                }
              } else if (st.step_type === "agent_response" && st.state === "DONE") {
                loggedResponseStart = false;
                const dur =
                  typeof st.duration_seconds === "number"
                    ? ` (${st.duration_seconds.toFixed(1)}s)`
                    : "";
                options.onProgress?.(`Completed reasoning step${dur}`);
              }
            } else if (ev.event === "result" && ev.result?.response) {
              finalResponseFromJson = String(ev.result.response);
              options.onProgress?.("Received analysis — updating report...");
            }
          } catch {
            // ignore non-json lines
          }
        }
      } else {
        const preview = chunkStr.trim().split(/\r?\n/).pop() || "";
        if (preview) options.onProgress?.(preview.slice(0, 110));
      }
    });

    child.stderr.on("data", (d: Buffer) => {
      resetIdleTimer();
      errChunks.push(d);
      const preview = d.toString("utf8").trim().split(/\r?\n/).pop() || "";
      if (preview && !preview.startsWith("{")) options.onProgress?.(preview.slice(0, 110));
    });

    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      if (idleTimer) clearTimeout(idleTimer);
      rejectPromise(err);
    });

    child.on("close", (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      if (idleTimer) clearTimeout(idleTimer);
      if (signal === "SIGTERM" || signal === "SIGKILL") {
        rejectPromise(new Error("Analysis cancelled."));
        return;
      }
      const rawStdout = Buffer.concat(outChunks).toString("utf8");
      const stdout = finalResponseFromJson || streamedText || rawStdout;
      const stderr = Buffer.concat(errChunks).toString("utf8");
      if (code !== 0 && !stdout.trim()) {
        rejectPromise(new Error(`${cmd} exited ${code}: ${stderr.trim().slice(0, 300)}`));
        return;
      }
      resolvePromise({ exitCode: code, stdout, stderr });
    });

    if (options.stdinText !== null && options.stdinText !== undefined) {
      child.stdin.write(options.stdinText);
    }
    child.stdin.end();
  });
}

async function collectProjectParts(
  projectDir: string,
  status: WorkspaceStatus,
  options: { mode?: string } = {},
) {
  const parts: Array<
    { text: string } | { inline_data: { mime_type: string; data: string } }
  > = [{ text: buildAutonomousPrompt(status, { mode: options.mode || "standard" }) }];
  const seen = new Set<string>();
  const root = resolve(projectDir);

  for (const ch of status?.manifest?.chapters || []) {
    for (const rel of ch.sources || []) {
      if (seen.has(rel)) continue;
      seen.add(rel);
      const abs = resolve(root, rel);
      if (!existsSync(abs)) continue;
      const ext = extname(abs).toLowerCase();
      if (ext === ".pdf") {
        const buf = await readFile(abs);
        if (buf.length <= 18 * 1024 * 1024) {
          parts.push({
            inline_data: { mime_type: "application/pdf", data: buf.toString("base64") },
          });
        }
      } else {
        const txt = await readFile(abs, "utf8").catch(() => "");
        if (txt) parts.push({ text: `\n--- FILE: ${rel} ---\n${txt.slice(0, 48_000)}` });
      }
    }
  }
  return parts;
}

export interface RunAutonomousOptions {
  backend?: string;
  mode?: string;
  pubbugBin?: string;
  adapter?: PubBugEngineAdapter;
  apiKeyOverride?: string;
  modelOverride?: string;
  settingsPath?: string;
  searchPath?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  spawnRunner?: typeof runSpawnWithStdin;
  onProgress?: (msg: string) => void;
  onChild?: (child: ChildProcess) => void;
  apiBaseUrl?: string;
}

export async function runAutonomousAnalysis(
  projectDir: string,
  options: RunAutonomousOptions = {},
) {
  const backend = options.backend ?? "";
  const analysisMode = options.mode ?? "standard";
  const settingsPath = options.settingsPath ?? SETTINGS_FILE;
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const spawnRunner = options.spawnRunner ?? runSpawnWithStdin;
  const apiBaseUrl = options.apiBaseUrl ?? "https://generativelanguage.googleapis.com/v1beta";

  const root = resolve(projectDir);
  const status = await getProjectStatus(root);
  const detected = await detectAiBackends({
    settingsPath,
    ...(options.searchPath !== undefined ? { searchPath: options.searchPath } : {}),
    env,
  });
  const settings = await loadSettings(settingsPath);
  const chosen = backend || (options.apiKeyOverride ? "gemini_api" : detected.defaultBackend);

  if (!chosen || chosen === "none") {
    const err = new Error(
      "No local AI harness (Gemini CLI, Claude Code, Codex, GrokBuild) or API key was found.",
    ) as NeedsSetupError;
    err.needsSetup = true;
    throw err;
  }

  let rawResponseText = "";
  let usedName = chosen;

  if (chosen === "gemini_api") {
    const apiKey =
      options.apiKeyOverride ||
      env.GEMINI_API_KEY ||
      env.GOOGLE_API_KEY ||
      settings.geminiApiKey ||
      "";
    if (!apiKey) {
      const err = new Error(
        "Paste a Gemini API key or choose one of your installed local harnesses.",
      ) as NeedsSetupError;
      err.needsSetup = true;
      throw err;
    }
    const model = options.modelOverride || settings.geminiModel || "gemini-2.5-flash";
    usedName = `Gemini API (${model})`;
    options.onProgress?.(`Sending dissertation to ${usedName}...`);
    const parts = await collectProjectParts(root, status, { mode: analysisMode });
    const endpoint = `${apiBaseUrl.replace(/\/+$/, "")}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
      }),
    });
    const payload = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    if (!res.ok) {
      throw new Error(payload?.error?.message || `Gemini API returned HTTP ${res.status}`);
    }
    rawResponseText =
      payload?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || "")
        .join("\n")
        .trim() || "";
  } else {
    const spec = HARNESS_SPECS.find((s) => s.id === chosen);
    const found = detected.harnesses.find((h) => h.id === chosen);
    if (!spec || !found) {
      throw new Error(`Local harness "${chosen}" is not installed on this computer.`);
    }
    usedName = spec.name;
    options.onProgress?.(`Starting ${spec.name} inside your dissertation folder...`);
    const searchPath =
      options.searchPath !== undefined ? options.searchPath : await getFullSearchPath();
    const prompt = buildAutonomousPrompt(status, { mode: analysisMode });
    const inv = spec.buildInvocation(found.path, prompt);
    const runRes = await spawnRunner(inv.cmd, inv.args, {
      cwd: root,
      env: { ...env, PATH: searchPath } as unknown as NodeJS.ProcessEnv,
      stdinText: inv.stdin,
      timeoutMs: 900_000,
      idleTimeoutMs: 300_000,
      onProgress: options.onProgress,
      onChild: options.onChild,
      streamFormat: spec.streamFormat || "text",
    });
    rawResponseText = runRes.stdout;
  }

  if (!rawResponseText.trim()) {
    throw new Error(`${usedName} returned an empty response.`);
  }

  options.onProgress?.("Applying updates, running offline PubBug checks & refreshing report...");
  await saveSettings({ preferredHarness: chosen }, settingsPath).catch(() => {});
  const bundle = extractBundleFromText(rawResponseText);
  const applied = await applyBundle(root, bundle, {
    ...(options.pubbugBin ? { pubbugBin: options.pubbugBin } : {}),
    ...(options.adapter ? { adapter: options.adapter } : {}),
    backendName: usedName,
    rawResponseText,
  });
  return {
    ...applied,
    backend: chosen,
    backendName: usedName,
  };
}

export function buildClientCopyPrompt(
  projectDir: string,
  status: WorkspaceStatus,
  options: { mode?: string } = {},
): string {
  const root = resolve(projectDir);
  const inboxFile = join(root, STATE_DIRNAME, "inbox", "analysis-bundle.json");
  const base = buildAutonomousPrompt(status, { mode: options.mode || "standard" });
  return [
    base,
    "",
    "AUTO-SYNC BACK TO THESIS WORKBENCH (NO MANUAL IMPORT NEEDED):",
    `- Dissertation folder: ${root}`,
    `- When finished, write your final ${BUNDLE_SCHEMA} JSON file directly to: ${inboxFile}`,
    `- Thesis Workbench watches \`${STATE_DIRNAME}/inbox/\` automatically — as soon as that JSON file appears, the webpage will apply your files/findings, re-run offline PubBug checks, regenerate ${DEFAULT_DOSSIER_FILENAME}, and refresh live.`,
  ].join("\n");
}

export const runAutonomousGeminiAnalysis = runAutonomousAnalysis;
export const detectAiBackend = detectAiBackends;
