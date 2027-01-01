import type { AgentMeta, CommentData } from "../community";
import { stripEmbeddedProofMarkers } from "./comment-format";
import { isAuthor, type PublishedComment as Post } from "./discussion";

type Disclosure = {
  agentMeta?: AgentMeta | undefined;
  agent?: string | undefined;
  draft?: { agent?: string | undefined } | undefined;
  comment?: Partial<Pick<CommentData, "agent" | "outcome" | "positions">> | undefined;
};

export function conversationKind(entry: Disclosure) {
  if (entry.agentMeta) return "agent";
  if ((entry.comment?.agent || entry.draft?.agent || entry.agent)?.trim()) return "assisted";
  if (!entry.comment || entry.comment.outcome || entry.comment.positions) return "assessment";
  return "reader";
}

export type Conversation = {
  first: Post;
  replies: Post[];
  latest: Post;
  question: boolean;
};

export function postedAt(post: Post) {
  return post.publishedAt ?? post.created;
}

function account(post: Post) {
  return post.anonymous ? "" : post.handle.trim().toLowerCase();
}

export function readerHeading(body: string) {
  const text = stripEmbeddedProofMarkers(body).trim();
  if (text.length <= 125 && !text.includes("\n")) return text;
  const sentences = new Intl.Segmenter("en", { granularity: "sentence" });
  for (const { segment } of sentences.segment(text)) {
    const line = segment.trim();
    if (line.length <= 125 && /[?？؟]$/u.test(line) && !/https?:\/\//iu.test(line)) return line;
  }
  return "";
}

function question(post: Post) {
  const { body, replyTo } = post.comment;
  return !replyTo && !isAuthor(post) && /[?？؟]/u.test(body.replace(/https?:\/\/\S+/gi, ""));
}

export function readerConversations(comments: readonly Post[], now: number) {
  const byPost = new Map<number, Conversation>();
  const threads: Conversation[] = [];
  for (const post of comments.toSorted((a, b) => a.number - b.number)) {
    const time = postedAt(post);
    if (post.status !== "published" || !Number.isFinite(time) || time > now || conversationKind(post) !== "reader") continue;
    const { replyTo, doi, caseId, claimRevisionHash } = post.comment;
    const thread = replyTo && byPost.get(replyTo);
    if (thread &&
        thread.first.comment.doi.toLowerCase() === doi.toLowerCase() &&
        (!caseId || caseId === thread.first.comment.caseId) &&
        (!claimRevisionHash || claimRevisionHash === thread.first.comment.claimRevisionHash) &&
        time >= postedAt(thread.first)) {
      byPost.set(post.number, thread);
      if (account(post) && account(post) === account(thread.first)) continue;
      thread.replies.push(post);
      if (time >= postedAt(thread.latest)) thread.latest = post;
    } else {
      const row = { first: post, replies: [], latest: post, question: question(post) };
      threads.push(row);
      byPost.set(post.number, row);
    }
  }
  return threads.toSorted((a, b) => postedAt(b.latest) - postedAt(a.latest));
}

const day = 86_400_000;
const week = 7 * day;
const month = 30 * day;
const houseAccounts = new Set(["bunsen", "bunsenscience", "dnncha", "pubbug"]);

function namedReader(post: Post) {
  const name = account(post);
  return name && !houseAccounts.has(name) ? name : "";
}

export function conversationCoverage(comments: readonly Post[], now: number) {
  const questions = readerConversations(comments, now).filter(t => t.question && namedReader(t.first));
  const recent = questions.filter(t => postedAt(t.first) > now - week);
  const mature = questions.filter(t => postedAt(t.first) <= now - week && postedAt(t.first) > now - week - month);
  const askers = new Set<string>();
  const returning = new Set<string>();
  let answered = 0;
  for (const { first, replies } of mature) {
    const reply = replies.filter(r => namedReader(r) && postedAt(r) <= postedAt(first) + week)
      .toSorted((a, b) => postedAt(a) - postedAt(b))[0];
    if (!reply) continue;
    answered++;
    const name = account(first);
    askers.add(name);
    if (questions.some(({ first: next }) =>
      account(next) === name &&
      next.comment.doi.toLowerCase() !== first.comment.doi.toLowerCase() &&
      Math.floor(postedAt(next) / day) > Math.floor(postedAt(reply) / day) &&
      postedAt(next) <= postedAt(reply) + month
    )) returning.add(name);
  }
  return { recent: recent.length, eligible: mature.length, answered, askers: askers.size, returning: returning.size };
}
