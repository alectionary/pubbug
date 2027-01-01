import { editorialFileKey, publishedAssessments } from "./editorial";
import { fetchOpenAlexBatch } from "./batch";
import { publicData, type Entry } from "./community";
import { getProcessSingleton, setBoundedLru } from "./process-cache";
import { normalizeIdentifier } from "./proof";

export type StorePayload = Record<string, unknown>;

const CITATION_HIT_TTL_MS = 60 * 60 * 1000;
const CITATION_MISS_TTL_MS = 15 * 60 * 1000;
const COMMUNITY_FRESH_TTL_MS = 5_000;
const MAX_CITATION_CACHE = 2_000;

type RawCommunityData = {
  profiles: Array<{ handle: string; orcid: string }>;
  entries: Entry[];
  pendingCount: number;
  registrations30d: number | null;
  viaInvite30d: number | null;
};

type BuiltCommunity = Awaited<ReturnType<typeof buildSnapshot>>;

type StoreRuntimeState = {
  citationCache: Map<string, { citations: number | null; fetchedAt: number }>;
  inFlightCitations: Promise<void> | undefined;
  writeEpoch: number;
  cachedCommunity:
    | {
        storeVersion: string;
        editorialKey: string;
        checkedAt: number;
        raw: RawCommunityData;
        value: BuiltCommunity;
      }
    | undefined;
  pendingCommunity: { epoch: number; promise: Promise<BuiltCommunity> } | undefined;
};

const state = getProcessSingleton<StoreRuntimeState>("store:runtimeState", () => ({
  citationCache: new Map(),
  inFlightCitations: undefined,
  writeEpoch: 0,
  cachedCommunity: undefined,
  pendingCommunity: undefined,
}));

function collectMissingCitations(entries: Entry[]) {
  const now = Date.now();
  const identifiers = new Map<string, string>();
  for (const entry of entries) {
    if (!entry.draft || typeof entry.draft.meta?.citations === "number") continue;
    const norm = normalizeIdentifier(entry.draft.doi);
    identifiers.set(norm.toLowerCase(), norm);
  }
  for (const [key, cached] of state.citationCache) {
    const ttl = cached.citations === null ? CITATION_MISS_TTL_MS : CITATION_HIT_TTL_MS;
    if (!identifiers.has(key) || now - cached.fetchedAt >= ttl) {
      state.citationCache.delete(key);
    }
  }
  return [...identifiers].filter(([key]) => !state.citationCache.has(key));
}

function applyCachedCitations(entries: Entry[]): Entry[] {
  return entries.map((entry) => {
    if (!entry.draft || typeof entry.draft.meta?.citations === "number") return entry;
    const key = normalizeIdentifier(entry.draft.doi).toLowerCase();
    const cached = state.citationCache.get(key);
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

function scheduleCitationEnrichment(raw: RawCommunityData, storeVersion: string | undefined, epoch: number) {
  if (process.env.PUBBUG_LIVE === "0") return;
  const allMissing = collectMissingCitations(raw.entries);
  const batch = allMissing.slice(0, 40);
  if (!batch.length || state.inFlightCitations) return;
  const task = (async () => {
    const works = await fetchOpenAlexBatch(batch.map(([, id]) => id), 2500);
    const fetchedAt = Date.now();
    let updatedHits = 0;
    if (works.size === 0) {
      for (const [key] of allMissing) {
        setBoundedLru(state.citationCache, key, { citations: null, fetchedAt }, MAX_CITATION_CACHE);
      }
      return;
    }
    const currentByKey = new Map<string, number>();
    if (
      state.cachedCommunity &&
      state.cachedCommunity.storeVersion === storeVersion &&
      state.cachedCommunity.raw === raw
    ) {
      for (const entry of state.cachedCommunity.value.queue) {
        if (typeof entry.draft.meta?.citations === "number") {
          currentByKey.set(
            normalizeIdentifier(entry.draft.doi).toLowerCase(),
            entry.draft.meta.citations,
          );
        }
      }
    }
    for (const [key] of batch) {
      const citations = works.get(key)?.cited_by_count;
      const value = typeof citations === "number" && Number.isFinite(citations) ? citations : null;
      if (value !== null && currentByKey.get(key) !== value) updatedHits++;
      setBoundedLru(state.citationCache, key, { citations: value, fetchedAt }, MAX_CITATION_CACHE);
    }
    if (
      updatedHits > 0 &&
      storeVersion &&
      state.cachedCommunity &&
      state.cachedCommunity.storeVersion === storeVersion &&
      state.cachedCommunity.raw === raw &&
      epoch === state.writeEpoch
    ) {
      const rebuilt = await buildSnapshot(raw);
      if (
        state.cachedCommunity &&
        state.cachedCommunity.storeVersion === storeVersion &&
        state.cachedCommunity.raw === raw &&
        epoch === state.writeEpoch
      ) {
        state.cachedCommunity = { ...state.cachedCommunity, value: rebuilt };
      }
    }
  })()
    .catch(() => {})
    .finally(() => {
      if (state.inFlightCitations === task) state.inFlightCitations = undefined;
    });
  state.inFlightCitations = task;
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

const READ_ONLY_STORE_OPS = new Set([
  "public",
  "me",
  "ballot",
  "monitor_report",
  "participation",
  "ideas_list",
  "idea_get",
  "missions_list",
  "mission_get",
  "swarm_feeds_list",
  "swarm_leads_list",
  "swarm_events_list",
  "swarm_store_summary",
  "swarm_idempotency_get",
  "agent_list",
  "agent_get",
  "agent_auth",
  "compute_overview",
  "compute_node_status",
  "credits_balance",
  "desk",
  "comment_image_get",
]);

export async function store(data: StorePayload): Promise<Response> {
  const key = process.env.PUBBUG_STORE_KEY;
  if (!key) throw new Error("Missing store configuration");
  const opName = String(data.op || "");
  const isWrite = !READ_ONLY_STORE_OPS.has(opName) && !opName.startsWith("preprint_");
  if (isWrite) {
    state.writeEpoch += 1;
    if (state.cachedCommunity) state.cachedCommunity.checkedAt = 0;
  }
  try {
    return await fetch(process.env.PUBBUG_STORE_URL || "https://store.pubbug.org/", {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      headers: {
        authorization: "Bearer " + key,
        ...(opName === "preprint_publish" || opName === "comment_image_upload"
          ? { "x-pubbug-preprint": "1" }
          : {}),
        ...(opName === "swarm_leads_ingest" ? { "x-pubbug-swarm-batch": "1" } : {}),
        "content-type": "application/json",
      },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(8000),
    });
  } finally {
    if (isWrite) {
      state.writeEpoch += 1;
      if (state.cachedCommunity) state.cachedCommunity.checkedAt = 0;
    }
  }
}

async function buildSnapshot(raw: RawCommunityData) {
  const enrichedEntries = await publishedAssessments(applyCachedCitations(raw.entries));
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
  const epoch = state.writeEpoch;
  const ifVersion = state.cachedCommunity?.storeVersion;
  const [res, editorialKey] = await Promise.all([
    store(ifVersion ? { op: "public", ifVersion } : { op: "public" }),
    editorialFileKey(),
  ]);
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error("Community temporarily unavailable");
  }
  const payload = (await res.json()) as CommunityStoreResponse;
  const checkedAt = epoch === state.writeEpoch ? Date.now() : 0;
  if (payload.unchanged && state.cachedCommunity) {
    if (state.cachedCommunity.editorialKey === editorialKey) {
      state.cachedCommunity.checkedAt = checkedAt;
      scheduleCitationEnrichment(state.cachedCommunity.raw, state.cachedCommunity.storeVersion, epoch);
      return state.cachedCommunity.value;
    }
    const rebuilt = await buildSnapshot(state.cachedCommunity.raw);
    state.cachedCommunity = {
      ...state.cachedCommunity,
      editorialKey,
      checkedAt,
      value: rebuilt,
    };
    scheduleCitationEnrichment(state.cachedCommunity.raw, state.cachedCommunity.storeVersion, epoch);
    return rebuilt;
  }
  const raw: RawCommunityData = {
    profiles: payload.profiles ?? [],
    entries: payload.entries ?? [],
    pendingCount: payload.pendingCount ?? 0,
    registrations30d: payload.registrations30d ?? null,
    viaInvite30d: payload.viaInvite30d ?? null,
  };
  const version = typeof payload.version === "string" && payload.version ? payload.version : undefined;
  collectMissingCitations(raw.entries);
  const value = await buildSnapshot(raw);
  if (version) {
    state.cachedCommunity = {
      storeVersion: version,
      editorialKey,
      checkedAt,
      raw,
      value,
    };
  } else {
    state.cachedCommunity = undefined;
  }
  scheduleCitationEnrichment(raw, version, epoch);
  return value;
}

function triggerRefresh(): Promise<BuiltCommunity> {
  if (state.pendingCommunity && state.pendingCommunity.epoch === state.writeEpoch) {
    return state.pendingCommunity.promise;
  }
  const epoch = state.writeEpoch;
  const promise = loadCommunity().finally(() => {
    if (state.pendingCommunity?.promise === promise) {
      state.pendingCommunity = undefined;
    }
  });
  state.pendingCommunity = { epoch, promise };
  return promise;
}

export function community(): Promise<BuiltCommunity> {
  if (
    process.env.PUBBUG_LIVE !== "0" &&
    state.cachedCommunity &&
    state.cachedCommunity.storeVersion.length > 0 &&
    state.cachedCommunity.checkedAt > 0
  ) {
    const age = Date.now() - state.cachedCommunity.checkedAt;
    if (age < COMMUNITY_FRESH_TTL_MS) {
      return Promise.resolve(state.cachedCommunity.value);
    }
    void triggerRefresh().catch(() => {});
    return Promise.resolve(state.cachedCommunity.value);
  }
  return triggerRefresh();
}
