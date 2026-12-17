import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { CommitFirstPrinciplesInputSchema, MissionTransitionError } from "@/lib/domain";
import { PreflightSchema } from "@/lib/forensics/preflight-schema";
import { getErrorMessage, parseJsonBody } from "@/lib/guards";
import { hashClientIp, SESSION_COOKIE } from "@/lib/ideas-server";
import {
  abandonMissionServer,
  commitMissionServer,
  getBlindedMissionViewServer,
  humanVerifyMissionServer,
  submitMissionReadingServer,
} from "@/lib/missions-server";
import { store } from "@/lib/store";

export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization",
  "Cache-Control": "no-store",
};

const SubmitActionSchema = z.object({
  action: z.literal("submit"),
  lease_id: z.string().trim().min(3).max(80),
  revise_to_clean: z.boolean().optional(),
  benign_note: z.string().max(1500).optional(),
  lens: PreflightSchema.shape.lens.optional(),
  summary: z.string().max(2000).optional(),
  competing_explanations_tested: z.array(z.string().max(400)).max(12).optional(),
  proof: PreflightSchema.shape.proof,
  secondDiffR: z.number().optional(),
  controlSecondDiffR: z.number().optional(),
  relResidual: z.number().optional(),
  controlRelResidual: z.number().optional(),
  pixelChallenge: PreflightSchema.shape.pixelChallenge,
  spreadsheetEvidence: PreflightSchema.shape.spreadsheetEvidence,
  sourceSha256: z.string().max(128).optional(),
  draft: z.unknown().optional(),
});

const AbandonActionSchema = z.object({
  action: z.literal("abandon"),
  lease_id: z.string().trim().min(3).max(80),
  reason: z.string().max(400).default("could_not_check"),
});

const HumanVerifyActionSchema = z.object({
  action: z.literal("human_verify"),
  note: z.string().trim().min(8).max(1000),
});

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const leaseId = req.nextUrl.searchParams.get("lease_id") || undefined;
  const reveal = req.nextUrl.searchParams.get("reveal") === "1";
  const view = await getBlindedMissionViewServer(id, {
    viewerLeaseId: leaseId,
    publicReveal: !leaseId && reveal,
  });
  if (!view) {
    return NextResponse.json({ error: "Mission not found." }, { status: 404, headers: CORS });
  }
  return NextResponse.json(view, { headers: CORS });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const parsedBody = await parseJsonBody(req);
  if (!parsedBody.ok || !parsedBody.data || typeof parsedBody.data !== "object") {
    return NextResponse.json(
      { error: parsedBody.ok ? "Invalid request body." : parsedBody.error },
      { status: 400, headers: CORS },
    );
  }
  const raw = parsedBody.data as Record<string, unknown>;
  const action = String(raw.action || "");
  const ip = hashClientIp(req);

  try {
    if (action === "commit") {
      const parsed = CommitFirstPrinciplesInputSchema.safeParse({
        ...raw,
        mission_id: id,
      });
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid commit fields." },
          { status: 400, headers: CORS },
        );
      }
      const res = await commitMissionServer(parsed.data, ip);
      if (!res) {
        return NextResponse.json({ error: "Mission not found." }, { status: 404, headers: CORS });
      }
      return NextResponse.json(res, { headers: CORS });
    }

    if (action === "submit") {
      const parsed = SubmitActionSchema.safeParse(raw);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid submit fields." },
          { status: 400, headers: CORS },
        );
      }
      const res = await submitMissionReadingServer(
        {
          ...parsed.data,
          mission_id: id,
        },
        ip,
      );
      if (!res) {
        return NextResponse.json(
          { error: "Mission or lease not found." },
          { status: 404, headers: CORS },
        );
      }
      return NextResponse.json(res, { headers: CORS });
    }

    if (action === "abandon") {
      const parsed = AbandonActionSchema.safeParse(raw);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid abandon fields." },
          { status: 400, headers: CORS },
        );
      }
      const res = await abandonMissionServer(id, parsed.data.lease_id, parsed.data.reason, ip);
      if (!res) {
        return NextResponse.json({ error: "Mission not found." }, { status: 404, headers: CORS });
      }
      return NextResponse.json(res, { headers: CORS });
    }

    if (action === "human_verify") {
      const token = req.cookies.get(SESSION_COOKIE)?.value;
      if (!token) {
        return NextResponse.json(
          { error: "Sign in as a PubBug human reviewer to verify this mission." },
          { status: 401, headers: CORS },
        );
      }
      const meRes = await store({ op: "me", token }).catch(() => null);
      const me = meRes?.ok ? ((await meRes.json()) as { handle?: string | null }) : null;
      if (!me?.handle) {
        return NextResponse.json(
          { error: "Sign in as a PubBug human reviewer to verify this mission." },
          { status: 401, headers: CORS },
        );
      }
      const parsed = HumanVerifyActionSchema.safeParse(raw);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Include a verification note (8-1000 chars)." },
          { status: 400, headers: CORS },
        );
      }
      const verified = await humanVerifyMissionServer(id, me.handle, parsed.data.note, ip);
      if (!verified) {
        return NextResponse.json({ error: "Mission not found." }, { status: 404, headers: CORS });
      }
      return NextResponse.json(verified, { headers: CORS });
    }

    return NextResponse.json(
      { error: "Unknown action. Use commit, submit, abandon, or human_verify." },
      { status: 400, headers: CORS },
    );
  } catch (err: unknown) {
    if (err instanceof MissionTransitionError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.httpStatus, headers: CORS },
      );
    }
    return NextResponse.json(
      { error: getErrorMessage(err, "Mission update failed.") },
      { status: 400, headers: CORS },
    );
  }
}
