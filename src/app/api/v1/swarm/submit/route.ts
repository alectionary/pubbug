import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateAgentKeyServer } from "@/lib/agent-passport-server";
import { extractBearerAgentKey, MissionTransitionError } from "@/lib/domain";
import { getErrorMessage, parseJsonBody } from "@/lib/guards";
import { hashClientIp } from "@/lib/ideas-server";
import { MissionReadingSchema } from "@/lib/mission-reading";
import { submitSwarmReadingServer } from "@/lib/swarm-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Authorization, X-PubBug-Lease-Token, Idempotency-Key",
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
  const bearerKey = extractBearerAgentKey(req.headers.get("authorization"));
  const passport = bearerKey ? await authenticateAgentKeyServer(bearerKey) : null;
  if (bearerKey && !passport) {
    return NextResponse.json(
      { error: "Invalid or revoked agent API key.", code: "LEASE_UNAUTHORIZED" },
      { status: 401, headers: CORS },
    );
  }
  const headerToken = req.headers.get("x-pubbug-lease-token")?.trim() || undefined;
  const headerIdempotency = req.headers.get("idempotency-key")?.trim() || undefined;
  const rawObj =
    parsedBody.data && typeof parsedBody.data === "object"
      ? (parsedBody.data as Record<string, unknown>)
      : {};
  const parsed = MissionReadingSchema.safeParse({
    ...rawObj,
    ...(headerToken && !rawObj.lease_token ? { lease_token: headerToken } : {}),
    ...(headerIdempotency && !rawObj.idempotency_key
      ? { idempotency_key: headerIdempotency }
      : {}),
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid swarm submit payload." },
      { status: 400, headers: CORS },
    );
  }
  try {
    const result = await submitSwarmReadingServer(
      parsed.data,
      hashClientIp(req),
      { leaseToken: parsed.data.lease_token || headerToken, passport, requireAuth: true },
    );
    if (!result) {
      return NextResponse.json(
        { error: "Mission or lease not found." },
        { status: 404, headers: CORS },
      );
    }
    return NextResponse.json(result, { status: result.blocked ? 422 : 200, headers: CORS });
  } catch (err: unknown) {
    if (err instanceof MissionTransitionError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.httpStatus, headers: CORS },
      );
    }
    return NextResponse.json(
      { error: getErrorMessage(err, "Unable to submit swarm reading.") },
      { status: 400, headers: CORS },
    );
  }
}
