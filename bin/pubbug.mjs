#!/usr/bin/env node
import { readFile } from "node:fs/promises";
const [cmd, ...args] = process.argv.slice(2);
const base =
  process.env.PUBBUG_API_URL ||
  process.env.PAPERCVE_API_URL ||
  "https://pubbug.org";
const input = args.join(" ");
if (cmd === "replay") {
  try {
    const { require } = await import("../scripts/load-engine.mjs");
    const { replay } = require("../src/lib/dataset.ts");
    console.log(JSON.stringify(replay(JSON.parse(await readFile(input, "utf8"))), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
  await new Promise(resolve => process.stdout.write("", resolve));
  process.exit();
}
const endpoints = {
  audit: "/api/audit",
  check: "/api/check",
  lookup: "/api/pcves?doi=" + encodeURIComponent(input),
  list: "/api/pcves",
  next: "/api/next" + (input ? "?topic=" + encodeURIComponent(input) : ""),
  queue: "/api/community",
  task: "/llms.txt",
};
if (
  !Object.hasOwn(endpoints, cmd) ||
  (["audit", "check", "lookup"].includes(cmd) && !input)
) {
  console.error(
    "pubbug next [topic] | audit <identifier or text> | lookup <doi|pmid|pmcid> | check <draft.json> | replay <pubbug.json> | list | queue | task",
  );
  process.exit(1);
}
const body =
  cmd === "check"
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
