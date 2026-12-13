import { publicData, type Entry } from "./community";
export async function store(data: object) {
  const key = process.env.PUBBUG_STORE_KEY;
  if (!key) throw Error("Missing store configuration");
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
  if (!res.ok) throw Error("Community temporarily unavailable");
  const {
    entries,
    pendingCount = 0,
  }: { entries: Entry[]; pendingCount: number } = await res.json();
  return { ...publicData(entries), pendingCount };
}
