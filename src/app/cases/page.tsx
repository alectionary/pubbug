import {
  Explorer,
  type ExplorerInitialFilters,
  type ExplorerStatusFilter,
} from "@/components/Explorer";
import { JsonLd } from "@/components/JsonLd";
import { SyncStatus } from "@/components/SurfaceChrome";
import { caseReading } from "@/lib/domain/case-reading";
import { TRIAGE_PRESETS, type TriagePresetId } from "@/lib/domain/finding-brief";
import {
  findingTypeMeta,
  isFindingTypeId,
  type FindingObservation,
} from "@/lib/domain/finding-types";
import { searchIdentifier } from "@/lib/domain/paper-directory";
import {
  getExplorerCases,
  getExplorerCommentBundle,
  getObservedBundle,
} from "@/lib/home-data";
import {
  EPISTEMIC_LABELS,
  STATUS_LABELS,
  resolutionCounts,
  unifiedCases,
  type CaseStatus,
  type EpistemicClass,
} from "@/lib/ledger";
import { observationCatalog } from "@/lib/paper-observations";
import { methods, normalizeIdentifier } from "@/lib/proof";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";
import { community } from "@/lib/store";
import styles from "./cases.module.css";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Browse research findings and corrections",
  description:
    "Find questions on published numbers, figures, or methods, with evidence, corrections, and discussion.",
  path: "/cases",
  ogImage: {
    url: "/api/og/page-cases",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "Research findings and corrections",
  },
});

const VALID_GROUPS = new Set([
  "executable_math",
  "data_workbook",
  "figure_image",
  "methods_text",
  "stats",
  "diagnostic",
  "counts",
  "ci",
  "comments",
]);
const VALID_IMPACTS = new Set(["high", "major", "bounded", "core"]);
const VALID_SORTS = new Set([
  "impact",
  "unread",
  "citations",
  "velocity",
  "newest",
  "year",
  "verified",
  "open",
]);
const VALID_REVIEWS = new Set(["independent", "human", "automated", "pending"]);
const VALID_PRESETS = new Set<string>(TRIAGE_PRESETS.map((p) => p.id));

function readParam(
  params: Record<string, string | string[] | undefined>,
  key: string,
): string {
  const value = params[key];
  return typeof value === "string" ? value.trim() : "";
}

function parseInitialFilters(
  params: Record<string, string | string[] | undefined>,
): ExplorerInitialFilters {
  const rawGroup = readParam(params, "group");
  const group = VALID_GROUPS.has(rawGroup)
    ? (rawGroup as ExplorerInitialFilters["group"])
    : "all";
  const isComments = group === "comments";
  const rawType = readParam(params, "type");
  const findingType = !isComments && isFindingTypeId(rawType) ? rawType : "all";
  const rawPreset = readParam(params, "preset");
  const preset =
    !isComments && VALID_PRESETS.has(rawPreset)
      ? (rawPreset as TriagePresetId)
      : "all";
  const rawSort = readParam(params, "sort");
  const sortBy = VALID_SORTS.has(rawSort)
    ? (rawSort as ExplorerInitialFilters["sortBy"])
    : "impact";
  const rawImpact = readParam(params, "impact");
  const impactFilter =
    !isComments && VALID_IMPACTS.has(rawImpact)
      ? (rawImpact as ExplorerInitialFilters["impactFilter"])
      : "all";
  const rawMethod = readParam(params, "method");
  const method = !isComments && Object.hasOwn(methods, rawMethod) ? rawMethod : "";
  const rawReview = readParam(params, "review");
  const review = !isComments && VALID_REVIEWS.has(rawReview) ? rawReview : "";
  const rawKind = readParam(params, "kind");
  const kind =
    !isComments && Object.hasOwn(EPISTEMIC_LABELS, rawKind)
      ? (rawKind as EpistemicClass)
      : "all";
  const rawStatus = readParam(params, "status");
  const mappedStatus =
    rawStatus === "verified"
      ? "reproduced"
      : rawStatus === "challenged"
        ? "disputed"
        : rawStatus;
  const statusFilter: ExplorerStatusFilter =
    !isComments &&
    (mappedStatus === "unresolved" || Object.hasOwn(STATUS_LABELS, mappedStatus))
      ? (mappedStatus as ExplorerStatusFilter)
      : "all";
  const expanded =
    [
      "type",
      "review",
      "method",
      "kind",
      "status",
      "impact",
      "journal",
      "sort",
      "preset",
    ].some((key) => Boolean(readParam(params, key))) ||
    Boolean(group && group !== "all" && group !== "comments");

  return {
    query: readParam(params, "q"),
    journalFilter: readParam(params, "journal"),
    group,
    findingType,
    preset,
    sortBy,
    impactFilter,
    method,
    review,
    kind,
    statusFilter,
    expanded,
  };
}

function filterSsrObservations(
  observations: readonly FindingObservation[],
  filters: ExplorerInitialFilters,
): FindingObservation[] {
  const q = normalizeIdentifier(filters.query).toLowerCase();
  const directId = searchIdentifier(filters.query);
  const directLower = directId ? normalizeIdentifier(directId).toLowerCase() : "";
  const words = q ? q.split(/\s+/).filter(Boolean) : [];
  return observations.filter((obs) => {
    if (filters.findingType !== "all" && !obs.findingTypes.includes(filters.findingType)) {
      return false;
    }
    if (filters.journalFilter && obs.journal !== filters.journalFilter) return false;
    if (directLower) {
      const ids = [
        normalizeIdentifier(obs.doi).toLowerCase(),
        obs.pmcid?.toLowerCase() || "",
        obs.pmid ? `pmid:${obs.pmid.toLowerCase()}` : "",
        obs.pmid?.toLowerCase() || "",
      ];
      return ids.includes(directLower);
    }
    if (!words.length) return true;
    const haystack = [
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
    ]
      .join(" ")
      .toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, data] = await Promise.all([
    searchParams,
    community().catch(() => null),
  ]);
  const initialFilters = parseInitialFilters(params);
  const cases = unifiedCases(data);
  const explorerCases = getExplorerCases(data);
  const commentBundle = getExplorerCommentBundle(data);
  const { observations, observationCounts, observationJournals } = getObservedBundle(
    observationCatalog().papers,
  );
  const counts = resolutionCounts(cases);

  const includeObsOnSsr =
    initialFilters.group !== "comments" &&
    (initialFilters.findingType !== "all" || Boolean(initialFilters.query));
  const initialObservations = includeObsOnSsr
    ? filterSsrObservations(observations, initialFilters)
    : undefined;
  const includeCommentsOnSsr = initialFilters.group === "comments";
  const statusItems = Object.entries(counts)
    .filter(([status, total]) => status !== "outstanding" && total > 0)
    .map(([status, total]) => ({
      status: status as CaseStatus,
      total,
    }));

  return (
    <>
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "Research findings and corrections",
            description:
              "Questions about published research, with the evidence and review history for each result.",
            path: "/cases",
            totalItems: cases.length,
            items: cases.slice(0, 50).map((c) => ({
              name: `${caseReading(c).title} (${c.journal}${c.year > 0 ? `, ${c.year}` : ""})`,
              path: c.canonicalPath,
              description: caseReading(c).lead,
            })),
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Cases", path: "/cases" },
          ]),
        ]}
      />
      <div className={styles.directory}>
        <h1>Browse findings</h1>
        <p className={styles.lead}>
          Each case checks one result and cannot by itself establish intent, clinical safety, or invalidate a full paper. Trace it to the source or add your own check.
        </p>
        <p className={styles.featuredNote}>
          <a href="/reports/cardiology">15 cardiology papers, checked one result at a time</a>
          <span className={styles.featuredDot} aria-hidden="true">·</span>
          <time dateTime="2026-12-26">26 December 2026</time>
        </p>
        {!data && (
          <SyncStatus
            state="static-ledger"
            label="Showing saved cases. Community reviews unavailable."
          />
        )}
        <Explorer
          cases={explorerCases}
          comments={includeCommentsOnSsr ? commentBundle.comments : undefined}
          commentCount={commentBundle.commentCount}
          commentJournals={commentBundle.commentJournals}
          observations={initialObservations}
          observationsComplete={false}
          observationCounts={observationCounts}
          observationJournals={observationJournals}
          initialFilters={initialFilters}
          outstandingCount={counts.outstanding}
          statusCounts={statusItems}
          outcomesClassName={styles.outcomes}
        />
        <div className={styles.links}>
          <a href="/tools">Check your own numbers</a>
          <a href="/checks">Find a case to review</a>
          <a href="/contribute">Report a calculation</a>
          <a href="/literature">Explore later papers</a>
          <a href="/api/cases">Cases in JSON</a>
        </div>
      </div>
    </>
  );
}
