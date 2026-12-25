import { publishedAssessments } from "./editorial";
import { fetchOpenAlexBatch } from "./batch";
import { publicData, type Entry } from "./community";
import { normalizeIdentifier } from "./proof";

export type StorePayload = Record<string, unknown>;

const CITATION_CACHE_TTL_MS = 60 * 60 * 1000;
const citationCache = new Map<string, { citations: number; fetchedAt: number }>();

async function enrichCommunityCitations(entries: Entry[]): Promise<Entry[]> {
  if (process.env.PUBBUG_LIVE === "0") return entries;
  const now = Date.now();
  const identifiers = new Map<string, string>();
  for (const entry of entries) {
    if (!entry.draft || typeof entry.draft.meta?.citations === "number") continue;
    const norm = normalizeIdentifier(entry.draft.doi);
    identifiers.set(norm.toLowerCase(), norm);
  }
  for (const [key, cached] of citationCache) {
    if (!identifiers.has(key) || now - cached.fetchedAt >= CITATION_CACHE_TTL_MS) {
      citationCache.delete(key);
    }
  }
  const missing = [...identifiers].filter(([key]) => !citationCache.has(key)).slice(0, 40);
  if (missing.length) {
    const works = await fetchOpenAlexBatch(missing.map(([, id]) => id), 2500);
    for (const [key] of missing) {
      const citations = works.get(key)?.cited_by_count;
      if (typeof citations === "number" && Number.isFinite(citations)) {
        citationCache.set(key, { citations, fetchedAt: now });
      }
    }
  }
  return entries.map((entry) => {
    if (!entry.draft || typeof entry.draft.meta?.citations === "number") return entry;
    const key = normalizeIdentifier(entry.draft.doi).toLowerCase();
    const cached = citationCache.get(key);
    if (!cached) return entry;
    return {
      ...entry,
      draft: {
        ...entry.draft,
        meta: {
          ...entry.draft.meta,
          citations: cached.citations,
        },
      },
    };
  });
}

export interface CommunityStoreResponse {
  profiles?: Array<{ handle: string; orcid: string }>;
  entries: Entry[];
  pendingCount?: number;
  registrations30d?: number | null;
  viaInvite30d?: number | null;
}

export async function store(data: StorePayload): Promise<Response> {
  const key = process.env.PUBBUG_STORE_KEY;
  if (!key) throw new Error("Missing store configuration");
  return fetch(process.env.PUBBUG_STORE_URL || "https://store.pubbug.org/", {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    headers: {
      authorization: "Bearer " + key,
      "content-type": "application/json",
    },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(8000),
  });
}

async function loadCommunity() {
  const res = await store({ op: "public" });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error("Community temporarily unavailable");
  }
  const {
    profiles = [],
    entries,
    pendingCount = 0,
    registrations30d = null,
    viaInvite30d = null,
  } = (await res.json()) as CommunityStoreResponse;
  const enrichedEntries = await publishedAssessments(await enrichCommunityCitations(entries));
  return {
    ...publicData(enrichedEntries),
    editorialCount: enrichedEntries.filter(e => "editorial" in e && e.editorial).length,
    submissionCount: enrichedEntries.length,
    profiles,
    pendingCount,
    registrations30d,
    viaInvite30d,
  };
}

let pendingCommunity: ReturnType<typeof loadCommunity> | undefined;

export function community() {
  pendingCommunity ??= loadCommunity().finally(() => {
    pendingCommunity = undefined;
  });
  return pendingCommunity;
}
