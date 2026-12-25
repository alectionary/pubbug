import { isFailureModeId } from "@/lib/domain/failure-modes";
import { buildFindingObservations } from "@/lib/domain/finding-observations";
import {
  buildPatternsReport,
  lookupResearchers,
} from "@/lib/domain/patterns";
import { unifiedCases } from "@/lib/ledger";
import { observationCatalog } from "@/lib/paper-observations";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const modeFilter = url.searchParams.get("mode")?.trim().toLowerCase() || "";
  const fieldFilter = url.searchParams.get("field")?.trim().toLowerCase() || "";
  const publisherFilter = url.searchParams.get("publisher")?.trim().toLowerCase() || "";
  const venueFilter = url.searchParams.get("venue")?.trim().toLowerCase() || "";
  const funderFilter = url.searchParams.get("funder")?.trim().toLowerCase() || "";
  const researcherQuery = url.searchParams.get("researcher")?.trim() || "";
  const includeRecords = url.searchParams.get("include") === "records";

  const data = await community().catch(() => null);
  const cases = unifiedCases(data);
  const observations = buildFindingObservations(observationCatalog().papers);
  const report = buildPatternsReport(cases, observations);

  const hasFilter = Boolean(
    modeFilter || fieldFilter || publisherFilter || venueFilter || funderFilter,
  );
  let filtered = report.records;
  if (isFailureModeId(modeFilter)) {
    filtered = filtered.filter((r) => r.failureModes.includes(modeFilter));
  }
  if (fieldFilter) {
    filtered = filtered.filter(
      (r) =>
        r.fieldId?.toLowerCase() === fieldFilter ||
        r.fieldName?.toLowerCase() === fieldFilter,
    );
  }
  if (publisherFilter) {
    filtered = filtered.filter(
      (r) => r.publisher?.toLowerCase() === publisherFilter,
    );
  }
  if (venueFilter) {
    filtered = filtered.filter(
      (r) =>
        r.venueId?.toLowerCase() === venueFilter ||
        r.venueName?.toLowerCase() === venueFilter,
    );
  }
  if (funderFilter) {
    filtered = filtered.filter(
      (r) =>
        r.funderIds.some((id) => id.toLowerCase() === funderFilter) ||
        r.funderNames.some((name) => name.toLowerCase() === funderFilter),
    );
  }

  const researchers = researcherQuery
    ? lookupResearchers(researcherQuery, report)
    : undefined;

  return Response.json(
    {
      schema: report.schema,
      generatedAt: report.generatedAt,
      samplingCaveat: report.samplingCaveat,
      summary: report.summary,
      failureModes: report.failureModes,
      fields: report.fields,
      publishers: report.publishers,
      venues: report.venues.slice(0, 60),
      funders: report.funders.slice(0, 80),
      software: report.software,
      ...(hasFilter || includeRecords
        ? { matchingCount: filtered.length, records: filtered }
        : {}),
      ...(researchers ? { researchers } : {}),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
