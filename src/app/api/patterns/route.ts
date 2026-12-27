import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { isFailureModeId } from "@/lib/domain/failure-modes";
import { buildFindingObservations } from "@/lib/domain/finding-observations";
import {
  buildPatternsReport,
  lookupResearchers,
  type PatternsReport,
} from "@/lib/domain/patterns";
import { unifiedCases } from "@/lib/ledger";
import { observationCatalog } from "@/lib/paper-observations";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

const GZIP_MIN_BYTES = 1024;
const DEFAULT_CACHE_CONTROL = "public, max-age=15, stale-while-revalidate=60";

type CachedPatternsPayload = {
  raw: Buffer;
  gz?: Buffer;
  etag: string;
};

const defaultReportCache = new WeakMap<PatternsReport, CachedPatternsPayload>();

function weakEtag(raw: Buffer): string {
  return `W/"${createHash("sha256").update(raw).digest("hex").slice(0, 32)}"`;
}

function acceptsGzip(header: string | null): boolean {
  if (!header) return false;
  for (const part of header.split(",")) {
    const [encodingRaw, ...params] = part.trim().toLowerCase().split(";");
    if (encodingRaw?.trim() !== "gzip") continue;
    let rejected = false;
    for (const param of params) {
      const match = /^q\s*=\s*([0-9.]+)$/.exec(param.trim());
      if (match && Number(match[1]) === 0) {
        rejected = true;
        break;
      }
    }
    if (!rejected) return true;
  }
  return false;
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

function buildDefaultEnvelope(report: PatternsReport): CachedPatternsPayload {
  const existing = defaultReportCache.get(report);
  if (existing) return existing;
  const raw = Buffer.from(
    JSON.stringify({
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
    }),
    "utf8",
  );
  const entry: CachedPatternsPayload = { raw, etag: weakEtag(raw) };
  defaultReportCache.set(report, entry);
  return entry;
}

function respondWithSerialized(
  req: Request,
  payload: CachedPatternsPayload,
  cacheControl: string,
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": cacheControl,
    ETag: payload.etag,
    Vary: "Accept-Encoding",
  };
  if (matchesIfNoneMatch(req.headers.get("if-none-match"), payload.etag)) {
    return new Response(null, { status: 304, headers });
  }
  if (
    payload.raw.byteLength >= GZIP_MIN_BYTES &&
    acceptsGzip(req.headers.get("accept-encoding"))
  ) {
    if (!payload.gz) {
      payload.gz = gzipSync(payload.raw);
    }
    headers["Content-Encoding"] = "gzip";
    return new Response(payload.gz as unknown as BodyInit, { headers });
  }
  return new Response(payload.raw as unknown as BodyInit, { headers });
}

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
  if (!hasFilter && !includeRecords && !researcherQuery) {
    return respondWithSerialized(req, buildDefaultEnvelope(report), DEFAULT_CACHE_CONTROL);
  }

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

  const raw = Buffer.from(
    JSON.stringify({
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
    }),
    "utf8",
  );
  return respondWithSerialized(
    req,
    { raw, etag: weakEtag(raw) },
    researcherQuery ? "no-store" : DEFAULT_CACHE_CONTROL,
  );
}
