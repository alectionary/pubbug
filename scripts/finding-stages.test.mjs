import test from "node:test";
import assert from "node:assert/strict";
import {require} from "./load-engine.mjs";

const {findingVisual} = require("../src/lib/domain/finding-visual.ts");
const {traceScene} = require("../src/lib/domain/trace-scene.ts");
const {traceFor} = require("../src/lib/trace-index.ts");
const {unifiedCases} = require("../src/lib/ledger.ts");
const {filmFor} = require("../src/lib/domain/films.ts");
const {worksheet} = require("../src/lib/domain/worksheet.ts");
const cases = unifiedCases(null);

test("walkthroughs use the article revision and exclude withdrawn and community reports",()=>{
  const pairs = require("../data/finding-comparisons.json");
  const openings = require("../data/article-openings.json");
  for (const [id,pair] of Object.entries(pairs)) {
    const c = cases.find(item=>item.caseId===id);
    assert.ok(c,id);
    assert.equal(openings[id].revision,pair.revision,id);
    assert.deepEqual(findingVisual(c)?.pair,pair,id);
    assert.ok(!traceFor(c) && !filmFor(c),id);
    for(const text of Object.values(pair)) assert.ok(text.trim(),id);
    for(const change of [{origin:"community"},{baseStatus:"withdrawn"},{baseStatus:"overturned"},{claimRevisionHash:"updated"}])
      assert.equal(findingVisual({...c,...change}),null,id);
  }
});

test("worksheets keep reported inequalities, intervals, proportions and bounds distinct",()=>{
  const sheets = new Map();
  for (const c of cases.filter(item=>item.pbId && item.proof && !filmFor(item))) {
    const sheet = worksheet(c.pbId,c.proof);
    assert.ok(sheet,c.pbId);
    assert.doesNotMatch(sheet.computed,/NaN|undefined|Infinity/);
    assert.equal(sheet.rows.length,c.proof.inputs.length);
    sheets.set(c.pbId,sheet);
  }
  assert.equal(sheets.get("PB-002").printed,"< 0.001");
  assert.match(sheets.get("PB-008").computed,/^≤ /);
  assert.equal(sheets.get("PB-010").unit,"%");
  assert.equal(sheets.get("PB-011").unit,"");
  assert.equal(sheets.get("PB-012").computed,"0.88 to 1.53");
  assert.equal(sheets.get("PB-018").computed,"100");
  assert.equal(sheets.get("PB-019").unit,"");
  assert.equal(sheets.get("PB-021").comparison,"Range for one table");
});

test("trace comparison uses the same tolerance after a one-row shift and drops the unmatched end",()=>{
  const scene=traceScene({start:3,pairs:["B/C"],values:{B:["1","1","2"],C:["3","3","5.01"]},scale:"2",offset:"1",limit:"0.01"});
  assert.equal(scene.same,"3 of 3");
  assert.equal(scene.shift,"1 of 2");
  for (const c of cases) {
    const trace=traceFor(c);
    if(!trace) continue;
    const plot=traceScene(trace);
    assert.doesNotMatch(plot.source+plot.target,/NaN|Infinity/);
  }
});
