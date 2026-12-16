import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { inspect } = require("@/app/notebook/check");

test("private review keeps matches separate and reports PDF coverage", () => {
  const result = inspect(["2 of 8 (25.0%)", "", "3 of 8 (75.0%)"], true);
  assert.deepEqual(result.flags.map(f => f.where), ["Page 3"]);
  assert.deepEqual(result.matches.map(f => f.where), ["Page 1"]);
  assert.match(result.coverage, /No text on pages 2/);
});

test("author gets line numbers and test context without counting context as a flag", () => {
  const result = inspect(["Bonferroni correction\nt(28) = 1.20, p = .004.\nM = 3.43, n = 12."], false);
  assert.deepEqual(result.flags.map(f => f.where), ["Line 2", "Line 3"]);
  assert.equal(result.context[0].kind, "multiple_comparison");
});
