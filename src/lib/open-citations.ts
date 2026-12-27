import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const folder="/srv/pubbug-map";
const origin="https://doi.org/10.35092/yhjc35276431.v1";
const extra=[32678530,32876694,34325124,33540128,39652367,39652428];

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
function list(fd:number,blocks:number,pmid:number,reverse:boolean,offset:number){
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
  let id=0;
  for(let n=0;n<Math.min(count,offset+25);n++){
    id+=next();
    if(n>=offset) links.push({pmid:id});
  }
  return {count,links};
}

function describe(dir:string,links:Link[]){
  if(!links.length) return;
  for(const [dbPath,fields] of [["baseline/pubmed.db","title,doi,year,journal"],["catalog/catalog.db","doi,year,journal"]] as const){
    let db:DatabaseSync|undefined;
    try{
      db=new DatabaseSync(dir+"/"+dbPath,{readOnly:true});
      const lookup=db.prepare("SELECT "+fields+" FROM papers WHERE pmid=? LIMIT 2");
      for(const row of links){
        if(row.title) continue;
        const papers=lookup.all(row.pmid);
        if(papers.length===1) Object.assign(row,papers[0]);
      }
    }catch{continue;}
    finally{db?.close();}
  }
}

export function citationPairs(pmid:number,offset=0,dir=folder){
  if(process.env.PUBBUG_LIVE==="0" && dir===folder) return null;
  let fd:number|undefined;
  try{
    fd=openSync(dir+"/baseline/occ.bin","r");
    const header=read(fd,0,128);
    const value=(n:number)=>Number(header.readBigUInt64LE(n*8));
    const blocks=value(2);
    if(header.toString("ascii",0,8)!=="PUBOCC01" || value(9)!==fstatSync(fd).size || blocks*64!==value(1)) return null;
    const coverage={sources:value(3),targets:value(4),pairs:value(5),internal:value(6),cutoff:value(7),raw:value(8),bytes:value(9)};
    const incoming=list(fd,blocks,pmid,true,offset);
    const outgoing=list(fd,blocks,pmid,false,offset);
    describe(dir,[...incoming.links,...outgoing.links]);
    return {coverage,pmid:pmid || null,incoming,outgoing,origin,extra,
      note:"Derived from the November 2026 NIH iCite Open Citation Collection (CC BY 4.0). Lowest citing PMIDs through the cutoff plus selected examples. Unique non-self links. Only positive PMIDs below 50 million. Partial coverage, no reference order or evidence of numerical reuse."};
  }catch{return null;}
  finally{if(fd!==undefined) closeSync(fd);}
}

export type Pairs=NonNullable<ReturnType<typeof citationPairs>>;

export async function paperTitles(index:Pairs,request=fetch){
  const paper:Link={pmid:index.pmid || 0};
  const rows=[paper,...index.incoming.links,...index.outgoing.links];
  const ids=new Set(rows.filter(r=>!r.title && r.pmid>0).map(r=>r.pmid));
  if(!ids.size || (!index.pmid) || (process.env.PUBBUG_LIVE==="0" && request===fetch)) return paper;
  const query="SRC:MED AND ("+[...ids].map(n=>"EXT_ID:"+n).join(" OR ")+")";
  const url="https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=lite&pageSize=51&query="+encodeURIComponent(query);
  try{
    const response=await request(url,{signal:AbortSignal.timeout(2200),redirect:"error",next:{revalidate:86400}});
    if(!response.ok || Number(response.headers.get("content-length"))>1000000) return paper;
    const records=(await response.json())?.resultList?.result;
    if(!Array.isArray(records)) return paper;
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
    }
  }catch{return paper;}
  return paper;
}

export async function resolveCitationDoi(doi:string,request=fetch){
  if(!/^10\.\d{4,9}\/[a-z\d._;()/:-]{1,240}$/i.test(doi) || (process.env.PUBBUG_LIVE==="0" && request===fetch)) return 0;
  try{
    const query='SRC:MED AND DOI:"'+doi+'"';
    const response=await request("https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=lite&pageSize=2&query="+encodeURIComponent(query),
      {signal:AbortSignal.timeout(2200),redirect:"error",next:{revalidate:86400}});
    if(!response.ok || Number(response.headers.get("content-length"))>100000) return 0;
    const data=await response.json();
    const rows=data?.resultList?.result;
    if(data?.hitCount!==1 || !Array.isArray(rows) || rows.length!==1) return 0;
    const row=rows[0];
    if(row?.source!=="MED" || typeof row.doi!=="string" || row.doi.toLowerCase()!==doi.toLowerCase() || !/^[1-9]\d{0,7}$/.test(row.id)) return 0;
    return Number(row.id);
  }catch{return 0;}
}
