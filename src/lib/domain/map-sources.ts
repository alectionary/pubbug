import { z } from "zod";

export function doiKey(raw: string) {
  const value = raw.trim().toLowerCase().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/, "");
  return /^10\.\d{4,9}\/[^\s<>\u0000-\u001f]{1,240}$/u.test(value) ? value : "";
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
export function reconcile(refs:SourceRef[],external:NonNullable<Registry["reference"]>) {
  const titleKey=(s:string)=>s.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]/gu,"");
  const pool=external.slice(0,2000).map((r,i)=>({
    number:r.key || String(i+1),anchor:"",title:r["article-title"] || r.unstructured?.slice(0,180) || r["journal-title"] || "",
    author:r.author || "",year:r.year || "",doi:doiKey(r.DOI || ""),pmid:"",sections:[],
    asserted:r["doi-asserted-by"] || "",key:titleKey(r["article-title"] || "")
  }));
  const used=new Set<number>();
  const paired=refs.map(ref=>{
    const d=doiKey(ref.doi), key=titleKey(ref.title);
    const candidates=pool.flatMap((r,i)=>{
      if(used.has(i)) return [];
      const sameTitle=key.length>=18 && key===r.key;
      const sameKey=r.number===ref.anchor || (ref.number!=="" && new RegExp("^ref0*"+Number(ref.number)+"$","i").test(r.number) && /^\d+$/.test(ref.number));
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
async function remote(url:string) {
  if(process.env.PUBBUG_LIVE==="0") return null;
  try {
    const res=await fetch(url,{headers:{"User-Agent":"PubBug/1.0 (https://pubbug.org; mailto:hello@pubbug.org)"},next:{revalidate:86400},redirect:"error",signal:AbortSignal.timeout(4500)});
    if(!res.ok || Number(res.headers.get("content-length"))>5000000) return null;
    const bytes=await res.text();
    return bytes.length<=5000000 ? JSON.parse(bytes) as unknown:null;
  } catch {return null;}
}
export async function crossref(doi:string) {
  const result=z.object({message:record}).safeParse(await remote("https://api.crossref.org/works/"+encodeURIComponent(doi)));
  return result.success && doiKey(result.data.message.DOI)===doi?result.data.message:null;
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
