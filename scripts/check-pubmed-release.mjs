import assert from "node:assert/strict";
const origin=process.argv[2] || "https://pubbug.org";
async function get(id,extra=""){
  const res=await fetch(origin+"/api/dependencies?id="+encodeURIComponent(id)+extra,{signal:AbortSignal.timeout(25000)});
  assert.equal(res.status,200);
  const {pubmed}=await res.json();
  assert.ok(pubmed.coverage.papers>=1000000);
  return pubmed;
}
const a=await get("PMID:39652367","&manifest=1");
assert.equal(a.files.length,a.coverage.files);
assert.equal(a.files.reduce((sum,row)=>sum+row.bytes,0),a.coverage.bytes);
assert.ok(a.files.some(row=>row.file===a.paper.file && row.sha256===a.paper.sha256));
assert.equal((await get(a.paper.doi)).pmid,a.pmid);
const link=a.outgoing.links.find(row=>row.ordinal===2);
assert.equal(link.pmid,39652428);
const b=await get(link.pmid);
assert.ok(b.incoming.links.some(row=>row.pmid===a.pmid && row.ordinal===2 && row.paper.sha256===a.paper.sha256));
assert.ok(b.outgoing.links.some(row=>row.pmid===a.pmid && row.ordinal===6));
assert.ok(a.incoming.links.some(row=>row.pmid===b.pmid && row.ordinal===6));
console.log(JSON.stringify({coverage:a.coverage,source:a.paper,cited:b.paper},null,2));
