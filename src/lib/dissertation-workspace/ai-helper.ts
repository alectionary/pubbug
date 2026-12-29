import { mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { DEFAULT_DOSSIER_FILENAME, exportDossier } from "./dossier";
import { auditIncomingBundle, BUNDLE_SCHEMA, scanOutboundEgress } from "./gates";
import {
  loadManifest,
  MANIFEST_FILENAME,
  saveManifest,
  STATE_DIRNAME,
  VALID_DISAGREEMENT_STATUSES,
} from "./manifest";
import { getProjectStatus, runChecks } from "./orchestrator";
import type {
  BlockerEntry,
  ComputeJob,
  DisagreementEntry,
  DisagreementStatus,
  IncomingBundle,
  PubBugEngineAdapter,
  WorkspaceStatus,
} from "./types";

export { BUNDLE_SCHEMA };

const ALLOWED_BUNDLE_FILE_EXTS = new Set([
  ".r",
  ".R",
  ".py",
  ".csv",
  ".tsv",
  ".md",
  ".txt",
  ".inp",
  ".do",
  ".sas",
  ".jl",
  ".json",
  ".yaml",
  ".yml",
]);

function resolveSafeTarget(projectDir: string, relPath: string): { full: string; rel: string } {
  if (!relPath || typeof relPath !== "string") {
    throw new Error("Bundle file path is missing");
  }
  const cleaned = relPath.replace(/^\/+/, "");
  const root = resolve(projectDir);
  const full = resolve(root, cleaned);
  const rel = relative(root, full);
  if (
    !rel ||
    isAbsolute(rel) ||
    rel.startsWith("..") ||
    rel.includes("../") ||
    rel.includes("..\\")
  ) {
    throw new Error(`Refused unsafe file path outside dissertation folder: ${relPath}`);
  }
  const extMatch = rel.match(/(\.[^./\\]+)$/);
  const ext = extMatch?.[1] ?? "";
  if (!ALLOWED_BUNDLE_FILE_EXTS.has(ext)) {
    throw new Error(`Unsupported file extension in AI bundle: ${rel}`);
  }
  return { full, rel: rel.split("\\").join("/") };
}

export function buildAiHelperPrompt(options: {
  task?: string;
  status?: WorkspaceStatus | null;
  disagreementId?: string;
  agentMode?: string;
}) {
  const task = options.task || "triage-h1";
  const agentMode = options.agentMode || "web_chat";
  const disagreementId = options.disagreementId || "";
  const manifest = options.status?.manifest || {
    title: "Dissertation",
    chapters: [],
    disagreements: [],
    blockers: [],
  };
  const chaptersSummary = (manifest.chapters || [])
    .map((c) => `- ${c.id}: ${c.title} (status=${c.status})`)
    .join("\n");

  const dis =
    (manifest.disagreements || []).find((d) => d.id === disagreementId) ||
    (manifest.disagreements || [])[0] ||
    null;

  const baseRules = [
    "RULES (NON-NEGOTIABLE):",
    "1. Test Hypothesis 1 (could our own script, formula, or estimator assumption explain any mismatch?) BEFORE Hypothesis 2 (an error in the dissertation).",
    '2. Never fabricate computed statistics. If a script must be run locally on the student\'s laptop to get numbers, output the script and leave disagreement status as "open" until executed.',
    "3. Only reference summary tables/statistics provided here; never request or invent raw participant rows.",
  ].join("\n");

  let taskInstructions = "";
  if (task === "refit-r") {
    taskInstructions = [
      "TASK: Write a clean, self-contained R script (using `lavaan`) to refit the dissertation's published model(s) from printed summary statistics (e.g., correlation matrix + SDs + N), write `outputs/comparison.csv` comparing published vs. computed fit indices, and register the compute job + exhibit binding so Thesis Workbench tracks freshness automatically.",
      `Project: ${manifest.title}`,
      `Chapters:\n${chaptersSummary || "- (none yet)"}`,
    ].join("\n\n");
  } else if (task === "digitize-table") {
    taskInstructions = [
      "TASK: Convert the printed table I paste below (or attach as a page screenshot) into a clean comma-separated `.csv` file saved under `simulation/` or `outputs/`, verify row/column symmetry or totals, and bind it to the matching chapter exhibit so Thesis Workbench can preview it and track freshness automatically.",
      `Project: ${manifest.title}`,
      `Chapters:\n${chaptersSummary || "- (none yet)"}`,
      "",
      "[PASTE PRINTED TABLE TEXT OR ATTACH PAGE SCREENSHOT HERE]",
    ].join("\n\n");
  } else {
    const disBlock = dis
      ? [
          `Disagreement ID: ${dis.id}`,
          `Chapter: ${dis.chapter}`,
          `Exhibit: ${dis.exhibit}`,
          `Printed in dissertation: ${dis.reported}`,
          `Computed by our check: ${dis.computed}`,
          `Current status: ${dis.status}`,
        ].join("\n")
      : "Describe the numeric mismatch here: [PASTE PRINTED VS COMPUTED NUMBERS]";
    taskInstructions = [
      "TASK: Help me triage this dissertation disagreement using the Two-Hypothesis Rule. First test whether an estimator boundary, scaling factor, rounding rule, or formula choice on our side (Hypothesis 1: ours) explains the difference before considering an author transcription issue (Hypothesis 2: draft). Return an updated disagreement entry so Thesis Workbench refreshes the dashboard and Verification Report automatically.",
      `Project: ${manifest.title}`,
      disBlock,
    ].join("\n\n");
  }

  const bundleFormat = [
    "AUTO-UPDATE OUTPUT FORMAT (IMPORTANT FOR ZERO-MANUAL-WORK IMPORT):",
    "End your response with ONE fenced JSON block labeled ```json containing a `THESIS_WORKBENCH_BUNDLE` object matching this exact schema (omit any empty arrays):",
    "```json",
    JSON.stringify(
      {
        schema: BUNDLE_SCHEMA,
        summary: "Short plain-English summary of what this update adds or resolves",
        files: [
          {
            path: "simulation/fit_models.R",
            content: "# optional R/Python script or CSV content",
          },
        ],
        jobs: [
          {
            id: "fit-models-r",
            chapter: manifest.chapters?.[0]?.id || "ch-1",
            command: ["Rscript", "simulation/fit_models.R"],
            inputs: ["simulation/fit_models.R"],
            outputs: ["outputs/comparison.csv"],
            design_count: 1,
            run_count: 0,
          },
        ],
        bindings: [
          {
            chapter: manifest.chapters?.[0]?.id || "ch-1",
            exhibit: "Model Comparison Table",
            produced_by_job: "fit-models-r",
            output_files: ["outputs/comparison.csv"],
          },
        ],
        disagreements: [
          {
            id: dis?.id || "dis-1",
            chapter: dis?.chapter || manifest.chapters?.[0]?.id || "ch-1",
            exhibit: dis?.exhibit || "Table / Page reference",
            reported: dis?.reported || "Printed value",
            computed: dis?.computed || "Computed value",
            status: "explained",
            hypotheses: [
              {
                side: "ours",
                statement: "Hypothesis 1 (check our code/formula/estimator first)",
                tested: true,
                outcome: "Exact test result",
              },
              {
                side: "draft",
                statement: "Hypothesis 2 (check dissertation prose/table)",
                tested: true,
                outcome: "Exact test result",
              },
            ],
            resolution: "Concise plain-English verdict",
          },
        ],
        blockers: [],
      },
      null,
      2,
    ),
    "```",
  ].join("\n");

  const localAgentFooter =
    agentMode === "local_agent"
      ? [
          "",
          "LOCAL AGENT AUTO-UPDATE STEPS (RUN AUTOMATICALLY WITHOUT MANUAL FORM FILLING):",
          `1. Write the bundle JSON to \`${STATE_DIRNAME}/agent-bundle.json\` inside the dissertation project folder.`,
          `2. Run \`pubbug dissertation apply ${STATE_DIRNAME}/agent-bundle.json\` (this atomically saves files, updates \`${MANIFEST_FILENAME}\`, re-runs offline local PubBug checks, and regenerates \`${DEFAULT_DOSSIER_FILENAME}\`).`,
          "3. If a new R/Python compute script needs to run, show the exact command and ask the user for approval before running `pubbug dissertation run <job-id> --approve`, then run `pubbug dissertation check && pubbug dissertation export` so the report refreshes automatically.",
        ].join("\n")
      : [
          "",
          `After you respond, I will paste your message back into Thesis Workbench and click 'Apply & Auto-Update Report' to save any scripts/CSVs, update the triage cards, re-run offline checks, and regenerate ${DEFAULT_DOSSIER_FILENAME} automatically.`,
        ].join("\n");

  const rawPrompt = `${taskInstructions}\n\n${baseRules}\n\n${bundleFormat}\n${localAgentFooter}`;
  const egressScan = scanOutboundEgress(rawPrompt);

  return {
    task,
    agentMode,
    privacyNote:
      "IRB & Privacy Check: This prompt contains ONLY summary numbers shown above — never raw participant datasets. Outbound PII/path egress scan ran locally.",
    egressScan: {
      clean: egressScan.clean,
      highSeverityCount: egressScan.highSeverityCount,
      findings: egressScan.findings,
    },
    prompt: egressScan.clean ? rawPrompt : egressScan.redactedText,
  };
}

export function extractBundleFromText(rawText: string): IncomingBundle {
  const text = String(rawText || "").trim();
  if (!text) {
    throw new Error("Paste the AI assistant's response first.");
  }

  const jsonFences = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/gi)];
  for (let i = jsonFences.length - 1; i >= 0; i--) {
    const inner = jsonFences[i]?.[1]?.trim() || "";
    try {
      const parsed = JSON.parse(inner) as Record<string, unknown>;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        if (
          parsed.schema === BUNDLE_SCHEMA ||
          parsed.files ||
          parsed.disagreements ||
          parsed.blockers ||
          parsed.jobs ||
          parsed.bindings
        ) {
          return parsed as IncomingBundle;
        }
      }
    } catch {
      // try earlier fence
    }
  }

  if (text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as IncomingBundle;
      }
    } catch {
      // fall through
    }
  }

  const rMatch = text.match(/```(?:r|R)\s*\n([\s\S]*?)```/);
  if (rMatch?.[1] !== undefined) {
    return {
      schema: BUNDLE_SCHEMA,
      summary: "Imported R script from AI assistant response",
      files: [{ path: "simulation/ai_refit.R", content: rMatch[1] }],
      jobs: [
        {
          id: "ai-refit-r",
          chapter: "",
          command: ["Rscript", "simulation/ai_refit.R"],
          inputs: ["simulation/ai_refit.R"],
          outputs: [],
        },
      ],
    };
  }

  const csvMatch = text.match(/```csv\s*\n([\s\S]*?)```/i);
  if (csvMatch?.[1] !== undefined) {
    return {
      schema: BUNDLE_SCHEMA,
      summary: "Imported CSV table from AI assistant response",
      files: [{ path: "outputs/ai_extracted_table.csv", content: csvMatch[1] }],
    };
  }

  throw new Error(
    "Could not find a THESIS_WORKBENCH_BUNDLE JSON block (or ```r / ```csv block) in the pasted response. Copy the full reply from Gemini/Claude including the ```json block.",
  );
}

function parseCommandArgv(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x ?? "").trim()).filter(Boolean);
  }
  if (typeof raw !== "string") return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const tokens: string[] = [];
  let cur = "";
  let quote: string | null = null;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i] ?? "";
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur) {
        tokens.push(cur);
        cur = "";
      }
    } else {
      cur += ch;
    }
  }
  if (cur) tokens.push(cur);
  return tokens;
}

function normalizeBindingOutputFiles(b: Record<string, unknown>): string[] {
  const raw = b?.output_files ?? b?.outputs ?? b?.output;
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x ?? "").trim()).filter(Boolean);
  }
  if (typeof raw === "string" && raw.trim()) {
    return [raw.trim()];
  }
  return [];
}

export async function applyBundle(
  projectDir: string,
  bundle: IncomingBundle,
  options: {
    pubbugBin?: string;
    adapter?: PubBugEngineAdapter;
    backendName?: string;
    rawResponseText?: string;
  } = {},
) {
  if (!bundle || typeof bundle !== "object") {
    throw new Error("Invalid bundle payload");
  }
  const rootDir = resolve(projectDir);
  const { manifest } = await loadManifest(rootDir);
  const gateResult = auditIncomingBundle(rootDir, bundle, manifest);
  const gatedBundle = gateResult.bundle;
  const defaultChapter = manifest.chapters[0]?.id || "";
  const validChapterIds = new Set(manifest.chapters.map((c) => c.id));
  const pickChapter = (id: unknown): string => {
    const s = String(id || "");
    return s && validChapterIds.has(s) ? s : defaultChapter;
  };

  const applied = {
    summary: String(gatedBundle.summary || "Applied AI helper bundle"),
    filesWritten: [] as string[],
    jobsUpdated: [] as string[],
    bindingsAdded: [] as string[],
    disagreementsUpdated: [] as string[],
    blockersUpdated: [] as string[],
    downgradedDisagreements: gateResult.downgradedDisagreements,
    gateWarnings: [...gateResult.warnings],
  };

  for (const f of Array.isArray(gatedBundle.files) ? gatedBundle.files : []) {
    if (!f || !f.path || typeof f.content !== "string") continue;
    const safe = resolveSafeTarget(rootDir, f.path);
    await mkdir(dirname(safe.full), { recursive: true });
    await writeFile(safe.full, f.content, "utf8");
    applied.filesWritten.push(safe.rel);
  }

  for (const rawJ of Array.isArray(gatedBundle.jobs) ? gatedBundle.jobs : []) {
    const j = rawJ as Record<string, unknown>;
    if (!j || !j.id) continue;
    const command = parseCommandArgv(j.command ?? j.cmd);
    if (command.length === 0) {
      applied.gateWarnings.push(
        `Job ${String(j.id)} registered with an empty command; provide command as an argv array or command string so pubbug dissertation run can execute it.`,
      );
    }
    const entry: ComputeJob = {
      id: String(j.id),
      chapter: pickChapter(j.chapter || j.chapter_id),
      runtime: String(j.runtime || "local_shell"),
      command,
      inputs: Array.isArray(j.inputs) ? j.inputs.map(String) : [],
      outputs: Array.isArray(j.outputs) ? j.outputs.map(String) : [],
      ...(j.design_count !== undefined ? { design_count: Number(j.design_count) } : {}),
      ...(j.run_count !== undefined ? { run_count: Number(j.run_count) } : {}),
      seeds_detected: Boolean(j.seeds_detected),
    };
    const idx = manifest.jobs.findIndex((x) => x.id === entry.id);
    if (idx >= 0) {
      const prev = manifest.jobs[idx];
      manifest.jobs[idx] = prev ? { ...prev, ...entry } : entry;
    } else {
      manifest.jobs.push(entry);
    }
    applied.jobsUpdated.push(entry.id);
  }

  for (const rawB of Array.isArray(gatedBundle.bindings) ? gatedBundle.bindings : []) {
    if (!rawB || typeof rawB !== "object") continue;
    const b = rawB as Record<string, unknown>;
    const exhibit = String(b.exhibit ?? b.table ?? b.label ?? "").trim();
    const outputFiles = normalizeBindingOutputFiles(b);
    if (!exhibit || outputFiles.length === 0) {
      applied.gateWarnings.push(
        `Skipped exhibit binding${exhibit ? ` "${exhibit}"` : ""}: missing exhibit label or output_files.`,
      );
      continue;
    }
    const chId = pickChapter(b.chapter || b.chapter_id);
    const ch = manifest.chapters.find((c) => c.id === chId);
    if (!ch) continue;
    const producedBy = b.produced_by_job || b.job_id || b.job;
    const existing = ch.bindings.find((x) => x.exhibit === exhibit);
    const binding = {
      exhibit,
      ...(producedBy ? { produced_by_job: String(producedBy) } : {}),
      output_files: outputFiles,
      pinned_output_sha256: existing?.pinned_output_sha256 || "",
    };
    if (existing) Object.assign(existing, binding);
    else ch.bindings.push(binding);
    applied.bindingsAdded.push(`${ch.id}:${binding.exhibit}`);
  }

  for (const rawD of Array.isArray(gatedBundle.disagreements) ? gatedBundle.disagreements : []) {
    if (!rawD) continue;
    const d = rawD as Record<string, unknown>;
    const id = String(d.id || `dis-${manifest.disagreements.length + 1}`);
    const statusStr = String(d.status || "");
    const status: DisagreementStatus = VALID_DISAGREEMENT_STATUSES.has(statusStr)
      ? (statusStr as DisagreementStatus)
      : "open";
    const existing = manifest.disagreements.find((x) => x.id === id);
    const next: DisagreementEntry = {
      id,
      chapter: pickChapter(d.chapter || d.chapter_id || existing?.chapter),
      exhibit: String(d.exhibit ?? d.table ?? d.location ?? existing?.exhibit ?? ""),
      reported: String(d.reported ?? d.printed ?? d.manuscript ?? existing?.reported ?? ""),
      computed: String(d.computed ?? existing?.computed ?? ""),
      source_detector: String(d.source_detector ?? existing?.source_detector ?? "ai-helper"),
      status,
      hypotheses: Array.isArray(d.hypotheses)
        ? (d.hypotheses as DisagreementEntry["hypotheses"])
        : existing?.hypotheses || [],
      resolution: String(d.resolution ?? d.note ?? d.notes ?? existing?.resolution ?? ""),
      ...(d.evidence_image || existing?.evidence_image
        ? { evidence_image: String(d.evidence_image || existing?.evidence_image) }
        : {}),
      ...(d.evidence_caption || existing?.evidence_caption
        ? { evidence_caption: String(d.evidence_caption || existing?.evidence_caption) }
        : {}),
    };
    if (!(next.reported ?? "").trim()) {
      applied.gateWarnings.push(`Disagreement "${id}" has an empty "reported" field.`);
    }
    if (existing) Object.assign(existing, next);
    else manifest.disagreements.push(next);
    applied.disagreementsUpdated.push(id);
  }

  for (const rawBlk of Array.isArray(gatedBundle.blockers) ? gatedBundle.blockers : []) {
    if (!rawBlk) continue;
    const b = rawBlk as Record<string, unknown>;
    const id = String(b.id || `blk-${manifest.blockers.length + 1}`);
    const entry: BlockerEntry = {
      ...(b as unknown as BlockerEntry),
      id,
      chapter: pickChapter(b.chapter),
    };
    const idx = manifest.blockers.findIndex((x) => x.id === id);
    if (idx >= 0) manifest.blockers[idx] = entry;
    else manifest.blockers.push(entry);
    applied.blockersUpdated.push(id);
  }

  if (!Array.isArray(manifest.ai_history)) manifest.ai_history = [];
  manifest.ai_history.push({
    applied_at: gateResult.aiDisclosure.appliedAt,
    ...(options.backendName ? { backend: String(options.backendName) } : {}),
    summary: applied.summary,
    files_written: applied.filesWritten.length,
    files: applied.filesWritten,
    jobs: applied.jobsUpdated,
    disagreements: applied.disagreementsUpdated,
    blockers: applied.blockersUpdated,
    downgraded_count: applied.downgradedDisagreements.length,
  });

  await saveManifest(rootDir, manifest);

  try {
    const outLines = [
      "# Latest AI Analysis",
      "",
      `- **Applied at:** ${gateResult.aiDisclosure.appliedAt}`,
      ...(options.backendName ? [`- **Assistant:** ${options.backendName}`] : []),
      `- **Summary:** ${applied.summary}`,
      ...(applied.filesWritten.length
        ? [`- **Files written:** ${applied.filesWritten.join(", ")}`]
        : []),
      ...(applied.jobsUpdated.length
        ? [`- **Compute scripts registered:** ${applied.jobsUpdated.join(", ")}`]
        : []),
      ...(applied.disagreementsUpdated.length
        ? [`- **Disagreements updated:** ${applied.disagreementsUpdated.join(", ")}`]
        : []),
      ...(applied.blockersUpdated.length
        ? [`- **Blockers updated:** ${applied.blockersUpdated.join(", ")}`]
        : []),
      ...(applied.gateWarnings.length
        ? ["", "## Safety & Rubric Gate Notes", ...applied.gateWarnings.map((w) => `- ${w}`)]
        : []),
      "",
      "## Full AI Output",
      "",
      options.rawResponseText && String(options.rawResponseText).trim()
        ? String(options.rawResponseText).trim()
        : `\`\`\`json\n${JSON.stringify(gatedBundle, null, 2)}\n\`\`\``,
      "",
    ];
    await mkdir(resolve(rootDir, STATE_DIRNAME), { recursive: true });
    await writeFile(resolve(rootDir, STATE_DIRNAME, "ai-last-output.md"), outLines.join("\n"), "utf8");
  } catch {
    // non-fatal
  }

  const report = await runChecks(rootDir, {
    ...(options.pubbugBin ? { pubbugBin: options.pubbugBin } : {}),
    ...(options.adapter ? { adapter: options.adapter } : {}),
    useCache: true,
  });
  const dossier = await exportDossier(rootDir, DEFAULT_DOSSIER_FILENAME);
  const status = await getProjectStatus(rootDir);

  return {
    ok: true,
    applied,
    report,
    status,
    dossierPath: dossier.outPath,
    dossierMarkdown: dossier.markdown,
  };
}
