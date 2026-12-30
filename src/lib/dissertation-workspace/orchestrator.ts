import { execFile } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { promisify } from "node:util";
import { collectLeanAuditFiles } from "./document-loader";
import { DEFAULT_DOSSIER_FILENAME, exportDossier } from "./dossier";
import { InProcessPubBugEngineAdapter } from "./engine-adapter";
import {
  computeChapterCacheKey,
  evaluateChapterStaleness,
  hashFilesCombined,
  sha256File,
  sha256Text,
} from "./hash-graph";
import { attachUpstreamStaleness, hashJobInputsAndCommand } from "./lineage";
import { loadManifest, saveManifest, STATE_DIRNAME, validateManifest } from "./manifest";
import {
  rehearseJobDeterminism,
  scanProjectPreflight,
  type JobRehearsalResult,
} from "./preflight";
import { getProjectStatus } from "./project-status";
import {
  aggregatePageCoverage,
  buildCoverageWarning,
  computeChapterBindingCoverage,
  computeProjectBindingCoverage,
  extractAuditPageCoverage,
} from "./provenance";
import type {
  ChapterInventorySnapshot,
  CheckFinding,
  CoverageWarning,
  EngineInfo,
  LastCheckChapter,
  LastCheckReport,
  PageCoverageSummary,
  ProjectPreflightReport,
  PubBugEngineAdapter,
  SampleAlert,
  ThesisManifest,
} from "./types";

export { getProjectStatus };

const execFileAsync = promisify(execFile);
const SAMPLE_N_RE = /\b[Nn]\s*=\s*(\d{2,7})\b/g;

function extractSampleSizesFromText(text: string): Array<{ n: number; occurrences: number }> {
  const counts = new Map<number, number>();
  for (const match of String(text || "").matchAll(SAMPLE_N_RE)) {
    const n = Number(match[1]);
    if (Number.isInteger(n) && n >= 10) {
      counts.set(n, (counts.get(n) || 0) + 1);
    }
  }
  const entries: Array<{ n: number; occurrences: number }> = [];
  for (const [n, occurrences] of counts.entries()) {
    entries.push({ n, occurrences });
  }
  return entries.toSorted((a, b) => b.occurrences - a.occurrences || b.n - a.n);
}

async function ensureStateDirs(projectDir: string): Promise<string> {
  const base = join(resolve(projectDir), STATE_DIRNAME);
  await mkdir(join(base, "cache"), { recursive: true });
  await mkdir(join(base, "inventories"), { recursive: true });
  await mkdir(join(base, "jobs"), { recursive: true });
  await mkdir(join(base, "snapshots"), { recursive: true });
  return base;
}

export async function runProjectPreflight(projectDir: string): Promise<ProjectPreflightReport> {
  const rootDir = resolve(projectDir);
  const { manifest } = await loadManifest(rootDir);
  const candidates = new Set<string>();
  for (const ch of manifest.chapters || []) {
    for (const sup of ch.supplements || []) candidates.add(sup);
  }
  for (const job of manifest.jobs || []) {
    for (const inp of job.inputs || []) candidates.add(inp);
    for (const dep of job.depends || []) candidates.add(dep);
  }
  return scanProjectPreflight(rootDir, [...candidates].toSorted());
}

function buildCrossChapterRollup(
  manifest: ThesisManifest,
  chapterRuns: LastCheckChapter[],
  chapterSampleMap: Map<string, Array<{ n: number; occurrences: number }>>,
) {
  const exhibits: Array<Record<string, unknown>> = [];
  const statements: Array<Record<string, unknown>> = [];
  const seeds: Array<Record<string, unknown>> = [];
  const sampleAlerts: SampleAlert[] = [];

  for (const run of chapterRuns) {
    const inv = run.inventory;
    if (inv) {
      for (const item of inv.items || []) {
        exhibits.push({ ...item, thesisChapterId: run.chapterId });
      }
      for (const st of inv.statements || []) {
        statements.push({ ...st, thesisChapterId: run.chapterId });
      }
      for (const seed of inv.seeds || []) {
        seeds.push({ ...seed, thesisChapterId: run.chapterId });
      }
    }
  }

  for (const invSample of manifest.invariants?.expected_samples || []) {
    const targetChapters =
      invSample.chapters && invSample.chapters.length > 0
        ? invSample.chapters
        : chapterRuns.filter((r) => !r.skipped).map((r) => r.chapterId);

    for (const chId of targetChapters) {
      const observed = chapterSampleMap.get(chId);
      if (!observed || observed.length === 0) continue;
      const hasExpected = observed.some((o) => o.n === invSample.n);
      if (!hasExpected) {
        sampleAlerts.push({
          severity: "MEDIUM",
          kind: "cross_chapter_sample_drift",
          label: invSample.label,
          chapterId: chId,
          expectedN: invSample.n,
          observedNs: observed.slice(0, 6).map((o) => o.n),
          message: `Chapter ${chId} does not report expected ${invSample.label} N=${invSample.n} (observed: ${observed
            .slice(0, 5)
            .map((o) => `N=${o.n}`)
            .join(", ")})`,
        });
      }
    }
  }

  const totalFlags = chapterRuns.reduce((sum, r) => sum + (r.totalFlags || 0), 0);
  const totalConsistentChecks = chapterRuns.reduce((sum, r) => sum + (r.consistentChecks || 0), 0);
  const extractionWarnings: unknown[] = [];
  const seenWarnings = new Set<string>();
  for (const run of chapterRuns) {
    for (const w of run.extractionWarnings || []) {
      const key = typeof w === "string" ? w : JSON.stringify(w);
      if (seenWarnings.has(key)) continue;
      seenWarnings.add(key);
      extractionWarnings.push(w);
    }
  }
  const totalStaleBindings = chapterRuns.reduce(
    (sum, r) =>
      sum +
      (r.staleness?.staleCount || 0) +
      (r.staleness?.bindings || []).filter((b) => b.state === "upstream_stale").length,
    0,
  );
  const bindingCoverage = computeProjectBindingCoverage(manifest.chapters, chapterRuns);
  const pageCoverageEntries: PageCoverageSummary[] = [];
  for (const run of chapterRuns) {
    if (!run.rawReports || typeof run.rawReports !== "object") continue;
    for (const [rel, raw] of Object.entries(run.rawReports)) {
      if (raw?.pageCoverage) {
        pageCoverageEntries.push({ ...raw.pageCoverage, source: raw.pageCoverage.source || rel });
      } else if (raw?.totals || run.inventory) {
        pageCoverageEntries.push(
          extractAuditPageCoverage(
            { totals: raw?.totals, inventory: run.inventory },
            { source: rel },
          ),
        );
      }
    }
  }
  const pageCoverage = aggregatePageCoverage(pageCoverageEntries);
  const coverage_warning = buildCoverageWarning(pageCoverage);

  return {
    exhibitsTotal: exhibits.length,
    statementsTotal: statements.length,
    seedsTotal: seeds.length,
    totalFlags,
    totalConsistentChecks,
    extractionWarnings,
    totalStaleBindings,
    sampleAlerts,
    bindingCoverage,
    pageCoverage,
    coverage_warning,
    mergedInventory: {
      tool: "thesis-workbench/rollup",
      items: exhibits,
      statements,
      seeds,
    },
  };
}

export async function runChecks(
  projectDir: string,
  options: {
    chapterId?: string | null;
    useCache?: boolean;
    pubbugBin?: string;
    adapter?: PubBugEngineAdapter;
  } = {},
): Promise<LastCheckReport> {
  const chapterId = options.chapterId ?? null;
  const useCache = options.useCache !== false;
  const rootDir = resolve(projectDir);
  const stateDir = await ensureStateDirs(rootDir);
  const { manifest } = await loadManifest(rootDir);
  const validation = validateManifest(manifest);
  if (!validation.valid) {
    throw new Error(`Invalid thesis.yaml:\n- ${validation.errors.join("\n- ")}`);
  }

  const adapter =
    options.adapter ||
    new InProcessPubBugEngineAdapter({
      pubbugBin: options.pubbugBin || manifest.engine?.pubbug_bin || "auto",
    });
  const engineInfo = await adapter.getEngineInfo();

  const targetChapters = chapterId
    ? manifest.chapters.filter((ch) => ch.id === chapterId)
    : manifest.chapters;

  if (chapterId && targetChapters.length === 0) {
    throw new Error(`Unknown chapter "${chapterId}" in thesis.yaml`);
  }

  const rootDocSha256 =
    manifest.root_document && existsSync(resolve(rootDir, manifest.root_document))
      ? await sha256File(resolve(rootDir, manifest.root_document))
      : "";

  const chapterRuns: LastCheckChapter[] = [];
  const chapterSampleMap = new Map<string, Array<{ n: number; occurrences: number }>>();

  const preparedChapters = [];
  const batchedSegmentsByAbs = new Map<string, string[]>();
  for (const ch of targetChapters) {
    const baseStaleness = await evaluateChapterStaleness(rootDir, ch);
    const staleness = await attachUpstreamStaleness(rootDir, baseStaleness, manifest.jobs);
    const isSkipped =
      ch.status === "planned" || (ch.sources.length === 0 && ch.supplements.length === 0);
    const checksList = ch.checks ?? ["inventory", "audit"];
    const leanInputs = [];
    if (!isSkipped && engineInfo.capabilities.includes("lean-audit")) {
      for (const dir of ch.lean_dirs || []) {
        const path = resolve(rootDir, dir);
        const files = existsSync(path) ? await collectLeanAuditFiles(path) : null;
        leanInputs.push([dir, sha256Text(JSON.stringify(files))]);
      }
    }
    const cacheKey = isSkipped
      ? ""
      : computeChapterCacheKey({
          chapterId: ch.id,
          sourcesSha256: staleness.sourcesCombinedSha256,
          supplementsSha256: staleness.supplementsCombinedSha256,
          leanSha256: leanInputs.length ? sha256Text(JSON.stringify(leanInputs)) : undefined,
          checks: checksList,
          engineHash: engineInfo.engineHash,
          rootDocSha256: ch.segment_id ? rootDocSha256 : "",
        });
    const cacheFile = cacheKey ? join(stateDir, "cache", `${cacheKey}.json`) : "";
    const isCached = Boolean(useCache && cacheFile && existsSync(cacheFile));
    preparedChapters.push({ ch, checksList, staleness, isSkipped, cacheKey, cacheFile, isCached });

    if (
      !isSkipped &&
      !isCached &&
      ch.segment_id &&
      (checksList.includes("audit") || checksList.includes("inventory"))
    ) {
      for (const rel of ch.sources) {
        const abs = resolve(rootDir, rel);
        if (!existsSync(abs)) continue;
        const list = batchedSegmentsByAbs.get(abs) || [];
        list.push(ch.segment_id);
        batchedSegmentsByAbs.set(abs, list);
      }
    }
  }

  const batchedAuditReports = new Map<string, Record<string, unknown>>();
  const supportsChapterFilter = engineInfo.capabilities.includes("dissertation-chapter-filter");
  for (const [abs, segIds] of batchedSegmentsByAbs.entries()) {
    const uniqueSegIds = [...new Set(segIds)];
    if (uniqueSegIds.length >= 2) {
      const { report } = await adapter.dissertationAudit(
        abs,
        supportsChapterFilter ? { chapterIds: uniqueSegIds } : {},
      );
      batchedAuditReports.set(abs, report as Record<string, unknown>);
    }
  }

  for (const { ch, checksList, staleness, isSkipped, cacheKey, cacheFile, isCached } of preparedChapters) {
    if (isSkipped) {
      chapterRuns.push({
        chapterId: ch.id,
        title: ch.title,
        status: ch.status,
        skipped: true,
        skipReason:
          ch.status === "planned"
            ? "Chapter is marked planned"
            : "No source or supplement files listed",
        cached: false,
        staleness,
        totalFlags: 0,
        consistentChecks: 0,
        extractionWarnings: [],
        findings: [],
        inventory: null,
      });
      continue;
    }

    let combinedText = "";
    for (const rel of ch.sources) {
      const abs = resolve(rootDir, rel);
      if (existsSync(abs) && /\.(?:tex|md|txt|qmd|rmd)$/i.test(rel)) {
        combinedText += `\n${await readFile(abs, "utf8")}`;
      }
    }
    if (combinedText) {
      chapterSampleMap.set(ch.id, extractSampleSizesFromText(combinedText));
    }

    if (isCached) {
      const cachedRun = JSON.parse(await readFile(cacheFile, "utf8")) as LastCheckChapter;
      const baseFindings = (cachedRun.findings || []).filter(
        (f) => f.detector !== "workbench:staleness" && f.detector !== "workbench:upstream_staleness",
      );
      for (const b of staleness.bindings) {
        if (b.state === "stale") {
          baseFindings.push({
            detector: "workbench:staleness",
            severity: "HIGH",
            label: `Stale exhibit (${b.exhibit})`,
            excerpt: `Output changed since last pin: ${b.output_files.join(", ")}`,
            source: b.output_files[0] || ch.id,
          });
        } else if (b.state === "upstream_stale") {
          baseFindings.push({
            detector: "workbench:upstream_staleness",
            severity: "HIGH",
            label: `Upstream-stale exhibit (${b.exhibit})`,
            excerpt: `Job ${b.upstream_job_id || "unknown"} inputs or command changed since last run`,
            source: b.output_files[0] || ch.id,
          });
        }
      }
      chapterRuns.push({
        ...cachedRun,
        status: staleness.isStale ? "stale" : ch.status,
        cached: true,
        staleness,
        findings: baseFindings,
        bindingCoverage: computeChapterBindingCoverage(ch, cachedRun.inventory || null),
      });
      continue;
    }

    const findings: CheckFinding[] = [];
    let chapterInventory: ChapterInventorySnapshot | null = null;
    let totalFlags = 0;
    let consistentChecks = 0;
    const extractionWarnings: unknown[] = [];
    const rawReports: NonNullable<LastCheckChapter["rawReports"]> = {};

    for (const rel of ch.sources) {
      const abs = resolve(rootDir, rel);
      if (!existsSync(abs)) {
        findings.push({
          detector: "workbench:missing_file",
          severity: "HIGH",
          label: "Missing chapter source file",
          excerpt: rel,
          source: rel,
        });
        totalFlags++;
        continue;
      }

      const chapterFilter =
        ch.segment_id && supportsChapterFilter ? [ch.segment_id] : undefined;

      if (checksList.includes("audit") || checksList.includes("inventory")) {
        const batched = ch.segment_id ? batchedAuditReports.get(abs) : null;
        const report = (batched
          ? batched
          : (
              await adapter.dissertationAudit(
                abs,
                chapterFilter ? { chapterIds: chapterFilter } : {},
              )
            ).report) as {
          chapters?: Array<{
            chapter?: { id?: string };
            skipped?: boolean;
            consistentChecks?: number;
            totalFlags?: number;
            findingLocators?: CheckFinding[];
          }>;
          totals?: {
            totalPages?: number;
            skippedPages?: number;
            consistentChecks?: number;
            totalFlags?: number;
          };
          auditedAt?: string;
          filteredChapterIds?: string[];
          inventory?: ChapterInventorySnapshot;
          extractionWarnings?: Array<{ chapterId?: string } | string>;
        };

        const matchingSegs =
          batched && ch.segment_id
            ? (report.chapters || []).filter((seg) => seg.chapter?.id === ch.segment_id)
            : report.chapters || [];

        rawReports[rel] = {
          ...(report.totals ? { totals: report.totals } : {}),
          ...(report.auditedAt ? { auditedAt: report.auditedAt } : {}),
          ...(ch.segment_id
            ? { filteredChapterIds: [ch.segment_id] }
            : report.filteredChapterIds
              ? { filteredChapterIds: report.filteredChapterIds }
              : {}),
          batched: Boolean(batched),
          pageCoverage: extractAuditPageCoverage(report, { source: rel }),
        };
        if (!chapterInventory && report.inventory) {
          if (batched && ch.segment_id) {
            const segItems = (report.inventory.items || []).filter(
              (i) => i.chapterId === ch.segment_id,
            );
            const segStatements = (report.inventory.statements || []).filter(
              (s) => s.chapterId === ch.segment_id,
            );
            const segSeeds = (report.inventory.seeds || []).filter(
              (s) => s.chapterId === ch.segment_id,
            );
            chapterInventory = {
              ...report.inventory,
              items: segItems,
              statements: segStatements,
              seeds: segSeeds,
              summary: {
                ...report.inventory.summary,
                totalExhibits: segItems.length,
                statements: segStatements.length,
                seedCount: segSeeds.length,
              },
            };
          } else {
            chapterInventory = report.inventory;
          }
        }
        if (Array.isArray(report.extractionWarnings)) {
          for (const w of report.extractionWarnings) {
            if (
              !batched ||
              typeof w === "string" ||
              !w.chapterId ||
              w.chapterId === ch.segment_id
            ) {
              extractionWarnings.push(w);
            }
          }
        }
        if (batched && ch.segment_id) {
          for (const seg of matchingSegs) {
            if (seg.skipped) continue;
            consistentChecks += seg.consistentChecks || 0;
          }
        } else {
          consistentChecks += report.totals?.consistentChecks || 0;
        }
        for (const seg of matchingSegs) {
          if (seg.skipped) continue;
          totalFlags += seg.totalFlags || 0;
          for (const loc of seg.findingLocators || []) {
            findings.push({
              ...loc,
              source: rel,
            });
          }
        }
      }
    }

    if (checksList.includes("verify") && ch.supplements.length > 0) {
      for (const rel of ch.supplements) {
        const abs = resolve(rootDir, rel);
        if (!existsSync(abs)) {
          findings.push({
            detector: "workbench:missing_supplement",
            severity: "MEDIUM",
            label: "Missing supplement file",
            excerpt: rel,
            source: rel,
          });
          totalFlags++;
          continue;
        }
        try {
          const verified = await adapter.verifyPath(abs);
          const rep = verified.report as {
            findings?: Array<Record<string, unknown>>;
            issues?: Array<Record<string, unknown>>;
          };
          const supFlags = Array.isArray(rep?.findings)
            ? rep.findings
            : Array.isArray(rep?.issues)
              ? rep.issues
              : [];
          for (const item of supFlags) {
            totalFlags++;
            findings.push({
              detector: String(item.detector || item.kind || "pubbug:verify"),
              severity: String(item.severity || "MEDIUM"),
              label: String(
                item.label ||
                  item.title ||
                  item.message ||
                  item.ruleId ||
                  item.location ||
                  "Supplement flag",
              ),
              excerpt: String(item.excerpt || item.detail || rel),
              source: rel,
            });
          }
        } catch (err: unknown) {
          findings.push({
            detector: "workbench:verify_error",
            severity: "LOW",
            label: "Supplement verification error",
            excerpt: err instanceof Error ? err.message : String(err),
            source: rel,
          });
        }
      }
    }

    if ((ch.lean_dirs || []).length > 0 && engineInfo.capabilities.includes("lean-audit")) {
      for (const leanDir of ch.lean_dirs || []) {
        const absLean = resolve(rootDir, leanDir);
        if (!existsSync(absLean)) continue;
        const leanRes = await adapter.leanAudit(absLean);
        const rep = leanRes.report as { findings?: Array<Record<string, unknown>> };
        for (const lf of rep?.findings || []) {
          totalFlags++;
          findings.push({
            detector: "pubbug:lean-audit",
            severity: String(lf.severity || "HIGH"),
            label: String(lf.rule || lf.kind || lf.detector || "Lean proof issue"),
            excerpt: String(lf.excerpt || lf.message || leanDir),
            source: leanDir,
          });
        }
      }
    }

    if (checksList.includes("pdf-links") && engineInfo.capabilities.includes("pdf-links")) {
      for (const rel of ch.sources.filter((s) => s.toLowerCase().endsWith(".pdf"))) {
        const absPdf = resolve(rootDir, rel);
        if (!existsSync(absPdf)) continue;
        const pdfRes = await adapter.pdfLinksAudit(absPdf);
        const rep = pdfRes.report as {
          clean?: boolean;
          findings?: Array<Record<string, unknown>>;
          issues?: Array<Record<string, unknown>>;
        };
        if (rep && rep.clean === false) {
          const pdfFindings = rep.findings || rep.issues || [];
          for (const issue of pdfFindings) {
            totalFlags++;
            findings.push({
              detector: "pubbug:pdf-links",
              severity: String(issue.severity || "MEDIUM"),
              label: String(issue.detector || issue.kind || "PDF hyperlink issue"),
              excerpt: String(issue.uri || issue.url || issue.excerpt || issue.message || rel),
              source: rel,
              ...(Number.isInteger(Number(issue.page)) && Number(issue.page) >= 1
                ? { page: Number(issue.page) }
                : {}),
            });
          }
        }
      }
    }

    for (const b of staleness.bindings) {
      if (b.state === "stale") {
        findings.push({
          detector: "workbench:staleness",
          severity: "HIGH",
          label: `Stale exhibit (${b.exhibit})`,
          excerpt: `Output changed since last pin: ${b.output_files.join(", ")}`,
          source: b.output_files[0] || ch.id,
        });
      } else if (b.state === "upstream_stale") {
        findings.push({
          detector: "workbench:upstream_staleness",
          severity: "HIGH",
          label: `Upstream-stale exhibit (${b.exhibit})`,
          excerpt: `Job ${b.upstream_job_id || "unknown"} inputs or command changed since last run`,
          source: b.output_files[0] || ch.id,
        });
      }
    }

    const bindingCoverage = computeChapterBindingCoverage(ch, chapterInventory);

    const runResult: LastCheckChapter = {
      chapterId: ch.id,
      title: ch.title,
      status: staleness.isStale ? "stale" : ch.status,
      skipped: false,
      cached: false,
      cacheKey,
      staleness,
      bindingCoverage,
      totalFlags,
      consistentChecks,
      extractionWarnings,
      findings,
      inventory: chapterInventory,
      rawReports,
      checkedAt: new Date().toISOString(),
    };

    await writeFile(cacheFile, `${JSON.stringify(runResult, null, 2)}\n`, "utf8");
    chapterRuns.push(runResult);
  }

  const rollup = buildCrossChapterRollup(manifest, chapterRuns, chapterSampleMap);
  const preflight = await runProjectPreflight(rootDir);
  await writeFile(
    join(stateDir, "inventories", "merged-inventory.json"),
    `${JSON.stringify(rollup.mergedInventory, null, 2)}\n`,
    "utf8",
  );

  const report: LastCheckReport = {
    projectDir: rootDir,
    title: manifest.title,
    mode: manifest.mode,
    checkedAt: new Date().toISOString(),
    engine: engineInfo,
    chapters: chapterRuns,
    preflight,
    coverage_warning: rollup.coverage_warning,
    rollup: {
      exhibitsTotal: rollup.exhibitsTotal,
      statementsTotal: rollup.statementsTotal,
      seedsTotal: rollup.seedsTotal,
      totalFlags: rollup.totalFlags,
      totalConsistentChecks: rollup.totalConsistentChecks,
      extractionWarnings: rollup.extractionWarnings,
      totalStaleBindings: rollup.totalStaleBindings,
      sampleAlerts: rollup.sampleAlerts,
      bindingCoverage: rollup.bindingCoverage,
      pageCoverage: rollup.pageCoverage,
      coverage_warning: rollup.coverage_warning,
    },
  };

  await writeFile(
    join(stateDir, "last-check.json"),
    `${JSON.stringify(report, null, 2)}\n`,
    "utf8",
  );

  return report;
}

async function refreshExistingDossierIfPresent(rootDir: string): Promise<void> {
  const dossierPath = join(rootDir, DEFAULT_DOSSIER_FILENAME);
  if (!existsSync(dossierPath)) return;
  try {
    await exportDossier(rootDir, DEFAULT_DOSSIER_FILENAME);
  } catch {}
}

export async function runAdHocFileCheck(
  filePath: string,
  options: { pubbugBin?: string; adapter?: PubBugEngineAdapter } = {},
): Promise<{
  adhoc: true;
  mode: "author_draft";
  file: string;
  engine: EngineInfo;
  totalFlags: number;
  totalConsistentChecks: number;
  chapters: Array<{
    chapterId: string;
    title: string;
    totalFlags: number;
    consistentChecks: number;
    findings: CheckFinding[];
  }>;
  pageCoverage: PageCoverageSummary;
  coverage_warning: CoverageWarning | null;
}> {
  const absFile = resolve(filePath);
  if (!existsSync(absFile) || !statSync(absFile).isFile()) {
    throw new Error(`Draft file not found: ${absFile}`);
  }
  const adapter =
    options.adapter || new InProcessPubBugEngineAdapter({ pubbugBin: options.pubbugBin || "auto" });
  const engine = await adapter.getEngineInfo();
  const auditRes = await adapter.dissertationAudit(absFile);
  const report = (auditRes?.report || {}) as {
    chapters?: Array<{
      chapterId?: string;
      id?: string;
      title?: string;
      chapter?: { id?: string; title?: string };
      findings?: CheckFinding[];
      findingLocators?: CheckFinding[];
      totalFlags?: number;
      consistentChecks?: number;
    }>;
    totals?: {
      totalPages?: number;
      skippedPages?: number;
      totalFlags?: number;
      consistentChecks?: number;
    };
    inventory?: ChapterInventorySnapshot;
  };
  const rawChapters = Array.isArray(report.chapters) ? report.chapters : [];
  const chapters = rawChapters.map((ch, idx) => {
    const findings = Array.isArray(ch.findings)
      ? ch.findings
      : Array.isArray(ch.findingLocators)
        ? ch.findingLocators
        : [];
    const totalFlags = typeof ch.totalFlags === "number" ? ch.totalFlags : findings.length;
    const consistentChecks = typeof ch.consistentChecks === "number" ? ch.consistentChecks : 0;
    return {
      chapterId: String(ch.chapterId || ch.chapter?.id || ch.id || `ch-${idx + 1}`),
      title: String(ch.title || ch.chapter?.title || ch.chapterId || `Chapter ${idx + 1}`),
      totalFlags,
      consistentChecks,
      findings,
    };
  });
  const totalFlags =
    typeof report.totals?.totalFlags === "number"
      ? report.totals.totalFlags
      : chapters.reduce((sum, c) => sum + c.totalFlags, 0);
  const totalConsistentChecks =
    typeof report.totals?.consistentChecks === "number"
      ? report.totals.consistentChecks
      : chapters.reduce((sum, c) => sum + c.consistentChecks, 0);
  const entryCoverage = extractAuditPageCoverage(report, { source: basename(absFile) });
  const pageCoverage = aggregatePageCoverage([entryCoverage]);
  const coverage_warning = buildCoverageWarning(pageCoverage);

  return {
    adhoc: true,
    mode: "author_draft",
    file: absFile,
    engine,
    totalFlags,
    totalConsistentChecks,
    chapters,
    pageCoverage,
    coverage_warning,
  };
}

export async function verifyChapter(
  projectDir: string,
  chapterId: string,
  options: { force?: boolean } = {},
): Promise<{
  chapterId: string;
  status: string;
  verifiedAt: string;
  verifiedSourceSha256: string;
  pinnedBindings: number;
}> {
  const rootDir = resolve(projectDir);
  const stateDir = await ensureStateDirs(rootDir);
  const { manifest } = await loadManifest(rootDir);
  const chapter = manifest.chapters.find((c) => c.id === chapterId);
  if (!chapter) {
    throw new Error(`Unknown chapter "${chapterId}" in thesis.yaml`);
  }

  const staleness = await evaluateChapterStaleness(rootDir, chapter);
  if (staleness.missingSources.length > 0) {
    throw new Error(
      `Cannot verify ${chapterId}: missing source files (${staleness.missingSources.join(", ")})`,
    );
  }
  if (staleness.missingOutputCount > 0) {
    throw new Error(`Cannot verify ${chapterId}: one or more bound output_files are missing`);
  }
  const openDisagreements = (manifest.disagreements || []).filter(
    (d) => d.chapter === chapter.id && d.status === "open",
  );
  if (openDisagreements.length > 0 && !options.force) {
    const ids = openDisagreements.map((d) => d.id).join(", ");
    throw new Error(
      `Cannot verify ${chapterId}: ${openDisagreements.length} open disagreement(s) remain (${ids}). Resolve or defer them first, or pass --force.`,
    );
  }

  for (let i = 0; i < (chapter.bindings || []).length; i++) {
    const res = staleness.bindings[i];
    const binding = chapter.bindings[i];
    if (res?.current_output_sha256 && binding) {
      binding.pinned_output_sha256 = res.current_output_sha256;
    }
  }

  const snapshotChunks: string[] = [];
  for (const rel of chapter.sources) {
    const abs = resolve(rootDir, rel);
    if (existsSync(abs) && /\.(?:tex|md|txt|qmd|rmd)$/i.test(rel)) {
      snapshotChunks.push(`%% SOURCE: ${rel}\n${await readFile(abs, "utf8")}`);
    }
  }
  if (snapshotChunks.length > 0) {
    await writeFile(
      join(stateDir, "snapshots", `${chapter.id}.txt`),
      snapshotChunks.join("\n\n"),
      "utf8",
    );
  }

  chapter.status = "verified";
  chapter.verified_at = new Date().toISOString();
  chapter.verified_source_sha256 = staleness.sourcesCombinedSha256;
  await saveManifest(rootDir, manifest);
  await refreshExistingDossierIfPresent(rootDir);

  return {
    chapterId: chapter.id,
    status: chapter.status,
    verifiedAt: chapter.verified_at,
    verifiedSourceSha256: chapter.verified_source_sha256,
    pinnedBindings: (chapter.bindings || []).length,
  };
}

export async function runDeclaredJob(
  projectDir: string,
  jobId: string,
  options: { approve?: boolean } = {},
): Promise<Record<string, unknown>> {
  if (!options.approve) {
    throw new Error(
      `Refusing to execute job "${jobId}" without explicit approval. Re-run with --approve after inspecting the command in thesis.yaml.`,
    );
  }
  const rootDir = resolve(projectDir);
  const stateDir = await ensureStateDirs(rootDir);
  const { manifest } = await loadManifest(rootDir);
  const job = manifest.jobs.find((j) => j.id === jobId);
  if (!job) {
    throw new Error(`Unknown job "${jobId}" in thesis.yaml`);
  }
  if (!Array.isArray(job.command) || job.command.length === 0) {
    throw new Error(`Job "${jobId}" has no command defined in thesis.yaml`);
  }

  const beforeInputState = await hashJobInputsAndCommand(rootDir, job);
  const beforeOutputs = await hashFilesCombined(rootDir, job.outputs);
  const startedAt = new Date().toISOString();

  let exitCode = 0;
  let stdout = "";
  let stderr = "";
  try {
    const exe = job.command[0] ?? "";
    const cmdArgs = job.command.slice(1);
    const res = await execFileAsync(exe, cmdArgs, {
      cwd: rootDir,
      timeout: 30 * 60 * 1000,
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

  const afterOutputs = await hashFilesCombined(rootDir, job.outputs);
  const outputsChanged = beforeOutputs.combinedSha256 !== afterOutputs.combinedSha256;

  job.last_run_at = new Date().toISOString();
  job.last_exit_code = exitCode;
  if (exitCode === 0) {
    const targetCount = Math.max(1, Number(job.design_count || 1));
    job.run_count = Math.max(Number(job.run_count || 0), targetCount);
  }
  job.last_inputs_sha256 = beforeInputState.inputsSha256;
  job.last_command_sha256 = beforeInputState.commandSha256;

  const staleChapters: string[] = [];
  if (outputsChanged) {
    for (const ch of manifest.chapters) {
      const bound = (ch.bindings || []).some(
        (b) =>
          b.produced_by_job === job.id ||
          (b.output_files || []).some((f) => job.outputs.includes(f)),
      );
      if (bound && ch.status === "verified") {
        ch.status = "stale";
        staleChapters.push(ch.id);
      }
    }
  }

  await saveManifest(rootDir, manifest);

  const runLog = {
    jobId: job.id,
    chapter: job.chapter,
    command: job.command,
    startedAt,
    finishedAt: job.last_run_at,
    exitCode,
    inputsSha256: beforeInputState.inputsSha256,
    commandSha256: beforeInputState.commandSha256,
    outputsSha256Before: beforeOutputs.combinedSha256,
    outputsSha256After: afterOutputs.combinedSha256,
    outputsChanged,
    staleChapters,
    stdoutTail: stdout.slice(-4000),
    stderrTail: stderr.slice(-4000),
  };

  await writeFile(
    join(stateDir, "jobs", `${job.id}-last.json`),
    `${JSON.stringify(runLog, null, 2)}\n`,
    "utf8",
  );
  await refreshExistingDossierIfPresent(rootDir);

  return runLog;
}

export async function rehearseDeclaredJob(
  projectDir: string,
  jobId: string,
  options: { approve?: boolean } = {},
): Promise<JobRehearsalResult> {
  const rootDir = resolve(projectDir);
  const stateDir = await ensureStateDirs(rootDir);
  const { manifest } = await loadManifest(rootDir);
  const job = manifest.jobs.find((j) => j.id === jobId);
  if (!job) {
    throw new Error(`Unknown job "${jobId}" in thesis.yaml`);
  }

  const inputState = await hashJobInputsAndCommand(rootDir, job);
  const rehearsal = await rehearseJobDeterminism(rootDir, job, {
    approve: Boolean(options.approve),
  });

  job.last_run_at = rehearsal.rehearsedAt;
  job.last_exit_code = rehearsal.run2.exitCode;
  if (rehearsal.run2.exitCode === 0) {
    const targetCount = Math.max(1, Number(job.design_count || 1));
    job.run_count = Math.max(Number(job.run_count || 0), targetCount);
  }
  job.last_inputs_sha256 = inputState.inputsSha256;
  job.last_command_sha256 = inputState.commandSha256;
  job.last_rehearsal = {
    deterministic: rehearsal.deterministic,
    rehearsed_at: rehearsal.rehearsedAt,
    diff_files: rehearsal.diffFiles,
  };

  await saveManifest(rootDir, manifest);
  await writeFile(
    join(stateDir, "jobs", `${job.id}-rehearsal.json`),
    `${JSON.stringify(rehearsal, null, 2)}\n`,
    "utf8",
  );
  await refreshExistingDossierIfPresent(rootDir);

  return rehearsal;
}
