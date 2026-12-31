import { statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { SourceRef } from "./domain/map-sources";
import { getProcessMap } from "./process-cache";

export type TableHit={anchor:string;label:string;row:number;grouped:boolean;inferred?:boolean;numbers:string[]};
export type Citing={wid:string;pmc:string;year:number|null;title:string;state:string;xml:string|null;citing:string;tables:TableHit[];retracted?:boolean};
type Page={rows:Citing[];total:number;filtered:number;years:{year:number;count:number}[];checked:number;inspected:number;tables:number;updated:number;provider:string;partial:boolean};
type Source={version:string;digest:string;checked:number;refs:SourceRef[];count:number;accessions:string[];rows:Fingerprint[]};
type Index={candidates:Candidate[];versions:Source[];shared:{doi:string;code:string}[];page:Page|null};

const STAT_TTL_MS=2_000;
const MAX_DB_HANDLES=8;
type Prepared=ReturnType<DatabaseSync["prepare"]>;
type CachedMapDb={
  sig:string;
  checkedAt:number;
  db:DatabaseSync;
  mapped:boolean;
  stmts:Map<string,Prepared>;
};
const mapDbPool=getProcessMap<string,CachedMapDb>("map-index:dbPool");

function fileSig(path:string):string{
  try{
    const st=statSync(path);
    return `${st.ino}:${st.mtimeMs}:${st.size}`;
  }catch{
    return "missing";
  }
}

function closeMapDb(dir:string){
  const existing=mapDbPool.get(dir);
  if(!existing) return;
  mapDbPool.delete(dir);
  try{existing.db.close();}catch{}
}

function getMapDb(dir:string):CachedMapDb|null{
  const now=Date.now();
  const existing=mapDbPool.get(dir);
  if(existing && existing.mapped && now-existing.checkedAt<STAT_TTL_MS) return existing;
  const litPath=dir+"/pubbug-literature/literature.db";
  const mapPath=dir+"/pubbug-map/map.db";
  const litSig=fileSig(litPath);
  if(litSig==="missing"){
    if(existing) closeMapDb(dir);
    return null;
  }
  const mapSig=fileSig(mapPath);
  const sig=litSig+"|"+mapSig;
  if(existing && existing.sig===sig){
    existing.checkedAt=now;
    return existing;
  }
  if(existing) closeMapDb(dir);
  if(mapDbPool.size>=MAX_DB_HANDLES){
    const oldest=mapDbPool.keys().next().value;
    if(oldest!==undefined) closeMapDb(oldest);
  }
  try{
    const db=new DatabaseSync(litPath,{readOnly:true});
    db.exec("PRAGMA busy_timeout=250; PRAGMA query_only=ON; PRAGMA cache_size=-1000;");
    let mapped=false;
    if(mapSig!=="missing"){
      try{
        db.prepare("ATTACH DATABASE ? AS m").run("file:"+mapPath+"?mode=ro");
        mapped=true;
      }catch{mapped=false;}
    }
    const entry:CachedMapDb={sig,checkedAt:now,db,mapped,stmts:new Map()};
    mapDbPool.set(dir,entry);
    return entry;
  }catch{
    return null;
  }
}

function prepareCached(entry:CachedMapDb,sql:string):Prepared{
  const existing=entry.stmts.get(sql);
  if(existing) return existing;
  const stmt=entry.db.prepare(sql);
  if(entry.stmts.size<64) entry.stmts.set(sql,stmt);
  return stmt;
}

export function readIndex(doi:string,page:number,query:string,year:number,filter:string,dir="/srv"):Index {
  const result:Index={candidates:[],versions:[],shared:[],page:null};
  if(process.env.PUBBUG_LIVE==="0" && dir==="/srv") return result;
  const entry=getMapDb(dir);
  if(!entry) return result;
  try {
    const source=prepareCached(entry,"SELECT work,total,updated,cursor,error FROM papers WHERE doi=?").get(doi);
    if(!source?.updated) return result;
    const mapped=entry.mapped;
    if(mapped){
      try {
        const data=prepareCached(entry,"SELECT * FROM m.sources WHERE doi=? ORDER BY checked DESC, CAST(substr(version,instr(version,'.')+1) AS integer) DESC LIMIT 5").all(doi);
        result.versions=data.map(row=>Object.assign({version:String(row.version),digest:String(row.digest),checked:Number(row.checked)},JSON.parse(String(row.payload)) as Pick<Source,"refs"|"count"|"accessions"|"rows">));
        result.shared=prepareCached(entry,"SELECT b.doi,b.code FROM m.mentions a JOIN m.mentions b USING(code) WHERE a.doi=? AND b.doi<>a.doi LIMIT 150").all(doi) as Index["shared"];
        if(result.versions.length) result.candidates=prepareCached(entry,"SELECT l.pmc,l.title,h.xml,h.payload FROM m.hits h JOIN links l ON l.doi=h.doi AND l.wid=h.wid AND l.xml=h.xml WHERE h.doi=? AND h.payload<>'[]' AND l.state='checked' ORDER BY l.year DESC,l.wid LIMIT 500").all(doi) as Candidate[];
      } catch {
        entry.mapped=false;
      }
    }
    const useMapped=entry.mapped;
    const join=useMapped?" LEFT JOIN m.hits h ON h.doi=l.doi AND h.wid=l.wid AND h.xml=l.xml AND l.state='checked' ":" ";
    const hasTable=useMapped?"h.payload<>'[]'":"0";
    const summary=prepareCached(entry,"SELECT year,count(*) AS count,sum(state='checked') AS checked,sum("+ (useMapped?"h.checked IS NOT NULL":"0") +") AS inspected,sum("+hasTable+") AS tables FROM links l"+join+"WHERE l.doi=? GROUP BY year ORDER BY year").all(doi);
    const total=summary.reduce((n,r)=>n+Number(r.count),0);
    const where=["l.doi=?"];
    const values:(string|number)[]=[doi];
    if(query){
      where.push("(instr(lower(title),?) OR instr(lower(l.pmc),?) OR instr(lower(l.wid),?))");
      values.push(query,query,query);
    }
    if(year){where.push("year=?");values.push(year);}
    if(filter==="tables") where.push(hasTable);
    if(filter==="checked") where.push("state='checked'");
    if(filter==="context") where.push("length(contexts)>2 AND state='checked'");
    const from=" FROM links l"+join+"WHERE "+where.join(" AND ");
    const filtered=where.length===1?total:Number(prepareCached(entry,"SELECT count(*) AS n"+from).get(...values)?.n);
    const rows=prepareCached(entry,"SELECT l.wid,l.pmc,l.year,l.title,l.state,l.xml,"+(useMapped?"h.citing,h.payload":"'' AS citing,'[]' AS payload")+from+" ORDER BY year DESC,l.wid LIMIT 25 OFFSET ?").all(...values,(page-1)*25);
    result.page={total,filtered,rows:rows.map(r=>({wid:String(r.wid),pmc:String(r.pmc),title:String(r.title),year:r.year?Number(r.year):null,state:String(r.state),xml:r.xml?String(r.xml):null,citing:String(r.citing || ""),tables:JSON.parse(String(r.payload || "[]")) as TableHit[]})),
      years:summary.filter(r=>r.year).map(r=>({year:Number(r.year),count:Number(r.count)})),
      checked:summary.reduce((n,r)=>n+Number(r.checked),0),inspected:summary.reduce((n,r)=>n+Number(r.inspected),0),tables:summary.reduce((n,r)=>n+Number(r.tables),0),
      updated:Number(source.updated),provider:String(source.work).includes("OpenCitations")?"OpenCitations":"OpenAlex",partial:!!(source.cursor || source.error || Number(source.total)!==total)};
    return result;
  } catch {
    closeMapDb(dir);
    return result;
  }
}

type Fingerprint=Omit<TableHit,"grouped">;
type Candidate={pmc:string;title:string;xml:string;payload:string};
export function compareRows(source:Fingerprint[],papers:Candidate[]) {
  const values=new Map<string,number[]>();
  source.forEach((s,i)=>{
    for(const n of new Set(s.numbers)){
      const rows=values.get(n) || [];
      rows.push(i);
      values.set(n,rows);
    }
  });
  const matches=[];
  for(const paper of papers){
    for(const row of JSON.parse(paper.payload) as TableHit[]){
      if(row.grouped) continue;
      const overlaps=new Map<number,string[]>();
      for(const token of new Set(row.numbers)){
        for(const i of values.get(token) || []){
          const nums=overlaps.get(i) || [];
          nums.push(token);
          overlaps.set(i,nums);
        }
      }
      for(const [i,common] of overlaps){
        const origin=source[i];
        if(!origin || common.length<2) continue;
        matches.push({source:origin,citing:row,common,pmc:paper.pmc,title:paper.title,xml:paper.xml});
        if(matches.length>=100) return matches;
      }
    }
  }
  return matches.toSorted((a,b)=>b.common.length-a.common.length);
}
