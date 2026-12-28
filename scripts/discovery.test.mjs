import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { require } from "./load-engine.mjs";

const { discover }=require("@/lib/discovery");
const { citationExcerpt, citationIntent, searchCitations }=require("@/lib/search-citations");
const { searchMetadata }=require("@/lib/search-metadata");

test("author metadata is bound to the exact DOI",()=>{
  assert.ok(searchMetadata("10.1186/S13059-017-1382-0").authors.includes("Fabian J Theis"));
  assert.equal(searchMetadata("10.1186/s13059-017-1382-00"),undefined);
});

test("discovery finds named evidence and resolves informal descriptions without changing identifiers",()=>{
  const black="10.1016/j.chemosphere.2024.143319";
  assert.equal(discover("that study about black plastic kitchen utensils").related[0]?.id,black);
  assert.equal(discover("corrections plastic").evidence[0]?.id,black);
  assert.match(discover("table handwashing").evidence[0].href,/#observation-\d+$/);
  assert.equal(discover("figure duplication").evidence[0]?.kind,"Figures");
  assert.equal(discover("claims black plastic").evidence[0]?.kind,"Claims");
  assert.ok(discover(black).evidence.every(hit=>hit.id===black));
  assert.equal(discover("replications 10.1073/pnas.1209746109").intent,"Replication");
  assert.equal(discover("10.1016/replications").intent,"");
  const unknown=discover("10.1016/j.chemosphere.2024.1433199");
  assert.deepEqual([unknown.evidence,unknown.related,unknown.citations],[[],[],[]]);
});

test("citation snippets must match the indexed passage and point to a single reference",()=>{
  assert.equal(citationIntent("replications"),"Replication");
  assert.equal(citationIntent("conflicting studies"),"Contrast");
  const passage="Unlike earlier findings PUBBUGTARGET we found no clear difference.";
  const digest=createHash("sha256").update(passage).digest("hex");
  const signal={digest,index:0};
  assert.match(citationExcerpt(JSON.stringify([passage]),signal),/findings \[citation\] we/);
  assert.equal(citationExcerpt(JSON.stringify([passage+" changed"]),signal),"");
  const double=passage+passage;
  assert.equal(citationExcerpt(JSON.stringify([double]),{index:0,digest:createHash("sha256").update(double).digest("hex")}),"");
});

test("an ordinary citation is never counted as a replication",()=>{
  const dir=mkdtempSync(join(tmpdir(),"pubbug-links-"));
  const path=join(dir,"links.db");
  const prev=process.env.PUBBUG_SEARCH_LITERATURE;
  try {
    const db=new DatabaseSync(path);
    db.exec("CREATE TABLE links(doi TEXT,wid TEXT,pmc TEXT,title TEXT,year INT,state TEXT,contexts TEXT)");
    db.exec("INSERT INTO links VALUES ('10.1234/abc','W34','PMC1234','Later study',2026,'checked','[]')");
    db.close();
    process.env.PUBBUG_SEARCH_LITERATURE=path;
    const seeds=[{id:"10.1234/abc",title:"Original"}];
    assert.equal(searchCitations(seeds,[],"",new Map()).hits[0].kind,"Cites");
    assert.deepEqual(searchCitations(seeds,[],"Replication",new Map()).hits,[]);
  } finally {
    if (prev===undefined) delete process.env.PUBBUG_SEARCH_LITERATURE;
    else process.env.PUBBUG_SEARCH_LITERATURE=prev;
    rmSync(dir,{recursive:true,force:true});
  }
});

test("the public directory picks up new names and falls back when a refresh is invalid",()=>{
  const { getHomeRows }=require("@/lib/home-data");
  const dir=mkdtempSync(join(tmpdir(),"pubbug-names-"));
  const file=join(dir,"names.json");
  const prev=process.env.PUBBUG_SEARCH_METADATA;
  const observed=[];
  const id="10.1186/s13059-017-1382-0";
  const authors=()=>getHomeRows(null,observed).find(row=>row.id===id).authors;
  try {
    process.env.PUBBUG_SEARCH_METADATA=file;
    assert.ok(authors().includes("Fabian J Theis"));
    writeFileSync(file,JSON.stringify({[id]:{authors:["Fixture Author"],source:"Crossref",topics:[]}}));
    assert.deepEqual(authors(),["Fixture Author"]);
    writeFileSync(file,"{");
    assert.ok(authors().includes("Fabian J Theis"));
  } finally {
    if (prev===undefined) delete process.env.PUBBUG_SEARCH_METADATA;
    else process.env.PUBBUG_SEARCH_METADATA=prev;
    rmSync(dir,{recursive:true,force:true});
  }
});

test("search stays synchronous while published discussions refresh and drops removed titles",async()=>{
  const { discoveryReader }=require("@/lib/discovery");
  let time=0;
  let calls=0;
  let pending=Promise.withResolvers();
  const search=discoveryReader(()=>{
    calls++;
    return pending.promise;
  },()=>time);
  const query="lunar geology";
  const doi="10.1234/fixture";
  const containsTitle=()=>search(query).related.some(item=>item.id===doi);
  assert.equal(containsTitle(),false);
  assert.equal(search("corrections plastic").evidence[0].kind,"Corrections");
  assert.equal(calls,1);
  const blank={comments:[],queue:[],reviews:[],people:[]};
  const item={status:"published",comment:{doi,meta:{paperTitle:"A lunar geology survey"}}};
  pending.resolve({...blank,comments:[item]});
  await pending.promise;
  assert.equal(containsTitle(),true);
  assert.equal(calls,1);
  time+=61000;
  pending=Promise.withResolvers();
  assert.equal(containsTitle(),true);
  assert.equal(calls,2);
  pending.resolve({...blank,comments:[{...item,status:"removed"}]});
  await pending.promise;
  assert.equal(containsTitle(),false);
  assert.equal(calls,2);
});

test("a throttled registry leaves verified creator metadata intact for the next refresh",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"pubbug-registry-"));
  const file=join(dir,"names.json");
  const prev=process.env.PUBBUG_SEARCH_METADATA;
  const original=globalThis.fetch;
  const doi="10.1234/record";
  const missing="10.1234/unresolved";
  try {
    process.env.PUBBUG_SEARCH_METADATA=file;
    writeFileSync(file,"{}");
    globalThis.fetch=async input=>{
      const url=new URL(input);
      if (url.hostname==="pubbug.org") return Response.json({rows:[{id:doi},{id:missing}]});
      if (url.hostname==="api.japanlinkcenter.org") return Response.json({
        data:{doi,creator_list:[{names:[{lang:"ja",last_name:"佐藤",first_name:"光"}]}]},
      });
      return new Response(null,{status:429});
    };
    await import("./refresh-search-metadata.mjs");
    assert.deepEqual(searchMetadata(doi).authors,["佐藤 光"]);
    assert.equal(searchMetadata(doi).source,"JaLC");
    assert.equal(searchMetadata(missing),undefined);
  } finally {
    globalThis.fetch=original;
    if (prev===undefined) delete process.env.PUBBUG_SEARCH_METADATA;
    else process.env.PUBBUG_SEARCH_METADATA=prev;
    rmSync(dir,{recursive:true,force:true});
  }
});
