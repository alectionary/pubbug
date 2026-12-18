import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { publicSource, statements, identifiers } = require("../src/lib/domain/audit-desk.ts");

test("public imports are restricted to post IDs and GitHub readmes",()=>{
  assert.equal(publicSource("https://x.com/person/status/123456?s=2").kind,"post");
  assert.equal(publicSource("https://github.com/org/repo").url,"https://api.github.com/repos/org/repo/readme");
  for (const link of ["https://github.com/../repo","https://x.com.evil/a/status/123456","https://localhost","https://github.com/o/r/private","https://x.com/a/status/123456/../foo"]) assert.equal(publicSource(link),null);
});

test("split repeated statements without splitting decimal values or DOI suffixes",()=>{
  const text="1. Difference 1.25 in 10.1000/a.b. Check PMID: 123456.\n• Check PMID: 123456.";
  assert.deepEqual(statements(text),["Difference 1.25 in 10.1000/a.b.","Check PMID: 123456."]);
  assert.deepEqual(identifiers(text),["10.1000/a.b","pmid:123456"]);
});

test("the public replay packet preserves the selected rows, misses and controls",async()=>{
  const {GET}=require("../src/app/investigations/blacklight.json/route.ts");
  const packet=await GET().json();
  assert.deepEqual(packet.checks.map(r=>r.entry),[1,251,500]);
  assert.match(packet.checks[0].result,/59,733 of 59,744/);
  assert.ok(packet.checks.every(r=>r.shiftedMatches===0 && r.source.startsWith("https://") && r.details.length>=3));
});

test("reject non-public import destinations before fetching",async()=>{
  const {GET}=require("../src/app/api/audit-source/route.ts");
  const response=await GET(new Request("https://pubbug.org/api/audit-source?url=https://localhost"));
  assert.equal(response.status,400);
});

test("withdrawn interpretations can coexist with an open case",()=>{
  const {revisionBreakdown}=require("../src/lib/domain/audit-desk.ts");
  const {resolutionCounts}=require("../src/lib/ledger.ts");
  const cases=["We withdraw the inference. We also withdraw the cause.","We also withdraw the claim.","The journal may withdraw it."].map(revisionNote=>({revised:true,baseStatus:"open",revisionNote}));
  assert.deepEqual(revisionBreakdown(cases).explicit,cases.slice(0,2));
  assert.equal(resolutionCounts(cases).withdrawn,0);
});
