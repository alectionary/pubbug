import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {require} from "./load-engine.mjs";
import {monitoring,referenceChanges} from "../store/monitor.mjs";

const {buildMonitoring,controls}=require("../src/lib/domain/monitoring.ts");
const {STATIC_CASES,findUnifiedCase}=require("../src/lib/ledger.ts");
const {publicData}=require("../src/lib/community.ts");
const empty=publicData([]);
const now=Date.now();
const query="10.1000/abc";
const row={query,communityChecked:true,retractionChecked:true,retracted:false,commentsCount:0,authorResponsesCount:0,findings:[]};

test("the composer restores the exact draft before any prefill, with no global drafts on records or replies",()=>{
  const {commentDraftKeys}=require("../src/lib/domain/comment-drafts.ts");
  const key="pubbug_comment_"+query;
  for (const [args,expected,scoped] of [
    [[],key,false],[["case","v2"],key+"_case_v2",false],
    [[undefined,undefined,3],key+"_3",true],[[undefined,undefined,3,7],key+"_3_reply_7",true],
    [["case","v2",undefined,7],key+"_case_v2_reply_7",true]
  ]) {
    assert.ok(Array.isArray(args));
    const keys=commentDraftKeys(query.toUpperCase(),...args);
    assert.deepEqual(keys,scoped?[expected]:[expected,"pubbug_prefill_comment","pubbug_resubmit_comment"]);
  }
});

test("a retired comparison seeds exactly its three sibling calculators and never returns as a live test",()=>{
  const data=buildMonitoring(STATIC_CASES,empty,[]);
  assert.equal(data.cases.length,STATIC_CASES.length);
  const own=data.cases.find(x=>x.slug==="PB-021");
  assert.equal(own.state.replay,"No active calculator");
  assert.deepEqual(data.cases.filter(c=>c.tasks.some(t=>t.kind==="method" && t.related.includes(own.id))).map(c=>c.slug).toSorted(),["PB-010","PB-011","PB-020"]);
  assert.ok(controls().every(t=>t.passed));
  assert.equal(data.cases.find(c=>c.slug==="PB-010").range.different,"Not applicable");
  assert.ok(data.cases.every(c=>c.state.replay!=="Run failed"));
  console.log("monitor coverage",data.cases.length,data.replayed,data.registry.length);
});

test("a later passage stays a question, with separate reports pinned to the current source",()=>{
  const c=findUnifiedCase("PB-010");
  const scan={checked:3,examples:[{kind:"citation"},{kind:"paper_candidate",pmc:"PMC400",work:"W8",title:"A later study",excerpt:"Input taken from [source]"}]};
  const build=(data=empty,caseRow=c)=>buildMonitoring([caseRow],data,[{scan,c:caseRow}]).cases[0];
  const later=build().tasks.filter(t=>t.kind==="later");
  assert.equal(later.length,1);
  const task=later[0];
  const comment={caseId:c.caseId,claimRevisionHash:c.claimRevisionHash,doi:c.doi,contribution:"depends",location:"Follow-up "+task.key+" · Conclusion unchanged",evidenceUrl:task.evidence,body:"Conclusion unchanged. The stated effect remained similar with the input removed."};
  const data={...empty,comments:[{number:8,comment,status:"published",created:now}]};
  const assessed=build(data);
  assert.equal(assessed.tasks.find(t=>t.kind==="later").reports[0].number,8);
  assert.equal(assessed.state.status,c.status);
  assert.equal(build(data,{...c,claimRevisionHash:"new"}).tasks[0].reports.length,0);
  scan.examples[1].excerpt="A different input";
  assert.equal(build(data).tasks.find(t=>t.kind==="later").reports.length,0);
});

test("event log is idempotent and a scan failure cannot erase an earlier finding",()=>{
  const db=new DatabaseSync(":memory:");
  const monitor=monitoring(db);
  const state={revision:"v1",passages:"links1",status:"open"};
  const snapshot={available:true,cases:[{id:"A",doi:query,state}],scans:1,replayed:1};
  monitor.record(snapshot,now);
  monitor.record(snapshot,now+1);
  state.passages=null;
  monitor.record(snapshot,now+2);
  assert.equal(monitor.report("A").events.length,1);
  state.passages="links2";
  monitor.record(snapshot,now+3);
  assert.equal(monitor.report().events[0].before,"links1");
  assert.throws(()=>monitor.record({...snapshot,available:false},now+4));
  assert.equal(monitor.report().runs.length,4);
  db.close();
});

test("private alerts survive an unavailable service and never appear in the operations feed",async()=>{
  const db=new DatabaseSync(":memory:");
  let result=row;
  const monitor=monitoring(db,async()=>({results:[result]}));
  const {library}=monitor.change("reader","monitor_start",[query]);
  assert.throws(()=>monitor.change("reader","monitor_start",[query]));
  assert.throws(()=>monitor.change("other","monitor_start",["https://example.org"]));
  assert.equal(monitor.library("other"),null);
  await monitor.checkLibraries(now);
  result={...row,communityChecked:false,retracted:true};
  await monitor.checkLibraries(now+86400001);
  const updated=monitor.library("reader");
  assert.equal(updated.missing,1);
  assert.equal(updated.alerts.length,1);
  assert.equal(JSON.stringify(monitor.report()).includes(query),false);
  assert.equal(monitor.change("reader","monitor_read",now,library.generation).library.alerts.length,1);
  assert.equal(monitor.change("reader","monitor_read",updated.checked,library.generation).library.alerts.length,0);
  assert.equal(monitor.change("reader","monitor_stop",null,library.generation).library,null);
  assert.deepEqual(referenceChanges({[query]:{reports:{old:"a"},retracted:true}},[{...row,retractionChecked:false,communityChecked:false}]).updates,[]);
  db.close();
});

test("stopping and restarting while a lookup is running does not restore the former list",async()=>{
  const db=new DatabaseSync(":memory:");
  const monitor=monitoring(db,async()=>({results:[{...row,retracted:true}]}));
  const {library}=monitor.change("a","monitor_start",[query]);
  const pending=monitor.checkLibraries(now);
  monitor.change("a","monitor_stop",null,library.generation);
  monitor.change("a","monitor_start",["pmid:123456"]);
  await pending;
  assert.equal(monitor.library("a").checked,0);
  assert.equal(monitor.library("a").alerts.length,0);
  db.close();
});

test("metadata changes stay private and cannot change a case decision",async()=>{
  const db=new DatabaseSync(":memory:");
  let timestamp=now;
  const monitor=monitoring(db,async()=>({message:{DOI:query,deposited:{timestamp}}}));
  monitor.record({available:true,cases:[{id:"A",doi:query,state:{revision:"v1",decision:"open"}}],scans:0,replayed:0},now);
  await monitor.checkSources(now);
  assert.equal(monitor.report().sources.pending,0);
  timestamp=now+1000;
  await monitor.checkSources(now+86400001);
  assert.equal(monitor.report().sources.pending,1);
  assert.equal(monitor.report().timing.observed,1);
  assert.equal(monitor.report().events.length,0);
  assert.ok(!JSON.stringify(monitor.report()).includes(query));
  db.close();
});

test("visibility, published challenges and supported library identifiers stay separate",()=>{
  const {visibleHistory}=require("../src/lib/monitoring-server.ts");
  const {monitorIds}=require("../src/lib/domain/reference-watch.ts");
  assert.deepEqual(monitorIds(["https://doi.org/10.1000/ABC",query,"https://pubmed.ncbi.nlm.nih.gov/123456/","https://arxiv.org/abs/2401.23456v2","other"]),[query,"pmid:123456","10.48550/arxiv.2401.23456"]);
  const c=findUnifiedCase("PB-011");
  assert.deepEqual(visibleHistory({events:[{id:c.caseId},{id:"C-123"}]},[c]).events,[{id:c.caseId}]);
  const review={handle:"another-reader",number:2,caseId:c.caseId,claimRevisionHash:c.claimRevisionHash,finding:c.caseId,created:now,action:"Challenge",reviewLabel:"Independently reproduced by humans",status:"published"};
  const data={...empty,reviews:[review]};
  const check=()=>buildMonitoring([c],data,[]).cases[0].reviewDays;
  assert.equal(check(),null);
  review.action="Verify";
  assert.ok(Number.isFinite(check()));
});
