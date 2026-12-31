import { statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import signals from "../../data/search-citations.json";
import { normalizeWords } from "./domain/paper-search";
import { getProcessSlot } from "./process-cache";

type Signal = { wid:string; pmc:string; title:string; kind:string; index:number; digest:string };
const sources: Record<string, Signal[]> = signals;
export type CitationHit = { doi:string; source:string; title:string; href:string; kind:string; excerpt:string };

export { citationIntent } from "./domain/discovery-rank";

const STAT_TTL_MS = 2_000;
type Prepared = ReturnType<DatabaseSync["prepare"]>;
type CachedCitationDb = {
  path: string;
  sig: string;
  checkedAt: number;
  db: DatabaseSync;
  verify: Prepared;
  recent: Prepared;
};

const cachedDbSlot = getProcessSlot<CachedCitationDb | null>("search-citations:db");

function closeCitationDb() {
  const existing = cachedDbSlot.value;
  if (!existing) return;
  try { existing.db.close(); } catch {}
  cachedDbSlot.value = null;
}

function getCitationDb(path: string): CachedCitationDb | null {
  const now = Date.now();
  const existing = cachedDbSlot.value;
  if (existing && existing.path === path && now - existing.checkedAt < STAT_TTL_MS) {
    return existing;
  }
  try {
    const st = statSync(path);
    const sig = `${st.ino}:${st.mtimeMs}:${st.size}`;
    if (existing && existing.path === path && existing.sig === sig) {
      existing.checkedAt = now;
      return existing;
    }
    closeCitationDb();
    const db = new DatabaseSync(path, { readOnly: true });
    db.exec("PRAGMA busy_timeout=100; PRAGMA query_only=ON; PRAGMA cache_size=-1000;");
    const entry: CachedCitationDb = {
      path,
      sig,
      checkedAt: now,
      db,
      verify: db.prepare("SELECT contexts,pmc,title FROM links WHERE doi=? AND wid=? AND state='checked'"),
      recent: db.prepare("SELECT wid,pmc,title FROM links WHERE doi=? ORDER BY year DESC, wid LIMIT 8"),
    };
    cachedDbSlot.value = entry;
    return entry;
  } catch {
    closeCitationDb();
    return null;
  }
}

export function citationExcerpt(raw:string, signal:Signal) {
  const values:unknown = JSON.parse(raw);
  if (!Array.isArray(values)) return "";
  const text:unknown = values[signal.index];
  if (typeof text !== "string" || createHash("sha256").update(text).digest("hex") !== signal.digest) return "";
  const parts=text.split("PUBBUGTARGET");
  if (parts.length !== 2) return "";
  const before=parts[0]?.trim().split(/\s+/) ?? [];
  const after=parts[1]?.trim().split(/\s+/) ?? [];
  const left=Math.min(22,Math.max(14,22-after.length));
  return (before.length>left?"… ":"") + before.slice(-left).join(" ") + " [citation] " +
    after.slice(0,22-Math.min(left,before.length)).join(" ") + (after.length>22-Math.min(left,before.length)?" …":"");
}

export function searchCitations(seeds: {id:string;title:string}[], terms:string[], intent:string, directory:Map<string,string>) {
  const hits:CitationHit[]=[];
  const path=process.env.PUBBUG_SEARCH_LITERATURE ?? "/srv/pubbug-literature/literature.db";
  const entry=getCitationDb(path);
  if (!entry) return {hits,available:false};
  try {
    const { verify, recent: recentStmt } = entry;
    const seedIds = new Set(seeds.map(s=>s.id.toLowerCase()));
    for (const [doi,rows] of Object.entries(sources)) {
      const source=directory.get(doi);
      if (!source) continue;
      for (const signal of rows) {
        if (intent && intent!=="Cites" && signal.kind!==intent) continue;
        if (!seedIds.has(doi) && (!intent || intent==="Cites" || !terms.every(t=>normalizeWords(source+" "+signal.title).includes(t)))) continue;
        const row=verify.get(doi,signal.wid);
        if (!row || row.pmc!==signal.pmc || row.title!==signal.title || !/^PMC\d+$/.test(signal.pmc)) continue;
        const excerpt=citationExcerpt(String(row.contexts),signal);
        if (!excerpt) continue;
        hits.push({doi,source,title:signal.title,kind:signal.kind,excerpt,href:"https://pmc.ncbi.nlm.nih.gov/articles/"+signal.pmc+"/"});
      }
    }
    const first=seeds[0];
    if (first && (!intent || intent==="Cites")) {
      const doi=first.id.toLowerCase();
      const recent=recentStmt.all(doi);
      for (const row of recent) {
        const href=/^PMC\d+$/.test(String(row.pmc)) ? "https://pmc.ncbi.nlm.nih.gov/articles/"+row.pmc+"/" :
          /^W\d+$/.test(String(row.wid)) ? "https://openalex.org/"+row.wid :
          /^br\/\d+$/.test(String(row.wid)) ? "https://w3id.org/oc/meta/"+row.wid : "";
        if (!href || !row.title || hits.some(hit=>hit.href===href)) continue;
        hits.push({doi,source:first.title,title:String(row.title),kind:"Cites",excerpt:"",href});
      }
    }
    return {hits,available:true};
  } catch {
    closeCitationDb();
    return {hits,available:false};
  }
}
