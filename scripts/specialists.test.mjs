import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { investigate } = require("@/lib/specialists");
const { example } = require("@/app/author-review/example");

function check(text) {
  const { findings } = investigate([{ name: "paper", text }]);
  for (const f of findings) assert.ok(f.evidence.length && text.includes(f.evidence));
  return findings;
}

test("the public tutoring example permits a tie even though observed rates differ", () => {
  const { findings } = investigate(example.files);
  assert.equal(findings.length, 1);
  assert.match(findings[0].detail, /observed 14 percentage points/);
  assert.match(findings[0].detail, /bounds 0 to 16.6667/);
  assert.match(findings[0].detail, /84 events/);
});

test("attrition bounds respect unequal losses and reject impossible or subgroup counts", () => {
  const text = "We randomized 200 patients 1:1. Treatment: 65/80. Control: 40/90.";
  assert.match(check(text)[0].detail, /bounds 15 to 45/);
  for (const variation of ["201 patients", "160 patients", "200 patients in unequal groups", "200 patients in a subgroup"]) {
    assert.deepEqual(check(text.replace("200 patients", variation)), []);
  }
  assert.deepEqual(check(text.replace("65/80", "85/80")), []);
  assert.deepEqual(check(text.replace("65/80", "65/100").replace("40/90", "40/100")), []);
  assert.deepEqual(check(text.replace("Treatment:", "For the subgroup, Treatment:")), []);
});

test("risk ratios use reciprocal symmetry, nearest confidence limit and null inclusion", () => {
  const text = "A cohort study. Adjusted risk ratio was 2.0 (95% CI 1.25–4).";
  assert.match(check(text)[0].detail, /3.414.*1.809/);
  const inverse = text.replace("2.0", "0.5").replace("1.25–4", "0.25–0.8");
  assert.match(check(inverse)[0].detail, /3.414.*1.809/);
  assert.match(check(inverse.replace("0.8", "1.1"))[0].detail, /already includes 1/);
  for (const other of ["odds ratio", "rate ratio", "hazard ratio"]) {
    assert.deepEqual(check(text.replace("risk ratio", other)), []);
  }
  assert.deepEqual(check(text.replace("1.25", "2.5")), []);
  assert.deepEqual(check(text.replace("cohort study", "randomised trial")), []);
});

test("multiple testing states the independence assumption and an alternative", () => {
  const text = "We performed 20 unadjusted tests at alpha = 0.05.";
  for (const level of ["0.05", "5%", ".05"]) {
    const [f] = check(text.replace("0.05", level));
    assert.match(f.detail, /independent.*64.15%/);
    assert.match(f.action, /0.0025/);
  }
  assert.deepEqual(check(text.replace("unadjusted", "adjusted")), []);
  assert.deepEqual(check(text.replace("20", "1")), []);
});

test("train and test overlap requires an explicit common pool", () => {
  const text = "Among 120 unique patients, 100 were in the training set and 30 in the test set.";
  assert.match(check(text)[0].detail, /10 patients/);
  assert.deepEqual(check(text.replace("120", "130")), []);
  assert.deepEqual(check(text.replace("120", "90")), []);
  assert.deepEqual(check(text.replace("patients", "images")), []);
});

test("study-specific questions require explicit affirmative methods, not mentions", () => {
  for (const text of [
    "We treated all ratings from each participant as independent.",
    "We standardized all features using the full dataset before splitting it.",
    "We classified patients who started therapy during follow-up as treated from baseline.",
  ]) {
    assert.equal(check(text)[0].kind, "question");
    assert.deepEqual(check("It would be wrong if " + text.toLowerCase()), []);
    assert.deepEqual(check(text.replace("We ", "We never ")), []);
    assert.deepEqual(check("References\n" + text), []);
    assert.equal(check(text + " " + text).length, 1);
  }
});

test("survey bounds stay with invitees and require valid item counts", () => {
  const text = "Of 500 people invited to the survey, 200 responded and 160 answered yes.";
  assert.match(check(text)[0].detail, /80%.*32% to 92%/);
  assert.deepEqual(check(text.replace("160", "201")), []);
  assert.deepEqual(check(text.replace("500", "200")), []);
  assert.deepEqual(check(text.replace("160", "160 of 180")), []);
});

test("positive predictive value transports the printed sensitivity and specificity", () => {
  const text = "Sensitivity was 90% and specificity was 95% at a prevalence of 1%.";
  assert.match(check(text)[0].detail, /90 true and 495 false.*15.38%/);
  assert.deepEqual(check(text.replace("95%", "105%")), []);
  assert.deepEqual(check(text.replace("90%", "0%").replace("95%", "100%")), []);
});

test("economic contrasts reconstruct the untreated trajectory from labelled groups", () => {
  const table = "Group,Before,After\nControl,25%,35%\nTreated,40%,47%";
  const [result] = check("Difference in differences\n" + table);
  assert.equal(result.evidence, table);
  assert.match(result.detail, /50% instead of 47%.*-3 percentage points/);
  const numbers = "| Group | Pre | Post |\n| --- | --- | --- |\n| Intervention | -2 | 4 |\n| Comparison | -1 | 1 |";
  assert.match(check(numbers)[0].detail, /4 outcome units/);
  for (const bad of [table.replace("40%", "40"), table.replace("Control", "Treated"), table.replace("Before", "After"), table + "\nOther,20%,30%", table.replace("47%", "104%")]) {
    assert.deepEqual(check(bad), []);
  }
});

test("common-effect pooling uses inverse variance and recomputes when a study leaves", () => {
  const table = "Study\tMean difference\tSE\nAlpha\t2\t1\nBeta\t-3\t2\nGamma\t1\t1";
  const [result] = check(table);
  assert.equal(result.evidence, table);
  assert.match(result.detail, /estimate of 1 .*from 0.2 to 1.5/);
  for (const bad of [table.replace("SE", "SD"), table.replace("Gamma", "Alpha"), table.replace("Beta", "Overall"), table.replace("-3\t2", "-3\t0"), table.replace("Mean difference", "Odds ratio"), table + "\nDelta\t4\tNA"]) {
    assert.deepEqual(check(bad), []);
  }
});

test("independent simulation counts give Wilson uncertainty even at a boundary", () => {
  const text = "Of 100 independent Monte Carlo simulations, 0 failed.";
  assert.match(check(text)[0].detail, /0% to 3.699%/);
  assert.match(check(text.replace("0 failed", "100 failed"))[0].detail, /96.3% to 100%/);
  assert.deepEqual(check(text.replace("independent", "correlated")), []);
  assert.deepEqual(check(text.replace("0 failed", "101 failed")), []);
  assert.deepEqual(check(text.replace("failed.", "failed to reject the null.")), []);
});
