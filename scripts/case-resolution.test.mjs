import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { assessIndependence, classifyModelFamily } = require("../src/lib/domain/recompute.ts");
const { normalizeAgentPrincipal, isIndependentPair } = require("../src/lib/domain/agent-mesh.ts");
const report = {account:"alice", agent:"Claude", action:"report"};
const verify = {account:"bob",agent:"GPT-5", action:"verify"};

test("unknown provenance never establishes independent verification", () => {
  for (const agent of ["", "none", " ", "unknown"]) {
    assert.equal(classifyModelFamily(agent),"unknown");
    assert.equal(assessIndependence([report,{...verify,agent}]).status,"same_model_repeat");
  }
  for(const account of ["", " anonymous ", "ALICE", "@Alice"]) {
    assert.equal(assessIndependence([report,{...verify,account}]).status,"single_reader");
    const a=normalizeAgentPrincipal({account:"alice",model:"Claude"});
    const b=normalizeAgentPrincipal({account,model:"GPT-5"});
    assert.equal(isIndependentPair(a,b),false);
  }
  assert.equal(assessIndependence([{...report,account:""},verify]).status,"single_reader");
  assert.equal(assessIndependence([{...report,agent:""},verify]).status,"same_model_repeat");
  assert.equal(assessIndependence([report,verify,verify]).matched_by.length,1);
  assert.equal(assessIndependence([report,{...verify,agent:"manual"}]).status,"human_verified");
});

const { caseResolution } = require("../src/lib/domain/case-resolution.ts");
const { unifiedCases, resolutionCounts } = require("../src/lib/ledger.ts");
const original = unifiedCases().find(c => c.pbId === "PB-007");
const scope = {doi:original.doi, caseId:original.caseId, claimRevisionHash:original.claimRevisionHash};
const comment = (number, fields) => ({number, created:number*1000, status:"published", handle:"reader", comment:{...scope,body:"Evidence",...fields}});

test("a challenge leaves the decision, independent evidence and history intact", () => {
  const snapshot = {queue:[],reviews:[],comments:[
    comment(1,{outcome:"Verify", agent:"manual"}),
    comment(2,{outcome:"Challenge"}),
    comment(3,{contribution:"explanation"}),
    comment(4,{replyTo:3, contribution:"against", excerpt:"Table 2"}),
    comment(5,{contribution:"depends", evidenceUrl:"https://example.org/study"}),
    comment(6,{outcome:"Challenge",claimRevisionHash:"retired"}),
    {...comment(7,{authorDeclared:true}), anonymous:true},
  ]};
  const cases = unifiedCases(snapshot);
  const c = {...cases.find(row => row.caseId === original.caseId), handle:"alice", agent:"Claude", baseStatus:"corrected"};
  const result = caseResolution(c,snapshot,cases);
  assert.equal(result.resolution,"corrected");
  assert.equal(result.consensus,"disputed");
  assert.equal(result.independence.status,"human_verified");
  assert.equal(result.evidence.challenges,1);
  assert.equal(result.evidence.reproductions,1);
  assert.equal(result.explanations[0].evidence[0].stance,"against");
  assert.equal(result.graph.downstream[0].standing,"proposed");
  assert.ok(result.graph.edges.some(edge => edge.reasons.includes("Same paper or companion work")));
  assert.equal(result.events.some(e => e.id === "record:6"),false);
  assert.equal(result.events.find(e => e.id === "record:7").actor,null);
  assert.equal(resolutionCounts([c]).corrected,1);
});

test("outages cannot imply an empty review history", () => {
  const result = caseResolution(original,null,[original]);
  assert.equal(result.independence,null);
  assert.equal(result.consensus,"unavailable");
  assert.equal(result.evidence.challenges,null);
});

test("revised claims start a fresh mission and retain earlier evidence only in history", () => {
  const { seedMissionsFromCases } = require("../src/lib/domain/agent-mesh.ts");
  const old = {...original,claimRevisionHash:"retired"};
  const current = {...original,claimRevisionHash:"current",history:["retired"]};
  const data = {queue:[],reviews:[],comments:[comment(8,{claimRevisionHash:"retired",outcome:"Challenge"})]};
  const [before] = seedMissionsFromCases([old],data);
  const [after] = seedMissionsFromCases([current],data);
  assert.notEqual(before.mission_id,after.mission_id);
  const result = caseResolution(current,data,[current]);
  assert.equal(result.events.find(e => e.id === "record:8").revision,"retired");
  assert.notEqual(result.consensus,"disputed");
  for (const label of ["metadata", "Claude and GPT-5", "Google Sheets"]) assert.equal(classifyModelFamily(label),"unknown");
});
