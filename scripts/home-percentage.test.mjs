import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { checkPercentage, sampleResult } = require("../src/lib/domain/home-percentage.ts");

test("homepage checks the reported precision and edits only the printed percentage", () => {
  const example = checkPercentage(sampleResult).calculation;
  assert.equal(example.corrected, "3 of 8 (37.5%) responded.");
  assert.equal(checkPercentage(example.corrected).calculation.mismatch, false);
  assert.equal(checkPercentage("Only 1 out of 3 (33%)").calculation.mismatch, false);
  assert.equal(checkPercentage("Only 1 out of 3 (33.0%)").calculation.mismatch, true);
  assert.equal(checkPercentage("20% earlier. 7/20 ( 15 % ) responded in 2015.").calculation.corrected,"20% earlier. 7/20 ( 35.0 % ) responded in 2015.");
  for (const text of ["0 of 3 (20%)","1 of 9999999 (30%)","9999998 of 9999999 (80%)","1 of 3 (45.22%)"]) {
    const {corrected} = checkPercentage(text).calculation;
    assert.equal(checkPercentage(corrected).calculation.mismatch, false);
  }
});

test("incomplete, invalid and ambiguous results never get a match or a suggested edit", () => {
  for (const text of ["","3 of","4 of 3 (35%)","3 of 0 (20%)","2 of 8 (120%)","3.5 of 8 (62.5%)","-1/4 (25%)","1/2 (50%) and 3 of 4 (75%)","x".repeat(2001) + sampleResult]) {
    assert.equal(checkPercentage(text).calculation, undefined);
  }
});

test("the homepage withholds proposed corrections for a bound or possible truncation", () => {
  for (const text of ["More than 9 out of 10 (94%)", "Fewer than 3 of 10 (25%)", "Approximately 9/10 (94%)", "38 of 53 (71.6%)"]) {
    assert.equal(checkPercentage(text).calculation, undefined, text);
  }
  assert.equal(checkPercentage("9 out of 10 (94%)").calculation.mismatch, true);
});
