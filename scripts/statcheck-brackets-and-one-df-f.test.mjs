import assert from "node:assert/strict";
import { runStatCheck } from "../src/lib/forensics/statcheck.ts";

let passed = 0;

function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test("detects bracketed APA F-test decision error (F(2, 18) = [19.92], p > 0.05)", () => {
  const txt =
    "The one-way ANOVA showed no significant difference between groups, F(2, 18) = [19.92], p > 0.05.";
  const findings = runStatCheck(txt);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].testType, "F");
  assert.equal(findings[0].severity, "CRITICAL");
  assert.equal(findings[0].isDecisionError, true);
});

test("detects bracketed APA t-test inconsistency (t(24) = [4.10], p = 0.25)", () => {
  const txt = "Mean scores differed, t(24) = [4.10], p = 0.25.";
  const findings = runStatCheck(txt);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].testType, "t");
  assert.equal(findings[0].severity, "CRITICAL");
});

test("suppresses APA t-test when context explicitly states one tail / one-tail test", () => {
  const txt =
    "Using a one tail t-test, group A was lower than group B, t(10) = -2.05, p < 0.05, and likewise t(10) = -1.88, p < 0.05.";
  const findings = runStatCheck(txt);
  assert.equal(findings.length, 0);
});

test("suppresses APA t-test when Tukey/emmeans multiplicity adjustment raises p above unadjusted two-tailed p", () => {
  const txt =
    "Pairwise emmeans contrasts with Tukey adjustment gave t(36) = 2.15, p = 0.14.";
  const findings = runStatCheck(txt);
  assert.equal(findings.length, 0);
});

test("still flags APA t-test when reported p is strictly smaller than unadjusted p even with post-hoc cue", () => {
  const txt =
    "Pairwise post-hoc contrast gave t(36) = 0.90, p = 0.01.";
  const findings = runStatCheck(txt);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, "CRITICAL");
});

test("detects one-df F-test violating universal chi-squared asymptotic lower bound (F = 1.99, df = 4, p < 0.05)", () => {
  const txt =
    "There was no significant effect of temperature (one-way ANOVA: F = 1.99, df = 4, p < 0.05).";
  const findings = runStatCheck(txt);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].testType, "F");
  assert.equal(findings[0].df1, 4);
  assert.equal(findings[0].severity, "CRITICAL");
  assert.equal(findings[0].isDecisionError, true);
});

test("does not flag valid one-df F-test where finite df2 can achieve reported p (F = 3.50, df = 4, p < 0.05)", () => {
  const txt = "ANOVA revealed a significant effect (F = 3.50, df = 4, p < 0.05).";
  const findings = runStatCheck(txt);
  assert.equal(findings.length, 0);
});

test("does not flag one-df PERMANOVA pseudo-F test", () => {
  const txt = "PERMANOVA using Bray-Curtis dissimilarity gave F = 1.99, df = 4, p < 0.05.";
  const findings = runStatCheck(txt);
  assert.equal(findings.length, 0);
});

console.log(`\nAll ${passed} statcheck bracket/one-df-F/t-guard tests passed.`);
