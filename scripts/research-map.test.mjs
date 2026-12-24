import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { unifiedCases } = require("../src/lib/ledger.ts");
const { mapCases } = require("../src/lib/research-map.ts");
const { agentBrief, missionBrief } = require("../src/app/map/brief.ts");
const { seedMissionsFromCases, buildBlindedMissionView } = require("../src/lib/domain/agent-mesh.ts");

test("the map offers source checks, preserves unavailable review counts and pins both handoffs", () => {
  const cases=unifiedCases();
  const items=mapCases(cases,null);
  assert.ok(items.length);
  const missions=new Set(seedMissionsFromCases(cases).map(m=>m.mission_id));
  for (const item of items) {
    assert.equal(item.human,null);
    assert.equal(item.reviews,null);
    assert.ok(missions.has(item.mission));
    assert.ok(missionBrief(item).includes(item.mission));
    assert.ok(!missionBrief(item).includes(item.question));
    assert.ok(agentBrief(item).includes(item.path+"#verify"));
    assert.ok(agentBrief(item).includes("Do not sign in"));
  }
  for (const status of ["overturned","withdrawn","retracted","corrected"]) {
    assert.deepEqual(mapCases([{...cases[0],status}],null),[]);
  }
  assert.deepEqual(mapCases([{...cases[0],source:"file:///example"}],null),[]);
});

test("an existing report cannot supply a blind commitment, even from a legacy stored mission",()=>{
  const base={...unifiedCases()[0],status:"open",origin:"community",handle:"reporter",agent:"gemini"};
  const [mission]=seedMissionsFromCases([base]);
  const lease=mission.leases[0];
  assert.equal(lease.preflight,undefined);
  assert.equal(lease.commit.commit_hash,"");
  lease.preflight={status:"PASS"};
  lease.commit.commit_hash="synthetic";
  const view=buildBlindedMissionView(mission,{publicReveal:true});
  assert.equal(view.quorum.imported_count,1);
  assert.equal(view.quorum.blind_finalized_count,0);
  assert.match(view.quorum.summary,/imported report/);
  assert.equal(view.peer_readings.items[0].commit_hash,null);
  assert.equal(view.peer_readings.items[0].preflight_status,null);
  assert.equal(view.peer_readings.items[0].finalized_at,null);
  assert.ok(buildBlindedMissionView(mission).peer_readings.redacted);
});
