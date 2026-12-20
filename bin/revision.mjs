#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { require } from "../scripts/load-engine.mjs";

const { compareFlags } = require("../src/lib/domain/revision-check.ts");
const { checkNumbers } = require("../src/lib/forensics/numbers.ts");
const { runStatCheckSummary } = require("../src/lib/forensics/statcheck.ts");
const { runGrimSummary } = require("../src/lib/forensics/grim.ts");

const { investigate } = require("../src/lib/specialists.ts");
const { checkRemainders } = require("../src/lib/remainder.ts");

function prose(source) {
  let fence;
  return source.split("\n").map(line => {
    if (fence) {
      if (fence.test(line)) fence = undefined;
      return "";
    }
    const token = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (!token) return line;
    fence = new RegExp("^ {0,3}" + token[0] + "{" + token.length + ",}\\s*$");
    return "";
  }).join("\n");
}

function scan(file, buffer) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  if (text.includes("\0")) throw Error();
  if (!/\.ipynb$/i.test(file)) {
    if (text.length > 200000) throw Error();
    return passage(/\.(qmd|rmd)$/i.test(file) ? prose(text) : text);
  }
  if (buffer.length > 10000000) throw Error();
  const { cells } = JSON.parse(text);
  if (!Array.isArray(cells) || cells.length > 10000) throw Error();
  const combined = { flags: [], matches: 0, analyses: [] };
  let size = 0;
  for (const [index, cell] of cells.entries()) {
    if (cell.cell_type === "code" || cell.cell_type === "raw") continue;
    if (cell.cell_type !== "markdown") throw Error();
    const lines = Array.isArray(cell.source) ? cell.source : [cell.source];
    if (!lines.every(s => typeof s === "string")) throw Error();
    const source = lines.join("");
    size += source.length;
    if (size > 200000 || source.includes("\0")) throw Error();
    const result = passage(prose(source));
    combined.flags.push(...result.flags.map(f => ({...f, cell:index + 1})));
    combined.analyses.push(...result.analyses.map(f => ({...f, cell:index + 1})));
    combined.matches += result.matches;
  }
  return combined;
}

function passage(text) {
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
  for (const r of checkRemainders(text)) flag("remaining count", r.excerpt, r.explanation);
  const analyses = [];
  for (const f of investigate([{name:"manuscript", text}]).findings) {
    if (f.kind === "calculation") analyses.push(f);
    else flag("study design " + f.kind, f.evidence, f.title + " " + f.detail + " " + f.action);
  }
  return { flags, matches, analyses };
}

const git = (...args) => execFileSync("git", args, { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 10000000 });

const keys = r => r.flags.map(f => JSON.stringify([f.kind, f.quote, f.detail]));

function previous(file, base) {
  if (!base || /^0+$/.test(base)) return;
  if (base !== "HEAD" && !/^[a-f0-9]{40}$/.test(base)) throw Error();
  if (!git("ls-tree", "-z", base, "--", ":(literal)" + file).length) return;
  return scan(file, git("show", base + ":" + file));
}

try {
  const [file, base, mode] = process.argv.slice(2);
  if (!/\.(md|tex|txt|qmd|rmd|ipynb)$/i.test(file) || file.startsWith("/") || file.split("/").includes("..")) throw Error();
  const inRunner = process.env.GITHUB_ACTIONS || process.env.GITLAB_CI;
  const current = scan(file, inRunner
    ? git("show", "HEAD:" + file)
    : readFileSync(file));
  const prior = previous(file, base);
  const delta = prior && compareFlags(keys(prior), keys(current));
  const count = current.flags.length;
  const outcome = count ? "Review needed" : current.matches ? "No discrepancies found in the calculations checked" : "No calculations recognized";
  const lines = [outcome, "Matching calculations: " + current.matches + " · Flags: " + count];
  if (current.analyses.length) lines.push("Additional sensitivity calculations: " + current.analyses.length + ". Run locally for the assumptions and results.");
  if (delta) lines.push("New: " + delta.fresh + " · Repeated: " + delta.repeated + " · No longer detected: " + delta.missing + " · Previous matches: " + prior.matches);
  else lines.push("No earlier version available for comparison.");
  for (const [i, f] of current.flags.entries()) {
    const label = delta ? delta.added[i] ? "New" : "Repeated" : "Review";
    lines.push("- " + label + " · " + f.kind + (f.cell ? " in cell " + f.cell : "") + (f.line ? " near line " + f.line : ""));
  }
  lines.push("Only recognized calculations and study designs were checked. A missing flag can mean the text changed or was removed.");
  const summary = lines.join("\n\n") + "\n";
  if (mode === "--local" && !process.env.CI && !inRunner) console.log(JSON.stringify(current, null, 2));
  else console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  process.exitCode = count ? 1 : current.matches ? 0 : 2;
} catch {
  console.error("Could not check the draft. Use .md, .tex, .txt, .qmd, .Rmd or .ipynb with up to 200,000 UTF-8 text characters and an available base commit. Notebooks must be at most 10 MB and 10,000 cells.");
  process.exitCode = 3;
}
