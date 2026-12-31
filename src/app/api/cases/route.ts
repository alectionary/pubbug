import { createHash } from "node:crypto";
import { isFindingTypeId } from "@/lib/domain/finding-types";
import { reviewLine, reviewStanding } from "@/lib/domain/result-check";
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
import { normalizeIdentifier } from "@/lib/proof-meta";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

type CommunityData = NonNullable<Awaited<ReturnType<typeof community>>>;

type SerializedBody = {
  body: Uint8Array<ArrayBuffer>;
  etag: string;
};

const encoder = new TextEncoder();
const unfilteredJsonCache = new WeakMap<CommunityData, SerializedBody>();
let staticUnfiltered: SerializedBody | undefined;
const priorCache = new WeakMap<CommunityData, SerializedBody>();
let staticPrior: SerializedBody | undefined;

const UNFILTERED_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
} as const;

const PRIOR_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
} as const;

function serializeJson(value: unknown): SerializedBody {
  const body = encoder.encode(JSON.stringify(value));
  const etag = `W/"${createHash("sha256").update(body).digest("hex").slice(0, 32)}"`;
  return { body, etag };
}

function matchesIfNoneMatch(header: string | null, etag: string): boolean {
  if (!header) return false;
  const target = etag.replace(/^W\//, "");
  for (const raw of header.split(",")) {
    const token = raw.trim();
    if (!token) continue;
    if (token === "*" || token === etag || token.replace(/^W\//, "") === target) {
      return true;
    }
  }
  return false;
}

function buildPriorBody(data: CommunityData | null): SerializedBody {
  const cases = unifiedCases(data).map((c) => ({
    review: reviewLine(reviewStanding(c, data)),
    canonicalPath: c.canonicalPath,
    question: c.question,
    location: c.location,
    status: c.status,
    response: c.response,
    title: c.title,
    slug: c.slug,
    doi: c.doi,
    pmid: c.pmid,
    pmcid: c.pmcid,
    works: c.works.map((w) => ({
      doi: w.doi,
      pmid: w.pmid,
      pmcid: w.pmcid,
    })),
  }));
  return serializeJson({
    schema: LEDGER_SCHEMA,
    count: cases.length,
    cases,
  });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const viewParam = url.searchParams.get("view")?.trim().toLowerCase() || "";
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

  if (viewParam === "prior") {
    let serialized = data ? priorCache.get(data) : staticPrior;
    if (!serialized) {
      serialized = buildPriorBody(data);
      if (data) priorCache.set(data, serialized);
      else staticPrior = serialized;
    }
    const headers: Record<string, string> = {
      ...PRIOR_HEADERS,
      ETag: serialized.etag,
    };
    if (matchesIfNoneMatch(req.headers.get("if-none-match"), serialized.etag)) {
      return new Response(null, { status: 304, headers });
    }
    return new Response(serialized.body, { headers });
  }

  if (isDefaultUnfiltered) {
    let serialized = data ? unfilteredJsonCache.get(data) : staticUnfiltered;
    if (!serialized) {
      const sorted = unifiedCases(data).toSorted((a, b) =>
        compareImpact(a.impact, b.impact),
      );
      serialized = serializeJson({
        schema: LEDGER_SCHEMA,
        visibilityPolicy: VISIBILITY_POLICY,
        communityAvailable: Boolean(data),
        count: sorted.length,
        resolutions: resolutionCounts(sorted),
        cases: sorted.map((c) =>
          Object.assign(toInvestigationPacket(c), { standing: reviewStanding(c, data) }),
        ),
      });
      if (data) unfilteredJsonCache.set(data, serialized);
      else staticUnfiltered = serialized;
    }
    const headers: Record<string, string> = {
      ...UNFILTERED_HEADERS,
      ETag: serialized.etag,
    };
    if (matchesIfNoneMatch(req.headers.get("if-none-match"), serialized.etag)) {
      return new Response(null, { status: 304, headers });
    }
    return new Response(serialized.body, { headers });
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
