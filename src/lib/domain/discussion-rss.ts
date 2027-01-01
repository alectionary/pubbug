import { questionActivity } from "./question-watch";
import type { PublishedComment } from "./discussion";
import type { Hit, Options } from "./discussion-search";
import { excerpt, filters, searchPath } from "./discussion-search";
import { getProcessMap, setBoundedLru, touchBoundedLru } from "../process-cache";

const origin = "https://pubbug.org";
const BATCH_TTL_MS = 3_600_000;
const MAX_BATCH_CACHE = 256;
const MAX_CROSSREF_BYTES = 5_000_000;

export function xml(s: string) {
  return s.toWellFormed().replace(/\p{Cc}|[\ufffe\uffff]/gu, c => ["\t","\r","\n"].includes(c) ? c : "")
    .replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
    .replaceAll('"',"&quot;").replaceAll("'","&apos;");
}

export function rssItem(url: string, title: string, detail: string, time: number, id = url) {
  return '<item><title>' + xml(title) + '</title><link>' + xml(url) + '</link><guid isPermaLink="false">' +
    xml(id) + '</guid>' + (Number.isFinite(time) ? '<pubDate>' + new Date(time).toUTCString() + '</pubDate>' : '') +
    '<description>' + xml(xml(detail)) + '</description></item>';
}

export function postItem(post: Hit) {
  const title = [post.type,post.disclosure,post.title].filter(Boolean).join(" · ");
  const detail = [post.name,post.location,excerpt(post.body,[],600),post.source].filter(Boolean).join(" · ");
  return rssItem(post.url,title,detail,post.date);
}

export function searchRss(results: Hit[], options: Options) {
  const title = ["PubBug",filters[options.filter],options.query].filter(Boolean).join(" · ");
  return '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>' + xml(title) +
    '</title><link>' + xml(origin + searchPath(options)) + '</link><description>Published contributions on PubBug</description>' +
    results.slice(0,100).map(postItem).join("") + '</channel></rss>';
}

export function threadRss(number: number, posts: PublishedComment[], index: Hit[], now: number) {
  const {posts: visible, updates} = questionActivity([{number, since:0, read:[]}],posts,now);
  const root = index.find(post => post.number === number);
  if (!root || !visible.has(number)) return null;
  const replies = new Set(updates.map(update => update.post.number));
  const items = index.filter(row => replies.has(row.number)).slice(0,99);
  const title = "PubBug #" + number + " · " + excerpt(root.body,[],100);
  return '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>' + xml(title) +
    '</title><link>' + xml(root.url) + '</link><description>Original post and the latest public replies on this thread</description>' +
    [...items,root].map(postItem).join("") + '</channel></rss>';
}

type CrossrefNotice = {DOI?:string; label?:string; type?:string; updated?:{timestamp?:number}};
type CrossrefRow = {
  DOI?: string; title?: string[]; "container-title"?: string[];
  "updated-by"?: CrossrefNotice[];
};

const batchCache = getProcessMap<string, { rows: CrossrefRow[]; expires: number }>("discussion-rss:batchCache");
const batchLoads = getProcessMap<string, Promise<{ rows: CrossrefRow[]; incomplete: boolean }>>("discussion-rss:batchLoads");

export function resetPublisherFeedCache() {
  batchCache.clear();
  batchLoads.clear();
}

function projectCrossrefRow(raw: CrossrefRow | null | undefined): CrossrefRow | null {
  if (!raw || typeof raw !== "object") return null;
  const out: CrossrefRow = {};
  if (typeof raw.DOI === "string") out.DOI = raw.DOI;
  if (Array.isArray(raw.title)) {
    const titles = raw.title.filter((t): t is string => typeof t === "string").slice(0, 2);
    if (titles.length) out.title = titles;
  }
  if (Array.isArray(raw["container-title"])) {
    const containers = raw["container-title"].filter((t): t is string => typeof t === "string").slice(0, 2);
    if (containers.length) out["container-title"] = containers;
  }
  if (Array.isArray(raw["updated-by"])) {
    const notices: CrossrefNotice[] = [];
    for (const n of raw["updated-by"]) {
      if (!n || typeof n !== "object") continue;
      const item: CrossrefNotice = {};
      if (typeof n.DOI === "string") item.DOI = n.DOI;
      if (typeof n.label === "string") item.label = n.label;
      if (typeof n.type === "string") item.type = n.type;
      if (n.updated && typeof n.updated.timestamp === "number") {
        item.updated = { timestamp: n.updated.timestamp };
      }
      notices.push(item);
    }
    if (notices.length) out["updated-by"] = notices;
  }
  return out;
}

export function publisherItems(rows: CrossrefRow[], requested: Set<string>, journal: string) {
  const updates = new Map<string,{date:number; item:string}>();
  for (const row of rows) {
    const doi = row.DOI?.toLowerCase();
    if (!doi || !requested.has(doi) || (journal && !row["container-title"]?.[0]?.toLowerCase().includes(journal))) continue;
    for (const notice of row["updated-by"] || []) {
      const id = notice.DOI?.toLowerCase();
      if (!id || !/^10\.\d{4,9}\/\S+$/u.test(id)) continue;
      const key = doi + "/notice/" + id;
      if (updates.has(key)) continue;
      const date = notice.updated?.timestamp ?? NaN;
      const title = (notice.label || notice.type || "Publisher update") + " · " + (row.title?.[0] || doi);
      updates.set(key,{date, item:rssItem("https://doi.org/" + id,title,"Crossref records an update to " + doi + ". Read the notice for its scope.",date,key)});
    }
  }
  return [...updates.values()].toSorted((a,b)=>b.date - a.date).map(update=>update.item);
}

async function publisherBatch(batch: string[]) {
  const single = batch.length === 1 ? batch[0] : undefined;
  const cacheKey = batch.map(id => id.toLowerCase()).join(",");
  const now = Date.now();
  const cached = touchBoundedLru(batchCache, cacheKey);
  if (cached && cached.expires > now) {
    return { rows: cached.rows, incomplete: false };
  }
  if (cached) batchCache.delete(cacheKey);
  const pending = batchLoads.get(cacheKey);
  if (pending) return pending;

  const path = single ? "/" + encodeURIComponent(single) : "?" + new URLSearchParams({
    filter:batch.map(id=>"doi:"+id).join(","),select:"DOI,updated-by,title,container-title",rows:String(batch.length),
  });
  const task = (async () => {
    const result = await fetch("https://api.crossref.org/works" + path, {
      headers:{"User-Agent":"PubBug/1 (https://pubbug.org)"}, signal:AbortSignal.timeout(6000), cache:"no-store",
    });
    const contentLength = Number(result.headers.get("content-length"));
    if (!result.ok || (Number.isFinite(contentLength) && contentLength > MAX_CROSSREF_BYTES)) {
      await result.body?.cancel().catch(() => {});
      return {rows:[],incomplete:!(single && result.status===404)};
    }
    const payload = (await result.json()) as { message?: CrossrefRow & { items?: CrossrefRow[] } };
    const message = payload?.message;
    const rawRows: CrossrefRow[] = single
      ? (message ? [message] : [])
      : (Array.isArray(message?.items) ? message.items : []);
    const rows = rawRows.map(projectCrossrefRow).filter((r): r is CrossrefRow => r !== null);
    const found = new Set(rows.map(row=>row.DOI?.toLowerCase()));
    const incomplete = batch.some(id=>!found.has(id.toLowerCase()));
    if (!incomplete) {
      setBoundedLru(batchCache, cacheKey, { rows, expires: Date.now() + BATCH_TTL_MS }, MAX_BATCH_CACHE);
    }
    return {rows,incomplete};
  })().finally(() => {
    batchLoads.delete(cacheKey);
  });
  batchLoads.set(cacheKey, task);
  return task;
}

export async function publisherFeed(ids: Set<string>, journal: string) {
  const dois = [...ids].filter(id => id.length <= 250 && /^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/iu.test(id));
  const requests = [];
  for (let offset=0; offset<dois.length; offset+=20) {
    requests.push(publisherBatch(dois.slice(offset,offset+20)).catch(()=>({rows:[],incomplete:true})));
  }
  const batches = await Promise.all(requests);
  return {
    items:publisherItems(batches.flatMap(batch=>batch.rows),new Set(dois),journal),
    incomplete:batches.some(batch=>batch.incomplete),
  };
}
