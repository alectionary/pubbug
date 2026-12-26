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
