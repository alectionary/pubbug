import { records } from "../challenge";
import { commentKinds, paperLink, type CommentKind, type publicData } from "../community";
import { STATIC_CASES, type UnifiedCase } from "../ledger";
import { isProofMethod, methods, normalizeIdentifier, type ProofMethod } from "../proof";
import { caseReading } from "./case-reading";

export type AssessmentState =
  | "conflict"
  | "insufficient"
  | "limited"
  | "consistent"
  | "waiting";

export type AssessmentSubmissionType =
  | "finding"
  | "reproduction"
  | "challenge"
  | "discussion"
  | "ai-check";

export type AssessmentTopic =
  | "Statistics"
  | "Data"
  | "Figures"
  | "Methods"
  | "Discussion";

export type AssessmentSort = "priority" | "newest" | "number" | "journal";

export const ASSESSMENT_STATE_ORDER: readonly AssessmentState[] = [
  "conflict",
  "insufficient",
  "limited",
  "consistent",
  "waiting",
];

export const ASSESSMENT_STATE_LABELS: Record<AssessmentState, string> = {
  conflict: "Discrepancies",
  insufficient: "Needs evidence",
  limited: "Partial support",
  consistent: "Supported",
  waiting: "Waiting",
};

export const ASSESSMENT_STATE_BADGES: Record<AssessmentState, string> = {
  conflict: "Discrepancy",
  insufficient: "Needs evidence",
  limited: "Partial support",
  consistent: "Supported",
  waiting: "Waiting",
};

export const ASSESSMENT_TYPE_ORDER: readonly AssessmentSubmissionType[] = [
  "finding",
  "reproduction",
  "challenge",
  "discussion",
  "ai-check",
];

export const ASSESSMENT_TYPE_LABELS: Record<AssessmentSubmissionType, string> = {
  finding: "Reported finding",
  reproduction: "Reproduction",
  challenge: "Challenge",
  discussion: "Paper discussion",
  "ai-check": "AI numerical check",
};

export const ASSESSMENT_TOPICS: readonly AssessmentTopic[] = [
  "Statistics",
  "Data",
  "Figures",
  "Methods",
  "Discussion",
];

export const ASSESSMENT_SORTS: readonly { value: AssessmentSort; label: string }[] = [
  { value: "priority", label: "Discrepancies first" },
  { value: "newest", label: "Newest first" },
  { value: "number", label: "Record # (high to low)" },
  { value: "journal", label: "Journal (A–Z)" },
];

export type AssessmentItem = {
  number: number;
  state: AssessmentState;
  submissionType: AssessmentSubmissionType;
  label: string;
  topic: AssessmentTopic;
  tags: string[];
  title: string;
  paperTitle: string | null;
  doi: string;
  journal: string;
  year: number;
  location: string;
  excerpt: string;
  reason: string;
  next: string;
  reviewMethod: "panel" | "editor" | null;
  assessedDate: string | null;
  created: number;
  handle: string;
  recordUrl: string;
  paperUrl: string | null;
  caseId: string | null;
  caseUrl: string | null;
  methodLabel: string | null;
};

export type AssessmentQuery = {
  q: string;
  state: AssessmentState | "";
  topic: AssessmentTopic | "";
  type: AssessmentSubmissionType | "";
  tag: string;
  journal: string;
  year: string;
  sort: AssessmentSort;
};

export const DEFAULT_ASSESSMENT_QUERY: AssessmentQuery = {
  q: "",
  state: "",
  topic: "",
  type: "",
  tag: "",
  journal: "",
  year: "",
  sort: "priority",
};

export type AssessmentFacetOption<T extends string = string> = {
  value: T;
  label: string;
  count: number;
};

export type AssessmentFacets = {
  totalForState: number;
  states: AssessmentFacetOption<AssessmentState>[];
  topics: AssessmentFacetOption<AssessmentTopic>[];
  types: AssessmentFacetOption<AssessmentSubmissionType>[];
  tags: AssessmentFacetOption[];
  journals: AssessmentFacetOption[];
  years: AssessmentFacetOption[];
};

type CommunityData = ReturnType<typeof publicData>;

function proofMethodTag(method: ProofMethod): string {
  switch (method) {
    case "ratio":
      return "Ratio";
    case "ciBound":
      return "Confidence interval";
    case "percent":
    case "frequency":
      return "Percentage";
    case "product":
    case "product3":
      return "Multiplication";
    case "sum":
    case "sum3":
    case "sum4":
      return "Table total";
    case "difference":
      return "Difference";
    case "t":
    case "F":
    case "chi2":
    case "r":
    case "z":
    case "fisher2x2":
    case "eta":
      return "Statistical test";
    case "oddsRatio2x2":
    case "veFromRatio":
      return "Effect ratio";
    case "accuracyRange":
    case "f1Bound":
    case "ppv":
    case "npv":
    case "diceIou":
      return "Classification metric";
    case "grim":
    case "closureFeasibility":
      return "Granularity check";
    case "reciprocal":
    case "log2FoldChange":
    case "negLog10P":
    case "halfLifeRate":
    case "gibbsFreeEnergy":
    case "shannonEvenness":
    case "nseRsr":
    case "kge":
    case "olsAdjR2":
    case "did2x2":
      return methods[method][0];
  }
}

function topicFromCommentKind(kind: CommentKind): AssessmentTopic {
  switch (kind) {
    case "statistical":
      return "Statistics";
    case "data":
      return "Data";
    case "figure":
      return "Figures";
    case "methodology":
    case "trial":
    case "citation":
    case "correction":
      return "Methods";
    case "author-response":
    case "general":
      return "Discussion";
  }
}

function topicFromCaseGroup(group: UnifiedCase["group"] | undefined, hasMethod: boolean): AssessmentTopic {
  if (group === "Statistics" || group === "Data" || group === "Figures" || group === "Methods") {
    return group;
  }
  return hasMethod ? "Statistics" : "Discussion";
}

function addUnique(list: string[], value: string | null | undefined) {
  if (value && !list.includes(value)) list.push(value);
}

export function buildAssessmentItems(
  data: CommunityData,
  cases: readonly UnifiedCase[] = STATIC_CASES,
): AssessmentItem[] {
  const byId = new Map<string, UnifiedCase>();
  const byDoi = new Map<string, UnifiedCase>();
  for (const c of cases) {
    for (const key of [c.caseId, c.pbId, c.slug, ...c.aliases]) {
      if (key) byId.set(key.toLowerCase(), c);
    }
    if (c.doi) {
      const normalized = normalizeIdentifier(c.doi).toLowerCase();
      if (!byDoi.has(normalized)) byDoi.set(normalized, c);
    }
  }

  return records(data).map(({ entry, doi, label, outcome, date }) => {
    const ref = entry.comment ?? entry.draft;
    const explicitId =
      entry.comment?.caseId ||
      ("caseId" in entry ? entry.caseId : undefined) ||
      ("finding" in entry ? entry.finding : undefined) ||
      (entry.draft ? "C-" + entry.number : "");
    const linkedCase = explicitId ? byId.get(explicitId.toLowerCase()) : undefined;
    const normalizedDoi = doi ? normalizeIdentifier(doi) : linkedCase?.doi ? normalizeIdentifier(linkedCase.doi) : "";
    const doiCase = normalizedDoi ? byDoi.get(normalizedDoi.toLowerCase()) : undefined;
    const metaCase = linkedCase ?? doiCase;

    const rawMethod = entry.draft?.proof?.method ?? linkedCase?.proof?.method;
    const proofMethod = isProofMethod(rawMethod) ? rawMethod : null;
    const methodLabel = proofMethod ? methods[proofMethod][0] : null;

    const submissionType: AssessmentSubmissionType =
      entry.reviewLabel === "AI reviewed"
        ? "ai-check"
        : entry.draft
          ? "finding"
          : outcome === "Verify"
            ? "reproduction"
            : outcome === "Challenge"
              ? "challenge"
              : "discussion";

    const topic: AssessmentTopic = entry.comment?.kind
      ? topicFromCommentKind(entry.comment.kind)
      : topicFromCaseGroup(linkedCase?.group, Boolean(proofMethod));

    const tags: string[] = [];
    if (proofMethod) addUnique(tags, proofMethodTag(proofMethod));
    if (entry.comment?.kind && entry.comment.kind !== "general") {
      addUnique(tags, commentKinds[entry.comment.kind]);
    }
    if (entry.draft?.proof) addUnique(tags, "Executable calculation");
    if (submissionType === "reproduction") addUnique(tags, "Reproduction");
    if (submissionType === "challenge") addUnique(tags, "Challenge");
    if (entry.comment?.authorDeclared) addUnique(tags, "Author declared");
    if (entry.editorial?.method === "panel") addUnique(tags, "Multi-model panel");
    else if (entry.editorial?.method === "editor") addUnique(tags, "Editorial review");
    if (linkedCase) addUnique(tags, "Linked case");

    const paperTitle = ref?.meta?.paperTitle?.trim() || metaCase?.paperTitle?.trim() || "";
    const caseTitle = linkedCase ? caseReading(linkedCase).title.trim() || linkedCase.title.trim() : "";
    const title = caseTitle || paperTitle || ref?.location?.trim() || normalizedDoi || label;
    const secondaryPaperTitle = paperTitle && paperTitle.toLowerCase() !== title.toLowerCase() ? paperTitle : null;

    const journal = ref?.meta?.journal?.trim() || metaCase?.journal?.trim() || "";
    const year = ref?.meta?.year || metaCase?.year || 0;
    const location = ref?.location?.trim() || linkedCase?.location?.trim() || "";
    const excerpt = ref?.excerpt?.trim() || "";
    const state: AssessmentState = entry.editorial?.decision ?? "waiting";

    return {
      number: entry.number,
      state,
      submissionType,
      label,
      topic,
      tags,
      title,
      paperTitle: secondaryPaperTitle,
      doi: normalizedDoi,
      journal,
      year,
      location,
      excerpt,
      reason: entry.editorial?.reason?.trim() || "",
      next: entry.editorial?.next?.trim() || "",
      reviewMethod: entry.editorial?.method ?? null,
      assessedDate: entry.editorial?.date ?? null,
      created: date,
      handle: entry.handle || "",
      recordUrl: "/records/" + entry.number,
      paperUrl: normalizedDoi ? paperLink(normalizedDoi) : null,
      caseId: linkedCase ? linkedCase.pbId || linkedCase.caseId : null,
      caseUrl: linkedCase ? linkedCase.canonicalPath : null,
      methodLabel,
    };
  });
}

function matchesSearch(item: AssessmentItem, rawQuery: string): boolean {
  const q = rawQuery.trim();
  if (!q) return true;
  if (/^#?\d+$/.test(q)) {
    const num = Number(q.replace("#", ""));
    return item.number === num || String(item.year) === q.replace("#", "") || item.doi.includes(q.replace("#", ""));
  }
  const haystack = [
    "#" + item.number,
    item.title,
    item.paperTitle ?? "",
    item.doi,
    item.journal,
    item.year > 0 ? String(item.year) : "",
    item.location,
    item.excerpt,
    item.reason,
    item.next,
    item.label,
    item.topic,
    item.caseId ?? "",
    item.methodLabel ?? "",
    item.handle,
    ASSESSMENT_STATE_LABELS[item.state],
    ASSESSMENT_STATE_BADGES[item.state],
    ...item.tags,
  ]
    .join(" ")
    .toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => haystack.includes(term));
}

function matchesQueryExcept(
  item: AssessmentItem,
  query: AssessmentQuery,
  omit?: keyof AssessmentQuery,
): boolean {
  if (omit !== "q" && !matchesSearch(item, query.q)) return false;
  if (omit !== "state" && query.state && item.state !== query.state) return false;
  if (omit !== "topic" && query.topic && item.topic !== query.topic) return false;
  if (omit !== "type" && query.type && item.submissionType !== query.type) return false;
  if (omit !== "tag" && query.tag && !item.tags.some((t) => t.toLowerCase() === query.tag.toLowerCase())) {
    return false;
  }
  if (omit !== "journal" && query.journal && item.journal.toLowerCase() !== query.journal.toLowerCase()) {
    return false;
  }
  if (omit !== "year" && query.year && String(item.year) !== query.year) return false;
  return true;
}

export function sortAssessments(items: readonly AssessmentItem[], sort: AssessmentSort): AssessmentItem[] {
  return items.toSorted((a, b) => {
    if (sort === "newest") {
      return b.created - a.created || b.number - a.number;
    }
    if (sort === "number") {
      return b.number - a.number;
    }
    if (sort === "journal") {
      const aEmpty = a.journal ? 0 : 1;
      const bEmpty = b.journal ? 0 : 1;
      return (
        aEmpty - bEmpty ||
        a.journal.localeCompare(b.journal) ||
        b.year - a.year ||
        b.number - a.number
      );
    }
    return (
      ASSESSMENT_STATE_ORDER.indexOf(a.state) - ASSESSMENT_STATE_ORDER.indexOf(b.state) ||
      b.created - a.created ||
      b.number - a.number
    );
  });
}

export function filterAssessments(items: readonly AssessmentItem[], query: AssessmentQuery): AssessmentItem[] {
  return sortAssessments(
    items.filter((item) => matchesQueryExcept(item, query)),
    query.sort,
  );
}

export function computeAssessmentFacets(items: readonly AssessmentItem[], query: AssessmentQuery): AssessmentFacets {
  const forState = items.filter((item) => matchesQueryExcept(item, query, "state"));
  const stateCounts = new Map<AssessmentState, number>();
  for (const item of forState) {
    stateCounts.set(item.state, (stateCounts.get(item.state) ?? 0) + 1);
  }

  const forTopic = items.filter((item) => matchesQueryExcept(item, query, "topic"));
  const topicCounts = new Map<AssessmentTopic, number>();
  for (const item of forTopic) {
    topicCounts.set(item.topic, (topicCounts.get(item.topic) ?? 0) + 1);
  }

  const forType = items.filter((item) => matchesQueryExcept(item, query, "type"));
  const typeCounts = new Map<AssessmentSubmissionType, number>();
  for (const item of forType) {
    typeCounts.set(item.submissionType, (typeCounts.get(item.submissionType) ?? 0) + 1);
  }

  const forTag = items.filter((item) => matchesQueryExcept(item, query, "tag"));
  const tagCounts = new Map<string, number>();
  for (const item of forTag) {
    for (const tag of item.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }
  if (query.tag && !tagCounts.has(query.tag)) {
    tagCounts.set(query.tag, 0);
  }

  const forJournal = items.filter((item) => matchesQueryExcept(item, query, "journal"));
  const journalCounts = new Map<string, number>();
  for (const item of forJournal) {
    if (item.journal) {
      journalCounts.set(item.journal, (journalCounts.get(item.journal) ?? 0) + 1);
    }
  }
  if (query.journal && !journalCounts.has(query.journal)) {
    journalCounts.set(query.journal, 0);
  }

  const forYear = items.filter((item) => matchesQueryExcept(item, query, "year"));
  const yearCounts = new Map<string, number>();
  for (const item of forYear) {
    if (item.year > 0) {
      const y = String(item.year);
      yearCounts.set(y, (yearCounts.get(y) ?? 0) + 1);
    }
  }
  if (query.year && !yearCounts.has(query.year)) {
    yearCounts.set(query.year, 0);
  }

  return {
    totalForState: forState.length,
    states: ASSESSMENT_STATE_ORDER.map((value) => ({
      value,
      label: ASSESSMENT_STATE_LABELS[value],
      count: stateCounts.get(value) ?? 0,
    })),
    topics: ASSESSMENT_TOPICS.map((value) => ({
      value,
      label: value,
      count: topicCounts.get(value) ?? 0,
    })),
    types: ASSESSMENT_TYPE_ORDER.map((value) => ({
      value,
      label: ASSESSMENT_TYPE_LABELS[value],
      count: typeCounts.get(value) ?? 0,
    })),
    tags: [...tagCounts.entries()]
      .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => ({ value, label: value, count })),
    journals: [...journalCounts.entries()]
      .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => ({ value, label: value, count })),
    years: [...yearCounts.entries()]
      .toSorted((a, b) => Number(b[0]) - Number(a[0]))
      .map(([value, count]) => ({ value, label: value, count })),
  };
}

function readParam(
  params: Record<string, string | string[] | undefined>,
  key: string,
  maxLength = 160,
): string {
  const value = params[key];
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

export function isAssessmentState(value: string): value is AssessmentState {
  return (ASSESSMENT_STATE_ORDER as readonly string[]).includes(value);
}

export function isAssessmentTopic(value: string): value is AssessmentTopic {
  return (ASSESSMENT_TOPICS as readonly string[]).includes(value);
}

export function isAssessmentSubmissionType(value: string): value is AssessmentSubmissionType {
  return (ASSESSMENT_TYPE_ORDER as readonly string[]).includes(value);
}

export function isAssessmentSort(value: string): value is AssessmentSort {
  return value === "priority" || value === "newest" || value === "number" || value === "journal";
}

export function parseAssessmentQuery(
  params: Record<string, string | string[] | undefined>,
): AssessmentQuery {
  const rawState = readParam(params, "show", 32);
  const rawTopic = readParam(params, "topic", 32);
  const rawType = readParam(params, "type", 32);
  const rawSort = readParam(params, "sort", 32);
  const rawYear = readParam(params, "year", 8);
  return {
    q: readParam(params, "q", 160),
    state: isAssessmentState(rawState) ? rawState : "",
    topic: isAssessmentTopic(rawTopic) ? rawTopic : "",
    type: isAssessmentSubmissionType(rawType) ? rawType : "",
    tag: readParam(params, "tag", 80),
    journal: readParam(params, "journal", 160),
    year: /^\d{4}$/.test(rawYear) ? rawYear : "",
    sort: isAssessmentSort(rawSort) ? rawSort : "priority",
  };
}

export function hasActiveAssessmentFilters(query: AssessmentQuery): boolean {
  return Boolean(
    query.q ||
      query.state ||
      query.topic ||
      query.type ||
      query.tag ||
      query.journal ||
      query.year ||
      query.sort !== "priority",
  );
}

export function buildAssessmentUrl(query: AssessmentQuery, page = 1): string {
  const search = new URLSearchParams();
  if (query.q.trim()) search.set("q", query.q.trim());
  if (query.state) search.set("show", query.state);
  if (query.topic) search.set("topic", query.topic);
  if (query.type) search.set("type", query.type);
  if (query.tag) search.set("tag", query.tag);
  if (query.journal) search.set("journal", query.journal);
  if (query.year) search.set("year", query.year);
  if (query.sort !== "priority") search.set("sort", query.sort);
  if (page > 1) search.set("page", String(page));
  return "/assessments" + (search.size ? "?" + search.toString() : "");
}
