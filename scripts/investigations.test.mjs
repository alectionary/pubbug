import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { newReviewCoverage, subscription } = require("../src/lib/domain/investigations.ts");
const c = {caseId:"case",slug:"slug",claimRevisionHash:"v1",handle:"author",doi:"doi",canonicalPath:"/cases/slug"};
const now = 1000000000;
const review = {finding:"slug",caseId:"case",claimRevisionHash:"v1",handle:"reader",created:now,status:"published",action:"Challenge"};
const coverage = (reviews,comments=[]) => newReviewCoverage([c],{reviews,comments},now);

test("count new named reviewers by case and current revision, keeping human review distinct",()=>{
  assert.deepEqual(coverage([review,{...review,handle:"second"}]),{first:1,reviewed:0});
  assert.deepEqual(coverage([{...review,reviewLabel:"Human reviewed"}]),{first:1,reviewed:1});
  assert.equal(coverage([{...review,created:1},review]).first,0);
  assert.equal(coverage([{...review,created:1,claimRevisionHash:"v0"},review]).first,1);
  assert.equal(coverage([{...review,anonymous:true},{...review,handle:"author"},{...review,status:"pending"}]).first,0);
  const note = {handle:"reader",created:now,status:"published",comment:{doi:"doi",caseId:"case",claimRevisionHash:"v1",outcome:"Verify"}};
  assert.equal(coverage([], [note]).first,1);
  assert.equal(coverage([], [{...note,comment:{...note.comment,authorDeclared:true}}]).first,0);
  assert.equal(coverage([review],[{...note,created:1,comment:{...note.comment,outcome:"Unsure"}}]).first,0);
});
test("subscriptions detect changed evidence and review activity",()=>{
  for (const change of [{response:"reply"},{claimRevisionHash:"v2"},{challenges:1},{commentCount:1},{status:"withdrawn"}])
    assert.notEqual(subscription(c).version,subscription({...c,...change}).version);
});

test("films match the published revision and disappear when the evidence changes",()=>{
  const { filmFor } = require("../src/lib/domain/films.ts");
  const { unifiedCases } = require("../src/lib/ledger.ts");
  const cases = unifiedCases(null);
  const films = require("../data/films.json");
  const fs = require("node:fs");
  for (const [id,film] of Object.entries(films)) {
    const study = cases.find(item=>item.caseId===id);
    assert.deepEqual(filmFor(study),film);
    for (const change of [{origin:"community"},{status:"withdrawn"},{status:"disputed"},{corrected:true},{claimRevisionHash:"updated"}])
      assert.equal(filmFor({...study,...change}),undefined);
    for (const ext of ["mp4","jpg","vtt"])
      assert.ok(fs.statSync("public/films/"+film.slug+"/comparison."+ext).size>0);
  }
});

test("a reported match is separate from moderation and independent human checks",()=>{
  const { reviewStanding } = require("../src/lib/domain/result-check.ts");
  const check = { ...review, action:"Verify" };
  const confirmed = { ...check, reviewLabel:"Independently reproduced by humans" };
  assert.equal(reviewStanding(c,null),null);
  const result = reviewStanding(c,{reviews:[check,{...check,reviewLabel:"AI reviewed",agentMeta:{}},
    {...check,reviewLabel:"Human reviewed"},{...confirmed,claimRevisionHash:"v0"},
    {...confirmed,status:"pending"},{...confirmed,action:"Challenge"}],comments:[]});
  assert.deepEqual(result,{human:2,automated:1,independent:0,agentReports:1,agentMatches:1});
  assert.equal(reviewStanding(c,{reviews:[confirmed],comments:[]}).independent,1);
});

test("copied findings preserve scope, source, revision and withdrawal",()=>{
  const { resultNote } = require("../src/lib/domain/result-check.ts");
  const item = {...c,source:"https://example.org",canonicalUrl:"https://pubbug.org/cases/test",journalEvents:[{kind:"Claim updated",revision:"v1",date:"2026-10-12"}]};
  const copy = status=>resultNote({...item,baseStatus:status},"Observation","Limit",status,"2026-12-18");
  for (const token of ["Observation","Limit",item.source,item.canonicalUrl,"v1","2026-10-12"]) assert.ok(copy("open").includes(token));
  assert.doesNotMatch(copy("withdrawn"),/Observation/);
});

test("neither a citation nor a status label promotes match reports to independent proof",()=>{
  const { buildForCitationSentence } = require("../src/lib/domain/paper-record.ts");
  const { STATUS_LABELS } = require("../src/lib/ledger.ts");
  for (const n of [1,2,10]) {
    const cases=Array.from({length:n},()=>({status:"reproduced"}));
    const text=buildForCitationSentence({cases,asOfDate:"2026-12-18",notices:[],recomputed:[],liveNoticesChecked:true});
    assert.doesNotMatch(text,/independently reproduced/i);
    assert.match(text,new RegExp(n+" with reported matches"));
    assert.equal(STATUS_LABELS.reproduced,"Match reported");
  }
});
