#!/usr/bin/env node
import { createHash } from "node:crypto";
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
      `PUBBUG_OFFLINE_ONLY=1 blocked remote network request to ${url}. Use offline commands (version, verify, dissertation, reanalyze, reproduce, revision, digitize) or unset PUBBUG_OFFLINE_ONLY.`,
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
  const pkg = JSON.parse(await readFile(join(rootDir, "package.json"), "utf8"));
  const hashInputs = [
    "package.json",
    "bin/pubbug.mjs",
    "bin/dissertation.mjs",
    "src/lib/forensics/audit.ts",
    "src/lib/forensics/dissertation-inventory.ts",
    "src/lib/forensics/offline-dossier.ts",
    "src/lib/forensics/pdf-extract.ts",
  ];
  const hasher = createHash("sha256");
  for (const relPath of hashInputs) {
    const absPath = join(rootDir, relPath);
    if (existsSync(absPath)) {
      hasher.update(`${relPath}\0`);
      hasher.update(await readFile(absPath));
      hasher.update("\0");
    }
  }
  const engineHash = hasher.digest("hex").slice(0, 16);
  const capabilities = [
    "verify",
    "dissertation",
    "dissertation-chapter-filter",
    "offline-lock",
    "reanalyze",
    "reproduce",
    "revision",
    ...(existsSync(join(rootDir, "bin", "digitize.mjs")) ? ["digitize"] : []),
    ...(existsSync(join(rootDir, "src", "lib", "forensics", "lean-audit.ts")) ? ["lean-audit"] : []),
    ...(existsSync(join(rootDir, "src", "lib", "forensics", "pdf-links-audit.ts"))
      ? ["pdf-links"]
      : []),
  ];
  const payload = {
    name: pkg.name || "pubbug",
    pubbugVersion: pkg.version || "0.0.0",
    engineHash,
    schemaVersion: 1,
    capabilities,
  };
  if (args.includes("--json")) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    console.log(`${payload.name} ${payload.pubbugVersion} (engine ${payload.engineHash})`);
  }
  await exitClean(0);
}

if (cmd === "dissertation") {
  try {
    const mod = await import("./dissertation.mjs");
    const code = await mod.runDissertationCli(args);
    await exitClean(typeof code === "number" ? code : process.exitCode || 0);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    await exitClean(1);
  }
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
    "pubbug version [--json] | connect [--json] | screen-citations <file|doi...> [--live] | missions [topic] | verify|dossier <file|folder> [--ci] [--sarif] | dissertation <inventory|audit|validate> ... | digitize <vector|raster|compare> ... | reanalyze <method|derive> <v...> | reproduce <plan.json> | next [topic] | audit <doi|text> | preflight <file|folder> [--ci] [--sarif] | xray <file.xlsx|csv> | code-audit <github-url|file> | drive <folder-url> | lookup <doi> | check <draft.json> | replay <pubbug.json> | ideas [hot|top|new|discussed] | idea <id> | suggest --title ... --summary ... | comment <id> --body ... | vote <id> [up|down|clear] | compute [status|register] | list | queue | task",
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
