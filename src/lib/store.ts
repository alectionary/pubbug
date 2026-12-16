import { publicData, type Entry } from "./community";

export type StorePayload = Record<string, unknown>;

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

export async function community() {
  const res = await store({ op: "public" });
  if (!res.ok) throw new Error("Community temporarily unavailable");
  const {
    profiles = [],
    entries,
    pendingCount = 0,
    registrations30d = null,
    viaInvite30d = null,
  } = (await res.json()) as CommunityStoreResponse;
  return {
    ...publicData(entries),
    profiles,
    pendingCount,
    registrations30d,
    viaInvite30d,
  };
}
