import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const {researchTools}=require("../src/lib/research-tools.ts");
const {researchCheck}=require("../src/lib/research-check.ts");
const {referral}=require("../src/lib/participation.ts");
const {STATIC_CASES}=require("../src/lib/ledger.ts");
const {traceFor}=require("../src/lib/trace-index.ts");
const {compareRows}=require("../src/lib/traces.ts");
test("public workbook controls and revision binding",()=>{
  const ready=STATIC_CASES.filter(c=>traceFor(c));
  for(const prefix of ["watson","nam-2019","feng-2024","han-2023-nitrate","he-2021"]) assert.ok(ready.some(c=>traceFor(c).slug.startsWith(prefix)),prefix);
  for(const c of ready){
    const t=traceFor(c);
    assert.equal(traceFor({...c,claimRevisionHash:"changed"}),undefined);
    for(const pair of t.pairs){
      assert.ok(compareRows(t,pair,0).every(r=>r.matches),t.slug);
      assert.ok(compareRows(t,pair,1).some(r=>!r.matches),t.slug);
    }
  }
  console.log(ready.length,"verified trace cases");
});
test("referrer classification excludes lookalikes",()=>{
  for(const [host,expected] of [["google.ie","google"],["www.google.co.uk","google"],["t.co","x"],["x.com","x"],["google.com.example.org",undefined],["bunsen.science.test",undefined]]) assert.equal(referral("https://"+host+"/"),expected);
});
function run(key){
  const tool=researchTools.find(t=>t.slug.startsWith(key));
  return researchCheck(tool.slug,tool.example).join("\n");
}
test("examples and invalid inputs",()=>{
  assert.match(run("duplicate"),/2 × x .*5\).*residual 0/);
  assert.match(run("machine"),/Line /);
  assert.match(run("statistical"),/Recalculated/);
  assert.match(run("clinical"),/12 weeks → 6 weeks/);
  assert.match(run("kaplan"),/95%/);
  assert.match(run("meta"),/Without row 3/);
  assert.throws(()=>researchCheck("kaplan-meier-calculator","0,100,8\n1,93,0"));
  assert.throws(()=>researchCheck("meta-analysis-calculator","1,0\n2,1"));
  assert.throws(()=>researchCheck("duplicate-spectrum-checker","1,\n2,3"));
});
