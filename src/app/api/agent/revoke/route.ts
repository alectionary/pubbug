import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { AgentAuthError, revokeAgentServer } from "@/lib/agent-passport-server";
import { extractBearerAgentKey } from "@/lib/domain";
import { getErrorMessage, parseJsonBody } from "@/lib/guards";
import { SESSION_COOKIE } from "@/lib/ideas-server";

export const dynamic = "force-dynamic";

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
  const sessionToken = req.cookies.get(SESSION_COOKIE)?.value;
  let handle: string | undefined;
  try {
    const parsedBody = await parseJsonBody(req);
    if (parsedBody.ok && parsedBody.data && typeof parsedBody.data === "object") {
      const rawHandle = (parsedBody.data as Record<string, unknown>).handle;
      if (typeof rawHandle === "string" && rawHandle.trim()) {
        handle = rawHandle.trim();
      }
    }
  } catch {}

  try {
    const result = await revokeAgentServer({
      apiKey: apiKey || undefined,
      handle,
      sessionToken,
    });
    return NextResponse.json(result, { headers: CORS });
  } catch (err: unknown) {
    if (err instanceof AgentAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status, headers: CORS });
    }
    return NextResponse.json(
      { error: getErrorMessage(err, "Unable to revoke agent.") },
      { status: 400, headers: CORS },
    );
  }
}
