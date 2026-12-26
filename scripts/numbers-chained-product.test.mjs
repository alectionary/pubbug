import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { checkNumbers, scanNumbers } = tsReq("../src/lib/forensics/numbers.ts");

test("checkNumbers parses 3+ factor chained products without slicing to the final two factors", () => {
  // Kang (2022) Appendix A p. 334: 4-factor factorial simulation design
  const exact4 =
    "which produced 3 × 3 × 2 × 3 = 54 simulation conditions across the factorial grid.";
  assert.equal(
    scanNumbers(exact4).length,
    0,
    `Exact 4-factor product must not false-flag, got ${JSON.stringify(scanNumbers(exact4))}`,
  );
  const exact4Checks = checkNumbers(exact4);
  assert.equal(exact4Checks.length, 1);
  assert.equal(exact4Checks[0]?.mismatch, false);
  assert.equal(exact4Checks[0]?.result, "54");

  // Wrong 4-factor product MUST be caught
  const wrong4 = "which produced 3 × 3 × 2 × 3 = 48 simulation conditions.";
  const wrong4Flags = scanNumbers(wrong4);
  assert.equal(wrong4Flags.length, 1);
  assert.equal(wrong4Flags[0]?.result, "54");
  assert.equal(wrong4Flags[0]?.proof.reported, "48");

  // 3-factor product uses product3 method (exact and wrong)
  const exact3 = "A 3 × 4 × 5 = 60 design was used.";
  assert.equal(scanNumbers(exact3).length, 0);
  assert.equal(checkNumbers(exact3)[0]?.proof.method, "product3");

  const wrong3 = "A 3 × 4 × 5 = 50 design was used.";
  const wrong3Flags = scanNumbers(wrong3);
  assert.equal(wrong3Flags.length, 1);
  assert.equal(wrong3Flags[0]?.result, "60");

  // Standard 2-factor products continue working
  assert.equal(scanNumbers("Total cells: 7 × 8 = 56.").length, 0);
  assert.equal(scanNumbers("Total cells: 7 × 8 = 54.").length, 1);
});
