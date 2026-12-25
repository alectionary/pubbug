import { isFindingTypeId } from "@/lib/domain/finding-types";
import { reviewStanding } from "@/lib/domain/result-check";
import {
  compareImpact,
  matchesImpactFilter,
  type ImpactFilter,
} from "@/lib/impact";
import {
  LEDGER_SCHEMA,
  resolutionCounts,
  toInvestigationPacket,
  unifiedCases,
  VISIBILITY_POLICY,
} from "@/lib/ledger";
import { normalizeIdentifier } from "@/lib/proof";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const statusFilter = url.searchParams.get("status")?.trim().toLowerCase() || "";
  const epistemicFilter = url.searchParams.get("epistemic")?.trim().toLowerCase() || "";
  const typeFilter = url.searchParams.get("type")?.trim().toLowerCase() || "";
  const evidenceFilter = url.searchParams.get("evidence")?.trim().toLowerCase() || "";
  const impactFilter = url.searchParams.get("impact")?.trim().toLowerCase() || "";
  const sortMode = url.searchParams.get("sort")?.trim().toLowerCase() || "impact";
  const doiFilter = url.searchParams.get("doi")?.trim() || "";
  const q = url.searchParams.get("q")?.trim().toLowerCase() || "";

  const data = await community().catch(() => null);
  let list = unifiedCases(data);

  if (statusFilter) {
    list = list.filter((c) => c.status === statusFilter);
  }
  if (epistemicFilter) {
    list = list.filter((c) => c.epistemicClass === epistemicFilter);
  }
  if (isFindingTypeId(typeFilter)) {
    list = list.filter((c) => c.findingTypes.includes(typeFilter));
  }
  if (evidenceFilter) {
    list = list.filter((c) =>
      c.evidenceBlocks.some((b) => b.kind === evidenceFilter),
    );
  }
  if (doiFilter) {
    const norm = normalizeIdentifier(doiFilter).toLowerCase();
    list = list.filter(
      (c) =>
        normalizeIdentifier(c.doi).toLowerCase() === norm ||
        c.works.some((w) => normalizeIdentifier(w.doi).toLowerCase() === norm),
    );
  }
  if (
    impactFilter === "high" ||
    impactFilter === "major" ||
    impactFilter === "bounded" ||
    impactFilter === "core"
  ) {
    list = list.filter((c) => matchesImpactFilter(c.impact, impactFilter as ImpactFilter));
  }
  if (q) {
    list = list.filter((c) =>
      [c.caseId, c.slug, c.title, c.paperTitle, c.doi, c.journal, c.location, c.question]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }
  if (sortMode === "citations") {
    list = list.toSorted(
      (a, b) =>
        (b.impact.totalCitations ?? -1) - (a.impact.totalCitations ?? -1) ||
        compareImpact(a.impact, b.impact),
    );
  } else if (sortMode === "velocity") {
    list = list.toSorted(
      (a, b) =>
        (b.impact.citationsPerYear ?? -1) - (a.impact.citationsPerYear ?? -1) ||
        compareImpact(a.impact, b.impact),
    );
  } else if (sortMode === "year") {
    list = list.toSorted(
      (a, b) => b.year - a.year || compareImpact(a.impact, b.impact),
    );
  } else if (sortMode !== "default") {
    list = list.toSorted((a, b) => compareImpact(a.impact, b.impact));
  }

  return Response.json(
    {
      schema: LEDGER_SCHEMA,
      visibilityPolicy: VISIBILITY_POLICY,
      communityAvailable: Boolean(data),
      count: list.length,
      resolutions: resolutionCounts(list),
      cases: list.map(c=>Object.assign(toInvestigationPacket(c),{standing:reviewStanding(c,data)})),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
