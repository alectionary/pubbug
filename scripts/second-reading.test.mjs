import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { readings, sample, pilot, comparison, readingFor } = require("../src/lib/domain/second-reading.ts");
const { STATIC_CASES } = require("../src/lib/ledger.ts");
const { GET } = require("../src/app/api/second-reading/[id]/route.ts");

test("every current finding has one source-first reading, independently of the accuracy sample", () => {
  assert.deepEqual(readings.map(r => r.id).toSorted(), STATIC_CASES.map(c => c.caseId).toSorted());
  assert.equal(new Set(readings.map(r => r.id)).size, readings.length);
  for (const current of STATIC_CASES) {
    const task = readingFor(current);
    const entry = sample.sample.find(s => s.caseId === current.caseId);
    assert.equal(task.inSample, !!entry && entry.revision === (current.claimRevisionHash ?? null));
    assert.ok(task.question.endsWith("?") && task.place && task.source.startsWith("https://"), current.caseId);
    assert.equal(task.doi, current.doi);
    assert.equal(task.revision, current.claimRevisionHash || "original");
    const result = comparison(current, task.revision);
    assert.ok(result?.lead, current.caseId);
    assert.ok(!JSON.stringify(task).includes(result.lead), current.caseId);
    assert.equal(comparison(current, "different"), null);
    if (current.baseStatus === "retracted") assert.match(result.notice, /retracted/);
    if (current.corrected) assert.match(result.notice, /correction/);
  }
  assert.ok(readings.some(r => !r.inSample));
});

test("revisions and future findings stay open without carrying over the study prompt or its result", () => {
  const c = STATIC_CASES.find(row => row.caseId === pilot);
  const updated = {...c, claimRevisionHash:"a".repeat(64), location:"Table 4 · reported result is wrong"};
  for (const next of [updated, {...updated, caseId:"BSN-P-00000000"}, {...updated, origin:"community",caseId:"C-123",source:"https://example.test/answer"}]) {
    const task = readingFor(next);
    assert.equal(task.inSample, false);
    assert.equal(task.reviewed, false);
    assert.equal(task.place, "Table 4");
    assert.ok(!JSON.stringify(task).includes("wrong"));
    assert.notEqual(task.question, readingFor(c).question);
    assert.ok(!task.source.includes("example.test"));
    assert.equal(comparison(next, c.claimRevisionHash), null);
    assert.ok(comparison(next, task.revision));
  }
  for (const change of [{baseStatus:"withdrawn"}, {baseStatus:"overturned"}, {impactWithdrawn:true}]) {
    const inactive = {...c, ...change};
    const result = comparison(inactive, readingFor(inactive).revision);
    assert.equal(result.canAssess, false);
    assert.equal(result.target, "");
    assert.equal(result.title, inactive.paperTitle);
  }
});

test("comparison requires the exact reading and provides the revision notice", async () => {
  const task = readings.find(r => r.id === pilot);
  assert.ok(task.source.endsWith("#tbl2"));
  for (const rev of ["", "earlier", task.revision]) {
    const response = await GET(new Request("https://pubbug.org/api/second-reading/"+pilot+"?revision="+rev), {params:Promise.resolve({id:pilot})});
    assert.equal(response.headers.get("cache-control"), "no-store");
    if (rev !== task.revision) {
      assert.equal(response.status, 409);
      assert.equal(await response.json(), null);
    } else {
      assert.equal(response.status, 200);
      assert.match((await response.json()).revisionNote, /withdraw/);
    }
  }
});

for (const form of ["comment", "review"]) {
  test(form + " distinguishes manual and statistical tools from AI without inferring independence", () => {
    const { evidenceRecord } = require("../src/lib/domain/accountability.ts");
    const c = STATIC_CASES.find(row => row.caseId === pilot);
    const count = (agent, agentMeta) => {
      const row = {number:1, status:"published", handle:"reader", agentMeta};
      const scope = {caseId:pilot, claimRevisionHash:c.claimRevisionHash, agent};
      const e = evidenceRecord(c, {
        comments:form === "comment" ? [{...row,comment:{...scope,doi:c.doi,outcome:"Verify"}}] : [],
        reviews:form === "review" ? [{...row,...scope,finding:pilot,action:"Verify"}] : [],
      });
      assert.equal(e.matches,1);
      assert.equal(e.standing.independent,0);
      return [e.agentMatches, e.standing.agentReports];
    };
    for (const plain of ["manual","R","Excel","", "human"]) assert.deepEqual(count(plain),[0,0],form+" · "+plain);
    for (const label of ["Codex","Claude and GPT","AI: other model"]) assert.deepEqual(count(label),[1,1],form+" · "+label);
    assert.deepEqual(count("manual",{ownerHandle:"operator"}),[1,1]);
  });
}
