import type { PublishedComment } from "./discussion";

export const questionWatchKey = "pubbug:question-watches:v1";
export type QuestionFollow = { number: number; since: number; read: number[] };
export type QuestionUpdate = {
  post: PublishedComment;
  question: number;
  ancestors: number[];
  date: number;
  author: boolean;
  unread: boolean;
};

function validNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function parseQuestionWatches(raw: string | null): QuestionFollow[] {
  const values: unknown = JSON.parse(raw ?? "[]");
  if (!Array.isArray(values)) throw new Error("Invalid question list");
  const rows = new Map<number, QuestionFollow>();
  for (const item of values) {
    if (!validNumber(item?.number) || !validNumber(item.since) ||
        !Array.isArray(item.read) || !item.read.every(validNumber)) {
      throw new Error("Invalid question follow");
    }
    rows.set(item.number, { number: item.number, since: item.since, read: item.read });
  }
  return [...rows.values()];
}

export function readQuestionWatches() {
  try {
    return parseQuestionWatches(localStorage.getItem(questionWatchKey));
  } catch {
    return null;
  }
}

export function saveQuestionWatches(edit: (rows: QuestionFollow[]) => QuestionFollow[]) {
  try {
    const rows = readQuestionWatches();
    if (!rows) return false;
    const next = edit(rows);
    if (next.length) localStorage.setItem(questionWatchKey, JSON.stringify(next));
    else localStorage.removeItem(questionWatchKey);
    window.dispatchEvent(new Event(questionWatchKey));
    return true;
  } catch {
    return false;
  }
}

export function followQuestion(rows: QuestionFollow[], number: number, since: number) {
  if (!validNumber(number) || !validNumber(since) || rows.some(row => row.number === number)) return rows;
  return [{ number, since, read: [] }, ...rows];
}

export function unfollowQuestion(rows: QuestionFollow[], number: number, since: number) {
  return rows.filter(row => row.number !== number || row.since !== since);
}

export function markQuestionRead(rows: QuestionFollow[], updates: QuestionUpdate[]) {
  return rows.map(row => {
    const read = new Set(row.read);
    for (const update of updates) {
      if (update.ancestors.includes(row.number) && update.date > row.since) read.add(update.post.number);
    }
    return { ...row, read: [...read] };
  });
}

export function questionActivity(rows: QuestionFollow[], comments: readonly PublishedComment[], now: number) {
  const posts = new Map<number, PublishedComment>();
  const updates: QuestionUpdate[] = [];
  if (!rows.length) return { posts, updates };
  const follows = new Map(rows.map(row => [row.number, row]));
  const seen = new Set(rows.flatMap(row => row.read));
  const firstFollow = rows.reduce((first, row) => Math.min(first, row.since), now);
  for (const post of comments) {
    if (!post?.comment) continue;
    const date = post.publishedAt ?? post.created;
    if (post.status === "published" && validNumber(post.number) && validNumber(date) && date <= now &&
        typeof post.comment.doi === "string" && post.comment.doi.trim() && typeof post.comment.body === "string") posts.set(post.number, post);
  }
  for (const post of posts.values()) {
    const date = post.publishedAt ?? post.created;
    if (date <= firstFollow || !post.comment.replyTo) continue;
    const ancestors: number[] = [];
    let child = post;
    let scope = post.comment.caseId;
    let revision = post.comment.claimRevisionHash;
    while (child.comment.replyTo && child.comment.replyTo < child.number) {
      const parent = posts.get(child.comment.replyTo);
      if (!parent || parent.comment.doi.toLowerCase() !== post.comment.doi.toLowerCase() ||
          (scope && parent.comment.caseId && scope !== parent.comment.caseId) ||
          (revision && parent.comment.claimRevisionHash && revision !== parent.comment.claimRevisionHash)) break;
      scope ??= parent.comment.caseId;
      revision ??= parent.comment.claimRevisionHash;
      const follow = follows.get(parent.number);
      if (follow && date > follow.since) ancestors.push(parent.number);
      child = parent;
    }
    const question = ancestors[0];
    if (question !== undefined) {
      const author = post.comment.kind === "author-response" || post.comment.authorDeclared === true;
      updates.push({ post, question, ancestors, date, author, unread: !seen.has(post.number) });
    }
  }
  updates.sort((a, b) => b.date - a.date || b.post.number - a.post.number);
  return { posts, updates };
}

export function replyByline(post: PublishedComment) {
  const name = !post.anonymous && post.handle?.trim() ? "@" + post.handle.trim() : "Anonymous";
  if (post.agentMeta) return name + " · Agent account";
  return post.comment.agent?.trim() ? name + " · Tool disclosed" : name;
}

export function replySummary(updates: QuestionUpdate[]) {
  const authors = updates.filter(update => update.author).length;
  const replies = updates.length - authors;
  return [
    replies && (replies === 1 ? "1 new reply" : replies + " new replies"),
    authors && (authors === 1 ? "1 new author response (self-declared)" : authors + " new author responses (self-declared)"),
  ].filter(Boolean).join(" and ");
}

export function questionInbox(updates: QuestionUpdate[]) {
  const keys = new Set(updates.map(item => "u:" + item.post.number));
  const summary = replySummary(updates.filter(item => item.unread));
  return { keys, summary };
}
