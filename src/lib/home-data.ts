import type { ExplorerCase, ExplorerComment } from "@/components/Explorer";
import type { Finding } from "@/components/Findings";
import { hasAuthorReply } from "./domain/accountability";
import { buildAssessmentItems } from "./domain/assessments";
import {
  ASSESSMENT_HOME_PAGE_SIZE,
  computeAssessmentFacets,
  DEFAULT_ASSESSMENT_QUERY,
  filterAssessments,
  type AssessmentFacets,
  type AssessmentItem,
} from "./domain/assessments-client";
import { caseReading } from "./domain/case-reading";
import { impactTarget } from "./domain/disputes";
import { filmFor } from "./domain/films";
import { journalLabel, revisionLabel, sourceLinks } from "./domain/finding-context";
import { buildFindingObservations } from "./domain/finding-observations";
import { FINDING_TYPES, type FindingObservation, type FindingTypeId } from "./domain/finding-types";
import { findingVisual } from "./domain/finding-visual";
import {
  HOME_INITIAL_FINDINGS_LIMIT,
  summarizeHomeFindings,
  type HomeFindingsSummary,
} from "./domain/home-findings";
import { rankHome } from "./domain/home-ranking";
import { subscription } from "./domain/investigations";
import { paperDirectory, type PaperRow } from "./domain/paper-directory";
import { reviewStanding } from "./domain/result-check";
import { scopeOfFinding } from "./domain/scope";
import type { CaseImpactSummary } from "./impact";
import { STATUS_LABELS, unifiedCases, type CommunitySnapshot, type UnifiedCase } from "./ledger";
import type { ObservedPaper } from "./paper-observations";
import { getProcessSlot, getProcessWeakMap } from "./process-cache";
import { searchCatalog, searchMetadata, type SearchCatalog } from "./search-metadata";
import { normalizeIdentifier } from "./proof";
import { truncateText } from "./seo";
import { traceFor } from "./trace-index";

type HomeSnapshotBundle = {
  cases: UnifiedCase[];
  findings: Finding[];
  initialFindings: Finding[];
  findingsSummary: HomeFindingsSummary;
  assessments: AssessmentItem[];
  homeAssessments: {
    initialItems: AssessmentItem[];
    initialFacets: AssessmentFacets;
    totalCount: number;
  };
  groups: Partial<Record<UnifiedCase["group"], number>>;
  correctedCount: number;
  retractedCount: number;
  yearBuckets: Array<{ label: string; fullLabel: string; count: number }>;
};

const snapshotBundleCache = getProcessWeakMap<CommunitySnapshot, HomeSnapshotBundle>("home-data:snapshotBundle");
const nullSnapshotBundleSlot = getProcessSlot<HomeSnapshotBundle>("home-data:nullSnapshotBundle");

type ObservedBundle = {
  observations: FindingObservation[];
  homeObservations: FindingObservation[];
  initialHomeObservations: FindingObservation[];
  observationCounts: Record<FindingTypeId, number>;
  observationJournals: string[];
};

const observedBundleCache = getProcessWeakMap<readonly ObservedPaper[], ObservedBundle>("home-data:observedBundle");
type CachedRows = { catalog: SearchCatalog; rows: PaperRow[] };
const rowsCache = getProcessWeakMap<CommunitySnapshot, WeakMap<readonly ObservedPaper[], CachedRows>>("home-data:rows");
const nullSnapshotRowsCache = getProcessWeakMap<readonly ObservedPaper[], CachedRows>("home-data:nullSnapshotRows");

const explorerCasesCache = getProcessWeakMap<CommunitySnapshot, ExplorerCase[]>("home-data:explorerCases");
const nullExplorerCasesSlot = getProcessSlot<ExplorerCase[]>("home-data:nullExplorerCases");

type ExplorerCommentBundle = {
  comments: ExplorerComment[];
  commentCount: number;
  commentJournals: string[];
};

const explorerCommentsCache = getProcessWeakMap<CommunitySnapshot, ExplorerCommentBundle>("home-data:explorerComments");
const EMPTY_COMMENT_BUNDLE: ExplorerCommentBundle = {
  comments: [],
  commentCount: 0,
  commentJournals: [],
};

function buildSnapshotBundle(snapshot: CommunitySnapshot | null): HomeSnapshotBundle {
  const cases = unifiedCases(snapshot);
  const assessments = snapshot ? buildAssessmentItems(snapshot, cases) : [];
  const defaultFiltered = filterAssessments(assessments, DEFAULT_ASSESSMENT_QUERY);
  const initialFacets = computeAssessmentFacets(assessments, DEFAULT_ASSESSMENT_QUERY);
  const catalog = searchCatalog();
  const mapped: Finding[] = cases
    .map((c) => {
      const { context, caution, inactive, impactWithdrawn } = scopeOfFinding(c);
      const reading = caseReading(c);
      const film = filmFor(c);
      const standing = reviewStanding(c, snapshot);
      const change = revisionLabel(c);
      const authorReply = hasAuthorReply(c, snapshot);
      const match = c.status === "reproduced" && !journalLabel(c);
      const walkthrough =
        !film &&
        Boolean(
          findingVisual(c) ||
            (traceFor(c) && !["withdrawn", "overturned", "retracted"].includes(c.baseStatus)),
        );
      const eligible = ["open", "reproduced", "disputed"].includes(c.status) && !c.corrected;
      const title = inactive || impactWithdrawn ? caution : reading.title;
      const lead = inactive || impactWithdrawn || reading.lead === reading.title ? "" : reading.lead;
      const item: Finding = {
        ...subscription(c),
        feed: {
          topics: (searchMetadata(c.doi,catalog)?.topics ?? []).filter(topic=>!/^(humans|male|female|adult|aged|middle aged|child|animals|young adult|adolescent|united states|mice|rats)$/i.test(topic)).slice(0,5),
          dated: Math.max(0,...[c.publishedAt,c.editorialUpdate?.date,...(c.journalEvents ?? []).filter(event=>/correct|retract|errat|response|revis/i.test(event.kind)).map(event=>event.date)]
            .map(date=>date ? Date.parse(date) || 0 : 0)),
          tier: c.impact.impactTier,
          core: c.impact.coreOverturn,
          citations: c.impact.totalCitations ?? 0,
          inactive: inactive || impactWithdrawn,
        },
        title,
        lead,
        paper: c.paperTitle,
        year: c.year,
        status:
          !snapshot && c.status === "open"
            ? "Review unavailable"
            : journalLabel(c) || STATUS_LABELS[c.status],
        caseId: c.caseId,
        community: c.origin === "community",
        id: c.pbId || c.caseId,
        eligible,
        impact: eligible ? impactTarget(c) : "",
        open: c.status === "open" && !c.corrected,
        slug: c.slug,
        findingTypes: c.findingTypes,
        reviews: c.reproductions,
        challenges: c.challenges,
        comments: c.commentCount,
        target: traceFor(c) ? "#replay" : c.proof ? "#calculation" : "#repeat",
        source: eligible ? c.source : "",
        location: eligible || c.proof ? c.location : "",
        question: eligible ? c.question : "",
        ...(context?.limit ? { boundary: context.limit } : {}),
        ...(change ? { change } : {}),
        ...(authorReply ? { authorReply } : {}),
        ...(standing ? { standing } : {}),
        ...(match ? { match } : {}),
        ...(walkthrough ? { walkthrough } : {}),
        ...(film ? { film: film.slug, caption: film.caption, aspect: film.aspect } : {}),
        ...(c.proof && c.assumption ? { assumption: c.assumption } : {}),
        ...(c.claimRevisionHash ? { hash: c.claimRevisionHash } : {}),
        ...(c.response ? { response: c.response } : {}),
        ...(c.revisionNote ? { revision: c.revisionNote } : {}),
        ...(c.proof ? { proof: c.proof } : {}),
      };
      return item;
    });
  const findings = rankHome(mapped,Date.now()).map(entry=>entry.item);
  const initialFindings = findings.slice(0, HOME_INITIAL_FINDINGS_LIMIT);
  const findingsSummary = summarizeHomeFindings(findings);

  const groups = cases.reduce<Partial<Record<UnifiedCase["group"], number>>>((acc, c) => {
    acc[c.group] = (acc[c.group] ?? 0) + 1;
    return acc;
  }, {});
  const endYear = Math.max(2026, ...cases.map((c) => c.year).filter((y) => y > 0));
  const startYear = endYear - 10;
  const yearBuckets = [
    {
      label: "≤" + String(startYear - 1).slice(-2),
      fullLabel: String(startYear - 1) + " and earlier",
      count: cases.filter((c) => c.year > 0 && c.year < startYear).length,
    },
    ...Array.from({ length: endYear - startYear + 1 }, (_, i) => {
      const y = startYear + i;
      return {
        label: String(y).slice(-2),
        fullLabel: String(y),
        count: cases.filter((c) => c.year === y).length,
      };
    }),
  ];

  return {
    cases,
    findings,
    initialFindings,
    findingsSummary,
    assessments,
    homeAssessments: {
      initialItems: defaultFiltered.slice(0, ASSESSMENT_HOME_PAGE_SIZE),
      initialFacets,
      totalCount: assessments.length,
    },
    groups,
    correctedCount: cases.filter((c) => c.baseStatus === "corrected").length,
    retractedCount: cases.filter((c) => c.baseStatus === "retracted").length,
    yearBuckets,
  };
}

export function getHomeSnapshotBundle(snapshot: CommunitySnapshot | null): HomeSnapshotBundle {
  if (!snapshot) {
    nullSnapshotBundleSlot.value ??= buildSnapshotBundle(null);
    return nullSnapshotBundleSlot.value;
  }
  const cached = snapshotBundleCache.get(snapshot);
  if (cached) return cached;
  const built = buildSnapshotBundle(snapshot);
  snapshotBundleCache.set(snapshot, built);
  return built;
}

export function getObservedBundle(observed: readonly ObservedPaper[]): ObservedBundle {
  const cached = observedBundleCache.get(observed);
  if (cached) return cached;
  const observations = buildFindingObservations(observed);
  const homeObservations: FindingObservation[] = [];
  for (const obs of observations) {
    homeObservations.push({
      id: obs.id,
      kind: obs.kind,
      kindLabel: obs.kindLabel,
      path: obs.path,
      paperPath: obs.paperPath,
      doi: obs.doi,
      pmcid: obs.pmcid,
      pmid: obs.pmid,
      title: obs.title,
      lead: obs.lead,
      journal: obs.journal,
      year: obs.year,
      date: obs.date,
      noteCount: obs.noteCount,
      priorWork: obs.priorWork,
      findingTypes: obs.findingTypes,
      searchText: "",
    });
  }
  const observationCounts = Object.fromEntries(
    FINDING_TYPES.map((t) => [
      t.id,
      observations.filter((obs) => obs.findingTypes.includes(t.id)).length,
    ]),
  ) as Record<FindingTypeId, number>;
  const observationJournals = [
    ...new Set(observations.map((obs) => obs.journal).filter(Boolean)),
  ].toSorted((a, b) => a.localeCompare(b));
  const pickedIds = new Set<string>();
  for (const t of FINDING_TYPES) {
    let added = 0;
    for (const obs of homeObservations) {
      if (obs.findingTypes.includes(t.id)) {
        pickedIds.add(obs.id);
        if (++added >= 6) break;
      }
    }
  }
  const initialHomeObservations = homeObservations.filter((obs) => pickedIds.has(obs.id));
  const built: ObservedBundle = {
    observations,
    homeObservations,
    initialHomeObservations,
    observationCounts,
    observationJournals,
  };
  observedBundleCache.set(observed, built);
  return built;
}

function slimRow(row: PaperRow, catalog: SearchCatalog): PaperRow {
  const caseIds = [...new Set(row.caseIds.filter(Boolean))];
  const metadata = searchMetadata(row.id, catalog);
  const questions = row.questions.map((q) => truncateText(q, 180));
  const observations = row.observations?.map((obs) => truncateText(obs, 160));
  return {
    id: row.id,
    title: row.title,
    journal: row.journal,
    year: row.year,
    identifiers: row.identifiers,
    ...(metadata ? { authors: metadata.authors, authorSource: metadata.source } : {}),
    ...(row.citations?.length ? { citations: row.citations } : {}),
    questions,
    titles: row.titles,
    caseIds,
    ...(observations?.length ? { observations } : {}),
    comments: row.comments,
    open: row.open,
    disputed: row.disputed,
  };
}

export function getHomeRows(
  snapshot: CommunitySnapshot | null,
  observed: readonly ObservedPaper[],
): PaperRow[] {
  const inner = snapshot ? rowsCache.get(snapshot) : nullSnapshotRowsCache;
  const cached = inner?.get(observed);
  const catalog = searchCatalog();
  if (cached?.catalog === catalog) return cached.rows;
  const { cases } = getHomeSnapshotBundle(snapshot);
  const rows = paperDirectory(cases, snapshot, [...observed]).map(row => slimRow(row, catalog));
  if (snapshot) {
    const map = inner ?? new WeakMap<readonly ObservedPaper[], CachedRows>();
    map.set(observed, { catalog, rows });
    rowsCache.set(snapshot, map);
  } else {
    nullSnapshotRowsCache.set(observed, { catalog, rows });
  }
  return rows;
}

function compactCaseImpact(impact: CaseImpactSummary): CaseImpactSummary {
  return {
    impactTier: impact.impactTier,
    impactRank: impact.impactRank,
    impactOutcome: impact.impactOutcome,
    coreOverturn: impact.coreOverturn,
    domainRisk: impact.domainRisk,
    totalCitations: impact.totalCitations,
    citationsPerYear: impact.citationsPerYear,
    guidelineOrTrialRefs: impact.guidelineOrTrialRefs,
  };
}

function buildExplorerCases(snapshot: CommunitySnapshot | null): ExplorerCase[] {
  const cases = unifiedCases(snapshot);
  return cases.map((c) => {
    const scope = scopeOfFinding(c);
    const reading = caseReading(c);
    const retired = scope.inactive || scope.impactWithdrawn;
    const change = revisionLabel(c);
    const reviews = reviewStanding(c, snapshot);
    const mainDoi = normalizeIdentifier(c.doi).toLowerCase();
    const extraWorks: ExplorerCase["works"] = [];
    for (const w of c.works) {
      const wDoi = w.doi ? normalizeIdentifier(w.doi).toLowerCase() : "";
      if (
        (wDoi && wDoi !== mainDoi) ||
        (w.pmid && w.pmid !== c.pmid) ||
        (w.pmcid && w.pmcid.toLowerCase() !== c.pmcid?.toLowerCase())
      ) {
        const workEntry: ExplorerCase["works"][number] = {};
        if (w.doi) workEntry.doi = w.doi;
        if (w.pmid) workEntry.pmid = w.pmid;
        if (w.pmcid) workEntry.pmcid = w.pmcid;
        extraWorks.push(workEntry);
      }
    }
    const evidenceKinds = [...new Set(c.evidenceBlocks.map((b) => b.kind))];
    const lead = retired ? scope.caution : reading.lead;
    const isHeadline =
      c.triage?.structuralSeverity === "headline-reversing" ||
      c.triage?.structuralSeverity === "synthetic-artifact";
    const isP0 = c.triage?.priorityTier === "P0";
    const compactImpact = compactCaseImpact(c.impact);
    const trimmedQuestion = c.question ? truncateText(c.question, 180) : "";
    const trimmedExcerpt = c.excerpt ? truncateText(c.excerpt, 160) : "";
    const trimmedSummary =
      c.summary && c.summary !== lead ? truncateText(c.summary, 220) : "";
    const sub = subscription(c);

    const row: ExplorerCase = {
      path: sub.path,
      version: sub.version,
      doi: sub.doi,
      journal: sub.journal,
      group: sub.group,
      lead,
      boundary: retired ? c.revisionNote || "" : scope.context?.limit || scope.caution,
      source: sourceLinks(c).paper,
      eligible:
        !retired &&
        !c.corrected &&
        ["open", "reproduced", "disputed"].includes(c.status) &&
        scope.sourceStatus !== "retracted",
      caseId: c.caseId,
      slug: c.slug,
      origin: c.origin,
      readingTitle: reading.title,
      works: extraWorks,
      paperTitle: c.paperTitle,
      year: c.year,
      location: c.location,
      status: c.status,
      epistemicClass: c.epistemicClass,
      findingTypes: c.findingTypes,
      reproductions: c.reproductions,
      challenges: c.challenges,
      commentCount: c.commentCount,
      impact: compactImpact,
      evidenceKinds,
    };
    if (scope.revision) row.revisionHash = scope.revision;
    if (scope.revisionNote) row.revisionNote = scope.revisionNote;
    if (scope.response) row.response = scope.response;
    if (c.pbId) row.pbId = c.pbId;
    if (c.title && c.title !== reading.title) row.title = c.title;
    if (change) row.change = change;
    if (c.pmid) row.pmid = c.pmid;
    if (c.pmcid) row.pmcid = c.pmcid;
    if (trimmedExcerpt) row.excerpt = trimmedExcerpt;
    if (trimmedQuestion) row.question = trimmedQuestion;
    if (trimmedSummary) row.summary = trimmedSummary;
    if (c.category) row.category = c.category;
    if (c.handle) row.handle = c.handle;
    if (c.credit) row.bunsen = true;
    if (typeof c.score === "number") row.score = c.score;
    if (isHeadline) row.isHeadline = true;
    if (isP0) row.isP0 = true;
    if (c.proof?.method) row.proofMethod = c.proof.method;
    if (reviews) row.reviews = reviews;
    return row;
  });
}

export function getExplorerCases(snapshot: CommunitySnapshot | null): ExplorerCase[] {
  if (!snapshot) {
    nullExplorerCasesSlot.value ??= buildExplorerCases(null);
    return nullExplorerCasesSlot.value;
  }
  const cached = explorerCasesCache.get(snapshot);
  if (cached) return cached;
  const built = buildExplorerCases(snapshot);
  explorerCasesCache.set(snapshot, built);
  return built;
}

export function getExplorerCommentBundle(snapshot: CommunitySnapshot | null): ExplorerCommentBundle {
  if (!snapshot) return EMPTY_COMMENT_BUNDLE;
  const cached = explorerCommentsCache.get(snapshot);
  if (cached) return cached;
  const comments: ExplorerComment[] = snapshot.comments.map((entry) => ({
    number: entry.number,
    handle: entry.handle,
    created: entry.created,
    ...(typeof entry.score === "number" ? { score: entry.score } : {}),
    comment: {
      doi: entry.comment.doi,
      kind: entry.comment.kind,
      location: entry.comment.location,
      excerpt: entry.comment.excerpt,
      body: entry.comment.body,
      ...(entry.comment.authorDeclared ? { authorDeclared: true } : {}),
      ...(entry.comment.meta
        ? {
            meta: {
              ...(entry.comment.meta.paperTitle ? { paperTitle: entry.comment.meta.paperTitle } : {}),
              ...(entry.comment.meta.journal ? { journal: entry.comment.meta.journal } : {}),
            },
          }
        : {}),
    },
  }));
  const commentJournals = [
    ...new Set(comments.map((entry) => entry.comment.meta?.journal ?? "").filter(Boolean)),
  ].toSorted((a, b) => a.localeCompare(b));
  const built: ExplorerCommentBundle = {
    comments,
    commentCount: comments.length,
    commentJournals,
  };
  explorerCommentsCache.set(snapshot, built);
  return built;
}
