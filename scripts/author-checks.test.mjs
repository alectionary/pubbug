import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { changes } = require("@/app/author-review/results");
const { inspectLocalSources } = require("@/app/author-review/connection");
const { trial } = require("@/app/author-review/quick");

const inspect = text => inspectLocalSources([{ name: "study.txt", text, coverage: "Text" }]);

test("a mixed manuscript retains both the exact match and the reason a test was inconclusive", () => {
  const result = inspect(trial);
  assert.deepEqual(result.flags.map(f => f.quote), ["3 of 8 (75.0%)"]);
  assert.deepEqual(result.matches.map(f => f.quote), ["2 of 8 (25.0%)"]);
  assert.equal(result.inconclusive, 1);
  assert.equal(result.unresolved[0].where, "Line 4");
  assert.match(result.unresolved[0].reason, /different test/);
  const fixed = inspect(trial.replace("75.0%", "37.5%"));
  assert.equal(fixed.flags.length, 0);
  assert.equal(fixed.matches.length, 2);
  assert.equal(fixed.inconclusive, 1);
  const missing = changes(result.flags, inspect("No results reported.").flags);
  assert.equal(missing.missing, 1);
  assert.deepEqual(missing.absent, result.flags);
});

test("revision matching tolerates changed line numbers and counts duplicate flags once each", () => {
  const item = { fileIndex: 0, label: "Percentage", where: "Line 2", quote: "3 of 8 (75%)", reason: "37.5%" };
  const diff = changes([item, item], [{...item, where: "Line 5"}, {...item, fileIndex: 1}]);
  assert.deepEqual(diff, {added: [false, true], fresh: 1, missing: 1, repeated: 1, absent: [item]});
});
