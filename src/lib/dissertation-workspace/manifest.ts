import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, extname, join, relative, resolve } from "node:path";
import { InProcessPubBugEngineAdapter } from "./engine-adapter";
import { evaluateTwoHypothesisRubric } from "./gates";
import { normalizeDoi } from "./pubbug-handoff";
import {
  MANIFEST_FILENAME,
  STATE_DIRNAME,
  VALID_CHAPTER_STATUSES,
  VALID_DISAGREEMENT_STATUSES,
  VALID_MODES,
  type BlockerEntry,
  type ChapterEntry,
  type ChapterStatus,
  type ComputeJob,
  type DisagreementEntry,
  type DisagreementStatus,
  type PubBugEngineAdapter,
  type ThesisManifest,
  type WorkflowMode,
} from "./types";
import { parseYaml, stringifyYaml } from "./yaml";

export {
  MANIFEST_FILENAME,
  STATE_DIRNAME,
  VALID_CHAPTER_STATUSES,
  VALID_DISAGREEMENT_STATUSES,
  VALID_MODES,
};

const DOC_EXTENSIONS = new Set([".tex", ".pdf", ".docx", ".qmd", ".rmd", ".md", ".txt"]);
const SUPPLEMENT_EXTENSIONS = new Set([
  ".csv",
  ".tsv",
  ".xlsx",
  ".r",
  ".py",
  ".ipynb",
  ".inp",
  ".out",
  ".sas",
  ".do",
  ".jl",
  ".bib",
]);
const SKIP_DIRS = new Set([
  ".git",
  STATE_DIRNAME,
  ".thesis-workbench",
  ".thesis-check",
  "node_modules",
  ".next",
  ".lake",
  "dist",
  "build",
]);

function normalizeRel(projectDir: string, filePath: string): string {
  return relative(projectDir, filePath).split("\\").join("/");
}

function slugify(text: unknown, fallback: string): string {
  const s = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || fallback;
}

export function normalizeManifest(raw: Record<string, unknown> = {}): ThesisManifest {
  const rawEngine = (raw.engine && typeof raw.engine === "object" ? raw.engine : {}) as Record<
    string,
    unknown
  >;
  const rawInvariants = (
    raw.invariants && typeof raw.invariants === "object" ? raw.invariants : {}
  ) as Record<string, unknown>;

  const rawChapters = Array.isArray(raw.chapters) ? raw.chapters : [];
  const chapters: ChapterEntry[] = [];
  for (let idx = 0; idx < rawChapters.length; idx++) {
    const ch = (rawChapters[idx] && typeof rawChapters[idx] === "object"
      ? rawChapters[idx]
      : {}) as Record<string, unknown>;
    const rawBindings = Array.isArray(ch.bindings) ? ch.bindings : [];
    const bindings: ChapterEntry["bindings"] = [];
    for (const rawB of rawBindings) {
      const b = (rawB && typeof rawB === "object" ? rawB : {}) as Record<string, unknown>;
      bindings.push({
        exhibit: String(b.exhibit || ""),
        ...(b.produced_by_job ? { produced_by_job: String(b.produced_by_job) } : {}),
        output_files: Array.isArray(b.output_files) ? b.output_files.map(String) : [],
        pinned_output_sha256: b.pinned_output_sha256 ? String(b.pinned_output_sha256) : "",
      });
    }
    const statusStr = String(ch.status || "");
    const status: ChapterStatus = VALID_CHAPTER_STATUSES.has(statusStr)
      ? (statusStr as ChapterStatus)
      : "drafting";
    chapters.push({
      id: String(ch.id || `ch-${idx + 1}`),
      title: String(ch.title || ch.id || `Chapter ${idx + 1}`),
      status,
      ...(ch.segment_id ? { segment_id: String(ch.segment_id) } : {}),
      sources: Array.isArray(ch.sources)
        ? ch.sources.map(String)
        : ch.source
          ? [String(ch.source)]
          : [],
      supplements: Array.isArray(ch.supplements) ? ch.supplements.map(String) : [],
      checks:
        Array.isArray(ch.checks) && ch.checks.length > 0
          ? ch.checks.map(String)
          : ["inventory", "audit"],
      bindings,
      lean_dirs: Array.isArray(ch.lean_dirs) ? ch.lean_dirs.map(String) : [],
      ...(ch.verified_at ? { verified_at: String(ch.verified_at) } : {}),
      ...(ch.verified_source_sha256
        ? { verified_source_sha256: String(ch.verified_source_sha256) }
        : {}),
    });
  }

  const rawJobs = Array.isArray(raw.jobs) ? raw.jobs : [];
  const jobs: ComputeJob[] = [];
  for (let idx = 0; idx < rawJobs.length; idx++) {
    const job = (rawJobs[idx] && typeof rawJobs[idx] === "object"
      ? rawJobs[idx]
      : {}) as Record<string, unknown>;
    const rawReh =
      job.last_rehearsal && typeof job.last_rehearsal === "object"
        ? (job.last_rehearsal as Record<string, unknown>)
        : null;
    jobs.push({
      id: String(job.id || `job-${idx + 1}`),
      chapter: String(job.chapter || ""),
      runtime: String(job.runtime || "local_shell"),
      command: Array.isArray(job.command) ? job.command.map(String) : [],
      inputs: Array.isArray(job.inputs) ? job.inputs.map(String) : [],
      ...(Array.isArray(job.depends) && job.depends.length > 0
        ? { depends: job.depends.map(String) }
        : {}),
      outputs: Array.isArray(job.outputs) ? job.outputs.map(String) : [],
      ...(job.design_count !== undefined ? { design_count: Number(job.design_count) } : {}),
      ...(job.run_count !== undefined ? { run_count: Number(job.run_count) } : {}),
      seeds_detected: Boolean(job.seeds_detected),
      ...(job.last_run_at ? { last_run_at: String(job.last_run_at) } : {}),
      ...(job.last_exit_code !== undefined ? { last_exit_code: Number(job.last_exit_code) } : {}),
      ...(job.last_inputs_sha256 ? { last_inputs_sha256: String(job.last_inputs_sha256) } : {}),
      ...(job.last_command_sha256 ? { last_command_sha256: String(job.last_command_sha256) } : {}),
      ...(rawReh
        ? {
            last_rehearsal: {
              deterministic: Boolean(rawReh.deterministic),
              ...(rawReh.rehearsed_at ? { rehearsed_at: String(rawReh.rehearsed_at) } : {}),
              diff_files: Array.isArray(rawReh.diff_files) ? rawReh.diff_files.map(String) : [],
            },
          }
        : {}),
    });
  }

  const rawSamples = Array.isArray(rawInvariants.expected_samples)
    ? rawInvariants.expected_samples
    : [];
  const expectedSamples: ThesisManifest["invariants"]["expected_samples"] = [];
  for (const rawS of rawSamples) {
    const s = (rawS && typeof rawS === "object" ? rawS : {}) as Record<string, unknown>;
    expectedSamples.push({
      label: String(s.label || "Sample"),
      n: Number(s.n),
      chapters: Array.isArray(s.chapters) ? s.chapters.map(String) : [],
    });
  }

  const rawDis = Array.isArray(raw.disagreements) ? raw.disagreements : [];
  const disagreements: DisagreementEntry[] = [];
  for (let idx = 0; idx < rawDis.length; idx++) {
    const d = (rawDis[idx] && typeof rawDis[idx] === "object"
      ? rawDis[idx]
      : {}) as Record<string, unknown>;
    const disStatusStr = String(d.status || "");
    const status: DisagreementStatus = VALID_DISAGREEMENT_STATUSES.has(disStatusStr)
      ? (disStatusStr as DisagreementStatus)
      : "open";
    disagreements.push({
      id: String(d.id || `dis-${idx + 1}`),
      chapter: String(d.chapter || ""),
      exhibit: String(d.exhibit || ""),
      reported: String(d.reported || ""),
      computed: String(d.computed || ""),
      source_detector: String(d.source_detector || "manual"),
      status,
      hypotheses: Array.isArray(d.hypotheses)
        ? (d.hypotheses as DisagreementEntry["hypotheses"])
        : [],
      resolution: String(d.resolution || ""),
      ...(d.evidence_image ? { evidence_image: String(d.evidence_image) } : {}),
      ...(d.evidence_caption ? { evidence_caption: String(d.evidence_caption) } : {}),
      ...(Number.isInteger(Number(d.page)) && Number(d.page) >= 1 ? { page: Number(d.page) } : {}),
      ...(d.source_file ? { source_file: String(d.source_file) } : {}),
    });
  }

  const modeStr = String(raw.mode || "");
  const mode: WorkflowMode = VALID_MODES.has(modeStr)
    ? (modeStr as WorkflowMode)
    : "author_draft";

  const manifest: ThesisManifest = {
    schema_version: Number(raw.schema_version) || 1,
    mode,
    title: String(raw.title || "Untitled Dissertation"),
    author: String(raw.author || ""),
    ...(raw.doi ? { doi: normalizeDoi(String(raw.doi)) } : {}),
    root_document: raw.root_document ? String(raw.root_document) : "",
    engine: {
      pubbug_bin: String(rawEngine.pubbug_bin || "auto"),
      allow_network: false,
    },
    chapters,
    jobs,
    invariants: {
      expected_samples: expectedSamples,
      allow_partial_chapters:
        rawInvariants.allow_partial_chapters !== undefined
          ? Boolean(rawInvariants.allow_partial_chapters)
          : raw.mode !== "external_replication",
    },
    blockers: Array.isArray(raw.blockers) ? (raw.blockers as BlockerEntry[]) : [],
    disagreements,
    ...(Array.isArray(raw.ai_history) && raw.ai_history.length > 0
      ? { ai_history: raw.ai_history as NonNullable<ThesisManifest["ai_history"]> }
      : {}),
  };

  return manifest;
}

export function validateManifest(manifest: ThesisManifest): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (manifest.schema_version !== 1) {
    errors.push(`Unsupported schema_version: ${manifest.schema_version} (expected 1)`);
  }
  if (!VALID_MODES.has(manifest.mode)) {
    errors.push(`Invalid mode: ${manifest.mode}`);
  }
  if (manifest.engine?.allow_network === true) {
    errors.push("engine.allow_network must remain false to protect unpublished drafts");
  }

  const chapterIds = new Set<string>();
  for (const ch of manifest.chapters) {
    if (!ch.id) errors.push("Chapter is missing an id");
    if (chapterIds.has(ch.id)) errors.push(`Duplicate chapter id: ${ch.id}`);
    chapterIds.add(ch.id);
    if (!VALID_CHAPTER_STATUSES.has(ch.status)) {
      errors.push(`Chapter ${ch.id} has invalid status: ${ch.status}`);
    }
    if (
      manifest.mode === "external_replication" &&
      !manifest.invariants.allow_partial_chapters &&
      ch.status === "planned"
    ) {
      errors.push(
        `External replication chapter ${ch.id} cannot remain 'planned' when allow_partial_chapters is false`,
      );
    }
  }

  for (const job of manifest.jobs) {
    if (job.chapter && !chapterIds.has(job.chapter)) {
      errors.push(`Job ${job.id} references unknown chapter ${job.chapter}`);
    }
  }

  for (const dis of manifest.disagreements) {
    if (dis.chapter && !chapterIds.has(dis.chapter)) {
      errors.push(`Disagreement ${dis.id} references unknown chapter ${dis.chapter}`);
    }
    if (manifest.mode === "external_replication" && dis.status !== "open") {
      if (!Array.isArray(dis.hypotheses) || dis.hypotheses.length < 2) {
        errors.push(
          `External replication disagreement ${dis.id} requires at least two competing hypotheses`,
        );
      } else {
        const rubric = evaluateTwoHypothesisRubric(dis, { strict: true });
        if (!rubric.passed) {
          errors.push(
            `External replication disagreement ${dis.id} failed Two-Hypothesis rubric: ${rubric.reasons.join("; ")}`,
          );
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export async function loadManifest(
  projectDir: string,
): Promise<{ manifestPath: string; manifest: ThesisManifest }> {
  const manifestPath = join(resolve(projectDir), MANIFEST_FILENAME);
  if (!existsSync(manifestPath)) {
    throw new Error(
      `No ${MANIFEST_FILENAME} found in ${resolve(projectDir)}. Run "pubbug dissertation init" first.`,
    );
  }
  const raw = parseYaml(await readFile(manifestPath, "utf8")) as Record<string, unknown>;
  return { manifestPath, manifest: normalizeManifest(raw) };
}

export async function saveManifest(projectDir: string, manifest: ThesisManifest): Promise<string> {
  const manifestPath = join(resolve(projectDir), MANIFEST_FILENAME);
  const normalized = normalizeManifest(manifest as unknown as Record<string, unknown>);
  await writeFile(manifestPath, stringifyYaml(normalized), "utf8");
  return manifestPath;
}

async function scanDirectory(
  dir: string,
  rootDir: string,
  depth = 0,
  maxDepth = 3,
): Promise<{ docs: string[]; supplements: string[]; leanDirs: Set<string> }> {
  const found = { docs: [] as string[], supplements: [] as string[], leanDirs: new Set<string>() };
  if (depth > maxDepth) return found;

  const entries = await readdir(dir, { withFileTypes: true });
  const sorted = entries.toSorted((a, b) => a.name.localeCompare(b.name));

  for (const entry of sorted) {
    if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = await scanDirectory(abs, rootDir, depth + 1, maxDepth);
      found.docs.push(...sub.docs);
      found.supplements.push(...sub.supplements);
      for (const ld of sub.leanDirs) found.leanDirs.add(ld);
    } else if (entry.isFile()) {
      const ext = extname(entry.name).toLowerCase();
      const rel = normalizeRel(rootDir, abs);
      if (ext === ".lean") {
        found.leanDirs.add(normalizeRel(rootDir, dir) || ".");
      } else if (DOC_EXTENSIONS.has(ext) && entry.name.toLowerCase() !== "readme.md") {
        found.docs.push(rel);
      } else if (SUPPLEMENT_EXTENSIONS.has(ext)) {
        found.supplements.push(rel);
      }
    }
  }
  return found;
}

function dedupeLeanDirs(dirs: Iterable<string>): string[] {
  const unique = [...new Set([...dirs].map((d) => String(d || ".").replace(/\/+$/, "") || "."))];
  if (unique.includes(".")) return ["."];
  const sorted = unique.toSorted((a, b) => a.length - b.length || a.localeCompare(b));
  const kept: string[] = [];
  for (const dir of sorted) {
    if (!kept.some((parent) => dir === parent || dir.startsWith(`${parent}/`))) {
      kept.push(dir);
    }
  }
  return kept;
}

function splitEvidenceList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.flatMap((x) => splitEvidenceList(x));
  }
  if (!raw) return [];
  return String(raw)
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

function pickRootDocument(docs: string[]): string {
  const priority = [
    /(?:^|\/)(?:main|thesis|dissertation|manuscript)\.(?:tex|pdf|docx|qmd|md)$/i,
    /\.pdf$/i,
    /\.tex$/i,
  ];
  for (const re of priority) {
    const match = docs.find((d) => re.test(d));
    if (match) return match;
  }
  return docs.length === 1 ? (docs[0] ?? "") : "";
}

export async function initProject(
  projectDir: string,
  options: {
    mode?: WorkflowMode;
    pubbugBin?: string;
    force?: boolean;
    adapter?: PubBugEngineAdapter;
  } = {},
): Promise<{ manifestPath: string; manifest: ThesisManifest }> {
  const mode = options.mode || "author_draft";
  const pubbugBin = options.pubbugBin || "auto";
  const force = Boolean(options.force);
  const rootDir = resolve(projectDir);
  const manifestPath = join(rootDir, MANIFEST_FILENAME);
  if (existsSync(manifestPath) && !force) {
    throw new Error(`${manifestPath} already exists. Pass --force to overwrite.`);
  }

  const scanned = await scanDirectory(rootDir, rootDir);
  const chapterFiles = scanned.docs.filter((d) =>
    /(?:^|\/)(?:chapters?|ch\d+|sec\d+|appendix|paper\d+|study\d+)/i.test(d),
  );
  const rootDoc = pickRootDocument(scanned.docs);

  const defaultChapterStatus: ChapterStatus =
    mode === "external_replication" ? "ready" : "drafting";
  let detectedAuthor = "";

  let chapters: ChapterEntry[] = [];
  if (chapterFiles.length >= 2) {
    chapters = chapterFiles.map((rel, idx) => {
      const stem = basename(rel, extname(rel));
      return {
        id: slugify(stem, `ch-${idx + 1}`),
        title: stem.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        status: defaultChapterStatus,
        sources: [rel],
        supplements: [],
        checks: ["inventory", "audit"],
        bindings: [],
        lean_dirs: [],
      };
    });
  } else if (rootDoc) {
    try {
      const activeAdapter = options.adapter || new InProcessPubBugEngineAdapter({ pubbugBin });
      const inv = (await activeAdapter.dissertationInventory(resolve(rootDir, rootDoc))) as {
        author?: string;
        metadata?: { author?: string };
        chapters?: Array<{
          id?: string;
          kind?: string;
          number?: string | number;
          title?: string;
          skipProseAudit?: boolean;
        }>;
      };
      if (typeof inv?.author === "string" && inv.author.trim()) {
        detectedAuthor = inv.author.trim();
      } else if (typeof inv?.metadata?.author === "string" && inv.metadata.author.trim()) {
        detectedAuthor = inv.metadata.author.trim();
      }
      const discovered = (inv.chapters || []).filter((c) => !c.skipProseAudit);
      if (discovered.length > 0) {
        const mapped: ChapterEntry[] = [];
        for (let idx = 0; idx < discovered.length; idx++) {
          const seg = discovered[idx];
          if (!seg) continue;
          const entry: ChapterEntry = {
            id: slugify(seg.id || `${seg.kind}-${seg.number}`, `ch-${idx + 1}`),
            title: seg.title || seg.id || `Chapter ${idx + 1}`,
            status: defaultChapterStatus,
            sources: [rootDoc],
            supplements: [],
            checks: ["inventory", "audit"],
            bindings: [],
            lean_dirs: idx === 0 ? dedupeLeanDirs(scanned.leanDirs) : [],
          };
          if (seg.id) entry.segment_id = seg.id;
          mapped.push(entry);
        }
        chapters = mapped;
      }
    } catch {
      // Fall back to single-chapter entry below
    }
  }

  if (chapters.length === 0) {
    const fallbackDocs = rootDoc ? [rootDoc] : scanned.docs.slice(0, 1);
    const hasAnyFiles = fallbackDocs.length > 0 || scanned.supplements.length > 0;
    chapters = [
      {
        id: "ch-1",
        title: fallbackDocs[0] ? basename(fallbackDocs[0]) : "Chapter 1",
        status: hasAnyFiles
          ? defaultChapterStatus
          : mode === "external_replication"
            ? "ready"
            : "planned",
        sources: fallbackDocs,
        supplements: scanned.supplements.slice(0, 20),
        checks:
          fallbackDocs.length > 0
            ? ["inventory", "audit", ...(scanned.supplements.length > 0 ? ["verify"] : [])]
            : ["inventory"],
        bindings: [],
        lean_dirs: dedupeLeanDirs(scanned.leanDirs),
      },
    ];
  } else if (scanned.supplements.length > 0) {
    for (const sup of scanned.supplements) {
      const target =
        chapters.find((ch) => sup.toLowerCase().includes(ch.id.toLowerCase())) || chapters[0];
      if (target) {
        target.supplements.push(sup);
        const checks = target.checks ?? ["inventory", "audit"];
        if (!checks.includes("verify")) checks.push("verify");
        target.checks = checks;
      }
    }
    if (scanned.leanDirs.size > 0 && chapters.every((ch) => (ch.lean_dirs || []).length === 0)) {
      const first = chapters[0];
      if (first) first.lean_dirs = dedupeLeanDirs(scanned.leanDirs);
    }
  }

  const manifest = normalizeManifest({
    schema_version: 1,
    mode,
    title: basename(rootDir).replace(/[-_]+/g, " "),
    author: detectedAuthor,
    root_document: rootDoc,
    engine: {
      pubbug_bin: pubbugBin,
      allow_network: false,
    },
    chapters,
    jobs: [],
    invariants: {
      expected_samples: [],
      allow_partial_chapters: mode !== "external_replication",
    },
    blockers: [],
    disagreements: [],
  });

  await mkdir(join(rootDir, STATE_DIRNAME, "cache"), { recursive: true });
  await saveManifest(rootDir, manifest);
  return { manifestPath, manifest };
}

export async function importReplicationPlan(
  studyDir: string,
  options: { outDir?: string } = {},
): Promise<{ manifestPath: string; manifest: ThesisManifest }> {
  const srcRoot = resolve(studyDir);
  const planPath = join(srcRoot, "REPLICATION-PLAN.yaml");
  if (!existsSync(planPath)) {
    throw new Error(`Missing REPLICATION-PLAN.yaml in ${srcRoot}`);
  }
  const plan = parseYaml(await readFile(planPath, "utf8")) as Record<string, unknown>;

  const disPath = join(srcRoot, "DISAGREEMENTS.yaml");
  const rawDis = existsSync(disPath) ? parseYaml(await readFile(disPath, "utf8")) : null;
  const disList = Array.isArray(rawDis)
    ? rawDis
    : rawDis &&
        typeof rawDis === "object" &&
        Array.isArray((rawDis as { disagreements?: unknown[] }).disagreements)
      ? (rawDis as { disagreements: unknown[] }).disagreements
      : [];

  const parts = Array.isArray(plan.parts) ? (plan.parts as Array<Record<string, unknown>>) : [];
  const statusMap: Record<string, ChapterStatus> = {
    replicated: "verified",
    partly: "ready",
    mismatch: "ready",
    not_attempted: "ready",
    input_unavailable: "ready",
  };
  const chapters: ChapterEntry[] = parts.map((p, idx) => {
    const evidenceFiles = splitEvidenceList(p.evidence);
    const mappedStatus = statusMap[String(p.status || "")] ?? "drafting";
    return {
      id: slugify(p.id, `part-${idx + 1}`),
      title: String(p.label || p.id || `Part ${idx + 1}`),
      status: mappedStatus,
      sources: plan.source_locator ? [String(plan.source_locator)] : [],
      supplements: evidenceFiles,
      checks: ["inventory", "audit"],
      bindings: [],
      lean_dirs: [],
    };
  });

  const blockers: BlockerEntry[] = [];
  for (let idx = 0; idx < parts.length; idx++) {
    const p = parts[idx];
    if (!p) continue;
    const hasLimit = Array.isArray(p.limit_kind)
      ? p.limit_kind.length > 0
      : Boolean(p.limit_kind);
    if (
      p.status === "input_unavailable" ||
      p.status === "not_attempted" ||
      hasLimit ||
      Boolean(p.missing_input)
    ) {
      const kind = Array.isArray(p.limit_kind)
        ? String(p.limit_kind[0] || p.status)
        : String(p.limit_kind || p.status);
      blockers.push({
        id: `blk-${slugify(p.id, String(idx + 1))}`,
        chapter: slugify(p.id, `part-${idx + 1}`),
        kind,
        reason: String(p.reason || p.missing_input || p.scope_reason || ""),
        ...(p.sufficient_statistics
          ? {
              sufficient_statistics:
                p.sufficient_statistics as BlockerEntry["sufficient_statistics"],
            }
          : {}),
        ...(p.reported_to_person
          ? { decision: p.reported_to_person as BlockerEntry["decision"] }
          : {}),
      });
    }
  }

  const chapterIds = new Set(chapters.map((c) => c.id));
  const disagreements: DisagreementEntry[] = disList.map((rawD, idx) => {
    const d = (rawD && typeof rawD === "object" ? rawD : {}) as Record<string, unknown>;
    const coverList = Array.isArray(d.covers) ? d.covers.map((c) => slugify(c, "")) : [];
    const matchedChapter = d.part
      ? slugify(d.part, "")
      : coverList.find((cid) => chapterIds.has(cid)) || "";
    const mappedHypotheses = Array.isArray(d.hypotheses)
      ? d.hypotheses.map((rawH) => {
          const h = (rawH && typeof rawH === "object" ? rawH : {}) as Record<string, unknown>;
          return {
            side: h.side === "source" ? "draft" : String(h.side || "ours"),
            statement: String(h.statement || ""),
            tested: Boolean(h.tested ?? (h.result || h.verdict || h.test)),
            outcome: String(h.outcome || h.result || h.verdict || ""),
          };
        })
      : [];
    return {
      id: String(d.id || `dis-${idx + 1}`),
      chapter: matchedChapter,
      exhibit: String(
        d.location || d.exhibit || (coverList.length ? coverList.join(", ") : d.id || ""),
      ),
      reported: String(d.source_value || d.reported || d.claim || ""),
      computed: String(d.our_value || d.computed || d.ours || ""),
      source_detector: "replication-plan",
      status: d.conclusion === "explained" ? "explained" : "open",
      hypotheses: mappedHypotheses,
      resolution: String(d.resolution || d.conclusion || ""),
    };
  });

  const jobs: ComputeJob[] = [];
  for (const p of parts) {
    if (p.design_count !== undefined) {
      jobs.push({
        id: `job-${slugify(p.id, "grid")}`,
        chapter: slugify(p.id, "part"),
        runtime: "local_shell",
        command: [],
        inputs: [],
        outputs: Array.isArray(p.evidence)
          ? p.evidence.map(String)
          : p.evidence
            ? [String(p.evidence)]
            : [],
        design_count: Number(p.design_count),
        run_count: Number(p.run_count ?? 0),
        seeds_detected: false,
      });
    }
  }

  const manifest = normalizeManifest({
    schema_version: 1,
    mode: "external_replication",
    title: String(plan.dissertation || basename(srcRoot)),
    author: "",
    root_document: plan.source_locator ? String(plan.source_locator) : "",
    engine: { pubbug_bin: "auto", allow_network: false },
    chapters,
    jobs,
    invariants: {
      expected_samples: [],
      allow_partial_chapters: false,
    },
    blockers,
    disagreements,
  });

  const targetDir = resolve(options.outDir || srcRoot);
  const info = await stat(targetDir).catch(() => null);
  if (!info) {
    await mkdir(targetDir, { recursive: true });
  }
  const manifestPath = await saveManifest(targetDir, manifest);
  return { manifestPath, manifest };
}
