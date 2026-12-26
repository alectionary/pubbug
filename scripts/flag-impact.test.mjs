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
  assert.match(lower.reason, /unadjusted/);
  assert.match(lower.reason, /adjusted estimate.*1\.08.*0\.77–1\.51/);
  assert.equal(higher.level, "first");
  assert.match(higher.reason, /opposite sides/);
  assert.ok(higher.rank > lower.rank);
});

test("context never transfers from another version, table or row", () => {
  assert.equal(assessRow("a".repeat(64), interval).level, "unknown");
  assert.equal(assessRow(source, { ...interval, cols:[4] }).level, "unknown");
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
  assert.equal(assessRow("x", {rule:"coefficient",cols:[1,2,3],nums:["-1","1","1"],anchor:"A",row:1}).level, "first");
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

test("the abstract repeating the same interval raises even a smaller gap", () => {
  const echoed = assessRow("a934c6dddfc33733cb3c91acffd912bb578d5ddafb5120afea30c46eaaa2fe82", {
    rule:"outside", anchor:"T4", row:4, cols:[1], nums:["1.41", "1.43", "1.91"],
  });
  assert.equal(echoed.level, "first");
  assert.match(echoed.reason, /0\.02/);
  assert.match(echoed.reason, /appear together in the abstract/);
});

test("the shipped weights reproduce held-out scores and beat the table reference baseline", () => {
  const { fitted } = require("../data/row-prominence.json");
  const { golden, metrics, sourceSha256 } = require("../ml/impact/evaluation.json");
  assert.equal(fitted.corpus, sourceSha256);
  assert.ok(metrics.external.auc > metrics.external.baseline);
  assert.ok(metrics.historical.auc > metrics.historical.baseline);
  assert.ok(metrics.external.withinPaperAuc > 0.5);
  assert.ok(new Set(golden.map(r => r.uid)).size >= 10);
  for (const {x, expected} of golden) {
    const actual = rowProminence(fitted, x);
    assert.ok(actual !== null && Math.abs(actual - expected) < 1e-10);
  }
});

test("a large gap on a prominent row gets more attention, with a reason", () => {
  const result = assessRow("22bc33e0aea18c9e5ab185e15aad0c98b276a9f0495c604cf0bef447bbbf77e2", {
    rule:"outside", anchor:"pone.0357626.t007", row:1, cols:[5], nums:["4.093", ".813", "2.610"],
  });
  assert.equal(result.level, "first");
  assert.match(result.reason, /Our model/);
  const paired = assessRow("8d505b9616e7d2cd43dbffb4e67ac3b75f3de40fa47269b5329616ed89ef52c2", {
    rule:"outside", anchor:"Tab5", row:25, cols:[1], nums:["1.89", "1.09", "1.28"],
  });
  assert.equal(paired.level, "review");
  assert.match(paired.reason, /2\.17/);
});
