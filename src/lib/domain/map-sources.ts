import { z } from "zod";

export function doiKey(raw: string) {
  const value = raw.trim().toLowerCase().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/, "");
  return /^10\.\d{4,9}\/[^\s<>\p{Cc}]{1,240}$/u.test(value) ? value : "";
}

const refSchema = z.object({
  key:z.string().optional(), DOI:z.string().optional(), year:z.string().optional(),
  author:z.string().optional(), "article-title":z.string().optional(), "journal-title":z.string().optional(),
  "doi-asserted-by":z.string().optional(), unstructured:z.string().optional()
});
const date = z.object({"date-parts":z.array(z.array(z.number().nullable()))}).nullish();
const record = z.object({
  DOI:z.string(), title:z.array(z.string()).optional(), publisher:z.string().optional(),
  "container-title":z.array(z.string()).optional(), "reference-count":z.number().optional(),
  "is-referenced-by-count":z.number().optional(), reference:z.array(refSchema).optional(),
  author:z.array(z.object({given:z.string().optional(),family:z.string().optional(),name:z.string().optional(),ORCID:z.string().optional(),
    affiliation:z.array(z.object({name:z.string()})).optional()})).optional(),
  funder:z.array(z.object({name:z.string(),award:z.array(z.string()).optional(),DOI:z.string().optional()})).optional(),
  relation:z.record(z.string(),z.array(z.object({id:z.string()}))).optional(),
  "update-to":z.array(z.object({DOI:z.string(),type:z.string()})).optional(),
  "updated-by":z.array(z.object({DOI:z.string(),type:z.string()})).optional(),
  "published-online":date, "published-print":date, published:date, accepted:date,
  indexed:z.object({"date-time":z.string()}).optional()
});
export type Registry = z.infer<typeof record>;
export type SourceRef = {number:string;anchor:string;title:string;author:string;year:string;doi:string;pmid:string;sections:string[]};
const titleKey=(s:string)=>s.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]/gu,"");
export function reconcile(refs:SourceRef[],external:NonNullable<Registry["reference"]>) {
  const pool=external.slice(0,2000).map((r,i)=>({
    number:r.key || String(i+1),anchor:"",title:r["article-title"] || r.unstructured?.slice(0,180) || r["journal-title"] || "",
    author:r.author || "",year:r.year || "",doi:doiKey(r.DOI || ""),pmid:"",sections:[],
    asserted:r["doi-asserted-by"] || "",key:titleKey(r["article-title"] || "")
  }));
  const used=new Set<number>();
  const paired=refs.map(ref=>{
    const d=doiKey(ref.doi), key=titleKey(ref.title);
    const numbered=/^\d{1,8}$/.test(ref.number)?new RegExp("^ref0*"+Number(ref.number)+"$","i"):null;
    const candidates=pool.flatMap((r,i)=>{
      if(used.has(i)) return [];
      const sameTitle=key.length>=18 && key===r.key;
      const sameKey=r.number===ref.anchor || numbered?.test(r.number);
      const sameDoi=!!d && r.doi===d;
      const score=sameTitle? (sameKey?5:4) : sameDoi && (!key || !r.key)?3:sameKey && (!key || !r.key) && (!r.year || !ref.year || r.year===ref.year)?1:0;
      return score?[{i,score}]:[];
    }).toSorted((a,b)=>b.score-a.score);
    const best=candidates[0];
    const index=best && best.score!==candidates[1]?.score?best.i:-1;
    const r=pool[index];
    if(r) used.add(index);
    return {...ref,doi:d,registry:r?.doi || "",registryKey:r?.number || "",asserted:r?.asserted || "",
      basis:best && r?best.score>=4?"title":best.score===3?"DOI":"reference label":"PMC",
      conflict:!!(r?.doi && d && d!==r.doi)};
  });
  return [...paired,...pool.flatMap((r,i)=>used.has(i)?[]:[{...r,doi:"",registry:r.doi,registryKey:r.number,basis:"Crossref",conflict:false}])];
}

const work=z.object({id:z.string(),doi:z.string().nullable(),ids:z.object({pmid:z.string().nullish(),pmcid:z.string().nullish()}).optional(),title:z.string().nullish(),publication_year:z.number().nullish(),is_retracted:z.boolean().optional(),cited_by_count:z.number().optional()});
const openCitationsUrl="https://api.opencitations.net/index/v2/citations/doi:";
async function remote(url:string) {
  if(process.env.PUBBUG_LIVE==="0") return null;
  try {
    const policy=url.startsWith(openCitationsUrl)?{cache:"no-store" as const}:{next:{revalidate:86400}};
    const res=await fetch(url,{headers:{"User-Agent":"PubBug/1.0 (https://pubbug.org; mailto:hello@pubbug.org)"},...policy,redirect:"error",signal:AbortSignal.timeout(4500)});
    if(!res.ok || Number(res.headers.get("content-length"))>5000000){
      await res.body?.cancel();
      return null;
    }
    const bytes=await res.text();
    return bytes.length<=5000000 ? JSON.parse(bytes) as unknown:null;
  } catch {return null;}
}
const registryCache=new Map<string,{record:Registry;expires:number}>();
export async function crossref(doi:string) {
  const prior=registryCache.get(doi);
  if(process.env.PUBBUG_LIVE==="0") return null;
  if(prior && prior.expires>Date.now()) return prior.record;
  const result=z.object({message:record}).safeParse(await remote("https://api.crossref.org/works/"+encodeURIComponent(doi)));
  if(!result.success || doiKey(result.data.message.DOI)!==doi) return null;
  if(registryCache.size>=24) registryCache.delete(registryCache.keys().next().value || "");
  if((result.data.message.reference?.length || 0)<600) registryCache.set(doi,{record:result.data.message,expires:Date.now()+900000});
  return result.data.message;
}
export async function resolveWork(input:string) {
  const doi=doiKey(input);
  const id=doi?"https://doi.org/"+encodeURIComponent(doi):/^W\d{1,15}$/i.test(input)?input.toUpperCase():/^PMC\d{1,10}$/i.test(input)?"pmcid:"+input.toUpperCase():/^(?:pmid:)?\d{1,10}$/i.test(input)?"pmid:"+input.replace(/^pmid:/i,""):"";
  if(!id) return null;
  const result=work.safeParse(await remote("https://api.openalex.org/works/"+id+"?select=id,doi,ids,title,publication_year,cited_by_count,is_retracted"));
  if(!result.success) return null;
  const w=result.data;
  if(doi && doiKey(w.doi || "")!==doi) return null;
  if(id.startsWith("W") && !w.id.endsWith("/"+id)) return null;
  if(id.startsWith("pmid:") && w.ids?.pmid?.split("/").pop()!==id.slice(5)) return null;
  if(id.startsWith("pmcid:") && w.ids?.pmcid?.match(/(\d+)\/?$/)?.[1]!==id.slice(9)) return null;
  return w;
}
export async function citingPage(id:string,page:number) {
  const wid=id.split("/").pop();
  if(!wid || !/^W\d+$/.test(wid) || page>400) return null;
  const data=z.object({meta:z.object({count:z.number()}),results:z.array(work)}).safeParse(await remote("https://api.openalex.org/works?filter=cites:"+wid+"&select=id,doi,title,ids,publication_year,is_retracted&per_page=25&page="+page));
  return data.success?data.data:null;
}

const europe=z.object({
  request:z.object({id:z.string(),source:z.literal("MED"),offSet:z.number()}),
  hitCount:z.number().int().nonnegative(),
  citationList:z.object({citation:z.array(z.object({id:z.string(),source:z.string(),title:z.string().optional(),pubYear:z.number().optional()}))})
});
const edges=z.array(z.object({cited:z.string(),citing:z.string(),creation:z.string().nullish()}));
type Citation = {wid:string;year:number|null;citing:string};
type RequestSource = (url:string)=>Promise<unknown>;
const citationLists=new Map<string,{records:Citation[];expires:number}>();
const citationLoads=new Map<string,Promise<Citation[]>>();
const maxCachedCitations=20_000;

async function loadCitations(doi:string,request:RequestSource) {
  const result=edges.safeParse(await request(openCitationsUrl+encodeURIComponent(doi).replace("%2F","/")));
  if(!result.success) return [];
  const records=new Map<string,Citation>();
  for(const edge of result.data){
    if(!edge.cited.toLowerCase().split(/\s+/).includes("doi:"+doi)) continue;
    const wid=edge.citing.match(/\bomid:(br\/\d+)\b/)?.[1];
    if(!wid) continue;
    const citing=doiKey(edge.citing.match(/\bdoi:(\S+)/i)?.[1] || "");
    records.set(wid,{wid,citing,year:Number(edge.creation?.slice(0,4)) || null});
  }
  return [...records.values()];
}

async function citationsFor(doi:string) {
  if(process.env.PUBBUG_LIVE==="0") return [];
  const hit=citationLists.get(doi);
  if(hit && hit.expires>Date.now()) return hit.records;
  citationLists.delete(doi);
  const pending=citationLoads.get(doi);
  if(pending) return pending;
  const task=loadCitations(doi,remote);
  citationLoads.set(doi,task);
  try {
    const records=await task;
    if(records.length && records.length<=maxCachedCitations){
      let total=records.length;
      for(const entry of citationLists.values()) total+=entry.records.length;
      for(const [key,entry] of citationLists){
        if(citationLists.size<24 && total<=maxCachedCitations) break;
        citationLists.delete(key);
        total-=entry.records.length;
      }
      citationLists.set(doi,{records,expires:Date.now()+900_000});
    }
    return records;
  } finally {
    citationLoads.delete(doi);
  }
}

export async function fallbackPage(doi:string,pmid:string,page:number,request:RequestSource=remote){
  if(/^\d{1,10}$/.test(pmid)){
    const result=europe.safeParse(await request("https://www.ebi.ac.uk/europepmc/webservices/rest/MED/"+pmid+"/citations?page="+page+"&pageSize=25&format=json"));
    if(result.success && result.data.request.id===pmid && result.data.request.offSet===page-1){
      const rows=result.data.citationList.citation.map(c=>({
        wid:c.source==="MED"?"PMID:"+c.id:c.source+":"+c.id,title:c.title || c.id,year:c.pubYear ?? null,
        pmc:"",citing:"",state:"metadata",xml:null,tables:[]
      }));
      return {provider:"Europe PMC",total:result.data.hitCount,rows};
    }
  }
  const records=await (request===remote?citationsFor(doi):loadCitations(doi,request));
  if(!records.length) return null;
  const rows=records.slice((page-1)*25,page*25).map(({wid,citing,year})=>({
    wid,citing,year,title:citing || wid,pmc:"",state:"metadata",xml:null,tables:[]
  }));
  return {provider:"OpenCitations",total:records.length,rows};
}
