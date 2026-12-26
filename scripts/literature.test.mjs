import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { require } from "./load-engine.mjs";
const {parseLiterature} = require("../src/lib/domain/literature.ts");

test("literature scanner binds evidence to an exact citation and paginates without double counting", () => {
  execFileSync("python3",["-B","scripts/literature_test.py"]);
});

test("stale, invalid or cross-case discovery results stay off the case", () => {
  const c={caseId:"case-a",doi:"10.1000/A",claimRevisionHash:"v2"};
  const snapshot={provider:"OpenAlex",caseId:c.caseId,doi:"10.1000/a",revision:"v2",total:2,indexed:1,checked:1,pending:0,partial:true,updated:"2026-12-18T12:30:00+00:00",candidates:0,examples:[{kind:"citation",work:"W1",pmc:"",title:"A paper",year:2026}]};
  assert.deepEqual(parseLiterature(c,snapshot),snapshot);
  for (const patch of [{caseId:"case-b"},{doi:"10.1000/b"},{revision:"v1"},{pending:1},{examples:[{...snapshot.examples[0],work:"invalid"}]}]) {
    assert.equal(parseLiterature(c,{...snapshot,...patch}),null);
  }
});

test("later-paper suggestions prefer specific results and skip known, duplicate and background citations",()=>{
  const {nextInvestigations} = require("../src/lib/domain/literature.ts");
  const c={works:[{pmcid:"PMC1111"}],pmcid:"PMC2222"};
  const examples=["PMC1111","PMC2222","PMC3333","","PMC4444","PMC4444"].map((pmc,i)=>({
    pmc,kind:i===2?"citation":i===5?"result_candidate":"paper_candidate"
  }));
  const picks=nextInvestigations([{c,scan:{examples}}],[c]);
  assert.deepEqual(picks.map(x=>x.row),[examples[5]]);
});

test("the public citation files resolve independently of the private store address", async t => {
  const { literatureIndex } = require("../src/lib/domain/literature.ts");
  const original = process.env;
  process.env = { ...original, PUBBUG_LIVE: "1", PUBBUG_STORE_URL: "http://127.0.0.1:3978/", PUBBUG_STORE_KEY: "test" };
  delete process.env.PUBBUG_LITERATURE_URL;
  t.after(() => { process.env = original; });
  const calls = [];
  t.mock.method(globalThis, "fetch", async url => {
    calls.push(String(url));
    return Response.json([]);
  });
  await literatureIndex([]);
  await literatureIndex([], "monitoring");
  assert.deepEqual(calls, [
    "https://store.pubbug.org/literature/index.json",
    "https://store.pubbug.org/literature/monitoring.json",
  ]);
});
