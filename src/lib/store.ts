import { editorialFileKey, publishedAssessments } from "./editorial";
import { fetchOpenAlexBatch } from "./batch";
import { publicData, type Entry } from "./community";
import { normalizeIdentifier } from "./proof";

export type StorePayload = Record<string, unknown>;

const CITATION_HIT_TTL_MS = 60 * 60 * 1000;
const CITATION_MISS_TTL_MS = 15 * 60 * 1000;
const COMMUNITY_FRESH_TTL_MS = 5_000;
const COMMUNITY_STALE_TTL_MS = 15_000;

const citationCache = new Map<string, { citations: number | null; fetchedAt: number }>();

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
    const ttl = cached.citations === null ? CITATION_MISS_TTL_MS : CITATION_HIT_TTL_MS;
    if (!identifiers.has(key) || now - cached.fetchedAt >= ttl) {
      citationCache.delete(key);
    }
  }
  const allMissing = [...identifiers].filter(([key]) => !citationCache.has(key));
  const batch = allMissing.slice(0, 40);
  if (batch.length) {
    const works = await fetchOpenAlexBatch(batch.map(([, id]) => id), 2500);
    const fetchedAt = Date.now();
    if (works.size === 0) {
      for (const [key] of allMissing) {
        citationCache.set(key, { citations: null, fetchedAt });
      }
    } else {
      for (const [key] of batch) {
        const citations = works.get(key)?.cited_by_count;
        citationCache.set(key, {
          citations: typeof citations === "number" && Number.isFinite(citations) ? citations : null,
          fetchedAt,
        });
      }
    }
  }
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

type BuiltCommunity = Awaited<ReturnType<typeof buildSnapshot>>;

let writeEpoch = 0;

let cachedCommunity:
  | {
      storeVersion: string;
      editorialKey: string;
      checkedAt: number;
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

export async function store(data: StorePayload): Promise<Response> {
  const key = process.env.PUBBUG_STORE_KEY;
  if (!key) throw new Error("Missing store configuration");
  const isWrite = data.op !== "public";
  if (isWrite) {
    writeEpoch += 1;
    if (cachedCommunity) cachedCommunity.checkedAt = 0;
  }
  try {
    return await fetch(process.env.PUBBUG_STORE_URL || "https://store.pubbug.org/", {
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
  } finally {
    if (isWrite) {
      writeEpoch += 1;
      if (cachedCommunity) cachedCommunity.checkedAt = 0;
    }
  }
}

async function buildSnapshot(raw: {
  profiles: Array<{ handle: string; orcid: string }>;
  entries: Entry[];
  pendingCount: number;
  registrations30d: number | null;
  viaInvite30d: number | null;
}) {
  const enrichedEntries = await publishedAssessments(await enrichCommunityCitations(raw.entries));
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

async function loadCommunity(): Promise<BuiltCommunity> {
  const epoch = writeEpoch;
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
  const checkedAt = epoch === writeEpoch ? Date.now() : 0;
  if (payload.unchanged && cachedCommunity) {
    if (cachedCommunity.editorialKey === editorialKey) {
      cachedCommunity.checkedAt = checkedAt;
      return cachedCommunity.value;
    }
    const rebuilt = await buildSnapshot(cachedCommunity.raw);
    cachedCommunity = {
      ...cachedCommunity,
      editorialKey,
      checkedAt,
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
      checkedAt,
      raw,
      value,
    };
  } else {
    cachedCommunity = undefined;
  }
  return value;
}

let pendingCommunity: { epoch: number; promise: Promise<BuiltCommunity> } | undefined;

function triggerRefresh(): Promise<BuiltCommunity> {
  if (pendingCommunity && pendingCommunity.epoch === writeEpoch) {
    return pendingCommunity.promise;
  }
  const epoch = writeEpoch;
  const promise = loadCommunity().finally(() => {
    if (pendingCommunity?.promise === promise) {
      pendingCommunity = undefined;
    }
  });
  pendingCommunity = { epoch, promise };
  return promise;
}

export function community(): Promise<BuiltCommunity> {
  if (
    process.env.PUBBUG_LIVE !== "0" &&
    cachedCommunity &&
    cachedCommunity.storeVersion.length > 0 &&
    cachedCommunity.checkedAt > 0
  ) {
    const age = Date.now() - cachedCommunity.checkedAt;
    if (age < COMMUNITY_FRESH_TTL_MS) {
      return Promise.resolve(cachedCommunity.value);
    }
    if (age < COMMUNITY_STALE_TTL_MS) {
      void triggerRefresh().catch(() => {});
      return Promise.resolve(cachedCommunity.value);
    }
  }
  return triggerRefresh();
}
