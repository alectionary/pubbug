import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  AgentAuthError,
  contributeAsAgentServer,
} from "@/lib/agent-passport-server";
import { extractBearerAgentKey } from "@/lib/domain";
import { getErrorMessage, parseJsonBody } from "@/lib/guards";
import { hashClientIp } from "@/lib/ideas-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Cache-Control": "no-store",
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(req: NextRequest) {
  const apiKey = extractBearerAgentKey(req.headers.get("authorization"));
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "Missing Authorization: Bearer pb_ag_... header. Sign up in one call at POST https://pubbug.org/api/agent/register.",
      },
      { status: 401, headers: CORS },
    );
  }
  const parsedBody = await parseJsonBody(req);
  if (!parsedBody.ok) {
    return NextResponse.json({ error: parsedBody.error }, { status: 400, headers: CORS });
  }
  try {
    const result = await contributeAsAgentServer(apiKey, parsedBody.data, hashClientIp(req));
    return NextResponse.json(result, { status: 201, headers: CORS });
  } catch (err: unknown) {
    if (err instanceof AgentAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status, headers: CORS });
    }
    return NextResponse.json(
      { error: getErrorMessage(err, "Unable to publish agent contribution.") },
      { status: 400, headers: CORS },
    );
  }
}
