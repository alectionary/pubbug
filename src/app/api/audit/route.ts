import { externalReports } from "@/lib/external-reports";
import { statConsequence, scanReading } from "@/lib/domain/scan-reading";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { leads } from "@/lib/checks";
import { getErrorMessage, parseJsonBody } from "@/lib/guards";
import { runDeterministicAudit } from "@/lib/forensics/audit";
import { auditLibraryCopy } from "@/lib/mirror";
import { community } from "@/lib/store";

const AuditRequestSchema = z.object({
  input: z
    .string()
    .max(80000)
    .min(3, "Provide a DOI, arXiv ID, PubMed ID, or paper text."),
  extraText: z.string().max(40000).optional(),
});

const buckets = new Map<string, { count: number; reset: number }>();

function checkRateLimit(req: NextRequest): boolean {
  const key =
    req.headers.get("x-real-ip") ||
    req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local";
  if (key === "local") return true;
  const now = Date.now();
  if (buckets.size > 500) {
    for (const [k, v] of buckets) if (v.reset <= now) buckets.delete(k);
  }
  const current = buckets.get(key);
  if (!current || current.reset <= now) {
    buckets.set(key, { count: 1, reset: now + 300000 });
    return true;
  }
  if (current.count >= 25) return false;
  current.count += 1;
  return true;
}

export async function POST(request: NextRequest) {
  if (!checkRateLimit(request)) {
    return NextResponse.json(
      {
        error:
          "Too many paper checks from this network. Try again in a few minutes.",
      },
      { status: 429 },
    );
  }
  try {
    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) {
      return NextResponse.json({ error: parsedBody.error }, { status: 400 });
    }
    const parsed = AuditRequestSchema.safeParse(parsedBody.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request" },
        { status: 400 },
      );
    }

    const communityData = await community().catch(() => null);
    const report = await runDeterministicAudit(
      parsed.data.input,
      parsed.data.extraText,
      communityData,
    );

    const questions = leads
      .filter((c) => c.doi.toLowerCase() === report.paper.doi.toLowerCase())
      .map(({ slug, question }) => ({ slug, question }));
    return NextResponse.json({
      ...report, questions,
      externalReports: externalReports(report.paper.doi),
      libraryCopy: await auditLibraryCopy(report.paper),
      interpretation: "Severity is a legacy detector priority. Scientific impact requires a separate assessment.",
      statChecks: report.statChecks.map(row=>Object.assign({},row,{confidence:"Recomputed from printed statistics", consequence:statConsequence(row)})),
      advancedChecks: report.advancedChecks.map(row=>Object.assign({},row,{confidence:row.proof ? "Conditional on the reported inputs and method" : "Needs source review", consequence:"Effect on conclusions unknown", nextCheck:scanReading(row)})),
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err, "Audit failed") },
      { status: 500 },
    );
  }
}
