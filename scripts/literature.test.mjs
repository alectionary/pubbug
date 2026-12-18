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
