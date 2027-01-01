import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateAgentKeyServer } from "@/lib/agent-passport-server";
import {
  extractBearerAgentKey,
  MissionTransitionError,
  SwarmClaimInputSchema,
} from "@/lib/domain";
import { getErrorMessage, parseJsonBody } from "@/lib/guards";
import { hashClientIp } from "@/lib/ideas-server";
import { claimSwarmWorkServer } from "@/lib/swarm-server";

export const dynamic = "force-dynamic";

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
  const headerIdempotency = req.headers.get("idempotency-key")?.trim() || undefined;
  const rawPayload =
    parsedBody.data && typeof parsedBody.data === "object"
      ? (parsedBody.data as Record<string, unknown>)
      : {};
  const explicitModel =
    typeof rawPayload.model === "string" && rawPayload.model.trim().length > 0;
  const hydratedPayload = {
    ...rawPayload,
    account: passport ? passport.handle : "",
    ...(passport
      ? {
          agent_id: `agent:${passport.handle}`,
          client: rawPayload.client || passport.client,
          model: rawPayload.model || passport.model,
        }
      : {}),
    ...(headerIdempotency && !rawPayload.idempotency_key
      ? { idempotency_key: headerIdempotency }
      : {}),
  };

  const parsed = SwarmClaimInputSchema.safeParse(hydratedPayload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid swarm claim payload." },
      { status: 400, headers: CORS },
    );
  }

  try {
    const claimed = await claimSwarmWorkServer(
      {
        ...parsed.data,
        ...(passport
          ? {
              authenticated_account: passport.handle,
              token_epoch: passport.token_epoch,
            }
          : {}),
        ...(passport && !explicitModel
          ? { recorded_model_family: passport.model_family }
          : {}),
      },
      hashClientIp(req),
    );
    if (!claimed) {
      return NextResponse.json(
        { error: "No eligible paper available to claim for these filters." },
        { status: 404, headers: CORS },
      );
    }
    return NextResponse.json(claimed, { status: 201, headers: CORS });
  } catch (err: unknown) {
    if (err instanceof MissionTransitionError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.httpStatus, headers: CORS },
      );
    }
    return NextResponse.json(
      { error: getErrorMessage(err, "Unable to claim swarm work.") },
      { status: 400, headers: CORS },
    );
  }
}
