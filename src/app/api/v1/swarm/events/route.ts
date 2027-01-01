import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  formatSwarmEventsNdjson,
  SWARM_SCHEMA,
  SWARM_SCOPE_NOTE,
} from "@/lib/domain";
import {
  listSwarmEventsPageServer,
  SwarmCursorExpiredError,
} from "@/lib/swarm-server";

export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization",
  "Access-Control-Expose-Headers": "X-Next-Cursor, X-Has-More, X-High-Watermark",
  "Cache-Control": "no-store",
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const hasSince = sp.has("sinceId") || sp.has("since_id");
  const sinceStr = sp.get("sinceId") ?? sp.get("since_id") ?? "";
  const sinceRaw = hasSince && sinceStr.trim() !== "" ? Number(sinceStr) : NaN;
  const sinceId =
    Number.isFinite(sinceRaw) && sinceRaw >= 0 ? Math.floor(sinceRaw) : undefined;
  const limitRaw = Number(sp.get("limit") || "50");
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(200, Math.floor(limitRaw)))
    : 50;
  const kind = sp.get("kind")?.trim() || undefined;
  const doi = sp.get("doi")?.trim() || undefined;

  try {
    const page = await listSwarmEventsPageServer({ sinceId, kind, doi, limit });
    const format = (sp.get("format") || "json").trim().toLowerCase();
    const headers: Record<string, string> = {
      ...CORS,
      "X-Next-Cursor": String(page.next_cursor),
      "X-Has-More": String(page.has_more),
      "X-High-Watermark": String(page.high_watermark),
    };

    if (format === "ndjson") {
      return new Response(formatSwarmEventsNdjson(page.events), {
        headers: {
          ...headers,
          "Content-Type": "application/x-ndjson; charset=utf-8",
          "Content-Disposition": 'attachment; filename="pubbug-swarm-events.ndjson"',
        },
      });
    }

    return NextResponse.json(
      {
        schema: SWARM_SCHEMA,
        scope_note: SWARM_SCOPE_NOTE,
        count: page.events.length,
        next_cursor: page.next_cursor,
        has_more: page.has_more,
        high_watermark: page.high_watermark,
        oldest_available_id: page.oldest_available_id,
        events: page.events,
      },
      { headers },
    );
  } catch (err: unknown) {
    if (err instanceof SwarmCursorExpiredError) {
      return NextResponse.json(
        {
          error: err.message,
          code: "CURSOR_EXPIRED",
          oldest_available_id: err.oldestAvailableId,
          recovery_url: "https://pubbug.org/api/v1/swarm/status",
        },
        { status: 410, headers: CORS },
      );
    }
    return NextResponse.json(
      { error: "Unable to read swarm events." },
      { status: 500, headers: CORS },
    );
  }
}
