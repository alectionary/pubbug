import { test } from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { discussionIndex, searchOptions, searchPosts, searchPath, excerpt } = require("../src/lib/domain/discussion-search.ts");
const { directPaper } = require("../src/lib/domain/paper-directory.ts");
const { publisherItems, searchRss, threadRss, publisherFeed, resetPublisherFeedCache } = require("../src/lib/domain/discussion-rss.ts");
const { records } = require("../src/lib/challenge.ts");
const { STATIC_CASES } = require("../src/lib/ledger.ts");
const { buildFindingBrief } = require("../src/lib/domain/finding-brief.ts");

const doi = "10.1016/j.chemosphere.2024.143319";
const question = {number:2000, handle:"wren", status:"published", created:50, comment:{
  doi, kind:"general", body:"Which numbers?", excerpt:"A sample", location:"Table 1", meta:{pmid:"12345678"},
}};
const reply = { ...question, number:2001, anonymous:true, handle:"private-handle", publishedAt:80, comment:{
  ...question.comment, replyTo:2000, body:"See the second\n panel <img src=x>", authorDeclared:true, evidenceUrl:"https://example.org/a",
}};
const review = {number:117, created:60, publishedAt:65, status:"published", handle:"robin", finding:"PB-001", action:"Verify", independentCalculation:"Independent calculation", evidence:"source"};
const data = {comments:[question,reply,{...reply,number:2002,status:"pending"},{...reply,number:2003,publishedAt:200}],queue:[],reviews:[review]};
const index = discussionIndex(records(data),STATIC_CASES,100);
const search = (q,type)=>searchPosts(index,searchOptions(q,type)).map(r=>r.number);

test("search reaches nested replies, sources, exact phrases, aliases and dated formal reviews",()=>{
  assert.deepEqual(search('“second panel” table'),[2001]);
  assert.deepEqual(search('"see panel"'),[]);
  assert.deepEqual(search('example.org','sources'),[2001]);
  assert.deepEqual(search('','authors'),[2001]);
  assert.deepEqual(search('12345678'),[2001,2000]);
  assert.deepEqual(search('@wren'),[2000]);
  assert.deepEqual(search('private-handle'),[]);
  assert.deepEqual(search('https://doi.org/'+doi),[2001,117,2000]);
  assert.deepEqual(search(doi,'checks'),[117]);
  assert.equal(index.find(r=>r.number===2000).replies,1);
  assert.match(excerpt("x".repeat(900)+"needle",["needle"]),/needle/);
  assert.equal(searchPath(searchOptions("table & figure","sources"),2),"/discussions/search?q=table+%26+figure&type=sources&page=2");
});

test("feeds include review permalinks and publication timestamps without hidden handles or executable markup",()=>{
  const rss = searchRss(index,searchOptions("A&B","all"));
  assert.match(rss,/A&amp;B/);
  assert.match(rss,/https:\/\/pubbug.org\/records\/117/);
  assert.match(rss,/Anonymous/);
  assert.doesNotMatch(rss,/private-handle|<img|records\/200[23]/);
  assert.equal(index.find(r=>r.number===117).date,65);
});

test("one update per notice per requested paper, even with multiple upstream sources",()=>{
  const original = "10.1186/s13287-023-03495-1";
  const correction = {DOI:"10.1186/s13287-024-03663-x",label:"Correction",updated:{timestamp:1707868800000}};
  const retraction = {DOI:"10.1186/s13287-026-05440-4",label:"Retraction",updated:{timestamp:1796169600000}};
  const row = {DOI:original, "updated-by":[correction,retraction,correction,retraction]};
  const updates = publisherItems([row,{...row,DOI:"10.1234/other"}],new Set([original]),"");
  assert.equal(updates.length,2);
  assert.match(updates[0],/Retraction/);
  assert.match(updates[0],/02 Dec 2026/);
  assert.match(updates[1],/Correction/);
  assert.match(updates[1],/https:\/\/doi.org\/10.1186\/s13287-024-03663-x/);
});

test("DOI, PMID, title and case number converge without opening lone partial matches",()=>{
  const row = {title:"Sample title",id:doi,identifiers:[doi,"pmid:12345678"],caseIds:["PB-001"]};
  for (const q of [doi,"12345678","Sample title.","PB-001"]) assert.equal(directPaper(q,[row]),doi);
  assert.equal(directPaper("Sample",[row]),undefined);
  assert.equal(directPaper(row.title,[row,{...row,id:"10.1000/a"}]),undefined);
  assert.equal(directPaper("10.1000/a",[]),"10.1000/a");
});

test("workbook calibration needs a workbook in the reader evidence",()=>{
  for (const id of ["BSN-P-18D730A1","BSN-P-C1627500"]) {
    const item = STATIC_CASES.find(c=>c.caseId===id);
    assert.equal(item.proofStandard.calibration.detectorId,"supp_xlsx_affine_clone");
    const {technical} = buildFindingBrief(item);
    assert.equal(technical.detectorId,null);
    assert.equal(technical.negativeControlsTested,null);
    assert.equal(technical.empiricalFpr,null);
    assert.equal(technical.fprUpper95Ci,null);
    assert.equal(technical.calibrationStatus,null);
    assert.equal(buildFindingBrief({...item,investigationPacket:{...item.investigationPacket,sourceArtifacts:[{name:"source.xlsx"}]}}).technical.detectorId,"supp_xlsx_affine_clone");
  }
});

test("thread feeds include only a visible root and its public descendants on the same paper",()=>{
  const more = [...data.comments,
    {...reply,number:2004,created:85,publishedAt:85,comment:{...reply.comment,replyTo:2001}},
    {...reply,number:2005,comment:{...reply.comment,doi:"10.1000/unrelated"}},
    {...reply,number:2006,comment:{...reply.comment,replyTo:2002}},
    {...question,number:2007},
  ];
  const all = discussionIndex(records({...data,comments:more}),STATIC_CASES,100);
  const feed = threadRss(2000,more,all,100);
  assert.match(feed,/<link>https:\/\/pubbug.org\/records\/2000<\/link>/);
  assert.deepEqual(Array.from(feed.matchAll(/<item>.*?<link>.*?records\/(\d+)</g),r=>r[1]),["2004","2001","2000"]);
  assert.doesNotMatch(feed,/private-handle|<img/);
  assert.equal(threadRss(2002,more,all,100),null);
  assert.equal(threadRss(2003,more,all,100),null);
});

test("an upstream outage cannot masquerade as an empty publisher feed, and a retry recovers the notice",async t=>{
  resetPublisherFeedCache();
  t.after(() => resetPublisherFeedCache());
  const id = "10.1234/record";
  const update = {DOI:id,"updated-by":[{DOI:"10.1234/notice",label:"Correction",updated:{timestamp:1707868800000}}]};
  let down = true;
  const calls = [];
  t.mock.method(globalThis,"fetch",async url=>{
    calls.push(url);
    if (down) return new Response("Busy",{status:429});
    return Response.json({message:{...update,items:[update]}});
  });
  const result = await publisherFeed(new Set([id]),"");
  assert.equal(result.incomplete,true);
  assert.equal(calls.length,1);
  down=false;
  const restored = await publisherFeed(new Set([id]),"");
  assert.equal(restored.incomplete,false);
  assert.match(restored.items[0],/10\.1234\/notice/);
  assert.equal(calls[1],"https://api.crossref.org/works/"+encodeURIComponent(id));
  const two = await publisherFeed(new Set([id,"10.1234/b"]),"");
  assert.equal(two.items.length,1);
  assert.equal(two.incomplete,true);
  assert.equal(calls.length,3);
  assert.match(calls[2],/works\?filter=/);
});

test("failed notice lookups keep available records, never cache a partial result and signal a retry for an empty feed",async t=>{
  resetPublisherFeedCache();
  const previous = process.env.PUBBUG_LIVE;
  t.after(()=>{
    if (previous === undefined) delete process.env.PUBBUG_LIVE;
    else process.env.PUBBUG_LIVE=previous;
  });
  process.env.PUBBUG_LIVE="1";
  const store = require("../src/lib/store.ts");
  t.mock.method(store,"community",async()=>({comments:[],queue:[],reviews:[],people:[]}));
  t.mock.method(globalThis,"fetch",async()=>{throw new Error("offline");});
  const route = require("../src/app/feed.xml/route.ts");
  const { NextRequest } = require("next/server");
  const read = id=>route.GET(new NextRequest("https://pubbug.org/feed.xml?doi="+encodeURIComponent(id)));
  const partial = await read(doi);
  assert.equal(partial.status,200);
  assert.equal(partial.headers.get("cache-control"),"no-store");
  const xml = await partial.text();
  assert.match(xml,/publisher notices may be missing/);
  assert.match(xml,/cases\/PB-001/);
  const retry = await read("10.1234/record");
  assert.equal(retry.status,503);
  assert.equal(retry.headers.get("retry-after"),"60");
  assert.equal(retry.headers.get("cache-control"),"no-store");
});
