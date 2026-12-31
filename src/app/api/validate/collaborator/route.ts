import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getErrorMessage, parseJsonBody } from "@/lib/guards";
import { screenCollaborator } from "@/lib/forensics/collaborator";
import { getProcessMap, setBoundedLru } from "@/lib/process-cache";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

const CollaboratorRequestSchema = z.object({
  query: z
    .string()
    .trim()
    .min(2, "Enter a researcher name, ORCID, or OpenAlex author ID.")
    .max(200),
});

const MAX_RATE_LIMIT_BUCKETS = 2_000;
const buckets = getProcessMap<string, { count: number; reset: number }>(
  "api:validate-collaborator:buckets",
);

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
  if (current.count >= 20) return false;
  current.count += 1;
  return true;
}

export async function POST(request: NextRequest) {
  if (!checkRateLimit(request)) {
    return NextResponse.json(
      { error: "Too many collaborator checks from this network. Try again shortly." },
      { status: 429 },
    );
  }
  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) {
    return NextResponse.json({ error: parsedBody.error }, { status: 400 });
  }
  const parsed = CollaboratorRequestSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid collaborator query." },
      { status: 400 },
    );
  }
  try {
    const comm = await community().catch(() => null);
    const report = await screenCollaborator(parsed.data.query, comm);
    return NextResponse.json(report);
  } catch (err: unknown) {
    const msg = getErrorMessage(err, "Collaborator screening failed.");
    const status = /Could not find/i.test(msg) ? 404 : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
