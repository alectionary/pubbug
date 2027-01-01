import { doiKey } from "./domain/map-sources";
import { closeSharedReadOnlyDb, getSharedReadOnlyDb, prepareSharedStmt } from "./sqlite-pool";

type Paper = {pmid:number; doi:string|null; title:string; journal:string; year:string; file:string; sha256:string};
type Coverage = {papers:number; positions:number; targets:number; files:number; bytes:number; built:number};
type Link = {pmid:number; ordinal:number; paper:Paper|null};
const snapshot = "/srv/pubbug-map/baseline/pubmed.db";

export function pubmedSnapshot(id:string,known:number,offset:number,path=snapshot,manifest=false,summary=false){
  if(process.env.PUBBUG_LIVE==="0" && path===snapshot) return null;
  const entry=getSharedReadOnlyDb(path,200);
  if(!entry) return null;
  try {
    const coverage=prepareSharedStmt(entry,"SELECT * FROM coverage").get() as Coverage|undefined;
    if(!coverage) return null;
    const source="https://ftp.ncbi.nlm.nih.gov/pubmed/baseline/";
    const attribution="Courtesy of the U.S. National Library of Medicine. Partial 2026 PubMed baseline. These data do not reflect the latest revisions or deletions.";
    const files=manifest?prepareSharedStmt(entry,"SELECT * FROM parts ORDER BY part").all():undefined;
    const doi=doiKey(id);
    const candidates=doi?prepareSharedStmt(entry,"SELECT pmid FROM papers WHERE doi=? LIMIT 2").all(doi):[];
    let conflict=candidates.length>1 || !!(known && candidates.length && known!==candidates[0]?.pmid);
    let pmid=conflict?0:known || Number(candidates[0]?.pmid || 0);
    const detailsStmt=prepareSharedStmt(entry,"SELECT pmid,doi,title,journal,year,file,sha256 FROM papers JOIN parts USING(part) WHERE pmid=?");
    const lookup=(key:number)=>(detailsStmt.get(key) as Paper|undefined) ?? null;
    let paper=pmid?lookup(pmid):null;
    if(doi && paper?.doi && doiKey(paper.doi)!==doi){
      conflict=true;
      pmid=0;
      paper=null;
    }
    const segment=(blob:Uint8Array|undefined,start=0,count=blob?blob.length/6:0)=>{
      const links:Link[]=[];
      if(!summary && blob && offset<count){
        const view=new DataView(blob.buffer,blob.byteOffset,blob.byteLength);
        for(let i=offset;i<Math.min(count,offset+25);i++){
          const pos=start+i*6;
          const key=view.getUint32(pos,true);
          links.push({pmid:key,ordinal:view.getUint16(pos+4,true),paper:lookup(key)});
        }
      }
      return {count,links};
    };
    const forward=paper?prepareSharedStmt(entry,"SELECT refs FROM papers WHERE pmid=?").get(pmid)?.refs as Uint8Array:undefined;
    const bucket=pmid?prepareSharedStmt(entry,"SELECT records FROM incoming WHERE bucket=?").get(Math.floor(pmid/256))?.records as Uint8Array:undefined;
    let start=512,count=0;
    if(bucket){
      const view=new DataView(bucket.buffer,bucket.byteOffset,bucket.byteLength);
      for(let i=0;i<pmid%256;i++) start+=6*view.getUint16(2*i,true);
      count=view.getUint16(2*(pmid%256),true);
    }
    return {coverage,source,attribution,files,pmid:pmid || null,conflict,paper,outgoing:segment(forward),incoming:segment(bucket,start,count)};
  }catch{
    closeSharedReadOnlyDb(path);
    return null;
  }
}
export type PubmedSnapshot = NonNullable<ReturnType<typeof pubmedSnapshot>>;
