import assert from "node:assert/strict";
import test from "node:test";
import { runLogicChecks } from "../src/lib/forensics/logic-checks.ts";

test("duplicate_numeric_row suppresses periodic factorial/simulation column subheaders while keeping real copy-pasted data rows", () => {
  // Wang (2017) Chapter 4 Tables 17-20: n_L1 = 50, 150, 400 repeated across n_L2 = 10, 30, 60
  const simulationTables = [
    "Table 17 Parameter Bias in Conditions with 10 Factor Indicators",
    "50\t150\t400\t50\t150\t400\t50\t150\t400",
    "a1\t0.13\t0.04\t0.01\t0.04\t0.01\t0.00\t0.02\t0.01\t0.00",
    "",
    "Table 20 Results for Standard Error Bias in Conditions with 20 Factor Indicators",
    "𝜃\t50\t150\t400\t50\t150\t400\t50\t150\t400",
    "b1\t0.09\t0.00\t0.00\t0.20\t0.22\t0.13\t0.22\t0.17\t0.25",
  ].join("\n");

  const simFindings = runLogicChecks(simulationTables).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(
    simFindings.length,
    0,
    `Periodic integer grid subheader must not false-flag duplicate_numeric_row, got ${JSON.stringify(simFindings)}`,
  );

  // Real copy-pasted empirical decimal row MUST still be flagged
  const realDuplicate = [
    "Group A\t0.48\t0.46\t0.42\t0.14\t0.07\t0.04",
    "Group B\t0.48\t0.46\t0.42\t0.14\t0.07\t0.04",
  ].join("\n");

  const dupFindings = runLogicChecks(realDuplicate).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(
    dupFindings.length,
    1,
    "True duplicated empirical decimal rows must still be flagged by duplicate_numeric_row",
  );
});

test("duplicate_numeric_row suppresses embedded R/lavaan model syntax while keeping real starred table duplicates", () => {
  // Chambers (2022) Appendix C: lavaan ordered-threshold population simulation syntax
  const lavaanCode = [
    '"sp16 | (-1.387)*t1 + (-\t"cp24 | (-1.883)*t1 + (-1.1)*t2 + (-0.483)*t3 +',
    '.68)*t2 + (-0.05)*t3 +\t"cp26 | (-1.883)*t1 + (-1.1)*t2 + (-0.483)*t3 +',
    '"sp18 | (-1.387)*t1 + (-\t"cp27 | (-1.883)*t1 + (-1.1)*t2 + (-0.483)*t3 +',
    '.68)*t2 + (-0.05)*t3 +\t"cp29 | (-1.883)*t1 + (-1.1)*t2 + (-0.483)*t3 +',
    "tp1 | (-1.79)*t1\t+ (-.985)*t2\t+ (-0.54)*t3 +\t(0.49)*t4",
    "tp2 | (-1.79)*t1\t+ (-.985)*t2\t+ (-0.54)*t3 +\t(0.49)*t4",
    "f1 =~ 0.70*x1 + 0.65*x2 + 0.80*x3 + 0.75*x4",
    "f2 =~ 0.70*x1 + 0.65*x2 + 0.80*x3 + 0.75*x4",
  ].join("\n");

  const codeFindings = runLogicChecks(lavaanCode).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(
    codeFindings.length,
    0,
    `Embedded lavaan/R syntax must not false-flag duplicate_numeric_row, got ${JSON.stringify(codeFindings)}`,
  );

  // Real copy-pasted empirical row with significance stars (including `)*\tText` cell boundary) MUST still be flagged
  const starredDuplicate = [
    "Factor A\t12.48 (0.12)*\t14.46 (0.09)**\t16.42 (0.11)\t18.14 (0.04)*\tHigh",
    "Factor B\t12.48 (0.12)*\t14.46 (0.09)**\t16.42 (0.11)\t18.14 (0.04)*\tHigh",
  ].join("\n");
  const starredFindings = runLogicChecks(starredDuplicate).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(
    starredFindings.length,
    1,
    "True duplicated empirical rows with significance stars must still be flagged",
  );
});
