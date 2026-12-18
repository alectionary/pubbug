#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, join, resolve } from "node:path";

const [cmd, ...args] = process.argv.slice(2);
const base =
  process.env.PUBBUG_API_URL ||
  process.env.PAPERCVE_API_URL ||
  "https://pubbug.org";
const input = args.join(" ");

async function exitClean(code = 0) {
  process.exitCode = code;
  await new Promise((r) => process.stdout.write("", r));
  process.exit(code);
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
      client: "Cursor",
      installed: existsSync(join(home, ".cursor")),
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
    const res = await fetch(base + "/api/citations/screen", {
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

if ((cmd === "verify" || cmd === "preflight") && input) {
  try {
    const ciMode = args.includes("--ci");
    const sarifMode = args.includes("--sarif");
    const targetArg = args.find((a) => !a.startsWith("--")) || "";
    const targetPath = resolve(targetArg);
    const { require } = await import("../scripts/load-engine.mjs");
    const xray = require("../src/lib/forensics/xray-sheet.ts");
    const sup = require("../src/lib/forensics/supplement.ts");
    const { auditMlCodeFiles } = require("../src/lib/forensics/code-audit.ts");
    const { parseReferenceFile } = require("../src/lib/forensics/bibtex.ts");
    const { checkNumbers } = require("../src/lib/forensics/numbers.ts");
    const { runStatCheckSummary } = require("../src/lib/forensics/statcheck.ts");
    const { runGrimSummary } = require("../src/lib/forensics/grim.ts");
    const {
      buildPreflightReceipt,
      screenJatsXml,
      toSarif,
    } = require("../src/lib/domain/preflight-gate.ts");

    const st = await stat(targetPath);
    const files = [];
    const allowed = new Set([".tex", ".md", ".txt", ".xml", ".nxml", ".xlsx", ".xls", ".csv", ".tsv", ".py", ".ipynb", ".bib", ".ris"]);
    if (st.isDirectory()) {
      const queue = [targetPath];
      while (queue.length > 0 && files.length < 200) {
        const dir = queue.shift();
        const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
        for (const entry of entries) {
          if (entry.name.startsWith(".")) continue;
          const full = join(dir, entry.name);
          if (entry.isDirectory()) {
            if (entry.name !== "node_modules" && entry.name !== ".venv") queue.push(full);
          } else if (allowed.has(extname(entry.name).toLowerCase())) {
            files.push(full);
          }
        }
      }
    } else {
      files.push(targetPath);
    }

    let consistent = 0;
    const findings = [];
    const bibIdentifiers = [];
    const fileHashes = [];

    for (const filePath of files) {
      const ext = extname(filePath).toLowerCase();
      const rawBuf = await readFile(filePath);
      fileHashes.push({
        file: filePath,
        sha256: createHash("sha256").update(rawBuf).digest("hex"),
        bytes: rawBuf.byteLength,
      });
      if (ext === ".xlsx" || ext === ".xls") {
        const ab = rawBuf.buffer.slice(rawBuf.byteOffset, rawBuf.byteOffset + rawBuf.byteLength);
        const parsed = await xray.analyzeXlsxBuffer(ab, filePath);
        const supParsed = await sup.parseXlsxBuffer(ab).catch(() => null);
        const prng = supParsed
          ? sup.analyzeColumns(supParsed.columns, { fileName: filePath, sheetCount: supParsed.sheetCount })
          : { prngHits: [], pairHits: [] };
        for (const a of parsed.anomalies) {
          findings.push({ file: filePath, kind: "spreadsheet", severity: a.severity, location: `${a.sheet} ${a.location}`, detail: a.detail });
        }
        for (const p of prng.prngHits) {
          findings.push({ file: filePath, kind: "prng", severity: "HIGH", location: p.column || filePath, detail: `Matched seeded PRNG (${p.generator} seed ${p.seed})` });
        }
      } else if (ext === ".csv" || ext === ".tsv") {
        const text = rawBuf.toString("utf8");
        const parsed = xray.analyzeCsvText(text, filePath);
        for (const a of parsed.anomalies) {
          findings.push({ file: filePath, kind: "spreadsheet", severity: a.severity, location: a.location, detail: a.detail });
        }
      } else if (ext === ".xml" || ext === ".nxml") {
        const xmlText = rawBuf.toString("utf8");
        const xmlResult = screenJatsXml(xmlText, filePath);
        consistent += xmlResult.consistent;
        findings.push(...xmlResult.findings);
      } else if (ext === ".py" || ext === ".ipynb") {
        const content = rawBuf.toString("utf8");
        const rep = auditMlCodeFiles([{ name: filePath, content }], filePath);
        for (const f of rep.findings) {
          findings.push({ file: filePath, kind: "code", severity: f.severity, location: `${f.file}:${f.line}`, detail: `${f.rule}: ${f.explanation}` });
        }
      } else if (ext === ".bib" || ext === ".ris") {
        const parsed = parseReferenceFile(rawBuf.toString("utf8"));
        bibIdentifiers.push(...parsed.identifiers);
      } else if (ext === ".tex" || ext === ".md" || ext === ".txt") {
        const content = rawBuf.toString("utf8").slice(0, 200000);
        for (const c of checkNumbers(content)) {
          if (c.mismatch) {
            findings.push({ file: filePath, kind: "arithmetic", severity: "HIGH", location: c.excerpt, detail: `${c.proof.method}: computed ${c.result} vs printed ${c.proof.reported}` });
          } else {
            consistent += 1;
          }
        }
        const statSummary = runStatCheckSummary(content);
        const grimSummary = runGrimSummary(content);
        consistent += statSummary.consistent + grimSummary.consistent;
        for (const s of statSummary.findings) {
          findings.push({ file: filePath, kind: "statcheck", severity: s.severity, location: s.rawMatch, detail: s.explanation });
        }
        for (const g of grimSummary.findings) {
          findings.push({ file: filePath, kind: "grim", severity: g.severity, location: g.rawMatch, detail: g.explanation });
        }
      }
    }

    const receipt = buildPreflightReceipt({
      targetPath,
      files: fileHashes,
      findings,
      consistent,
      bibIdentifierCount: new Set(bibIdentifiers).size,
      privacyMode: ciMode ? "journal-ci" : "local-cli",
    });
    console.log(JSON.stringify(sarifMode ? toSarif(receipt) : receipt, null, 2));
    await exitClean(ciMode && receipt.flagged > 0 ? 1 : 0);
  } catch (error) {
    console.error(error.message);
    await exitClean(1);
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
      const res = await fetch(base + "/api/code-audit", {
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
    const res = await fetch(url, init);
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
    const res = await fetch(url, init);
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
    "pubbug connect [--json] | screen-citations <file|doi...> [--live] | missions [topic] | verify <file|folder> [--ci] | next [topic] | audit <doi|text> | preflight <finding.json> | xray <file.xlsx|csv> | code-audit <github-url|file.py> | drive <folder-url> | lookup <doi> | check <draft.json> | replay <pubbug.json> | ideas [hot|top|new|discussed] | idea <id> | suggest --title ... --summary ... | comment <id> --body ... | vote <id> [up|down|clear] | compute [status|register] | list | queue | task",
  );
  process.exit(1);
}

const body =
  cmd === "check" || cmd === "preflight"
    ? await readFile(input, "utf8")
    : cmd === "audit"
      ? JSON.stringify({ input })
      : undefined;

const res = await fetch(
  base + endpoints[cmd],
  body
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body }
    : {},
);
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
