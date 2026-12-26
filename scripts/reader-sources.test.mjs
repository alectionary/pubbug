import { test } from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { STATIC_CASES, findUnifiedCase } = require("../src/lib/ledger.ts");
const { readingSources, sourceFile } = require("../src/lib/domain/reading-sources.ts");
const { readingAction } = require("../src/lib/participation.ts");
const { reviewSummary, resultNote } = require("../src/lib/domain/result-check.ts");

test("Every case offers a readable source and every source click counts, including links stored as filenames", () => {
  for (const c of STATIC_CASES) {
    const sources = readingSources(c);
    assert.ok(sources.length, c.caseId);
    for (const { href, label } of sources) {
      assert.ok(label && !label.startsWith("http"), c.caseId);
      assert.ok(new URL(href, c.canonicalUrl).protocol.startsWith("http"), c.caseId);
      if (href.startsWith("http"))
        assert.equal(readingAction(href, true), "evidence_open", c.caseId + " " + href);
    }
    for (const file of c.investigationPacket.sourceArtifacts) {
      const expected = [file.url, file.name].find(
        (value) => /^https?:\/\//i.test(value) && URL.canParse(value),
      );
      const link = sourceFile(file, sources);
      assert.equal(link.href, expected ? new URL(expected).href : undefined, c.caseId + " " + file.name);
      assert.ok(!link.label.startsWith("http"), c.caseId + " " + link.label);
    }
  }
  assert.equal(sourceFile({ url: "javascript:void(0)", name: "File" }, []).href, undefined);
  for (const href of ["#review", "#discussion", "#investigation", "/cases/PB-001", "https://example.com/"]) {
    assert.equal(readingAction(href, false), null, href);
  }
  assert.equal(readingAction("#verify", false), "review_open");
  for (const href of ["#case-evidence", "#calculation", "#replay"])
    assert.equal(readingAction(href, false), "evidence_open");
});

test("The two bleeding tables point to distinct pages of the signed sources and travel with the citation", () => {
  const c = findUnifiedCase("BSN-P-EE25C8D0");
  const sources = readingSources(c);
  const files = new Set(c.investigationPacket.sourceArtifacts.map((file) => file.url || file.name));
  assert.deepEqual(
    sources.map((item) => item.label),
    ["Guideline, Table 16", "ROCKET AF, Table 3"],
  );
  assert.match(sources[0].href, /heart\.org\/.*#page=47$/);
  assert.match(sources[1].href, /ROCKET-AF.pdf#page=8$/);
  const note = resultNote(c, "Finding", "Limit", "Open", "2026-12-26", sources);
  for (const { href } of sources) assert.ok(files.has(href) && note.includes(href), href);
  for (const delta of [
    { claimRevisionHash: "new" },
    { impactWithdrawn: true },
    { baseStatus: "withdrawn" },
  ]) {
    assert.notDeepEqual(readingSources({ ...c, ...delta }), sources);
  }
  const corrected = readingSources(findUnifiedCase("PB-001"));
  assert.match(corrected[0].href, /143319$/);
  assert.match(corrected[1].href, /143903$/);
});

test("Review cues do not conflate AI assistance, human assessment and independent confirmation", () => {
  const agent = { agentReports: 1, agentMatches: 1, automated: 1, independent: 0, human: 0 };
  assert.equal(reviewSummary(agent, true), "AI-assisted match · No human review recorded");
  assert.doesNotMatch(reviewSummary({ ...agent, agentMatches: 0 }, true), /AI-assisted match/);
  assert.match(reviewSummary({ ...agent, human: 1 }, true), /No independent reproduction/);
  assert.match(reviewSummary({ ...agent, human: 1, independent: 1 }, true), /Independently reproduced/);
  assert.match(reviewSummary(null, true), /unavailable/);
});
