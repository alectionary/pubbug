#!/usr/bin/env node
import { readdir, readFile, stat } from "node:fs/promises";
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

if (cmd === "verify" && input) {
  try {
    const ciMode = args.includes("--ci");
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

    const st = await stat(targetPath);
    const files = [];
    const allowed = new Set([".tex", ".md", ".txt", ".xlsx", ".csv", ".tsv", ".py", ".ipynb", ".bib", ".ris"]);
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
    let flagged = 0;
    const findings = [];
    const bibIdentifiers = [];

    for (const filePath of files) {
      const ext = extname(filePath).toLowerCase();
      if (ext === ".xlsx") {
        const buf = await readFile(filePath);
        const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        const parsed = await xray.analyzeXlsxBuffer(ab, filePath);
        const supParsed = await sup.parseXlsxBuffer(ab);
        const prng = sup.analyzeColumns(supParsed.columns, { fileName: filePath, sheetCount: supParsed.sheetCount });
        for (const a of parsed.anomalies) {
          flagged += 1;
          findings.push({ file: filePath, kind: "spreadsheet", severity: a.severity, location: `${a.sheet} ${a.location}`, detail: a.detail });
        }
        for (const p of prng.prngHits) {
          flagged += 1;
          findings.push({ file: filePath, kind: "prng", severity: "HIGH", location: p.column || filePath, detail: `Matched seeded PRNG (${p.generator} seed ${p.seed})` });
        }
      } else if (ext === ".csv" || ext === ".tsv") {
        const text = await readFile(filePath, "utf8");
        const parsed = xray.analyzeCsvText(text, filePath);
        for (const a of parsed.anomalies) {
          flagged += 1;
          findings.push({ file: filePath, kind: "spreadsheet", severity: a.severity, location: a.location, detail: a.detail });
        }
      } else if (ext === ".py" || ext === ".ipynb") {
        const content = await readFile(filePath, "utf8");
        const rep = auditMlCodeFiles([{ name: filePath, content }], filePath);
        for (const f of rep.findings) {
          flagged += 1;
          findings.push({ file: filePath, kind: "code", severity: f.severity, location: `${f.file}:${f.line}`, detail: `${f.rule}: ${f.explanation}` });
        }
      } else if (ext === ".bib" || ext === ".ris") {
        const parsed = parseReferenceFile(await readFile(filePath, "utf8"));
        bibIdentifiers.push(...parsed.identifiers);
      } else if (ext === ".tex" || ext === ".md" || ext === ".txt") {
        const content = (await readFile(filePath, "utf8")).slice(0, 200000);
        for (const c of checkNumbers(content)) {
          if (c.mismatch) {
            flagged += 1;
            findings.push({ file: filePath, kind: "arithmetic", severity: "HIGH", location: c.excerpt, detail: `${c.proof.method}: computed ${c.result} vs printed ${c.proof.reported}` });
          } else {
            consistent += 1;
          }
        }
        const statSummary = runStatCheckSummary(content);
        const grimSummary = runGrimSummary(content);
        consistent += statSummary.consistent + grimSummary.consistent;
        for (const s of statSummary.findings) {
          flagged += 1;
          findings.push({ file: filePath, kind: "statcheck", severity: s.severity, location: s.rawMatch, detail: s.explanation });
        }
        for (const g of grimSummary.findings) {
          flagged += 1;
          findings.push({ file: filePath, kind: "grim", severity: g.severity, location: g.rawMatch, detail: g.explanation });
        }
      }
    }

    const receipt = {
      targetPath,
      filesScanned: files.length,
      consistent,
      flagged,
      status: flagged === 0 ? "clean" : "needs_review",
      bibIdentifierCount: new Set(bibIdentifiers).size,
      findings,
    };
    console.log(JSON.stringify(receipt, null, 2));
    await exitClean(ciMode && flagged > 0 ? 1 : 0);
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
    "pubbug verify <file|folder> [--ci] | next [topic] | audit <doi|text> | preflight <finding.json> | xray <file.xlsx|csv> | code-audit <github-url|file.py> | drive <folder-url> | lookup <doi> | check <draft.json> | replay <pubbug.json> | list | queue | task",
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
