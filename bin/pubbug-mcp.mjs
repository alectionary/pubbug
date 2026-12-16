#!/usr/bin/env node
import { createInterface } from "node:readline";
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const base = (process.env.PUBBUG_API_URL || "https://pubbug.org").replace(/\/+$/, "");
const here = dirname(fileURLToPath(import.meta.url));
const localRequire = createRequire(import.meta.url);

async function loadForensicModule(modName) {
  const bundled = join(here, "lib", `${modName}.cjs`);
  if (existsSync(bundled)) {
    return localRequire(bundled);
  }
  const { require } = await import("../scripts/load-engine.mjs");
  return require(`../src/lib/forensics/${modName}.ts`);
}

const LOCAL_TOOLS = [
  {
    name: "scan_local_folder",
    description:
      "List all papers and data files (.pdf, .xlsx, .csv, .tsv, .png, .jpg, .py, .ipynb) inside a local folder or synced Google Drive folder on disk without uploading anything.",
    inputSchema: {
      type: "object",
      properties: {
        folderPath: { type: "string" },
        maxFiles: { type: "number" },
      },
      required: ["folderPath"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "xray_local_file",
    description:
      "Run PubBug's local Source Data X-Ray and PRNG seed scan on a local .xlsx or .csv file on disk (never uploads private files).",
    inputSchema: {
      type: "object",
      properties: {
        filePath: { type: "string" },
      },
      required: ["filePath"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "audit_local_code",
    description:
      "Audit a local Python (.py) or Jupyter notebook (.ipynb) file on disk for train/test ML evaluation leakage (pre-split SMOTE, scaling, feature selection, train-set eval).",
    inputSchema: {
      type: "object",
      properties: {
        filePath: { type: "string" },
      },
      required: ["filePath"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
];

const SUPPORTED_EXTS = new Set([
  ".pdf",
  ".xlsx",
  ".csv",
  ".tsv",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".py",
  ".ipynb",
]);

async function walkFolder(rootDir, maxFiles = 200) {
  const results = [];
  const queue = [resolve(rootDir)];
  while (queue.length > 0 && results.length < maxFiles) {
    const dir = queue.shift();
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      if (entry.name.startsWith(".")) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && entry.name !== ".venv") {
          queue.push(full);
        }
      } else {
        const ext = extname(entry.name).toLowerCase();
        if (SUPPORTED_EXTS.has(ext)) {
          const st = await stat(full).catch(() => null);
          results.push({
            path: full,
            name: entry.name,
            ext: ext.slice(1),
            bytes: st?.size ?? 0,
          });
        }
      }
    }
  }
  return results;
}

function localOk(data) {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  };
}

function localFail(msg) {
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify({ error: msg }) }],
  };
}

async function runLocalTool(name, args) {
  const ok = localOk;
  const fail = localFail;

  if (name === "scan_local_folder") {
    const folderPath = String(args.folderPath || "").trim();
    if (!folderPath) return fail("folderPath is required.");
    const files = await walkFolder(folderPath, Math.min(500, Number(args.maxFiles || 200)));
    return ok({
      folderPath: resolve(folderPath),
      count: files.length,
      byType: files.reduce((acc, f) => {
        acc[f.ext] = (acc[f.ext] || 0) + 1;
        return acc;
      }, {}),
      files,
    });
  }

  if (name === "xray_local_file") {
    const filePath = resolve(String(args.filePath || "").trim());
    const xray = await loadForensicModule("xray-sheet");
    const sup = await loadForensicModule("supplement");
    const ext = extname(filePath).toLowerCase();
    if (ext === ".xlsx") {
      const buf = await readFile(filePath);
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      const parsed = await xray.analyzeXlsxBuffer(ab, filePath);
      const supParsed = await sup.parseXlsxBuffer(ab);
      const prng = sup.analyzeColumns(supParsed.columns, {
        fileName: filePath,
        sheetCount: supParsed.sheetCount,
      });
      return ok({
        filePath,
        summary: parsed.summary,
        anomalies: parsed.anomalies,
        prngHits: prng.prngHits,
        pairHits: prng.pairHits,
      });
    }
    const text = await readFile(filePath, "utf8");
    const parsed = xray.analyzeCsvText(text, filePath);
    const prng = sup.analyzeColumns(sup.parseDelimitedText(text, filePath), {
      fileName: filePath,
      sheetCount: 1,
    });
    return ok({
      filePath,
      summary: parsed.summary,
      anomalies: parsed.anomalies,
      prngHits: prng.prngHits,
      pairHits: prng.pairHits,
    });
  }

  if (name === "audit_local_code") {
    const filePath = resolve(String(args.filePath || "").trim());
    const content = await readFile(filePath, "utf8");
    const { auditMlCodeFiles } = await loadForensicModule("code-audit");
    return ok(auditMlCodeFiles([{ name: filePath, content }], filePath));
  }

  return fail(`Unknown local tool: ${name}`);
}

async function callRemoteMcp(method, params) {
  const res = await fetch(`${base}/api/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(45000),
  });
  const json = await res.json();
  if (json.error) throw Error(json.error.message || "Remote MCP error");
  return json.result;
}

const localNames = new Set(LOCAL_TOOLS.map((t) => t.name));

async function handle({ method, params } = {}) {
  if (method === "initialize") {
    return {
      protocolVersion: [
        "2024-11-05",
        "2025-03-26",
        "2025-06-18",
        "2025-11-25",
      ].includes(params?.protocolVersion)
        ? params.protocolVersion
        : "2025-06-18",
      capabilities: { tools: {}, prompts: {}, resources: {} },
      serverInfo: { name: "pubbug", version: "2.1.0" },
    };
  }
  if (method === "ping" || method === "logging/setLevel") return {};
  if (method === "tools/list") {
    let remoteTools = [];
    try {
      const remote = await callRemoteMcp("tools/list", {});
      remoteTools = Array.isArray(remote?.tools) ? remote.tools : [];
    } catch {}
    return { tools: [...remoteTools, ...LOCAL_TOOLS] };
  }
  if (method === "tools/call") {
    const name = params?.name;
    const args = params?.arguments || {};
    if (localNames.has(name)) {
      return runLocalTool(name, args);
    }
    return callRemoteMcp("tools/call", { name, arguments: args });
  }
  if (
    method === "prompts/list" ||
    method === "prompts/get" ||
    method === "resources/list" ||
    method === "resources/read" ||
    method === "resources/templates/list"
  ) {
    return callRemoteMcp(method, params || {});
  }
  throw Error("Unsupported method");
}

for await (const line of createInterface({ input: process.stdin })) {
  let id = null;
  try {
    const request = JSON.parse(line);
    if (request.id === undefined) continue;
    id = request.id;
    console.log(
      JSON.stringify({ jsonrpc: "2.0", id, result: await handle(request) }),
    );
  } catch (err) {
    console.log(
      JSON.stringify({
        jsonrpc: "2.0",
        id,
        error: { code: id === null ? -32700 : -32602, message: err.message },
      }),
    );
  }
}
