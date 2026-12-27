import assert from "node:assert/strict";
const base=process.argv[2] || "https://pubbug.org";
const load=async params=>{
  const response=await fetch(base+"/api/dependencies?"+new URLSearchParams(params),{signal:AbortSignal.timeout(20000)});
  assert.equal(response.status,200);
  const record=await response.json();
  assert.equal(record.schema,"pubbug.dependencies.v1");
  return record;
};
const writing=await load({row:"writing-46"});
assert.equal(writing.data.inputs.length,48);
assert.deepEqual(["value","low","high","tau2"].map(k=>writing.baseline[k].toFixed(4)),["0.2219","0.1317","0.3122","0.0499"]);
const study=await load({id:"PMC5435166"});
assert.equal(study.doi,"10.1371/journal.pone.0176762");
assert.ok(study.local.catalog.rows>=10000000);
assert.equal(study.data.rows.length,4);
const series=new Set(study.data.rows.map(row=>row.series));
const blocked=[];
for(const group of series){
  const record=await load({series:group});
  for(const row of record.data.inputs.filter(r=>r.doi===study.doi)){
    assert.equal(row.blocks.sha256,"30fdcab09f2692ccb889a8bf1057f90b32e9bd6777c259be84ba4b76dfa7700f");
    blocked.push(row.id);
  }
}
assert.equal(blocked.length,4);
const source=await load({id:"PMID:30044858"});
assert.equal(source.doi,"10.1371/journal.pone.0201264");
const edge=source.graph.incoming.find(r=>r.pmc===13389111);
assert.ok(edge);
const reverse=await load({id:"PMC13389111",page:String(Math.ceil(edge.ordinal/25))});
let reciprocal=reverse.graph.outgoing.some(r=>r.digest===edge.digest && r.ordinal===edge.ordinal && r.pmid===edge.pmid);
if(!reciprocal) reciprocal=(await load({id:"PMC13389111"})).graph.outgoing.some(r=>r.digest===edge.digest && r.ordinal===edge.ordinal && r.pmid===edge.pmid);
assert.ok(reciprocal);
console.log({catalog:study.local.catalog,baseline:writing.baseline,coverage:study.data.coverage,blocked,graph:source.graph.stats,edge});
