#!/usr/bin/env node
import { readFile } from "node:fs/promises";
const [cmd, ...args] = process.argv.slice(2);
const base =
  process.env.PUBBUG_API_URL ||
  process.env.PAPERCVE_API_URL ||
  "https://pubbug.vercel.app";
const input = args.join(" ");
const endpoints = {
  audit: "/api/audit",
  check: "/api/check",
  lookup: "/api/pcves?doi=" + encodeURIComponent(input),
  list: "/api/pcves",
  queue: "/api/community",
  task: "/llms.txt",
};
if (
  !Object.hasOwn(endpoints, cmd) ||
  (["audit", "check", "lookup"].includes(cmd) && !input)
) {
  console.error(
    "pubbug audit <identifier or text> | lookup <doi> | check <draft.json> | list | queue | task",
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
console.log(
  cmd === "task" ? await res.text() : JSON.stringify(await res.json(), null, 2),
);
if (!res.ok) process.exitCode = 1;
