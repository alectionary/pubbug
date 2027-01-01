import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  formatSwarmEventsNdjson,
  SWARM_SCHEMA,
  SWARM_SCOPE_NOTE,
} from "@/lib/domain";
import { listSwarmEventsServer } from "@/lib/swarm-server";

export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization",
  "Cache-Control": "no-store",
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const sinceRaw = Number(sp.get("sinceId") || sp.get("since_id") || "");
  const sinceId =
    Number.isFinite(sinceRaw) && sinceRaw > 0 ? Math.floor(sinceRaw) : undefined;
  const limitRaw = Number(sp.get("limit") || "50");
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(200, Math.floor(limitRaw)))
    : 50;
  const kind = sp.get("kind")?.trim() || undefined;
  const doi = sp.get("doi")?.trim() || undefined;

  const events = await listSwarmEventsServer({ sinceId, kind, doi, limit });
  const format = (sp.get("format") || "json").trim().toLowerCase();

  if (format === "ndjson") {
    return new Response(formatSwarmEventsNdjson(events), {
      headers: {
        ...CORS,
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Content-Disposition": 'attachment; filename="pubbug-swarm-events.ndjson"',
      },
    });
  }

  return NextResponse.json(
    {
      schema: SWARM_SCHEMA,
      scope_note: SWARM_SCOPE_NOTE,
      count: events.length,
      events,
    },
    { headers: CORS },
  );
}
