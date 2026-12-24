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

test("returning a draft pins the question and source and cannot choose a verdict", () => {
  const { parseMapDraft } = require("../src/lib/map-draft.ts");
  const { reviewReference } = require("../src/lib/research-map.ts");
  const [item] = mapCases(unifiedCases(), null);
  const c = unifiedCases().find(row=>row.slug===item.slug);
  for (const field of ["question","claimRevisionHash","source","location","doi","slug"]) {
    assert.notEqual(reviewReference({...c,[field]:"changed"}),item.reference);
  }
  const template = JSON.parse(agentBrief(item).split("\n\n").find(x=>x.startsWith('{"pubbug"')));
  assert.ok(parseMapDraft(JSON.stringify(template),item.reference).error);
  const draft = {...template,evidence:"Table 1, row A, 3 of 10",reasoning:"Three divided by ten is 30%. The denominator may exclude missing responses.",agent:"Example"};
  const response = "Check this.\n```json\n"+JSON.stringify(draft)+"\n```\nReview the original.";
  assert.deepEqual(parseMapDraft(response,item.reference).draft,{evidence:draft.evidence,reasoning:draft.reasoning,agent:"AI: Example"});
  assert.ok(parseMapDraft(response,"other").error);
  for (const change of [{action:"Verify"},{agent:"manual"},{agent:"AI: none"},{agent:"x".repeat(57)},{reasoning:"short"},{evidence:"x".repeat(501)},{evidence:[]},{agent:null}]) {
    assert.ok(parseMapDraft(JSON.stringify({...draft,...change}),item.reference).error);
  }
  for (const bad of ["bad","x".repeat(13000),"[]","null"]) assert.ok(parseMapDraft(bad,item.reference).error);
});
