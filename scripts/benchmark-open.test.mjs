import test from "node:test";
import assert from "node:assert/strict";
import { blinded, candidates, corpus, scan, score } from "./benchmark-open.mjs";
import { intake, endpoint } from "./benchmark-intake.mjs";

test("only single linked Europe PMC corrections enter the queue, never automatic labels", () => {
  const link = {source:"MED",type:"Erratum for",id:"123"};
  const row = {pmcid:"PMC999",doi:"10.1234/567",commentCorrectionList:{commentCorrection:[link]}};
  const page = {request:{queryString:new URL(endpoint).searchParams.get("query")},resultList:{result:[
    row,row,{...row,commentCorrectionList:{commentCorrection:[link,{...link,id:"124"}]}},
    {...row,commentCorrectionList:{commentCorrection:[{...link,type:"Retraction of",id:"125"}]}},
  ]}};
  assert.deepEqual(intake(JSON.stringify(page)).candidates,[{pmid:"123",doi:row.doi,notice:row.pmcid}]);
  assert.equal(candidates.length,new Set(candidates.map(x=>x.pmid)).size);
  assert.throws(()=>corpus([{notice:"PMC0"}]),/provenance/);
});

test("blinded input omits labels, and paired comparisons never cross splits", () => {
  const rows = corpus();
  const splits = new Map();
  for (const r of rows) {
    if (splits.has(r.source)) assert.equal(splits.get(r.source),r.split);
    splits.set(r.source,r.split);
  }
  assert.equal(new Set(splits.values()).size,2);
  assert.ok(blinded(rows).every(x=>Object.keys(x).join() === "id,text"));
  const synthetic = rows.filter(r=>r.track==="synthetic");
  assert.equal(synthetic.filter(r=>r.error).length,500);
  assert.equal(synthetic.filter(r=>!r.error).length,500);
});

test("explicit abstentions and absent baselines cannot score wins", () => {
  const rows = corpus().filter(r=>r.track==="reconstructed");
  const e = rows.find(r=>r.error);
  const c = rows.find(r=>!r.error);
  const results = [{id:e.id,verdict:"abstain"},{id:c.id,verdict:"flag"}];
  const m = score(rows,results).byTrack.reconstructed;
  assert.equal(m.fp,1);
  assert.equal(m.detection,0);
  assert.equal(m.abstainedErrors,1);
  assert.equal(m.missingErrors,rows.length/2-1);
  assert.equal(score(rows,[]).byTrack.reconstructed.precision,null);
  for (const bad of [[...results,...results],[{id:"fake",verdict:"flag"}],[{id:e.id,verdict:"unknown"}]])
    assert.throws(()=>score(rows,bad),/invalid/);
});

test("replay reconstructed corrections and matched controls through the shipped scanner", () => {
  const rows = corpus().filter(r=>["reconstructed","synthetic"].includes(r.track));
  for (const r of rows) assert.equal(scan(blinded([r])[0]).verdict,r.error?"flag":"clear",r.text);
  assert.equal(scan({text:"No calculations supplied."}).verdict,"abstain");
});
