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

test("bind a supplement to a particular study and two block averages, withholding uncertainty without r",()=>{
  const {fromMeans,sourceMeans}=require("../src/lib/domain/dependency-replay.ts");
  const means={first:4490.065,second:4548.16,n:16,sd:2050.126,pairedSD:2258.527,correlation:0.389002466,imputed:1};
  const calc=fromMeans(means);
  assert.ok(Math.abs(calc.b+0.0254922201223505)<1e-10);
  assert.ok(Math.abs(calc.se-0.261593548371702)<1e-10);
  assert.equal(fromMeans({...means,correlation:null}).se,null);
  assert.equal(fromMeans({...means,sd:0}),null);
  const bind=(row,doi="10.1371/journal.pone.0176762")=>sourceMeans(doi,"inphondb-native:94",row);
  assert.ok(bind(means));
  assert.equal(bind({...means,first:4490}),null);
  assert.equal(bind(means,"10.1371/journal.pone.0201264"),null);
});

test("the interactive replay receives plain records including nested SQLite means",()=>{
  const {dependencies}=require("../src/lib/dependency-index.ts");
  const dir=mkdtempSync(join(tmpdir(),"replay-"));
  try{
    const path=join(dir,"inputs.db");
    const db=new DatabaseSync(path);
    db.exec(`
      CREATE TABLE coverage(inputs); INSERT INTO coverage VALUES(1);
      CREATE TABLE groups(series,title,groupName,source);
      INSERT INTO groups VALUES('example','Language','test','language');
      CREATE TABLE inputs(id,series,study,detail,doi,locator,b,se,z);
      INSERT INTO inputs VALUES('test','example','A','B','','x',0,0.2865921566105657,0);
      CREATE TABLE means(locator,n,first,second,sd,pairedSD,correlation,imputed);
      INSERT INTO means VALUES('x',10,1,1,1,NULL,NULL,0);
    `);
    db.prepare("UPDATE inputs SET se=?").run((1-3/32)/Math.sqrt(10));
    db.close();
    const [row]=dependencies({row:"test"},path,dir).data.inputs;
    assert.equal(Object.getPrototypeOf(row),Object.prototype);
    assert.equal(Object.getPrototypeOf(row.means),Object.prototype);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
