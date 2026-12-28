import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { require } from "./load-engine.mjs";
import { preprints } from "../store/preprints.mjs";
const {inspectPreprint,preprintSource}=require("../src/lib/preprint.ts");

test("green requires recognized calculations with no flags or unresolved results",()=>{
  assert.equal(inspectPreprint("","Nothing measured.").status,"No calculations recognized");
  assert.equal(inspectPreprint("","3 of 8 (37.5%) and 1 of 0 (25%)").status,"Incomplete");
  assert.equal(inspectPreprint("3 of 8 (75%)","3 of 8 (37.5%)").status,"Review needed");
  assert.equal(inspectPreprint("","3 of 8 (37.5%)\n".repeat(25)).passed,25);
  assert.equal(preprintSource("https://arxiv.org/abs/2401.12345v2").pdf,"https://arxiv.org/pdf/2401.12345v2");
  assert.equal(preprintSource("https://www.biorxiv.org/content/10.1101/2022.01.01.123456v2").identifier,"10.1101/2022.01.01.123456");
  assert.equal(preprintSource("https://other.invalid/arxiv.org/abs/2401.12345v2"),undefined);
});

test("versions are immutable, owner controlled, independently reviewed and withdrawn together",()=>{
  const db=new DatabaseSync(":memory:");
  const {handle,queue}=preprints(db,message=>{throw Error(message);},()=>{});
  const get=(id,number)=>handle({op:"preprint_get",id,number});
  const example=queue({op:"preprint_claim"});
  assert.equal(inspectPreprint("",get("example",1).manuscript.text).flags,1);
  assert.equal(inspectPreprint("",get("example",2).manuscript.text).passed,3);
  assert.equal(queue({op:"preprint_finish",lease:example.lease,report:{notes:[{quote:"absent quotation",question:"Really present?"}]}}).state,"queued");
  queue({op:"preprint_finish",lease:queue({op:"preprint_claim"}).lease,report:{notes:[]}});
  const body={text:"Count one",abstract:"Summary.",ai:true};
  const action={op:"preprint_publish",body,consent:true,as:"ada",member:{handle:"ada"},number:0};
  const {id}=handle(action);
  assert.deepEqual(handle({...action,body:{...body,original:{engine:"redeployed"}}}),{id,version:1});
  assert.throws(()=>handle({...action,consent:false}));
  const next={...action,id,number:1,body:{...body,text:"Corrected",ai:false}};
  assert.throws(()=>handle({...next,member:{handle:"bob"},as:"bob"}));
  handle(next);
  assert.deepEqual(handle(next),{id,version:2});
  assert.throws(()=>handle({...next,body:{...next.body,text:"A different change"}}));
  assert.equal(get(id,1).manuscript.text,"Count one");
  assert.equal(get(id,0).manuscript.text,"Corrected");
  const {lease}=queue({op:"preprint_claim"});
  queue({op:"preprint_finish",lease,report:{notes:[{quote:"Count one",question:"How was it counted?"}]}});
  assert.equal(get(id,1).state,"reviewed");
  assert.equal(get(id,2).state,"off");
  assert.throws(()=>queue({op:"preprint_finish",lease,report:{notes:[]}}));
  handle({...next,op:"preprint_withdraw",number:2});
  assert.ok(get(id,1).withdrawn);
  assert.equal(get(id,2).manuscript,undefined);
  db.close();
});


test("publication receipts bind the submitting account, content, AI choice and PDF",()=>{
  const db=new DatabaseSync(":memory:");
  const open=()=>preprints(db,message=>{throw Error(message);},()=>{}).handle;
  const post=(body,as="eva")=>open()({op:"preprint_publish",body,consent:true,as,member:{handle:as},number:0});
  const body={text:"Count one",abstract:"Summary.",ai:false};
  const first=post(body);
  assert.deepEqual(post(body),first);
  assert.notEqual(post(body,"ian").id,first.id);
  assert.notEqual(post({...body,ai:true}).id,first.id);
  assert.notEqual(post({...body,pdf:"YWJj"}).id,first.id);
  open()({op:"preprint_withdraw",id:first.id,member:{handle:"eva"},as:"eva",consent:true,number:1});
  assert.notEqual(post(body).id,first.id);
});

test("correcting the fictional example preserves the abstract used for an earlier AI review",()=>{
  const db=new DatabaseSync(":memory:");
  const {handle}=preprints(db,message=>{throw Error(message);},()=>{});
  const old={title:"How a revised count changes a reported percentage",abstract:"Original sample description.",text:"Unchanged counts."};
  db.prepare("UPDATE preprints SET manuscript=?,review=? WHERE id='example' AND version=2").run(JSON.stringify(old),JSON.stringify({notes:[]}));
  const paper=handle({op:"preprint_get",id:"example",number:2});
  assert.equal(paper.review.originalAbstract,old.abstract);
  assert.match(paper.manuscript.abstract,/counts stay the same/);
  assert.equal(paper.manuscript.text,old.text);
});
