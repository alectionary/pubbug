import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/guards";
import { UpdateIdeaStatusSchema, parseIdeaId } from "@/lib/ideas";
import {
  IDEAS_CORS_HEADERS,
  callIdeasStore,
  hasStoreConfig,
  ideasJson,
  isAdminRequest,
  resolveRequestVoter,
} from "@/lib/ideas-server";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: IDEAS_CORS_HEADERS });
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!hasStoreConfig()) {
    return ideasJson({ error: "Ideas board is temporarily unavailable." }, 503);
  }
  const { id: rawId } = await context.params;
  const id = parseIdeaId(rawId);
  if (!id) return ideasJson({ error: "Invalid idea ID." }, 400);

  const rawAgent = req.nextUrl.searchParams.get("agent") || undefined;
  const ctx = resolveRequestVoter(req, { agentName: rawAgent });
  try {
    const result = await callIdeasStore({
      op: "idea_get",
      id,
      token: ctx.token,
      voter: ctx.voter,
      ip: ctx.ip,
    });
    return ideasJson(result.body, result.status);
  } catch {
    return ideasJson({ error: "Unable to load idea right now." }, 503);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!hasStoreConfig()) {
    return ideasJson({ error: "Ideas board is temporarily unavailable." }, 503);
  }
  if (!isAdminRequest(req)) {
    return ideasJson({ error: "Unauthorized." }, 403);
  }
  const { id: rawId } = await context.params;
  const id = parseIdeaId(rawId);
  if (!id) return ideasJson({ error: "Invalid idea ID." }, 400);

  const parsedBody = await parseJsonBody(req);
  if (!parsedBody.ok) return ideasJson({ error: "Invalid JSON body." }, 400);

  const parsed = UpdateIdeaStatusSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return ideasJson(
      { error: parsed.error.issues[0]?.message || "Invalid status." },
      400,
    );
  }

  try {
    const result = await callIdeasStore({
      op: "idea_status",
      id,
      status: parsed.data.status,
      admin: true,
    });
    return ideasJson(result.body, result.status);
  } catch {
    return ideasJson({ error: "Unable to update status right now." }, 503);
  }
}
