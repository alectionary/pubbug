import { editorialFileKey, publishedAssessments } from "./editorial";
import { fetchOpenAlexBatch } from "./batch";
import { publicData, type Entry } from "./community";
import { normalizeIdentifier } from "./proof";

export type StorePayload = Record<string, unknown>;

const CITATION_HIT_TTL_MS = 60 * 60 * 1000;
const CITATION_MISS_TTL_MS = 15 * 60 * 1000;
const OPENALEX_BACKOFF_MS = 15 * 60 * 1000;

const citationCache = new Map<string, { citations: number | null; fetchedAt: number }>();
let citationVersion = 0;
let citationRefreshInFlight = false;
let openAlexBackoffUntil = 0;

function scheduleCitationRefresh(missing: Array<[string, string]>) {
  if (citationRefreshInFlight || !missing.length || Date.now() < openAlexBackoffUntil) return;
  citationRefreshInFlight = true;
  void (async () => {
    try {
      const works = await fetchOpenAlexBatch(missing.map(([, id]) => id), 2500);
      const now = Date.now();
      if (works.size === 0) {
        openAlexBackoffUntil = now + OPENALEX_BACKOFF_MS;
        for (const [key] of missing) {
          citationCache.set(key, { citations: null, fetchedAt: now });
        }
        return;
      }
      let updated = false;
      for (const [key] of missing) {
        const citations = works.get(key)?.cited_by_count;
        if (typeof citations === "number" && Number.isFinite(citations)) {
          const prev = citationCache.get(key);
          if (!prev || prev.citations !== citations) updated = true;
          citationCache.set(key, { citations, fetchedAt: now });
        } else {
          citationCache.set(key, { citations: null, fetchedAt: now });
        }
      }
      if (updated) citationVersion++;
    } catch {
      openAlexBackoffUntil = Date.now() + OPENALEX_BACKOFF_MS;
    } finally {
      citationRefreshInFlight = false;
    }
  })();
}

function applyCommunityCitations(entries: Entry[]): Entry[] {
  if (process.env.PUBBUG_LIVE === "0") return entries;
  const now = Date.now();
  const identifiers = new Map<string, string>();
  for (const entry of entries) {
    if (!entry.draft || typeof entry.draft.meta?.citations === "number") continue;
    const norm = normalizeIdentifier(entry.draft.doi);
    identifiers.set(norm.toLowerCase(), norm);
  }
  for (const [key, cached] of citationCache) {
    const ttl = cached.citations === null ? CITATION_MISS_TTL_MS : CITATION_HIT_TTL_MS;
    if (!identifiers.has(key) || now - cached.fetchedAt >= ttl) {
      citationCache.delete(key);
    }
  }
  const missing = [...identifiers].filter(([key]) => !citationCache.has(key)).slice(0, 40);
  if (missing.length) scheduleCitationRefresh(missing);
  return entries.map((entry) => {
    if (!entry.draft || typeof entry.draft.meta?.citations === "number") return entry;
    const key = normalizeIdentifier(entry.draft.doi).toLowerCase();
    const cached = citationCache.get(key);
    if (!cached || cached.citations === null) return entry;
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
  version?: string;
  unchanged?: boolean;
  profiles?: Array<{ handle: string; orcid: string }>;
  entries?: Entry[];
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

async function buildSnapshot(raw: {
  profiles: Array<{ handle: string; orcid: string }>;
  entries: Entry[];
  pendingCount: number;
  registrations30d: number | null;
  viaInvite30d: number | null;
}) {
  const enrichedEntries = await publishedAssessments(applyCommunityCitations(raw.entries));
  return {
    ...publicData(enrichedEntries),
    editorialCount: enrichedEntries.filter((e) => "editorial" in e && e.editorial).length,
    submissionCount: enrichedEntries.length,
    profiles: raw.profiles,
    pendingCount: raw.pendingCount,
    registrations30d: raw.registrations30d,
    viaInvite30d: raw.viaInvite30d,
  };
}

type BuiltCommunity = Awaited<ReturnType<typeof buildSnapshot>>;

let cachedCommunity:
  | {
      storeVersion: string;
      editorialKey: string;
      citationVersion: number;
      raw: {
        profiles: Array<{ handle: string; orcid: string }>;
        entries: Entry[];
        pendingCount: number;
        registrations30d: number | null;
        viaInvite30d: number | null;
      };
      value: BuiltCommunity;
    }
  | undefined;

async function loadCommunity(): Promise<BuiltCommunity> {
  const ifVersion = cachedCommunity?.storeVersion;
  const [res, editorialKey] = await Promise.all([
    store(ifVersion ? { op: "public", ifVersion } : { op: "public" }),
    editorialFileKey(),
  ]);
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error("Community temporarily unavailable");
  }
  const payload = (await res.json()) as CommunityStoreResponse;
  if (payload.unchanged && cachedCommunity) {
    if (
      cachedCommunity.editorialKey === editorialKey &&
      cachedCommunity.citationVersion === citationVersion
    ) {
      return cachedCommunity.value;
    }
    const rebuilt = await buildSnapshot(cachedCommunity.raw);
    cachedCommunity = {
      ...cachedCommunity,
      editorialKey,
      citationVersion,
      value: rebuilt,
    };
    return rebuilt;
  }
  const raw = {
    profiles: payload.profiles ?? [],
    entries: payload.entries ?? [],
    pendingCount: payload.pendingCount ?? 0,
    registrations30d: payload.registrations30d ?? null,
    viaInvite30d: payload.viaInvite30d ?? null,
  };
  const value = await buildSnapshot(raw);
  if (typeof payload.version === "string" && payload.version) {
    cachedCommunity = {
      storeVersion: payload.version,
      editorialKey,
      citationVersion,
      raw,
      value,
    };
  } else {
    cachedCommunity = undefined;
  }
  return value;
}

let pendingCommunity: Promise<BuiltCommunity> | undefined;

export function community() {
  pendingCommunity ??= loadCommunity().finally(() => {
    pendingCommunity = undefined;
  });
  return pendingCommunity;
}
