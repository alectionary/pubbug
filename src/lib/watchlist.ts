import type { WatchItem } from "./community";

export const watchKey = "pubbug_local_watchlist";

export function readWatches(): WatchItem[] {
  try {
    const rows = JSON.parse(localStorage.getItem(watchKey) || "[]");
    return Array.isArray(rows) ? rows.filter(row =>
      typeof row?.doi === "string" && row.doi.trim() &&
      typeof row.title === "string" && Number.isFinite(row.created)
    ) : [];
  } catch { return []; }
}

export function storeWatches(rows: WatchItem[]) {
  localStorage.setItem(watchKey,JSON.stringify(rows));
  window.dispatchEvent(new Event(watchKey));
}

export function samePaper(a:string,b:string) {
  return a.toLowerCase() === b.toLowerCase();
}

export function mergeWatches(account:WatchItem[],local:WatchItem[]) {
  const papers = new Map<string,WatchItem>();
  for (const row of [...account,...local]) {
    const key = row.doi.toLowerCase();
    const previous = papers.get(key);
    papers.set(key,previous ? {...previous,created:Math.min(previous.created,row.created)} : row);
  }
  return [...papers.values()];
}
