import assert from "node:assert/strict";

const root=process.argv[2] || "https://pubbug.org";
async function get(path){
  const res=await fetch(root+"/api/dependencies"+path,{signal:AbortSignal.timeout(25000)});
  assert.equal(res.status,200);
  return res.json();
}
const read=(pmid,page=1)=>get("?id=PMID:"+pmid+"&page="+page);
const trace=await get("/trace");
assert.equal(trace.results.length,9);
assert.equal(trace.links.length,11);
const meta=trace.results.find(r=>r.id==="who-pooled");
assert.equal(meta.full.ratio.toFixed(2),"0.66");
assert.equal(meta.omissions[0].without.ratio.toFixed(2),"0.77");
for(const paper of Object.values(trace.sources)){
  const result=await read(paper.pmid);
  assert.equal(result.trace.paper.pmid,paper.pmid);
  assert.ok(result.trace.links.length>0);
  assert.equal(result.citations.pmid,paper.pmid);
}
const {coverage}= (await read(32678530)).citations;
assert.ok(coverage.sources>=10000000 && coverage.internal>0 && coverage.pairs>=coverage.sources);
const a=await read(coverage.cutoff);
assert.ok(a.citations.outgoing.links.length && !a.trace);
let pair;
for(const {pmid} of a.citations.outgoing.links.slice(0,5)){
  const b=await read(pmid);
  const incoming=b.citations.incoming;
  assert.ok(incoming.count>0);
  const last=incoming.count>25?(await read(pmid,Math.ceil(incoming.count/25))).citations.incoming:incoming;
  if(last.links.some(row=>row.pmid===coverage.cutoff)){
    pair=[coverage.cutoff,pmid];
    break;
  }
}
assert.ok(pair);
console.log(JSON.stringify({coverage,pair,links:trace.links.length,outputs:trace.results.length}));
