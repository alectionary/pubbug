import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import {
  getExplorerCommentBundle,
  getHomeRows,
  getHomeSnapshotBundle,
  getObservedBundle,
} from "@/lib/home-data";
import { observationCatalog } from "@/lib/paper-observations";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

const CACHE_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "public, max-age=15, stale-while-revalidate=60",
};

type CachedJson = {
  json: string;
  etag: string;
};

const observationsCache = new WeakMap<object, CachedJson>();
const assessmentsCache = new WeakMap<object, CachedJson>();
const commentsCache = new WeakMap<object, CachedJson>();
const findingsCache = new WeakMap<object, CachedJson>();
const rowsCache = new WeakMap<object, CachedJson>();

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

function cachedJsonResponse(
  request: Request,
  cache: WeakMap<object, CachedJson>,
  key: object,
  build: () => unknown,
) {
  let entry = cache.get(key);
  if (!entry) {
    const json = JSON.stringify(build());
    const etag = `W/"${createHash("sha256").update(json).digest("hex").slice(0, 32)}"`;
    entry = { json, etag };
    cache.set(key, entry);
  }
  const headers = { ...CACHE_HEADERS, etag: entry.etag };
  if (matchesIfNoneMatch(request.headers.get("if-none-match"), entry.etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(entry.json, { headers });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const part = searchParams.get("part");

  if (part === "observations") {
    const { observations } = getObservedBundle(observationCatalog().papers);
    return cachedJsonResponse(request, observationsCache, observations, () => ({ observations }));
  }

  if (part === "assessments") {
    const snapshot = await community().catch(() => null);
    const { assessments } = getHomeSnapshotBundle(snapshot);
    return cachedJsonResponse(request, assessmentsCache, assessments, () => ({ items: assessments }));
  }

  if (part === "comments") {
    const snapshot = await community().catch(() => null);
    const { comments } = getExplorerCommentBundle(snapshot);
    return cachedJsonResponse(request, commentsCache, comments, () => ({ comments }));
  }

  if (part === "findings") {
    const snapshot = await community().catch(() => null);
    const { findings } = getHomeSnapshotBundle(snapshot);
    return cachedJsonResponse(request, findingsCache, findings, () => ({ findings }));
  }

  if (part === "rows") {
    const snapshot = await community().catch(() => null);
    const rows = getHomeRows(snapshot, observationCatalog().papers);
    return cachedJsonResponse(request, rowsCache, rows, () => ({ rows }));
  }

  return NextResponse.json({ error: "Unknown part" }, { status: 400 });
}
