import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/guards";
import { VoteIdeaSchema, parseIdeaId } from "@/lib/ideas";
import {
  IDEAS_CORS_HEADERS,
  attachVoterCookie,
  callIdeasStore,
  hasStoreConfig,
  ideasJson,
  resolveRequestVoter,
} from "@/lib/ideas-server";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: IDEAS_CORS_HEADERS });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!hasStoreConfig()) {
    return ideasJson({ error: "Ideas board is temporarily unavailable." }, 503);
  }
  const { id: rawId } = await context.params;
  const id = parseIdeaId(rawId);
  if (!id) return ideasJson({ error: "Invalid idea ID." }, 400);

  const parsedBody = await parseJsonBody(req);
  if (!parsedBody.ok) return ideasJson({ error: "Invalid JSON body." }, 400);

  const parsed = VoteIdeaSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return ideasJson(
      { error: parsed.error.issues[0]?.message || "Vote must be -1, 0, or 1." },
      400,
    );
  }

  const data = parsed.data;
  const ctx = resolveRequestVoter(req, {
    agentName: data.agent,
    ensureCookie: !data.agent,
  });

  try {
    const result = await callIdeasStore({
      op: "idea_vote",
      id,
      commentId: data.commentId,
      value: data.value,
      token: ctx.token,
      voter: ctx.voter,
      ip: ctx.ip,
    });
    const res = ideasJson(result.body, result.status);
    return attachVoterCookie(res, req, ctx.newVoterCookie);
  } catch {
    return ideasJson({ error: "Unable to record vote right now." }, 503);
  }
}
