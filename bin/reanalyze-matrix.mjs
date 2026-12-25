#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { require } from "../scripts/load-engine.mjs";

const {
  compareReportedOlsToMoments,
  evaluateImpliedCovarianceFit,
  reestimateMediationFromMoments,
  reestimateOlsFromMoments,
} = require("../src/lib/forensics/sufficient-stats.ts");

const {
  compareMonteCarloCell,
  compareMonteCarloGrid,
} = require("../src/lib/forensics/mcse-compare.ts");

const USAGE = [
  "Usage:",
  "  node bin/reanalyze-matrix.mjs ols <spec.json> [--out <file.json>]",
  "  node bin/reanalyze-matrix.mjs mediation <spec.json> [--out <file.json>]",
  "  node bin/reanalyze-matrix.mjs cfa <spec.json> [--out <file.json>]",
  "  node bin/reanalyze-matrix.mjs mcse <spec.json> [--out <file.json>]",
  "  node bin/reanalyze-matrix.mjs --help",
].join("\n");

function parseArgs(args) {
  const positionals = [];
  const flags = new Map();
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === "--help" || token === "-h") {
      flags.set("--help", "true");
    } else if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      if (eq !== -1) {
        flags.set(token.slice(0, eq), token.slice(eq + 1));
      } else {
        const next = args[i + 1];
        if (next === undefined) {
          throw new Error(`Missing value for option ${token}.`);
        }
        flags.set(token, next);
        i += 1;
      }
    } else {
      positionals.push(token);
    }
  }
  return { positionals, flags };
}

async function loadJsonSpec(specPath) {
  const fullPath = resolve(specPath);
  const raw = await readFile(fullPath, "utf8");
  const parsed = JSON.parse(raw);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Expected a JSON object in "${specPath}".`);
  }
  return parsed;
}

export async function runMatrixReanalysisCli(argv) {
  if (!Array.isArray(argv) || argv.length === 0) {
    throw new Error(USAGE);
  }
  if (argv.includes("--help") || argv.includes("-h")) {
    return { help: USAGE };
  }
  const [command, ...rest] = argv;
  const { positionals, flags } = parseArgs(rest);
  const specPath = positionals[0];
  if (!specPath) {
    throw new Error(`Subcommand "${command}" requires a <spec.json> path.\n${USAGE}`);
  }
  const spec = await loadJsonSpec(specPath);

  let result;
  if (command === "ols") {
    const { reported, ...momentSpec } = spec;
    const estimation = reestimateOlsFromMoments(momentSpec);
    if (reported !== undefined) {
      const comparison = compareReportedOlsToMoments(momentSpec, reported);
      result = { mode: "ols", estimation, comparison };
    } else {
      result = { mode: "ols", estimation };
    }
  } else if (command === "mediation") {
    result = {
      mode: "mediation",
      result: reestimateMediationFromMoments(spec),
    };
  } else if (command === "cfa") {
    result = {
      mode: "cfa",
      result: evaluateImpliedCovarianceFit(spec),
    };
  } else if (command === "mcse") {
    if (Array.isArray(spec.cells)) {
      result = {
        mode: "mcse_grid",
        result: compareMonteCarloGrid(spec.cells, spec.options),
      };
    } else {
      result = {
        mode: "mcse_cell",
        result: compareMonteCarloCell(spec),
      };
    }
  } else {
    throw new Error(`Unknown subcommand "${command}".\n${USAGE}`);
  }

  const outPath = flags.get("--out");
  if (outPath) {
    await writeFile(resolve(outPath), `${JSON.stringify(result, null, 2)}\n`, "utf8");
  }
  return result;
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectRun) {
  process.stdout.on("error", (err) => {
    if (err && err.code === "EPIPE") process.exit(0);
  });
  try {
    const output = await runMatrixReanalysisCli(process.argv.slice(2));
    if (output && typeof output === "object" && "help" in output && typeof output.help === "string") {
      process.stdout.write(`${output.help}\n`);
    } else {
      process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${msg}\n`);
    if (!msg.includes("Usage:")) {
      process.stderr.write(`\n${USAGE}\n`);
    }
    process.exitCode = 2;
  }
}
