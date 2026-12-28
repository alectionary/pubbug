import {
  auditMlCodeFiles,
  parseNotebook,
  type CodeAuditFinding,
  type CodeAuditReport,
  type ParsedNotebook,
} from "./code-audit";
import { isLikelyBidsFile } from "./bids-audit";
import {
  auditReplicationScript,
  type ReplicationDiagnostic,
} from "./replication-sensitivity";

type WiredReproAiRule = Extract<
  CodeAuditFinding["rule"],
  | "reproai_absolute_path"
  | "reproai_parent_dir_escape"
  | "reproai_unpinned_git_install"
  | "reproai_llm_provenance_incomplete"
  | "reproai_stata_console_prompt"
  | "reproai_stata_hash_comment"
  | "reproai_stata_empty_cd"
  | "reproai_stata_reghdfe_iv_syntax"
  | "reproai_stata_rdrobust_deprecated_bw"
  | "reproai_r_deprecated_package"
  | "reproai_r_nonreproducible_dopar"
>;

const WIRED_REPROAI_RULES: Record<WiredReproAiRule, { title: string; severity: CodeAuditFinding["severity"] }> = {
  reproai_absolute_path: {
    title: "Hardcoded machine-specific path breaks portability",
    severity: "HIGH",
  },
  reproai_parent_dir_escape: {
    title: "Multi-level parent path escapes repository root",
    severity: "MEDIUM",
  },
  reproai_unpinned_git_install: {
    title: "Unpinned Git package installation",
    severity: "MEDIUM",
  },
  reproai_llm_provenance_incomplete: {
    title: "LLM API/data usage missing pinned model snapshot or generation parameters",
    severity: "MEDIUM",
  },
  reproai_stata_console_prompt: {
    title: "Stata interactive console prompt artifact halts batch execution",
    severity: "HIGH",
  },
  reproai_stata_hash_comment: {
    title: "Invalid '#' comment syntax in Stata script",
    severity: "HIGH",
  },
  reproai_stata_empty_cd: {
    title: "Empty placeholder cd \"\" requires manual edit",
    severity: "HIGH",
  },
  reproai_stata_reghdfe_iv_syntax: {
    title: "Invalid reghdfe parenthesized IV syntax (requires ivreghdfe)",
    severity: "HIGH",
  },
  reproai_stata_rdrobust_deprecated_bw: {
    title: "Deprecated rdrobust bwselect(CCT|IK) option",
    severity: "HIGH",
  },
  reproai_r_deprecated_package: {
    title: "Archived/retired R package cannot install from CRAN",
    severity: "HIGH",
  },
  reproai_r_nonreproducible_dopar: {
    title: "Parallel %dopar% loop lacks reproducible doRNG stream",
    severity: "MEDIUM",
  },
};

function isWiredReproAiRule(checkType: string): checkType is WiredReproAiRule {
  return Object.prototype.hasOwnProperty.call(WIRED_REPROAI_RULES, checkType);
}

export function auditReplicationFindingsForGithub(
  files: Array<{ name: string; content: string; parsedNotebook?: ParsedNotebook | null }>,
): CodeAuditFinding[] {
  const out: CodeAuditFinding[] = [];
  for (const f of files) {
    if (!/\.(?:py|ipynb|r|do)$/i.test(f.name)) continue;
    const isIpynb = f.name.toLowerCase().endsWith(".ipynb");
    const parsedNotebook = isIpynb
      ? f.parsedNotebook !== undefined
        ? f.parsedNotebook
        : parseNotebook(f.content)
      : null;
    const codeText = parsedNotebook ? parsedNotebook.code : f.content;
    const diags: ReplicationDiagnostic[] = auditReplicationScript({
      path: f.name,
      content: f.content,
      ...(isIpynb ? { preextractedCode: codeText } : {}),
    });
    const codeLines = codeText.split(/\r?\n/);
    for (const d of diags) {
      if (!isWiredReproAiRule(d.checkType)) continue;
      const meta = WIRED_REPROAI_RULES[d.checkType];
      const lineNo = d.line ?? 1;
      const snippet = (codeLines[lineNo - 1] ?? d.message).trim().slice(0, 160);
      out.push({
        id: `${d.checkType}-${f.name}-${lineNo}-${out.length + 1}`,
        file: f.name,
        line: lineNo,
        rule: d.checkType,
        severity: meta.severity,
        title: meta.title,
        snippet,
        explanation: `${d.message} (reproai/reproai rule).`,
      });
    }
  }
  return out;
}

export interface ParsedGithubTarget {
  owner: string;
  repo: string;
  branch?: string | undefined;
  subdir?: string | undefined;
}

export function parseGithubTarget(raw: string): ParsedGithubTarget | null {
  const m = raw
    .trim()
    .match(
      /^https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/]+)(?:\/(.+?))?)?\/?$/i,
    );
  const owner = m?.[1];
  const repo = m?.[2];
  if (!owner || !repo) return null;
  const branch = m?.[3] || undefined;
  const subdir = m?.[4] ? m[4].replace(/\/+$/, "") : undefined;
  return { owner, repo, branch, subdir };
}

export function parseGithubRepo(
  raw: string,
): { owner: string; repo: string } | null {
  const parsed = parseGithubTarget(raw);
  if (!parsed) return null;
  return { owner: parsed.owner, repo: parsed.repo };
}

const AUDITABLE_CODE_EXT_RE = /\.(?:py|ipynb|r|rmd|qmd|sas|inp|out|do|ado|m|cif|sdf|mol|smi|smiles|ya?ml)$/i;
const BARCODE_LIST_PATH_RE =
  /(?:barcode|whitelist|onlist|cellhash|multiseq|clicktag|oligo)[^/]*\.(?:txt|tsv|csv)$/i;
const SKIP_YAML_PATH_RE = /(?:^|\/)(?:\.github\/|docker-compose|mkdocs|pre-commit)/i;

function isAuditableRepoPath(path: string): boolean {
  if (isLikelyBidsFile(path)) return true;
  if (BARCODE_LIST_PATH_RE.test(path)) return true;
  if (!AUDITABLE_CODE_EXT_RE.test(path)) return false;
  if (/\.ya?ml$/i.test(path) && SKIP_YAML_PATH_RE.test(path)) return false;
  return true;
}

function filePriority(path: string): number {
  const lower = path.toLowerCase();
  const base = lower.split("/").pop() || lower;
  if (
    base === "__init__.py" ||
    base === "setup.py" ||
    base === "conftest.py" ||
    lower.startsWith("tests/") ||
    lower.includes("/tests/") ||
    base.startsWith("test_")
  ) {
    return 100;
  }
  let score = 50;
  if (lower.endsWith(".ipynb") || lower.endsWith(".out")) score -= 20;
  if (/\.ya?ml$/.test(lower)) {
    score += /(?:seqspec|spec\.ya?ml|assay)/.test(base) ? -15 : 35;
  }
  if (BARCODE_LIST_PATH_RE.test(lower)) score -= 5;
  if (
    /(?:train|eval|model|pipeline|experiment|classify|predict|benchmark|main|run|analysis|ml|sem|calis|lavaan|sim|mplus|cfa|efa|bic)/.test(
      base,
    )
  ) {
    score -= 25;
  }
  if (!lower.includes("/")) score -= 8;
  return score;
}

export async function auditGithubRepository(
  repoUrl: string,
): Promise<{ status: number; report?: CodeAuditReport; error?: string }> {
  const gh = parseGithubTarget(repoUrl);
  if (!gh) {
    return {
      status: 400,
      error:
        "Enter a valid public GitHub repository URL (https://github.com/owner/repo).",
    };
  }

  const headers: Record<string, string> = {
    "User-Agent": "PubBug/1 (+https://pubbug.org)",
    Accept: "application/vnd.github+json",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const metaUrl = `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}`;
  const buildTreeUrl = (branchName: string) =>
    `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/git/trees/${encodeURIComponent(branchName)}?recursive=1`;

  const metaPromise = fetch(metaUrl, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  const earlyTreePromise = gh.branch
    ? fetch(buildTreeUrl(gh.branch), {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      })
    : null;

  const metaRes = await metaPromise;
  if (metaRes.status === 403 || metaRes.status === 429) {
    void earlyTreePromise?.catch(() => {});
    return {
      status: 429,
      error:
        "GitHub API rate limit reached from this server. Paste the Python or .ipynb code directly below, or run `node bin/pubbug.mjs code-audit <file.py>` locally.",
    };
  }
  if (!metaRes.ok) {
    void earlyTreePromise?.catch(() => {});
    return {
      status: 404,
      error: "Could not read GitHub repository (check that it is public).",
    };
  }

  const meta = (await metaRes.json()) as { default_branch?: string };
  const branch = gh.branch || meta.default_branch || "main";

  const treeRes = earlyTreePromise
    ? await earlyTreePromise
    : await fetch(buildTreeUrl(branch), {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
  if (treeRes.status === 403 || treeRes.status === 429) {
    return {
      status: 429,
      error:
        "GitHub API rate limit reached while listing files. Paste the script directly below or scan it locally.",
    };
  }
  if (!treeRes.ok) {
    return {
      status: 502,
      error: "Could not list repository files from GitHub.",
    };
  }

  const treeData = (await treeRes.json()) as {
    tree?: Array<{ path?: string; type?: string; size?: number }>;
  };
  const subdirPrefix = gh.subdir ? `${gh.subdir}/` : null;
  const candidates = (treeData.tree || [])
    .filter(
      (n) =>
        n.type === "blob" &&
        typeof n.path === "string" &&
        isAuditableRepoPath(n.path) &&
        (!subdirPrefix ||
          n.path === gh.subdir ||
          n.path.startsWith(subdirPrefix)) &&
        (n.size || 0) > 0 &&
        (n.size || 0) < 300000,
    )
    .toSorted((a, b) => filePriority(a.path || "") - filePriority(b.path || ""))
    .slice(0, 20);

  const files: Array<{
    name: string;
    content: string;
    parsedNotebook?: ReturnType<typeof parseNotebook>;
  }> = [];
  await Promise.all(
    candidates.map(async (item) => {
      if (!item.path) return;
      const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/${encodeURIComponent(branch)}/${item.path
        .split("/")
        .map(encodeURIComponent)
        .join("/")}`;
      const fRes = await fetch(rawUrl, {
        headers: { "User-Agent": "PubBug/1 (+https://pubbug.org)" },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      }).catch(() => null);
      if (fRes && fRes.ok) {
        const content = await fRes.text();
        if (item.path.toLowerCase().endsWith(".ipynb")) {
          files.push({ name: item.path, content, parsedNotebook: parseNotebook(content) });
        } else {
          files.push({ name: item.path, content });
        }
      }
    }),
  );

  const sortedFiles = files.toSorted((a, b) => filePriority(a.name) - filePriority(b.name));
  const sourceLabel = gh.subdir
    ? `${gh.owner}/${gh.repo}@${branch}/${gh.subdir}`
    : `${gh.owner}/${gh.repo}@${branch}`;
  const report = auditMlCodeFiles(sortedFiles, sourceLabel);
  report.findings.push(...auditReplicationFindingsForGithub(sortedFiles));
  return {
    status: 200,
    report,
  };
}
