import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, truncateSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { require } from "./load-engine.mjs";
const {citationPairs,paperTitles,resolveCitationDoi}=require("../src/lib/open-citations.ts");
const {dependencies}=require("../src/lib/dependency-index.ts");
const {pool,resultTrace,findTrace}=require("../src/lib/domain/result-trace.ts");

test("OCC archive to reciprocal pages, resumed installation and refusal of corrupt data",()=>{
  const dir=mkdtempSync(join(tmpdir(),"occ-"));
  const file=join(dir,"baseline","occ.bin");
  try{
    execFileSync("g++",["-std=c++17","-Wall","scripts/occ.cpp","-o",join(dir,"pack")]);
    execFileSync("python3",["-c",`
import zipfile,sys
rows=[(n,128) for n in range(63,90)]+[(63,128),(65,65),(90,128),(63,64),(64,63),(63,20000)]
with zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED) as z:
    z.writestr("open_citation_collection.csv","citing,referenced\\r\\n"+"".join(f"{a},{b}\\r\\n" for a,b in reversed(rows)))
`,join(dir,"fixture.zip")]);
    execFileSync("./pack",["fixture.zip","27","out"],{cwd:dir});
    execFileSync("python3",["-c",`
import hashlib,io,runpy,sys
from pathlib import Path
target=Path(sys.argv[1])
target.parent.mkdir()
target.write_bytes(b"old")
data=(target.parent.parent/"out").read_bytes()
sha=hashlib.sha256(data).hexdigest()
install=runpy.run_path("scripts/install-occ.py")["install"]
for block,digest,floor in [(data,"a"*64,0),(data,sha,2**60),(data[:120],sha,0)]:
    try:
        install(io.BytesIO(block),digest,len(data),0,target,floor,27)
    except ValueError:
        assert target.read_bytes()==b"old"
    else:
        raise RuntimeError("invalid input accepted")
install(io.BytesIO(data[120:]),sha,len(data),120,target,0,27)
`,file]);
    execFileSync("g++",["-std=c++17","-Wall","scripts/verify-occ.cpp","-o",join(dir,"verify")]);
    execFileSync(join(dir,"verify"),[file]);
    const query=(pmid,offset=0)=>citationPairs(pmid,offset,dir);
    const first=query(128);
    assert.equal(first.coverage.sources,27);
    assert.equal(first.coverage.internal,2);
    assert.equal(first.coverage.pairs,30);
    assert.equal(first.incoming.count,27);
    assert.equal(first.incoming.links.length,25);
    for (const id of [63, 128, 20000, 90000]) {
      const full = query(id);
      const counts = query(id, "counts");
      for (const direction of ["incoming", "outgoing"]) {
        assert.deepEqual(counts[direction], {count: full[direction].count, links: []});
      }
    }
    assert.deepEqual(dependencies({id:"PMID:128",page:"2"},join(dir,"absent"),dir).citations.incoming.links,[{pmid:88},{pmid:89}]);
    assert.deepEqual(query(63).outgoing.links,[{pmid:64},{pmid:128},{pmid:20000}]);
    assert.equal(query(20000).incoming.links[0].pmid,63);
    assert.equal(query(90).outgoing.count,0);
    assert.equal(query(90000).incoming.count,0);
    execFileSync("chmod",["644",file]);
    truncateSync(file,100);
    assert.equal(query(63),null);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

const reported=value=>[value.ratio,value.low,value.high].map(n=>Number(n.toFixed(2)));

test("Three RECOVERY subgroups reach nine specific results and the published leave-out check reproduces",()=>{
  const [meta,review,...lee]=resultTrace.results.slice(0,5);
  assert.deepEqual(resultTrace.results.slice(5).map(r=>Number(r.ratio.toFixed(2))),[0.59,0.86,1.32,0.86]);
  assert.equal(new Set(resultTrace.links.map(r=>r.to)).size,9);
  assert.deepEqual(reported(meta.full),[0.66,0.53,0.82]);
  assert.deepEqual(reported(meta.omissions[0].without),[0.77,0.56,1.07]);
  assert.equal((meta.omissions[0].weight*100).toFixed(1),"57.0");
  assert.deepEqual(review.total,[222,678,425,1025]);
  assert.deepEqual(review.withoutRecovery,[127,354,142,342]);
  for(const [i,row] of lee.entries()){
    assert.deepEqual(row.total.map((x,j)=>x-row.withoutRecovery[j]),resultTrace.inputs[i].cells);
  }
  assert.equal(findTrace(32678530,"").links.length,11);
  assert.equal(findTrace(0,"10.1001/jama.2020.17023").links.length,1);
  assert.equal(findTrace(32678530,"10.1001/jama.2020.17023"),null);
  assert.equal(findTrace(0,""),null);
  assert.equal(findTrace(128,""),null);
  assert.throws(()=>pool([{cells:[0,1,1,2]}]));
});

test("Batch titles require unambiguous exact PubMed identities and compatible local DOIs",async()=>{
  const index={pmid:1,incoming:{links:[{pmid:2},{pmid:3,doi:"10.1234/one"}]},outgoing:{links:[{pmid:4},{pmid:5}]}};
  const source="MED";
  const request=async()=>Response.json({resultList:{result:[
    {id:"1",source,title:"Primary"},{id:"2",source:"PMC",title:"Other"},
    {id:"3",source,title:"Conflict",doi:"10.1234/two"},{id:"4",source,title:"First"},{id:"4",source,title:"Second"},
    {id:"5",source,title:"Exact"}
  ]}});
  assert.equal((await paperTitles(index,request)).title,"Primary");
  assert.deepEqual(index.incoming.links,[{pmid:2},{pmid:3,doi:"10.1234/one"}]);
  assert.deepEqual(index.outgoing.links,[{pmid:4},{pmid:5,title:"Exact",titleSource:"Europe PMC"}]);
});

test("DOI fallback refuses multiple, mismatched and non-PubMed results",async()=>{
  const doi="10.1234/one";
  const record={id:"16325808",source:"MED",doi};
  for(const [sample,expected] of [[[record],16325808],[[record,record],0],[[{...record,doi:"10.1234/two"}],0],[[{...record,source:"PMC"}],0]]){
    const request=async()=>Response.json({hitCount:sample.length,resultList:{result:sample}});
    assert.equal(await resolveCitationDoi(doi,request),expected);
  }
});
