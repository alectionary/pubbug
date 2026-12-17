import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/guards";
import {
  CreateIdeaCommentSchema,
  normalizeActorInput,
  parseIdeaId,
} from "@/lib/ideas";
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

  const parsed = CreateIdeaCommentSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return ideasJson(
      { error: parsed.error.issues[0]?.message || "Check your comment." },
      400,
    );
  }

  const data = parsed.data;
  const actor = normalizeActorInput(data);
  const ctx = resolveRequestVoter(req, {
    agentName: actor.kind === "agent" ? actor.name : undefined,
    ensureCookie: actor.kind === "human",
  });

  try {
    const result = await callIdeasStore({
      op: "idea_comment",
      id,
      parentId: data.parentId ?? null,
      body: data.body,
      actor,
      token: ctx.token,
      voter: ctx.voter,
      ip: ctx.ip,
    });
    const createdComment =
      result.ok &&
      typeof result.body.comment === "object" &&
      result.body.comment !== null &&
      "id" in result.body.comment
        ? (result.body.comment as { id: number })
        : null;
    const responseBody = createdComment
      ? Object.assign({}, result.body, {
          url: `https://pubbug.org/ideas/${id}#comment-${createdComment.id}`,
        })
      : result.body;
    const res = ideasJson(responseBody, result.ok ? 201 : result.status);
    return attachVoterCookie(res, req, ctx.newVoterCookie);
  } catch {
    return ideasJson({ error: "Unable to post comment right now." }, 503);
  }
}
