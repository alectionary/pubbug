import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { require } from "./load-engine.mjs";
const {reconcile,doiKey}=require("../src/lib/domain/map-sources.ts");
const {readIndex}=require("../src/lib/map-index.ts");

test("preserve divergent DOI assertions and keep ambiguous matches apart",()=>{
  const title="Reductions in pre-season training loads reduce training injury rates in rugby league players";
  const ref={number:"19",anchor:"r19",doi:"10.1136/bjsm.2003.005181",title};
  const other={key:"ref19",DOI:"10.1136/bjsm.2003.008391","article-title":title};
  assert.equal(doiKey("https://doi.org/10.1000/A"),"10.1000/a");
  assert.equal(doiKey("javascript:alert(1)"),"");
  const matches=reconcile([ref],[other]);
  assert.equal(matches.length,1);
  assert.equal(matches[0].conflict,true);
  assert.equal(matches[0].registry,other.DOI);
  assert.equal(reconcile([ref],[other,other]).length,3);
  assert.equal(reconcile([ref],[{...other,"article-title":"A different study"}]).length,2);
  execFileSync("python3",["-B","scripts/citation_map_test.py"]);
});

test("indexed navigation filters all records and binds table evidence to the exact XML version",()=>{
  const dir=mkdtempSync(join(tmpdir(),"maps-"));
  try {
    for(const name of ["pubbug-literature","pubbug-map"]) mkdirSync(join(dir,name));
    const db=new DatabaseSync(join(dir,"pubbug-literature","literature.db"));
    db.exec("CREATE TABLE papers(doi,work,total,updated,cursor,error);INSERT INTO papers VALUES('x','{}',26,1,NULL,NULL);CREATE TABLE links(doi,wid,pmc,year,title,state,xml,contexts)");
    for(let i=0;i<26;i++) db.prepare("INSERT INTO links VALUES('x',?,'PMC1',2025,?,'checked','xml','[]')").run("W"+i,"Title "+i);
    db.close();
    assert.equal(readIndex("x",2,"",0,"",dir).page.rows.length,1);
    const map=new DatabaseSync(join(dir,"pubbug-map","map.db"));
    map.exec("CREATE TABLE sources(doi,version,digest,checked,payload);CREATE TABLE mentions(doi,code);CREATE TABLE hits(doi,wid,xml,citing,checked,payload);INSERT INTO hits VALUES('x','W1','xml','',1,'[{}]'),('x','W2','stale','',1,'[{}]')");
    map.close();
    const indexed=readIndex("x",1,"title",2025,"tables",dir).page;
    assert.equal(indexed.filtered,1);
    assert.equal(indexed.rows[0].wid,"W1");
    assert.equal(indexed.inspected,1);
    assert.equal(readIndex("x",1,"title 25",0,"",dir).page.filtered,1);
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test("number overlap preserves sign, skips groups and needs two distinct values",()=>{
  const {compareRows}=require("../src/lib/map-index.ts");
  const source=[{numbers:["0.41","0.87","0.65"]}];
  const payload=JSON.stringify([{numbers:["0.41","0.87"],grouped:true},{numbers:["-0.41","0.87"]},{numbers:["0.65","0.65"]},{numbers:["0.41","0.87","0.78"]}]);
  const matches=compareRows(source,[{payload}]);
  assert.equal(matches.length,1);
  assert.deepEqual(matches[0].common,["0.41","0.87"]);
});

test("fallback pages verify source identity and offsets before showing citing records",async()=>{
  const {fallbackPage}=require("../src/lib/domain/map-sources.ts");
  const article={source:"MED",id:"445566",title:"A review",pubYear:2026};
  const doi="10.1136/bjsm.2003.008391";
  const request={source:"MED",id:"15562171",offSet:1};
  const response={request,hitCount:26,citationList:{citation:[article]}};
  const get=(r)=>fallbackPage(doi,"15562171",2,async url=>url.includes("europepmc")?r:null);
  assert.equal((await get(response)).rows[0].wid,"PMID:445566");
  for(const patch of [{offSet:0},{id:"123"},{source:"PMC"}]){
    assert.equal(await get({ ...response,request:{...request,...patch}}),null);
  }
  const link={cited:"doi:"+doi,citing:"omid:br/111 doi:10.1000/a",creation:"2025"};
  const fromIndex=await fallbackPage(doi,"",1,async()=>[link,link,{...link,cited:"doi:"+doi+".2",citing:"omid:br/222 doi:10.1000/b"}]);
  assert.equal(fromIndex.total,1);
  assert.equal(fromIndex.rows[0].citing,"10.1000/a");
});

test("OpenCitations pages share a validated result, never a failed or unrelated response", async (t) => {
  const {fallbackPage} = require("../src/lib/domain/map-sources.ts");
  const live = process.env.PUBBUG_LIVE;
  t.after(() => {
    if (live === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE = live;
  });
  process.env.PUBBUG_LIVE = "1";
  const doi = "10.1000/directory";
  const calls = [];
  const now = Date.now();
  const clock = t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({url, options});
    if (calls.length === 1) return new Response(null, {status: 503});
    const records = Array.from({length: 26}, (_, i) => ({
      cited: "doi:" + doi, citing: "omid:br/" + (100 + i) + " doi:10.1000/" + i, creation: "2025",
    }));
    return Response.json([{...records[0], context: "a".repeat(2200000)}, ...records]);
  });
  assert.equal(await fallbackPage(doi, "", 1), null);
  const [first, second] = await Promise.all([fallbackPage(doi, "", 1), fallbackPage(doi, "", 2)]);
  assert.equal(first.total, 26);
  assert.equal(first.rows.length, 25);
  assert.deepEqual(second.rows.map((row) => row.citing), ["10.1000/25"]);
  first.rows[0].title = "local edit";
  assert.equal((await fallbackPage(doi, "", 1)).rows[0].title, "10.1000/0");
  assert.equal(calls.length, 2);
  assert.ok(calls.every(({options}) => options.cache === "no-store" && !options.next));
  assert.equal(await fallbackPage(doi + "2", "", 1), null);
  assert.equal(calls.length, 3);
  process.env.PUBBUG_LIVE = "0";
  assert.equal(await fallbackPage(doi, "", 1), null);
  assert.equal(calls.length, 3);
  process.env.PUBBUG_LIVE = "1";
  clock.mock.mockImplementation(() => now + 86400001);
  assert.equal((await fallbackPage(doi, "", 2)).rows.length, 1);
  assert.equal(calls.length, 4);
});
