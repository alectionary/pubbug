#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { require } from "../scripts/load-engine.mjs";

const {
  calibrateAxis,
  compareClaimToDigitizedValue,
  digitizePdfVectorPage,
  digitizeRasterImage,
} = require("../src/lib/figure-digitize.ts");

const USAGE = [
  "Usage:",
  "  node bin/digitize.mjs vector <file.pdf> [<page> | --page <n>] [--x-refs p1:v1,p2:v2] [--y-refs p1:v1,p2:v2] [--x-log] [--y-log] [--position-error 0.05] [--max-marker-size 24] [--min-subpath-ops 1]",
  "  node bin/digitize.mjs raster <image.png|jpg|webp> --rgb r,g,b [--tol 40] [--min-pixels 4] [--x-refs p1:v1,p2:v2] [--y-refs p1:v1,p2:v2] [--x-log] [--y-log]",
  "  node bin/digitize.mjs compare --reported <val> --digitized <val> --reading-error <err> [--operator =|<|>|<=|>=] [--label <name>]",
].join("\n");

const VALID_OPERATORS = new Set(["=", "<", ">", "<=", ">="]);

function parseFlagArgs(args) {
  const positionals = [];
  const flags = new Map();
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === "--x-log" || token === "--y-log" || token === "--help" || token === "-h") {
      flags.set(token, "true");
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

function parseRefsFlag(raw) {
  if (!raw) return undefined;
  const pairs = raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (pairs.length < 2) {
    throw new Error("Axis reference list must contain at least two position:value pairs.");
  }
  return pairs.map((pair) => {
    const pieces = pair.split(":");
    if (pieces.length !== 2) {
      throw new Error(`Invalid reference pair "${pair}". Expected position:value.`);
    }
    const position = Number(pieces[0]);
    const value = Number(pieces[1]);
    if (!Number.isFinite(position) || !Number.isFinite(value)) {
      throw new Error(`Non-numeric reference pair "${pair}".`);
    }
    return { position, value };
  });
}

function parseRgbFlag(raw) {
  if (!raw) throw new Error("Missing required --rgb r,g,b option.");
  const parts = raw.split(",").map((p) => Number(p.trim()));
  if (parts.length !== 3 || !parts.every((n) => Number.isFinite(n) && n >= 0 && n <= 255)) {
    throw new Error(`Invalid --rgb value "${raw}". Expected three integers in 0..255.`);
  }
  return parts;
}

function parseFiniteNumber(raw, name) {
  const value = Number(raw);
  if (raw === undefined || raw === "" || !Number.isFinite(value)) {
    throw new Error(`Invalid numeric value for ${name}.`);
  }
  return value;
}

export async function runDigitizeCli(argv) {
  if (!Array.isArray(argv) || argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    throw new Error(USAGE);
  }
  const [command, ...rest] = argv;
  const { positionals, flags } = parseFlagArgs(rest);

  const xRefs = parseRefsFlag(flags.get("--x-refs"));
  const yRefs = parseRefsFlag(flags.get("--y-refs"));
  const xAxis = xRefs ? calibrateAxis(xRefs, { log: flags.get("--x-log") === "true" }) : undefined;
  const yAxis = yRefs ? calibrateAxis(yRefs, { log: flags.get("--y-log") === "true" }) : undefined;

  if (command === "vector") {
    if (positionals.length < 1) {
      throw new Error("vector mode requires <file.pdf> and a 1-based <page> (positional or --page <n>).");
    }
    const rawPage = flags.has("--page") ? flags.get("--page") : positionals[1];
    if (rawPage === undefined || rawPage.trim() === "") {
      throw new Error("vector mode requires <file.pdf> and a 1-based <page> (positional or --page <n>).");
    }
    const pdfPath = resolve(positionals[0]);
    const page = Number.parseInt(rawPage, 10);
    if (!Number.isInteger(page) || page < 1 || String(page) !== rawPage.trim()) {
      throw new Error(`Invalid 1-based page number "${rawPage}".`);
    }
    const positionError = flags.has("--position-error")
      ? parseFiniteNumber(flags.get("--position-error"), "--position-error")
      : undefined;
    const maxMarkerSize = flags.has("--max-marker-size")
      ? parseFiniteNumber(flags.get("--max-marker-size"), "--max-marker-size")
      : undefined;
    const minSubpathOps = flags.has("--min-subpath-ops")
      ? parseFiniteNumber(flags.get("--min-subpath-ops"), "--min-subpath-ops")
      : undefined;
    const bytes = new Uint8Array(await readFile(pdfPath));
    return digitizePdfVectorPage(bytes, page, {
      ...(xAxis ? { xAxis } : {}),
      ...(yAxis ? { yAxis } : {}),
      ...(positionError !== undefined ? { positionError } : {}),
      ...(maxMarkerSize !== undefined ? { maxMarkerSize } : {}),
      ...(minSubpathOps !== undefined ? { minSubpathOps } : {}),
    });
  }

  if (command === "raster") {
    if (positionals.length < 1) {
      throw new Error("raster mode requires <image.png|jpg|webp> and --rgb r,g,b.");
    }
    const imagePath = resolve(positionals[0]);
    const targetRgb = parseRgbFlag(flags.get("--rgb"));
    const tol = flags.has("--tol") ? parseFiniteNumber(flags.get("--tol"), "--tol") : undefined;
    const minPixels = flags.has("--min-pixels")
      ? parseFiniteNumber(flags.get("--min-pixels"), "--min-pixels")
      : undefined;
    const bytes = new Uint8Array(await readFile(imagePath));
    return digitizeRasterImage(bytes, {
      targetRgb,
      ...(tol !== undefined ? { tol } : {}),
      ...(minPixels !== undefined ? { minPixels } : {}),
      ...(xAxis ? { xAxis } : {}),
      ...(yAxis ? { yAxis } : {}),
    });
  }

  if (command === "compare") {
    const reported = flags.get("--reported");
    if (!reported) {
      throw new Error("compare mode requires --reported <val>.");
    }
    const digitized = parseFiniteNumber(flags.get("--digitized"), "--digitized");
    const readingError = parseFiniteNumber(flags.get("--reading-error"), "--reading-error");
    const operator = flags.get("--operator") ?? "=";
    if (!VALID_OPERATORS.has(operator)) {
      throw new Error(`Unsupported --operator "${operator}". Use one of =, <, >, <=, >=.`);
    }
    const label = flags.get("--label");
    return compareClaimToDigitizedValue({
      reported,
      digitized,
      readingError,
      operator,
      ...(label ? { label } : {}),
    });
  }

  throw new Error(`Unknown subcommand "${command}".\n${USAGE}`);
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectRun) {
  process.stdout.on("error", (err) => {
    if (err && err.code === "EPIPE") process.exit(0);
  });
  try {
    const result = await runDigitizeCli(process.argv.slice(2));
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${msg}\n`);
    if (!msg.includes("Usage:")) {
      process.stderr.write(`\n${USAGE}\n`);
    }
    process.exitCode = 2;
  }
}
