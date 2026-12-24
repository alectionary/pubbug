import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { statConsequence, scanReading } = require("../src/lib/domain/scan-reading.ts");
const { reviewLine } = require("../src/lib/domain/result-check.ts");
const { runStatCheck } = require("../src/lib/forensics/statcheck.ts");

test("A printed p-value discrepancy need not reverse a decision",()=>{
  assert.match(statConsequence(runStatCheck("F(1, 58) = 11.36, p < 0.001")[0]),/Both values are below/);
  assert.match(statConsequence(runStatCheck("F(1, 58) = 0.12, p < 0.001")[0]),/crosses/);
  assert.match(scanReading({detector:"clinical_rct_2x2"}),/denominator/);
});

test("An agent match alone shows no human endorsement",()=>{
  const text = reviewLine({agentReports:1,independent:0,human:0,automated:0});
  assert.match(text,/1 agent report · 0 reports reviewed by humans · 0 independent human reproductions/);
  assert.match(reviewLine(null),/unavailable/);
});
