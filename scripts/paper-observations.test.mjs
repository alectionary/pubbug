import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { observedPapers, observationsFor } = require("../src/lib/paper-observations.ts");
const { paperDirectory, searchIdentifier } = require("../src/lib/domain/paper-directory.ts");

test("reviewed table observations resolve by title and paper identifiers", () => {
  const papers = paperDirectory([], null, observedPapers);
  assert.equal(papers.length, observedPapers.length);
  for (const paper of observedPapers) {
    const row = papers.find(r => r.title === paper.title);
    assert.ok(row);
    assert.equal(row.observations.length, paper.notes.length);
    assert.equal(new Set(paper.notes.map(n => n.location)).size, paper.notes.length);
    for (const id of [paper.doi, paper.pmcid, paper.pmid]) {
      const key = searchIdentifier(id);
      assert.equal(observationsFor(key), paper);
      assert.ok(row.identifiers.includes(key.toLowerCase()));
    }
    for (const note of paper.notes) {
      assert.match(note.pdfHash, /^[a-f0-9]{64}$/);
      assert.ok(note.anchor && note.page > 0 && note.text.includes(note.reported));
      const match = /^\((\d+) × (\d+)\) ÷ \((\d+) × (\d+)\) ≈ ([\d.]+)$/.exec(note.calculation);
      assert.ok(match);
      const [,a,b,c,d,shown] = match.map(Number);
      assert.ok(Math.abs((a*b)/(c*d)-shown) <= 0.0005, note.location);
      assert.ok(Math.abs(shown-Number(note.reported)) > 0.01, note.location);
    }
  }
});
