import type { Finding } from "@/components/Findings";
import { buildAssessmentItems, computeAssessmentFacets, DEFAULT_ASSESSMENT_QUERY, filterAssessments, type AssessmentFacets, type AssessmentItem } from "./domain/assessments";
import { caseReading } from "./domain/case-reading";
import { impactTarget } from "./domain/disputes";
import { filmFor } from "./domain/films";
import { journalLabel, revisionLabel } from "./domain/finding-context";
import { buildFindingObservations } from "./domain/finding-observations";
import { FINDING_TYPES, type FindingObservation, type FindingTypeId } from "./domain/finding-types";
import { findingVisual } from "./domain/finding-visual";
import { hasAuthorReply } from "./domain/accountability";
import { subscription } from "./domain/investigations";
import { paperDirectory, type PaperRow } from "./domain/paper-directory";
import { reviewStanding } from "./domain/result-check";
import { scopeOfFinding } from "./domain/scope";
import { STATUS_LABELS, unifiedCases, type CommunitySnapshot, type UnifiedCase } from "./ledger";
import type { ObservedPaper } from "./paper-observations";
import { traceFor } from "./trace-index";

const PICKS = [
  "BSN-P-18D730A1",
  "PB-001",
  "BSN-P-3F1D3400",
  "BSN-P-8DE30EA2",
  "PB-004",
  "PB-003",
  "PB-007",
];

const HOME_ASSESSMENTS_INITIAL = 8;

type HomeSnapshotBundle = {
  cases: UnifiedCase[];
  findings: Finding[];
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

const snapshotBundleCache = new WeakMap<CommunitySnapshot, HomeSnapshotBundle>();
let nullSnapshotBundle: HomeSnapshotBundle | undefined;

type ObservedBundle = {
  observations: FindingObservation[];
  homeObservations: FindingObservation[];
  initialHomeObservations: FindingObservation[];
  observationCounts: Record<FindingTypeId, number>;
};

const observedBundleCache = new WeakMap<readonly ObservedPaper[], ObservedBundle>();
const rowsCache = new WeakMap<CommunitySnapshot, WeakMap<readonly ObservedPaper[], PaperRow[]>>();
const nullSnapshotRowsCache = new WeakMap<readonly ObservedPaper[], PaperRow[]>();

function rankFinding(id: string) {
  return PICKS.includes(id) ? PICKS.indexOf(id) : PICKS.length;
}

function buildSnapshotBundle(snapshot: CommunitySnapshot | null): HomeSnapshotBundle {
  const cases = unifiedCases(snapshot);
  const assessments = snapshot ? buildAssessmentItems(snapshot, cases) : [];
  const defaultFiltered = filterAssessments(assessments, DEFAULT_ASSESSMENT_QUERY);
  const initialFacets = computeAssessmentFacets(assessments, DEFAULT_ASSESSMENT_QUERY);
  const findings: Finding[] = cases
    .map((c) => {
      const { context, caution, inactive, impactWithdrawn } = scopeOfFinding(c);
      const reading = caseReading(c);
      const film = filmFor(c);
      const sharing = {
        boundary: context?.limit,
        change: revisionLabel(c),
        authorReply: hasAuthorReply(c, snapshot),
        ...(inactive || impactWithdrawn ? { title: caution, lead: "" } : {}),
        invitation:
          inactive || impactWithdrawn
            ? caution
            : [revisionLabel(c) || journalLabel(c), reading.title, context?.limit || caution]
                .filter(Boolean)
                .join(" · "),
      };
      return {
        ...reading,
        ...sharing,
        standing: reviewStanding(c, snapshot),
        match: c.status === "reproduced" && !journalLabel(c),
        walkthrough:
          !film &&
          Boolean(
            findingVisual(c) ||
              (traceFor(c) && !["withdrawn", "overturned", "retracted"].includes(c.baseStatus)),
          ),
        film: film?.slug,
        caption: film?.caption,
        aspect: film?.aspect,
        assumption: c.proof ? c.assumption : "",
        ...subscription(c),
        paper: c.paperTitle,
        year: c.year,
        status:
          !snapshot && c.status === "open"
            ? "Review unavailable"
            : journalLabel(c) || STATUS_LABELS[c.status],
        caseId: c.caseId,
        hash: c.claimRevisionHash,
        community: c.origin === "community",
        id: c.pbId || c.caseId,
        response: c.response,
        revision: c.revisionNote,
        eligible: ["open", "reproduced", "disputed"].includes(c.status) && !c.corrected,
        impact: impactTarget(c),
        open: c.status === "open" && !c.corrected,
        proof: c.proof,
        slug: c.slug,
        findingTypes: c.findingTypes,
        reviews: c.reproductions,
        challenges: c.challenges,
        comments: c.commentCount,
        target: traceFor(c) ? "#replay" : c.proof ? "#calculation" : "#repeat",
        source: c.source,
        location: c.location,
        question: c.question,
      };
    })
    .toSorted(
      (a, b) =>
        rankFinding(a.film ? a.caseId : a.id) - rankFinding(b.film ? b.caseId : b.id) ||
        b.year - a.year,
    );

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
    assessments,
    homeAssessments: {
      initialItems: defaultFiltered.slice(0, HOME_ASSESSMENTS_INITIAL),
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
    nullSnapshotBundle ??= buildSnapshotBundle(null);
    return nullSnapshotBundle;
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
  const homeObservations: FindingObservation[] = observations.map((obs) => ({
    ...obs,
    searchText: "",
  }));
  const observationCounts = Object.fromEntries(
    FINDING_TYPES.map((t) => [
      t.id,
      observations.filter((obs) => obs.findingTypes.includes(t.id)).length,
    ]),
  ) as Record<FindingTypeId, number>;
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
  };
  observedBundleCache.set(observed, built);
  return built;
}

export function getHomeRows(
  snapshot: CommunitySnapshot | null,
  observed: readonly ObservedPaper[],
): PaperRow[] {
  const inner = snapshot ? rowsCache.get(snapshot) : nullSnapshotRowsCache;
  const cached = inner?.get(observed);
  if (cached) return cached;
  const { cases } = getHomeSnapshotBundle(snapshot);
  const rows = paperDirectory(cases, snapshot, [...observed]);
  if (snapshot) {
    const map = inner ?? new WeakMap<readonly ObservedPaper[], PaperRow[]>();
    map.set(observed, rows);
    rowsCache.set(snapshot, map);
  } else {
    nullSnapshotRowsCache.set(observed, rows);
  }
  return rows;
}
