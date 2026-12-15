#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";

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
    if (extname(filePath).toLowerCase() === ".xlsx") {
      const buf = await readFile(filePath);
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      const parsed = await xray.analyzeXlsxBuffer(ab, filePath);
      const supParsed = await sup.parseXlsxBuffer(ab);
      const prng = sup.analyzeColumns(supParsed.columns, {
        fileName: filePath,
        sheetCount: supParsed.sheetCount,
      });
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

const endpoints = {
  audit: "/api/audit",
  check: "/api/check",
  preflight: "/api/preflight",
  drive: "/api/drive?url=" + encodeURIComponent(input),
  lookup: "/api/pcves?doi=" + encodeURIComponent(input),
  list: "/api/pcves",
  next: "/api/next" + (input ? "?topic=" + encodeURIComponent(input) : ""),
  queue: "/api/community",
  task: "/llms.txt",
};

if (
  !Object.hasOwn(endpoints, cmd) ||
  (["audit", "check", "preflight", "drive", "lookup"].includes(cmd) && !input)
) {
  console.error(
    "pubbug next [topic] | audit <doi|text> | preflight <finding.json> | xray <file.xlsx|csv> | code-audit <github-url|file.py> | drive <folder-url> | lookup <doi> | check <draft.json> | replay <pubbug.json> | list | queue | task",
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
