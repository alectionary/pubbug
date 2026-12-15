import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";
const { calculate } = require("../src/lib/proof.ts");
const { runStatCheck } = require("../src/lib/forensics/statcheck.ts");

test("strict inequalities allow small valid probabilities on either side", () => {
  for (const [method, inputs, operator, reported] of [
    ["z", [6], "<", ".00000001"],
    ["z", [6], ">", ".000000001"],
    ["fisher2x2", [0, 20, 20, 20], "<", ".00000001"],
    ["ppv", [0.5, 0.5, 0.5], ">", ".49999999"],
    ["ratio", [0.1, 1], "<", ".1"],
  ]) {
    const run = calculate({ method, inputs, operator, reported });
    assert.equal(run.mismatch, method === "ratio", method + operator);
  }
  assert.ok(calculate({method:"z",inputs:[3],operator:"<",reported:".00001"}).mismatch);
});

test("scanner respects strict bounds and rounded significance", () => {
  assert.equal(runStatCheck("z = 6.00, p < .00000001").length, 0);
  assert.equal(runStatCheck("z = 6.00, p > .000000001").length, 0);
  assert.equal(runStatCheck("z = 1.00, p < .05")[0].isDecisionError, true);
  assert.equal(runStatCheck("z = 4.00, p = .05")[0].isDecisionError, false);
});

test("every workbook command is bound to the corresponding paper", () => {
  const replays = require("../data/workbook-replays.json");
  const checks = require("../data/checks.json");
  for (const [slug, doi] of Object.entries(replays)) {
    assert.match(slug, /^[a-z0-9-]+$/);
    assert.equal(checks.find(c => c.slug === slug)?.doi, doi);
  }
});
