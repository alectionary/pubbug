import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { checkResults, examples } = require("../src/lib/domain/home-check.ts");
const one = text => checkResults(text)[0];

test("all examples reproduce a discrepancy and only arithmetic offers an edit", () => {
  for (const [label,text] of examples) {
    const result = one(text);
    assert.equal(result.state,"flag",label);
    if (["p-value","Confidence interval"].includes(label)) assert.equal(result.edit,undefined);
    else assert.equal(one(result.edit.corrected).state,"match");
  }
});

test("several results stay independent and edits preserve surrounding lines", () => {
  const text = "3 of 8 (37.5%)\n\n10 × 4 = 41\n8 − 3 = 5\nunknown\n1 / 3 = 0.33";
  const checks = checkResults(text);
  assert.deepEqual(checks.map(r=>r.state),["match","flag","match","empty","match"]);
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
