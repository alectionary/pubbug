import { questionActivity } from "./question-watch";
import type { PublishedComment } from "./discussion";
import type { Hit, Options } from "./discussion-search";
import { excerpt, filters, searchPath } from "./discussion-search";

const origin = "https://pubbug.org";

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

type CrossrefRow = {
  DOI?: string; title?: string[]; "container-title"?: string[];
  "updated-by"?: {DOI?:string; label?:string; type?:string; updated?:{timestamp?:number}}[];
};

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
  const path = single ? "/" + encodeURIComponent(single) : "?" + new URLSearchParams({
    filter:batch.map(id=>"doi:"+id).join(","),select:"DOI,updated-by,title,container-title",rows:String(batch.length),
  });
  const result = await fetch("https://api.crossref.org/works" + path, {
    headers:{"User-Agent":"PubBug/1 (https://pubbug.org)"}, signal:AbortSignal.timeout(6000), next:{revalidate:3600},
  });
  if (!result.ok) {
    await result.body?.cancel();
    return {rows:[],incomplete:!(single && result.status===404)};
  }
  const {message} = await result.json();
  const rows:CrossrefRow[] = single ? [message] : message.items;
  const found = new Set(rows.map(row=>row.DOI?.toLowerCase()));
  return {rows,incomplete:batch.some(id=>!found.has(id))};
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
