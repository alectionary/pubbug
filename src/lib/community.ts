import { validate, type Draft, type DraftMeta } from "./proof";

export const commentKinds = {
  statistical: "Statistical / numerical",
  figure: "Figure / image",
  methodology: "Methodology",
  data: "Data / code",
  trial: "Trial / registration",
  citation: "Citation / reference",
  "author-response": "Author response",
  correction: "Correction / retraction",
  general: "General discussion",
} as const;

export type CommentKind = keyof typeof commentKinds;

export type CommentData = {
  doi: string;
  kind: CommentKind;
  outcome?: "Verify" | "Challenge" | "Unsure";
  location: string;
  excerpt: string;
  body: string;
  evidenceUrl?: string;
  replyTo?: number;
  authorDeclared?: boolean;
  agent: string;
  meta?: DraftMeta;
};

export type Credit = {
  id: string;
  handle: string;
  role: "report" | "verify" | "correct" | "comment";
  issue: number;
  check?: string;
  doi?: string;
};

export function leaderboard(rows: Credit[]) {
  const points = { report: 10, correct: 8, comment: 5, verify: 4 };
  const seen = new Set<string>();
  const scores = new Map<
    string,
    { handle: string; points: number; work: Credit[] }
  >();
  for (const r of [...rows].sort((a, b) => points[b.role] - points[a.role])) {
    if (
      r.role === "verify" &&
      rows.some(
        (x) =>
          x.id === r.id &&
          x.role === "report" &&
          x.handle.toLowerCase() === r.handle.toLowerCase(),
      )
    )
      continue;
    const handle = r.handle.toLowerCase(),
      key = handle + "/" + (r.check || r.id);
    if (
      seen.has(key) ||
      !Object.hasOwn(points, r.role) ||
      !/^[-a-z0-9]{1,39}$/.test(handle) ||
      !Number.isSafeInteger(r.issue) ||
      r.issue < 1
    )
      continue;
    seen.add(key);
    const user = scores.get(handle) ?? {
      handle,
      points: 0,
      work: [] as Credit[],
    };
    user.points += points[r.role];
    user.work.push(r);
    scores.set(handle, user);
  }
  return [...scores.values()].sort(
    (a, b) => b.points - a.points || a.handle.localeCompare(b.handle),
  );
}

export type ReviewData = {
  finding: string;
  action: "Verify" | "Challenge";
  independentCalculation: string;
  evidence: string;
  agent: string;
};

export type CommunityFeed = ReturnType<typeof publicData> & { updates?: {number:number; handle:string; doi:string; label:string; url:string; date:number}[] };

export type WatchItem = {
  doi: string;
  title: string;
  created: number;
};

export type Entry = {
  reviewLabel?: "Human reviewed" | "AI reviewed" | "Independently reproduced by humans";
  moderation?: {state:"queued"|"running"|"auto"|"human"; checked?:number; sha256?:string; answers?:number[]; reviews?:{role:string;model:string;verdict:string;rationale:string}[]};
  number: number;
  handle: string;
  created: number;
  publishedAt?: number;
  votes?: number;
  split?: boolean;
  reasons?: string[];
  status: "pending" | "published" | "declined";
} & (
  | { draft: Draft; finding?: never; comment?: never }
  | (ReviewData & { draft?: never; comment?: never })
  | { comment: CommentData; draft?: never; finding?: never }
);

export function publicData(entries: Entry[]) {
  const queue = entries.flatMap((e) =>
    e.draft ? [{ ...e, draft: e.draft, run: validate(e.draft) }] : [],
  );
  const reviews = entries.flatMap((e) =>
    e.finding ? [{ ...e, finding: e.finding }] : [],
  );
  const comments = entries.flatMap((e) =>
    e.comment ? [{ ...e, comment: e.comment }] : [],
  );
  const people = leaderboard(
    entries.filter(e=>e.reviewLabel!=="AI reviewed").map((e) => ({
      issue: e.number,
      handle: e.handle,
      id: e.finding || (e.comment ? "D-" + e.number : "C-" + e.number),
      doi: e.comment?.doi || e.draft?.doi,
      check: e.comment?.outcome
        ? "source/" + e.comment.doi.toLowerCase()
        : undefined,
      role: e.draft
        ? "report"
        : e.comment
          ? e.comment.outcome === "Verify"
            ? "verify"
            : e.comment.outcome === "Challenge"
              ? "correct"
              : "comment"
          : e.action === "Verify"
            ? "verify"
            : "correct",
    })),
  );
  return { queue, reviews, comments, people };
}

export function link(id: string) {
  return "/pcve/" + id;
}

export function paperLink(doi: string) {
  return "/paper/" + encodeURIComponent(doi);
}

export function source(doi: string) {
  return /^PMID:/i.test(doi)
    ? "https://pubmed.ncbi.nlm.nih.gov/" + doi.slice(5)
    : "https://doi.org/" + doi;
}

export const reasons = {
  source: "Source or assumptions unsupported",
  math: "Calculation needs correction",
  duplicate: "Duplicate contribution",
  conduct: "Personal claims, private information or spam",
};
