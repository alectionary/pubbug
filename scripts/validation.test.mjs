import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { preprints } from "../store/preprints.mjs";
import { policy, reviewers, verifyReport, evidenceJob, evaluatePreprint, resolveCitation, identifiers } from "../store/validation.mjs";
import { require } from "./load-engine.mjs";
const {validation,reproduce,referenceIDs}=require("../src/lib/preprint-validation.ts");
const {inspectPreprint}=require("../src/lib/preprint.ts");

const doi="10.1234/teaching.1";
const title="A worked example of reading counts";
const quote="All eight entries were included.";
const claim="Other work also counted events.";
const passage="We measured counts of events in the collection.";
const manuscript={title:"Class exercise",authors:"Teaching group",source:"",changes:"",
  text:claim+" [1]\nMethods\n"+quote+"\nResults\n3 of 8 (37.5%) returned.\nReferences\n[1] "+title+" "+doi,
  abstract:"Three readers returned.",ai:true,validation:policy,replay:"3 of 8 (37.5%) | 1 0 0 1 0 0 0 1",
  original:{passed:1,flags:0,skipped:0,engine:"test"}};
const record={doi,title,abstract:passage,warning:false,provider:"Crossref"};
const keys=["methods","alternatives","conclusions","reproduction","figures","coverage","consistency"];
const raw=()=>({policy,records:[record],reviews:reviewers.map(({model})=>({
  model,checks:Object.fromEntries(keys.map(k=>[k,{status:"pass",reason:"Checked in the test fixture.",quote:k==="methods"?quote:k==="reproduction"?manuscript.replay:k==="conclusions"?manuscript.abstract:quote}])),
  sources:[{doi,status:"pass",quote:passage,claim,reason:"The passage supports this claim."}]
}))});
function outcome(body=manuscript,report=raw(),pdf=0) {
  const review=verifyReport(evidenceJob(body,pdf?Buffer.from("pdf"):null),report);
  return validation({owner:"author",state:"reviewed",manuscript:body,pdf,review});
}

test("all applicable steps require grounded evidence from both reviewers",()=>{
  const result=outcome();
  assert.equal(result.steps.length,10);
  assert.equal(result.green,true);
  assert.equal(result.excluded,1);
  for (const index of [0,1]) {
    for (const key of keys) {
      for (const status of ["question","incomplete",undefined]) {
        const report=raw();
        report.reviews[index].checks[key].status=status;
        assert.equal(outcome(manuscript,report).green,false,key);
      }
    }
    const report=raw();
    report.reviews[index].checks.consistency.quote="An invented quote.";
    assert.equal(outcome(manuscript,report).green,false);
  }
  for (const mutate of [
    r=>r.reviews.pop(),r=>r.reviews=r.reviews.toReversed(),r=>r.reviews[1].model=r.reviews[0].model,
    r=>r.reviews[1].sources[0].claim="Invented text",r=>r.reviews[1].sources[0].quote=quote,
    r=>r.reviews[0].sources[0].status="question",r=>r.reviews[0].sources=[],
    r=>r.records=[{...record,abstract:""}],r=>r.records=[{...record,title:"A different title"}],
    r=>r.records=[{...record,warning:true}],r=>r.records=[{...record,doi:"10.1234/another"}]
  ]) {
    const report=raw();
    mutate(report);
    assert.equal(outcome(manuscript,report).green,false);
  }
});

test("incomplete evidence, partial texts, unsupported results and stale receipts block green",()=>{
  for (const change of [
    {replay:""},{replay:"3 of 8 (37.5%) | 0 0 0 1 0 0 0 1"},{original:undefined},
    {original:{passed:2,flags:0,skipped:0}},{validation:"outdated"},
    {text:manuscript.text.replace("37.5%","75%")},{text:manuscript.text.replace(doi,"")},
    {text:manuscript.text+"\n1 of 0 (25%)"},{text:manuscript.text+"\nFigure 1"},
    {text:manuscript.text+"\nOR = 1.8 (95% CI 1.1–2.5)"},{text:manuscript.text+"\n10%"},
    {text:manuscript.text+"x".repeat(96000)},{text:"Nothing to recalculate."}
  ]) assert.equal(outcome({...manuscript,...change}).green,false);
  for (const state of ["off","unavailable","queued","running","reviewed"]) {
    assert.equal(validation({state,manuscript,owner:"author",review:{notes:[]}}).green,false);
  }
  const report=raw();
  for (const status of ["question","incomplete","pass"]) {
    report.images={status,detail:"Two images screened."};
    assert.equal(outcome(manuscript,report,1).green,status==="pass");
  }
  assert.equal(outcome(manuscript,raw(),1).green,false);
});

test("the public replay parser accepts only mapped binary observations",()=>{
  const {rows}=inspectPreprint("",manuscript.text);
  assert.equal(reproduce(manuscript.replay,rows).status,"pass");
  for (const replay of ["",manuscript.replay+" 0",manuscript.replay+" 2",manuscript.replay+"\n"+manuscript.replay,"3 of 8 (37.5%) | sum(a)",manuscript.replay.replace("37.5%","50%")]) {
    assert.notEqual(reproduce(replay,rows).status,"pass");
  }
});

test("public DOI evidence uses fixed services, respects identity and never shares the attachment with reviewers",async()=>{
  const text="https://doi.org/10.1234/TEACHING.1. ("+doi+")\n10.1234/a(2)";
  assert.deepEqual(identifiers(text),[doi,"10.1234/a(2)"]);
  assert.deepEqual(referenceIDs(text),identifiers(text));
  const read=async url=>{
    if (url.startsWith("https://api.crossref.org/works/")) return {message:{DOI:doi,title:[title]}};
    assert.ok(url.startsWith("https://www.ebi.ac.uk/"));
    return {resultList:{result:[{doi,title,abstractText:passage}]}};
  };
  assert.equal((await resolveCitation(doi,read)).abstract,passage);
  assert.equal((await resolveCitation("10.1234/other",read)).title,"");
  assert.equal((await resolveCitation(doi,async()=>{throw Error();})).abstract,"");
  const calls=[];
  const job=evidenceJob(manuscript,Buffer.from("private-file-contents"));
  const report=await evaluatePreprint(job,async(prompt,model)=>{
    assert.ok(!prompt.includes(job.pdf));
    assert.ok(prompt.includes(passage));
    calls.push(model);
    return JSON.stringify(raw().reviews.find(r=>r.model===model));
  },async()=>({status:"pass",detail:"Images compared"}),async()=>record);
  assert.deepEqual(calls,reviewers.map(r=>r.model));
  assert.ok(verifyReport(job,report));
});

test("worker reports are version-bound, retried on failure and revoked by withdrawal",()=>{
  const db=new DatabaseSync(":memory:");
  const {handle,queue}=preprints(db,message=>{throw Error(message);},()=>{});
  db.exec("UPDATE preprints SET state='off' WHERE id='example'");
  const base={as:"ava",member:{handle:"ava"},consent:true,op:"preprint_publish",number:0,body:manuscript};
  const {id}=handle(base);
  const get=number=>handle({op:"preprint_get",id,number});
  const claimJob=()=>queue({op:"preprint_claim"});
  const finish=(job,report)=>queue({op:"preprint_finish",lease:job.lease,report});
  const job=claimJob();
  assert.equal(job.policy,policy);
  assert.equal(finish(job,{notes:[]}).state,"queued");
  assert.throws(()=>finish(job,raw()));
  assert.equal(finish(claimJob(),raw()).state,"reviewed");
  assert.equal(validation(get(1)).green,true);
  handle({...base,id,number:1,body:{...manuscript,changes:"Revised"}});
  assert.equal(validation(get(2)).green,false);
  assert.equal(validation(get(1)).green,true);
  const next=claimJob();
  handle({...base,id,op:"preprint_withdraw",number:2});
  assert.throws(()=>finish(next,raw()));
  assert.equal(get(1).review,undefined);
  db.close();
});

test("recorded example keeps both real reviewers and replayable counts on each immutable version",()=>{
  const examples=require("../src/lib/preprint-example.json");
  assert.ok(examples.length>=3);
  for (const [index,paper] of examples.entries()) {
    const run=validation(paper);
    assert.equal(paper.version,index+1);
    assert.equal(paper.latest,examples.length);
    assert.equal(run.steps.length,10);
    assert.equal(run.steps[0].status,"pass");
    assert.equal(paper.review.reviews.length,2);
    assert.equal(reproduce(paper.manuscript.replay,inspectPreprint(paper.manuscript.abstract,paper.manuscript.text).rows).status,"pass");
    for (const review of paper.review.reviews) {
      for (const item of Object.values(review.checks)) {
        if (item.quote) assert.ok([paper.manuscript.abstract,paper.manuscript.text,paper.manuscript.replay].some(t=>t.includes(item.quote)));
      }
    }
    if (index===0) {
      assert.equal(run.green,false);
      assert.equal(run.steps.find(step=>step.name==="Strength of conclusions").status,"question");
    }
    assert.equal(run.green,index===3);
    console.log("Recorded review",paper.version,run.status,run.passed,run.excluded);
  }
});
