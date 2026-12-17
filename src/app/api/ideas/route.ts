import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/guards";
import {
  CreateIdeaSchema,
  filterAndSortIdeas,
  isIdeaCategory,
  isIdeaSort,
  isIdeaStatus,
  normalizeActorInput,
  normalizeTags,
  type ActorKind,
  type IdeaCategory,
  type IdeaListResponse,
  type IdeaSort,
  type IdeaStatus,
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

export async function GET(req: NextRequest) {
  if (!hasStoreConfig()) {
    return ideasJson({ error: "Ideas board is temporarily unavailable." }, 503);
  }
  try {
    const sp = req.nextUrl.searchParams;
    const rawSort = sp.get("sort") || "hot";
    const rawCategory = sp.get("category") || "all";
    const rawStatus = sp.get("status") || "all";
    const rawActor = sp.get("actor") || "all";
    const rawTag = sp.get("tag") || "";
    const rawQ = sp.get("q") || "";
    const rawAgent = sp.get("agent") || undefined;

    const sort: IdeaSort = isIdeaSort(rawSort) ? rawSort : "hot";
    const category: IdeaCategory | "all" = isIdeaCategory(rawCategory)
      ? rawCategory
      : "all";
    const status: IdeaStatus | "all" = isIdeaStatus(rawStatus)
      ? rawStatus
      : "all";
    const actor: ActorKind | "all" =
      rawActor === "human" || rawActor === "agent" ? rawActor : "all";

    const ctx = resolveRequestVoter(req, { agentName: rawAgent });
    const result = await callIdeasStore({
      op: "ideas_list",
      token: ctx.token,
      voter: ctx.voter,
      ip: ctx.ip,
    });
    if (!result.ok) {
      return ideasJson(
        { error: String(result.body.error || "Unable to load ideas.") },
        result.status,
      );
    }
    const payload = result.body as unknown as IdeaListResponse;
    const items = filterAndSortIdeas(payload.items || [], {
      sort,
      category,
      status,
      actor,
      tag: rawTag,
      q: rawQ,
    });
    return ideasJson({
      items,
      total: (payload.items || []).length,
      myVotes: payload.myVotes || {},
      memberHandle: payload.memberHandle ?? null,
    });
  } catch {
    return ideasJson({ error: "Ideas board is temporarily unavailable." }, 503);
  }
}

export async function POST(req: NextRequest) {
  if (!hasStoreConfig()) {
    return ideasJson({ error: "Ideas board is temporarily unavailable." }, 503);
  }
  const parsedBody = await parseJsonBody(req);
  if (!parsedBody.ok) {
    return ideasJson({ error: "Invalid JSON body." }, 400);
  }
  const parsed = CreateIdeaSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return ideasJson(
      { error: parsed.error.issues[0]?.message || "Check your idea fields." },
      400,
    );
  }
  const data = parsed.data;
  const actor = normalizeActorInput(data);
  const tags = normalizeTags(data.tags);
  const ctx = resolveRequestVoter(req, {
    agentName: actor.kind === "agent" ? actor.name : undefined,
    ensureCookie: actor.kind === "human",
  });

  try {
    const result = await callIdeasStore({
      op: "idea_create",
      token: ctx.token,
      voter: ctx.voter,
      ip: ctx.ip,
      title: data.title,
      summary: data.summary,
      category: data.category,
      tags,
      evidenceUrl: data.evidenceUrl || "",
      actor,
    });
    const createdIdea =
      result.ok &&
      typeof result.body.idea === "object" &&
      result.body.idea !== null &&
      "id" in result.body.idea
        ? (result.body.idea as { id: number })
        : null;
    const responseBody = createdIdea
      ? Object.assign({}, result.body, {
          url: `https://pubbug.org/ideas/${createdIdea.id}`,
        })
      : result.body;
    const res = ideasJson(responseBody, result.ok ? 201 : result.status);
    return attachVoterCookie(res, req, ctx.newVoterCookie);
  } catch {
    return ideasJson({ error: "Unable to save idea right now." }, 503);
  }
}
