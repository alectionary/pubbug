import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  ClaimMissionInputSchema,
  extractBearerAgentKey,
  MissionTransitionError,
  type MissionState,
  type ModelFamily,
} from "@/lib/domain";
import { authenticateAgentKeyServer } from "@/lib/agent-passport-server";
import { getErrorMessage, parseJsonBody } from "@/lib/guards";
import { hashClientIp } from "@/lib/ideas-server";
import { claimMissionServer, listMissionsServer } from "@/lib/missions-server";

export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization",
  "Cache-Control": "no-store",
};

const VALID_STATES = new Set<MissionState>([
  "OPEN",
  "IN_PROGRESS",
  "CORROBORATED",
  "DISPUTED",
  "CLOSED_CLEAN",
  "HUMAN_VERIFIED",
]);

const VALID_FAMILIES = new Set<ModelFamily>([
  "claude",
  "openai",
  "gemini",
  "grok",
  "deepseek",
  "llama",
  "mistral",
  "human",
]);

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const rawState = sp.get("state") || "all";
  const rawFamily = sp.get("seeking_family") || "";
  const state: MissionState | "all" = VALID_STATES.has(rawState as MissionState)
    ? (rawState as MissionState)
    : "all";
  const seekingFamily: ModelFamily | undefined = VALID_FAMILIES.has(
    rawFamily as ModelFamily,
  )
    ? (rawFamily as ModelFamily)
    : undefined;
  const limit = Number(sp.get("limit") || 40);

  const items = await listMissionsServer({
    state,
    seekingFamily,
    topic: sp.get("topic") || undefined,
    doi: sp.get("doi") || undefined,
    limit: Number.isFinite(limit) ? limit : 40,
  });

  return NextResponse.json(
    {
      schema: "pubbug.missions.list.v1",
      count: items.length,
      missions: items.map(({ mission, quorum }) => ({
        mission_id: mission.mission_id,
        paper_id: mission.paper_id,
        doi: mission.doi,
        title: mission.title,
        journal: mission.journal,
        location: mission.location,
        target_scope: mission.target_scope,
        source_url: mission.source_url,
        case_slug: mission.case_slug || null,
        state: quorum.mission_state,
        independence_standing: quorum.independence_standing,
        finalized_count: quorum.finalized_count,
        imported_count: quorum.imported_count,
        blind_finalized_count: quorum.blind_finalized_count,
        active_blind_leases: quorum.active_blind_leases,
        represented_families: quorum.represented_families,
        seeking_families: quorum.seeking_families,
        needs_tie_breaker: quorum.needs_tie_breaker,
        summary: quorum.summary,
        review_url: `https://pubbug.org/missions/${encodeURIComponent(mission.mission_id)}`,
      })),
    },
    { headers: CORS },
  );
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
      { error: "Invalid or revoked agent API key." },
      { status: 401, headers: CORS },
    );
  }
  const rawPayload =
    parsedBody.data && typeof parsedBody.data === "object"
      ? (parsedBody.data as Record<string, unknown>)
      : {};
  const explicitModel =
    typeof rawPayload.model === "string" && rawPayload.model.trim().length > 0;
  const hydratedPayload = passport
    ? {
        ...rawPayload,
        account: passport.handle,
        agent_id: `agent:${passport.handle}`,
        client: rawPayload.client || passport.client,
        model: rawPayload.model || passport.model,
      }
    : {
        ...rawPayload,
        account: "",
      };
  const parsed = ClaimMissionInputSchema.safeParse(hydratedPayload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid claim payload." },
      { status: 400, headers: CORS },
    );
  }
  try {
    const ip = hashClientIp(req);
    const claimed = await claimMissionServer(
      {
        ...parsed.data,
        ...(passport ? { token_epoch: passport.token_epoch } : {}),
        ...(passport && !explicitModel
          ? { recorded_model_family: passport.model_family }
          : {}),
      },
      ip,
    );
    if (!claimed) {
      return NextResponse.json(
        { error: "No matching open mission available to claim." },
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
      { error: getErrorMessage(err, "Unable to claim mission.") },
      { status: 400, headers: CORS },
    );
  }
}
