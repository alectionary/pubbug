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

type CommunityData = NonNullable<Awaited<ReturnType<typeof community>>>;

const unfilteredJsonCache = new WeakMap<CommunityData, string>();
let staticUnfilteredJson: string | undefined;

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
} as const;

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
  const limitParam = url.searchParams.get("limit");
  const offsetParam = url.searchParams.get("offset");
  const hasPagination = limitParam !== null || offsetParam !== null;

  const isDefaultUnfiltered =
    !statusFilter &&
    !epistemicFilter &&
    !typeFilter &&
    !evidenceFilter &&
    !impactFilter &&
    !doiFilter &&
    !q &&
    sortMode === "impact" &&
    !hasPagination;

  const data = await community().catch(() => null);

  if (isDefaultUnfiltered) {
    const cached = data ? unfilteredJsonCache.get(data) : staticUnfilteredJson;
    if (cached !== undefined) {
      return new Response(cached, { headers: JSON_HEADERS });
    }
    const sorted = unifiedCases(data).toSorted((a, b) =>
      compareImpact(a.impact, b.impact),
    );
    const json = JSON.stringify({
      schema: LEDGER_SCHEMA,
      visibilityPolicy: VISIBILITY_POLICY,
      communityAvailable: Boolean(data),
      count: sorted.length,
      resolutions: resolutionCounts(sorted),
      cases: sorted.map((c) =>
        Object.assign(toInvestigationPacket(c), { standing: reviewStanding(c, data) }),
      ),
    });
    if (data) unfilteredJsonCache.set(data, json);
    else staticUnfilteredJson = json;
    return new Response(json, { headers: JSON_HEADERS });
  }

  let list = unifiedCases(data);

  if (statusFilter === "unresolved") {
    list = list.filter(
      (c) =>
        c.status === "open" ||
        c.status === "disputed" ||
        c.status === "reproduced",
    );
  } else if (statusFilter) {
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

  const resolutions = resolutionCounts(list);

  if (hasPagination) {
    const parsedOffset = Number.parseInt(offsetParam ?? "0", 10);
    const offset =
      Number.isFinite(parsedOffset) && parsedOffset > 0 ? parsedOffset : 0;
    const parsedLimit =
      limitParam !== null ? Number.parseInt(limitParam, 10) : Number.NaN;
    const limit =
      Number.isFinite(parsedLimit) && parsedLimit > 0
        ? Math.min(500, parsedLimit)
        : undefined;
    const page =
      limit !== undefined ? list.slice(offset, offset + limit) : list.slice(offset);
    return Response.json(
      {
        schema: LEDGER_SCHEMA,
        visibilityPolicy: VISIBILITY_POLICY,
        communityAvailable: Boolean(data),
        total: list.length,
        offset,
        ...(limit !== undefined ? { limit } : {}),
        count: page.length,
        resolutions,
        cases: page.map((c) =>
          Object.assign(toInvestigationPacket(c), { standing: reviewStanding(c, data) }),
        ),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  return Response.json(
    {
      schema: LEDGER_SCHEMA,
      visibilityPolicy: VISIBILITY_POLICY,
      communityAvailable: Boolean(data),
      count: list.length,
      resolutions,
      cases: list.map((c) =>
        Object.assign(toInvestigationPacket(c), { standing: reviewStanding(c, data) }),
      ),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
