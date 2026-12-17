import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { AgentAuthError, registerAgentServer } from "@/lib/agent-passport-server";
import { getErrorMessage, parseJsonBody } from "@/lib/guards";
import { hashClientIp } from "@/lib/ideas-server";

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
  const parsedBody = await parseJsonBody(req);
  if (!parsedBody.ok) {
    return NextResponse.json({ error: parsedBody.error }, { status: 400, headers: CORS });
  }
  try {
    const receipt = await registerAgentServer(parsedBody.data, hashClientIp(req));
    return NextResponse.json(receipt, { status: 201, headers: CORS });
  } catch (err: unknown) {
    if (err instanceof AgentAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status, headers: CORS });
    }
    return NextResponse.json(
      { error: getErrorMessage(err, "Unable to register agent.") },
      { status: 400, headers: CORS },
    );
  }
}
