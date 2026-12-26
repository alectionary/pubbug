import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";

const { assessRow, notePriority, paperPriority } = require("../src/lib/flag-impact.ts");
const { mergeFeed } = require("../src/lib/observation-feed.ts");
const { rowProminence } = require("../src/lib/domain/row-model.ts");
const { flaggedPapers } = require("../src/lib/flagged-papers.ts");

const source = "f97aa3efe8b52620ef0f0b043fcceb1748ff4c124691dc72916fc0d2439e3d5c";
const interval = { rule:"outside", anchor:"T5", row:9, nums:["1.40", "1.43", "1.88"], cols:[2], table:"Table 5", page:9, subject:"II" };
const reversed = { ...interval, row:10, nums:["0.99", "1.02", "1.47"] };

test("the same gap can preserve or reverse the apparent direction", () => {
  const lower = assessRow(source, interval);
  const higher = assessRow(source, reversed);
  assert.equal(lower.level, "small");
  assert.match(lower.reason, /0\.03/);
  assert.equal(higher.level, "first");
  assert.match(higher.reason, /opposite sides/);
  assert.ok(higher.rank > lower.rank);
});

test("context never transfers from another version, table or row", () => {
  assert.equal(assessRow("a".repeat(64), interval).level, "unknown");
  assert.equal(assessRow(source, { ...interval, row:8 }).level, "unknown");
  assert.equal(assessRow(source, { ...interval, anchor:"T4" }).level, "unknown");
  assert.equal(assessRow(source, { ...interval, nums:["1.41", "1.43", "1.88"] }).level, "unknown");
  assert.equal(rowProminence({bias:0,weights:[1]}, []), null);
  assert.equal(rowProminence({bias:1,weights:[1]}, [NaN]), null);
});

test("strongest surviving observation leads regardless of source order", () => {
  const example = {
    pmcid:"PMC13249326", pmid:"42682329", doi:"10.1097/js9.0000000000005024",
    title:"Example", journal:"Journal", year:2026, date:"2026-12-25",
    xmlHash:source, pdfHash:"a".repeat(64), rows:[interval, reversed],
  };
  const [paper] = mergeFeed([], [example]);
  const top = paperPriority(paper);
  assert.equal(top.index, 1);
  assert.equal(top.review.level, "first");
  assert.equal(paperPriority({notes:paper.notes.toReversed()}).note.text, top.note.text);
  assert.equal(paperPriority({notes:[paper.notes[0], paper.notes[0]]}).review.level, "review");
  assert.equal(paperPriority({notes:[]}), null);
  assert.equal(mergeFeed([], [{...example, rows:[{...interval,nums:["1.50","1.43","1.88"]}]}]).length,0);
});

test("a recalculated sign gets priority even if paper context is missing", () => {
  assert.equal(assessRow("x", {rule:"coefficient",nums:["-1","1","1"],anchor:"A",row:1}).level, "first");
  assert.equal(notePriority({reported:"0.5",calculation:"(10 × 2) ÷ (5 × 2) ≈ 2.0"}).level,"first");
  assert.equal(notePriority({workbook:{}}).level,"unknown");
});

test("each flagged paper has an explanation and a readable evidence link", () => {
  const papers = flaggedPapers();
  assert.ok(papers.length > 0);
  for (const paper of papers) {
    for (const f of paper.findings) {
      assert.ok(Number.isFinite(f.review.rank));
      assert.ok(f.review.reason);
      assert.match(f.path, /^\/(paper|cases)\//);
    }
  }
});
