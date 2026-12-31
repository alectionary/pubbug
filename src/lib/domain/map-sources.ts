import { z } from "zod";
import { getProcessMap, setBoundedLru, touchBoundedLru } from "../process-cache";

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
type Work = z.infer<typeof work>;
const citingPageSchema = z.object({meta:z.object({count:z.number()}),results:z.array(work)});
type CitingPageData = z.infer<typeof citingPageSchema>;
const openCitationsUrl="https://api.opencitations.net/index/v2/citations/doi:";
const CACHE_TTL_MS = 900_000;
const MAX_REGISTRY_CACHE = 24;
const MAX_WORK_CACHE = 256;
const MAX_PAGE_CACHE = 64;

async function remote(url:string) {
  if(process.env.PUBBUG_LIVE==="0") return null;
  try {
    const res=await fetch(url,{headers:{"User-Agent":"PubBug/1.0 (https://pubbug.org; mailto:hello@pubbug.org)"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(4500)});
    if(!res.ok || Number(res.headers.get("content-length"))>5000000){
      await res.body?.cancel();
      return null;
    }
    const bytes=await res.text();
    return bytes.length<=5000000 ? JSON.parse(bytes) as unknown:null;
  } catch {return null;}
}
const registryCache=getProcessMap<string,{record:Registry;expires:number}>("map-sources:registryCache");
const registryLoads=getProcessMap<string,Promise<Registry|null>>("map-sources:registryLoads");
const workCache=getProcessMap<string,{work:Work;expires:number}>("map-sources:workCache");
const workLoads=getProcessMap<string,Promise<Work|null>>("map-sources:workLoads");
const citingPageCache=getProcessMap<string,{data:CitingPageData;expires:number}>("map-sources:citingPageCache");
const citingPageLoads=getProcessMap<string,Promise<CitingPageData|null>>("map-sources:citingPageLoads");

export async function crossref(doi:string) {
  if(process.env.PUBBUG_LIVE==="0") return null;
  const now=Date.now();
  const prior=touchBoundedLru(registryCache,doi);
  if(prior && prior.expires>now) return prior.record;
  if(prior) registryCache.delete(doi);
  const pending=registryLoads.get(doi);
  if(pending) return pending;
  const task=(async()=>{
    const result=z.object({message:record}).safeParse(await remote("https://api.crossref.org/works/"+encodeURIComponent(doi)));
    if(!result.success || doiKey(result.data.message.DOI)!==doi) return null;
    if((result.data.message.reference?.length || 0)<600) {
      setBoundedLru(registryCache,doi,{record:result.data.message,expires:Date.now()+CACHE_TTL_MS},MAX_REGISTRY_CACHE);
    }
    return result.data.message;
  })().finally(()=>{
    registryLoads.delete(doi);
  });
  registryLoads.set(doi,task);
  return task;
}
export async function resolveWork(input:string) {
  if(process.env.PUBBUG_LIVE==="0") return null;
  const doi=doiKey(input);
  const id=doi?"https://doi.org/"+encodeURIComponent(doi):/^W\d{1,15}$/i.test(input)?input.toUpperCase():/^PMC\d{1,10}$/i.test(input)?"pmcid:"+input.toUpperCase():/^(?:pmid:)?\d{1,10}$/i.test(input)?"pmid:"+input.replace(/^pmid:/i,""):"";
  if(!id) return null;
  const now=Date.now();
  const cached=touchBoundedLru(workCache,id);
  if(cached && cached.expires>now) return cached.work;
  if(cached) workCache.delete(id);
  const pending=workLoads.get(id);
  if(pending) return pending;
  const task=(async()=>{
    const result=work.safeParse(await remote("https://api.openalex.org/works/"+id+"?select=id,doi,ids,title,publication_year,cited_by_count,is_retracted"));
    if(!result.success) return null;
    const w=result.data;
    if(doi && doiKey(w.doi || "")!==doi) return null;
    if(id.startsWith("W") && !w.id.endsWith("/"+id)) return null;
    if(id.startsWith("pmid:") && w.ids?.pmid?.split("/").pop()!==id.slice(5)) return null;
    if(id.startsWith("pmcid:") && w.ids?.pmcid?.match(/(\d+)\/?$/)?.[1]!==id.slice(9)) return null;
    setBoundedLru(workCache,id,{work:w,expires:Date.now()+CACHE_TTL_MS},MAX_WORK_CACHE);
    return w;
  })().finally(()=>{
    workLoads.delete(id);
  });
  workLoads.set(id,task);
  return task;
}
export async function citingPage(id:string,page:number) {
  if(process.env.PUBBUG_LIVE==="0") return null;
  const wid=id.split("/").pop();
  if(!wid || !/^W\d+$/.test(wid) || page>400) return null;
  const cacheKey=wid+":"+page;
  const now=Date.now();
  const cached=touchBoundedLru(citingPageCache,cacheKey);
  if(cached && cached.expires>now) return cached.data;
  if(cached) citingPageCache.delete(cacheKey);
  const pending=citingPageLoads.get(cacheKey);
  if(pending) return pending;
  const task=(async()=>{
    const data=citingPageSchema.safeParse(await remote("https://api.openalex.org/works?filter=cites:"+wid+"&select=id,doi,title,ids,publication_year,is_retracted&per_page=25&page="+page));
    if(!data.success) return null;
    setBoundedLru(citingPageCache,cacheKey,{data:data.data,expires:Date.now()+CACHE_TTL_MS},MAX_PAGE_CACHE);
    return data.data;
  })().finally(()=>{
    citingPageLoads.delete(cacheKey);
  });
  citingPageLoads.set(cacheKey,task);
  return task;
}

const europe=z.object({
  request:z.object({id:z.string(),source:z.literal("MED"),offSet:z.number()}),
  hitCount:z.number().int().nonnegative(),
  citationList:z.object({citation:z.array(z.object({id:z.string(),source:z.string(),title:z.string().optional(),pubYear:z.number().optional()}))})
});
const edges=z.array(z.object({cited:z.string(),citing:z.string(),creation:z.string().nullish()}));
type Citation = {wid:string;year:number|null;citing:string};
type RequestSource = (url:string)=>Promise<unknown>;
type FallbackRow = {wid:string;title:string;year:number|null;pmc:string;citing:string;state:string;xml:null;tables:never[]};
type FallbackResult = {provider:string;total:number;rows:FallbackRow[]};
const citationLists=getProcessMap<string,{records:Citation[];expires:number}>("map-sources:citationLists");
const citationLoads=getProcessMap<string,Promise<Citation[]>>("map-sources:citationLoads");
const europeCache=getProcessMap<string,{data:FallbackResult;expires:number}>("map-sources:europeCache");
const europeLoads=getProcessMap<string,Promise<FallbackResult|null>>("map-sources:europeLoads");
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
      citationLists.set(doi,{records,expires:Date.now()+CACHE_TTL_MS});
    }
    return records;
  } finally {
    citationLoads.delete(doi);
  }
}

async function fetchEuropePage(pmid:string,page:number,request:RequestSource):Promise<FallbackResult|null>{
  const result=europe.safeParse(await request("https://www.ebi.ac.uk/europepmc/webservices/rest/MED/"+pmid+"/citations?page="+page+"&pageSize=25&format=json"));
  if(result.success && result.data.request.id===pmid && result.data.request.offSet===page-1){
    const rows:FallbackRow[]=result.data.citationList.citation.map(c=>({
      wid:c.source==="MED"?"PMID:"+c.id:c.source+":"+c.id,title:c.title || c.id,year:c.pubYear ?? null,
      pmc:"",citing:"",state:"metadata",xml:null,tables:[]
    }));
    return {provider:"Europe PMC",total:result.data.hitCount,rows};
  }
  return null;
}

function cloneFallback(result:FallbackResult):FallbackResult{
  return {provider:result.provider,total:result.total,rows:result.rows.map(row=>({...row,tables:[]}))};
}

async function europePageFor(pmid:string,page:number):Promise<FallbackResult|null>{
  if(process.env.PUBBUG_LIVE==="0") return null;
  const key=pmid+":"+page;
  const now=Date.now();
  const hit=touchBoundedLru(europeCache,key);
  if(hit && hit.expires>now) return cloneFallback(hit.data);
  if(hit) europeCache.delete(key);
  const pending=europeLoads.get(key);
  if(pending){
    const resolved=await pending;
    return resolved?cloneFallback(resolved):null;
  }
  const task=fetchEuropePage(pmid,page,remote).then(data=>{
    if(data) setBoundedLru(europeCache,key,{data,expires:Date.now()+CACHE_TTL_MS},MAX_PAGE_CACHE);
    return data;
  }).finally(()=>{
    europeLoads.delete(key);
  });
  europeLoads.set(key,task);
  const resolved=await task;
  return resolved?cloneFallback(resolved):null;
}

export async function fallbackPage(doi:string,pmid:string,page:number,request:RequestSource=remote){
  if(/^\d{1,10}$/.test(pmid)){
    const epmc=await (request===remote?europePageFor(pmid,page):fetchEuropePage(pmid,page,request));
    if(epmc) return epmc;
  }
  const records=await (request===remote?citationsFor(doi):loadCitations(doi,request));
  if(!records.length) return null;
  const rows=records.slice((page-1)*25,page*25).map(({wid,citing,year})=>({
    wid,citing,year,title:citing || wid,pmc:"",state:"metadata",xml:null,tables:[]
  }));
  return {provider:"OpenCitations",total:records.length,rows};
}
