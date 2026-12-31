import { statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { doiKey } from "./domain/map-sources";
import { getProcessMap } from "./process-cache";

type Paper = {pmid:number; doi:string|null; title:string; journal:string; year:string; file:string; sha256:string};
type Coverage = {papers:number; positions:number; targets:number; files:number; bytes:number; built:number};
type Link = {pmid:number; ordinal:number; paper:Paper|null};
const snapshot = "/srv/pubbug-map/baseline/pubmed.db";
const STAT_TTL_MS = 2_000;
const MAX_DB_HANDLES = 8;

type Prepared = ReturnType<DatabaseSync["prepare"]>;
type SnapshotStatements = {
  coverage: Prepared;
  parts: Prepared;
  pmidByDoi: Prepared;
  details: Prepared;
  refs: Prepared;
  incoming: Prepared;
};
type CachedSnapshot = {
  sig: string;
  checkedAt: number;
  db: DatabaseSync;
  stmts: SnapshotStatements;
};

const snapshotPool = getProcessMap<string, CachedSnapshot>("pubmed-snapshot:pool");

function closeSnapshot(path: string) {
  const existing = snapshotPool.get(path);
  if (!existing) return;
  snapshotPool.delete(path);
  try { existing.db.close(); } catch {}
}

function getSnapshotDb(path: string): CachedSnapshot | null {
  const now = Date.now();
  const existing = snapshotPool.get(path);
  if (existing && now - existing.checkedAt < STAT_TTL_MS) return existing;
  try {
    const st = statSync(path);
    const sig = `${st.ino}:${st.mtimeMs}:${st.size}`;
    if (existing && existing.sig === sig) {
      existing.checkedAt = now;
      return existing;
    }
    if (existing) closeSnapshot(path);
    if (snapshotPool.size >= MAX_DB_HANDLES) {
      const oldest = snapshotPool.keys().next().value;
      if (oldest !== undefined) closeSnapshot(oldest);
    }
    const db = new DatabaseSync(path, { readOnly: true });
    db.exec("PRAGMA busy_timeout=200; PRAGMA query_only=ON; PRAGMA cache_size=-1000;");
    const entry: CachedSnapshot = {
      sig,
      checkedAt: now,
      db,
      stmts: {
        coverage: db.prepare("SELECT * FROM coverage"),
        parts: db.prepare("SELECT * FROM parts ORDER BY part"),
        pmidByDoi: db.prepare("SELECT pmid FROM papers WHERE doi=? LIMIT 2"),
        details: db.prepare("SELECT pmid,doi,title,journal,year,file,sha256 FROM papers JOIN parts USING(part) WHERE pmid=?"),
        refs: db.prepare("SELECT refs FROM papers WHERE pmid=?"),
        incoming: db.prepare("SELECT records FROM incoming WHERE bucket=?"),
      },
    };
    snapshotPool.set(path, entry);
    return entry;
  } catch {
    if (existing) closeSnapshot(path);
    return null;
  }
}

export function pubmedSnapshot(id:string,known:number,offset:number,path=snapshot,manifest=false,summary=false){
  if(process.env.PUBBUG_LIVE==="0" && path===snapshot) return null;
  const entry=getSnapshotDb(path);
  if(!entry) return null;
  try {
    const { stmts } = entry;
    const coverage=stmts.coverage.get() as Coverage|undefined;
    if(!coverage) return null;
    const source="https://ftp.ncbi.nlm.nih.gov/pubmed/baseline/";
    const attribution="Courtesy of the U.S. National Library of Medicine. Partial 2026 PubMed baseline. These data do not reflect the latest revisions or deletions.";
    const files=manifest?stmts.parts.all():undefined;
    const doi=doiKey(id);
    const candidates=doi?stmts.pmidByDoi.all(doi):[];
    let conflict=candidates.length>1 || !!(known && candidates.length && known!==candidates[0]?.pmid);
    let pmid=conflict?0:known || Number(candidates[0]?.pmid || 0);
    const lookup=(key:number)=>(stmts.details.get(key) as Paper|undefined) ?? null;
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
    const forward=paper?stmts.refs.get(pmid)?.refs as Uint8Array:undefined;
    const bucket=pmid?stmts.incoming.get(Math.floor(pmid/256))?.records as Uint8Array:undefined;
    let start=512,count=0;
    if(bucket){
      const view=new DataView(bucket.buffer,bucket.byteOffset,bucket.byteLength);
      for(let i=0;i<pmid%256;i++) start+=6*view.getUint16(2*i,true);
      count=view.getUint16(2*(pmid%256),true);
    }
    return {coverage,source,attribution,files,pmid:pmid || null,conflict,paper,outgoing:segment(forward),incoming:segment(bucket,start,count)};
  }catch{
    closeSnapshot(path);
    return null;
  }
}
export type PubmedSnapshot = NonNullable<ReturnType<typeof pubmedSnapshot>>;
