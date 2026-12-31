import pins from "../../data/review-pins.json";
import type { CommunitySnapshot, UnifiedCase } from "./ledger";

type ReviewEntry = CommunitySnapshot["reviews"][number];
type CommentEntry = CommunitySnapshot["comments"][number];
type ResponseEntry = ReviewEntry | CommentEntry;
type CaseScope = Pick<UnifiedCase, "caseId" | "doi" | "slug" | "claimRevisionHash" | "pbId">;

export type CaseParticipation = {
  reviews: CommunitySnapshot["reviews"];
  comments: CommunitySnapshot["comments"];
  assessments: Array<{ entry: ResponseEntry; outcome: "Verify" | "Challenge" }>;
};

type IndexedReview = { idx: number; entry: ReviewEntry };

type SnapshotIndex = {
  reviewsByCase: Map<string, IndexedReview[]>;
  commentsByDoi: Map<string, CommentEntry[]>;
};

const snapshotIndexCache = new WeakMap<CommunitySnapshot, SnapshotIndex>();

function getSnapshotIndex(data: CommunitySnapshot): SnapshotIndex {
  const existing = snapshotIndexCache.get(data);
  if (existing) return existing;

  const reviewsByCase = new Map<string, IndexedReview[]>();
  const pushReview = (key: string, item: IndexedReview) => {
    const bucket = reviewsByCase.get(key);
    if (bucket) bucket.push(item);
    else reviewsByCase.set(key, [item]);
  };
  const reviews = data.reviews ?? [];
  for (const [idx, entry] of reviews.entries()) {
    const item = { idx, entry };
    if (entry.caseId) {
      pushReview(entry.caseId, item);
    } else if (entry.finding) {
      pushReview(entry.finding, item);
    } else {
      const pin = pins[String(entry.number) as keyof typeof pins];
      if (typeof pin?.[1] === "string" && pin[1]) pushReview(pin[1], item);
    }
  }

  const commentsByDoi = new Map<string, CommentEntry[]>();
  for (const entry of data.comments ?? []) {
    const doiKey = entry.comment.doi.toLowerCase();
    const bucket = commentsByDoi.get(doiKey);
    if (bucket) bucket.push(entry);
    else commentsByDoi.set(doiKey, [entry]);
  }
  for (const [doiKey, bucket] of commentsByDoi) {
    if (bucket.length > 1) {
      commentsByDoi.set(doiKey, bucket.toSorted((a, b) => a.number - b.number));
    }
  }

  const built: SnapshotIndex = {
    reviewsByCase,
    commentsByDoi,
  };
  snapshotIndexCache.set(data, built);
  return built;
}

export function communityScope({ number, draft }: CommunitySnapshot["queue"][number]) {
  const id = "C-" + number;
  return { caseId: id, slug: id, pbId: id, doi: draft.doi, canonicalPath: "/cases/" + id };
}

export function appliesTo(c: CaseScope, entry: ResponseEntry) {
  const target = entry.comment ?? (entry as ReviewEntry);
  if (entry.comment && entry.comment.doi.toLowerCase() !== c.doi.toLowerCase()) return false;
  if (entry.finding && entry.finding !== c.caseId && entry.finding !== c.pbId && entry.finding !== c.slug) return false;
  if (target.caseId || target.claimRevisionHash)
    return target.caseId === c.caseId && target.claimRevisionHash === c.claimRevisionHash;
  if (!c.claimRevisionHash) return Boolean(entry.finding);
  const pin = pins[String(entry.number) as keyof typeof pins];
  return Boolean(pin) && pin[0] === entry.created && pin[1] === c.caseId && pin[2] === c.claimRevisionHash;
}

function pushBucket<T>(map: Map<string, T[]>, key: string, item: T) {
  const bucket = map.get(key);
  if (bucket) bucket.push(item);
  else map.set(key, [item]);
}

export function createScopeMatcher<T extends CaseScope>(targets: readonly T[]) {
  const byAnyId = new Map<string, T[]>();
  const byCaseId = new Map<string, T[]>();
  for (const c of targets) {
    pushBucket(byCaseId, c.caseId, c);
    pushBucket(byAnyId, c.caseId, c);
    if (c.pbId && c.pbId !== c.caseId) pushBucket(byAnyId, c.pbId, c);
    if (c.slug && c.slug !== c.caseId && c.slug !== c.pbId) pushBucket(byAnyId, c.slug, c);
  }
  return {
    find(entry: ResponseEntry): T | undefined {
      if (entry.finding) {
        return byAnyId.get(entry.finding)?.find((c) => appliesTo(c, entry));
      }
      const target = entry.comment ?? (entry as ReviewEntry);
      if (target.caseId || target.claimRevisionHash) {
        if (!target.caseId) return undefined;
        return byCaseId.get(target.caseId)?.find((c) => appliesTo(c, entry));
      }
      const pin = pins[String(entry.number) as keyof typeof pins];
      if (!pin || pin[0] !== entry.created || typeof pin[1] !== "string" || !pin[1]) return undefined;
      return byCaseId.get(pin[1])?.find((c) => appliesTo(c, entry));
    },
  };
}

function discussionFromSorted(c: UnifiedCase, sortedDoiComments: CommentEntry[]) {
  if (!sortedDoiComments.length) return [];
  const thread = new Set<number>();
  if (c.origin === "community") thread.add(Number(c.slug.slice(2)));
  return sortedDoiComments.filter((entry) => {
    const { comment } = entry;
    const follows =
      comment.replyTo &&
      thread.has(comment.replyTo) &&
      !comment.caseId &&
      !comment.claimRevisionHash &&
      !comment.outcome;
    if (!follows && !appliesTo(c, entry)) return false;
    thread.add(entry.number);
    return true;
  });
}

export function caseDiscussion(c: UnifiedCase, comments: CommunitySnapshot["comments"]) {
  const doiLower = c.doi.toLowerCase();
  const sorted = comments
    .filter((entry) => entry.comment.doi.toLowerCase() === doiLower)
    .toSorted((a, b) => a.number - b.number);
  return discussionFromSorted(c, sorted);
}

export function assessmentOutcome(entry: ResponseEntry) {
  if (entry.comment?.replyTo || entry.comment?.authorDeclared || entry.comment?.kind === "author-response") return;
  const outcome = entry.comment ? entry.comment.outcome : entry.action;
  return outcome === "Verify" || outcome === "Challenge" ? outcome : undefined;
}

export function caseParticipation(c: UnifiedCase, data?: CommunitySnapshot | null): CaseParticipation {
  if (!data) {
    return { reviews: [], comments: [], assessments: [] };
  }
  const index = getSnapshotIndex(data);
  const doiLower = c.doi.toLowerCase();

  const candidateKeys = new Set<string>([c.caseId, c.slug]);
  if (c.pbId) candidateKeys.add(c.pbId);
  const matchedReviews: IndexedReview[] = [];
  let bucketHits = 0;
  for (const key of candidateKeys) {
    const bucket = index.reviewsByCase.get(key);
    if (!bucket?.length) continue;
    bucketHits++;
    for (const item of bucket) {
      if (appliesTo(c, item.entry)) matchedReviews.push(item);
    }
  }
  const reviews =
    bucketHits > 1
      ? matchedReviews.toSorted((a, b) => a.idx - b.idx).map((item) => item.entry)
      : matchedReviews.map((item) => item.entry);

  const doiComments = index.commentsByDoi.get(doiLower);
  const comments = doiComments ? discussionFromSorted(c, doiComments) : [];

  const assessments: CaseParticipation["assessments"] = [];
  for (const entry of reviews) {
    const outcome = assessmentOutcome(entry);
    if (outcome) assessments.push({ entry, outcome });
  }
  for (const entry of comments) {
    const outcome = assessmentOutcome(entry);
    if (outcome) assessments.push({ entry, outcome });
  }

  return { reviews, comments, assessments };
}
