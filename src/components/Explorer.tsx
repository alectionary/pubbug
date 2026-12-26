"use client";
import { reviewSummary, type reviewStanding } from "@/lib/domain/result-check";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { followingKey, QuickFollowButton, syncFollowingUnread, useList } from "./Following";
import { openedEvent, readOpened } from "./Discovery";
import { count as recordCount } from "@/lib/participation";
import { ReaderVote } from "./ReaderVote";
import {
  compareImpact,
  DOMAIN_RISK_LABELS,
  IMPACT_TIER_LABELS,
  matchesImpactFilter,
  type CaseImpactSummary,
  type ImpactFilter,
} from "@/lib/impact";
import {
  FINDING_TYPES,
  findingTypeMeta,
  primaryFindingType,
  type FindingObservation,
  type FindingTypeId,
} from "@/lib/domain/finding-types";
import {
  EPISTEMIC_LABELS,
  STATUS_LABELS,
  type CaseStatus,
  type EpistemicClass,
  type EvidenceBlockKind,
} from "@/lib/ledger-labels";
import { paperMatcher, type PaperIdentifierCarrier } from "@/lib/domain/paper-id";
import {
  TRIAGE_PRESETS,
  type TriagePresetId,
} from "@/lib/domain/finding-brief";
import { ChevronDown, Search, X } from "lucide-react";
import styles from "./Explorer.module.css";
import {
  commentKinds,
  paperLink,
  type CommentKind,
} from "@/lib/community";
import { methods, normalizeIdentifier, type ProofMethod } from "@/lib/proof";
import { searchIdentifier } from "@/lib/domain/paper-directory";

export type ExplorerCase = {
  path: string;
  group: string;
  version: string;
  eligible: boolean;
  lead: string;
  boundary: string;
  revisionHash?: string | null | undefined;
  revisionNote?: string | null | undefined;
  response?: string | null | undefined;
  source: string;
  caseId: string;
  slug: string;
  pbId?: string | undefined;
  origin: "curated" | "bunsen" | "community";
  title?: string | undefined;
  readingTitle: string;
  change?: string | undefined;
  doi: string;
  pmid?: string | undefined;
  pmcid?: string | undefined;
  works: Array<PaperIdentifierCarrier>;
  paperTitle: string;
  journal: string;
  year: number;
  location: string;
  excerpt?: string | undefined;
  question?: string | undefined;
  summary?: string | undefined;
  category?: string | undefined;
  handle?: string | undefined;
  bunsen?: boolean | undefined;
  score?: number | undefined;
  status: CaseStatus;
  epistemicClass: EpistemicClass;
  findingTypes: FindingTypeId[];
  reproductions: number;
  challenges: number;
  commentCount: number;
  impact: CaseImpactSummary;
  evidenceKinds: EvidenceBlockKind[];
  isHeadline?: boolean | undefined;
  isP0?: boolean | undefined;
  proofMethod?: ProofMethod | null | undefined;
  reviews?: ReturnType<typeof reviewStanding> | undefined;
};

export type ExplorerComment = {
  number: number;
  handle: string;
  created: number;
  score?: number | undefined;
  comment: {
    doi: string;
    kind: CommentKind;
    location: string;
    excerpt: string;
    body: string;
    authorDeclared?: boolean | undefined;
    meta?: { paperTitle?: string | undefined; journal?: string | undefined } | undefined;
  };
};

export type ExplorerGroupKey =
  | "all"
  | "executable_math"
  | "data_workbook"
  | "figure_image"
  | "methods_text"
  | "stats"
  | "diagnostic"
  | "counts"
  | "ci"
  | "comments";

export type ExplorerStatusFilter = "all" | "unresolved" | CaseStatus;

export type ExplorerSortMode =
  | "impact"
  | "unread"
  | "citations"
  | "velocity"
  | "newest"
  | "year"
  | "verified"
  | "open";

export type ExplorerInitialFilters = {
  query: string;
  journalFilter: string;
  group: ExplorerGroupKey;
  findingType: "all" | FindingTypeId;
  preset: TriagePresetId;
  sortBy: ExplorerSortMode;
  impactFilter: ImpactFilter;
  method: string;
  review: string;
  kind: "all" | EpistemicClass;
  statusFilter: ExplorerStatusFilter;
  expanded: boolean;
};

const DEFAULT_FILTERS: ExplorerInitialFilters = {
  query: "",
  journalFilter: "",
  group: "all",
  findingType: "all",
  preset: "all",
  sortBy: "impact",
  impactFilter: "all",
  method: "",
  review: "",
  kind: "all",
  statusFilter: "all",
  expanded: false,
};

const SR_ONLY_STYLE: React.CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clipPath: "inset(50%)",
  whiteSpace: "nowrap",
  border: 0,
};

function includesQuery(text: string, query: string) {
  const searchable = text.toLowerCase();
  return query.split(/\s+/).every((word) => searchable.includes(word));
}

function observationSearchHaystack(obs: FindingObservation): string {
  return [
    obs.id,
    obs.title,
    obs.lead,
    obs.doi,
    obs.pmcid ?? "",
    obs.pmid ? "pmid:" + obs.pmid : "",
    obs.journal,
    obs.year > 0 ? String(obs.year) : "",
    obs.kindLabel,
    obs.searchText,
    ...(obs.priorWork ?? []),
    ...obs.findingTypes.map((id) => {
      const meta = findingTypeMeta(id);
      return `${meta.label} ${meta.searchHints}`;
    }),
  ].join(" ");
}

const reviewLabels = {
  independent: "Independent human match",
  human: "Human review",
  automated: "AI review",
  pending: "Open without a recorded review",
};

function legacyMethodGroup(method: string): "stats" | "diagnostic" | "counts" | "ci" {
  if (["t", "F", "chi2", "r", "z", "eta", "fisher2x2", "oddsRatio2x2"].includes(method)) {
    return "stats";
  }
  if (["accuracyRange", "f1Bound", "ppv", "npv"].includes(method)) {
    return "diagnostic";
  }
  if (["frequency", "grim", "percent", "sum", "sum4"].includes(method)) {
    return "counts";
  }
  return "ci";
}

function matchesGroup(c: ExplorerCase, group: ExplorerGroupKey): boolean {
  if (group === "all") return true;
  if (group === "comments") return false;
  if (
    group === "executable_math" ||
    group === "data_workbook" ||
    group === "figure_image" ||
    group === "methods_text"
  ) {
    return c.evidenceKinds.includes(group);
  }
  return Boolean(c.proofMethod && legacyMethodGroup(c.proofMethod) === group);
}

function matchesExplorerPreset(c: ExplorerCase, preset: TriagePresetId): boolean {
  switch (preset) {
    case "all":
      return true;
    case "headline":
      return Boolean(c.isHeadline);
    case "p0":
      return Boolean(c.isP0);
    case "cited":
      return (c.impact.totalCitations ?? 0) >= 100;
    case "figures":
      return c.evidenceKinds.includes("figure_image");
    case "needs-check":
      return c.status === "open" && c.reproductions === 0 && c.challenges === 0;
  }
}

function orderScore(c: ExplorerCase): number {
  if (c.origin === "community") return 100000 + (parseInt(c.slug.replace(/\D/g, ""), 10) || 0);
  if (c.pbId) return 50000 + (parseInt(c.pbId.replace(/\D/g, ""), 10) || 0);
  return c.year * 10;
}

const SHORT_STATUS: Record<CaseStatus, string> = {
  open: "Open",
  reproduced: "Match reported",
  disputed: "Disputed",
  overturned: "Overturned",
  withdrawn: "Withdrawn",
  corrected: "Corrected",
  retracted: "Retracted",
};

function statusPillClass(status: CaseStatus) {
  if (status === "disputed" || status === "overturned" || status === "withdrawn") {
    return "pill pill-challenge";
  }
  if (status === "reproduced") return "pill pill-verified";
  if (status === "corrected") return "pill pill-corrected";
  if (status === "retracted") return "pill pill-retracted";
  return "pill";
}

function statusDotClass(status: CaseStatus) {
  if (status === "reproduced") return "tracker-dot dot-verified";
  if (status === "disputed" || status === "overturned" || status === "withdrawn") {
    return "tracker-dot dot-challenge";
  }
  if (status === "corrected") return "tracker-dot dot-corrected";
  if (status === "retracted") return "tracker-dot dot-retracted";
  return "tracker-dot dot-open";
}

const EMPTY_OBSERVATIONS: FindingObservation[] = [];
const EMPTY_COMMENTS: ExplorerComment[] = [];
const EMPTY_STRINGS: string[] = [];

export function Explorer({
  cases: allCases,
  comments,
  commentCount,
  commentJournals = EMPTY_STRINGS,
  observations,
  observationsComplete = true,
  observationCounts,
  observationJournals = EMPTY_STRINGS,
  initialFilters = DEFAULT_FILTERS,
  outstandingCount,
  statusCounts,
  outcomesClassName,
}: {
  cases: ExplorerCase[];
  comments?: ExplorerComment[] | undefined;
  commentCount?: number | undefined;
  commentJournals?: string[] | undefined;
  observations?: FindingObservation[] | undefined;
  observationsComplete?: boolean | undefined;
  observationCounts?: Partial<Record<FindingTypeId, number>> | undefined;
  observationJournals?: string[] | undefined;
  initialFilters?: ExplorerInitialFilters | undefined;
  outstandingCount?: number | undefined;
  statusCounts?: Array<{ status: CaseStatus; total: number }> | undefined;
  outcomesClassName?: string | undefined;
}) {
  const following = useList();
  const [followingUnread, setFollowingUnread] = useState(0);
  const openedTargets = useMemo(
    () => allCases.map((c) => ({ path: c.path, hash: c.revisionHash, title: c.readingTitle })),
    [allCases],
  );
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    const sync = () => setFollowingUnread(syncFollowingUnread(allCases, true));
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener(followingKey, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(followingKey, sync);
    };
  }, [allCases]);
  useEffect(() => {
    const sync = () => setOpened(readOpened(openedTargets));
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener(openedEvent, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(openedEvent, sync);
    };
  }, [openedTargets]);

  const [loadedObservations, setLoadedObservations] = useState<FindingObservation[] | undefined>(
    observations,
  );
  const [obsFullLoaded, setObsFullLoaded] = useState<boolean>(
    Boolean(observations !== undefined && observationsComplete),
  );
  const [obsLoading, setObsLoading] = useState(false);
  const [obsError, setObsError] = useState(false);
  const obsFetchRef = useRef<Promise<void> | null>(null);

  const [loadedComments, setLoadedComments] = useState<ExplorerComment[] | undefined>(comments);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState(false);
  const commentsFetchRef = useRef<Promise<void> | null>(null);

  const ensureObservations = useCallback(() => {
    if (obsFullLoaded || obsFetchRef.current) return;
    setObsError(false);
    setObsLoading(true);
    obsFetchRef.current = (async () => {
      try {
        const res = await fetch("/api/home-data?part=observations");
        if (!res.ok) {
          setObsError(true);
          return;
        }
        const data = (await res.json()) as { observations?: FindingObservation[] };
        if (Array.isArray(data.observations)) {
          setLoadedObservations(data.observations);
          setObsFullLoaded(true);
          setObsError(false);
        } else {
          setObsError(true);
        }
      } catch {
        setObsError(true);
      } finally {
        setObsLoading(false);
        obsFetchRef.current = null;
      }
    })();
  }, [obsFullLoaded]);

  const ensureComments = useCallback(() => {
    if (loadedComments !== undefined || commentsFetchRef.current) return;
    setCommentsError(false);
    setCommentsLoading(true);
    commentsFetchRef.current = (async () => {
      try {
        const res = await fetch("/api/home-data?part=comments");
        if (!res.ok) {
          setCommentsError(true);
          return;
        }
        const data = (await res.json()) as { comments?: ExplorerComment[] };
        if (Array.isArray(data.comments)) {
          setLoadedComments(data.comments);
          setCommentsError(false);
        } else {
          setCommentsError(true);
        }
      } catch {
        setCommentsError(true);
      } finally {
        setCommentsLoading(false);
        commentsFetchRef.current = null;
      }
    })();
  }, [loadedComments]);

  const [copy, setCopy] = useState({ key: "", message: "" });
  const [expanded, setExpanded] = useState(initialFilters.expanded);
  const [kind, setKind] = useState<"all" | EpistemicClass>(initialFilters.kind);
  const [method, setMethod] = useState(initialFilters.method);
  const [review, setReview] = useState(initialFilters.review);
  const available = useMemo(
    () =>
      Object.entries(methods)
        .flatMap(([key, [label]]) => {
          const count = allCases.filter((c) => c.proofMethod === key).length;
          return count ? [{ key, label, count }] : [];
        })
        .toSorted((a, b) => a.label.localeCompare(b.label)),
    [allCases],
  );
  const [query, set] = useState(initialFilters.query);
  const [group, setGroup] = useState<ExplorerGroupKey>(initialFilters.group);
  const [findingType, setFindingType] = useState<"all" | FindingTypeId>(initialFilters.findingType);
  const [preset, setPreset] = useState<TriagePresetId>(initialFilters.preset);
  const [statusFilter, setStatusFilter] = useState<ExplorerStatusFilter>(initialFilters.statusFilter);
  const [impactFilter, setImpactFilter] = useState<ImpactFilter>(initialFilters.impactFilter);
  const [journalFilter, setJournalFilter] = useState(initialFilters.journalFilter);
  const [sortBy, setSortBy] = useState<ExplorerSortMode>(initialFilters.sortBy);
  const searchKey = JSON.stringify([
    method,
    review,
    kind,
    group,
    findingType,
    preset,
    impactFilter,
    journalFilter,
    sortBy,
    statusFilter,
    query,
  ]);
  const [page, setPage] = useState({ key: "", limit: 24 });
  const limit = page.key === searchKey ? page.limit : 24;

  const didMountRef = useRef(false);
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    const url = new URL(window.location.href);
    const filters = {
      method,
      review,
      kind: kind === "all" ? "" : kind,
      group: group === "all" ? "" : group,
      type: findingType === "all" ? "" : findingType,
      preset: preset === "all" ? "" : preset,
      impact: impactFilter === "all" ? "" : impactFilter,
      journal: journalFilter,
      status: statusFilter === "all" ? "" : statusFilter,
      sort: sortBy === "impact" ? "" : sortBy,
    };
    for (const [key, value] of Object.entries(filters)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    if (query) url.searchParams.set("q", query);
    else url.searchParams.delete("q");
    if (window.location.href !== url.href) {
      window.history.replaceState(window.history.state, "", url);
    }
  }, [
    method,
    review,
    kind,
    group,
    findingType,
    preset,
    impactFilter,
    journalFilter,
    sortBy,
    statusFilter,
    query,
  ]);

  const activeObservations = loadedObservations ?? EMPTY_OBSERVATIONS;
  const activeComments = loadedComments ?? EMPTY_COMMENTS;
  const totalCommentCount = loadedComments ? loadedComments.length : (commentCount ?? 0);

  const journals = useMemo(() => {
    const setJ = new Set<string>();
    for (const c of allCases) if (c.journal) setJ.add(c.journal);
    for (const j of commentJournals) if (j) setJ.add(j);
    for (const c of activeComments) if (c.comment.meta?.journal) setJ.add(c.comment.meta.journal);
    for (const j of observationJournals) if (j) setJ.add(j);
    for (const o of activeObservations) if (o.journal) setJ.add(o.journal);
    return [...setJ].toSorted((a, b) => a.localeCompare(b));
  }, [allCases, commentJournals, activeComments, observationJournals, activeObservations]);

  const q = normalizeIdentifier(query).toLowerCase();
  const directId = searchIdentifier(query);
  const caseOnlyFiltersActive = Boolean(
    method ||
      review ||
      kind !== "all" ||
      group !== "all" ||
      preset !== "all" ||
      impactFilter !== "all" ||
      statusFilter !== "all",
  );

  const showObservations =
    group !== "comments" &&
    !caseOnlyFiltersActive &&
    (findingType !== "all" || Boolean(q));

  useEffect(() => {
    const matchesInitialObsSlice =
      loadedObservations !== undefined &&
      findingType === initialFilters.findingType &&
      query === initialFilters.query &&
      journalFilter === initialFilters.journalFilter;
    if (showObservations && !obsFullLoaded && !obsError && !matchesInitialObsSlice) {
      ensureObservations();
    }
  }, [
    showObservations,
    obsFullLoaded,
    obsError,
    loadedObservations,
    findingType,
    query,
    journalFilter,
    initialFilters.findingType,
    initialFilters.query,
    initialFilters.journalFilter,
    ensureObservations,
  ]);

  useEffect(() => {
    if (group === "comments" && loadedComments === undefined && !commentsError) {
      ensureComments();
    }
  }, [group, loadedComments, commentsError, ensureComments]);

  const baseMatchingCases = useMemo(() => {
    if (group === "comments") return [];
    const match = directId ? paperMatcher(directId) : null;
    return allCases.filter((c) => {
      if (method && c.proofMethod !== method) return false;
      if (review && !c.reviews) return false;
      if (
        review === "pending" &&
        (c.status !== "open" ||
          c.reviews?.human ||
          c.reviews?.automated ||
          c.reproductions ||
          c.challenges)
      ) {
        return false;
      }
      if (review === "independent" && (c.status !== "reproduced" || !c.reviews?.independent)) {
        return false;
      }
      if (review === "human" && !c.reviews?.human) return false;
      if (review === "automated" && !c.reviews?.automated) return false;
      if (!matchesGroup(c, group)) return false;
      if (!matchesExplorerPreset(c, preset)) return false;
      if (!matchesImpactFilter(c.impact, impactFilter)) return false;
      if (journalFilter && c.journal !== journalFilter) return false;
      if (statusFilter === "unresolved") {
        if (!["open", "disputed", "reproduced"].includes(c.status)) return false;
      } else if (statusFilter !== "all" && c.status !== statusFilter) {
        return false;
      }
      if (kind !== "all" && c.epistemicClass !== kind) return false;
      if (match) return match(c);
      if (!q) return true;
      return includesQuery(
        [
          c.caseId,
          c.slug,
          c.pbId || "",
          c.title || "",
          c.readingTitle,
          c.lead,
          c.group,
          c.journal,
          c.doi,
          c.pmid ? "PMID:" + c.pmid : "",
          c.pmcid || "",
          c.category || "",
          c.paperTitle,
          c.location,
          c.excerpt || "",
          c.question || "",
          c.summary || "",
          c.handle || "",
          c.bunsen ? "Bunsen" : "",
          IMPACT_TIER_LABELS[c.impact.impactTier],
          DOMAIN_RISK_LABELS[c.impact.domainRisk],
          c.findingTypes.map((t) => findingTypeMeta(t).label).join(" "),
          c.year,
        ].join(" "),
        q,
      );
    });
  }, [
    allCases,
    method,
    review,
    kind,
    group,
    preset,
    impactFilter,
    journalFilter,
    statusFilter,
    q,
    directId,
  ]);

  const baseMatchingObservations = useMemo(() => {
    if (group === "comments" || caseOnlyFiltersActive) return [];
    const directLower = directId ? normalizeIdentifier(directId).toLowerCase() : "";
    return activeObservations.filter((obs) => {
      if (journalFilter && obs.journal !== journalFilter) return false;
      if (directLower) {
        const ids = [
          normalizeIdentifier(obs.doi).toLowerCase(),
          obs.pmcid?.toLowerCase() || "",
          obs.pmid ? `pmid:${obs.pmid.toLowerCase()}` : "",
          obs.pmid?.toLowerCase() || "",
        ];
        return ids.includes(directLower);
      }
      if (!q) return true;
      return includesQuery(observationSearchHaystack(obs), q);
    });
  }, [activeObservations, group, caseOnlyFiltersActive, journalFilter, directId, q]);

  const typeCounts = useMemo(() => {
    const counts = new Map<FindingTypeId, number>();
    const usePrecomputedObsCounts =
      !obsFullLoaded &&
      Boolean(observationCounts) &&
      group !== "comments" &&
      !caseOnlyFiltersActive &&
      !journalFilter &&
      !q &&
      !directId;
    for (const item of FINDING_TYPES) {
      const caseHits = baseMatchingCases.filter((c) => c.findingTypes.includes(item.id)).length;
      const obsHits = usePrecomputedObsCounts
        ? (observationCounts?.[item.id] ?? 0)
        : baseMatchingObservations.filter((o) => o.findingTypes.includes(item.id)).length;
      counts.set(item.id, caseHits + obsHits);
    }
    return counts;
  }, [
    obsFullLoaded,
    observationCounts,
    group,
    caseOnlyFiltersActive,
    journalFilter,
    q,
    directId,
    baseMatchingCases,
    baseMatchingObservations,
  ]);

  const matchingCases = useMemo(() => {
    const list =
      findingType === "all"
        ? baseMatchingCases
        : baseMatchingCases.filter((c) => c.findingTypes.includes(findingType));
    return list.toSorted((a, b) => {
      if (sortBy === "impact") {
        return compareImpact(a.impact, b.impact) || orderScore(b) - orderScore(a);
      }
      if (sortBy === "unread") {
        return (
          Number(opened.has(a.path)) - Number(opened.has(b.path)) ||
          compareImpact(a.impact, b.impact) ||
          orderScore(b) - orderScore(a)
        );
      }
      if (sortBy === "citations") {
        return (
          (b.impact.totalCitations ?? -1) - (a.impact.totalCitations ?? -1) ||
          compareImpact(a.impact, b.impact)
        );
      }
      if (sortBy === "velocity") {
        return (
          (b.impact.citationsPerYear ?? -1) - (a.impact.citationsPerYear ?? -1) ||
          compareImpact(a.impact, b.impact)
        );
      }
      if (sortBy === "year") return b.year - a.year || compareImpact(a.impact, b.impact);
      if (sortBy === "verified") {
        return b.reproductions - a.reproductions || compareImpact(a.impact, b.impact);
      }
      if (sortBy === "open") {
        return (
          Number(a.status !== "open") - Number(b.status !== "open") ||
          a.reproductions + a.challenges - (b.reproductions + b.challenges) ||
          compareImpact(a.impact, b.impact)
        );
      }
      return orderScore(b) - orderScore(a);
    });
  }, [baseMatchingCases, findingType, sortBy, opened]);

  const matchingObservations = useMemo(() => {
    if (!showObservations) return [];
    const list =
      findingType === "all"
        ? baseMatchingObservations
        : baseMatchingObservations.filter((o) => o.findingTypes.includes(findingType));
    if (sortBy === "year") {
      return list.toSorted((a, b) => b.year - a.year || b.date.localeCompare(a.date));
    }
    return list;
  }, [showObservations, baseMatchingObservations, findingType, sortBy]);

  const matchingComments = useMemo(() => {
    if (group !== "comments") return [];
    return activeComments.filter(({ comment, handle, number }) => {
      if (journalFilter && (comment.meta?.journal || "") !== journalFilter) {
        return false;
      }
      if (directId) return normalizeIdentifier(comment.doi).toLowerCase() === directId.toLowerCase();
      if (!q) return true;
      return includesQuery(
        [
          comment.doi,
          comment.meta?.paperTitle || "",
          comment.meta?.journal || "",
          comment.location,
          comment.excerpt,
          comment.body,
          commentKinds[comment.kind] || "",
          handle,
          "D-" + number,
        ].join(" "),
        q,
      );
    });
  }, [activeComments, group, journalFilter, q, directId]);

  const hasFilters = Boolean(
    method ||
      review ||
      q ||
      kind !== "all" ||
      impactFilter !== "all" ||
      journalFilter ||
      statusFilter !== "all" ||
      group !== "all" ||
      findingType !== "all" ||
      preset !== "all",
  );
  const visibleCases = matchingCases.slice(0, limit);
  const remainingSlots = Math.max(0, limit - visibleCases.length);
  const visibleObservations = matchingObservations.slice(0, remainingSlots);
  const totalMatches =
    matchingCases.length + matchingObservations.length + matchingComments.length;
  const shownCount =
    group === "comments"
      ? Math.min(limit, matchingComments.length)
      : visibleCases.length + visibleObservations.length;
  const activeTypeMeta = findingType === "all" ? null : findingTypeMeta(findingType);
  const journalKey = journalFilter ? "Journal · " + journalFilter : "";
  const journalFollowed = Boolean(journalKey && following.list[journalKey]);

  function selectStatusLink(event: React.MouseEvent<HTMLAnchorElement>, nextStatus: ExplorerStatusFilter) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    if (group === "comments") setGroup("all");
    setStatusFilter((prev) => (prev === nextStatus ? "all" : nextStatus));
    setExpanded(true);
  }

  function download() {
    const rows = matchingCases.map((c) => ({
      caseId: c.caseId,
      finding: c.readingTitle,
      summary: c.lead,
      limit: c.boundary,
      findingTypes: c.findingTypes,
      status: SHORT_STATUS[c.status],
      revision: c.change,
      revisionHash: c.revisionHash ?? null,
      revisionNote: c.revisionNote ?? null,
      response: c.response ?? null,
      location: c.location,
      paper: c.paperTitle,
      doi: c.doi,
      journal: c.journal,
      year: c.year || null,
      source: c.source,
      url: new URL(c.path, window.location.origin).href,
    }));
    const obsRows = matchingObservations.map((o) => ({
      id: o.id,
      kind: o.kind,
      finding: o.title,
      summary: o.lead,
      findingTypes: o.findingTypes,
      doi: o.doi,
      journal: o.journal,
      year: o.year || null,
      notes: o.noteCount,
      url: new URL(o.path, window.location.origin).href,
    }));
    const payload = obsRows.length
      ? { retrieved: new Date().toISOString(), results: rows, observations: obsRows }
      : { retrieved: new Date().toISOString(), results: rows };
    const file = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = "pubbug-findings.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  return (
    <>
      {typeof outstandingCount === "number" && statusCounts && (
        <div className={outcomesClassName} role="group" aria-label="Case outcomes">
          <a
            href="/cases?status=unresolved"
            aria-current={statusFilter === "unresolved" ? "true" : undefined}
            onClick={(event) => selectStatusLink(event, "unresolved")}
          >
            {outstandingCount} unresolved
          </a>
          {statusCounts.map(({ status, total }) => (
            <a
              key={status}
              href={"/cases?status=" + status}
              aria-current={statusFilter === status ? "true" : undefined}
              onClick={(event) => selectStatusLink(event, status)}
            >
              {total} {status}
            </a>
          ))}
        </div>
      )}
      <section
        id="findings"
        className={`tracker-section ${styles.explorerWrap}`}
        aria-labelledby="findings-heading"
      >
        <h2 id="findings-heading" style={SR_ONLY_STYLE}>
          Public cases
        </h2>
        <div className="tracker-box">
          <div className="tracker-toolbar">
            <div className="tracker-toolbar-top">
              <div className="tracker-tabs" role="group" aria-label="Section filter">
                <button
                  type="button"
                  aria-pressed={group !== "comments"}
                  className={group !== "comments" ? "tracker-tab active" : "tracker-tab"}
                  onClick={() => {
                    if (group === "comments") setGroup("all");
                  }}
                >
                  Cases ({allCases.length})
                </button>
                <button
                  type="button"
                  aria-pressed={group === "comments"}
                  className={group === "comments" ? "tracker-tab active" : "tracker-tab"}
                  onMouseEnter={ensureComments}
                  onFocus={ensureComments}
                  onClick={() => {
                    ensureComments();
                    setGroup("comments");
                    setFindingType("all");
                    setMethod("");
                    setReview("");
                    setStatusFilter("all");
                    setPreset("all");
                    setImpactFilter("all");
                    setKind("all");
                  }}
                >
                  Discussions ({totalCommentCount})
                </button>
              </div>
              <div className="tracker-search">
                <Search size={15} aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Search cases and discussions"
                  placeholder="Search by paper, journal or case ID"
                  value={query}
                  onFocus={ensureObservations}
                  onChange={(e) => {
                    if (e.target.value.trim()) ensureObservations();
                    set(e.target.value);
                  }}
                />
                {query && (
                  <button
                    type="button"
                    className="tracker-search-clear"
                    aria-label="Clear search"
                    onClick={() => set("")}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {activeTypeMeta && group !== "comments" && (
              <div className={styles.typeBanner}>
                <p>
                  <strong>{activeTypeMeta.label}:</strong> {activeTypeMeta.description}
                </p>
                {activeTypeMeta.id === "rng" && (
                  <div className={styles.typeBannerLinks}>
                    <a href="/observations?type=rng">Observations view</a>
                    <a href="/investigations/blacklight">Blacklight replays</a>
                  </div>
                )}
              </div>
            )}

            <div className="tracker-toolbar-bottom">
              <div className="tracker-summary" role="status">
                <span>
                  {group === "comments"
                    ? commentsLoading
                      ? "Loading discussion posts…"
                      : `${shownCount} of ${totalMatches} discussion posts`
                    : matchingObservations.length > 0 && matchingCases.length > 0
                      ? `${shownCount} of ${totalMatches} findings (${matchingCases.length} ${matchingCases.length === 1 ? "case" : "cases"} · ${matchingObservations.length} ${matchingObservations.length === 1 ? "observation" : "observations"})`
                      : matchingObservations.length > 0
                        ? `${shownCount} of ${matchingObservations.length} ${matchingObservations.length === 1 ? "observation" : "observations"}`
                        : `${visibleCases.length} of ${matchingCases.length} ${matchingCases.length === 1 ? "case" : "cases"}`}
                </span>
                {hasFilters && (
                  <button
                    type="button"
                    className="tracker-clear"
                    onClick={() => {
                      set("");
                      setSortBy("impact");
                      setImpactFilter("all");
                      setGroup("all");
                      setFindingType("all");
                      setKind("all");
                      setPreset("all");
                      setMethod("");
                      setReview("");
                      setStatusFilter("all");
                      setJournalFilter("");
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
              <button
                type="button"
                className={styles.filterBtn}
                aria-controls="case-filters"
                aria-expanded={expanded}
                onMouseEnter={ensureObservations}
                onFocus={ensureObservations}
                onClick={() => {
                  if (!expanded) ensureObservations();
                  setExpanded(!expanded);
                }}
              >
                <span>{expanded ? "Hide filters" : "Filter and sort"}</span>
                <ChevronDown
                  size={14}
                  aria-hidden="true"
                  className={styles.filterChevron}
                  data-open={expanded ? "true" : "false"}
                />
              </button>
            </div>
            <div id="case-filters" hidden={!expanded}>
              {group !== "comments" && (
                <div
                  className={styles.typeRail}
                  role="group"
                  aria-label="Filter by finding type"
                >
                  <button
                    type="button"
                    aria-pressed={findingType === "all"}
                    className={styles.typeChip}
                    onClick={() => setFindingType("all")}
                  >
                    <span>All types</span>
                    <span className={styles.typeCount}>{baseMatchingCases.length}</span>
                  </button>
                  {FINDING_TYPES.map((item) => {
                    const total = typeCounts.get(item.id) ?? 0;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        title={item.description}
                        aria-pressed={findingType === item.id}
                        className={styles.typeChip}
                        onMouseEnter={ensureObservations}
                        onFocus={ensureObservations}
                        onClick={() => {
                          const next = findingType === item.id ? "all" : item.id;
                          if (next !== "all") ensureObservations();
                          setFindingType(next);
                        }}
                      >
                        <span>{item.label}</span>
                        <span className={styles.typeCount}>{total}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {group !== "comments" && (
                <div className="preset-strip" role="group" aria-label="Triage presets">
                  {TRIAGE_PRESETS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      title={item.description}
                      aria-pressed={preset === item.id}
                      className={preset === item.id ? "preset-chip active" : "preset-chip"}
                      onClick={() => setPreset(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="tracker-filters">
                {group !== "comments" && (
                  <>
                    <select
                      aria-label="Filter by evidence"
                      value={group}
                      onChange={(e) => setGroup(e.target.value as ExplorerGroupKey)}
                    >
                      <option value="all">Any evidence format</option>
                      <option value="executable_math">Math &amp; stats</option>
                      <option value="data_workbook">Source data</option>
                      <option value="figure_image">Figures</option>
                      <option value="methods_text">Methods &amp; text</option>
                    </select>
                    <select
                      aria-label="Filter by calculation"
                      value={method}
                      onChange={(e) => setMethod(e.target.value)}
                    >
                      <option value="">Any calculation</option>
                      {available.map(({ key, label, count }) => (
                        <option key={key} value={key}>
                          {label} ({count})
                        </option>
                      ))}
                      {method && !available.some((item) => item.key === method) && (
                        <option value={method}>{methods[method as ProofMethod][0]} (0)</option>
                      )}
                    </select>
                    <select
                      aria-label="Filter by review"
                      value={review}
                      onChange={(e) => setReview(e.target.value)}
                    >
                      <option value="">Any review history</option>
                      {Object.entries(reviewLabels).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                {group !== "comments" && (
                  <select
                    aria-label="Basis of finding"
                    value={kind}
                    onChange={(e) => setKind(e.target.value as typeof kind)}
                  >
                    <option value="all">All bases</option>
                    {Object.entries(EPISTEMIC_LABELS).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  hidden={group === "comments"}
                  aria-label="Filter by impact"
                  value={impactFilter}
                  onChange={(e) => setImpactFilter(e.target.value as ImpactFilter)}
                >
                  <option value="all">All impact</option>
                  <option value="high">High impact</option>
                  <option value="major">Major impact</option>
                  <option value="bounded">Bounded impact</option>
                  <option value="core">Core claim overturned</option>
                </select>
                <select
                  aria-label="Filter by journal"
                  value={journalFilter}
                  onChange={(e) => setJournalFilter(e.target.value)}
                >
                  <option value="">All journals ({journals.length})</option>
                  {journals.map((j) => (
                    <option key={j} value={j}>
                      {j}
                    </option>
                  ))}
                </select>
                <select
                  hidden={group === "comments"}
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as ExplorerStatusFilter)}
                >
                  <option value="all">All statuses</option>
                  <option value="unresolved">Unresolved</option>
                  {Object.entries(SHORT_STATUS).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  hidden={group === "comments"}
                  aria-label="Sort findings"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as ExplorerSortMode)}
                >
                  <option value="impact">Estimated impact</option>
                  <option value="unread">Unread first</option>
                  <option value="citations">Most cited</option>
                  <option value="velocity">Citations / year</option>
                  <option value="open">Awaiting review first</option>
                  <option value="verified">Most reported matches</option>
                  <option value="newest">Featured first</option>
                  <option value="year">Publication year</option>
                </select>
              </div>
              {group !== "comments" && (
                <p style={{ margin: "0 14px 12px", fontSize: 14 }}>
                  {review && !allCases.some((c) => c.reviews)
                    ? "Review history is unavailable. Clear the review filter to see saved findings."
                    : "A review can agree or disagree. An independent human match means another person reproduced this result. The match applies only to that result."}{" "}
                  <a href="/tools">Check your own numbers</a>
                </p>
              )}
              <div className="result-tools">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(window.location.href);
                      setCopy({ key: searchKey, message: "Link copied" });
                    } catch {
                      setCopy({ key: searchKey, message: "Copy the address from your browser." });
                    }
                  }}
                >
                  Copy search link
                </button>
                {(matchingCases.length > 0 || matchingObservations.length > 0) && (
                  <button type="button" onClick={download}>
                    Download {matchingCases.length + matchingObservations.length}{" "}
                    {matchingCases.length + matchingObservations.length === 1
                      ? "finding"
                      : "findings"}{" "}
                    (JSON)
                  </button>
                )}
                {matchingCases.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      recordCount("random_click");
                      const seen = readOpened(
                        matchingCases.map((c) => ({
                          path: c.path,
                          hash: c.revisionHash,
                          title: c.readingTitle,
                        })),
                      );
                      const pool = matchingCases.filter((c) => !seen.has(c.path));
                      const pick = pool[Math.floor(Math.random() * pool.length)];
                      if (pick) window.location.assign(pick.path);
                      else setCopy({ key: searchKey, message: "You’ve opened all matching cases." });
                    }}
                  >
                    Random unread
                  </button>
                )}
                {journalFilter && (
                  <button
                    type="button"
                    aria-pressed={journalFollowed}
                    onClick={() => {
                      if (journalFollowed) following.save(journalKey);
                      else if (
                        following.save(
                          journalKey,
                          allCases
                            .filter((x) => x.journal === journalFilter)
                            .map((x) => x.version),
                        )
                      ) {
                        recordCount("follow");
                      }
                    }}
                  >
                    {journalFollowed ? `Following ${journalFilter}` : `Follow ${journalFilter}`}
                  </button>
                )}
                <a href="/?following=1">
                  {followingUnread > 0 ? `Following (${followingUnread})` : "Following"}
                </a>
                <span role="status">{copy.key === searchKey && copy.message}</span>
              </div>
              <details className="impact-explainer" hidden={group === "comments"}>
                <summary>How impact tiers and sorting work</summary>
                <p>
                  PubBug estimates how much a finding could change a conclusion. The ranking also weighs
                  citations and possible effects on care or guidelines. A higher rank tells you where to
                  look first. It doesn’t tell you whether the finding is correct.
                </p>
              </details>
            </div>
          </div>

          {directId && (
            <div className="tracker-direct-bar">
              <span>
                Paper identifier <code>{directId}</code>
              </span>
              <a href={paperLink(directId)}>Open paper record</a>
            </div>
          )}

          <div className="tracker-list">
            {visibleCases.map((c) => {
              const isCommunityProof = c.origin === "community" && c.slug.startsWith("C-");
              const pendingMatch = c.status === "reproduced" && !c.reviews?.independent;
              const cue = pendingMatch ? "open" : c.status;
              const pendingReview =
                c.status === "open" &&
                c.reviews &&
                !c.reviews.human &&
                !c.reviews.agentReports;
              const statusLabel = pendingReview
                ? "Awaiting human review"
                : c.status === "reproduced" && c.reviews
                  ? c.reproductions === 1
                    ? "1 match"
                    : c.reproductions + " matches"
                  : c.status === "disputed" && c.challenges > 1
                    ? `${SHORT_STATUS[c.status]} · ${c.challenges}`
                    : SHORT_STATUS[c.status];
              return (
                <article key={c.caseId + "-" + c.slug} className="tracker-row">
                  <span
                    className={statusDotClass(cue)}
                    title={STATUS_LABELS[c.status]}
                    aria-hidden="true"
                  />
                  <div className="tracker-main">
                    <h3>
                      <a href={c.path}>{c.readingTitle}</a>
                    </h3>
                    {c.lead && <p className="tracker-snippet">{c.lead.split("\n")[0]}</p>}
                    {c.change && (
                      <a href={c.path + "#revision"}>
                        <strong>{c.change}</strong>
                      </a>
                    )}
                    {c.boundary && c.boundary !== c.lead && (
                      <p className={styles.boundary}>{c.boundary}</p>
                    )}
                    {c.response && (
                      <p>
                        <strong>Response</strong> · {c.response}
                      </p>
                    )}
                    <div className="tracker-meta">
                      {c.doi && (
                        <a
                          className="case-source-link"
                          title={c.paperTitle}
                          href={paperLink(c.doi)}
                        >
                          {[c.journal, c.year || null].filter(Boolean).join(" · ") || "Paper record"}
                        </a>
                      )}
                      {c.proofMethod && <span>· {methods[c.proofMethod][0]}</span>}
                      {(c.status !== "open" ||
                        !c.reviews ||
                        c.reviews.human > 0 ||
                        c.reviews.agentReports > 0) && (
                        <span>{reviewSummary(c.reviews ?? null, c.status === "reproduced")}</span>
                      )}
                      {c.origin === "community" && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{c.handle ? `@${c.handle}` : "Anonymous"}</span>
                        </>
                      )}
                      {c.commentCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {c.commentCount} case comment{c.commentCount === 1 ? "" : "s"}
                          </span>
                        </>
                      )}
                      {opened.has(c.path) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Read</span>
                        </>
                      )}
                    </div>
                    <div className="tracker-control result-actions">
                      <a href={c.path + "#case-evidence"}>Sources</a>
                      {c.eligible && <a href={c.path + "#verify"}>Review</a>}
                      <QuickFollowButton
                        state={following}
                        item={c}
                        items={allCases}
                        className={following.list[c.path] ? "run watched" : "run"}
                      />
                    </div>
                  </div>
                  {isCommunityProof && (
                    <div className="tracker-control">
                      <ReaderVote number={Number(c.slug.slice(2))} score={c.score} />
                    </div>
                  )}
                  <span className={statusPillClass(cue) + " tracker-status"}>{statusLabel}</span>
                </article>
              );
            })}

            {visibleObservations.length > 0 && visibleCases.length > 0 && (
              <div className={styles.obsDivider}>
                <strong>Paper &amp; workbook observations ({matchingObservations.length})</strong>
                <span>
                  These automated observations link to the original paper for verification.
                </span>
              </div>
            )}

            {visibleObservations.map((obs) => (
              <article key={obs.id} className="tracker-row">
                <span className="tracker-dot dot-note" title={obs.kindLabel} aria-hidden="true" />
                <div className="tracker-main">
                  <h3>
                    <a href={obs.path}>{obs.title}</a>
                  </h3>
                  {obs.lead && <p className="tracker-snippet">{obs.lead}</p>}
                  {obs.doi && (
                    <a className="case-source-link" href={obs.paperPath}>
                      {obs.doi}
                    </a>
                  )}
                  <div className="tracker-meta">
                    <span className="tracker-journal">
                      {obs.journal}
                      {obs.year > 0 ? ` · ${obs.year}` : ""}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{findingTypeMeta(primaryFindingType(obs.findingTypes)).label}</span>
                    {obs.noteCount > 1 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{obs.noteCount} observations</span>
                      </>
                    )}
                    {obs.priorWork && obs.priorWork.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Earlier work by {obs.priorWork.join(" and ")}</span>
                      </>
                    )}
                  </div>
                </div>
                <span className="pill tracker-status">{obs.kindLabel}</span>
              </article>
            ))}

            {showObservations && obsLoading && (
              <div className="tracker-empty">
                <p role="status">Loading paper &amp; workbook observations…</p>
              </div>
            )}

            {showObservations && obsError && (
              <div className="tracker-empty" role="alert">
                <p>
                  Could not load observations.{" "}
                  <button type="button" className="run" onClick={ensureObservations}>
                    Retry
                  </button>
                </p>
              </div>
            )}

            {group === "comments" && commentsLoading && (
              <div className="tracker-empty">
                <p role="status">Loading discussion posts…</p>
              </div>
            )}

            {group === "comments" && commentsError && (
              <div className="tracker-empty" role="alert">
                <p>
                  Could not load discussion posts.{" "}
                  <button type="button" className="run" onClick={ensureComments}>
                    Retry
                  </button>
                </p>
              </div>
            )}

            {matchingComments
              .slice(0, limit)
              .map(({ number, comment, handle, created, score }) => {
                const isAuthor = comment.kind === "author-response" || comment.authorDeclared;
                return (
                  <article
                    key={"d-" + number}
                    className={isAuthor ? "tracker-row tracker-row-author" : "tracker-row"}
                  >
                    <span
                      className={isAuthor ? "tracker-dot dot-author" : "tracker-dot dot-note"}
                      aria-hidden="true"
                    />
                    <div className="tracker-main">
                      <h3>
                        <a href={paperLink(comment.doi) + "#comment-" + number}>
                          {comment.meta?.paperTitle || comment.doi}
                        </a>
                      </h3>
                      <p className="tracker-snippet">
                        <b>{comment.location}</b> · {comment.body.slice(0, 160)}
                        {comment.body.length > 160 ? "…" : ""}
                      </p>
                      <div className="tracker-meta">
                        <span className="tracker-id">D-{number}</span>
                        <span aria-hidden="true">·</span>
                        <span>{commentKinds[comment.kind] || "Comment"}</span>
                        <span aria-hidden="true">·</span>
                        <span>{handle ? `@${handle}` : "Anonymous"}</span>
                        <span aria-hidden="true">·</span>
                        <span>{new Date(created).toISOString().slice(0, 10)}</span>
                      </div>
                    </div>
                    <span
                      className={(isAuthor ? "pill pill-author" : "pill") + " tracker-status"}
                    >
                      {commentKinds[comment.kind] || "Note"}
                    </span>
                    <div className="tracker-control">
                      <ReaderVote number={number} score={score} />
                    </div>
                  </article>
                );
              })}

            {!matchingCases.length &&
              !matchingObservations.length &&
              !matchingComments.length &&
              !(group === "comments" && (commentsLoading || commentsError)) &&
              !(showObservations && (obsLoading || obsError)) && (
                <div className="tracker-empty">
                  <p>
                    {group === "comments" ? "No discussion posts match." : "No findings match."}{" "}
                    {query.trim() && (
                      <a href={"/passed?q=" + encodeURIComponent(query.trim())}>
                        Search papers with passed checks
                      </a>
                    )}
                    {directId && (
                      <>
                        {" "}
                        You can{" "}
                        <a href={"/studio?q=" + encodeURIComponent(directId) + "#load"}>
                          load this paper in Studio
                        </a>{" "}
                        or <a href={paperLink(directId)}>open the paper record</a>.
                      </>
                    )}
                  </p>
                </div>
              )}
          </div>

          {totalMatches > limit && (
            <div className="tracker-more">
              <button
                type="button"
                className="run"
                onClick={() => setPage({ key: searchKey, limit: limit + 24 })}
              >
                Show {Math.min(24, totalMatches - limit)} more{" "}
                {group === "comments" ? "posts" : "findings"}
              </button>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
