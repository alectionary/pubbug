import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { checkResults, sampleParagraph } = require("../src/lib/domain/home-check.ts");
const one = text => checkResults(text)[0];

test("Wei 2023 section 4.1 compares the three achievement tests without changing published values", () => {
  assert.equal(one(sampleParagraph).comparison.label,"F(1, 58) = 11.36");
  assert.equal(one(sampleParagraph).state,"flag");
  const rows = checkResults("F(1, 58) = 94.35, p < 0.001, F(1, 58) = 10.89, p < 0.001. F(1, 58) = 8.37, p < 0.001.");
  assert.deepEqual(rows.map(row=>row.state),["match","flag","flag"]);
  assert.deepEqual(rows.map(row=>row.comparison.label),["F(1, 58) = 94.35","F(1, 58) = 10.89","F(1, 58) = 8.37"]);
  assert.ok(rows.every(row=>row.comparison.reported==="p < 0.001" && !row.edit));
  assert.deepEqual(rows.map(row=>row.comparison.computed),["p ≈ 9.02e-14","p ≈ 0.00166","p ≈ 0.00536"]);
});

test("several results stay independent and edits preserve surrounding lines", () => {
  const text = "3 of 8 (37.5%)\n\n10 × 4 = 41\n8 − 3 = 5\nunknown\n1 / 3 = 0.33";
  const checks = checkResults(text);
  assert.deepEqual(checks.map(r=>r.state),["match","flag","match","match"]);
  assert.equal(checks[1].line,3);
  assert.equal(checks[1].edit.corrected,text.replace("41","40"));
  assert.equal(one("2.5 * 4 = 9").edit.corrected,"2.5 * 4 = 10");
  assert.equal(one("9 ÷ 3 = 2").edit.corrected,"9 ÷ 3 = 3");
  assert.equal(one("-2 + 4 = 2").state,"match");
});

test("confidence bounds, rounding and test tails", () => {
  for (const text of ["HR 1.21 (95% CI 1.10 to 1.50)", "RR = 2.0 [1.50, 2.10]", "t(28) = 2.45, p = .021", "F(1,28) = 6.00, p < .05", "z = 1.96, p = .050", "r(28) = .50, p < .05", "χ²(1) = 3.84, p = .05"]) assert.equal(one(text).state,"match",text);
  for (const text of ["z = 0.90, p < .01", "RR = 0.7 (95% CI 1.1–1.5)"]) assert.equal(one(text).state,"flag",text);
});

test("malformed or unsupported input never passes by default", () => {
  for (const text of ["", "3 / 0 = 0","3+5*4=20","1 + 2 = 3e4","OR 2 (95% CI 3–1)", "OR 2 (95% CI 1–3", "RR 2 [1,3)", "OR 2, 1,3", "t(0) = 3.2, p = .01","r(12) = 1.2, p < .05","t(10) = 1.1, p = 1.1", "3+2=5\n".repeat(13), "a".repeat(2001)]) {
    assert.equal(one(text).state,"empty",text);
    assert.equal(one(text).edit,undefined);
  }
});

test("a paragraph yields source-ordered checks and precise edits even with repeated text", () => {
  const text = "At week 8, 3 of 8 (75%) responded versus 3 of 8 (75%). The odds ratio (OR = 1.8, 95% CI 1.1–1.5) was reported alongside t(28) = 1.20, p = .004. The total was 24 + 18 = 42.";
  const rows = checkResults(text);
  assert.deepEqual(rows.map(row=>row.state),["flag","flag","flag","flag","match"]);
  for (const row of rows) assert.equal(text.slice(row.start,row.start+row.excerpt.length),row.excerpt);
  assert.equal(rows[1].edit.corrected,text.replace("75%).","37.5%)."));
  assert.equal(rows[3].excerpt,"t(28) = 1.20, p = .004");
});

test("qualifiers, line wrapping, grouped counts and partial equations", () => {
  const rows = checkResults("Approximately 3 of 8 (75%) responded, versus 125 of 1,000 (12.5%).\nAt follow-up, 3 of\n8 (75%) returned.");
  assert.deepEqual(rows.map(row=>row.state),["empty","match","flag"]);
  assert.equal(rows[0].edit,undefined);
  assert.ok(rows[2].edit.corrected.endsWith("3 of\n8 (37.5%) returned."));
  for (const text of ["In 2020, p = .03.", "2 + 3 * 4 = 20", "3 + 4 = 7 + 1", "t(28) = 1.20, p = 1e-4", "3.5 of 8 (75%)", "3 of 8 (75%) and ".repeat(13)]) assert.equal(one(text).state,"empty",text);
});

test("denominator first in a cohort sentence keeps the author's wording and spacing", () => {
  const text = "Of the 80 patients, 20 ( 30 % ) returned. Among 30 adults, 15 (50%) responded.";
  const rows = checkResults(text);
  assert.deepEqual(rows.map(row=>row.state),["flag","match"]);
  assert.equal(rows[0].edit.corrected,text.replace("30 %","25.0 %"));
});
