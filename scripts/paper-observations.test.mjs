import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { observedPapers, observationsFor } = require("../src/lib/paper-observations.ts");
const { paperDirectory, searchIdentifier } = require("../src/lib/domain/paper-directory.ts");

test("reviewed table observations resolve by title and paper identifiers", () => {
  const papers = paperDirectory([], null, observedPapers);
  assert.equal(papers.length, observedPapers.length);
  for (const paper of observedPapers) {
    const first = paper.notes[0];
    const description = first.location + ". " + first.text;
    assert.ok(description.length <= 160, paper.doi);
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
      const below = /^([\d.]+) < ([\d.]+)$/.exec(note.calculation);
      if (below) {
        assert.equal(below[1], note.reported);
        assert.ok(Number(below[1]) < Number(below[2]) && note.text.includes(below[2]));
        continue;
      }
      const odds = /^\((\d+) × (\d+)\) ÷ \((\d+) × (\d+)\) ≈ ([\d.]+)$/.exec(note.calculation);
      const quotient = /^(-?[\d.]+) ÷ ([\d.]+) ≈ (-?[\d.]+)$/.exec(note.calculation);
      const lr = /^\(1 − ([\d.]+)\) ÷ ([\d.]+) ≈ ([\d.]+)$/.exec(note.calculation);
      assert.ok(odds || quotient || lr, note.calculation);
      const exact = odds ? odds[1]*odds[2]/(odds[3]*odds[4]) :
        quotient ? quotient[1]/quotient[2] : (1-Number(lr[1]))/lr[2];
      const shown = (odds || quotient || lr).at(-1);
      const tolerance = 0.5 * 10 ** -shown.split(".")[1].length;
      assert.ok(Math.abs(exact-Number(shown)) <= tolerance + 1e-12, note.location);
      assert.ok(Math.abs(exact-Number(note.reported)) > tolerance, note.location);
    }
  }
});
