import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auditMlCodeFiles } from "@/lib/forensics/code-audit";

const BodySchema = z.object({
  repoUrl: z.string().max(400).optional(),
  code: z.string().max(150000).optional(),
  filename: z.string().max(120).optional(),
});

function parseGithubRepo(raw: string): { owner: string; repo: string } | null {
  const m = raw
    .trim()
    .match(
      /^https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/.*)?$/i,
    );
  if (!m) return null;
  return { owner: m[1], repo: m[2] };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = BodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Provide a GitHub repository URL or Python/notebook code." },
        { status: 400 },
      );
    }

    const { repoUrl, code, filename } = parsed.data;
    if (code && code.trim().length > 0) {
      const report = auditMlCodeFiles(
        [{ name: filename || "script.py", content: code }],
        filename || "Pasted code",
      );
      return NextResponse.json(report);
    }

    if (!repoUrl) {
      return NextResponse.json(
        { error: "Provide a GitHub URL or paste Python code." },
        { status: 400 },
      );
    }

    const gh = parseGithubRepo(repoUrl);
    if (!gh) {
      return NextResponse.json(
        { error: "Enter a valid public GitHub repository URL (https://github.com/owner/repo)." },
        { status: 400 },
      );
    }

    const headers = {
      "User-Agent": "PubBug/1 (+https://pubbug.org)",
      Accept: "application/vnd.github+json",
    };

    const metaRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}`,
      { headers, cache: "no-store" },
    );
    if (!metaRes.ok) {
      return NextResponse.json(
        { error: "Could not read GitHub repository (check that it is public)." },
        { status: 404 },
      );
    }
    const meta = (await metaRes.json()) as { default_branch?: string };
    const branch = meta.default_branch || "main";

    const treeRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      { headers, cache: "no-store" },
    );
    if (!treeRes.ok) {
      return NextResponse.json(
        { error: "Could not list repository files from GitHub." },
        { status: 502 },
      );
    }
    const treeData = (await treeRes.json()) as {
      tree?: Array<{ path?: string; type?: string; size?: number }>;
    };
    const candidates = (treeData.tree || [])
      .filter(
        (n) =>
          n.type === "blob" &&
          typeof n.path === "string" &&
          (n.path.endsWith(".py") || n.path.endsWith(".ipynb")) &&
          (n.size || 0) < 250000,
      )
      .slice(0, 12);

    const files: Array<{ name: string; content: string }> = [];
    for (const item of candidates) {
      if (!item.path) continue;
      const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/${encodeURIComponent(branch)}/${item.path
        .split("/")
        .map(encodeURIComponent)
        .join("/")}`;
      const fRes = await fetch(rawUrl, { headers, cache: "no-store" }).catch(
        () => null,
      );
      if (fRes && fRes.ok) {
        files.push({ name: item.path, content: await fRes.text() });
      }
    }

    const report = auditMlCodeFiles(files, `${gh.owner}/${gh.repo}@${branch}`);
    return NextResponse.json(report);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Code audit failed" },
      { status: 500 },
    );
  }
}
