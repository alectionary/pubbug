import { externalReports } from "@/lib/external-reports";
import { statConsequence, scanReading } from "@/lib/domain/scan-reading";
import { matchPaperCases } from "@/lib/domain/paper-id";
import { reviewLine, reviewStanding } from "@/lib/domain/result-check";
import { unifiedCases } from "@/lib/ledger";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { leads } from "@/lib/checks";
import { getErrorMessage, parseJsonBody } from "@/lib/guards";
import { runDeterministicAudit } from "@/lib/forensics/audit";
import { auditLibraryCopy } from "@/lib/mirror";
import { getProcessMap, setBoundedLru } from "@/lib/process-cache";
import { community } from "@/lib/store";

const AuditRequestSchema = z.object({
  input: z
    .string()
    .max(80000)
    .min(3, "Provide a DOI, arXiv ID, PubMed ID, or paper text."),
  extraText: z.string().max(40000).optional(),
});

const MAX_RATE_LIMIT_BUCKETS = 2_000;
const buckets = getProcessMap<string, { count: number; reset: number }>("api:audit:buckets");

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
    setBoundedLru(buckets, key, { count: 1, reset: now + 300000 }, MAX_RATE_LIMIT_BUCKETS);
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

    const communityPromise = community().catch(() => null);
    const reportPromise = runDeterministicAudit(
      parsed.data.input,
      parsed.data.extraText,
      null,
    );
    const libraryCopyPromise = reportPromise.then((r) =>
      auditLibraryCopy(r.paper),
    );
    const [communityData, report] = await Promise.all([
      communityPromise,
      reportPromise,
    ]);

    const existingFindings =
      report.paper.source === "raw" || !communityData
        ? report.existingFindings
        : matchPaperCases(
            unifiedCases(communityData),
            report.paper.doi,
            report.paper,
          ).map((c) => ({
            review: reviewLine(reviewStanding(c, communityData)),
            id: c.pbId || c.caseId,
            title: c.title,
            doi: c.doi,
            location: c.location,
            community: c.origin === "community",
            status: c.status,
            canonicalPath: c.canonicalPath,
            question: c.question,
            response: c.response,
          }));
    const questions = leads
      .filter((c) => c.doi.toLowerCase() === report.paper.doi.toLowerCase())
      .map(({ slug, question }) => ({ slug, question }));
    const external = externalReports(report.paper.doi);
    const statChecks = report.statChecks.map((row) =>
      Object.assign({}, row, {
        confidence: "Recomputed from printed statistics",
        consequence: statConsequence(row),
      }),
    );
    const advancedChecks = report.advancedChecks.map((row) =>
      Object.assign({}, row, {
        confidence: row.proof
          ? "Conditional on the reported inputs and method"
          : "Needs source review",
        consequence: "Effect on conclusions unknown",
        nextCheck: scanReading(row),
      }),
    );
    const libraryCopy = await libraryCopyPromise;
    return NextResponse.json({
      ...report,
      existingFindings,
      questions,
      externalReports: external,
      libraryCopy,
      interpretation:
        "Severity is a legacy detector priority. Scientific impact requires a separate assessment.",
      statChecks,
      advancedChecks,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err, "Audit failed") },
      { status: 500 },
    );
  }
}
