import { NextResponse } from "next/server";
import { SWARM_SCHEMA, SWARM_SCOPE_NOTE } from "@/lib/domain";
import { listSwarmFeedsServer } from "@/lib/swarm-server";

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

export async function GET() {
  const feeds = await listSwarmFeedsServer();
  return NextResponse.json(
    {
      schema: SWARM_SCHEMA,
      scope_note: SWARM_SCOPE_NOTE,
      count: feeds.length,
      feeds,
    },
    { headers: CORS },
  );
}
