import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auditMlCodeFiles } from "@/lib/forensics/code-audit";
import { auditGithubRepository } from "@/lib/forensics/github-audit";

const BodySchema = z.object({
  repoUrl: z.string().max(400).optional(),
  code: z.string().max(150000).optional(),
  filename: z.string().max(120).optional(),
});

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

    const res = await auditGithubRepository(repoUrl);
    if (res.error || !res.report) {
      return NextResponse.json(
        { error: res.error || "Code audit failed." },
        { status: res.status },
      );
    }
    return NextResponse.json(res.report);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Code audit failed" },
      { status: 500 },
    );
  }
}
