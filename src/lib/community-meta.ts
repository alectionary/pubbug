import type { Positions } from "./positions";
import type { Draft, DraftMeta, ProofResult } from "./proof-meta";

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

export const contributionLabels = {
  explanation: "Propose an explanation",
  supports: "Evidence for this explanation",
  against: "Evidence against this explanation",
  cites: "Later work cites this paper",
  depends: "Later work relies on this result",
} as const;

export type CommentAttachment = {
  id: string;
  url: string;
  sha256: string;
  width: number;
  height: number;
  caption?: string | undefined;
  boxes?: number | undefined;
  transforms?: string | undefined;
};

export type CommentData = {
  contribution?: keyof typeof contributionLabels | undefined;
  positions?: Positions | undefined;
  caseId?: string | undefined;
  claimRevisionHash?: string | undefined;
  doi: string;
  kind: CommentKind;
  outcome?: "Verify" | "Challenge" | "Unsure" | undefined;
  location: string;
  excerpt: string;
  body: string;
  evidenceUrl?: string | undefined;
  attachment?: CommentAttachment | undefined;
  replyTo?: number | undefined;
  authorDeclared?: boolean | undefined;
  agent: string;
  meta?: DraftMeta | undefined;
};

export type Credit = {
  id: string;
  handle: string;
  role: "report" | "verify" | "correct" | "comment";
  issue: number;
  doi?: string | undefined;
};

export function contributors(rows: Credit[]) {
  const reporters = new Set<string>();
  for (const r of rows) {
    if (r.role === "report") {
      reporters.add(`${r.id}\0${r.handle.toLowerCase()}`);
    }
  }
  const seen = new Set<string>();
  const authors = new Map<string, { handle: string; work: Credit[] }>();
  for (const r of rows) {
    const handle = r.handle.toLowerCase();
    if (r.role === "verify" && reporters.has(`${r.id}\0${handle}`)) continue;
    const key = handle + "/" + r.issue;
    if (
      seen.has(key) ||
      !["report", "correct", "comment", "verify"].includes(r.role) ||
      !/^[-a-z0-9]{1,39}$/.test(handle) ||
      !Number.isSafeInteger(r.issue) ||
      r.issue < 1
    )
      continue;
    seen.add(key);
    const user = authors.get(handle) ?? {
      handle,
      work: [] as Credit[],
    };
    user.work.push(r);
    authors.set(handle, user);
  }
  return [...authors.values()].toSorted(
    (a, b) => a.handle.localeCompare(b.handle),
  );
}

export type ReviewData = {
  positions?: Positions | undefined;
  caseId?: string | undefined;
  claimRevisionHash?: string | undefined;
  finding: string;
  action: "Verify" | "Challenge";
  independentCalculation: string;
  evidence: string;
  agent: string;
};

export type CuratedUpdate = {
  id: string;
  doi: string;
  label: string;
  kind: "status" | "editorial" | "correspondence" | "journal";
  url: string;
  date: number;
  sourceLabel: string;
};

export type WatchItem = {
  doi: string;
  title: string;
  created: number;
};

export function byline(handle: string) {
  return handle ? "@" + handle : "Anonymous";
}

export type AgentMeta = {
  kind?: string | undefined;
  handle?: string | undefined;
  client?: string | undefined;
  model?: string | undefined;
  modelFamily?: string | undefined;
  status?: string | undefined;
  ownerHandle?: string | null | undefined;
};

export type Entry = {
  editorial?: {
    decision: "consistent" | "limited" | "conflict" | "insufficient";
    method: "panel" | "editor";
    reason: string;
    next: string;
    date: string;
  };
  agentMeta?: AgentMeta | undefined;
  anonymous?: boolean;
  score?: number;
  reviewLabel?: "Open · Unverified" | "Human reviewed" | "AI reviewed" | "Independently reproduced by humans";
  moderation?: {
    state: "queued" | "running" | "auto" | "human";
    checked?: number;
    sha256?: string;
    answers?: number[];
    reviews?: { role: string; model: string; verdict: string; rationale: string }[];
  };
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

export type PublicData = {
  queue: (Extract<Entry, { draft: Draft }> & { run: ProofResult })[];
  reviews: Extract<Entry, { finding: string }>[];
  comments: Extract<Entry, { comment: CommentData }>[];
  people: { handle: string; work: Credit[] }[];
};

export type CommunityFeed = PublicData & {
  updates?: { number: number; handle: string; doi: string; label: string; url: string; date: number }[];
  curatedUpdates?: CuratedUpdate[];
};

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
