import { JsonLd } from "@/components/JsonLd";
import type { FailureModeId } from "@/lib/domain/failure-modes";
import { buildPatternsReport, lookupResearchers, type PatternRecord } from "@/lib/domain/patterns";
import { getObservedBundle } from "@/lib/home-data";
import { unifiedCases } from "@/lib/ledger";
import { observationCatalog } from "@/lib/paper-observations";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";
import { community } from "@/lib/store";
import {
  PatternsExplorer,
  type SlimPatternRecord,
  type SlimPatternsReport,
} from "./PatternsExplorer";
import "./patterns.css";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Patterns & failure modes in checked research",
  description:
    "Explore recurring failure modes across scientific disciplines, compare how fields differ, track journal responses and corrections, and check your own manuscripts against common pitfalls.",
  path: "/patterns",
});

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function firstParam(value: string | string[] | undefined): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return "";
}

function slimRecord(r: PatternRecord): SlimPatternRecord {
  return {
    id: r.id,
    title: r.title,
    path: r.path,
    paperPath: r.paperPath,
    journal: r.journal,
    year: r.year,
    citations: r.citations,
    remediation: r.remediation,
    failureModes: r.failureModes,
    fieldId: r.fieldId,
    fieldName: r.fieldName,
    publisher: r.publisher,
    venueId: r.venueId,
    venueName: r.venueName,
    funderIds: r.funderIds,
    funderNames: r.funderNames,
  };
}

export default async function PatternsPage({ searchParams }: Props) {
  const [params, data] = await Promise.all([
    searchParams,
    community().catch(() => null),
  ]);
  const cases = unifiedCases(data);
  const { observations } = getObservedBundle(observationCatalog().papers);
  const report = buildPatternsReport(cases, observations);

  const initialTab = firstParam(params.tab);
  const initialMode = firstParam(params.mode);
  const initialField = firstParam(params.field);
  const initialPublisher = firstParam(params.publisher);
  const initialVenue = firstParam(params.venue);
  const initialFunder = firstParam(params.funder);
  const initialResearcher = firstParam(params.researcher);

  const inferredTab =
    initialTab ||
    (initialResearcher
      ? "researcher"
      : initialFunder
        ? "funders"
        : initialPublisher || initialVenue
          ? "venues"
          : initialField
            ? "fields"
            : "modes");

  const initialResearcherResults = initialResearcher
    ? lookupResearchers(initialResearcher, report)
    : undefined;

  const matchingRecords = report.records.filter((r) => {
    if (initialMode && !r.failureModes.includes(initialMode as FailureModeId)) return false;
    if (
      initialField &&
      r.fieldId?.toLowerCase() !== initialField.toLowerCase() &&
      r.fieldName?.toLowerCase() !== initialField.toLowerCase()
    ) {
      return false;
    }
    if (initialPublisher && r.publisher?.toLowerCase() !== initialPublisher.toLowerCase()) {
      return false;
    }
    if (
      initialVenue &&
      r.venueId?.toLowerCase() !== initialVenue.toLowerCase() &&
      r.venueName?.toLowerCase() !== initialVenue.toLowerCase()
    ) {
      return false;
    }
    if (
      initialFunder &&
      !r.funderIds.some((id) => id.toLowerCase() === initialFunder.toLowerCase()) &&
      !r.funderNames.some((n) => n.toLowerCase() === initialFunder.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const includeVenues =
    inferredTab === "venues" || Boolean(initialPublisher) || Boolean(initialVenue);
  const includeFunders = inferredTab === "funders" || Boolean(initialFunder);
  const includeSoftware = inferredTab === "software";

  const selectedVenue = initialVenue
    ? report.venues.find(
        (v) =>
          v.venueId.toLowerCase() === initialVenue.toLowerCase() ||
          v.name.toLowerCase() === initialVenue.toLowerCase(),
      )
    : undefined;
  const ssrVenues = includeVenues
    ? [
        ...report.venues.slice(0, 60),
        ...(selectedVenue && !report.venues.slice(0, 60).includes(selectedVenue)
          ? [selectedVenue]
          : []),
      ]
    : undefined;

  const selectedFunder = initialFunder
    ? report.funders.find(
        (f) =>
          f.id.toLowerCase() === initialFunder.toLowerCase() ||
          f.name.toLowerCase() === initialFunder.toLowerCase(),
      )
    : undefined;
  const rawSsrFunders = includeFunders
    ? [
        ...report.funders.slice(0, 80),
        ...(selectedFunder && !report.funders.slice(0, 80).includes(selectedFunder)
          ? [selectedFunder]
          : []),
      ]
    : undefined;

  const slimReport: SlimPatternsReport = {
    generatedAt: report.generatedAt,
    samplingCaveat: report.samplingCaveat,
    summary: report.summary,
    failureModes: report.failureModes.map((m) => ({
      meta: m.meta,
      recordCount: m.recordCount,
      workCount: m.workCount,
      sharePct: m.sharePct,
      remediation: m.remediation,
      topFields: m.topFields,
    })),
    fields: report.fields.map((f) => ({
      fieldId: f.fieldId,
      name: f.name,
      domain: f.domain,
      recordCount: f.recordCount,
      modeCounts: f.modeCounts,
    })),
    ...(includeVenues
      ? {
          publishers: report.publishers.map((p) => ({
            name: p.name,
            venuesCount: p.venuesCount,
            worksChecked: p.worksChecked,
            recordCount: p.recordCount,
            remediation: p.remediation,
            correspondenceCount: p.correspondenceCount,
            topModes: p.topModes,
          })),
        }
      : {}),
    ...(ssrVenues ? { venues: ssrVenues } : {}),
    ...(rawSsrFunders
      ? {
          funders: rawSsrFunders.map((f) => ({
            id: f.id,
            name: f.name,
            countryCode: f.countryCode,
            ror: f.ror,
            totalFundedWorks: f.totalFundedWorks,
            worksChecked: f.worksChecked,
            distinctAwards: f.distinctAwards,
            sharedAwards: f.sharedAwards.slice(0, 2).map((sa) => ({
              awardId: sa.awardId,
              workCount: sa.workCount,
            })),
            topFields: f.topFields.slice(0, 2),
            topModes: f.topModes.slice(0, 2),
          })),
        }
      : {}),
    ...(includeSoftware ? { software: report.software } : {}),
    records: matchingRecords.slice(0, 24).map(slimRecord),
    totalMatchingRecords: matchingRecords.length,
    recordsComplete: false,
  };

  return (
    <>
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "Patterns across checked papers",
            description:
              "Recurring issues across scientific disciplines, journal corrections, funders, and local verification tools.",
            path: "/patterns",
            totalItems: report.summary.totalRecords,
            items: report.failureModes.map((m) => ({
              name: m.meta.label,
              path: `/patterns?tab=modes&mode=${encodeURIComponent(m.meta.id)}`,
              description: m.meta.summary,
            })),
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Patterns", path: "/patterns" },
          ]),
        ]}
      />
      <PatternsExplorer
        report={slimReport}
        initialTab={inferredTab}
        initialMode={initialMode}
        initialField={initialField}
        initialPublisher={initialPublisher}
        initialVenue={initialVenue}
        initialFunder={initialFunder}
        initialResearcher={initialResearcher}
        initialResearcherResults={initialResearcherResults}
      />
    </>
  );
}
