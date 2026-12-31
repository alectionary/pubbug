import type {
  BlockerEntry,
  ComputeJob,
  DisagreementEntry,
  EvaluatedBinding,
  LastCheckReport,
  StatusChapter,
  WorkspaceStatus,
} from "./types";
import { extnameRel, utf8ByteLength } from "./workspace-store";
import { stringifyYaml } from "./yaml";

const AI_MARKER_RE = /^(?:ai|ai-helper|gemini|claude|gpt|llm|openai|anthropic)(?:[-_:\s/].*)?$/i;

const DATA_FILE_EXTENSIONS = new Set([
  ".csv",
  ".tsv",
  ".xlsx",
  ".xls",
  ".dta",
  ".rds",
  ".rda",
  ".rdata",
  ".sav",
  ".parquet",
  ".dat",
]);

const SCRIPT_FILE_EXTENSIONS = new Set([
  ".r",
  ".py",
  ".ipynb",
  ".do",
  ".ado",
  ".inp",
  ".sas",
  ".jl",
  ".mjs",
  ".cjs",
  ".js",
  ".sh",
  ".qmd",
  ".rmd",
]);

export type ExportFormat = "codecheck-yml" | "codecheck-html" | "ssde-readme";

export const FORMAT_DEFAULTS: Record<ExportFormat, string> = {
  "codecheck-yml": "codecheck.yml",
  "codecheck-html": "VERIFICATION-CERTIFICATE.html",
  "ssde-readme": "REPLICATION-README.md",
};

export interface AiDisclosureSummary {
  aiUsed: boolean;
  statement: string;
  counts: {
    aiDisagreements: number;
    aiBlockers: number;
    bundleApplies: number;
  };
}

export interface RenderedArtifact {
  format: ExportFormat;
  defaultFilename: string;
  content: string;
  bytes: number;
}

interface CollectedBinding {
  chapterId: string;
  chapterTitle: string;
  exhibit: string;
  produced_by_job: string | null;
  output_files: string[];
  pinned_output_sha256: string | null;
  current_output_sha256: string | null;
  file_hashes: Record<string, string>;
  missing_files: string[];
  state: string;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeMdCell(value: unknown): string {
  return String(value ?? "")
    .replace(/\r?\n+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

function shortSha(hash: unknown, length = 12): string {
  if (!hash) return "";
  return String(hash).trim().slice(0, length);
}

function isAiActor(value: unknown): boolean {
  if (!value) return false;
  return AI_MARKER_RE.test(String(value).trim());
}

function getChapterBindings(ch: Partial<StatusChapter>): Partial<EvaluatedBinding>[] {
  if (Array.isArray(ch.staleness?.bindings)) return ch.staleness.bindings;
  if (Array.isArray(ch.bindings)) return ch.bindings as Partial<EvaluatedBinding>[];
  return [];
}

interface NormalizedStatus {
  manifest: WorkspaceStatus["manifest"];
  chapters: Partial<StatusChapter>[];
  jobs: ComputeJob[];
  disagreements: DisagreementEntry[];
  blockers: BlockerEntry[];
  lastCheck: LastCheckReport | null;
  validation: { valid: boolean; errors: string[] };
  summary: {
    totalChapters: number;
    verified: number;
    stale: number;
    drafting: number;
    ready: number;
    planned: number;
    openDisagreements: number;
    totalBlockers: number;
  };
  totalFlags: number | null;
}

function normalizeStatus(status: Partial<WorkspaceStatus> = {}): NormalizedStatus {
  const manifest = status.manifest || {};
  const chapters = Array.isArray(status.chapters) ? status.chapters : [];
  const jobs = Array.isArray(manifest.jobs) ? manifest.jobs : [];
  const disagreements = Array.isArray(manifest.disagreements) ? manifest.disagreements : [];
  const blockers = Array.isArray(manifest.blockers) ? manifest.blockers : [];
  const lastCheck = status.lastCheck || null;
  const validation = status.validation || { valid: true, errors: [] };

  const computedSummary = {
    totalChapters: chapters.length,
    verified: chapters.filter((c) => c.status === "verified").length,
    stale: chapters.filter((c) => c.status === "stale").length,
    drafting: chapters.filter((c) => c.status === "drafting").length,
    ready: chapters.filter((c) => c.status === "ready").length,
    planned: chapters.filter((c) => c.status === "planned").length,
    openDisagreements: disagreements.filter((d) => d.status === "open").length,
    totalBlockers: blockers.length,
  };

  const summary = status.summary
    ? {
        ...computedSummary,
        ...status.summary,
        totalBlockers: status.summary.totalBlockers ?? computedSummary.totalBlockers,
      }
    : computedSummary;

  const totalFlags = lastCheck
    ? (lastCheck.rollup?.totalFlags ??
      (Array.isArray(lastCheck.chapters)
        ? lastCheck.chapters.reduce((sum, c) => sum + (c.totalFlags || 0), 0)
        : 0))
    : null;

  return {
    manifest,
    chapters,
    jobs,
    disagreements,
    blockers,
    lastCheck,
    validation,
    summary,
    totalFlags,
  };
}

function formatEngineLabel(lastCheck: LastCheckReport | null): string {
  if (lastCheck?.engine) {
    const version = lastCheck.engine.pubbugVersion || "unknown";
    const hash = lastCheck.engine.engineHash ? `engine ${lastCheck.engine.engineHash}` : "unhashed";
    return `PubBug ${version} (${hash})`;
  }
  return "Not yet run";
}

function collectAllBindings(chapters: Partial<StatusChapter>[]): CollectedBinding[] {
  const out: CollectedBinding[] = [];
  for (const ch of chapters) {
    const chapterId = ch.id || "";
    for (const b of getChapterBindings(ch)) {
      const outputFiles = Array.isArray(b.output_files) ? b.output_files : [];
      out.push({
        chapterId,
        chapterTitle: ch.title || chapterId,
        exhibit: b.exhibit || "(unnamed exhibit)",
        produced_by_job: b.produced_by_job || null,
        output_files: outputFiles,
        pinned_output_sha256: b.pinned_output_sha256 || null,
        current_output_sha256: b.current_output_sha256 || null,
        file_hashes: b.file_hashes || {},
        missing_files: Array.isArray(b.missing_files) ? b.missing_files : [],
        state: b.state || (b.pinned_output_sha256 ? "in_sync" : "unpinned"),
      });
    }
  }
  return out;
}

function formatBindingShaSummary(binding: CollectedBinding, file: string | null = null): string {
  const pinned = shortSha(binding.pinned_output_sha256);
  const current = shortSha(binding.current_output_sha256);
  const perFile = file ? shortSha(binding.file_hashes[file]) : "";

  if (pinned && current && pinned !== current) {
    return `pinned=${pinned}, current=${current}`;
  }
  if (pinned) {
    return perFile && perFile !== pinned && binding.output_files.length > 1
      ? `pinned=${pinned}, file_sha256=${perFile}`
      : `sha256=${pinned}`;
  }
  if (current) {
    return `sha256=${current} (unpinned)`;
  }
  if (perFile) {
    return `sha256=${perFile}`;
  }
  return "sha256=missing";
}

function classifyExtensionRuntime(
  ext: string,
  evidence: string,
  addRuntime: (name: string, ev: string) => void,
): void {
  if (ext === ".r" || ext === ".rmd") addRuntime("R", evidence);
  else if (ext === ".py" || ext === ".ipynb") addRuntime("Python", evidence);
  else if (ext === ".do" || ext === ".ado" || ext === ".dta") addRuntime("Stata", evidence);
  else if (ext === ".inp") addRuntime("Mplus", evidence);
  else if (ext === ".mjs" || ext === ".cjs" || ext === ".js") addRuntime("Node.js", evidence);
  else if (ext === ".jl") addRuntime("Julia", evidence);
  else if (ext === ".sas") addRuntime("SAS", evidence);
  else if (ext === ".qmd") addRuntime("Quarto", evidence);
}

function inferRuntimes(
  chapters: Partial<StatusChapter>[],
  jobs: ComputeJob[],
): Array<{ name: string; evidence: string[] }> {
  const found = new Map<string, Set<string>>();
  const addRuntime = (name: string, evidence: string): void => {
    let set = found.get(name);
    if (!set) {
      set = new Set<string>();
      found.set(name, set);
    }
    if (evidence) set.add(evidence);
  };

  for (const job of jobs) {
    const cmd = Array.isArray(job.command) ? job.command : [];
    const exe = String(cmd[0] || "").trim().toLowerCase();
    const exeBase = exe.split(/[\\/]/).pop() || "";

    if (exeBase === "rscript" || exeBase === "r" || exeBase === "r.exe" || exeBase === "rscript.exe") {
      addRuntime("R", `job:${job.id}`);
    } else if (/^python(?:\d+(?:\.\d+)*)?(?:\.exe)?$/.test(exeBase) || exeBase === "pytest" || exeBase === "uv") {
      addRuntime("Python", `job:${job.id}`);
    } else if (/^stata(?:-(?:mp|se|be))?(?:\.exe)?$/.test(exeBase)) {
      addRuntime("Stata", `job:${job.id}`);
    } else if (/^mplus(?:\.exe)?$/.test(exeBase)) {
      addRuntime("Mplus", `job:${job.id}`);
    } else if (exeBase === "node" || exeBase === "node.exe" || exeBase === "npm" || exeBase === "npx") {
      addRuntime("Node.js", `job:${job.id}`);
    } else if (exeBase === "julia" || exeBase === "julia.exe") {
      addRuntime("Julia", `job:${job.id}`);
    } else if (exeBase === "sas" || exeBase === "sas.exe") {
      addRuntime("SAS", `job:${job.id}`);
    } else if (exeBase === "quarto") {
      addRuntime("Quarto", `job:${job.id}`);
    }

    for (const token of [...cmd.slice(1), ...(job.inputs || [])]) {
      const ext = extnameRel(String(token || "")).toLowerCase();
      classifyExtensionRuntime(ext, `job:${job.id}`, addRuntime);
    }
  }

  for (const ch of chapters) {
    for (const rel of [...(ch.supplements || []), ...(ch.sources || [])]) {
      const ext = extnameRel(String(rel || "")).toLowerCase();
      classifyExtensionRuntime(ext, rel, addRuntime);
    }
    const firstLean = Array.isArray(ch.lean_dirs) ? ch.lean_dirs[0] : undefined;
    if (firstLean) {
      addRuntime("Lean 4", firstLean);
    }
  }

  return [...found.entries()].map(([name, evidenceSet]) => ({
    name,
    evidence: [...evidenceSet].toSorted(),
  }));
}

function resolveProducingJob(
  binding: CollectedBinding,
  jobs: ComputeJob[],
): { id: string; command: string[] } | null {
  if (binding.produced_by_job) {
    const exact = jobs.find((j) => j.id === binding.produced_by_job);
    return exact || { id: binding.produced_by_job, command: [] };
  }
  const outputsSet = new Set(binding.output_files || []);
  const matched = jobs.find((j) => (j.outputs || []).some((o) => outputsSet.has(o)));
  return matched || null;
}

function determineOverallBadge(norm: NormalizedStatus): { label: string; cssClass: string } {
  const allBindings = collectAllBindings(norm.chapters);
  const hasBindingProblem = allBindings.some(
    (b) => b.state === "stale" || b.state === "upstream_stale" || b.state === "missing_output",
  );
  const hasJobFailure = norm.jobs.some(
    (j) =>
      (typeof j.last_exit_code === "number" && j.last_exit_code !== 0) ||
      j.last_rehearsal?.deterministic === false,
  );
  const hasFlags = typeof norm.totalFlags === "number" && norm.totalFlags > 0;
  const hasSampleAlerts = (norm.lastCheck?.rollup?.sampleAlerts || []).length > 0;

  if (
    norm.summary.stale > 0 ||
    norm.summary.openDisagreements > 0 ||
    hasBindingProblem ||
    hasJobFailure ||
    hasFlags ||
    hasSampleAlerts ||
    norm.validation.valid === false
  ) {
    return { label: "Action Required", cssClass: "badge-danger" };
  }

  if (norm.summary.totalChapters > 0 && norm.summary.verified === norm.summary.totalChapters) {
    return { label: "Verified", cssClass: "badge-ok" };
  }

  return { label: "In Progress", cssClass: "badge-warn" };
}

export function buildAiDisclosure(status: Partial<WorkspaceStatus> = {}): AiDisclosureSummary {
  const manifest = status.manifest || {};
  const disagreements = Array.isArray(manifest.disagreements) ? manifest.disagreements : [];
  const blockers = Array.isArray(manifest.blockers) ? manifest.blockers : [];
  const aiHistory = Array.isArray(manifest.ai_history) ? manifest.ai_history : [];

  const aiDisagreements = disagreements.filter(
    (d) =>
      Boolean(d) &&
      (isAiActor(d.source_detector) ||
        isAiActor(d.decision?.by) ||
        isAiActor(d.by) ||
        d.ai_assisted === true),
  ).length;

  const aiBlockers = blockers.filter(
    (b) =>
      Boolean(b) &&
      (isAiActor(b.source_detector) ||
        isAiActor(b.decision?.by) ||
        isAiActor(b.by) ||
        b.ai_assisted === true),
  ).length;

  const bundleApplies = aiHistory.length;
  const aiUsed = aiDisagreements > 0 || aiBlockers > 0 || bundleApplies > 0;

  if (!aiUsed) {
    return {
      aiUsed: false,
      statement:
        "No AI assistant bundles were applied; all checks and manifest entries were generated deterministically offline.",
      counts: {
        aiDisagreements: 0,
        aiBlockers: 0,
        bundleApplies: 0,
      },
    };
  }

  const parts: string[] = [];
  if (bundleApplies > 0) {
    parts.push(`${bundleApplies} AI bundle ${bundleApplies === 1 ? "apply" : "applies"}`);
  }
  if (aiDisagreements > 0) {
    parts.push(`${aiDisagreements} AI-assisted ${aiDisagreements === 1 ? "disagreement" : "disagreements"}`);
  }
  if (aiBlockers > 0) {
    parts.push(`${aiBlockers} AI-assisted ${aiBlockers === 1 ? "blocker decision" : "blocker decisions"}`);
  }

  return {
    aiUsed: true,
    statement: `AI-assisted triage or script generation was used on this workspace (${parts.join(", ")}); deterministic offline checks and local execution remain the authoritative verification record.`,
    counts: {
      aiDisagreements,
      aiBlockers,
      bundleApplies,
    },
  };
}

export function generateCodecheckYaml(
  status: Partial<WorkspaceStatus>,
  { projectDir = "" }: { projectDir?: string | undefined } = {},
): string {
  void projectDir;
  const norm = normalizeStatus(status);
  const { manifest, chapters, lastCheck, summary, totalFlags } = norm;
  const aiDisclosure = buildAiDisclosure(status);
  const allBindings = collectAllBindings(chapters);

  const manifestEntries: Array<{ file: string; comment: string }> = [];
  for (const b of allBindings) {
    for (const file of b.output_files) {
      const shaSummary = formatBindingShaSummary(b, file);
      manifestEntries.push({
        file,
        comment: `${b.exhibit} (chapter ${b.chapterId}, state=${b.state}, ${shaSummary})`,
      });
    }
  }

  const authorName = String(manifest.author || "").trim();
  const flagsSummary = totalFlags === null ? "not yet run" : String(totalFlags);
  const engineSummary = formatEngineLabel(lastCheck);

  const codecheckDoc = {
    version: "https://codecheck.org.uk/spec/config/2.0/",
    paper: {
      title: manifest.title || "Untitled Dissertation",
      authors: authorName ? [{ name: authorName }] : [],
      reference: manifest.root_document || "",
    },
    manifest: manifestEntries,
    codechecker: [
      {
        name: authorName || "Local Dissertation Author (Self-Check)",
      },
    ],
    check_time: lastCheck?.checkedAt || new Date().toISOString(),
    summary: `Verified ${summary.verified}/${summary.totalChapters} chapters (${summary.stale} stale, ${summary.openDisagreements} open disagreements); deterministic flags: ${flagsSummary}; engine: ${engineSummary}. ${aiDisclosure.statement}`,
  };

  return stringifyYaml(codecheckDoc);
}

export function generateCodecheckCertificateHtml(
  status: Partial<WorkspaceStatus>,
  { showBackLink = false }: { showBackLink?: boolean | undefined } = {},
): string {
  const norm = normalizeStatus(status);
  const { manifest, chapters, jobs, disagreements, blockers, lastCheck, summary, totalFlags } = norm;
  const aiDisclosure = buildAiDisclosure(status);
  const badge = determineOverallBadge(norm);
  const generatedAt = new Date().toISOString();
  const allBindings = collectAllBindings(chapters);
  const runByChapter = new Map((lastCheck?.chapters || []).map((c) => [c.chapterId, c]));

  const chapterRows = chapters.length
    ? chapters
        .map((ch) => {
          const chId = ch.id || "";
          const run = runByChapter.get(chId);
          const flagLabel = run ? String(run.totalFlags ?? 0) : "—";
          const chBindings = getChapterBindings(ch);
          const inSyncCount = chBindings.filter((b) => b.state === "in_sync").length;
          const coverageLabel =
            chBindings.length > 0
              ? `${inSyncCount}/${chBindings.length} in sync${ch.staleness?.staleCount ? ` (${ch.staleness.staleCount} stale)` : ""}`
              : "None declared";
          const sourcesHtml =
            (ch.sources || []).length > 0
              ? (ch.sources || []).map((s) => `<code>${escapeHtml(s)}</code>`).join(", ")
              : '<span class="muted">none</span>';
          const statusClass =
            ch.status === "verified"
              ? "pill-ok"
              : ch.status === "stale"
                ? "pill-danger"
                : "pill-neutral";
          return `<tr>
            <td><strong>${escapeHtml(ch.title || chId)}</strong> <span class="muted">(<code>${escapeHtml(chId)}</code>)</span></td>
            <td><span class="pill ${statusClass}">${escapeHtml(ch.status)}</span></td>
            <td>${sourcesHtml}</td>
            <td class="num">${escapeHtml(flagLabel)}</td>
            <td>${escapeHtml(coverageLabel)}</td>
            <td class="num">${escapeHtml(ch.openDisagreements ?? 0)}</td>
          </tr>`;
        })
        .join("\n")
    : `<tr><td colspan="6" class="muted">No chapters declared in thesis.yaml.</td></tr>`;

  const exhibitRows = allBindings.length
    ? allBindings
        .map((b) => {
          const stateClass =
            b.state === "in_sync"
              ? "pill-ok"
              : b.state === "stale" || b.state === "upstream_stale" || b.state === "missing_output"
                ? "pill-danger"
                : "pill-warn";
          const filesHtml = b.output_files.length
            ? b.output_files.map((f) => `<code>${escapeHtml(f)}</code>`).join("<br>")
            : '<span class="muted">none</span>';
          const shaHtml = `<code>${escapeHtml(formatBindingShaSummary(b))}</code>`;
          return `<tr>
            <td><strong>${escapeHtml(b.exhibit)}</strong></td>
            <td><code>${escapeHtml(b.chapterId)}</code></td>
            <td><span class="pill ${stateClass}">${escapeHtml(b.state)}</span></td>
            <td>${filesHtml}</td>
            <td>${shaHtml}</td>
          </tr>`;
        })
        .join("\n")
    : `<tr><td colspan="5" class="muted">No exhibit-to-output bindings declared yet in thesis.yaml.</td></tr>`;

  const jobRows = jobs.length
    ? jobs
        .map((j) => {
          const cov =
            j.design_count !== undefined
              ? `${j.run_count ?? 0} of ${j.design_count}`
              : "—";
          let exitHtml = '<span class="muted">Not run</span>';
          if (typeof j.last_exit_code === "number") {
            exitHtml =
              j.last_exit_code === 0
                ? '<span class="pill pill-ok">0 (OK)</span>'
                : `<span class="pill pill-danger">${escapeHtml(j.last_exit_code)} (Failed)</span>`;
          }
          let rehearsalHtml = '<span class="muted">Not rehearsed</span>';
          if (j.last_rehearsal && typeof j.last_rehearsal === "object") {
            const det = j.last_rehearsal.deterministic;
            const at =
              j.last_rehearsal.checked_at ||
              j.last_rehearsal.checkedAt ||
              j.last_rehearsal.ran_at ||
              j.last_rehearsal.ranAt ||
              "";
            const runs = j.last_rehearsal.runs ? ` (${j.last_rehearsal.runs} runs)` : "";
            const atSuffix = at ? `<div class="sub">${escapeHtml(at)}</div>` : "";
            if (det === true) {
              rehearsalHtml = `<span class="pill pill-ok">Deterministic${escapeHtml(runs)}</span>${atSuffix}`;
            } else if (det === false) {
              rehearsalHtml = `<span class="pill pill-danger">Non-Deterministic${escapeHtml(runs)}</span>${atSuffix}`;
            } else {
              rehearsalHtml = `<span class="pill pill-neutral">Recorded</span>${atSuffix}`;
            }
          }
          const cmdText = Array.isArray(j.command) && j.command.length > 0 ? j.command.join(" ") : "—";
          return `<tr>
            <td><code>${escapeHtml(j.id)}</code></td>
            <td><code>${escapeHtml(j.chapter || "—")}</code></td>
            <td><code>${escapeHtml(cmdText)}</code><div class="sub">${j.seeds_detected ? "Seed detected" : "No seed detected"}</div></td>
            <td>${escapeHtml(cov)}</td>
            <td>${exitHtml}</td>
            <td>${rehearsalHtml}</td>
            <td>${escapeHtml(j.last_run_at || "—")}</td>
          </tr>`;
        })
        .join("\n")
    : `<tr><td colspan="7" class="muted">No compute jobs declared in thesis.yaml.</td></tr>`;

  const disagreementRows = disagreements.length
    ? disagreements
        .map((d) => {
          const statusClass = d.status === "open" ? "pill-danger" : "pill-ok";
          const hypCount = Array.isArray(d.hypotheses) ? d.hypotheses.length : 0;
          const resolutionParts: string[] = [];
          if (d.resolution) resolutionParts.push(escapeHtml(d.resolution));
          if (hypCount > 0) resolutionParts.push(`<span class="sub">(${hypCount} hypotheses documented)</span>`);
          return `<tr>
            <td><code>${escapeHtml(d.id)}</code></td>
            <td><code>${escapeHtml(d.chapter || "—")}</code></td>
            <td>${escapeHtml(d.exhibit || "general")}</td>
            <td><code>${escapeHtml(d.reported || "—")}</code> vs <code>${escapeHtml(d.computed || "—")}</code></td>
            <td><code>${escapeHtml(d.source_detector || "manual")}</code></td>
            <td><span class="pill ${statusClass}">${escapeHtml(d.status)}</span></td>
            <td>${resolutionParts.length ? resolutionParts.join(" ") : '<span class="muted">—</span>'}</td>
          </tr>`;
        })
        .join("\n")
    : `<tr><td colspan="7" class="muted">No disagreements recorded.</td></tr>`;

  const blockerRows = blockers.length
    ? blockers
        .map((b) => {
          const detailParts: string[] = [];
          if (b.source_path) detailParts.push(`${b.source_path} -> ${b.fallback || "unblocked"}`);
          else if (b.reason) detailParts.push(b.reason);
          if (b.sufficient_statistics) {
            const ss =
              typeof b.sufficient_statistics === "string"
                ? b.sufficient_statistics
                : JSON.stringify(b.sufficient_statistics);
            detailParts.push(`Sufficient statistics: ${ss}`);
          }
          const decisionText = b.decision?.summary
            ? `${b.decision.summary}${b.decision.by ? ` (by ${b.decision.by})` : ""}`
            : b.decision?.by
              ? `Recorded by ${b.decision.by}`
              : "—";
          return `<tr>
            <td><code>${escapeHtml(b.id || "—")}</code></td>
            <td><code>${escapeHtml(b.chapter || "—")}</code></td>
            <td><code>${escapeHtml(b.kind || "blocker")}</code></td>
            <td>${escapeHtml(detailParts.join(" | ") || "recorded")}</td>
            <td>${escapeHtml(decisionText)}</td>
          </tr>`;
        })
        .join("\n")
    : `<tr><td colspan="5" class="muted">No blockers recorded.</td></tr>`;

  const plannedChapters = chapters.filter((c) => c.status === "planned").map((c) => c.id || "");
  const unverifiedChapters = chapters.filter((c) => c.status !== "verified").map((c) => c.id || "");

  const aiCountsHtml = aiDisclosure.aiUsed
    ? `<p class="sub">Counts: ${escapeHtml(aiDisclosure.counts.bundleApplies)} bundle applies, ${escapeHtml(aiDisclosure.counts.aiDisagreements)} AI disagreements, ${escapeHtml(aiDisclosure.counts.aiBlockers)} AI blocker decisions.</p>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Verification Certificate — ${escapeHtml(manifest.title || "Untitled Dissertation")}</title>
<style>
  :root {
    --ink: #111827;
    --muted: #4b5563;
    --border: #d1d5db;
    --surface: #f9fafb;
    --bg: #ffffff;
    --ok-bg: #dcfce7;
    --ok-fg: #166534;
    --warn-bg: #fef3c7;
    --warn-fg: #92400e;
    --danger-bg: #fee2e2;
    --danger-fg: #991b1b;
    --neutral-bg: #f3f4f6;
    --neutral-fg: #374151;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 28px;
    background: #f3f4f6;
    color: var(--ink);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    font-size: 14px;
    line-height: 1.5;
  }
  .cert-toolbar { max-width: 980px; margin: 0 auto 14px auto; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
  .cert-btn { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--ink); font-size: 13px; font-weight: 600; text-decoration: none; cursor: pointer; box-shadow: 0 1px 2px rgba(17, 24, 39, 0.04); }
  .cert-btn:hover { background: var(--surface); }
  .cert-btn.primary { background: #2563eb; border-color: #2563eb; color: #ffffff; }
  .cert-btn.primary:hover { background: #1d4ed8; }
  .certificate { max-width: 980px; margin: 0 auto; background: var(--bg); border: 1px solid var(--border); border-radius: 10px; padding: 32px 36px; box-shadow: 0 2px 10px rgba(17, 24, 39, 0.06); }
  .cert-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 2px solid var(--ink); padding-bottom: 18px; margin-bottom: 20px; }
  .eyebrow { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); margin: 0 0 4px 0; font-weight: 600; }
  h1 { font-size: 22px; margin: 0 0 6px 0; line-height: 1.25; }
  h2 { font-size: 15px; margin: 24px 0 10px 0; padding-bottom: 4px; border-bottom: 1px solid var(--border); letter-spacing: 0.01em; }
  h3 { font-size: 13px; margin: 14px 0 6px 0; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
  .badge { display: inline-block; padding: 6px 14px; border-radius: 999px; font-size: 12px; font-weight: 700; letter-spacing: 0.03em; text-transform: uppercase; white-space: nowrap; }
  .badge-ok { background: var(--ok-bg); color: var(--ok-fg); border: 1px solid #86efac; }
  .badge-warn { background: var(--warn-bg); color: var(--warn-fg); border: 1px solid #fcd34d; }
  .badge-danger { background: var(--danger-bg); color: var(--danger-fg); border: 1px solid #fca5a5; }
  .meta-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px 18px; background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: 14px 16px; margin-bottom: 18px; }
  .meta-item { font-size: 12.5px; }
  .meta-label { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
  .privacy-banner { background: #eff6ff; border: 1px solid #bfdbfe; color: #1e3a8a; border-radius: 6px; padding: 10px 14px; font-size: 13px; margin-bottom: 18px; }
  .kpi-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; margin-bottom: 14px; }
  .kpi { border: 1px solid var(--border); border-radius: 6px; padding: 10px 12px; background: var(--bg); }
  .kpi-val { font-size: 18px; font-weight: 700; }
  .kpi-lbl { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; margin-bottom: 12px; }
  th, td { text-align: left; padding: 8px 10px; border: 1px solid var(--border); vertical-align: top; }
  th { background: var(--surface); font-weight: 600; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
  td.num, th.num { text-align: right; }
  code { font-family: "SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", monospace; font-size: 11.5px; background: #f3f4f6; padding: 1px 4px; border-radius: 3px; word-break: break-word; }
  .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; white-space: nowrap; }
  .pill-ok { background: var(--ok-bg); color: var(--ok-fg); }
  .pill-warn { background: var(--warn-bg); color: var(--warn-fg); }
  .pill-danger { background: var(--danger-bg); color: var(--danger-fg); }
  .pill-neutral { background: var(--neutral-bg); color: var(--neutral-fg); }
  .muted { color: var(--muted); }
  .sub { font-size: 11.5px; color: var(--muted); margin-top: 2px; }
  .callout { border: 1px solid var(--border); border-left: 4px solid #374151; border-radius: 4px; background: var(--surface); padding: 12px 14px; margin: 10px 0; }
  .callout-ai { border-left-color: #b45309; background: #fffbeb; }
  .callout-det { border-left-color: #15803d; background: #f0fdf4; }
  .scope-list { margin: 8px 0 0 0; padding-left: 20px; }
  .scope-list li { margin-bottom: 6px; }
  section { break-inside: avoid; page-break-inside: avoid; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  @page { size: letter; margin: 0.55in; }
  @media print {
    .cert-toolbar { display: none !important; }
    body { background: #ffffff; padding: 0; font-size: 11pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .certificate { max-width: none; border: none; border-radius: 0; padding: 0; box-shadow: none; }
    section { break-inside: auto; page-break-inside: auto; }
    h2 { break-after: avoid; page-break-after: avoid; }
  }
</style>
</head>
<body>
<div class="cert-toolbar">
  <div>${showBackLink ? `<a class="cert-btn" href="/#dossier">&larr; Back to Dissertation Workspace</a>` : ""}</div>
  <button class="cert-btn primary" type="button" onclick="window.print()">Print / Save PDF</button>
</div>
<main class="certificate">
  <header class="cert-header">
    <div>
      <p class="eyebrow">Dissertation Workspace · CODECHECK-Aligned Verification Certificate</p>
      <h1>${escapeHtml(manifest.title || "Untitled Dissertation")}</h1>
      <div class="muted">${manifest.author ? `Author: <strong>${escapeHtml(manifest.author)}</strong>` : "Author: <em>Not specified in thesis.yaml</em>"}</div>
    </div>
    <span class="badge ${badge.cssClass}">${escapeHtml(badge.label)}</span>
  </header>

  <div class="meta-grid">
    <div class="meta-item"><span class="meta-label">Workflow Mode</span><code>${escapeHtml(manifest.mode || "author_draft")}</code></div>
    <div class="meta-item"><span class="meta-label">Generated Timestamp</span>${escapeHtml(generatedAt)}</div>
    <div class="meta-item"><span class="meta-label">Last Check</span>${escapeHtml(lastCheck?.checkedAt || "Not yet run")}</div>
    <div class="meta-item"><span class="meta-label">PubBug Engine</span>${escapeHtml(formatEngineLabel(lastCheck))}</div>
  </div>

  <div class="privacy-banner">
    <strong>Verification Engine:</strong> Core statistical and table checks ran locally on this machine (<code>allow_network: false</code>). Any optional AI analysis is disclosed below.
  </div>

  <section>
    <h2>1. Chapter Readiness &amp; Binding Coverage</h2>
    <div class="kpi-row">
      <div class="kpi"><div class="kpi-val">${escapeHtml(summary.verified)}/${escapeHtml(summary.totalChapters)}</div><div class="kpi-lbl">Verified Chapters</div></div>
      <div class="kpi"><div class="kpi-val">${escapeHtml(summary.stale)}</div><div class="kpi-lbl">Stale Chapters</div></div>
      <div class="kpi"><div class="kpi-val">${escapeHtml(summary.drafting + summary.ready)}</div><div class="kpi-lbl">Drafting / Ready</div></div>
      <div class="kpi"><div class="kpi-val">${escapeHtml(summary.planned)}</div><div class="kpi-lbl">Planned</div></div>
      <div class="kpi"><div class="kpi-val">${escapeHtml(totalFlags === null ? "—" : totalFlags)}</div><div class="kpi-lbl">Deterministic Flags</div></div>
      <div class="kpi"><div class="kpi-val">${escapeHtml(summary.openDisagreements)}</div><div class="kpi-lbl">Open Disagreements</div></div>
    </div>
    <table>
      <thead>
        <tr>
          <th>Chapter</th>
          <th>Status</th>
          <th>Sources</th>
          <th class="num">Flags</th>
          <th>Binding Coverage</th>
          <th class="num">Open Disagreements</th>
        </tr>
      </thead>
      <tbody>
        ${chapterRows}
      </tbody>
    </table>
  </section>

  <section>
    <h2>2. Exhibit Manifest &amp; Freshness</h2>
    <table>
      <thead>
        <tr>
          <th>Exhibit</th>
          <th>Chapter</th>
          <th>State</th>
          <th>Output Files</th>
          <th>SHA-256</th>
        </tr>
      </thead>
      <tbody>
        ${exhibitRows}
      </tbody>
    </table>
  </section>

  <section>
    <h2>3. Compute Jobs &amp; Determinism Rehearsal</h2>
    <table>
      <thead>
        <tr>
          <th>Job</th>
          <th>Chapter</th>
          <th>Command &amp; Seeds</th>
          <th>Design Coverage</th>
          <th>Last Exit</th>
          <th>Determinism Rehearsal</th>
          <th>Last Run</th>
        </tr>
      </thead>
      <tbody>
        ${jobRows}
      </tbody>
    </table>
  </section>

  <section>
    <h2>4. Two-Hypothesis Disagreements &amp; Blocker Decisions</h2>
    <h3>Disagreements</h3>
    <table>
      <thead>
        <tr>
          <th>ID</th>
          <th>Chapter</th>
          <th>Exhibit</th>
          <th>Reported vs Computed</th>
          <th>Detector</th>
          <th>Status</th>
          <th>Resolution</th>
        </tr>
      </thead>
      <tbody>
        ${disagreementRows}
      </tbody>
    </table>
    <h3>Blockers</h3>
    <table>
      <thead>
        <tr>
          <th>ID</th>
          <th>Chapter</th>
          <th>Kind</th>
          <th>Details / Fallback</th>
          <th>Decision</th>
        </tr>
      </thead>
      <tbody>
        ${blockerRows}
      </tbody>
    </table>
  </section>

  <section>
    <h2>5. AI Assistance Disclosure</h2>
    <div class="callout ${aiDisclosure.aiUsed ? "callout-ai" : "callout-det"}">
      <div><span class="pill ${aiDisclosure.aiUsed ? "pill-warn" : "pill-ok"}">${aiDisclosure.aiUsed ? "AI-Assisted (Disclosed)" : "Deterministic Only"}</span></div>
      <p style="margin: 8px 0 0 0;">${escapeHtml(aiDisclosure.statement)}</p>
      ${aiCountsHtml}
    </div>
  </section>

  <section>
    <h2>6. Explicit Unchecked Scope &amp; Limitations</h2>
    <ul class="scope-list">
      <li><strong>Planned / unstarted chapters:</strong> ${plannedChapters.length > 0 ? plannedChapters.map((id) => `<code>${escapeHtml(id)}</code>`).join(", ") : "None"}</li>
      <li><strong>Not yet verified chapters:</strong> ${unverifiedChapters.length > 0 ? unverifiedChapters.map((id) => `<code>${escapeHtml(id)}</code>`).join(", ") : "None"}</li>
      <li><strong>Methodological boundary:</strong> Passing deterministic arithmetic, statistical, freshness, and code checks does not establish raw data provenance, causal identification, or substantive theoretical validity.</li>
    </ul>
  </section>
</main>
</body>
</html>
`;
}

export function generateSsdeReadmeMarkdown(status: Partial<WorkspaceStatus>): string {
  const norm = normalizeStatus(status);
  const { manifest, chapters, jobs, blockers, lastCheck, summary } = norm;
  const aiDisclosure = buildAiDisclosure(status);
  const allBindings = collectAllBindings(chapters);
  const lines: string[] = [];

  lines.push("# Replication Package README");
  lines.push("");
  lines.push("## Overview");
  lines.push("");
  lines.push(`- **Title:** ${manifest.title || "[AUTHOR TO PROVIDE: dissertation or paper title]"}`);
  lines.push(`- **Author:** ${manifest.author || "[AUTHOR TO PROVIDE: author name and affiliation]"}`);
  lines.push(`- **Primary Manuscript:** ${manifest.root_document ? `\`${manifest.root_document}\`` : "[AUTHOR TO PROVIDE: primary manuscript filename]"}`);
  lines.push(`- **Workflow Mode:** \`${manifest.mode || "author_draft"}\``);
  lines.push(`- **Chapters Tracked:** ${summary.totalChapters} (${summary.verified} verified, ${summary.stale} stale, ${summary.planned} planned)`);
  lines.push(`- **Declared Compute Jobs:** ${jobs.length} | **Bound Exhibits:** ${allBindings.length}`);
  lines.push("");
  lines.push(
    "This README follows the Social Science Data Editors (SSDE) replication package template. Fields marked `[AUTHOR TO PROVIDE: ...]` or `[AUTHOR TO VERIFY: ...]` could not be inferred deterministically from `thesis.yaml` and must be completed before archival deposit.",
  );
  lines.push("");

  lines.push("## Data Availability and Provenance Statements");
  lines.push("");
  lines.push(
    "- **Data Access & Ethics:** [AUTHOR TO PROVIDE: data access/IRB statement, licensing terms, and persistent DOI or citation for each primary dataset]",
  );
  const sufficientStatBlockers = blockers.filter((b) => Boolean(b && b.sufficient_statistics));
  const otherBlockers = blockers.filter((b) => Boolean(b && !b.sufficient_statistics));
  if (sufficientStatBlockers.length > 0) {
    lines.push("");
    lines.push("### Sufficient-Statistics & Restricted-Data Notes");
    lines.push("");
    for (const b of sufficientStatBlockers) {
      const ssText =
        typeof b.sufficient_statistics === "string"
          ? b.sufficient_statistics
          : JSON.stringify(b.sufficient_statistics);
      lines.push(
        `- **Blocker \`${b.id || "recorded"}\` (\`${b.chapter || "general"}\`, \`${b.kind || "restricted"}\`):** ${b.reason || "Raw data unavailable; sufficient statistics documented."} Sufficient statistics: \`${ssText}\`.${b.decision?.summary ? ` Decision: ${b.decision.summary}.` : ""}`,
      );
    }
  }
  if (otherBlockers.length > 0) {
    lines.push("");
    lines.push("### Additional Data / Access Blockers Recorded");
    lines.push("");
    for (const b of otherBlockers) {
      lines.push(
        `- **Blocker \`${b.id || "recorded"}\` (\`${b.chapter || "general"}\`, \`${b.kind || "blocker"}\`):** ${b.source_path ? `${b.source_path} → ${b.fallback || "unblocked"}` : b.reason || "recorded"}.${b.decision?.summary ? ` ${b.decision.summary}` : ""}`,
      );
    }
  }
  if (blockers.length === 0) {
    lines.push(
      "- **Redistribution Status:** [AUTHOR TO VERIFY: confirm whether all datasets listed below are publicly redistributable or require restricted-access application]",
    );
  }
  lines.push("");

  lines.push("## Dataset List");
  lines.push("");
  const dataFilesMap = new Map<string, Set<string>>();
  const addDataFile = (filePath: string, ref: string): void => {
    const ext = extnameRel(String(filePath || "")).toLowerCase();
    if (!DATA_FILE_EXTENSIONS.has(ext)) return;
    let set = dataFilesMap.get(filePath);
    if (!set) {
      set = new Set<string>();
      dataFilesMap.set(filePath, set);
    }
    if (ref) set.add(ref);
  };
  for (const ch of chapters) {
    for (const sup of ch.supplements || []) {
      addDataFile(sup, `chapter:\`${ch.id || ""}\``);
    }
  }
  for (const job of jobs) {
    for (const inp of job.inputs || []) {
      addDataFile(inp, `job:\`${job.id}\``);
    }
  }

  if (dataFilesMap.size === 0) {
    lines.push(
      "[AUTHOR TO PROVIDE: list all raw and derived datasets (`.csv`, `.tsv`, `.xlsx`, `.dta`, etc.), their sources, and whether they are included in this archive]",
    );
  } else {
    lines.push("| Data File | Referenced By | Provenance & Access |");
    lines.push("| --- | --- | --- |");
    for (const [filePath, refs] of [...dataFilesMap.entries()].toSorted((a, b) => a[0].localeCompare(b[0]))) {
      lines.push(
        `| \`${escapeMdCell(filePath)}\` | ${escapeMdCell([...refs].join(", "))} | [AUTHOR TO PROVIDE: source citation and redistribution license] |`,
      );
    }
  }
  lines.push("");

  lines.push("## Computational Requirements");
  lines.push("");
  const runtimes = inferRuntimes(chapters, jobs);
  lines.push("### Software Requirements");
  lines.push("");
  if (runtimes.length === 0) {
    lines.push("- [AUTHOR TO PROVIDE: required statistical software, programming languages, and exact package versions]");
  } else {
    for (const rt of runtimes) {
      lines.push(
        `- **${rt.name}** (inferred from ${rt.evidence.map((e) => `\`${e}\``).join(", ")}): [AUTHOR TO VERIFY: exact ${rt.name} version and package/dependency manifest]`,
      );
    }
  }
  lines.push("");
  lines.push("### Memory, Runtime, and Controlled Randomness");
  lines.push("");
  lines.push("- **Hardware & Runtime:** [AUTHOR TO VERIFY: approximate wall-clock runtime, OS, CPU/GPU architecture, and RAM used for full reproduction]");
  const seededCount = jobs.filter((j) => j.seeds_detected).length;
  lines.push(
    jobs.length > 0
      ? `- **Random Seeds:** ${seededCount}/${jobs.length} declared compute jobs have \`seeds_detected: true\`. [AUTHOR TO VERIFY: confirm all stochastic analyses use fixed seeds]`
      : "- **Random Seeds:** [AUTHOR TO VERIFY: state whether stochastic algorithms are used and where random seeds are set]",
  );
  lines.push("");

  lines.push("## Description of Programs / Code");
  lines.push("");
  const scriptFilesMap = new Map<string, Set<string>>();
  const addScriptFile = (filePath: string, ref: string): void => {
    const ext = extnameRel(String(filePath || "")).toLowerCase();
    if (!SCRIPT_FILE_EXTENSIONS.has(ext)) return;
    let set = scriptFilesMap.get(filePath);
    if (!set) {
      set = new Set<string>();
      scriptFilesMap.set(filePath, set);
    }
    if (ref) set.add(ref);
  };
  for (const ch of chapters) {
    for (const sup of ch.supplements || []) {
      addScriptFile(sup, `chapter:\`${ch.id || ""}\``);
    }
  }
  for (const job of jobs) {
    for (const inp of job.inputs || []) {
      addScriptFile(inp, `job:\`${job.id}\``);
    }
  }

  if (jobs.length === 0 && scriptFilesMap.size === 0) {
    lines.push("[AUTHOR TO PROVIDE: description of all scripts, master runner, and directory layout]");
  } else {
    if (jobs.length > 0) {
      lines.push("### Declared Compute Jobs");
      lines.push("");
      lines.push("| Job ID | Chapter | Command | Inputs | Outputs | Design Coverage |");
      lines.push("| --- | --- | --- | --- | --- | --- |");
      for (const j of jobs) {
        const cmd = Array.isArray(j.command) && j.command.length > 0 ? `\`${escapeMdCell(j.command.join(" "))}\`` : "_unspecified_";
        const inputs = (j.inputs || []).length > 0 ? j.inputs.map((f) => `\`${escapeMdCell(f)}\``).join(", ") : "_none_";
        const outputs = (j.outputs || []).length > 0 ? j.outputs.map((f) => `\`${escapeMdCell(f)}\``).join(", ") : "_none_";
        const cov = j.design_count !== undefined ? `${j.run_count ?? 0} of ${j.design_count}` : "—";
        lines.push(`| \`${escapeMdCell(j.id)}\` | \`${escapeMdCell(j.chapter || "—")}\` | ${cmd} | ${inputs} | ${outputs} | ${cov} |`);
      }
      lines.push("");
    }
    if (scriptFilesMap.size > 0) {
      lines.push("### Script Supplements");
      lines.push("");
      for (const [scriptPath, refs] of [...scriptFilesMap.entries()].toSorted((a, b) => a[0].localeCompare(b[0]))) {
        lines.push(`- \`${scriptPath}\` (${[...refs].join(", ")}) — [AUTHOR TO VERIFY: brief purpose of script]`);
      }
      lines.push("");
    }
  }

  lines.push("## Instructions to Replicators");
  lines.push("");
  let step = 1;
  lines.push(
    `${step++}. **Prepare the environment:** Install the required software listed under *Computational Requirements* and confirm input datasets are placed at their declared relative paths. [AUTHOR TO VERIFY: exact package installation command and working directory instructions]`,
  );
  if (jobs.length === 0) {
    lines.push(
      `${step++}. **Execute analysis code:** [AUTHOR TO PROVIDE: exact chronological commands to regenerate all tables, figures, and numerical outputs]`,
    );
  } else {
    for (const j of jobs) {
      const cmdLabel =
        Array.isArray(j.command) && j.command.length > 0
          ? `\`${j.command.join(" ")}\``
          : `[AUTHOR TO PROVIDE: execution command for job \`${j.id}\`]`;
      const seedNote = j.seeds_detected
        ? "Random seed detected."
        : "No random seed flag recorded ([AUTHOR TO VERIFY: deterministic or seed-controlled]).";
      let rehearsalNote = "Determinism rehearsal not yet recorded.";
      if (j.last_rehearsal && typeof j.last_rehearsal === "object") {
        if (j.last_rehearsal.deterministic === true) {
          rehearsalNote = `Determinism rehearsal passed${j.last_rehearsal.runs ? ` across ${j.last_rehearsal.runs} runs` : ""}.`;
        } else if (j.last_rehearsal.deterministic === false) {
          rehearsalNote = "Determinism rehearsal reported output differences ([AUTHOR TO VERIFY: explain non-determinism or tolerance]).";
        }
      }
      const exitNote =
        typeof j.last_exit_code === "number"
          ? ` Last recorded exit code: \`${j.last_exit_code}\`${j.last_run_at ? ` at ${j.last_run_at}` : ""}.`
          : "";
      const outputsNote =
        (j.outputs || []).length > 0
          ? ` Expected outputs: ${j.outputs.map((o) => `\`${o}\``).join(", ")}.`
          : "";
      lines.push(
        `${step++}. **Run job \`${j.id}\` (chapter \`${j.chapter || "—"}\`):** Execute ${cmdLabel}.${outputsNote} ${seedNote} ${rehearsalNote}${exitNote}`,
      );
    }
  }
  lines.push(
    `${step++}. **Verify exhibit hashes and manuscript consistency:** Run \`pubbug dissertation check\` offline to verify all bound exhibit SHA-256 hashes and deterministic PubBug checks.`,
  );
  lines.push("");

  lines.push("## List of Tables and Programs");
  lines.push("");
  if (allBindings.length === 0) {
    lines.push("[AUTHOR TO PROVIDE: table mapping each manuscript table/figure to the program and output file that creates it]");
  } else {
    lines.push("| Exhibit | Chapter | Producing Job | Output Files | Pinned SHA-256 |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const b of allBindings) {
      const prodJob = resolveProducingJob(b, jobs);
      const jobLabel = prodJob
        ? prodJob.command.length
          ? `\`${escapeMdCell(prodJob.id)}\` (\`${escapeMdCell(prodJob.command.join(" "))}\`)`
          : `\`${escapeMdCell(prodJob.id)}\``
        : "[AUTHOR TO PROVIDE: producing script/job]";
      const filesLabel =
        b.output_files.length > 0
          ? b.output_files.map((f) => `\`${escapeMdCell(f)}\``).join(", ")
          : "_none_";
      const shaLabel = b.pinned_output_sha256 ? `\`${shortSha(b.pinned_output_sha256)}\`` : "_unpinned_";
      lines.push(
        `| ${escapeMdCell(b.exhibit)} | \`${escapeMdCell(b.chapterId)}\` | ${jobLabel} | ${filesLabel} | ${shaLabel} |`,
      );
    }
  }
  lines.push("");

  lines.push("## AI Assistance & Verification Notes");
  lines.push("");
  lines.push(`- **AI Disclosure:** ${aiDisclosure.statement}`);
  lines.push(`- **Verification Engine:** ${formatEngineLabel(lastCheck)}`);
  lines.push("- **Deterministic Engine Boundary:** Core PubBug checks run locally (`allow_network: false`); external providers are only contacted if you opt into AI assistance.");
  lines.push(
    `- **Open Disagreements:** ${summary.openDisagreements} | **Stale Chapters:** ${summary.stale}`,
  );
  lines.push("");

  return lines.join("\n");
}

export function renderStandardArtifact(
  status: Partial<WorkspaceStatus>,
  { format, projectDir = "" }: { format?: string | undefined; projectDir?: string | undefined } = {},
): RenderedArtifact {
  if (!format || !Object.prototype.hasOwnProperty.call(FORMAT_DEFAULTS, format)) {
    throw new Error(
      `Unsupported export format "${String(format)}". Expected one of: ${Object.keys(FORMAT_DEFAULTS).join(", ")}.`,
    );
  }
  const typedFormat = format as ExportFormat;

  let content = "";
  if (typedFormat === "codecheck-yml") {
    content = generateCodecheckYaml(status, { projectDir });
  } else if (typedFormat === "codecheck-html") {
    content = generateCodecheckCertificateHtml(status);
  } else if (typedFormat === "ssde-readme") {
    content = generateSsdeReadmeMarkdown(status);
  }

  return {
    format: typedFormat,
    defaultFilename: FORMAT_DEFAULTS[typedFormat],
    content,
    bytes: utf8ByteLength(content),
  };
}
