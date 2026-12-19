#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { require } from "../scripts/load-engine.mjs";

const { compareFlags } = require("../src/lib/domain/revision-check.ts");
const { checkNumbers } = require("../src/lib/forensics/numbers.ts");
const { runStatCheckSummary } = require("../src/lib/forensics/statcheck.ts");
const { runGrimSummary } = require("../src/lib/forensics/grim.ts");

function scan(buffer) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  if (text.length > 200000 || text.includes("\0")) throw Error();
  const stats = runStatCheckSummary(text);
  const means = runGrimSummary(text);
  const flags = [];
  let matches = stats.consistent + means.consistent;
  function flag(kind, quote, detail) {
    const offset = text.indexOf(quote);
    flags.push({ kind, quote, detail, line: offset < 0 ? null : text.slice(0, offset).split("\n").length });
  }
  for (const n of checkNumbers(text)) {
    if (n.mismatch) flag(n.proof.method, n.excerpt, n.result);
    else matches++;
  }
  for (const s of stats.findings) flag("p-value", s.rawMatch, s.explanation);
  for (const m of means.findings) flag("mean", m.rawMatch, m.explanation);
  return { flags, matches };
}

const git = (...args) => execFileSync("git", args, { stdio: ["ignore", "pipe", "pipe"] });

const keys = r => r.flags.map(f => JSON.stringify([f.kind, f.quote, f.detail]));

function previous(file, base) {
  if (!base || /^0+$/.test(base)) return;
  if (base !== "HEAD" && !/^[a-f0-9]{40}$/.test(base)) throw Error();
  if (!git("ls-tree", "-z", base, "--", ":(literal)" + file).length) return;
  return scan(git("show", base + ":" + file));
}

try {
  const [file, base, mode] = process.argv.slice(2);
  if (!/\.(md|tex|txt)$/i.test(file) || file.startsWith("/") || file.split("/").includes("..")) throw Error();
  const current = scan(process.env.GITHUB_ACTIONS
    ? git("show", "HEAD:" + file)
    : readFileSync(file));
  const prior = previous(file, base);
  const delta = prior && compareFlags(keys(prior), keys(current));
  const count = current.flags.length;
  const outcome = count ? "Review needed" : current.matches ? "No discrepancies found in the calculations checked" : "No calculations recognized";
  const lines = [outcome, "Matching calculations: " + current.matches + " · Flags: " + count];
  if (delta) lines.push("New: " + delta.fresh + " · Repeated: " + delta.repeated + " · No longer detected: " + delta.missing + " · Previous matches: " + prior.matches);
  else lines.push("No earlier version available for comparison.");
  for (const [i, f] of current.flags.entries()) {
    const label = delta ? delta.added[i] ? "New" : "Repeated" : "Review";
    lines.push("- " + label + " · " + f.kind + (f.line ? " near line " + f.line : ""));
  }
  lines.push("Only recognized calculations were checked. A missing flag can mean the text changed or was removed.");
  const summary = lines.join("\n\n") + "\n";
  if (mode === "--local" && !process.env.CI) console.log(JSON.stringify(current, null, 2));
  else console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  process.exitCode = count ? 1 : current.matches ? 0 : 2;
} catch {
  console.error("Could not check the draft. Use a UTF-8 .md, .tex or .txt file up to 200,000 characters and an available base commit.");
  process.exitCode = 3;
}
