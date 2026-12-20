import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { STATIC_CASES } = require("../src/lib/ledger.ts");
const { blindJob } = require("../src/lib/moderation-desk.ts");

test("moderators see the exact source for every ledger case without account metadata", () => {
  for (const c of STATIC_CASES) {
    for (const finding of [c.caseId, c.pbId].filter(Boolean)) {
      const row = { finding, number: 99999, caseId:c.caseId, claimRevisionHash:c.claimRevisionHash, created:123, agentMeta:{ownerHandle:"hidden"}, handle:"hidden" };
      const job = blindJob(row);
      assert.equal(job.original?.doi, c.doi, finding);
      assert.ok(job.original?.source, finding);
      assert.ok(!("created" in job || "handle" in job || "agentMeta" in job));
      assert.equal(blindJob({...row,claimRevisionHash:"retired"}).original,undefined);
    }
  }
  assert.equal(blindJob({finding:"missing"}).original,undefined);
});
