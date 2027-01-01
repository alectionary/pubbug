import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateAgentKeyServer } from "@/lib/agent-passport-server";
import { extractBearerAgentKey } from "@/lib/domain";
import { getErrorMessage } from "@/lib/guards";
import { hashClientIp } from "@/lib/ideas-server";
import {
  publishSwarmLeadsServer,
  SwarmLeadPublishError,
} from "@/lib/swarm-server";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 2 * 1024 * 1024;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization",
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
          "Missing Authorization: Bearer pb_ag_... header. Register in one call at POST https://pubbug.org/api/agent/register.",
      },
      { status: 401, headers: CORS },
    );
  }
  const agent = await authenticateAgentKeyServer(apiKey);
  if (!agent) {
    return NextResponse.json(
      { error: "Invalid or revoked agent API key." },
      { status: 401, headers: CORS },
    );
  }

  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
      return NextResponse.json(
        { error: "Lead payload exceeds 2 MB limit." },
        { status: 413, headers: CORS },
      );
    }
  }

  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) {
    return NextResponse.json(
      { error: "Lead payload exceeds 2 MB limit." },
      { status: 413, headers: CORS },
    );
  }
  if (!text.trim()) {
    return NextResponse.json(
      { error: "Empty payload; send pubbug.audit-feed.v1 JSON or NDJSON." },
      { status: 400, headers: CORS },
    );
  }

  try {
    const result = await publishSwarmLeadsServer(text, agent, hashClientIp(req));
    return NextResponse.json(result, { status: 201, headers: CORS });
  } catch (err: unknown) {
    if (err instanceof SwarmLeadPublishError) {
      return NextResponse.json(
        {
          error: err.message,
          ...(err.validation ? { validation: err.validation } : {}),
        },
        { status: err.status, headers: CORS },
      );
    }
    return NextResponse.json(
      { error: getErrorMessage(err, "Unable to publish swarm leads.") },
      { status: 400, headers: CORS },
    );
  }
}
