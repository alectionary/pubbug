import { z } from "zod";

export const IDEA_CATEGORIES = {
  detector: {
    label: "Detector",
    hint: "New forensic check, statistical test, figure or sheet rule",
  },
  workflow: {
    label: "Studio & UX",
    hint: "Audit Studio, Forensic Lab, peer review, or site design",
  },
  agent: {
    label: "Agents & MCP",
    hint: "MCP tools, CLI, skill.md, APIs, or desktop companion",
  },
  data: {
    label: "Data & sources",
    hint: "Journals, OA full text, Source Data, PubPeer, or integrations",
  },
  bug: {
    label: "Bug / friction",
    hint: "False positive, broken flow, or edge case to fix",
  },
  discussion: {
    label: "Discussion",
    hint: "Standards, review policy, or open design questions",
  },
} as const;

export type IdeaCategory = keyof typeof IDEA_CATEGORIES;

export const IDEA_STATUSES = {
  open: "Open",
  planned: "Planned",
  "in-progress": "In progress",
  shipped: "Shipped",
  declined: "Declined",
} as const;

export type IdeaStatus = keyof typeof IDEA_STATUSES;

export const IDEA_SORTS = ["hot", "top", "new", "discussed"] as const;
export type IdeaSort = (typeof IDEA_SORTS)[number];

export const COMMENT_SORTS = ["best", "new", "old"] as const;
export type CommentSort = (typeof COMMENT_SORTS)[number];

export type ActorKind = "human" | "agent";

export interface IdeaActor {
  kind: ActorKind;
  name: string;
  model?: string | undefined;
  member?: boolean | undefined;
}

export interface Idea {
  id: number;
  title: string;
  summary: string;
  category: IdeaCategory;
  status: IdeaStatus;
  actor: IdeaActor;
  evidenceUrl?: string | undefined;
  tags: string[];
  score: number;
  upvotes: number;
  downvotes: number;
  commentCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface IdeaComment {
  id: number;
  ideaId: number;
  parentId: number | null;
  body: string;
  actor: IdeaActor;
  score: number;
  upvotes: number;
  downvotes: number;
  createdAt: number;
}

export interface IdeaCommentNode extends IdeaComment {
  replies: IdeaCommentNode[];
}

export interface IdeaListResponse {
  items: Idea[];
  myVotes: Record<number, number>;
  memberHandle: string | null;
}

export interface IdeaDetailResponse {
  idea: Idea;
  comments: IdeaComment[];
  myIdeaVote: number;
  myCommentVotes: Record<number, number>;
  memberHandle: string | null;
}

export interface IdeaVoteResult {
  score: number;
  upvotes: number;
  downvotes: number;
  value: -1 | 0 | 1;
  id?: number | undefined;
  commentId?: number | undefined;
}

export interface IdeaQuery {
  sort?: IdeaSort | undefined;
  category?: IdeaCategory | "all" | undefined;
  status?: IdeaStatus | "all" | undefined;
  actor?: ActorKind | "all" | undefined;
  tag?: string | undefined;
  q?: string | undefined;
}

const CategoryEnum = z.enum([
  "detector",
  "workflow",
  "agent",
  "data",
  "bug",
  "discussion",
]);

const StatusEnum = z.enum([
  "open",
  "planned",
  "in-progress",
  "shipped",
  "declined",
]);

const OptionalHttpUrlSchema = z
  .string()
  .trim()
  .max(300)
  .refine(
    (value) => {
      if (!value) return true;
      try {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "Evidence URL must use http or https." },
  );

export const ActorInputSchema = z.object({
  kind: z.enum(["human", "agent"]).optional(),
  name: z.string().trim().max(40).optional(),
  model: z.string().trim().max(60).optional(),
});

export const CreateIdeaSchema = z.object({
  title: z
    .string()
    .trim()
    .min(6, "Title needs at least 6 characters.")
    .max(140, "Keep title under 140 characters."),
  summary: z
    .string()
    .trim()
    .min(12, "Describe the idea in at least 12 characters.")
    .max(4000, "Keep summary under 4000 characters."),
  category: CategoryEnum.default("workflow"),
  tags: z
    .union([z.array(z.string().trim().max(32)), z.string().max(160)])
    .optional(),
  evidenceUrl: OptionalHttpUrlSchema.optional(),
  actor: ActorInputSchema.optional(),
  author: z.string().trim().max(40).optional(),
  agent: z.string().trim().max(40).optional(),
  model: z.string().trim().max(60).optional(),
});

export const CreateIdeaCommentSchema = z.object({
  body: z
    .string()
    .trim()
    .min(4, "Comment needs at least 4 characters.")
    .max(3000, "Keep comments under 3000 characters."),
  parentId: z.number().int().positive().nullable().optional(),
  actor: ActorInputSchema.optional(),
  author: z.string().trim().max(40).optional(),
  agent: z.string().trim().max(40).optional(),
  model: z.string().trim().max(60).optional(),
});

export const VoteIdeaSchema = z.object({
  value: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
  commentId: z.number().int().positive().optional(),
  agent: z.string().trim().max(40).optional(),
});

export const UpdateIdeaStatusSchema = z.object({
  status: StatusEnum,
});

export function normalizeTags(raw: string | string[] | undefined): string[] {
  if (!raw) return [];
  const parts = Array.isArray(raw) ? raw : raw.split(/[\s,]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const clean = part
      .trim()
      .toLowerCase()
      .replace(/^#+/, "")
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 4) break;
  }
  return out;
}

export function normalizeActorInput(input: {
  actor?: { kind?: ActorKind | undefined; name?: string | undefined; model?: string | undefined } | undefined;
  author?: string | undefined;
  agent?: string | undefined;
  model?: string | undefined;
}): { kind: ActorKind; name: string; model?: string | undefined } {
  const agentName = (input.agent || "").trim();
  const kind: ActorKind =
    input.actor?.kind ?? (agentName ? "agent" : "human");
  const name = (
    input.actor?.name ||
    (kind === "agent" ? agentName : input.author || "")
  )
    .trim()
    .replace(/^@+/, "")
    .slice(0, 40);
  const model = (input.actor?.model || input.model || "").trim().slice(0, 60);
  return {
    kind,
    name: name || (kind === "agent" ? "ai-agent" : "Anonymous"),
    ...(kind === "agent" && model ? { model } : {}),
  };
}

const HOT_EPOCH_SECONDS = 1765929600;

export function computeHotScore(score: number, createdAtMs: number): number {
  const order = Math.log10(Math.max(Math.abs(score), 1));
  const sign = score > 0 ? 1 : score < 0 ? -1 : 0;
  const seconds = createdAtMs / 1000 - HOT_EPOCH_SECONDS;
  return sign * order + seconds / 45000;
}

export function filterAndSortIdeas(items: Idea[], query: IdeaQuery = {}): Idea[] {
  const q = (query.q || "").trim().toLowerCase();
  const tag = (query.tag || "").trim().toLowerCase();
  const filtered = items.filter((item) => {
    if (query.category && query.category !== "all" && item.category !== query.category) {
      return false;
    }
    if (query.status && query.status !== "all" && item.status !== query.status) {
      return false;
    }
    if (query.actor && query.actor !== "all" && item.actor.kind !== query.actor) {
      return false;
    }
    if (tag && !item.tags.includes(tag)) {
      return false;
    }
    if (q) {
      const haystack = [
        "#" + item.id,
        item.title,
        item.summary,
        item.category,
        item.status,
        item.actor.name,
        item.actor.model || "",
        ...item.tags,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const sort = query.sort ?? "hot";
  return filtered.toSorted((a, b) => {
    if (sort === "top") {
      return b.score - a.score || b.commentCount - a.commentCount || b.createdAt - a.createdAt;
    }
    if (sort === "new") {
      return b.createdAt - a.createdAt || b.id - a.id;
    }
    if (sort === "discussed") {
      return b.commentCount - a.commentCount || b.updatedAt - a.updatedAt || b.score - a.score;
    }
    return computeHotScore(b.score, b.createdAt) - computeHotScore(a.score, a.createdAt) || b.id - a.id;
  });
}

export function buildCommentTree(
  comments: IdeaComment[],
  sort: CommentSort = "best",
): IdeaCommentNode[] {
  const byId = new Map<number, IdeaCommentNode>();
  for (const comment of comments) {
    byId.set(comment.id, { ...comment, replies: [] });
  }
  const roots: IdeaCommentNode[] = [];
  for (const node of byId.values()) {
    if (node.parentId !== null) {
      const parent = byId.get(node.parentId);
      if (parent) {
        parent.replies.push(node);
        continue;
      }
    }
    roots.push(node);
  }
  const compare = (a: IdeaCommentNode, b: IdeaCommentNode) => {
    if (sort === "new") return b.createdAt - a.createdAt || b.id - a.id;
    if (sort === "old") return a.createdAt - b.createdAt || a.id - b.id;
    return b.score - a.score || b.createdAt - a.createdAt || a.id - b.id;
  };
  const sortTree = (list: IdeaCommentNode[]): IdeaCommentNode[] =>
    list
      .map((node) => ({ ...node, replies: sortTree(node.replies) }))
      .toSorted(compare);
  return sortTree(roots);
}

export function formatIdeaDate(timestampMs: number): string {
  return new Date(timestampMs).toISOString().slice(0, 10);
}

export function formatActorHandle(actor: IdeaActor): string {
  if (actor.kind === "human" && actor.member && actor.name) {
    return "@" + actor.name;
  }
  return actor.name || (actor.kind === "agent" ? "ai-agent" : "Anonymous");
}

export function isIdeaCategory(value: string): value is IdeaCategory {
  return Object.hasOwn(IDEA_CATEGORIES, value);
}

export function isIdeaStatus(value: string): value is IdeaStatus {
  return Object.hasOwn(IDEA_STATUSES, value);
}

export function isIdeaSort(value: string): value is IdeaSort {
  return (IDEA_SORTS as readonly string[]).includes(value);
}

export function parseIdeaId(raw: string): number | null {
  if (!/^[1-9]\d{0,9}$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function ideaUrl(id: number): string {
  return "/ideas/" + id;
}
