import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import specs from "../data/replays.json" with {type:"json"};
import {roles} from "../store/rules.mjs";
const port=process.env.PUBBUG_TEST_PORT || "3989";
const child=spawn(process.execPath,["store/store.mjs"],{env:{...process.env,PUBBUG_PORT:port,PUBBUG_DB:":memory:",PUBBUG_STORE_KEY:"test-store",PUBBUG_WORKER_KEY:"test-worker",PUBBUG_AUTO:"1"},stdio:"inherit"});
async function send(data,worker=false,status=200,key=worker?"test-worker":"test-store"){
  const res=await fetch("http://127.0.0.1:"+port+(worker?"/review-worker":"/"),{method:"POST",headers:{authorization:"Bearer "+key},body:JSON.stringify(data)});
  const answer=await res.json();
  assert.equal(res.status,status,JSON.stringify(answer));
  return answer;
}
async function account(handle){
  const ip=handle;
  const {token}=await send({op:"register",ip,handle,password:"local-test-only"});
  return (op,params={})=>send({op,as:handle,token,ip,...params});
}
const {caseId,claimRevisionHash,doi,location,excerpt,evidenceUrl,body:text,answers,sha256}=specs.figure7a;
const body={comment:{caseId,claimRevisionHash,doi,location,excerpt,evidenceUrl,body:text,kind:"data",outcome:"Verify",agent:""}};
const report={answers,sha256,reviews:roles.map((role,i)=>({role,model:i===1?"gpt-5.6-terra":"gpt-5.6-luna",verdict:"support",reason:["supported","alternative","scoped"][i]}))};
const claim=()=>send({op:"claim"},true);
const finish=(job,status=200)=>send({op:"finish",number:job.number,lease:job.lease,report},true,status);
try{
  for(let i=0;i<60;i++){
    try {await fetch("http://127.0.0.1:"+port+"/health"); break;}catch{await new Promise(r=>setTimeout(r,80));}
  }
  await send({op:"claim"},true,403,"test-store");
  const user=await account("contributor");
  const submit=(aiReview,numeric=true)=>user("submit",{consent:true,aiReview,numeric,body});
  const first=await submit(false);
  assert.deepEqual(await claim(),{});
  const published=async()=> (await send({op:"public"})).entries;
  assert.equal((await published()).length,1);
  assert.equal((await published())[0].reviewLabel,"Open · Unverified");
  await user("withdraw",first);
  assert.equal((await published()).length,0);
  await submit(true);
  const stale=await claim();
  await user("withdraw",{number:stale.number});
  await finish(stale,409);
  const manual=await submit(true,false);
  assert.equal((await finish(await claim())).state,"human");
  assert.equal((await published())[0].reviewLabel,"Open · Unverified");
  await user("withdraw",manual);
  await user("profile",{orcid:"0000-0002-1825-0097"});
  const {number}=await user("submitAnonymous",{consent:true,aiReview:true,numeric:true,body});
  assert.equal((await published()).length,1);
  assert.equal((await published())[0].reviewLabel,"Open · Unverified");
  const live=await claim();
  assert.deepEqual(Object.keys(live).toSorted(),["body","lease","number"]);
  assert.deepEqual(await claim(),{});
  assert.equal((await finish(live)).state,"auto");
  await finish(live,409);
  assert.equal((await published())[0].reviewLabel,"AI reviewed");
  assert.equal((await user("me")).entries[0].votes,0);
  const {caseId:case2,claimRevisionHash:revision2,doi:d2,location:l2,excerpt:e2,evidenceUrl:u2,body:t2,answers:a2,sha256:s2}=specs.figure1g;
  const body2={comment:{caseId:case2,claimRevisionHash:revision2,doi:d2,location:l2,excerpt:e2,evidenceUrl:u2,body:t2,kind:"data",outcome:"Verify",agent:""}};
  const report2={answers:a2,sha256:s2,reviews:roles.map((role,i)=>({role,model:i===1?"gpt-5.6-terra":"gpt-5.6-luna",verdict:"support",reason:["supported","alternative","scoped"][i]}))};
  const altAuthor=await account("alt-author");
  const {number:orderNum}=await altAuthor("submit",{consent:true,aiReview:true,numeric:true,body:body2});
  const live2=await claim();
  assert.equal((await send({op:"finish",number:live2.number,lease:live2.lease,report:report2},true)).state,"auto");
  assert.equal((await published()).find((e)=>e.number===orderNum).reviewLabel,"AI reviewed");
  const supportFirst=await account("support-first");
  const dissentSecond=await account("dissent-second");
  await supportFirst("qualify",{confidentiality:true,scope:true});
  await dissentSecond("qualify",{confidentiality:true,scope:true});
  await supportFirst("decide",{number:orderNum,basis:"Reproduced XPS table values",independent:true,reproduced:true,reason:"supported"});
  await dissentSecond("decide",{number:orderNum,basis:"Disagree with peak shift fit",independent:true,reproduced:false,reason:"math"});
  const afterOrderDissent=(await published()).find((e)=>e.number===orderNum);
  assert.equal(afterOrderDissent.reviewLabel,"Open · Unverified");
  assert.equal(afterOrderDissent.moderation.state,"human");
  const thirdRepro=await account("third-repro");
  await thirdRepro("qualify",{confidentiality:true,scope:true});
  await thirdRepro("decide",{number:orderNum,basis:"Also reproduced XPS table values",independent:true,reproduced:true,reason:"supported"});
  assert.equal((await published()).find((e)=>e.number===orderNum).reviewLabel,"Open · Unverified");
  const fourthSupport=await account("fourth-support");
  await fourthSupport("qualify",{confidentiality:true,scope:true});
  await fourthSupport("decide",{number:orderNum,basis:"Confirmed XPS table values",independent:true,reproduced:false,reason:"supported"});
  assert.equal((await published()).find((e)=>e.number===orderNum).reviewLabel,"Independently reproduced by humans");
  const beforeVotes=await send({op:"participation"});
  for(const name of ["one","two","three","four"]){
    const vote=await account(name);
    assert.deepEqual(await vote("desk"),{termsRequired:true});
    await vote("qualify",{confidentiality:true,scope:true});
    const counters=await send({op:"participation"});
    assert.equal(counters.enrolled-counters.reviewers, beforeVotes.enrolled-beforeVotes.reviewers+1);
    const item=(await vote("desk")).work.find((w)=>w.number===number);
    assert.equal(item.number,number);
    assert.ok(!item.moderation && !item.handle && !item.reviewLabel);
    await vote("decide",{number,basis:"Compared source sheet rows 2–52",independent:true,reproduced:true,reason:name==="one"?"math":"supported"});
    if(name==="one") assert.equal((await published()).find((e)=>e.number===number).reviewLabel,"Open · Unverified");
    if(name==="three") assert.equal((await published()).find((e)=>e.number===number).reviewLabel,"Open · Unverified");
  }
  assert.equal((await published()).find((e)=>e.number===number).reviewLabel,"Independently reproduced by humans");
  assert.equal((await send({op:"participation"})).reviewers,beforeVotes.reviewers+4);
  assert.equal((await send({op:"moderation"})).enabled,false);
  const data=await send({op:"public"});
  const anonEntry=data.entries.find((e)=>e.number===number);
  assert.equal(anonEntry.handle,"");
  assert.deepEqual(data.profiles,[]);
  assert.equal((await user("me")).entries[0].anonymous,true);
  const next=await account("another");
  assert.deepEqual(await next("rate",{number,value:-1}),{score:-1,value:-1});
  assert.equal((await published()).find((e)=>e.number===number).score,-1);
  assert.equal((await next("ballot")).choices[number],-1);
  assert.equal((await next("rate",{number,value:-1})).score,-1);
  assert.equal((await next("rate",{number,value:1})).score,1);
  assert.equal((await next("rate",{number,value:0})).score,0);
  assert.deepEqual((await next("ballot")).choices,{});
  assert.equal((await user("me")).entries[0].votes,4);
  await next("submit",{consent:true,aiReview:true,numeric:true,body});
  assert.equal((await finish(await claim())).state,"human");
  console.log("Immediate visibility, AI upgrade, dissent, withdrawal, peer promotion, handover passed");
}finally{child.kill();}
