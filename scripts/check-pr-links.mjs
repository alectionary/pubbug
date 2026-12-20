import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const COMMAND_PREFIX_RE =
  /^(?:node|pnpm|npm|npx|corepack|python3?|bash|sh|zsh|git|gh|oxlint|tsc|cargo|rustc|rustup|wasm-pack|curl|tar|rm|cp|mv|ls|cat|grep|rg|sed|awk|find|make|docker|playwright)\b/;

const FILE_PATH_RE =
  /(?:^|[\s(`"'[,;:])((?:\.github|\.agents|src|scripts|store|bin|docs|data|public|extension|formalization|tests?|wasm)(?:\/[A-Za-z0-9._-]+)+\.(?:ts|tsx|js|jsx|mjs|cjs|py|r|R|rs|md|yml|yaml|json|toml|sh|css|sql|tgz|txt|csv|tsv))(?=$|[\s)`"',;:\].!?])/g;

const PR_REF_RE =
  /(?:\b(?:PR|pull\s+request|issue|closes|fixes|resolves)\s*`?#(\d{1,6})`?\b|`#(\d{1,6})`|\(#(\d{1,6})\))/gi;

const SHA_CONTEXT_RE =
  /(?:\b(?:commit|sha|rev|revision)\s+`?([0-9a-f]{7,40})`?\b|@`?([0-9a-f]{7,40})`?\b|\b([0-9a-f]{7,40})\.{2,3}([0-9a-f]{7,40})\b|`([0-9a-f]{7,40})`|\(([0-9a-f]{7,40})\))/gi;

const PMC_RE = /\b(PMC\d{5,9})\b/g;

const DOI_RE = /\b(10\.\d{4,9}\/[^\s,;)\]`"'<>]+)/g;

const CASE_RE = /\b(PB-\d{3,}|bsn-[a-z0-9][a-z0-9-]{2,})\b/g;

const MUTABLE_BLOB_RE =
  /\[[^\]]+\]\((https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/(?:blob|tree)\/([^/\s)]+)\/[^)\s]+)\)/g;

function stripFencedCode(text) {
  return text.replace(/(^|\n)(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\2[ \t]*(?=\n|$)/g, "$1 ");
}

function stripHtmlComments(text) {
  return text.replace(/<!--[\s\S]*?-->/g, " ");
}

function stripMarkdownLinks(text) {
  return text.replace(/\[(?:[^[\]]|`[^`]*`)*\]\((?:https?:\/\/[^\s()]+(?:\([^\s()]*\))?[^\s()]*)\)/g, " ");
}

function stripBareUrls(text) {
  return text.replace(/https?:\/\/[^\s<>)\]]+/gi, " ");
}

function stripCommandCodeSpans(text) {
  return text.replace(/`([^`\n]+)`/g, (full, inner) => {
    const trimmed = inner.trim();
    if (COMMAND_PREFIX_RE.test(trimmed)) return " ";
    return full;
  });
}

function isLikelyHexSha(token) {
  if (!token || token.length < 7 || token.length > 40) return false;
  if (!/^[0-9a-f]+$/.test(token)) return false;
  return /[0-9]/.test(token) && /[a-f]/.test(token);
}

function isHexShaBranch(ref) {
  return /^[0-9a-f]{7,40}$/i.test(ref);
}

function dedupe(items) {
  return [...new Set(items)];
}

export function findUnlinkedReferences(body) {
  const raw = typeof body === "string" ? body : "";
  const noCode = stripHtmlComments(stripFencedCode(raw));

  const mutableBlobLinks = [];
  for (const match of noCode.matchAll(MUTABLE_BLOB_RE)) {
    const url = match[1];
    const ref = match[2];
    if (!ref || ref === "main" || ref === "master" || isHexShaBranch(ref)) continue;
    mutableBlobLinks.push(url);
  }

  const sanitized = stripCommandCodeSpans(stripBareUrls(stripMarkdownLinks(noCode)));

  const unlinkedPrs = [];
  for (const match of sanitized.matchAll(PR_REF_RE)) {
    const num = match[1] || match[2] || match[3];
    if (num) unlinkedPrs.push(`#${num}`);
  }

  const unlinkedCommits = [];
  for (const match of sanitized.matchAll(SHA_CONTEXT_RE)) {
    const startIdx = match.index ?? 0;
    const prevChar = startIdx > 0 ? sanitized[startIdx - 1] : "";
    const nextChar = sanitized[startIdx + match[0].length] ?? "";
    if (prevChar === "#" || prevChar === "-" || nextChar === "-") continue;
    const candidates = [match[1], match[2], match[3], match[4], match[5], match[6]].filter(Boolean);
    for (const candidate of candidates) {
      if (isLikelyHexSha(candidate)) unlinkedCommits.push(candidate);
    }
  }

  const unlinkedPmcs = [];
  for (const match of sanitized.matchAll(PMC_RE)) {
    if (match[1]) unlinkedPmcs.push(match[1]);
  }

  const unlinkedDois = [];
  for (const match of sanitized.matchAll(DOI_RE)) {
    if (match[1]) unlinkedDois.push(match[1].replace(/[.)]+$/, ""));
  }

  const unlinkedCases = [];
  for (const match of sanitized.matchAll(CASE_RE)) {
    if (match[1]) unlinkedCases.push(match[1]);
  }

  const unlinkedFiles = [];
  for (const match of sanitized.matchAll(FILE_PATH_RE)) {
    if (match[1]) unlinkedFiles.push(match[1]);
  }

  return {
    prs: dedupe(unlinkedPrs),
    commits: dedupe(unlinkedCommits),
    pmcs: dedupe(unlinkedPmcs),
    dois: dedupe(unlinkedDois),
    cases: dedupe(unlinkedCases),
    files: dedupe(unlinkedFiles),
    mutableBlobLinks: dedupe(mutableBlobLinks),
  };
}

export function formatDeepLinkAdvisory(findings) {
  const issues = [];
  if (findings.prs.length > 0) {
    issues.push(`unlinked PR/issue references (${findings.prs.slice(0, 8).join(", ")})`);
  }
  if (findings.commits.length > 0) {
    issues.push(`unlinked commit SHAs (${findings.commits.slice(0, 8).join(", ")})`);
  }
  if (findings.pmcs.length > 0) {
    issues.push(`unlinked PMC IDs (${findings.pmcs.slice(0, 8).join(", ")})`);
  }
  if (findings.dois.length > 0) {
    issues.push(`unlinked DOIs (${findings.dois.slice(0, 8).join(", ")})`);
  }
  if (findings.cases.length > 0) {
    issues.push(`unlinked PubBug case/record IDs (${findings.cases.slice(0, 8).join(", ")})`);
  }
  if (findings.files.length > 0) {
    issues.push(`unlinked repo/peer file paths (${findings.files.slice(0, 8).join(", ")})`);
  }
  if (findings.mutableBlobLinks.length > 0) {
    issues.push(
      `mutable branch links instead of commit-pinned URLs (${findings.mutableBlobLinks.length} link${findings.mutableBlobLinks.length === 1 ? "" : "s"})`
    );
  }
  return issues;
}

function runCli() {
  const argFile = process.argv[2];
  const body = argFile
    ? fs.readFileSync(path.resolve(argFile), "utf8")
    : (process.env.PR_BODY || "");

  const findings = findUnlinkedReferences(body);
  const issues = formatDeepLinkAdvisory(findings);

  const lines = ["### PR Deep-Link Check (Advisory)", ""];
  if (issues.length === 0) {
    lines.push("All cited PRs, commits, DOIs, PMC IDs, cases, and repo/peer files are deep-linked.");
  } else {
    const msg = `PR description contains references without clickable deep links: ${issues.join("; ")}. Link PRs, commits, DOIs, PMC IDs, cases, and commit-pinned file URLs directly.`;
    console.log(`::warning::${msg}`);
    lines.push("**Advisory reminder (non-blocking):** Found references that should be clickable deep links:");
    lines.push("");
    for (const item of issues) lines.push(`- ${item}`);
    lines.push("");
    lines.push("Use full markdown deep links (e.g. `[PR #63](https://github.com/dnncha/pubbug/pull/63)`, `[`9d0fda9`](https://github.com/dnncha/pubbug/commit/9d0fda9)`, `[`PMC4065234`](https://pmc.ncbi.nlm.nih.gov/articles/PMC4065234/)`, and commit-pinned `/blob/<sha>/...` URLs).");
  }

  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    fs.appendFileSync(summaryPath, `${lines.join("\n")}\n`);
  } else {
    console.log(lines.join("\n"));
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  runCli();
}
