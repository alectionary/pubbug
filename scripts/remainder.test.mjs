import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { checkRemainders } = require("@/lib/remainder");
const { inspect } = require("@/app/notebook/check");
const { before, after } = require("../data/benchmark-regressions.json").find(x => x.notice === "PMC13777352");

test("a correct percentage can accompany an incorrect remaining count", () => {
  const result = inspect([before],false);
  assert.equal(result.matches.length,1);
  assert.equal(result.flags.length,1);
  assert.equal(result.flags[0].label,"Remaining count");
  assert.match(result.flags[0].reason,/246 remain/);
  assert.ok(before.includes(result.flags[0].quote));
  assert.deepEqual(inspect([after],false).flags,[]);
  assert.equal(checkRemainders("Of 20 patients, 10 left. The remaining 11 of 20 completed follow-up.").length,1);
});

test("do not infer a partition across populations, additional exclusions or approximations", () => {
  for (const text of [
    before.replace("244 of 259","244 of 2590"),
    before.replace("244 of 259","244 of 260"),
    before.replace("244 of 259","244 of 259.5"),
    before.replace("alone","alone and two others were excluded"),
    before.replace("alone","alone and 2 others left"),
    before.replace("alone","alone in a subgroup"),
    before.replace("13","about 13"),
    before.replace("The remaining","A further two withdrew. The remaining"),
    before.replace("The remaining","In another cohort, the remaining"),
    before.replace("244 of 259","244 of 259 women"),
    before.replace("Of 259","In a subset of 259"),
  ]) assert.deepEqual(checkRemainders(text),[],text);
});
