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

  for (const ch of ["\u2212", "\u2013"]) {
    const existing = runStatCheck(`t(28) = ${ch}2.10, p = .45`);
    assert.equal(existing.length, 1, ch);
    assert.equal(existing[0].isDecisionError, true, ch);
    assert.equal(existing[0].severity, "CRITICAL", ch);
  }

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

test("scanner parses scientific notation across notations and test types", () => {
  for (const consistent of [
    "t(2) = 250.0, p = 1.6e-5",
    "t(2) = 250.0, p = 1.6E-5",
    "t(2) = 250.0, p = 1.6 × 10−5",
    "t(2) = 250.0, p = 1.6 × 10-5",
    "t(2) = 250.0, p = 1.6 × 10 -5",
    "t(2) = 250.0, p = 1.6 × 10^-5",
    "t(2) = 250.0, p = 1.6 × 10⁻⁵",
    "t(2) = 250.0, p = 1.6 × 10 ⁻⁵",
    "t(2) = 250.0, p < 10−4",
    "F(2, 10) = 45.0, p = 1.0 × 10⁻⁵",
    "r(2) = 0.99995, p = 5.0 × 10^-5",
    "chi2(2) = 20.00, p = 4.5e-5",
    "z = 4.00, p = 6.3 × 10−5",
  ]) {
    assert.equal(runStatCheck(consistent).length, 0, consistent);
  }

  for (const [inconsistent, expectedP] of [
    ["t(28) = 1.20, p = 3.2e-5", 3.2e-5],
    ["t(28) = 1.20, p = 3.2E-5", 3.2e-5],
    ["t(28) = 1.20, p = 3.2 × 10−5", 3.2e-5],
    ["t(28) = 1.20, p = 3.2 × 10-5", 3.2e-5],
    ["t(28) = 1.20, p = 3.2 × 10 -5", 3.2e-5],
    ["t(28) = 1.20, p = 3.2 × 10^-5", 3.2e-5],
    ["t(28) = 1.20, p = 3.2 × 10⁻⁵", 3.2e-5],
    ["t(28) = 1.20, p = 3.2 × 10 ⁻⁵", 3.2e-5],
    ["t(28) = 1.20, p < 10−5", 1e-5],
    ["t(28) = 1.20, p < 10 ⁻⁵", 1e-5],
    ["F(2, 10) = 1.0, p = 1.0 × 10⁻⁵", 1e-5],
    ["r(2) = 0.50, p = 5.0 × 10^-5", 5e-5],
    ["chi2(2) = 2.00, p = 4.5e-5", 4.5e-5],
    ["z = 1.00, p < 10−5", 1e-5],
  ]) {
    const findings = runStatCheck(inconsistent);
    assert.equal(findings.length, 1, inconsistent);
    assert.equal(findings[0].reportedP, expectedP, inconsistent);
    assert.equal(findings[0].isDecisionError, true, inconsistent);
    assert.equal(findings[0].severity, "CRITICAL", inconsistent);
  }
});

test("scientific notation tolerance follows mantissa precision and exponent", () => {
  assert.equal(runStatCheck("chi2(2) = 20.00, p = 4.5 × 10−5").length, 0);

  const tooHigh = runStatCheck("chi2(2) = 20.00, p = 7.0e-5");
  assert.equal(tooHigh.length, 1);
  assert.equal(tooHigh[0].reportedP, 7e-5);
  assert.equal(tooHigh[0].isDecisionError, false);
  assert.equal(tooHigh[0].severity, "HIGH");

  const multiDigitSup = runStatCheck("chi2(2) = 20.00, p = 4.5 × 10⁻¹²");
  assert.equal(multiDigitSup.length, 1);
  assert.equal(multiDigitSup[0].reportedP, 4.5e-12);
  assert.equal(multiDigitSup[0].isDecisionError, false);

  const boundMismatch = runStatCheck("t(2) = 250.0, p < 10−5");
  assert.equal(boundMismatch.length, 1);
  assert.equal(boundMismatch[0].reportedP, 1e-5);
  assert.equal(boundMismatch[0].isDecisionError, false);
});

test("leading-zero scientific notation never reads bare mantissa and ignores near misses", () => {
  for (const consistent of [
    "t(28) = 4.95, p = 0.32e-4",
    "t(28) = 4.95, p = 0.32 × 10−4",
    "t(28) = 4.95, p = 0.32 × 10⁻⁴",
    "t(28) = 4.95, p = 0.32 × 10 ⁻⁴",
    "t(28) = 4.95, p = 0.32 × 10^-4",
    "t(2) = 250.0, p = 0.16e-4",
    "t(2) = 250.0, p = 0.16 × 10−4",
  ]) {
    assert.equal(runStatCheck(consistent).length, 0, consistent);
  }

  const wrongLeadingZero = runStatCheck("t(28) = 1.20, p = 0.32e-4");
  assert.equal(wrongLeadingZero.length, 1);
  assert.equal(wrongLeadingZero[0].reportedP, 3.2e-5);
  assert.equal(wrongLeadingZero[0].isDecisionError, true);

  for (const nearMiss of [
    "n = 3 × 10",
    "t(28) = 1.20, n = 3 × 10",
    "t(28) = 1.20, p = 3 × 10",
    "t(28) = 1.20, p = 3 × 105",
    "t(28) = 4.95, p = 0.32e+4",
    "t(28) = 4.95, p = 0.32 × 10",
    "10−20",
    "t(28) = 1.20, range 10−20",
    "t(28) = 1.20, p = 10−20%",
    "t(28) = 1.20, p = 10−20.5",
    "t(28) = 1.20, p = 10 - 20",
  ]) {
    assert.equal(runStatCheck(nearMiss).length, 0, nearMiss);
  }
});

test("PDF minus variants combine cleanly with scientific notation p-values", () => {
  assert.equal(runStatCheck("t(28) = \u20124.95, p = 0.32 × 10−4").length, 0);
  const bad = runStatCheck("t(28) = \u20101.20, p = 3.2 × 10⁻⁵");
  assert.equal(bad.length, 1);
  assert.equal(bad[0].statistic, -1.2);
  assert.equal(bad[0].reportedP, 3.2e-5);
  assert.equal(bad[0].isDecisionError, true);
  assert.equal(bad[0].severity, "CRITICAL");
});

test("every workbook command is bound to the corresponding paper", () => {
  const replays = require("../data/workbook-replays.json");
  const checks = require("../data/checks.json");
  for (const [slug, doi] of Object.entries(replays)) {
    assert.match(slug, /^[a-z0-9-]+$/);
    assert.equal(checks.find(c => c.slug === slug)?.doi, doi);
  }
});
