import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { visibleChecks, savedChecks, selectChecks, paperChecks, screened, outstanding } = require("@/lib/paper-checks");
const { reviewCalculations } = require("@/lib/domain/calculation-review");
const { sample } = JSON.parse(readFileSync("public/reports/percentages/results.json", "utf8"));

test("the abstract sample lists only passing calculations, including the limits on corrected papers", () => {
  for (const result of sample) {
    const row = savedChecks(result.doi);
    if (result.status !== "compatible") {
      assert.equal(row, undefined);
      continue;
    }
    assert.equal(row.source, "sample");
    assert.equal(row.digest, result.digest);
    assert.equal(row.pmid, result.pmid);
    assert.equal(row.matches[0].quote, result.excerpt);
    assert.equal(row.matches[0].reason, Number((100 * result.count / result.total).toFixed(4)) + "% from the counts");
    assert.ok(outstanding(row).includes("full"));
    assert.deepEqual(screened(row), []);
  }
  const corrected = savedChecks("PMID:38536810");
  assert.ok(corrected.notice);
  assert.equal(outstanding(corrected)[0], "notice");
});

test("saved passes can be replayed and a silent screen never counts as a calculation", () => {
  const aliases = new Set();
  for (const row of paperChecks) {
    for (const id of [row.doi, row.pmid, row.pmcid].filter(Boolean)) {
      assert.ok(!aliases.has(id));
      aliases.add(id);
    }
    assert.equal(row.abstract, undefined);
    assert.ok(outstanding(row).length);
    if (row.source === "sample") continue;
    if (!row.matches.length) assert.ok(outstanding(row).includes("numbers"));
    else assert.match(row.digest, /^[0-9a-f]{64}$/);
    if (!row.tables) {
      assert.equal(screened(row).length, 1);
      assert.ok(outstanding(row).includes("tables"));
    }
    for (const match of row.matches) {
      const [replay] = reviewCalculations(match.quote).calculationReview.matches;
      assert.equal(replay?.reason, match.reason, match.quote);
    }
  }
});

test("search accepts paper aliases, open tasks and titles and hides papers with findings", () => {
  const row = savedChecks("https://doi.org/10.1136/BMJ.D7894");
  assert.ok(row.matches.length > 3);
  assert.equal(savedChecks(row.pmcid), row);
  for (const query of [row.pmid, row.doi, row.pmcid, "prostate biopsy"]) {
    assert.ok(selectChecks(paperChecks, query, "groups").includes(row));
  }
  assert.ok(!selectChecks(paperChecks, row.pmid, "tables").length);
  assert.ok(!visibleChecks([{works: [{pmcid: row.pmcid}]}]).includes(row));
});
