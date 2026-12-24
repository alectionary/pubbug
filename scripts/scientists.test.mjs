import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { resultNote } = require("../src/lib/domain/result-check.ts");
const { caseReading } = require("../src/lib/domain/case-reading.ts");
const { findUnifiedCase, STATIC_CASES } = require("../src/lib/ledger.ts");
const {
  revisionLabel,
  journalLabel,
  sourceLinks,
  interpretation,
} = require("../src/lib/domain/finding-context.ts");
const { nextStep, compareResults } = require("../src/lib/domain/reliance.ts");
const { hasAuthorReply, evidenceRecord } = require("../src/lib/domain/accountability.ts");

test("a journal correction, a narrower claim and a withdrawn finding have distinct notices", () => {
  const pooled = findUnifiedCase("PB-021");
  const original = findUnifiedCase("PB-001");
  assert.equal(journalLabel(original), "Journal correction");
  assert.equal(revisionLabel(original), "");
  assert.match(revisionLabel(pooled), /Part of our claim withdrawn/);
  assert.equal(journalLabel(pooled), "");
  assert.match(interpretation(pooled).check, /weights/);
  assert.equal(revisionLabel({ ...pooled, impactWithdrawn: true }), "Interpretation withdrawn");
  assert.equal(revisionLabel({ ...pooled, baseStatus: "withdrawn" }), "Finding withdrawn");
  assert.equal(interpretation({ ...pooled, baseStatus: "withdrawn" }), null);
  assert.equal(caseReading({ ...pooled, impactWithdrawn: true }).title, pooled.paperTitle);
  assert.equal(caseReading({ ...pooled, baseStatus: "withdrawn" }).articleId, undefined);
  assert.equal(
    journalLabel({ ...pooled, baseStatus: "withdrawn", sourceStatus: "corrected" }),
    "Journal correction",
  );
});

test("interpretations stay on the reviewed version and preserve the limits of each result", () => {
  for (const item of STATIC_CASES) {
    const fair = interpretation(item);
    if (!fair) continue;
    assert.ok(fair.alternative && fair.check && fair.stands, item.slug);
    assert.notEqual(fair.alternative, fair.stands, item.slug);
  }
  const wang = findUnifiedCase("BSN-P-9360AE52");
  assert.match(interpretation(wang).alternative, /minus sign/);
  assert.doesNotMatch(interpretation({ ...wang, claimRevisionHash: "changed" }).alternative, /minus sign/);
  assert.doesNotMatch(interpretation({ ...wang, impactWithdrawn: true }).alternative, /minus sign/);
  assert.match(interpretation(findUnifiedCase("PB-001")).check, /420,000/);
});

test("only an author reply published on this version appears beside the finding", () => {
  const item = findUnifiedCase("PB-021");
  const reply = {
    number: 2000,
    created: 1,
    status: "published",
    comment: {
      doi: item.doi,
      caseId: item.caseId,
      claimRevisionHash: item.claimRevisionHash,
      kind: "author-response",
      body: "Check the weights.",
    },
  };
  const data = { reviews: [], comments: [reply] };
  assert.equal(hasAuthorReply(item, data), true);
  assert.equal(evidenceRecord(item, data).authorResponses[0].number, 2000);
  assert.equal(hasAuthorReply({ ...item, claimRevisionHash: "new" }, data), false);
  assert.equal(hasAuthorReply(item, { ...data, comments: [{ ...reply, status: "pending" }] }), false);
  assert.equal(hasAuthorReply(item, null), false);
});

test("the local comparison reports changes without inferring significance", () => {
  assert.match(compareResults("−0.2", "0.1"), /increased by 0.3/);
  assert.match(compareResults("1e2", "0"), /decreased by 100/);
  assert.match(compareResults("1.0", "1"), /equal at this precision/);
  for (const value of ["1,000", "1e-500", "1e1000", "1.3%", "1 apples", "0x99"])
    assert.match(compareResults(value, "1"), /Enter two numbers/);
  assert.equal(compareResults("", "2"), "");
  assert.match(nextStep("number", "Journal correction", false), /corrected value/);
  assert.match(nextStep("background", "Paper retracted", false), /retraction notice/);
  assert.match(nextStep("number", "", true), /withdrawn finding/);
  assert.match(nextStep("conclusion", "", false), /remaining evidence/);
});

test("an interpretation withdrawal keeps the observation and changes the reliance advice", () => {
  const advice = nextStep("conclusion", "", false, true);
  assert.match(advice, /withdrew its interpretation/);
  assert.match(advice, /observation remains/);
  assert.doesNotMatch(advice, /disputed result/);
});
test("link only a known journal notice as the correction", () => {
  const original = findUnifiedCase("PB-001");
  const direct = sourceLinks(original);
  assert.equal(direct.paper, "https://doi.org/" + original.doi);
  assert.equal(direct.update.href, original.source);
  assert.equal(direct.update.label, "Read correction");
  const citation = resultNote(original, "Test", "Limit", journalLabel(original), "2026-12-19");
  assert.ok(citation.includes("Source · " + original.location + " · " + direct.paper));
  assert.ok(citation.includes("Read correction · " + original.source));
  assert.equal(citation.split(original.source).length, 2);
  for (const id of ["BSN-P-2381B32D", "BSN-P-02248D2B"]) {
    const item = findUnifiedCase(id);
    const links = sourceLinks(item);
    assert.equal(links.paper, item.source);
    assert.match(links.update.href, /^\/paper\/.+#updates$/);
    assert.equal(links.update.label, "Check journal updates");
  }
  assert.equal(sourceLinks(findUnifiedCase("PB-021")).update, null);
});
