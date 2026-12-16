import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";
const { calculate } = require("../src/lib/proof.ts");
const { runStatCheck } = require("../src/lib/forensics/statcheck.ts");

test("scanner normalizes PDF and XML minus signs without altering words or ranges", () => {
  for (const ch of ["\u2012", "\u2010", "\u2011", "\ufe63", "\uff0d"]) {
    const t28 = runStatCheck(`t(28) = ${ch}2.10, p = .45`);
    assert.equal(t28.length, 1, ch);
    assert.equal(t28[0].statistic, -2.1, ch);
    assert.equal(t28[0].isDecisionError, true, ch);
    assert.equal(t28[0].severity, "CRITICAL", ch);
    assert.equal(runStatCheck(`t(28) = ${ch}2.10, p = .045`).length, 0, ch);

    const t2 = runStatCheck(`t(2) = ${ch}4.90, p = .45`);
    assert.equal(t2.length, 1, ch);
    assert.equal(t2[0].statistic, -4.9, ch);
    assert.equal(t2[0].isDecisionError, true, ch);
    assert.equal(runStatCheck(`t(2) = ${ch}4.90, p = .039`).length, 0, ch);
  }

  const rNeg = runStatCheck("r(2) = \u2010.96, p = .45");
  assert.equal(rNeg.length, 1);
  assert.equal(rNeg[0].statistic, -0.96);
  assert.equal(rNeg[0].isDecisionError, true);
  assert.equal(runStatCheck("r(2) = \u2010.96, p = .04").length, 0);

  const zNeg = runStatCheck("z = \u20113.00, p = .45");
  assert.equal(zNeg.length, 1);
  assert.equal(zNeg[0].statistic, -3);
  assert.equal(zNeg[0].isDecisionError, true);
  assert.equal(runStatCheck("z = \u20113.00, p = .003").length, 0);

  // Existing minus sign (U+2212) and en dash (U+2013) keep current behavior.
  for (const ch of ["\u2212", "\u2013"]) {
    const existing = runStatCheck(`t(28) = ${ch}2.10, p = .45`);
    assert.equal(existing.length, 1, ch);
    assert.equal(existing[0].isDecisionError, true, ch);
    assert.equal(existing[0].severity, "CRITICAL", ch);
  }

  // Near misses: hyphenated words, ranges, and em dash keep current behavior.
  assert.equal(runStatCheck("chi\u2010square(1) = 0.50, p = .001").length, 0);
  assert.equal(runStatCheck("chi\u2011square(1) = 0.50, p = .001").length, 0);
  assert.equal(runStatCheck("chi-square(1) = 0.50, p = .001").length, 1);
  assert.equal(runStatCheck("two\u2010tailed t(28) = 2.10, p = .045").length, 0);
  assert.equal(runStatCheck("t(28) = 1\u20132.10, p = .45").length, 0);
  assert.equal(runStatCheck("t(10\u201328) = 2.10, p = .45").length, 0);
  assert.equal(runStatCheck("t(28) = 1\u20122.10, p = .45").length, 0);
  assert.equal(runStatCheck("Ages 18\u201365: t(28) = 2.10, p = .45").length, 1);
  assert.equal(runStatCheck("t(28) = \u20142.10, p = .45").length, 0);
});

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
