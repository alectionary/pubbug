#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const USAGE = [
  "Usage: pubbug dissertation <command> [options]",
  "  Local-first dissertation verification & reproducibility workspace",
  "",
  "Single-file deterministic inspection:",
  "  pubbug dissertation inventory <file.pdf|file.docx|file.tex|file.md|file.txt> [--stub] [--stub-format yaml|json] [--out <file>]",
  "  pubbug dissertation audit <file.pdf|file.docx|file.tex|file.md|file.txt> [--chapter <id>] [--chapters <id1,id2>] [--plan <coverage.json>] [--out <file>]",
  "  pubbug dissertation validate [<source-inventory.json>] [--plan <coverage.json>] [--disagreements <file.json>] [--availability <file.json>] [--mode external_replication|author_draft] [--out <file>]",
  "  pubbug dissertation lean-audit <file.lean|dir> [--inventory <source-inventory.json>] [--theorem-map <map.json>] [--strict] [--out <file>]",
  "  pubbug dissertation pdf-links <file.pdf> [--flag-mutable-blobs] [--no-tex-tokens] [--strict] [--out <file>]",
  "",
  "Stateful workspace & ad hoc self-audit:",
  "  pubbug dissertation init [dir] [--mode author_draft|external_replication] [--pubbug <path>] [--force] [--json]",
  "  pubbug dissertation status [dir] [--json]",
  "  pubbug dissertation check [chapter-id|file] [--dir <dir>] [--no-cache] [--pubbug <path>] [--json]",
  "  pubbug dissertation verify-chapter <chapter-id> [--dir <dir>] [--force] [--json]",
  "  pubbug dissertation run <job-id> [--dir <dir>] --approve [--json]",
  "  pubbug dissertation rehearse <job-id> [--dir <dir>] --approve [--json]",
  "  pubbug dissertation preflight [--dir <dir>] [--json]",
  "  pubbug dissertation apply <bundle.json> [--dir <dir>] [--pubbug <path>] [--json]",
  "  pubbug dissertation submit-pubbug [--dir <dir>] [--doi <doi>] [--id <disagreement-id>] [--include-raw-flags] [--json]",
  "  pubbug dissertation screen-references [--dir <dir>] [--origin <url>] [--json]",
  "  pubbug dissertation import-url <url-or-doi> [--workspace <dir>] [--openalex] [--no-openalex] [--fetchpdf] [--email <email>] [--pubbug <path>] [--json]",
  "  pubbug dissertation export [--dir <dir>] [--format markdown|codecheck-yml|codecheck-html|ssde-readme] [--out <file>] [--json]",
  "  pubbug dissertation import-plan <study-dir> [--out <dir>] [--json]",
  "  pubbug dissertation app [--port <4321>] [--workspace <dir>] [--open]",
  "  pubbug dissertation ui [--dir <dir>] [--port <4321>] [--hub] [--open]",
].join("\n");

const FLAGS_WITH_VALUES = new Set([
  "--out",
  "--plan",
  "--stub-format",
  "--chapter",
  "--chapters",
  "--disagreements",
  "--availability",
  "--inventory",
  "--theorem-map",
  "--mode",
  "--dir",
  "--pubbug",
  "--format",
  "--port",
  "--workspace",
  "--doi",
  "--id",
  "--email",
  "--origin",
]);

function getFlagValue(argv, flagName) {
  const idx = argv.indexOf(flagName);
  if (idx < 0 || idx + 1 >= argv.length) return undefined;
  return argv[idx + 1];
}

function getChapterFilterArgs(argv) {
  const ids = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--chapter" && i + 1 < argv.length) {
      const value = argv[++i];
      if (value && value.trim()) ids.push(value.trim());
    } else if (token === "--chapters" && i + 1 < argv.length) {
      const value = argv[++i];
      if (value) {
        for (const part of value.split(",")) {
          if (part.trim()) ids.push(part.trim());
        }
      }
    }
  }
  return ids;
}

function getPositionalArgs(argv) {
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token) continue;
    if (FLAGS_WITH_VALUES.has(token)) {
      i++;
      continue;
    }
    if (token.startsWith("--")) continue;
    positional.push(token);
  }
  return positional;
}

async function emitOutput(outPath, output) {
  if (outPath) {
    await writeFile(resolve(outPath), output, "utf8");
  } else {
    process.stdout.write(output);
  }
}

function printStatusTable(status) {
  const { manifest, chapters, summary } = status;
  console.log(`${manifest.title}  [${manifest.mode}]`);
  console.log(
    `Verified: ${summary.verified}/${summary.totalChapters} | Stale: ${summary.stale} | Drafting/Ready: ${summary.drafting + summary.ready} | Planned: ${summary.planned} | Open disagreements: ${summary.openDisagreements}\n`,
  );
  for (const ch of chapters) {
    const badge = ch.status.toUpperCase().padEnd(8);
    const staleNote =
      ch.staleness.staleCount > 0 ? ` [${ch.staleness.staleCount} stale exhibit(s)]` : "";
    const disNote =
      ch.openDisagreements > 0 ? ` [${ch.openDisagreements} open disagreement(s)]` : "";
    console.log(`  ${badge}  ${ch.id.padEnd(18)}  ${ch.title}${staleNote}${disNote}`);
  }
  if (status.coverage_warning?.message) {
    console.log(`\nWarning — Incomplete scan coverage:\n  ${status.coverage_warning.message}`);
  }
}

export async function runDissertationCli(
  argv,
  { adapter: injectedAdapter, startServer, fetchImpl, fetchpdfRunner, env } = {},
) {
  const args = Array.isArray(argv) ? argv : [];
  const [cmd, ...rest] = args;

  if (cmd === "--help" || cmd === "-h") {
    console.log(USAGE);
    return 0;
  }
  if (!cmd) {
    console.error(USAGE);
    return 1;
  }

  const positional = getPositionalArgs(rest);
  const targetArg = positional[0];
  const outPath = getFlagValue(rest, "--out");
  const jsonMode = rest.includes("--json");
  const dirFlag = getFlagValue(rest, "--dir");
  const pubbugBin = getFlagValue(rest, "--pubbug");

  const { require } = await import("../scripts/load-engine.mjs");

  // --- Original single-file deterministic inspection subcommands ---
  if (
    cmd === "inventory" ||
    cmd === "audit" ||
    cmd === "validate" ||
    cmd === "lean-audit" ||
    cmd === "pdf-links"
  ) {
    const invMod = require("../src/lib/forensics/dissertation-inventory.ts");
    const docLoader = require("../src/lib/dissertation-workspace/document-loader.ts");

    if (cmd === "validate") {
      const planPath = getFlagValue(rest, "--plan");
      const disagreementsPath = getFlagValue(rest, "--disagreements");
      const availabilityPath = getFlagValue(rest, "--availability");
      const rawMode = getFlagValue(rest, "--mode");
      const mode =
        rawMode === "author_draft" || rawMode === "external_replication" ? rawMode : undefined;
      if (rawMode !== undefined && !mode) {
        console.error(
          `Invalid --mode "${rawMode}". Expected "external_replication" or "author_draft".`,
        );
        return 1;
      }

      if (!planPath && !disagreementsPath && !availabilityPath) {
        console.error(USAGE);
        return 1;
      }
      if (planPath && !targetArg) {
        console.error(USAGE);
        return 1;
      }

      const rawInventory = targetArg
        ? JSON.parse(await readFile(resolve(targetArg), "utf8"))
        : undefined;

      const coverageValidation = planPath
        ? invMod.validateInventoryCoverage(
            rawInventory,
            JSON.parse(await readFile(resolve(planPath), "utf8")),
          )
        : undefined;

      const disagreementsValidation = disagreementsPath
        ? invMod.validateDisagreementRecords(
            JSON.parse(await readFile(resolve(disagreementsPath), "utf8")),
            rawInventory || mode
              ? { ...(rawInventory ? { inventory: rawInventory } : {}), ...(mode ? { mode } : {}) }
              : undefined,
          )
        : undefined;

      const availabilityValidation = availabilityPath
        ? invMod.validateAvailabilityLedger(
            JSON.parse(await readFile(resolve(availabilityPath), "utf8")),
          )
        : undefined;

      const allValid =
        (coverageValidation ? coverageValidation.valid : true) &&
        (disagreementsValidation ? disagreementsValidation.valid : true) &&
        (availabilityValidation ? availabilityValidation.valid : true);

      let payload;
      if (coverageValidation && !disagreementsValidation && !availabilityValidation) {
        payload = coverageValidation;
      } else if (coverageValidation) {
        payload = {
          ...coverageValidation,
          valid: allValid,
          ...(disagreementsValidation ? { disagreementsValidation } : {}),
          ...(availabilityValidation ? { availabilityValidation } : {}),
        };
      } else {
        payload = {
          valid: allValid,
          ...(disagreementsValidation ? { disagreementsValidation } : {}),
          ...(availabilityValidation ? { availabilityValidation } : {}),
        };
      }
      await emitOutput(outPath, `${JSON.stringify(payload, null, 2)}\n`);
      return allValid ? 0 : 2;
    }

    if (!targetArg) {
      console.error(USAGE);
      return 1;
    }

    const targetPath = resolve(targetArg);

    if (cmd === "lean-audit") {
      const leanMod = require("../src/lib/forensics/lean-audit.ts");
      const files = await docLoader.collectLeanAuditFiles(targetPath);
      const report = leanMod.auditLeanFiles(files);

      const inventoryPath = getFlagValue(rest, "--inventory");
      const theoremMapPath = getFlagValue(rest, "--theorem-map");
      let theoremCrossCheck;

      if (inventoryPath || theoremMapPath) {
        const invObj = inventoryPath
          ? JSON.parse(await readFile(resolve(inventoryPath), "utf8"))
          : undefined;
        const statements = Array.isArray(invObj?.statements) ? invObj.statements : [];
        const theoremMap = theoremMapPath
          ? JSON.parse(await readFile(resolve(theoremMapPath), "utf8"))
          : undefined;
        theoremCrossCheck = leanMod.crossCheckLeanTheoremInventory(report, statements, theoremMap);
      }

      const payload = theoremCrossCheck ? { ...report, theoremCrossCheck } : report;
      await emitOutput(outPath, `${JSON.stringify(payload, null, 2)}\n`);

      const strict = rest.includes("--strict");
      if (strict) {
        const hasSevere = report.summary.critical > 0 || report.summary.high > 0;
        const missingProofs = Boolean(theoremCrossCheck && !theoremCrossCheck.allMappedProved);
        if (hasSevere || missingProofs) {
          return 2;
        }
      }
      return 0;
    }

    if (cmd === "pdf-links") {
      const pdfLinksMod = require("../src/lib/forensics/pdf-links-audit.ts");
      const rawBytes = await readFile(targetPath);
      const report = await pdfLinksMod.auditPdfHyperlinks(new Uint8Array(rawBytes), {
        filename: basename(targetPath),
        flagMutableGitBlobs: rest.includes("--flag-mutable-blobs"),
        checkUnresolvedTexTokens: !rest.includes("--no-tex-tokens"),
      });
      await emitOutput(outPath, `${JSON.stringify(report, null, 2)}\n`);
      if (rest.includes("--strict") && !report.clean) {
        return 2;
      }
      return 0;
    }

    const loaded = await docLoader.loadInputDocument(targetPath);

    if (cmd === "inventory") {
      const inventory = invMod.buildSourceInventory(loaded.input, {
        filename: loaded.filename,
        sourceSha256: loaded.sourceSha256,
      });
      const stubMode = rest.includes("--stub");
      const stubFormat = getFlagValue(rest, "--stub-format") === "json" ? "json" : "yaml";
      const output = stubMode
        ? invMod.buildInventoryPlanStub(inventory, stubFormat)
        : `${JSON.stringify(inventory, null, 2)}\n`;
      await emitOutput(outPath, output);
      return 0;
    }

    const planPath = getFlagValue(rest, "--plan");
    let coveragePlan;
    if (planPath) {
      const rawPlan = await readFile(resolve(planPath), "utf8");
      coveragePlan = JSON.parse(rawPlan);
    }
    const chapterIds = getChapterFilterArgs(rest);

    const report = await invMod.auditDissertationByChapter(loaded.input, {
      filename: loaded.filename,
      sourceSha256: loaded.sourceSha256,
      ...(coveragePlan ? { coveragePlan } : {}),
      ...(chapterIds.length > 0 ? { chapterIds } : {}),
    });
    await emitOutput(outPath, `${JSON.stringify(report, null, 2)}\n`);
    if (
      chapterIds.length > 0 &&
      report.totals.chaptersAudited === 0 &&
      Array.isArray(report.unmatchedChapterIds) &&
      report.unmatchedChapterIds.length > 0
    ) {
      console.error(
        `No dissertation chapters matched requested filter: ${report.unmatchedChapterIds.join(", ")}`,
      );
      return 1;
    }
    if (report.coverageValidation && !report.coverageValidation.valid) {
      return 2;
    }
    return 0;
  }

  // --- Stateful dissertation workspace & ad hoc self-audit subcommands ---
  const manifestMod = require("../src/lib/dissertation-workspace/manifest.ts");
  const orchestratorMod = require("../src/lib/dissertation-workspace/orchestrator.ts");
  const adapterMod = require("../src/lib/dissertation-workspace/engine-adapter.ts");
  const dossierMod = require("../src/lib/dissertation-workspace/dossier.ts");
  const exportersMod = require("../src/lib/dissertation-workspace/exporters.ts");
  const aiHelperMod = require("../src/lib/dissertation-workspace/ai-helper.ts");
  const handoffMod = require("../src/lib/dissertation-workspace/pubbug-handoff.ts");
  const nodeStoreMod = require("../src/lib/dissertation-workspace/node-workspace-store.ts");
  const hubMod = require("../src/lib/dissertation-workspace/hub.ts");

  if (cmd === "init") {
    const targetDir = resolve(dirFlag || targetArg || process.cwd());
    const mode = getFlagValue(rest, "--mode") || "author_draft";
    const force = rest.includes("--force");
    const adapter =
      injectedAdapter || new adapterMod.InProcessPubBugEngineAdapter({ pubbugBin: pubbugBin || "auto" });
    const res = await manifestMod.initProject(targetDir, {
      mode,
      pubbugBin: pubbugBin || "auto",
      force,
      adapter,
    });
    if (jsonMode) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(
        `Initialized ${res.manifestPath} (${res.manifest.chapters.length} chapter(s), mode=${res.manifest.mode})`,
      );
    }
    return 0;
  }

  if (cmd === "status") {
    const targetDir = resolve(dirFlag || targetArg || process.cwd());
    const status = await orchestratorMod.getProjectStatus(targetDir);
    if (jsonMode) {
      console.log(JSON.stringify(status, null, 2));
    } else {
      printStatusTable(status);
    }
    return status.validation.valid ? 0 : 2;
  }

  if (cmd === "check") {
    const candidateFile = !dirFlag && targetArg ? resolve(targetArg) : null;
    if (candidateFile && existsSync(candidateFile) && statSync(candidateFile).isFile()) {
      const adhocReport = await orchestratorMod.runAdHocFileCheck(candidateFile, {
        pubbugBin,
        adapter: injectedAdapter,
      });
      if (jsonMode) {
        console.log(JSON.stringify(adhocReport, null, 2));
      } else {
        console.log(
          `Ad hoc offline check: ${adhocReport.file} (PubBug ${adhocReport.engine.pubbugVersion} ${adhocReport.engine.engineHash})`,
        );
        for (const ch of adhocReport.chapters) {
          const tag = ch.totalFlags > 0 ? "FLAGS   " : "CLEAN   ";
          console.log(
            `  ${tag}  ${ch.chapterId.padEnd(18)}  flags=${ch.totalFlags}  consistent=${ch.consistentChecks}`,
          );
        }
        if (adhocReport.coverage_warning?.message) {
          console.log(
            `\nWarning — Incomplete scan coverage:\n  ${adhocReport.coverage_warning.message}`,
          );
        }
      }
      return adhocReport.totalFlags > 0 ? 2 : 0;
    }

    const targetDir = resolve(dirFlag || process.cwd());
    const chapterId = targetArg || null;
    const useCache = !rest.includes("--no-cache");
    const report = await orchestratorMod.runChecks(targetDir, {
      chapterId,
      useCache,
      pubbugBin,
      adapter: injectedAdapter,
    });
    if (jsonMode) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(
        `Checked ${report.chapters.filter((c) => !c.skipped).length} chapter(s) with PubBug ${report.engine.pubbugVersion} (${report.engine.engineHash})`,
      );
      for (const ch of report.chapters) {
        const tag = ch.skipped
          ? "SKIPPED "
          : ch.totalFlags > 0 || ch.staleness.staleCount > 0
            ? "FLAGS   "
            : "CLEAN   ";
        const cacheTag = ch.cached ? " (cached)" : "";
        const skipTag = ch.skipped && ch.skipReason ? ` (${ch.skipReason})` : "";
        console.log(
          `  ${tag}  ${ch.chapterId.padEnd(18)}  flags=${ch.totalFlags}  stale=${ch.staleness.staleCount}${cacheTag}${skipTag}`,
        );
      }
      if (report.rollup.sampleAlerts.length > 0) {
        console.log("\nCross-chapter sample alerts:");
        for (const alert of report.rollup.sampleAlerts) {
          console.log(`  - ${alert.message}`);
        }
      }
      if (report.coverage_warning?.message) {
        console.log(`\nWarning — Incomplete scan coverage:\n  ${report.coverage_warning.message}`);
      }
    }
    const hasIssues =
      report.rollup.totalFlags > 0 ||
      report.rollup.totalStaleBindings > 0 ||
      report.rollup.sampleAlerts.length > 0;
    return hasIssues ? 2 : 0;
  }

  if (cmd === "verify-chapter") {
    const chapterId = targetArg;
    if (!chapterId) {
      console.error("Usage: pubbug dissertation verify-chapter <chapter-id> [--dir <dir>] [--force]");
      return 1;
    }
    const targetDir = resolve(dirFlag || process.cwd());
    const force = rest.includes("--force");
    const res = await orchestratorMod.verifyChapter(targetDir, chapterId, { force });
    if (jsonMode) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(
        `Verified ${res.chapterId} (pinned ${res.pinnedBindings} exhibit binding(s), source=${res.verifiedSourceSha256.slice(0, 12)})`,
      );
    }
    return 0;
  }

  if (cmd === "run") {
    const jobId = targetArg;
    if (!jobId) {
      console.error("Usage: pubbug dissertation run <job-id> [--dir <dir>] --approve");
      return 1;
    }
    const targetDir = resolve(dirFlag || process.cwd());
    const approve = rest.includes("--approve");
    const log = await orchestratorMod.runDeclaredJob(targetDir, jobId, { approve });
    if (jsonMode) {
      console.log(JSON.stringify(log, null, 2));
    } else {
      console.log(
        `Job ${log.jobId} exited ${log.exitCode} (outputsChanged=${log.outputsChanged}, staleChapters=[${log.staleChapters.join(", ")}])`,
      );
    }
    return log.exitCode === 0 ? 0 : 1;
  }

  if (cmd === "rehearse") {
    const jobId = targetArg;
    if (!jobId) {
      console.error("Usage: pubbug dissertation rehearse <job-id> [--dir <dir>] --approve");
      return 1;
    }
    const targetDir = resolve(dirFlag || process.cwd());
    const approve = rest.includes("--approve");
    const res = await orchestratorMod.rehearseDeclaredJob(targetDir, jobId, { approve });
    if (jsonMode) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(
        `Rehearsed ${res.jobId} (2x clean env): deterministic=${res.deterministic}, run1=${res.run1.exitCode}, run2=${res.run2.exitCode}, diffFiles=[${res.diffFiles.join(", ")}]`,
      );
    }
    return res.deterministic ? 0 : 2;
  }

  if (cmd === "preflight") {
    const targetDir = resolve(dirFlag || targetArg || process.cwd());
    const res = await orchestratorMod.runProjectPreflight(targetDir);
    if (jsonMode) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(
        `Preflight scanned ${res.scannedFiles.length} script(s): ${res.summary.defects} defect(s), ${res.summary.normalizations} normalization(s)`,
      );
      for (const f of res.findings) {
        console.log(`  [${f.severity}/${f.category}] ${f.file}:${f.line} (${f.rule}) — ${f.message}`);
      }
    }
    return res.summary.defects > 0 ? 2 : 0;
  }

  if (cmd === "apply") {
    const bundlePath = targetArg;
    if (!bundlePath) {
      console.error("Usage: pubbug dissertation apply <bundle.json> [--dir <dir>]");
      return 1;
    }
    const targetDir = resolve(dirFlag || process.cwd());
    const raw = await readFile(resolve(bundlePath), "utf8");
    const bundle = aiHelperMod.extractBundleFromText(raw);
    const res = await aiHelperMod.applyBundle(targetDir, bundle, {
      pubbugBin,
      adapter: injectedAdapter,
    });
    if (jsonMode) {
      console.log(
        JSON.stringify({ ok: res.ok, applied: res.applied, dossierPath: res.dossierPath }, null, 2),
      );
    } else {
      console.log(`Applied bundle: ${res.applied.summary}`);
      console.log(
        `  files=${res.applied.filesWritten.length} jobs=${res.applied.jobsUpdated.length} bindings=${res.applied.bindingsAdded.length} disagreements=${res.applied.disagreementsUpdated.length} blockers=${res.applied.blockersUpdated.length}`,
      );
      for (const w of res.applied.gateWarnings || []) {
        console.log(`  warning: ${w}`);
      }
      console.log(`Auto-refreshed checks and updated ${res.dossierPath}`);
    }
    return 0;
  }

  if (cmd === "submit-pubbug") {
    const targetDir = resolve(dirFlag || targetArg || process.cwd());
    const status = await orchestratorMod.getProjectStatus(targetDir);
    const manifest = status.manifest || {};
    const doi = handoffMod.normalizeDoi(getFlagValue(rest, "--doi") || manifest.doi || "");
    if (!handoffMod.isValidPubBugDoi(doi)) {
      console.error(
        "A valid published DOI (e.g. --doi 10.12794/metadc1833419 or doi: in thesis.yaml) is required to build a PubBug submission link.",
      );
      return 1;
    }
    const filterId = getFlagValue(rest, "--id");
    const includeRawFlags = rest.includes("--include-raw-flags");
    const handoffs = [];
    const allDisagreements = manifest.disagreements || [];
    const disList = allDisagreements.filter((d) => !filterId || d.id === filterId);
    for (const d of disList) {
      handoffs.push({
        id: d.id,
        label: d.exhibit || d.id,
        ...handoffMod.buildPubBugHandoff({ doi, title: manifest.title || "", disagreement: d }),
      });
    }
    const shouldIncludeRawFlags =
      includeRawFlags ||
      (allDisagreements.length === 0 && !filterId) ||
      (Boolean(filterId) && handoffs.length === 0);
    if (shouldIncludeRawFlags) {
      const findings = [];
      for (const c of status.lastCheck?.chapters || []) {
        for (const f of c.findings || []) {
          findings.push({ chapterId: c.chapterId, ...f });
        }
      }
      for (const f of findings) {
        if (filterId && f.id !== filterId) continue;
        handoffs.push({
          id: f.id || f.detector,
          label: f.label || f.detector,
          ...handoffMod.buildPubBugHandoff({ doi, title: manifest.title || "", finding: f }),
        });
      }
    }
    if (jsonMode) {
      console.log(JSON.stringify({ doi, count: handoffs.length, handoffs }, null, 2));
    } else if (handoffs.length === 0) {
      console.log(`No confirmed discrepancies or PubBug flags found for DOI ${doi}.`);
    } else {
      console.log(`PubBug review & submission links for DOI ${doi} (review before publishing):`);
      for (const h of handoffs) {
        console.log(`  - [${h.kind}] ${h.label}\n    ${h.url}`);
      }
    }
    return 0;
  }

  if (cmd === "screen-references") {
    const targetDir = resolve(dirFlag || targetArg || process.cwd());
    const status = await orchestratorMod.getProjectStatus(targetDir);
    const manifest = status.manifest || {};
    const store = new nodeStoreMod.NodeWorkspaceStore(targetDir);
    const extracted = await handoffMod.extractProjectReferenceIdentifiersFromStore(store, {
      excludeDoi: manifest.doi || "",
    });
    const handoff = handoffMod.buildPubBugScreenHandoff({
      identifiers: extracted.identifiers,
      origin: getFlagValue(rest, "--origin") || "https://pubbug.org",
    });
    if (jsonMode) {
      console.log(
        JSON.stringify(
          {
            ...handoff,
            sources: extracted.sources,
            totalFound: extracted.totalFound,
            truncated: extracted.truncated,
          },
          null,
          2,
        ),
      );
    } else if (!handoff.eligible) {
      console.log(handoff.reason);
    } else {
      console.log(
        `Found ${handoff.count} public reference identifier(s) across ${extracted.sources.length} file(s).`,
      );
      console.log("PubBug /screen link (only public DOIs/PMIDs/arXiv IDs — no draft text):");
      console.log(`  ${handoff.url}`);
    }
    return handoff.eligible ? 0 : 1;
  }

  if (cmd === "import-url") {
    const targetUrl = targetArg;
    if (!targetUrl) {
      console.error(
        "Usage: pubbug dissertation import-url <url-or-doi> [--workspace <dir>] [--openalex] [--no-openalex] [--fetchpdf] [--email <email>] [--json]",
      );
      return 1;
    }
    const workspaceDir = getFlagValue(rest, "--workspace");
    const openAlexFallback = rest.includes("--no-openalex")
      ? false
      : rest.includes("--openalex")
        ? true
        : undefined;
    const fetchpdfFallback = rest.includes("--fetchpdf") ? true : undefined;
    const unpaywallEmail = getFlagValue(rest, "--email");
    const res = await hubMod.createProjectFromUrl({
      ...(workspaceDir ? { workspaceDir: resolve(workspaceDir) } : {}),
      inputUrl: targetUrl,
      pubbugBin: pubbugBin || "auto",
      adapter: injectedAdapter,
      ...(fetchImpl ? { fetchImpl } : {}),
      ...(openAlexFallback !== undefined ? { openAlexFallback } : {}),
      ...(fetchpdfFallback !== undefined ? { fetchpdfFallback } : {}),
      ...(unpaywallEmail ? { unpaywallEmail } : {}),
      ...(fetchpdfRunner ? { fetchpdfRunner } : {}),
      ...(env ? { env } : {}),
    });
    if (jsonMode) {
      console.log(
        JSON.stringify(
          {
            projectDir: res.projectDir,
            sourceUrl: res.sourceUrl,
            pdfUrl: res.pdfUrl,
            recoverySource: res.recoverySource,
            doi: res.manifest.doi || "",
            title: res.manifest.title,
          },
          null,
          2,
        ),
      );
    } else {
      console.log(`Imported published work into ${res.projectDir} (via ${res.recoverySource})`);
      if (res.manifest.doi) console.log(`  DOI: ${res.manifest.doi}`);
      console.log(`  PDF: ${res.pdfUrl}`);
    }
    return 0;
  }

  if (cmd === "export") {
    const targetDir = resolve(dirFlag || process.cwd());
    const format = getFlagValue(rest, "--format") || "markdown";
    if (format === "markdown" || format === "md") {
      const res = await dossierMod.exportDossier(targetDir, outPath || "VERIFICATION-APPENDIX.md");
      if (jsonMode) {
        console.log(
          JSON.stringify(
            { format: "markdown", outPath: res.outPath, bytes: Buffer.byteLength(res.markdown) },
            null,
            2,
          ),
        );
      } else {
        console.log(`Wrote verification report to ${res.outPath}`);
      }
      return 0;
    }
    const res = await exportersMod.exportStandardArtifact(targetDir, { format, outPath });
    if (jsonMode) {
      console.log(
        JSON.stringify({ format: res.format, outPath: res.outPath, bytes: res.bytes }, null, 2),
      );
    } else {
      console.log(`Wrote ${res.format} artifact to ${res.outPath}`);
    }
    return 0;
  }

  if (cmd === "import-plan") {
    const studyDir = targetArg;
    if (!studyDir) {
      console.error("Usage: pubbug dissertation import-plan <study-dir> [--out <dir>]");
      return 1;
    }
    const res = await manifestMod.importReplicationPlan(studyDir, { outDir: outPath });
    if (jsonMode) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(
        `Imported replication plan into ${res.manifestPath} (${res.manifest.chapters.length} part(s))`,
      );
    }
    return 0;
  }

  if (cmd === "ui" || cmd === "app") {
    const serverMod = require("../src/lib/dissertation-workspace/server.ts");
    const serverStarter = startServer || serverMod.startUiServer;
    const explicitDir = dirFlag || targetArg;
    const targetDir = explicitDir
      ? resolve(explicitDir)
      : cmd === "app"
        ? null
        : resolve(process.cwd());
    const workspaceDir = getFlagValue(rest, "--workspace");
    const startOnHub = cmd === "app" || rest.includes("--hub");
    const port = Number(getFlagValue(rest, "--port") || 4321);
    const shouldOpen = rest.includes("--open");
    const uiHtmlPath = join(
      dirname(fileURLToPath(import.meta.url)),
      "..",
      "src",
      "lib",
      "dissertation-workspace",
      "ui.html",
    );
    const { url } = await serverStarter(targetDir, {
      port,
      pubbugBin,
      adapter: injectedAdapter,
      workspaceDir,
      startOnHub,
      uiHtmlPath,
    });
    console.log("");
    console.log(`PubBug Dissertation Workspace is running locally at: ${url}`);
    console.log(
      `Mode:                                              ${startOnHub ? "Visual Start Hub (drag & drop PDF / paste URL)" : targetDir}`,
    );
    console.log(
      "Local server:                                      127.0.0.1 only (core checks run offline; optional AI runs only when invoked)",
    );
    console.log("");
    if (shouldOpen) {
      try {
        const opener =
          process.platform === "darwin"
            ? ["open", [url]]
            : process.platform === "win32"
              ? ["cmd", ["/c", "start", "", url]]
              : ["xdg-open", [url]];
        const child = spawn(opener[0], opener[1], { detached: true, stdio: "ignore" });
        child.unref();
        console.log("Opened in your default browser. Press Ctrl+C here when finished.");
      } catch {
        console.log(`Open ${url} in Chrome, Safari, or Edge. Press Ctrl+C here when finished.`);
      }
    } else {
      console.log(
        `Open ${url} in Chrome, Safari, or Edge (or re-run with --open). Press Ctrl+C to stop.`,
      );
    }
    return null;
  }

  console.error(`Unknown command "${cmd}".\n\n${USAGE}`);
  return 1;
}

export const runCli = runDissertationCli;

const isDirectRun =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectRun) {
  process.stdout.on("error", (err) => {
    if (err && err.code === "EPIPE") process.exit(0);
  });
  try {
    const code = await runDissertationCli(process.argv.slice(2));
    if (typeof code === "number") {
      process.exitCode = code;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
