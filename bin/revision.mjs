#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { require } from "../scripts/load-engine.mjs";

const { compareFlags } = require("../src/lib/domain/revision-check.ts");
const { checkNumbers } = require("../src/lib/forensics/numbers.ts");
const { runStatCheckSummary } = require("../src/lib/forensics/statcheck.ts");
const { runGrimSummary } = require("../src/lib/forensics/grim.ts");
const {
  extractLocalDocxText,
  extractLocalPdfText,
  normalizeLatexForAudit,
  scanAdvancedAndLogicText,
} = require("../src/lib/local-dossier.ts");
const { investigate } = require("../src/lib/specialists.ts");
const { checkRemainders } = require("../src/lib/remainder.ts");

const MAX_TEXT_CHARS = 2_000_000;
const CHUNK_CHAR_BUDGET = 160_000;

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

function isRadicalProductInText(text, excerpt) {
  let pos = text.indexOf(excerpt);
  if (pos < 0) return false;
  while (pos >= 0) {
    const before = text.slice(Math.max(0, pos - 6), pos);
    if (!/(?:[√∛∜]|sqrt\s*\()\s*$/i.test(before)) return false;
    pos = text.indexOf(excerpt, pos + excerpt.length);
  }
  return true;
}

function splitLineChunks(text) {
  if (text.length <= CHUNK_CHAR_BUDGET) {
    return [{ text, baseLine: 0 }];
  }
  const lines = text.split("\n");
  const chunks = [];
  let startLine = 0;
  let accChars = 0;
  let lastBlankLine = -1;

  for (let i = 0; i < lines.length; i++) {
    const lineLen = lines[i].length + 1;
    if (lines[i].trim() === "" && accChars >= CHUNK_CHAR_BUDGET * 0.6) {
      lastBlankLine = i;
    }
    if (accChars + lineLen > CHUNK_CHAR_BUDGET && i > startLine) {
      const cut = lastBlankLine > startLine ? lastBlankLine + 1 : i;
      chunks.push({ text: lines.slice(startLine, cut).join("\n"), baseLine: startLine });
      startLine = cut;
      accChars = lines.slice(startLine, i + 1).reduce((s, l) => s + l.length + 1, 0);
      lastBlankLine = -1;
    } else {
      accChars += lineLen;
    }
  }
  if (startLine < lines.length) {
    chunks.push({ text: lines.slice(startLine).join("\n"), baseLine: startLine });
  }
  return chunks;
}

function passage(text, fullMode) {
  const chunks = splitLineChunks(text);
  const flags = [];
  const analyses = [];
  const seenFlags = new Set();
  const seenAnalyses = new Set();
  let matches = 0;

  for (const { text: chunkText, baseLine } of chunks) {
    const stats = runStatCheckSummary(chunkText);
    const means = runGrimSummary(chunkText);
    matches += stats.consistent + means.consistent;

    function flag(kind, quote, detail) {
      const offset = chunkText.indexOf(quote);
      const line = offset < 0 ? null : baseLine + chunkText.slice(0, offset).split("\n").length;
      const dedupeKey = JSON.stringify([kind, quote, detail, line]);
      if (seenFlags.has(dedupeKey)) return;
      seenFlags.add(dedupeKey);
      flags.push({ kind, quote, detail, line });
    }

    for (const n of checkNumbers(chunkText)) {
      if (n.mismatch) {
        if (n.proof.method === "product" && isRadicalProductInText(chunkText, n.excerpt)) continue;
        flag(n.proof.method, n.excerpt, n.result);
      } else {
        matches++;
      }
    }
    for (const s of stats.findings) flag("p-value", s.rawMatch, s.explanation);
    for (const m of means.findings) flag("mean", m.rawMatch, m.explanation);
    for (const r of checkRemainders(chunkText)) flag("remaining count", r.excerpt, r.explanation);
    for (const f of investigate([{ name: "manuscript", text: chunkText }]).findings) {
      if (f.kind === "calculation") {
        const key = JSON.stringify([f.title, f.evidence, f.detail]);
        if (!seenAnalyses.has(key)) {
          seenAnalyses.add(key);
          analyses.push(f);
        }
      } else {
        flag("study design " + f.kind, f.evidence, f.title + " " + f.detail + " " + f.action);
      }
    }

    const extra = scanAdvancedAndLogicText(chunkText);
    for (const a of extra.advancedChecks) {
      flag(a.label, a.excerpt, a.explanation);
    }
    for (const l of extra.logicChecks) {
      flag(l.label, l.excerpt, l.explanation);
    }
    if (fullMode) {
      for (const p of extra.phraseChecks) {
        flag("wording", p.snippet, p.kind === "LLM_ARTIFACT" ? p.phrase : p.canonicalTerm);
      }
    }
  }

  return { flags, matches, analyses };
}

async function scan(file, buffer, fullMode) {
  if (/\.pdf$/i.test(file)) {
    if (buffer.length > 50_000_000) throw Error();
    const { text } = await extractLocalPdfText(buffer);
    if (!text || text.includes("\0") || text.length > MAX_TEXT_CHARS) throw Error();
    return passage(text, fullMode);
  }
  if (/\.docx$/i.test(file)) {
    if (buffer.length > 30_000_000) throw Error();
    const { text } = extractLocalDocxText(buffer);
    if (!text || text.includes("\0") || text.length > MAX_TEXT_CHARS) throw Error();
    return passage(text, fullMode);
  }
  const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  if (text.includes("\0")) throw Error();
  if (!/\.ipynb$/i.test(file)) {
    if (text.length > MAX_TEXT_CHARS) throw Error();
    const prepared = /\.(qmd|rmd)$/i.test(file)
      ? prose(text)
      : /\.tex$/i.test(file)
        ? normalizeLatexForAudit(text)
        : text;
    return passage(prepared, fullMode);
  }
  if (buffer.length > 25_000_000) throw Error();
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
    if (size > MAX_TEXT_CHARS || source.includes("\0")) throw Error();
    const result = passage(prose(source), fullMode);
    combined.flags.push(...result.flags.map(f => ({ ...f, cell: index + 1 })));
    combined.analyses.push(...result.analyses.map(f => ({ ...f, cell: index + 1 })));
    combined.matches += result.matches;
  }
  return combined;
}

const gitIn = (cwd, ...args) =>
  execFileSync("git", args, {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 50_000_000,
  });

function resolveGitTarget(file) {
  if (!isAbsolute(file)) {
    return { repoRoot: process.cwd(), gitPath: file };
  }
  const resolvedFile = realpathSync(resolve(file));
  const rawRoot = gitIn(dirname(resolvedFile), "rev-parse", "--show-toplevel")
    .toString("utf8")
    .trim();
  const repoRoot = realpathSync(rawRoot);
  const rel = relative(repoRoot, resolvedFile).replace(/\\/g, "/");
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw Error();
  return { repoRoot, gitPath: rel };
}

const keys = r => r.flags.map(f => JSON.stringify([f.kind, f.quote, f.detail]));

async function previous(file, base, fullMode) {
  if (!base || /^0+$/.test(base)) return;
  if (base !== "HEAD" && !/^[a-f0-9]{40}$/.test(base)) throw Error();
  const { repoRoot, gitPath } = resolveGitTarget(file);
  if (!gitIn(repoRoot, "ls-tree", "-z", base, "--", ":(literal)" + gitPath).length) return;
  return scan(file, gitIn(repoRoot, "show", base + ":" + gitPath), fullMode);
}

try {
  const argv = process.argv.slice(2);
  const file = argv[0];
  const rest = argv.slice(1);
  const localMode = rest.includes("--local");
  const fullMode = rest.includes("--full");
  const base = rest.find(a => a !== "--local" && a !== "--full");
  const abs = Boolean(file && isAbsolute(file));
  if (
    !file ||
    !/\.(md|tex|txt|qmd|rmd|ipynb|docx|pdf)$/i.test(file) ||
    (!abs && file.split("/").includes(".."))
  ) {
    throw Error();
  }
  const inRunner = process.env.GITHUB_ACTIONS || process.env.GITLAB_CI;
  let currentBuf;
  if (inRunner) {
    const { repoRoot, gitPath } = resolveGitTarget(file);
    currentBuf = gitIn(repoRoot, "show", "HEAD:" + gitPath);
  } else {
    currentBuf = readFileSync(file);
  }
  const current = await scan(file, currentBuf, fullMode);
  const prior = await previous(file, base, fullMode);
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
  if (localMode && !process.env.CI && !inRunner) console.log(JSON.stringify(current, null, 2));
  else console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  process.exitCode = count ? 1 : current.matches ? 0 : 2;
} catch {
  console.error("Could not check the draft. Use .md, .tex, .txt, .qmd, .Rmd, .docx, .pdf or .ipynb with up to 2,000,000 UTF-8 text characters and an available base commit. Notebooks must be at most 25 MB and 10,000 cells.");
  process.exitCode = 3;
}
