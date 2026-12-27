import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { require } from "./load-engine.mjs";
const {replay}=require("../src/lib/domain/dependency-replay.ts");
const {identity,network}=require("../src/lib/dependency-index.ts");

test("separate repeat measurements, preserve direction and refit heterogeneity",()=>{
  const rows=[{b:-2,se:1},{b:2,se:1},{b:0,se:1}];
  const summary=replay(rows,true);
  assert.ok(Math.abs(summary.tau2-3)<0.00001);
  assert.equal(summary.value,0);
  assert.equal(replay(rows,false).count,2);
  assert.equal(replay([{b:1,se:0}],false),null);
  assert.equal(replay([],true),null);
  assert.equal(replay(rows.slice(1),true).value,1);
  assert.equal(replay(rows.slice(0,2),true).value,0);
});

test("identifier conflicts abstain and each graph direction preserves the pinned version",()=>{
  const dir=mkdtempSync(join(tmpdir(),"dependencies-"));
  try{
    mkdirSync(join(dir,"catalog"));
    const db=new DatabaseSync(join(dir,"catalog/catalog.db"));
    db.exec("CREATE TABLE catalog(rows); INSERT INTO catalog VALUES(2); CREATE TABLE papers(pmc INTEGER,pmid INTEGER,doi TEXT);INSERT INTO papers VALUES(123,456,'10.1000/a'),(124,789,'10.1000/a')");
    db.close();
    assert.equal(identity("10.1000/A",dir).paper,null);
    assert.equal(identity("PMID:456",dir).paper.pmc,123);
    assert.equal(identity("PMC124",dir).paper.pmid,789);
    const map=new DatabaseSync(join(dir,"map.db"));
    map.exec("CREATE TABLE documents(id,pmc,version,digest); INSERT INTO documents VALUES(1,123,2,'hash'); CREATE TABLE edges(doc,ordinal,pmid);INSERT INTO edges VALUES(1,9,789);CREATE TABLE progress(name,n)");
    map.close();
    const ref=network(123,456,0,dir);
    assert.equal(ref.outgoing[0].version,2);
    assert.equal(ref.incoming.length,0);
    assert.equal(network(124,789,0,dir).incoming[0].ordinal,9);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
