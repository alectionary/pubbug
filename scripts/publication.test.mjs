import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { require } from "./load-engine.mjs";

const { STATIC_CASES, unifiedCases } = require("../src/lib/ledger.ts");
const { pinReview } = require("../src/lib/pin-review.ts");

test("a challenge follows one claim revision and never a sibling DOI", () => {
  const siblings = STATIC_CASES.filter(c => c.doi.toLowerCase() === "10.1016/s1473-3099(20)30831-8");
  assert.equal(siblings.length, 2);
  const [a,b] = siblings;
  const comment = {doi:a.doi,location:a.location,outcome:"Challenge"};
  const scope = pinReview({...comment,caseId:a.caseId});
  assert.equal(scope.claimRevisionHash,a.claimRevisionHash);
  assert.equal(pinReview({...comment,...scope,claimRevisionHash:"a".repeat(64)}), null);
  const cases = unifiedCases({comments:[comment,{...comment,...scope},{...comment,...scope,claimRevisionHash:"expired"}].map((note,number)=>({number,comment:note})), reviews:[],queue:[]});
  assert.equal(cases.find(c=>c.caseId===a.caseId).challenges,1);
  assert.equal(cases.find(c=>c.caseId===b.caseId).challenges,0);
});

test("every Bunsen record has an immutable local proof bundle", () => {
  const records = STATIC_CASES.filter(c=>c.origin==="bunsen");
  assert.equal(new Set(records.map(c=>c.caseId)).size,records.length);
  for (const c of records) {
    const path = "/proof/"+c.caseId+"/"+c.claimRevisionHash+"/proof.zip";
    assert.equal(c.publication.archive,"https://pubbug.org"+path);
    assert.equal(createHash("sha256").update(readFileSync("public"+path)).digest("hex"),c.publication.sha256);
  }
});
