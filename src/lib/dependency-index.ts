import { citationPairs, paperTitles, resolveCitationDoi } from "./open-citations";
import { findTrace } from "./domain/result-trace";
import { pubmedSnapshot } from "./pubmed-snapshot";
import { fromMeans,sourceMeans,type Means } from "./domain/dependency-replay";
import { DatabaseSync } from "node:sqlite";
import { doiKey } from "./domain/map-sources";

type Paper={pmc:number;pmid:number|null;doi:string|null;journal:string;year:number|null};
type Catalog={rows:number;withDoi:number;source:string;modified:string;built:number};
type Edge={pmc:number;version:number;digest:string;ordinal:number;pmid:number};
type Coverage={inputs:number;series:number;linked:number;studies:number};
type Group={series:string;title:string;collection:string;source:string;groupName:string;size:number;above:number};
type StoredInput={id:string;study:string;detail:string;doi:string;locator:string;b:number;se:number;z:number};
export type Input=StoredInput & {means?:Means;blocks?:ReturnType<typeof sourceMeans>};
const folder="/srv/pubbug-map";
const file="/opt/pubbug/map/inputs.db";

function read<T>(path:string,fn:(db:DatabaseSync)=>T){
  if(process.env.PUBBUG_LIVE==="0" && (path===file || path.startsWith(folder+"/"))) return null;
  let db:DatabaseSync|undefined;
  try {
    db=new DatabaseSync(path,{readOnly:true});
    db.exec("PRAGMA busy_timeout=350");
    return fn(db);
  } catch {return null;}
  finally {db?.close();}
}

export function identity(id:string,dir=folder){
  return read(dir+"/catalog/catalog.db",db=>{
    const catalog=db.prepare("SELECT * FROM catalog").get() as Catalog;
    const doi=doiKey(id);
    const match=/^(PMC|PMID:)?([1-9]\d{0,9})$/i.exec(id);
    const key=doi?"doi":match?.[1]?.toUpperCase()==="PMC"?"pmc":"pmid";
    const papers=doi || match?db.prepare("SELECT * FROM papers WHERE "+key+"=? LIMIT 6").all(doi || Number(match?.[2])) as Paper[]:[];
    const paper=papers.length===1?papers[0]:null;
    return {catalog,paper,papers};
  });
}

export function network(pmc:number,pmid:number,offset=0,dir=folder){
  return read(dir+"/map.db",db=>{
    const stats=Object.fromEntries(db.prepare("SELECT * FROM progress").all().map(row=>[String(row.name),Number(row.n)])) as Record<string,number>;
    const query="SELECT pmc,version,digest,ordinal,pmid FROM edges e JOIN documents d ON d.id=e.doc WHERE ";
    const incoming=pmid?db.prepare(query+"e.pmid=? ORDER BY e.doc,e.ordinal LIMIT 26 OFFSET ?").all(pmid,offset) as Edge[]:[];
    const outgoing=pmc?db.prepare(query+"d.pmc=? ORDER BY d.version DESC,e.ordinal LIMIT 26 OFFSET ?").all(pmc,offset) as Edge[]:[];
    return {stats,incoming,outgoing};
  });
}

export function linkedInputs(doi:string,path=file){
  if(!doi) return null;
  return read(path,db=>{
    const row=db.prepare("SELECT sum(doi=?) AS supplied,sum(collection=?) AS collected FROM inputs WHERE doi=? OR collection=?").get(doi,doi,doi,doi);
    return {supplied:Number(row?.supplied),collected:Number(row?.collected)};
  });
}

export function dependencies(args:Record<string,string>,path=file,dir=folder){
  const id=(args.id || "").trim().slice(0,256);
  const local=identity(id,dir);
  const paper=local?.paper;

  const page=Math.min(10000,Math.max(1,Math.trunc(Number(args.page))||1));
  const pmid=paper?.pmid || (/^(?:pmid:)?[1-9]\d{0,9}$/i.test(id)?Number(id.replace(/^pmid:/i,"")):0);
  const pmc=paper?.pmc || (/^PMC[1-9]\d{0,9}$/i.test(id)?Number(id.slice(3)):0);
  const pubmed=pubmedSnapshot(id,pmid,(page-1)*25,dir+"/baseline/pubmed.db",args.manifest==="1");
  const doi=doiKey(id) || doiKey(paper?.doi || "") || doiKey(pubmed?.paper?.doi || "");
  const ambiguous=pubmed?.conflict || (local?.papers.length || 0)>1;
  const resolved=ambiguous?0:pmid || pubmed?.pmid || 0;
  const trace=ambiguous?null:findTrace(resolved,doi);
  const citations=citationPairs(resolved || trace?.paper.pmid || 0,(page-1)*25,dir);
  const graph=network(pmc,pmid || pubmed?.pmid || 0,(page-1)*25,dir);
  const search=(args.q || "").trim().slice(0,120).toLowerCase();
  const data=read(path,db=>{
    const coverage=db.prepare("SELECT * FROM coverage").get() as Coverage;
    const index=db.prepare("SELECT * FROM groups ORDER BY title,groupName").all() as Group[];
    const requested=args.row || (id || search || args.series?"":"writing-46");
    const chosen=requested?db.prepare("SELECT series FROM inputs WHERE id=?").get(requested):null;
    const rows=doi?db.prepare("SELECT id,series,doi,collection,study,locator,detail,b,se,z FROM inputs WHERE doi=? OR collection=? ORDER BY rowid LIMIT 26 OFFSET ?").all(doi,doi,(page-1)*25) as (StoredInput & {series:string;collection:string})[]:[];
    const matches=search?index.filter(g=>[g.title,g.groupName,g.collection,g.source].join(" ").toLowerCase().includes(search)):index;
    const series=chosen?.series || args.series;
    const selected=index.find(g=>g.series===series);
    const inputs:Input[]=selected?db.prepare("SELECT id,study,detail,doi,locator,b,se,z FROM inputs WHERE series=? ORDER BY rowid").all(selected.series) as StoredInput[]:[];
    if(selected?.source==="language"){
      const get=db.prepare("SELECT n,first,second,sd,pairedSD,correlation,imputed FROM means WHERE locator=?");
      for(const row of inputs){
        const means=get.get(row.locator) as Means|undefined;
        if(!means) continue;
        const calc=fromMeans(means);
        if(!calc || Math.abs(calc.b-row.b)>1e-10 || (calc.se!==null && Math.abs(calc.se-row.se)>1e-10)) continue;
        row.means=means;
        row.blocks=sourceMeans(row.doi,row.locator,means);
      }
    }
    return {coverage,rows,requested,selected,inputs:structuredClone(inputs),found:matches.length,groups:matches.slice((page-1)*25,page*25)};
  });
  return {schema:"pubbug.dependencies.v1",id,doi,search,page,local,graph,pubmed,citations,trace,data,
    evidence:"Publication matches are reconstructed leads. The numerical dependencies apply to the supplied dataset version and specified calculation only.",
    sources:{writing:"https://github.com/wviechtb/metadat/tree/87ece4b2d335865fb99f25d790c39fb8ce0ac16f/data-raw",bear:"https://github.com/wwiecek/BEAR_data/tree/94ef495c692de805f38c954b7d4bfe0263d077d3"}};
}

export async function withCitationTitles(result:ReturnType<typeof dependencies>){
  let citations=result.citations;
  let resolvedBy:string|undefined;
  if(citations && !citations.pmid && doiKey(result.id) && !result.pubmed?.conflict && !result.local?.papers.length){
    const pmid=await resolveCitationDoi(result.doi);
    if(pmid){
      citations=citationPairs(pmid,(result.page-1)*25);
      resolvedBy="Europe PMC";
    }
  }
  const primary=citations?.pmid && (citations.incoming.count || citations.outgoing.count)?await paperTitles(citations):null;
  return {...result,citations,resolvedBy,primary};
}
