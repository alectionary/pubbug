#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";

const USAGE = [
  "Usage:",
  "  node bin/dissertation.mjs inventory <file.pdf|file.tex|file.md|file.txt> [--stub] [--stub-format yaml|json] [--out <file>]",
  "  node bin/dissertation.mjs audit <file.pdf|file.tex|file.md|file.txt> [--plan <coverage.json>] [--out <file>]",
].join("\n");

function getFlagValue(argv, flagName) {
  const idx = argv.indexOf(flagName);
  if (idx < 0 || idx + 1 >= argv.length) return undefined;
  return argv[idx + 1];
}

function getPositionalArgs(argv) {
  const flagsWithValues = new Set(["--out", "--plan", "--stub-format"]);
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token) continue;
    if (flagsWithValues.has(token)) {
      i++;
      continue;
    }
    if (token.startsWith("--")) continue;
    positional.push(token);
  }
  return positional;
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

  const text = rawBytes.toString("utf8");
  return { input: text, filename, sourceSha256 };
}

async function main() {
  const argv = process.argv.slice(2);
  const [cmd, ...rest] = argv;
  if (!cmd || (cmd !== "inventory" && cmd !== "audit")) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  const positional = getPositionalArgs(rest);
  const targetArg = positional[0];
  if (!targetArg) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  const targetPath = resolve(targetArg);
  const outPath = getFlagValue(rest, "--out");
  const { require } = await import("../scripts/load-engine.mjs");
  const pdfExtract = require("../src/lib/forensics/pdf-extract.ts");
  const invMod = require("../src/lib/forensics/dissertation-inventory.ts");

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
    if (outPath) {
      await writeFile(resolve(outPath), output, "utf8");
    } else {
      process.stdout.write(output);
    }
    return;
  }

  const planPath = getFlagValue(rest, "--plan");
  let coveragePlan;
  if (planPath) {
    const rawPlan = await readFile(resolve(planPath), "utf8");
    coveragePlan = JSON.parse(rawPlan);
  }

  const report = await invMod.auditDissertationByChapter(loaded.input, {
    filename: loaded.filename,
    sourceSha256: loaded.sourceSha256,
    ...(coveragePlan ? { coveragePlan } : {}),
  });
  const output = `${JSON.stringify(report, null, 2)}\n`;
  if (outPath) {
    await writeFile(resolve(outPath), output, "utf8");
  } else {
    process.stdout.write(output);
  }
  if (report.coverageValidation && !report.coverageValidation.valid) {
    process.exitCode = 2;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
