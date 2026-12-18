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

test("the introductory question stays pinned to its published numbers and revision",()=>{
  const { patientQuestion } = require("../src/lib/domain/first-check.ts");
  const { unifiedCases } = require("../src/lib/ledger.ts");
  const cases = unifiedCases(null);
  const study = cases.find(item=>item.pbId==="PB-003");
  assert.equal(patientQuestion(cases)?.path,"/cases/PB-003");
  assert.ok(patientQuestion([{...study,status:"reproduced"}]));
  for (const change of [{origin:"community"},{status:"withdrawn"},{corrected:true},{claimRevisionHash:"updated"},{proof:{...study.proof,inputs:[53]}}])
    assert.equal(patientQuestion([{...study,...change}]),null);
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
