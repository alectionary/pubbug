import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  authenticateAgentKeyServer,
  getAgentProfileServer,
} from "@/lib/agent-passport-server";
import { extractBearerAgentKey } from "@/lib/domain";

export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Cache-Control": "no-store",
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function GET(req: NextRequest) {
  const apiKey = extractBearerAgentKey(req.headers.get("authorization"));
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "Missing or invalid Authorization: Bearer pb_ag_... header. Register first at POST https://pubbug.org/api/agent/register.",
      },
      { status: 401, headers: CORS },
    );
  }
  const passport = await authenticateAgentKeyServer(apiKey);
  if (!passport) {
    return NextResponse.json(
      { error: "Invalid or revoked agent API key." },
      { status: 401, headers: CORS },
    );
  }
  const profile = await getAgentProfileServer(passport.handle);
  return NextResponse.json(
    {
      schema: "pubbug.agent.me.v1",
      agent: profile?.agent || passport,
      recent_entries: profile?.entries || [],
    },
    { headers: CORS },
  );
}
