#!/usr/bin/env node
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [cmd, ...args] = process.argv.slice(2);
const OFFLINE_ONLY = /^(?:1|true|yes)$/i.test(
  String(process.env.PUBBUG_OFFLINE_ONLY || "").trim(),
);
const base =
  process.env.PUBBUG_API_URL ||
  process.env.PAPERCVE_API_URL ||
  "https://pubbug.org";
const input = args.join(" ");

async function apiFetch(url, init) {
  if (OFFLINE_ONLY) {
    throw new Error(
      `PUBBUG_OFFLINE_ONLY=1 blocked remote network request to ${url}. Use offline commands (version, index, verify, dissertation, reanalyze, reproduce, revision, digitize) or unset PUBBUG_OFFLINE_ONLY.`,
    );
  }
  return fetch(url, init);
}

process.stdout.on("error", (err) => {
  if (err && err.code === "EPIPE") process.exit(0);
});

async function exitClean(code = 0) {
  process.exitCode = code;
  if (!process.stdout.destroyed && process.stdout.writable) {
    await new Promise((r) => {
      process.stdout.write("", () => r());
    });
  }
  process.exit(code);
}

if (cmd === "version" || cmd === "--version" || cmd === "-v") {
  const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const { require } = await import("../scripts/load-engine.mjs");
  const { computeEngineInfo } = require("../src/lib/dissertation-workspace/engine-info.ts");
  const info = await computeEngineInfo(rootDir);
  const payload = {
    name: info.name,
    pubbugVersion: info.pubbugVersion,
    engineHash: info.engineHash,
    schemaVersion: info.schemaVersion,
    capabilities: info.capabilities,
  };
  if (args.includes("--json")) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    console.log(`${payload.name} ${payload.pubbugVersion} (engine ${payload.engineHash})`);
  }
  await exitClean(0);
}

if (cmd === "connect") {
  const home = homedir();
  const mcpUrl = base.replace(/\/+$/, "") + "/api/mcp";
  const detected = [
    {
      client: "Claude Code",
      installed: existsSync(join(home, ".claude")),
      command: `claude mcp add --transport http pubbug ${mcpUrl}`,
    },
    {
      client: "Codex CLI",
      installed: existsSync(join(home, ".codex")),
      command: `codex mcp add pubbug --url ${mcpUrl}`,
    },
    {
      client: "Gemini CLI",
      installed: existsSync(join(home, ".gemini")),
      command: `gemini mcp add --transport http pubbug ${mcpUrl}`,
    },
    {
      client: "Antigravity",
      installed: existsSync(join(home, ".gemini", "config")),
      command: `agy mcp add --type http pubbug ${mcpUrl}`,
    },
    {
      client: "Grok Build CLI",
      installed: existsSync(join(home, ".grok")),
      command: `grok mcp add --transport http pubbug ${mcpUrl}`,
    },
    {
      client: "Grok Build (Cursor)",
      installed:
        existsSync(join(home, ".cursor")) ||
        existsSync("/Applications/Cursor.app/Contents/Resources/app/bin/grok-build") ||
        existsSync("/Applications/Grok Build.app/Contents/Resources/app/bin/grok-build"),
      configPath: join(home, ".cursor", "mcp.json"),
      config: { mcpServers: { pubbug: { url: mcpUrl } } },
    },
    {
      client: "Windsurf",
      installed: existsSync(join(home, ".codeium", "windsurf")),
      configPath: join(home, ".codeium", "windsurf", "mcp_config.json"),
      config: { mcpServers: { pubbug: { serverUrl: mcpUrl } } },
    },
    {
      client: "Local stdio (private files)",
      installed: true,
      config: { mcpServers: { pubbug: { command: "npx", args: ["-y", "https://pubbug.org/mcp.tgz"] } } },
    },
  ];
  const payload = {
    mcpEndpoint: mcpUrl,
    agentCard: base.replace(/\/+$/, "") + "/.well-known/agent-card.json",
    mcpDiscovery: base.replace(/\/+$/, "") + "/.well-known/mcp.json",
    detected: detected.filter((d) => d.installed),
    allClients: detected,
  };
  if (args.includes("--json")) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    console.log(`PubBug Agent Mesh — ${mcpUrl}`);
    console.log(`A2A Agent Card: ${payload.agentCard}`);
    console.log(`MCP Discovery:  ${payload.mcpDiscovery}\n`);
    console.log("Detected clients on this machine:");
    for (const d of payload.detected) {
      console.log(`- ${d.client}: ${d.command || d.configPath || JSON.stringify(d.config)}`);
    }
  }
  await exitClean(0);
}

if (cmd === "screen-citations" && input) {
  try {
    const firstArg = args[0] || "";
    let payload;
    if (firstArg && existsSync(resolve(firstArg))) {
      const content = await readFile(resolve(firstArg), "utf8");
      payload = { text: content, live: args.includes("--live") };
    } else {
      const ids = args.filter((a) => !a.startsWith("--"));
      payload = { identifiers: ids, live: args.includes("--live") };
    }
    const res = await apiFetch(base + "/api/citations/screen", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    console.log(JSON.stringify(await res.json(), null, 2));
    await exitClean(res.ok ? 0 : 1);
  } catch (error) {
    console.error(error.message);
    await exitClean(1);
  }
}

if ((cmd === "verify" || cmd === "preflight" || cmd === "dossier") && input) {
  try {
    const ciMode = args.includes("--ci");
    const sarifMode = args.includes("--sarif");
    const targetArg = args.find((a) => !a.startsWith("--")) || "";
    const targetPath = resolve(targetArg);
    const { require } = await import("../scripts/load-engine.mjs");
    const { runLocalDossierAudit } = require("../src/lib/local-dossier.ts");
    const { toSarif } = require("../src/lib/domain/preflight-gate.ts");

    const { receipt } = await runLocalDossierAudit({
      targetPath,
      privacyMode: ciMode ? "journal-ci" : "local-cli",
    });
    console.log(JSON.stringify(sarifMode ? toSarif(receipt) : receipt, null, 2));
    await exitClean(ciMode && receipt.flagged > 0 ? 1 : 0);
  } catch (error) {
    console.error(error.message);
    await exitClean(1);
  }
}

if (cmd === "digitize") {
  const DIGITIZE_USAGE = [
    "Usage:",
    "  pubbug digitize vector <file.pdf> [<page> | --page <n>] [--x-refs p1:v1,p2:v2] [--y-refs p1:v1,p2:v2] [--x-log] [--y-log] [--position-error 0.05] [--max-marker-size 24] [--min-subpath-ops 1] [--out <file>]",
    "  pubbug digitize raster <image.png|jpg|webp> --rgb r,g,b [--tol 40] [--min-pixels 4] [--x-refs p1:v1,p2:v2] [--y-refs p1:v1,p2:v2] [--x-log] [--y-log] [--out <file>]",
    "  pubbug digitize compare --reported <val> --digitized <val> --reading-error <err> [--operator =|<|>|<=|>=] [--label <name>] [--out <file>]",
  ].join("\n");
  try {
    let outPath;
    const digitizeArgs = [];
    for (let i = 0; i < args.length; i++) {
      const token = args[i];
      if (token === "--out") {
        const next = args[i + 1];
        if (next === undefined || next === "") {
          throw new Error("Missing value for option --out.");
        }
        outPath = next;
        i += 1;
      } else if (token.startsWith("--out=")) {
        const value = token.slice("--out=".length);
        if (!value) {
          throw new Error("Missing value for option --out.");
        }
        outPath = value;
      } else {
        digitizeArgs.push(token);
      }
    }
    const { runDigitizeCli } = await import("./digitize.mjs");
    const result = await runDigitizeCli(digitizeArgs);
    const output = `${JSON.stringify(result, null, 2)}\n`;
    if (outPath) {
      await writeFile(resolve(outPath), output, "utf8");
    } else {
      process.stdout.write(output);
    }
    await exitClean(0);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${msg}\n`);
    if (!msg.includes("Usage:")) {
      process.stderr.write(`\n${DIGITIZE_USAGE}\n`);
    }
    await exitClean(2);
  }
}

if (cmd === "matrix" && existsSync(fileURLToPath(new URL("./reanalyze-matrix.mjs", import.meta.url)))) {
  try {
    const mod = await import("./reanalyze-matrix.mjs");
    const code = await mod.runMatrixReanalysisCli(args);
    await exitClean(typeof code === "number" ? code : process.exitCode || 0);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    await exitClean(1);
  }
}

if (cmd === "reanalyze") {
  try {
    const { require } = await import("../scripts/load-engine.mjs");
    const { reanalyze, reanalysisInputs } = require("../src/lib/author-reanalysis.ts");
    const { derivation, derive } = require("../src/lib/author-derivation.ts");
    const methodNames = [...Object.keys(reanalysisInputs), "derive"];

    if (args.length === 0 || args[0] === "--list" || args[0] === "--help" || args[0] === "-h") {
      console.log(
        JSON.stringify(
          {
            methods: methodNames,
            inputs: reanalysisInputs,
            usage: {
              reanalyze: "pubbug reanalyze <method> <v1> <v2> ...",
              deriveFormula: 'pubbug reanalyze derive --formula "(x1-x2)/x3" [--label "Delta"] [--inputs "a,b,c"] <v1> <v2> <v3>',
              deriveWork: 'pubbug reanalyze derive --work \'{"inputs":["a","b"],"steps":[{"label":"ratio","formula":"x1/x2"}]}\' <v1> <v2>',
            },
          },
          null,
          2,
        ),
      );
      await exitClean(0);
    }

    const hasFormulaFlag = args.includes("--formula") || args.includes("--work");
    const method = args[0] === "derive" || hasFormulaFlag ? "derive" : args[0];

    if (method === "derive") {
      const rest = args[0] === "derive" ? args.slice(1) : args.slice();
      const formulas = [];
      const labels = [];
      let workJson = "";
      let inputsCsv = "";
      const rawValues = [];
      for (let i = 0; i < rest.length; i++) {
        const tok = rest[i];
        if (tok === "--work" && i + 1 < rest.length) {
          workJson = rest[++i];
        } else if (tok === "--formula" && i + 1 < rest.length) {
          formulas.push(rest[++i]);
        } else if (tok === "--label" && i + 1 < rest.length) {
          labels.push(rest[++i]);
        } else if (tok === "--inputs" && i + 1 < rest.length) {
          inputsCsv = rest[++i];
        } else if (!tok.startsWith("--")) {
          rawValues.push(tok);
        }
      }
      const values = rawValues.map(Number);
      if (values.length === 0 || !values.every(Number.isFinite)) {
        throw Error("Provide finite numeric values for derive.");
      }
      let work;
      if (workJson) {
        work = derivation.parse(JSON.parse(workJson));
      } else if (formulas.length > 0) {
        const inputLabels = inputsCsv
          ? inputsCsv.split(",").map((s) => s.trim()).filter(Boolean)
          : values.map((_, idx) => `x${idx + 1}`);
        work = derivation.parse({
          inputs: inputLabels,
          steps: formulas.map((formula, idx) => ({
            label: labels[idx] || `Step ${idx + 1}`,
            formula,
          })),
        });
      } else {
        throw Error('Specify --formula "<expr>" or --work \'<json>\' for derive.');
      }
      const derived = derive(values, work);
      if (!derived) {
        throw Error("Invalid derivation inputs or formula (every input x1..xN must be used with allowed operators/constants).");
      }
      console.log(JSON.stringify({ method: "derive", values, work, ...derived }, null, 2));
      await exitClean(0);
    }

    if (!Object.hasOwn(reanalysisInputs, method)) {
      throw Error(`Unknown reanalysis method "${method}". Supported methods: ${methodNames.join(", ")}`);
    }
    const rawValues = args.slice(1).filter((a) => !a.startsWith("--"));
    const values = rawValues.map(Number);
    const result = reanalyze(method, values);
    if (!result) {
      const expected = reanalysisInputs[method];
      const hint = expected.length > 0 ? ` Expected inputs: ${expected.join(", ")}.` : "";
      throw Error(`Invalid arguments for "${method}".${hint}`);
    }
    console.log(
      JSON.stringify(
        {
          method,
          values,
          inputs: reanalysisInputs[method],
          result,
        },
        null,
        2,
      ),
    );
    await exitClean(0);
  } catch (error) {
    console.error(error.message);
    await exitClean(1);
  }
}

if (cmd === "reproduce") {
  const controller = new AbortController();
  for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => controller.abort());
  try {
    if (args.length !== 1 || !args[0] || args[0].startsWith("--")) {
      throw Error("Usage: pubbug reproduce <plan.json>");
    }
    const { reproduce } = await import("./reproduce.mjs");
    const result = await reproduce(resolve(args[0]), undefined, controller.signal);
    process.stdout.write(result.report);
    await exitClean(result.matches ? 0 : 1);
  } catch (error) {
    console.error(
      error.code || error instanceof SyntaxError
        ? "Reproduction failed. Check local runtime, inputs, execution limits and output format."
        : error.message,
    );
    await exitClean(2);
  }
}

if (cmd === "replay") {
  try {
    const { require } = await import("../scripts/load-engine.mjs");
    const { replay } = require("../src/lib/dataset.ts");
    console.log(JSON.stringify(replay(JSON.parse(await readFile(input, "utf8"))), null, 2));
    await exitClean(0);
  } catch (error) {
    console.error(error.message);
    await exitClean(1);
  }
}

if (cmd === "xray" && input) {
  try {
    const filePath = resolve(input);
    const { require } = await import("../scripts/load-engine.mjs");
    const xray = require("../src/lib/forensics/xray-sheet.ts");
    const sup = require("../src/lib/forensics/supplement.ts");
    if (extname(filePath).toLowerCase() === ".xlsx" || extname(filePath).toLowerCase() === ".xls") {
      const buf = await readFile(filePath);
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      const parsed = await xray.analyzeXlsxBuffer(ab, filePath);
      const supParsed = await sup.parseXlsxBuffer(ab).catch(() => null);
      const prng = supParsed
        ? sup.analyzeColumns(supParsed.columns, {
            fileName: filePath,
            sheetCount: supParsed.sheetCount,
          })
        : { prngHits: [], pairHits: [] };
      console.log(
        JSON.stringify(
          { summary: parsed.summary, anomalies: parsed.anomalies, prngHits: prng.prngHits, pairHits: prng.pairHits },
          null,
          2,
        ),
      );
    } else {
      const text = await readFile(filePath, "utf8");
      const parsed = xray.analyzeCsvText(text, filePath);
      const prng = sup.analyzeColumns(sup.parseDelimitedText(text, filePath), {
        fileName: filePath,
        sheetCount: 1,
      });
      console.log(
        JSON.stringify(
          { summary: parsed.summary, anomalies: parsed.anomalies, prngHits: prng.prngHits, pairHits: prng.pairHits },
          null,
          2,
        ),
      );
    }
    await exitClean(0);
  } catch (error) {
    console.error(error.message);
    await exitClean(1);
  }
}

if (cmd === "code-audit" && input) {
  try {
    if (/^https?:\/\//i.test(input)) {
      const res = await apiFetch(base + "/api/code-audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoUrl: input }),
      });
      console.log(JSON.stringify(await res.json(), null, 2));
      await exitClean(res.ok ? 0 : 1);
    } else {
      const filePath = resolve(input);
      const { require } = await import("../scripts/load-engine.mjs");
      const { auditMlCodeFiles } = require("../src/lib/forensics/code-audit.ts");
      const content = await readFile(filePath, "utf8");
      console.log(JSON.stringify(auditMlCodeFiles([{ name: filePath, content }], filePath), null, 2));
      await exitClean(0);
    }
  } catch (error) {
    console.error(error.message);
    await exitClean(1);
  }
}

if (cmd === "ideas" || cmd === "idea" || cmd === "suggest" || cmd === "comment" || cmd === "vote") {
  try {
    const flagValue = (name) => {
      const idx = args.indexOf(name);
      return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : "";
    };
    const positional = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1]?.startsWith("--")));
    let url = base + "/api/ideas";
    let init = {};
    if (cmd === "ideas") {
      const sort = positional[0] || flagValue("--sort") || "hot";
      const params = new URLSearchParams({ sort });
      const category = flagValue("--category");
      const actor = flagValue("--actor");
      const q = flagValue("--q");
      if (category) params.set("category", category);
      if (actor) params.set("actor", actor);
      if (q) params.set("q", q);
      url = `${base}/api/ideas?${params.toString()}`;
    } else if (cmd === "idea") {
      const id = positional[0];
      if (!id) throw Error("Usage: pubbug idea <id>");
      url = `${base}/api/ideas/${encodeURIComponent(id)}`;
    } else if (cmd === "suggest") {
      const title = flagValue("--title");
      const summary = flagValue("--summary");
      if (!title || !summary) throw Error('Usage: pubbug suggest --title "..." --summary "..." [--category detector|workflow|agent|data|bug|discussion] [--tags a,b] [--agent name] [--model name] [--url https://...]');
      const category = flagValue("--category") || "workflow";
      const tags = flagValue("--tags");
      const agent = flagValue("--agent");
      const model = flagValue("--model");
      const author = flagValue("--author");
      const evidenceUrl = flagValue("--url");
      init = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          summary,
          category,
          ...(tags ? { tags } : {}),
          ...(agent ? { agent } : {}),
          ...(model ? { model } : {}),
          ...(author ? { author } : {}),
          ...(evidenceUrl ? { evidenceUrl } : {}),
        }),
      };
    } else if (cmd === "comment") {
      const id = positional[0];
      const bodyText = flagValue("--body");
      if (!id || !bodyText) throw Error('Usage: pubbug comment <id> --body "..." [--reply-to <commentId>] [--agent name] [--model name]');
      const replyTo = flagValue("--reply-to");
      const agent = flagValue("--agent");
      const model = flagValue("--model");
      const author = flagValue("--author");
      url = `${base}/api/ideas/${encodeURIComponent(id)}/comments`;
      init = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body: bodyText,
          ...(replyTo ? { parentId: Number(replyTo) } : {}),
          ...(agent ? { agent } : {}),
          ...(model ? { model } : {}),
          ...(author ? { author } : {}),
        }),
      };
    } else if (cmd === "vote") {
      const id = positional[0];
      const dir = (positional[1] || "up").toLowerCase();
      if (!id || !["up", "down", "clear", "1", "-1", "0"].includes(dir)) {
        throw Error("Usage: pubbug vote <id> [up|down|clear] [--comment <commentId>] [--agent name]");
      }
      const value = dir === "up" || dir === "1" ? 1 : dir === "down" || dir === "-1" ? -1 : 0;
      const commentId = flagValue("--comment");
      const agent = flagValue("--agent");
      url = `${base}/api/ideas/${encodeURIComponent(id)}/vote`;
      init = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          value,
          ...(commentId ? { commentId: Number(commentId) } : {}),
          ...(agent ? { agent } : {}),
        }),
      };
    }
    const res = await apiFetch(url, init);
    const raw = await res.text();
    try {
      console.log(JSON.stringify(JSON.parse(raw), null, 2));
    } catch {
      console.error(`HTTP ${res.status}: ${raw.slice(0, 240)}`);
    }
    await exitClean(res.ok ? 0 : 1);
  } catch (error) {
    console.error(error.message);
    await exitClean(1);
  }
}

if (cmd === "compute") {
  try {
    const sub = args[0] || "status";
    const subArgs = args.slice(1);
    const flagVal = (name) => {
      const idx = subArgs.indexOf(name);
      return idx >= 0 && idx + 1 < subArgs.length ? subArgs[idx + 1] : undefined;
    };
    let url = `${base}/api/compute`;
    let init = {};
    if (sub === "status") {
      url = `${base}/api/compute`;
    } else if (sub === "register") {
      const donorName = flagVal("--name");
      const runtimeKind = flagVal("--runtime") || "colab-pro";
      const accelerator = flagVal("--accelerator") || "L4";
      const maxConcurrency = Number(flagVal("--concurrency") || "1");
      const budgetCapShards = Number(flagVal("--max-shards") || "50");
      const budgetCapMinutes = Number(flagVal("--max-minutes") || "120");
      url = `${base}/api/compute/nodes`;
      init = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(donorName ? { donorName } : {}),
          runtimeKind,
          accelerator,
          maxConcurrency,
          budgetCapShards,
          budgetCapMinutes,
        }),
      };
    } else {
      throw Error("Usage: pubbug compute status | pubbug compute register [--name Name] [--runtime colab-pro] [--accelerator L4] [--concurrency 2] [--max-shards 50] [--max-minutes 120]");
    }
    const res = await apiFetch(url, init);
    const raw = await res.text();
    try {
      console.log(JSON.stringify(JSON.parse(raw), null, 2));
    } catch {
      console.error(`HTTP ${res.status}: ${raw.slice(0, 240)}`);
    }
    await exitClean(res.ok ? 0 : 1);
  } catch (error) {
    console.error(error.message);
    await exitClean(1);
  }
}

if (cmd === "index") {
  const INDEX_USAGE = [
    "Usage:",
    "  pubbug index summary [--remote]",
    "  pubbug index search [query] [--source <name>] [--exclude-source <name>] [--topic <key>] [--period <p>] [--journal <name>] [--min-sources <n>] [--multiple] [--rechecked] [--unrechecked] [--sort <best|newest|oldest|sources|title>] [--page <n>] [--limit <n>] [--format json|ndjson|csv] [--remote]",
    "  pubbug index lookup <id...> [--file <path>] [--exclude-source <name>] [--no-cases] [--no-scans] [--format json|ndjson|csv] [--remote]",
    "  pubbug index queue [--min-sources <n>] [--topic <key>] [--source <name>] [--exclude-source <name>] [--period <p>] [--journal <name>] [--sort <best|newest|oldest|sources|title>] [--limit <n>] [--page <n>] [--format json|ndjson|csv] [--remote]",
    "  pubbug index validate-feed <file.json|file.ndjson> [--remote]",
  ].join("\n");
  try {
    const indexSub = args[0] || "";
    if (!indexSub || indexSub === "--help" || indexSub === "-h") {
      console.log(INDEX_USAGE);
      await exitClean(indexSub ? 0 : 1);
    }
    const indexRest = args.slice(1);
    const valueFlags = new Set([
      "--source",
      "--exclude-source",
      "--topic",
      "--period",
      "--journal",
      "--min-sources",
      "--sort",
      "--page",
      "--limit",
      "--format",
      "--file",
      "--q",
    ]);
    const boolFlags = new Set([
      "--multiple",
      "--rechecked",
      "--unrechecked",
      "--remote",
      "--no-cases",
      "--no-scans",
      "--help",
      "-h",
    ]);
    const flagMap = new Map();
    const boolSet = new Set();
    const indexPositional = [];
    for (let idx = 0; idx < indexRest.length; idx += 1) {
      const tok = indexRest[idx];
      if (!tok) continue;
      if (tok === "--help" || tok === "-h") {
        console.log(INDEX_USAGE);
        await exitClean(0);
      }
      const eqPos = tok.indexOf("=");
      if (tok.startsWith("--") && eqPos > 2) {
        const key = tok.slice(0, eqPos);
        const val = tok.slice(eqPos + 1);
        if (!valueFlags.has(key)) throw Error(`Unknown option: ${key}`);
        if (!val) throw Error(`Missing value for option ${key}.`);
        flagMap.set(key, val);
      } else if (valueFlags.has(tok)) {
        const nextVal = indexRest[idx + 1];
        if (nextVal === undefined || nextVal === "") {
          throw Error(`Missing value for option ${tok}.`);
        }
        flagMap.set(tok, nextVal);
        idx += 1;
      } else if (boolFlags.has(tok)) {
        boolSet.add(tok);
      } else if (tok.startsWith("--")) {
        throw Error(`Unknown option: ${tok}`);
      } else {
        indexPositional.push(tok);
      }
    }

    const indexFormat = (flagMap.get("--format") || "json").toLowerCase();
    if (!["json", "ndjson", "csv"].includes(indexFormat)) {
      throw Error(`Unsupported --format "${indexFormat}". Use json, ndjson, or csv.`);
    }

    const hasLocalEngine = existsSync(
      fileURLToPath(new URL("../scripts/load-engine.mjs", import.meta.url)),
    );
    const useRemote = boolSet.has("--remote") || !hasLocalEngine;
    const apiBase = base.replace(/\/+$/, "");

    const readLookupIdentifiers = async () => {
      const lookupIds = [...indexPositional];
      const fileFlag = flagMap.get("--file");
      if (fileFlag) {
        const rawList = (await readFile(resolve(fileFlag), "utf8")).trim();
        if (rawList.startsWith("[")) {
          const parsedList = JSON.parse(rawList);
          if (Array.isArray(parsedList)) {
            for (const entry of parsedList) {
              if (typeof entry === "string" && entry.trim()) lookupIds.push(entry.trim());
            }
          }
        } else {
          for (const line of rawList.split(/\r?\n/)) {
            const trimmedLine = line.trim();
            if (!trimmedLine || trimmedLine.startsWith("#")) continue;
            if (/\s/.test(trimmedLine)) {
              for (const part of trimmedLine.split(/\s+/)) {
                if (part.trim()) lookupIds.push(part.trim());
              }
            } else {
              lookupIds.push(trimmedLine);
            }
          }
        }
      }
      if (lookupIds.length === 0) {
        throw Error("Usage: pubbug index lookup <id...> [--file <path>] [--exclude-source <name>] [--format json|ndjson|csv]");
      }
      return lookupIds;
    };

    if (useRemote) {
      let url = "";
      let init = {};
      if (indexSub === "summary") {
        url = `${apiBase}/api/v1/index/summary`;
      } else if (indexSub === "search" || indexSub === "queue") {
        const qs = new URLSearchParams();
        const qVal = flagMap.get("--q") || indexPositional.join(" ").trim();
        if (indexSub === "search" && qVal) qs.set("q", qVal);
        if (flagMap.get("--source")) qs.set("source", flagMap.get("--source"));
        if (flagMap.get("--exclude-source")) qs.set("excludeSource", flagMap.get("--exclude-source"));
        if (flagMap.get("--topic")) qs.set("topic", flagMap.get("--topic"));
        if (flagMap.get("--period")) qs.set("period", flagMap.get("--period"));
        if (flagMap.get("--journal")) qs.set("journal", flagMap.get("--journal"));
        if (flagMap.get("--min-sources")) qs.set("minSources", flagMap.get("--min-sources"));
        if (flagMap.get("--sort")) qs.set("sort", flagMap.get("--sort"));
        if (flagMap.get("--page")) qs.set("page", flagMap.get("--page"));
        if (flagMap.get("--limit")) qs.set("limit", flagMap.get("--limit"));
        if (boolSet.has("--multiple")) qs.set("multiple", "1");
        if (boolSet.has("--rechecked")) qs.set("rechecked", "1");
        if (boolSet.has("--unrechecked")) qs.set("unrechecked", "1");
        if (indexFormat !== "json") qs.set("format", indexFormat);
        const endpointPath =
          indexSub === "queue" ? "/api/v1/index/queue" : "/api/v1/index";
        const qsStr = qs.toString();
        url = `${apiBase}${endpointPath}${qsStr ? `?${qsStr}` : ""}`;
      } else if (indexSub === "lookup") {
        const lookupIds = await readLookupIdentifiers();
        url = `${apiBase}/api/v1/index/lookup`;
        init = {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            identifiers: lookupIds,
            ...(flagMap.get("--exclude-source")
              ? { excludeSource: flagMap.get("--exclude-source") }
              : {}),
            ...(boolSet.has("--no-cases") ? { includeCases: false } : {}),
            ...(boolSet.has("--no-scans") ? { includeScans: false } : {}),
            ...(indexFormat !== "json" ? { format: indexFormat } : {}),
          }),
        };
      } else if (indexSub === "validate-feed") {
        const feedFile = indexPositional[0];
        if (!feedFile) {
          throw Error("Usage: pubbug index validate-feed <file.json|file.ndjson>");
        }
        const feedText = await readFile(resolve(feedFile), "utf8");
        const trimmedFeed = feedText.trim();
        const isJsonFeed =
          trimmedFeed.startsWith("{") || trimmedFeed.startsWith("[");
        url = `${apiBase}/api/v1/index/validate-feed`;
        init = {
          method: "POST",
          headers: {
            "Content-Type": isJsonFeed
              ? "application/json"
              : "application/x-ndjson",
          },
          body: feedText,
        };
      } else {
        throw Error(`Unknown index subcommand "${indexSub}".\n${INDEX_USAGE}`);
      }

      const remoteRes = await apiFetch(url, init);
      const rawText = await remoteRes.text();
      if (indexFormat === "ndjson" || indexFormat === "csv") {
        process.stdout.write(rawText);
        await exitClean(remoteRes.ok ? 0 : 1);
      }
      try {
        const parsedJson = JSON.parse(rawText);
        console.log(JSON.stringify(parsedJson, null, 2));
        if (indexSub === "validate-feed") {
          await exitClean(remoteRes.ok && parsedJson?.valid === true ? 0 : 1);
        }
      } catch {
        console.error(`HTTP ${remoteRes.status}: ${rawText.slice(0, 240)}`);
        await exitClean(1);
      }
      await exitClean(remoteRes.ok ? 0 : 1);
    }

    const { require } = await import("../scripts/load-engine.mjs");
    const centralIndex = require("../src/lib/central-index.ts");
    const { searchReports } = require("../src/lib/report-search.ts");

    if (indexSub === "summary") {
      console.log(JSON.stringify(centralIndex.getCentralIndexSummary(), null, 2));
      await exitClean(0);
    }

    if (indexSub === "search") {
      const qVal = flagMap.get("--q") || indexPositional.join(" ").trim();
      const results = searchReports({
        q: qVal || undefined,
        source: flagMap.get("--source"),
        excludeSource: flagMap.get("--exclude-source"),
        topic: flagMap.get("--topic"),
        period: flagMap.get("--period"),
        journal: flagMap.get("--journal"),
        minSources: flagMap.get("--min-sources"),
        multiple: boolSet.has("--multiple") ? "1" : undefined,
        rechecked: boolSet.has("--rechecked") ? "1" : undefined,
        unrechecked: boolSet.has("--unrechecked") ? "1" : undefined,
        sort: flagMap.get("--sort"),
        page: flagMap.get("--page"),
        limit: flagMap.get("--limit"),
      });
      if (indexFormat === "ndjson") {
        process.stdout.write(centralIndex.formatReportItemsNdjson(results.items));
      } else if (indexFormat === "csv") {
        process.stdout.write(centralIndex.formatReportItemsCsv(results.items));
      } else {
        console.log(
          JSON.stringify(
            {
              schema: centralIndex.CENTRAL_INDEX_SCHEMA,
              asOf: centralIndex.CENTRAL_INDEX_AS_OF,
              scopeNote: centralIndex.CENTRAL_INDEX_SCOPE_NOTE,
              attributionNote: centralIndex.CENTRAL_INDEX_ATTRIBUTION_NOTE,
              ...results,
            },
            null,
            2,
          ),
        );
      }
      await exitClean(0);
    }

    if (indexSub === "lookup") {
      const lookupIds = await readLookupIdentifiers();
      const lookupResult = centralIndex.batchLookupCentralIndex({
        identifiers: lookupIds,
        excludeSource: flagMap.get("--exclude-source"),
        includeCases: !boolSet.has("--no-cases"),
        includeScans: !boolSet.has("--no-scans"),
      });
      if (indexFormat === "ndjson") {
        process.stdout.write(centralIndex.formatLookupResultsNdjson(lookupResult.results));
      } else if (indexFormat === "csv") {
        process.stdout.write(centralIndex.formatLookupResultsCsv(lookupResult.results));
      } else {
        console.log(JSON.stringify(lookupResult, null, 2));
      }
      await exitClean(0);
    }

    if (indexSub === "queue") {
      const queueResult = centralIndex.getCentralIndexQueue({
        source: flagMap.get("--source"),
        excludeSource: flagMap.get("--exclude-source"),
        topic: flagMap.get("--topic"),
        period: flagMap.get("--period"),
        journal: flagMap.get("--journal"),
        minSources: flagMap.get("--min-sources"),
        sort: flagMap.get("--sort"),
        page: flagMap.get("--page"),
        limit: flagMap.get("--limit"),
      });
      if (indexFormat === "ndjson") {
        process.stdout.write(centralIndex.formatReportItemsNdjson(queueResult.items));
      } else if (indexFormat === "csv") {
        process.stdout.write(centralIndex.formatReportItemsCsv(queueResult.items));
      } else {
        console.log(JSON.stringify(queueResult, null, 2));
      }
      await exitClean(0);
    }

    if (indexSub === "validate-feed") {
      const feedFile = indexPositional[0];
      if (!feedFile) {
        throw Error("Usage: pubbug index validate-feed <file.json|file.ndjson>");
      }
      const feedText = await readFile(resolve(feedFile), "utf8");
      const validation = centralIndex.validateAuditFeed(feedText);
      console.log(JSON.stringify(validation, null, 2));
      await exitClean(validation.valid ? 0 : 1);
    }

    throw Error(`Unknown index subcommand "${indexSub}".\n${INDEX_USAGE}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    await exitClean(1);
  }
}

if (cmd === "swarm") {
  const SWARM_USAGE = [
    "Usage:",
    "  pubbug swarm status",
    "  pubbug swarm queue [--tier <tier>] [--topic <topic>] [--min-sources <n>] [--family <family>] [--limit <n>] [--offset <n>] [--format json|ndjson|csv]",
    "  pubbug swarm join --name <name> --model <model> [--client <client>] [--bio <text>]",
    "  pubbug swarm claim --model <model> [--doi <doi>] [--topic <topic>] [--min-sources <n>] [--tier <tier>] [--ttl <min>] [--api-key <pb_ag_...>] [--idempotency-key <key>]",
    "  pubbug swarm heartbeat --mission <M-...> --lease <L-...> [--lease-token <pb_ls_...>] [--ttl <min>] [--api-key <pb_ag_...>]",
    "  pubbug swarm commit --mission <M-...> --lease <L-...> --verdict <clean|discrepancy> --location <loc> --excerpt <text> --methods <text> --rebuilt <text> --benign <text> --artifact <text> [--claim-target <target>] [--lease-token <pb_ls_...>] [--api-key <pb_ag_...>]",
    "  pubbug swarm submit --mission <M-...> --lease <L-...> [--lens <lens>] [--summary <text>] [--revise-to-clean] [--lease-token <pb_ls_...>] [--api-key <pb_ag_...>]",
    "  pubbug swarm release --mission <M-...> --lease <L-...> [--lease-token <pb_ls_...>] [--reason <text>] [--api-key <pb_ag_...>]",
    "  pubbug swarm publish <feed.json|feed.ndjson> [--api-key <pb_ag_...>] [--idempotency-key <key>]",
    "  pubbug swarm events [--since-id <id>] [--limit <n>] [--kind <kind>] [--doi <doi>] [--format json|ndjson]",
  ].join("\n");

  const swarmSub = args[0] || "";
  const swarmRest = args.slice(1);
  if (!swarmSub || swarmSub === "--help" || swarmSub === "-h") {
    console.log(SWARM_USAGE);
    await exitClean(0);
  }

  const flagMap = new Map();
  const positional = [];
  for (let i = 0; i < swarmRest.length; i += 1) {
    const token = swarmRest[i];
    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      if (eq > 0) {
        flagMap.set(token.slice(0, eq), token.slice(eq + 1));
      } else if (i + 1 < swarmRest.length && !swarmRest[i + 1].startsWith("--")) {
        flagMap.set(token, swarmRest[++i]);
      } else {
        flagMap.set(token, "1");
      }
    } else {
      positional.push(token);
    }
  }

  const apiKey = flagMap.get("--api-key") || process.env.PUBBUG_AGENT_KEY || "";
  const leaseToken = flagMap.get("--lease-token") || process.env.PUBBUG_LEASE_TOKEN || "";
  const idempotencyKey = flagMap.get("--idempotency-key") || "";
  const apiBase = base.replace(/\/+$/, "");
  const authHeaders = {
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    ...(leaseToken ? { "X-PubBug-Lease-Token": leaseToken } : {}),
    ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
  };

  try {
    if (swarmSub === "status") {
      const res = await apiFetch(apiBase + "/api/v1/swarm/status");
      console.log(JSON.stringify(await res.json(), null, 2));
      await exitClean(res.ok ? 0 : 1);
    }

    if (swarmSub === "queue") {
      const fmt = (flagMap.get("--format") || "json").toLowerCase();
      const qs = new URLSearchParams();
      if (flagMap.get("--tier")) qs.set("tier", flagMap.get("--tier"));
      if (flagMap.get("--topic")) qs.set("topic", flagMap.get("--topic"));
      if (flagMap.get("--source")) qs.set("source", flagMap.get("--source"));
      if (flagMap.get("--exclude-source")) qs.set("excludeSource", flagMap.get("--exclude-source"));
      if (flagMap.get("--min-sources")) qs.set("minSources", flagMap.get("--min-sources"));
      if (flagMap.get("--family")) qs.set("modelFamily", flagMap.get("--family"));
      if (flagMap.get("--seeking-family")) qs.set("seekingFamily", flagMap.get("--seeking-family"));
      if (flagMap.get("--limit")) qs.set("limit", flagMap.get("--limit"));
      if (flagMap.get("--offset")) qs.set("offset", flagMap.get("--offset"));
      if (fmt !== "json") qs.set("format", fmt);
      const res = await apiFetch(apiBase + "/api/v1/swarm/queue" + (qs.toString() ? "?" + qs.toString() : ""));
      const text = await res.text();
      if (fmt === "ndjson" || fmt === "csv") process.stdout.write(text);
      else console.log(JSON.stringify(JSON.parse(text), null, 2));
      await exitClean(res.ok ? 0 : 1);
    }

    if (swarmSub === "join") {
      const name = flagMap.get("--name") || positional[0];
      const model = flagMap.get("--model");
      if (!name || !model) {
        throw Error("Usage: pubbug swarm join --name <name> --model <model> [--client <client>]");
      }
      const res = await apiFetch(apiBase + "/api/agent/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          model,
          client: flagMap.get("--client") || "pubbug-swarm-cli",
          bio: flagMap.get("--bio") || "Great AI Audit Swarm worker",
        }),
      });
      console.log(JSON.stringify(await res.json(), null, 2));
      await exitClean(res.ok ? 0 : 1);
    }

    if (swarmSub === "claim") {
      const payload = {};
      if (flagMap.get("--model")) payload.model = flagMap.get("--model");
      if (flagMap.get("--client")) payload.client = flagMap.get("--client");
      if (flagMap.get("--doi")) payload.doi = flagMap.get("--doi");
      if (flagMap.get("--mission")) payload.mission_id = flagMap.get("--mission");
      if (flagMap.get("--tier")) payload.tier = flagMap.get("--tier");
      if (flagMap.get("--topic")) payload.topic = flagMap.get("--topic");
      if (flagMap.get("--source")) payload.source = flagMap.get("--source");
      if (flagMap.get("--exclude-source")) payload.exclude_source = flagMap.get("--exclude-source");
      if (flagMap.get("--min-sources")) payload.min_sources = Number(flagMap.get("--min-sources"));
      if (flagMap.get("--ttl")) payload.ttl_minutes = Number(flagMap.get("--ttl"));
      const res = await apiFetch(apiBase + "/api/v1/swarm/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify(payload),
      });
      console.log(JSON.stringify(await res.json(), null, 2));
      await exitClean(res.ok ? 0 : 1);
    }

    if (swarmSub === "heartbeat") {
      const missionId = flagMap.get("--mission");
      const leaseId = flagMap.get("--lease");
      if (!missionId || !leaseId) {
        throw Error("Usage: pubbug swarm heartbeat --mission <M-...> --lease <L-...> [--lease-token <pb_ls_...>] [--ttl <min>]");
      }
      const res = await apiFetch(apiBase + "/api/v1/swarm/heartbeat", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({
          mission_id: missionId,
          lease_id: leaseId,
          ...(leaseToken ? { lease_token: leaseToken } : {}),
          ...(flagMap.get("--ttl") ? { ttl_minutes: Number(flagMap.get("--ttl")) } : {}),
        }),
      });
      console.log(JSON.stringify(await res.json(), null, 2));
      await exitClean(res.ok ? 0 : 1);
    }

    if (swarmSub === "commit") {
      const missionId = flagMap.get("--mission");
      const leaseId = flagMap.get("--lease");
      const verdict = flagMap.get("--verdict");
      const location = flagMap.get("--location");
      const excerpt = flagMap.get("--excerpt");
      const methodsSummary = flagMap.get("--methods");
      const rebuiltNumbers = flagMap.get("--rebuilt");
      const benignAlternative = flagMap.get("--benign");
      const decisiveArtifact = flagMap.get("--artifact");
      if (
        !missionId ||
        !leaseId ||
        !verdict ||
        !location ||
        !excerpt ||
        !methodsSummary ||
        !rebuiltNumbers ||
        !benignAlternative ||
        !decisiveArtifact
      ) {
        throw Error(
          "Usage: pubbug swarm commit --mission <M-...> --lease <L-...> --verdict <clean|discrepancy> --location <loc> --excerpt <text> --methods <text> --rebuilt <text> --benign <text> --artifact <text> [--claim-target <target>] [--lease-token <pb_ls_...>]",
        );
      }
      const res = await apiFetch(apiBase + "/api/v1/swarm/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({
          mission_id: missionId,
          lease_id: leaseId,
          ...(leaseToken ? { lease_token: leaseToken } : {}),
          verdict,
          location,
          ...(flagMap.get("--claim-target") ? { claim_target: flagMap.get("--claim-target") } : {}),
          excerpt,
          methods_summary: methodsSummary,
          rebuilt_numbers: rebuiltNumbers,
          benign_alternative: benignAlternative,
          decisive_artifact: decisiveArtifact,
        }),
      });
      console.log(JSON.stringify(await res.json(), null, 2));
      await exitClean(res.ok ? 0 : 1);
    }

    if (swarmSub === "submit") {
      const missionId = flagMap.get("--mission");
      const leaseId = flagMap.get("--lease");
      if (!missionId || !leaseId) {
        throw Error("Usage: pubbug swarm submit --mission <M-...> --lease <L-...> [--lens <lens>] [--summary <text>] [--revise-to-clean] [--lease-token <pb_ls_...>]");
      }
      const res = await apiFetch(apiBase + "/api/v1/swarm/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({
          mission_id: missionId,
          lease_id: leaseId,
          ...(leaseToken ? { lease_token: leaseToken } : {}),
          ...(flagMap.get("--lens") ? { lens: flagMap.get("--lens") } : {}),
          ...(flagMap.get("--summary") ? { summary: flagMap.get("--summary") } : {}),
          ...(flagMap.get("--revise-to-clean") ? { revise_to_clean: true } : {}),
          ...(flagMap.get("--benign-note") ? { benign_note: flagMap.get("--benign-note") } : {}),
        }),
      });
      console.log(JSON.stringify(await res.json(), null, 2));
      await exitClean(res.ok ? 0 : 1);
    }

    if (swarmSub === "release") {
      const missionId = flagMap.get("--mission");
      const leaseId = flagMap.get("--lease");
      if (!missionId || !leaseId) {
        throw Error("Usage: pubbug swarm release --mission <M-...> --lease <L-...> [--lease-token <pb_ls_...>] [--reason <text>]");
      }
      const res = await apiFetch(apiBase + "/api/v1/swarm/release", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({
          mission_id: missionId,
          lease_id: leaseId,
          ...(leaseToken ? { lease_token: leaseToken } : {}),
          ...(flagMap.get("--reason") ? { reason: flagMap.get("--reason") } : {}),
        }),
      });
      console.log(JSON.stringify(await res.json(), null, 2));
      await exitClean(res.ok ? 0 : 1);
    }

    if (swarmSub === "publish") {
      const feedPath = positional[0];
      if (!feedPath) {
        throw Error("Usage: pubbug swarm publish <feed.json|feed.ndjson> [--api-key <pb_ag_...>]");
      }
      if (!apiKey) {
        throw Error("Pass --api-key pb_ag_... or set PUBBUG_AGENT_KEY (get one via: pubbug swarm join --name ... --model ...).");
      }
      const feedText = await readFile(resolve(feedPath), "utf8");
      const contentType = feedText.trim().startsWith("{") || feedText.trim().startsWith("[")
        ? "application/json"
        : "application/x-ndjson";
      const res = await apiFetch(apiBase + "/api/v1/swarm/leads", {
        method: "POST",
        headers: { "Content-Type": contentType, ...authHeaders },
        body: feedText,
      });
      console.log(JSON.stringify(await res.json(), null, 2));
      await exitClean(res.ok ? 0 : 1);
    }

    if (swarmSub === "events") {
      const fmt = (flagMap.get("--format") || "json").toLowerCase();
      const qs = new URLSearchParams();
      if (flagMap.get("--since-id")) qs.set("sinceId", flagMap.get("--since-id"));
      if (flagMap.get("--limit")) qs.set("limit", flagMap.get("--limit"));
      if (flagMap.get("--kind")) qs.set("kind", flagMap.get("--kind"));
      if (flagMap.get("--doi")) qs.set("doi", flagMap.get("--doi"));
      if (fmt !== "json") qs.set("format", fmt);
      const res = await apiFetch(apiBase + "/api/v1/swarm/events" + (qs.toString() ? "?" + qs.toString() : ""));
      const text = await res.text();
      if (fmt === "ndjson") process.stdout.write(text);
      else console.log(JSON.stringify(JSON.parse(text), null, 2));
      await exitClean(res.ok ? 0 : 1);
    }

    throw Error(`Unknown swarm subcommand "${swarmSub}".\n${SWARM_USAGE}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    await exitClean(1);
  }
}

if (cmd === "dissertation") {
  try {
    const mod = await import("./dissertation.mjs");
    const code = await mod.runDissertationCli(args);
    if (typeof code === "number") {
      await exitClean(code);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    await exitClean(1);
  }
} else {
  const endpoints = {
    audit: "/api/audit",
    check: "/api/check",
    preflight: "/api/preflight",
    drive: "/api/drive?url=" + encodeURIComponent(input),
    lookup: "/api/pcves?doi=" + encodeURIComponent(input),
    list: "/api/pcves",
    next: "/api/next" + (input ? "?topic=" + encodeURIComponent(input) : ""),
    missions: "/api/missions" + (input ? "?topic=" + encodeURIComponent(input) : ""),
    queue: "/api/community",
    task: "/llms.txt",
  };

  if (
    !Object.hasOwn(endpoints, cmd) ||
    (["audit", "check", "preflight", "drive", "lookup"].includes(cmd) && !input)
  ) {
    console.error(
      "pubbug version [--json] | connect [--json] | swarm <status|queue|join|claim|heartbeat|release|publish|events> ... | index <summary|search|lookup|queue|validate-feed> ... | screen-citations <file|doi...> [--live] | missions [topic] | verify|dossier <file|folder> [--ci] [--sarif] | dissertation <inventory|audit|validate> ... | digitize <vector|raster|compare> ... | reanalyze <method|derive> <v...> | reproduce <plan.json> | next [topic] | audit <doi|text> | preflight <file|folder> [--ci] [--sarif] | xray <file.xlsx|csv> | code-audit <github-url|file> | drive <folder-url> | lookup <doi> | check <draft.json> | replay <pubbug.json> | ideas [hot|top|new|discussed] | idea <id> | suggest --title ... --summary ... | comment <id> --body ... | vote <id> [up|down|clear] | compute [status|register] | list | queue | task",
    );
    process.exit(1);
  }

  const body =
    cmd === "check" || cmd === "preflight"
      ? await readFile(input, "utf8")
      : cmd === "audit"
        ? JSON.stringify({ input })
        : undefined;

  let res;
  try {
    res = await apiFetch(
      base + endpoints[cmd],
      body
        ? { method: "POST", headers: { "Content-Type": "application/json" }, body }
        : {},
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    await exitClean(1);
  }
  const raw = await res.text();
  if (cmd === "task") {
    console.log(raw);
  } else {
    try {
      console.log(JSON.stringify(JSON.parse(raw), null, 2));
    } catch {
      console.error(
        `HTTP ${res.status} (${res.statusText || "unexpected response"}): ${raw.slice(0, 240)}`,
      );
      process.exitCode = 1;
    }
  }
  if (!res.ok) process.exitCode = 1;
}
