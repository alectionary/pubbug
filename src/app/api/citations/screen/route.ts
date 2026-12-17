import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { runCitationIntegrityGate } from "@/lib/domain";
import { parseJsonBody } from "@/lib/guards";
import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
  "Cache-Control": "no-store",
};

const CitationScreenSchema = z.object({
  identifiers: z.array(z.string().max(200)).max(100).optional(),
  text: z.string().max(120000).optional(),
  live: z.boolean().optional(),
});

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("ids") || req.nextUrl.searchParams.get("doi") || "";
  const ids = raw
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 100);
  if (ids.length === 0) {
    return NextResponse.json(
      { error: "Provide ?ids=10.1055/a-2870-7457,... or POST { identifiers, text }." },
      { status: 400, headers: CORS },
    );
  }
  const live = req.nextUrl.searchParams.get("live") === "1";
  const comm = await community().catch(() => null);
  const report = await runCitationIntegrityGate({
    identifiers: ids,
    cases: unifiedCases(comm),
    comm,
    live,
  });
  return NextResponse.json(report, { headers: CORS });
}

export async function POST(req: NextRequest) {
  const parsedBody = await parseJsonBody(req);
  if (!parsedBody.ok) {
    return NextResponse.json({ error: parsedBody.error }, { status: 400, headers: CORS });
  }
  const parsed = CitationScreenSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid citation screen payload." },
      { status: 400, headers: CORS },
    );
  }
  if (
    (!parsed.data.identifiers || parsed.data.identifiers.length === 0) &&
    (!parsed.data.text || !parsed.data.text.trim())
  ) {
    return NextResponse.json(
      { error: "Provide identifiers[] and/or text containing citations." },
      { status: 400, headers: CORS },
    );
  }
  const comm = await community().catch(() => null);
  const report = await runCitationIntegrityGate({
    identifiers: parsed.data.identifiers,
    text: parsed.data.text,
    cases: unifiedCases(comm),
    comm,
    live: parsed.data.live,
  });
  return NextResponse.json(report, { headers: CORS });
}
