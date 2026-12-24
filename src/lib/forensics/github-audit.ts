import { auditMlCodeFiles, type CodeAuditReport } from "./code-audit";
import { isLikelyBidsFile } from "./bids-audit";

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

  const metaRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}`,
    { headers, cache: "no-store", signal: AbortSignal.timeout(10000) },
  );
  if (metaRes.status === 403 || metaRes.status === 429) {
    return {
      status: 429,
      error:
        "GitHub API rate limit reached from this server. Paste the Python or .ipynb code directly below, or run `node bin/pubbug.mjs code-audit <file.py>` locally.",
    };
  }
  if (!metaRes.ok) {
    return {
      status: 404,
      error: "Could not read GitHub repository (check that it is public).",
    };
  }

  const meta = (await metaRes.json()) as { default_branch?: string };
  const branch = gh.branch || meta.default_branch || "main";

  const treeRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    { headers, cache: "no-store", signal: AbortSignal.timeout(10000) },
  );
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

  const files: Array<{ name: string; content: string }> = [];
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
        files.push({ name: item.path, content: await fRes.text() });
      }
    }),
  );

  const sortedFiles = files.toSorted(
    (a, b) => filePriority(a.name) - filePriority(b.name),
  );
  const sourceLabel = gh.subdir
    ? `${gh.owner}/${gh.repo}@${branch}/${gh.subdir}`
    : `${gh.owner}/${gh.repo}@${branch}`;
  const report = auditMlCodeFiles(sortedFiles, sourceLabel);
  return {
    status: 200,
    report,
  };
}
