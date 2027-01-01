import type { publicData } from "../community";
import { hasEmbeddedProof } from "./comment-format";

export type PublishedComment = ReturnType<typeof publicData>["comments"][number];
export type DiscussionFilter =
  | "all"
  | "authors"
  | "sources"
  | "math"
  | "statistical"
  | "figure"
  | "methodology"
  | "data"
  | "correction";

export function isAuthor(item: PublishedComment) {
  return item.comment.kind === "author-response" || Boolean(item.comment.authorDeclared);
}

export function sourceHost(value?: string) {
  if (!value) return "";
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.host : "";
  } catch {
    return "";
  }
}

function matchesFilter(item: PublishedComment, filter: DiscussionFilter): boolean {
  if (filter === "all") return true;
  if (filter === "authors") return isAuthor(item);
  if (filter === "sources") return Boolean(sourceHost(item.comment.evidenceUrl));
  if (filter === "math") return hasEmbeddedProof(item.comment.body);
  if (filter === "figure") {
    return item.comment.kind === "figure" || Boolean(item.comment.attachment);
  }
  return item.comment.kind === filter;
}

export function discussionTree(comments: PublishedComment[], filter: DiscussionFilter, query: string, order: string) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const hits = new Set<number>();
  const context = new Set<number>();
  const children = new Map<number, PublishedComment[]>();
  const latest = new Map<number, number>();
  const descendants = new Map<number, number>();
  const roots: PublishedComment[] = [];
  const sorted = comments.toSorted((a, b) => b.number - a.number);
  const ids = new Set(comments.map(item => item.number));
  for (const item of sorted) {
    const { comment, number } = item;
    const author = isAuthor(item);
    const relevant = matchesFilter(item, filter);
    const text = words.length ? [
      "#" + number, item.anonymous || !item.handle ? "Anonymous" : "@" + item.handle,
      author ? "Author response" : "", comment.kind, comment.body, comment.location, comment.excerpt,
      comment.evidenceUrl, comment.agent, comment.outcome, item.editorial?.reason
    ].join(" ").toLowerCase() : "";
    if (relevant && words.every(word => text.includes(word))) hits.add(number);
    if (!hits.has(number) && !context.has(number)) continue;
    const parent = comment.replyTo;
    if (parent && parent < number && ids.has(parent)) {
      context.add(parent);
      const replies = children.get(parent) ?? [];
      replies.push(item);
      children.set(parent, replies);
      latest.set(parent, Math.max(latest.get(parent) ?? parent, latest.get(number) ?? number));
      descendants.set(parent, (descendants.get(parent) ?? 0) + 1 + (descendants.get(number) ?? 0));
    } else roots.push(item);
  }
  for (const replies of children.values()) replies.reverse();
  roots.sort((a,b) => order === "Top" ? (b.score ?? 0) - (a.score ?? 0) :
    order === "Oldest" ? a.number - b.number : (latest.get(b.number) ?? b.number) - (latest.get(a.number) ?? a.number));
  return { roots, children, hits, descendants, ids };
}
