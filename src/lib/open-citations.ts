import { closeSync, openSync, readSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { getProcessMap, setBoundedLru, touchBoundedLru } from "./process-cache";

const folder="/srv/pubbug-map";
const origin="https://doi.org/10.35092/yhjc35276431.v1";
const extra=[32678530,32876694,34325124,33540128,39652367,39652428];
const STAT_TTL_MS=2_000;
const MAX_OCC_HANDLES=8;
const MAX_DB_HANDLES=8;
const BATCH_SIZE=400;

type Prepared=ReturnType<DatabaseSync["prepare"]>;
type Coverage={sources:number;targets:number;pairs:number;internal:number;cutoff:number;raw:number;bytes:number};
type CachedOcc={sig:string;fd:number;blocks:number;coverage:Coverage};
type CachedDb={sig:string;checkedAt:number;db:DatabaseSync;stmts:Map<string,Prepared>};

const occPool=getProcessMap<string,CachedOcc>("open-citations:occPool");
const dbPool=getProcessMap<string,CachedDb>("open-citations:dbPool");
type CachedTitle={title:string;doi?:string;journal?:string;year?:string;expires:number};
const MAX_TITLE_CACHE=2_000;
const MAX_DOI_PMID_CACHE=1_000;
const EPMC_TTL_MS=60*60*1000;
const titleCache=getProcessMap<number,CachedTitle>("open-citations:titleCache");
const doiPmidCache=getProcessMap<string,{pmid:number;expires:number}>("open-citations:doiPmidCache");

function closeCachedOcc(path:string){
  const existing=occPool.get(path);
  if(!existing) return;
  occPool.delete(path);
  try{closeSync(existing.fd);}catch{}
}

function getCachedOcc(path:string):CachedOcc|null{
  const existing=occPool.get(path);
  try{
    const st=statSync(path);
    const sig=`${st.ino}:${st.mtimeMs}:${st.size}`;
    if(existing && existing.sig===sig) return existing;
    if(existing) closeCachedOcc(path);
    if(occPool.size>=MAX_OCC_HANDLES){
      const oldest=occPool.keys().next().value;
      if(oldest!==undefined) closeCachedOcc(oldest);
    }
    const fd=openSync(path,"r");
    try{
      const header=read(fd,0,128);
      const value=(n:number)=>Number(header.readBigUInt64LE(n*8));
      const blocks=value(2);
      if(header.toString("ascii",0,8)!=="PUBOCC01" || value(9)!==st.size || blocks*64!==value(1)){
        closeSync(fd);
        return null;
      }
      const coverage:Coverage={sources:value(3),targets:value(4),pairs:value(5),internal:value(6),cutoff:value(7),raw:value(8),bytes:value(9)};
      const entry:CachedOcc={sig,fd,blocks,coverage};
      occPool.set(path,entry);
      return entry;
    }catch{
      try{closeSync(fd);}catch{}
      return null;
    }
  }catch{
    if(existing) closeCachedOcc(path);
    return null;
  }
}

function closeCachedDb(path:string){
  const existing=dbPool.get(path);
  if(!existing) return;
  dbPool.delete(path);
  try{existing.db.close();}catch{}
}

function getCachedDb(path:string):CachedDb|null{
  const now=Date.now();
  const existing=dbPool.get(path);
  if(existing && now-existing.checkedAt<STAT_TTL_MS) return existing;
  try{
    const st=statSync(path);
    const sig=`${st.ino}:${st.mtimeMs}:${st.size}`;
    if(existing && existing.sig===sig){
      existing.checkedAt=now;
      return existing;
    }
    if(existing) closeCachedDb(path);
    if(dbPool.size>=MAX_DB_HANDLES){
      const oldest=dbPool.keys().next().value;
      if(oldest!==undefined) closeCachedDb(oldest);
    }
    const db=new DatabaseSync(path,{readOnly:true});
    db.exec("PRAGMA busy_timeout=350; PRAGMA query_only=ON; PRAGMA cache_size=-1000;");
    const entry:CachedDb={sig,checkedAt:now,db,stmts:new Map()};
    dbPool.set(path,entry);
    return entry;
  }catch{
    if(existing) closeCachedDb(path);
    return null;
  }
}

function prepareCached(entry:CachedDb,sql:string):Prepared{
  const existing=entry.stmts.get(sql);
  if(existing) return existing;
  const stmt=entry.db.prepare(sql);
  if(entry.stmts.size<64) entry.stmts.set(sql,stmt);
  return stmt;
}

function read(fd:number,start:number,size:number){
  if(size<0 || size>4194304) throw Error("Invalid citation block");
  const buffer=Buffer.alloc(size);
  let at=0;
  while(at<size){
    const n=readSync(fd,buffer,at,size-at,start+at);
    if(!n) throw Error("Truncated citation block");
    at+=n;
  }
  return buffer;
}

type Link={pmid:number;doi?:string|null;journal?:string;year?:number|string|null;title?:string;titleSource?:string};
function list(fd:number,blocks:number,pmid:number,reverse:boolean,offset:number | "counts"){
  const links:Link[]=[];
  if(!pmid || pmid<1 || pmid>=blocks*64 || !Number.isInteger(pmid)) return {count:0,links};
  const key=Math.floor(pmid/64)+(reverse?blocks+1:0);
  const index=read(fd,128+4*key,8);
  const start=index.readUInt32LE(0);
  const data=read(fd,start,index.readUInt32LE(4)-start);
  let i=0;
  const next=()=>{
    let value=0;
    for(let shift=0;shift<=28;shift+=7){
      const byte=data.readUInt8(i++);
      value+=(byte&127)*2**shift;
      if(byte<128) return value;
    }
    throw Error("Invalid citation encoding");
  };
  for(let n=0;n<pmid%64;n++){
    const total=next();
    for(let j=0;j<total;j++) next();
  }
  const count=next();
  if(offset==="counts") return {count,links};
  let id=0;
  for(let n=0;n<Math.min(count,offset+25);n++){
    id+=next();
    if(n>=offset) links.push({pmid:id});
  }
  return {count,links};
}

function describe(dir:string,links:Link[]){
  if(!links.length) return;
  for(const [dbRel,fields] of [["baseline/pubmed.db","title,doi,year,journal"],["catalog/catalog.db","doi,year,journal"]] as const){
    const unresolved=[...new Set(links.filter(row=>!row.title && row.pmid>0).map(row=>row.pmid))];
    if(!unresolved.length) return;
    const dbPath=dir+"/"+dbRel;
    const entry=getCachedDb(dbPath);
    if(!entry) continue;
    try{
      const matched=new Map<number,{count:number;paper:Record<string,unknown>}>();
      for(let i=0;i<unresolved.length;i+=BATCH_SIZE){
        const chunk=unresolved.slice(i,i+BATCH_SIZE);
        const placeholders=chunk.map(()=>"?").join(",");
        const stmt=prepareCached(entry,`SELECT pmid,${fields} FROM papers WHERE pmid IN (${placeholders})`);
        const rows=stmt.all(...chunk) as Array<Record<string,unknown>>;
        for(const paper of rows){
          const id=Number(paper.pmid);
          const prev=matched.get(id);
          if(prev){
            prev.count+=1;
          }else{
            const copy:Record<string,unknown>={};
            if("title" in paper) copy.title=paper.title;
            if("doi" in paper) copy.doi=paper.doi;
            if("year" in paper) copy.year=paper.year;
            if("journal" in paper) copy.journal=paper.journal;
            matched.set(id,{count:1,paper:copy});
          }
        }
      }
      for(const row of links){
        if(row.title) continue;
        const hit=matched.get(row.pmid);
        if(hit && hit.count===1) Object.assign(row,hit.paper);
      }
    }catch{
      closeCachedDb(dbPath);
    }
  }
}

export function citationPairs(pmid:number,offset:number | "counts"=0,dir=folder){
  if(process.env.PUBBUG_LIVE==="0" && dir===folder) return null;
  const occPath=dir+"/baseline/occ.bin";
  const entry=getCachedOcc(occPath);
  if(!entry) return null;
  try{
    const incoming=list(entry.fd,entry.blocks,pmid,true,offset);
    const outgoing=list(entry.fd,entry.blocks,pmid,false,offset);
    if(offset!=="counts") describe(dir,[...incoming.links,...outgoing.links]);
    return {coverage:entry.coverage,pmid:pmid || null,incoming,outgoing,origin,extra,
      note:"Derived from the November 2026 NIH iCite Open Citation Collection (CC BY 4.0). Lowest citing PMIDs through the cutoff plus selected examples. Unique non-self links. Only positive PMIDs below 50 million. Partial coverage, no reference order or evidence of numerical reuse."};
  }catch{
    closeCachedOcc(occPath);
    return null;
  }
}

export type Pairs=NonNullable<ReturnType<typeof citationPairs>>;

export async function paperTitles(index:Pairs,request=fetch){
  const paper:Link={pmid:index.pmid || 0};
  const rows=[paper,...index.incoming.links,...index.outgoing.links];
  if(!index.pmid || (process.env.PUBBUG_LIVE==="0" && request===fetch)) return paper;
  const useCache=request===fetch;
  const now=Date.now();
  if(useCache){
    for(const row of rows){
      if(row.title || row.pmid<=0) continue;
      const cached=touchBoundedLru(titleCache,row.pmid);
      if(!cached) continue;
      if(cached.expires<=now){
        titleCache.delete(row.pmid);
        continue;
      }
      if(row.doi && cached.doi && row.doi.toLowerCase()!==cached.doi.toLowerCase()) continue;
      row.title=cached.title;
      row.titleSource="Europe PMC";
      if(cached.journal) row.journal??=cached.journal;
      if(cached.year) row.year??=cached.year;
    }
  }
  const ids=new Set(rows.filter(r=>!r.title && r.pmid>0).map(r=>r.pmid));
  if(!ids.size) return paper;
  const query="SRC:MED AND ("+[...ids].map(n=>"EXT_ID:"+n).join(" OR ")+")";
  const url="https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=lite&pageSize=51&query="+encodeURIComponent(query);
  try{
    const response=await request(url,{signal:AbortSignal.timeout(2200),redirect:"error",cache:"no-store"});
    if(!response.ok || Number(response.headers.get("content-length"))>1000000){
      await response.body?.cancel();
      return paper;
    }
    const records=(await response.json())?.resultList?.result;
    if(!Array.isArray(records)) return paper;
    const expires=Date.now()+EPMC_TTL_MS;
    for(const row of rows){
      if(row.title) continue;
      const matches=records.filter(r=>r?.source==="MED" && r.id===String(row.pmid));
      if(matches.length!==1) continue;
      const {title,doi,journalTitle,pubYear}=matches[0];
      if(typeof title!=="string" || !title.trim() || title.length>1200) continue;
      if(row.doi && typeof doi==="string" && row.doi.toLowerCase()!==doi.toLowerCase()) continue;
      row.title=title;
      row.titleSource="Europe PMC";
      if(typeof journalTitle==="string") row.journal??=journalTitle;
      if(typeof pubYear==="string") row.year??=pubYear;
      if(useCache){
        const entry:CachedTitle={
          title,
          ...(typeof doi==="string"?{doi}:{}),
          ...(typeof journalTitle==="string"?{journal:journalTitle}:{}),
          ...(typeof pubYear==="string"?{year:pubYear}:{}),
          expires,
        };
        setBoundedLru(titleCache,row.pmid,entry,MAX_TITLE_CACHE);
      }
    }
  }catch{return paper;}
  return paper;
}

export async function resolveCitationDoi(doi:string,request=fetch){
  if(!/^10\.\d{4,9}\/[a-z\d._;()/:-]{1,240}$/i.test(doi) || (process.env.PUBBUG_LIVE==="0" && request===fetch)) return 0;
  const useCache=request===fetch;
  const key=doi.toLowerCase();
  if(useCache){
    const cached=touchBoundedLru(doiPmidCache,key);
    if(cached){
      if(cached.expires>Date.now()) return cached.pmid;
      doiPmidCache.delete(key);
    }
  }
  try{
    const query='SRC:MED AND DOI:"'+doi+'"';
    const response=await request("https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=lite&pageSize=2&query="+encodeURIComponent(query),
      {signal:AbortSignal.timeout(2200),redirect:"error",cache:"no-store"});
    if(!response.ok || Number(response.headers.get("content-length"))>100000){
      await response.body?.cancel();
      return 0;
    }
    const data=await response.json();
    const rows=data?.resultList?.result;
    if(data?.hitCount!==1 || !Array.isArray(rows) || rows.length!==1) return 0;
    const row=rows[0];
    if(row?.source!=="MED" || typeof row.doi!=="string" || row.doi.toLowerCase()!==key || !/^[1-9]\d{0,7}$/.test(row.id)) return 0;
    const pmid=Number(row.id);
    if(useCache){
      setBoundedLru(doiPmidCache,key,{pmid,expires:Date.now()+EPMC_TTL_MS},MAX_DOI_PMID_CACHE);
    }
    return pmid;
  }catch{return 0;}
}
