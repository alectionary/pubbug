#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const checkLive = args.has("--live");
const includeFormal = !args.has("--no-formal");

function runStep(label, cmd, cmdArgs, cwd = ROOT) {
  const start = Date.now();
  try {
    execFileSync(cmd, cmdArgs, { cwd, stdio: "pipe", encoding: "utf8" });
    const ms = Date.now() - start;
    console.log(`PASS  ${label} (${ms}ms)`);
    return true;
  } catch (err) {
    const ms = Date.now() - start;
    console.error(`FAIL  ${label} (${ms}ms)`);
    if (err.stdout) console.error(err.stdout.trim().split("\n").slice(-20).join("\n"));
    if (err.stderr) console.error(err.stderr.trim().split("\n").slice(-20).join("\n"));
    return false;
  }
}

const checks = [
  ["Oxlint strict lint", "corepack", ["pnpm", "lint"]],
  ["TypeScript typecheck", "corepack", ["pnpm", "typecheck"]],
  ["NET.md feedback net check", "python3", ["scripts/netcheck.py", "NET.md"]],
  ["Chrome extension index parity", "python3", ["scripts/package-extension.py", "--check"]],
  ["Registry & ledger replay", "node", ["scripts/verify-registry.mjs"]],
  ["Moderation & immediate visibility contract", "node", ["scripts/moderation.mjs"]],
  [
    "Node unit & clearinghouse/preflight test suite",
    "node",
    [
      "--test",
      ...fs
        .readdirSync(path.join(ROOT, "scripts"))
        .filter((f) => f.endsWith(".test.mjs"))
        .toSorted()
        .map((f) => path.join("scripts", f)),
    ],
  ],
];

if (includeFormal && fs.existsSync(path.join(ROOT, "formal", "run-tlc.sh"))) {
  checks.push(["Formal TLA+ TLC clearinghouse & preflight verification", "bash", ["formal/run-tlc.sh"]]);
}

if (checkLive) {
  checks.push([
    "Live Clearinghouse API v1 calibrations & cases probe",
    "node",
    [
      "-e",
      "const cal = await fetch('https://pubbug.org/api/v1/calibrations').then(r => { if (!r.ok) throw new Error('cal HTTP ' + r.status); return r.json(); }); if (cal.schema !== 'bunsen.calibrations.v1' || cal.count < 7) throw new Error('bad calibrations'); const cs = await fetch('https://pubbug.org/api/v1/cases?priorityTier=P0').then(r => { if (!r.ok) throw new Error('cases HTTP ' + r.status); return r.json(); }); if (cs.schema !== 'pubbug.clearinghouse.v1' || cs.count < 1) throw new Error('bad cases'); const lu = await fetch('https://pubbug.org/api/v1/lookup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dois: [cs.cases[0].doi, '10.9999/not-a-paper'] }) }).then(r => { if (!r.ok) throw new Error('lookup HTTP ' + r.status); return r.json(); }); if (lu.matched < 1 || lu.unmatched !== 1) throw new Error('bad lookup');",
    ],
  ]);
  checks.push(["Live public health checks", "bash", ["scripts/check-public.sh"]]);
}

let passed = 0;
let failed = 0;
for (const [label, cmd, cmdArgs] of checks) {
  if (runStep(label, cmd, cmdArgs)) passed += 1;
  else failed += 1;
}

console.log(`\nPubBug verification summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
