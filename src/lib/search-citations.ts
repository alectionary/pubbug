import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import signals from "../../data/search-citations.json";
import { normalizeWords } from "./domain/paper-search";

type Signal = { wid:string; pmc:string; title:string; kind:string; index:number; digest:string };
const sources: Record<string, Signal[]> = signals;
export type CitationHit = { doi:string; source:string; title:string; href:string; kind:string; excerpt:string };

export function citationIntent(query:string) {
  if (/\b(?:replications?|replicat(?:e|ed|ing)|reproductions?)\b/i.test(query)) return "Replication";
  if (/\b(?:contrasts?|conflict(?:ing|s)?|contradict\w*|disagree\w*)\b/i.test(query)) return "Contrast";
  if (/\b(?:who (?:has )?cited|citing papers?|citations?)\b/i.test(query)) return "Cites";
  return "";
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
  let db:DatabaseSync | undefined;
  try {
    const path=process.env.PUBBUG_SEARCH_LITERATURE ?? "/srv/pubbug-literature/literature.db";
    db=new DatabaseSync(path,{readOnly:true});
    db.exec("PRAGMA busy_timeout=100");
    const verify=db.prepare("SELECT contexts,pmc,title FROM links WHERE doi=? AND wid=? AND state='checked'");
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
      const recent=db.prepare("SELECT wid,pmc,title FROM links WHERE doi=? ORDER BY year DESC, wid LIMIT 8").all(doi);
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
    return {hits,available:false};
  } finally { db?.close(); }
}
