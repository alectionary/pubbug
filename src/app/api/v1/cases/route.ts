import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import {
  CLEARINGHOUSE_SCHEMA,
  filterClearinghouseCases,
  formatNdjson,
  type ClearinghouseRecord,
} from "@/lib/domain/clearinghouse";
import {
  LEDGER_SCHEMA,
  LEDGER_SCHEMA_REVISION,
  unifiedCases,
  VISIBILITY_POLICY,
} from "@/lib/ledger";
import { community } from "@/lib/store";

export { POST } from "@/app/api/agent/contribute/route";

export function OPTIONS() {
  return new Response(null, {status:204, headers:{
    "Access-Control-Allow-Origin":"*",
    "Access-Control-Allow-Methods":"GET, POST, OPTIONS",
    "Access-Control-Allow-Headers":"Content-Type, Authorization",
  }});
}

export const dynamic = "force-dynamic";

const GZIP_MIN_BYTES = 1024;

type CommunityData = NonNullable<Awaited<ReturnType<typeof community>>>;

type SerializedBody = {
  raw: Buffer;
  gz?: Buffer;
  etag: string;
};

type CachedV1Payload = {
  records: ClearinghouseRecord[];
  json?: SerializedBody;
  ndjson?: SerializedBody;
};

const defaultPayloadCache = new WeakMap<CommunityData, CachedV1Payload>();
let staticDefaultPayload: CachedV1Payload | undefined;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": "ETag, X-Total-Count",
  "Cache-Control": "public, max-age=30, stale-while-revalidate=120",
  Vary: "Accept-Encoding",
};

function weakEtag(raw: Buffer): string {
  return `W/"${createHash("sha256").update(raw).digest("hex").slice(0, 32)}"`;
}

function acceptsGzip(header: string | null): boolean {
  if (!header) return false;
  for (const part of header.split(",")) {
    const [encodingRaw, ...params] = part.trim().toLowerCase().split(";");
    const encoding = encodingRaw?.trim();
    if (encoding !== "gzip") continue;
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

function buildJsonEnvelope(
  records: ClearinghouseRecord[],
  communityAvailable: boolean,
  pagination?: { total: number; offset: number; limit?: number },
) {
  return JSON.stringify({
    schema: CLEARINGHOUSE_SCHEMA,
    ledgerSchema: LEDGER_SCHEMA,
    ledgerSchemaRevision: LEDGER_SCHEMA_REVISION,
    visibilityPolicy: VISIBILITY_POLICY,
    communityAvailable,
    ...(pagination
      ? {
          total: pagination.total,
          offset: pagination.offset,
          ...(pagination.limit !== undefined ? { limit: pagination.limit } : {}),
        }
      : {}),
    count: records.length,
    cases: records,
  });
}

function serializeBody(body: string): SerializedBody {
  const raw = Buffer.from(body, "utf8");
  return { raw, etag: weakEtag(raw) };
}

function respondWithSerialized(
  req: Request,
  serialized: SerializedBody,
  contentType: string,
  totalCount: number,
) {
  const headers: Record<string, string> = {
    ...CORS,
    "Content-Type": contentType,
    ETag: serialized.etag,
    "X-Total-Count": String(totalCount),
  };
  if (matchesIfNoneMatch(req.headers.get("if-none-match"), serialized.etag)) {
    return new Response(null, { status: 304, headers });
  }
  if (
    serialized.raw.byteLength >= GZIP_MIN_BYTES &&
    acceptsGzip(req.headers.get("accept-encoding"))
  ) {
    if (!serialized.gz) {
      serialized.gz = gzipSync(serialized.raw);
    }
    headers["Content-Encoding"] = "gzip";
    return new Response(serialized.gz as unknown as BodyInit, { headers });
  }
  return new Response(serialized.raw as unknown as BodyInit, { headers });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const priorityTier = url.searchParams.get("priorityTier") || undefined;
  const minPriority = url.searchParams.get("minPriority") || undefined;
  const impact = url.searchParams.get("impact") || undefined;
  const sort = url.searchParams.get("sort") || undefined;
  const severity = url.searchParams.get("severity") || undefined;
  const epistemicClass = url.searchParams.get("epistemicClass") || undefined;
  const status = url.searchParams.get("status") || undefined;
  const proofComplete = url.searchParams.get("proofComplete") === "true";
  const maxFprRaw = url.searchParams.get("maxFpr");
  const maxFprParsed = maxFprRaw !== null && maxFprRaw.trim() !== "" ? Number(maxFprRaw) : undefined;
  const maxFpr = typeof maxFprParsed === "number" && Number.isFinite(maxFprParsed) ? maxFprParsed : undefined;
  const issn = url.searchParams.get("issn") || undefined;
  const funder = url.searchParams.get("funder") || undefined;
  const doi = url.searchParams.get("doi") || undefined;
  const q = url.searchParams.get("q") || undefined;
  const format = (url.searchParams.get("format") || "json").toLowerCase();
  const limitParam = url.searchParams.get("limit");
  const offsetParam = url.searchParams.get("offset");
  const hasPagination = limitParam !== null || offsetParam !== null;

  const isDefaultUnfiltered =
    !priorityTier &&
    !minPriority &&
    !impact &&
    !sort &&
    !severity &&
    !epistemicClass &&
    !status &&
    !proofComplete &&
    maxFpr === undefined &&
    !issn &&
    !funder &&
    !doi &&
    !q &&
    !hasPagination;

  const data = await community().catch(() => null);

  if (isDefaultUnfiltered) {
    let cached = data ? defaultPayloadCache.get(data) : staticDefaultPayload;
    if (!cached) {
      cached = { records: filterClearinghouseCases(unifiedCases(data), {}) };
      if (data) defaultPayloadCache.set(data, cached);
      else staticDefaultPayload = cached;
    }
    if (format === "ndjson") {
      if (!cached.ndjson) {
        cached.ndjson = serializeBody(formatNdjson(cached.records));
      }
      return respondWithSerialized(
        req,
        cached.ndjson,
        "application/x-ndjson; charset=utf-8",
        cached.records.length,
      );
    }
    if (!cached.json) {
      cached.json = serializeBody(buildJsonEnvelope(cached.records, Boolean(data)));
    }
    return respondWithSerialized(
      req,
      cached.json,
      "application/json; charset=utf-8",
      cached.records.length,
    );
  }

  const filtered = filterClearinghouseCases(unifiedCases(data), {
    priorityTier,
    minPriority,
    impact,
    sort,
    severity,
    epistemicClass,
    status,
    proofComplete,
    maxFpr,
    issn,
    funder,
    doi,
    q,
  });

  const total = filtered.length;
  let page = filtered;
  let pagination: { total: number; offset: number; limit?: number } | undefined;
  if (hasPagination) {
    const parsedOffset = Number.parseInt(offsetParam ?? "0", 10);
    const offset = Number.isFinite(parsedOffset) && parsedOffset > 0 ? parsedOffset : 0;
    const parsedLimit = limitParam !== null ? Number.parseInt(limitParam, 10) : Number.NaN;
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(500, parsedLimit) : undefined;
    page = limit !== undefined ? filtered.slice(offset, offset + limit) : filtered.slice(offset);
    pagination = limit !== undefined ? { total, offset, limit } : { total, offset };
  }

  if (format === "ndjson") {
    return respondWithSerialized(
      req,
      serializeBody(formatNdjson(page)),
      "application/x-ndjson; charset=utf-8",
      total,
    );
  }

  return respondWithSerialized(
    req,
    serializeBody(buildJsonEnvelope(page, Boolean(data), pagination)),
    "application/json; charset=utf-8",
    total,
  );
}
