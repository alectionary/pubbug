#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const USAGE = [
  "Usage:",
  "  node bin/dissertation.mjs inventory <file.pdf|file.tex|file.md|file.txt> [--stub] [--stub-format yaml|json] [--out <file>]",
  "  node bin/dissertation.mjs audit <file.pdf|file.tex|file.md|file.txt> [--chapter <id>] [--chapters <id1,id2>] [--plan <coverage.json>] [--out <file>]",
  "  node bin/dissertation.mjs validate [<source-inventory.json>] [--plan <coverage.json>] [--disagreements <file.json>] [--availability <file.json>] [--mode external_replication|author_draft] [--out <file>]",
  "  node bin/dissertation.mjs lean-audit <file.lean|dir> [--inventory <source-inventory.json>] [--theorem-map <map.json>] [--strict] [--out <file>]",
  "  node bin/dissertation.mjs pdf-links <file.pdf> [--flag-mutable-blobs] [--no-tex-tokens] [--strict] [--out <file>]",
].join("\n");

const TEX_INCLUDE_RE = /\\(input|include|subfile)\s*\{([^}]+)\}/g;
const MAX_TEX_EXPANSIONS = 256;
const LEAN_SKIP_DIRS = new Set([".git", "node_modules", ".lake"]);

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

function stripUnescapedTexComment(line) {
  for (let i = 0; i < line.length; i++) {
    if (line[i] !== "%") continue;
    let backslashes = 0;
    for (let j = i - 1; j >= 0 && line[j] === "\\"; j--) {
      backslashes++;
    }
    if (backslashes % 2 === 0) {
      return line.slice(0, i);
    }
  }
  return line;
}

function isContainedWithin(rootDir, targetPath) {
  const rel = relative(rootDir, targetPath);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

async function resolveContainedTexTarget(rawTarget, rootRealDir, currentDir) {
  const cleaned = rawTarget.trim().replace(/^["']|["']$/g, "");
  if (!cleaned || cleaned.startsWith("/") || cleaned.startsWith("\\")) {
    return null;
  }
  const withExt = extname(cleaned) ? cleaned : `${cleaned}.tex`;
  const searchDirs = currentDir === rootRealDir ? [rootRealDir] : [rootRealDir, currentDir];
  for (const baseDir of searchDirs) {
    const candidate = resolve(baseDir, withExt);
    if (!isContainedWithin(rootRealDir, candidate)) {
      continue;
    }
    try {
      const realCandidate = await realpath(candidate);
      if (!isContainedWithin(rootRealDir, realCandidate)) {
        continue;
      }
      return realCandidate;
    } catch {
      continue;
    }
  }
  return null;
}

async function expandTexFileRecursive(filePath, rootRealDir, visited, state) {
  const realFile = await realpath(filePath);
  if (visited.has(realFile) || state.expansions >= MAX_TEX_EXPANSIONS) {
    return "";
  }
  visited.add(realFile);
  state.expansions++;

  const rawText = await readFile(realFile, "utf8");
  const currentDir = dirname(realFile);
  const rawLines = rawText.replace(/\r\n?/g, "\n").split("\n");
  const outLines = [];

  for (const rawLine of rawLines) {
    const activePart = stripUnescapedTexComment(rawLine);
    const matches = [...activePart.matchAll(TEX_INCLUDE_RE)];
    if (matches.length === 0) {
      outLines.push(rawLine);
      continue;
    }

    let cursor = 0;
    let expandedLine = "";
    for (const m of matches) {
      const matchStart = m.index ?? 0;
      const directive = m[1];
      const targetSpec = m[2] ?? "";
      expandedLine += activePart.slice(cursor, matchStart);
      cursor = matchStart + m[0].length;

      const resolvedPath = await resolveContainedTexTarget(targetSpec, rootRealDir, currentDir);
      if (!resolvedPath || visited.has(resolvedPath)) {
        continue;
      }
      const nested = await expandTexFileRecursive(resolvedPath, rootRealDir, visited, state);
      if (directive === "include") {
        expandedLine += `\n\f\n${nested}\n\f\n`;
      } else {
        expandedLine += nested;
      }
    }
    expandedLine += activePart.slice(cursor);
    outLines.push(expandedLine);
  }

  return outLines.join("\n");
}

async function loadInputDocument(filePath, pdfExtract) {
  const rawBytes = await readFile(filePath);
  const sourceSha256 = createHash("sha256").update(rawBytes).digest("hex");
  const filename = basename(filePath);
  const ext = extname(filePath).toLowerCase();

  if (ext === ".pdf") {
    const ab = rawBytes.buffer.slice(
      rawBytes.byteOffset,
      rawBytes.byteOffset + rawBytes.byteLength,
    );
    const unpacked = await pdfExtract.unpackDissertationPdf(ab, filename);
    return { input: unpacked, filename, sourceSha256 };
  }

  if (ext === ".tex") {
    const rootRealDir = await realpath(dirname(filePath));
    const expanded = await expandTexFileRecursive(
      filePath,
      rootRealDir,
      new Set(),
      { expansions: 0 },
    );
    return { input: expanded, filename, sourceSha256 };
  }

  const text = rawBytes.toString("utf8");
  return { input: text, filename, sourceSha256 };
}

async function collectLeanAuditFiles(targetPath) {
  const info = await stat(targetPath);
  if (info.isFile()) {
    const content = await readFile(targetPath, "utf8");
    return [{ name: basename(targetPath), content }];
  }

  const collected = [];
  async function walk(dir) {
    const entries = await readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (LEAN_SKIP_DIRS.has(entry.name)) continue;
        await walk(join(dir, entry.name));
      } else if (entry.isFile()) {
        const lower = entry.name.toLowerCase();
        if (
          lower.endsWith(".lean") ||
          entry.name === "lake-manifest.json" ||
          entry.name === "lean-toolchain"
        ) {
          const full = join(dir, entry.name);
          const relName = relative(targetPath, full).split("\\").join("/");
          const content = await readFile(full, "utf8");
          collected.push({ name: relName, content });
        }
      }
    }
  }
  await walk(targetPath);
  return collected;
}

async function emitOutput(outPath, output) {
  if (outPath) {
    await writeFile(resolve(outPath), output, "utf8");
  } else {
    process.stdout.write(output);
  }
}

export async function runDissertationCli(argv) {
  const args = Array.isArray(argv) ? argv : [];
  const [cmd, ...rest] = args;
  const supported = new Set(["inventory", "audit", "validate", "lean-audit", "pdf-links"]);
  if (!cmd || !supported.has(cmd)) {
    console.error(USAGE);
    return 1;
  }

  const positional = getPositionalArgs(rest);
  const targetArg = positional[0];
  const outPath = getFlagValue(rest, "--out");
  const { require } = await import("../scripts/load-engine.mjs");
  const invMod = require("../src/lib/forensics/dissertation-inventory.ts");

  if (cmd === "validate") {
    const planPath = getFlagValue(rest, "--plan");
    const disagreementsPath = getFlagValue(rest, "--disagreements");
    const availabilityPath = getFlagValue(rest, "--availability");
    const rawMode = getFlagValue(rest, "--mode");
    const mode =
      rawMode === "author_draft" || rawMode === "external_replication" ? rawMode : undefined;
    if (rawMode !== undefined && !mode) {
      console.error(`Invalid --mode "${rawMode}". Expected "external_replication" or "author_draft".`);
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
    const files = await collectLeanAuditFiles(targetPath);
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

  const pdfExtract = require("../src/lib/forensics/pdf-extract.ts");
  const loaded = await loadInputDocument(targetPath, pdfExtract);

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

const isDirectRun =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectRun) {
  process.stdout.on("error", (err) => {
    if (err && err.code === "EPIPE") process.exit(0);
  });
  try {
    process.exitCode = await runDissertationCli(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
