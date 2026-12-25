import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const { scanInlineStats, pairedTFeasibilityBox } = tsReq("../src/lib/forensics/inline-stats.ts");

test("Sorenson (2015) p. 37 PDF line-wrapped paired t-test produces 0 FPs across LF, CRLF, and APA double-space", () => {
  const box = pairedTFeasibilityBox(25.41, 9.32, 24.11, 11.27, 0.005, 0.005, 0.005, 0.005, 37, 1.8, 0.005);
  assert.ok(box !== null);
  assert.ok(box.impliedRCenter > 0.9 && box.impliedRCenter < 0.95);
  assert.ok(box.rMin <= 1 && box.rMax >= -1);

  const sorensonLf = [
    "0.1. A follow-up paired t-test revealed a trend for participants to remember more rewarded than",
    "non-rewarded pairs at post-test (High reward: M = 25.41, SD = 9.32; Low-Reward: M = 24.11,",
    "SD = 11.27, t(36) = 1.80, p = 0.08).",
  ].join("\n");
  assert.equal(scanInlineStats(sorensonLf).length, 0);

  const sorensonCrlf = sorensonLf.replace(/\n/g, "\r\n");
  assert.equal(scanInlineStats(sorensonCrlf).length, 0);

  const sorensonApaDoubleSpace = [
    "0.1.  A follow-up paired t-test revealed a trend for participants to remember more rewarded than",
    "non-rewarded pairs at post-test (High reward: M = 25.41, SD = 9.32; Low-Reward: M = 24.11,",
    "SD = 11.27, t(36) = 1.80, p = 0.08).",
  ].join("\n");
  assert.equal(scanInlineStats(sorensonApaDoubleSpace).length, 0);

  const forwardWrappedCue = [
    "Participants remembered more rewarded than non-rewarded pairs at post-test",
    "(High reward: M = 25.41, SD = 9.32; Low-Reward: M = 24.11, SD = 11.27, t(36) = 1.80, p = 0.08",
    "in a follow-up paired t-test).",
  ].join("\n");
  assert.equal(scanInlineStats(forwardWrappedCue).length, 0);

  const wrappedAbbreviation = [
    "A follow-up paired t-test following Smith et al.",
    "revealed a trend at post-test (High reward: M = 25.41, SD = 9.32; Low-Reward: M = 24.11,",
    "SD = 11.27, t(36) = 1.80, p = 0.08).",
  ].join("\n");
  assert.equal(scanInlineStats(wrappedAbbreviation).length, 0);
});

test("Wrapped paired t-test with genuinely impossible t-stat (|r| > 1) is still caught as TP", () => {
  const impossibleWrappedPaired = [
    "A follow-up paired t-test revealed a difference between pre-test and",
    "post-test scores (Pre: M = 10.00, SD = 2.00; Post: M = 8.00,",
    "SD = 2.00; t(24) = 1.10, p = 0.28).",
  ].join("\n");
  const hits = scanInlineStats(impossibleWrappedPaired);
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.detector, "inline_paired_t_bounds");
  assert.equal(hits[0]?.severity, "CRITICAL");
});

test("Wrapped two-sample t-test across lines with genuine contradiction is still caught as TP", () => {
  const wrappedTwoSampleDeclared = [
    "A total of 24 MDD and 24 CTL participants completed the study.",
    "Positive words did not differ from negative words in arousal across groups",
    "(MDD: M = 5.33, SD = 0.94; CTL: M = 5.29,",
    "SD = 1.01; t(46) = 0.52, p = 0.60).",
  ].join("\n");
  const hitsDeclared = scanInlineStats(wrappedTwoSampleDeclared);
  assert.ok(hitsDeclared.some((f) => f.detector === "inline_t_replay" && f.reported.includes("0.52")));

  const wrappedTwoSampleUndeclared = [
    "Groups differed substantially on the primary composite outcome score",
    "(Control: M = 10.00, SD = 2.00;",
    "Treated: M = 12.00, SD = 2.00; t(38) = 8.45, p < .001).",
  ].join("\n");
  const hitsUndeclared = scanInlineStats(wrappedTwoSampleUndeclared);
  assert.ok(hitsUndeclared.some((f) => f.detector === "inline_t_replay" && f.reported.includes("8.45")));
});

test("Table-row bleed negative controls: paired cue and M/SD on row 1 do not bleed into row 2", () => {
  const tabTableCueBleed = [
    "A total of 20 Control and 20 Treated participants completed the study.",
    "Outcome\tTest\tSummary",
    "Task 1\tpaired t-test\tPre: M = 10.00, SD = 2.00",
    "Task 2\tindependent\tControl: M = 10.00, SD = 2.00; Treated: M = 12.00, SD = 2.00; t(38) = 8.45, p < .001",
  ].join("\n");
  assert.ok(
    scanInlineStats(tabTableCueBleed).some((f) => f.detector === "inline_t_replay"),
    "Tab-separated row 1 paired t-test must not suppress row 2 two-sample TP",
  );

  const tabTableUndeclaredCueBleed = [
    "Outcome\tTest\tSummary",
    "Task 1\tpaired t-test\tPre: M = 10.00, SD = 2.00",
    "Task 2\tindependent\tControl: M = 10.00, SD = 2.00; Treated: M = 12.00, SD = 2.00; t(38) = 8.45, p < .001",
  ].join("\n");
  assert.ok(
    scanInlineStats(tabTableUndeclaredCueBleed).some((f) => f.detector === "inline_t_replay"),
    "Tab-separated row 1 paired t-test must not suppress undeclared row 2 two-sample TP",
  );

  const multiSpaceTableCueBleed = [
    "A total of 20 Control and 20 Treated participants completed the study.",
    "Task 1    paired t-test    Pre: M = 10.00, SD = 2.00",
    "Task 2    independent      Control: M = 10.00, SD = 2.00; Treated: M = 12.00, SD = 2.00; t(38) = 8.45, p < .001",
  ].join("\n");
  assert.ok(
    scanInlineStats(multiSpaceTableCueBleed).some((f) => f.detector === "inline_t_replay"),
    "Multi-space table row 1 paired t-test must not suppress row 2 two-sample TP",
  );

  const pipeTableCueBleed = [
    "A total of 20 Control and 20 Treated participants completed the study.",
    "| Task 1 | paired t-test | Pre: M = 10.00, SD = 2.00 |",
    "| Task 2 | independent | Control: M = 10.00, SD = 2.00; Treated: M = 12.00, SD = 2.00; t(38) = 8.45 |",
  ].join("\n");
  assert.ok(
    scanInlineStats(pipeTableCueBleed).some((f) => f.detector === "inline_t_replay"),
    "Pipe-separated table row 1 paired t-test must not suppress row 2 two-sample TP",
  );

  const tabCrossRowMsdBleed = [
    "A total of 20 Control and 20 Treated participants completed the study.",
    "Row 1\tControl: M = 10.00, SD = 2.00;",
    "Treated: M = 12.00, SD = 2.00; t(38) = 8.45, p < .001",
  ].join("\n");
  assert.equal(
    scanInlineStats(tabCrossRowMsdBleed).length,
    0,
    "M/SD from a tab-separated row 1 must not bleed across newline into row 2",
  );

  const multiSpaceCrossRowMsdBleed = [
    "A total of 20 Control and 20 Treated participants completed the study.",
    "Row 1    Control: M = 10.00, SD = 2.00;",
    "Treated: M = 12.00, SD = 2.00; t(38) = 8.45, p < .001",
  ].join("\n");
  assert.equal(
    scanInlineStats(multiSpaceCrossRowMsdBleed).length,
    0,
    "M/SD from a multi-space table row 1 must not bleed across newline into row 2",
  );

  const blankLineCrossParaMsdBleed = [
    "A total of 20 Control and 20 Treated participants completed the study.",
    "Control: M = 10.00, SD = 2.00;",
    "",
    "Treated: M = 12.00, SD = 2.00; t(38) = 8.45, p < .001",
  ].join("\n");
  assert.equal(
    scanInlineStats(blankLineCrossParaMsdBleed).length,
    0,
    "M/SD across a blank-line paragraph break must not be joined",
  );
});

test("Bullet-list, heading, blank-line, and adjacent-sentence boundaries prevent cue bleed", () => {
  const bulletListBleed = [
    "A total of 20 Control and 20 Treated participants completed the study.",
    "- Experiment 1 used a paired t-test on baseline items",
    "- Control: M = 10.00, SD = 2.00; Treated: M = 12.00, SD = 2.00; t(38) = 8.45, p < .001",
  ].join("\n");
  assert.ok(scanInlineStats(bulletListBleed).some((f) => f.detector === "inline_t_replay"));

  const numberedListBleed = [
    "A total of 20 Control and 20 Treated participants completed the study.",
    "1. Paired t-test was conducted for Task 1",
    "2. Control: M = 10.00, SD = 2.00; Treated: M = 12.00, SD = 2.00; t(38) = 8.45, p < .001",
  ].join("\n");
  assert.ok(scanInlineStats(numberedListBleed).some((f) => f.detector === "inline_t_replay"));

  const wrappedSingleBulletPaired = [
    "- A follow-up paired t-test revealed a trend for participants to remember more rewarded than",
    "non-rewarded pairs at post-test (High reward: M = 25.41, SD = 9.32; Low-Reward: M = 24.11,",
    "SD = 11.27, t(36) = 1.80, p = 0.08).",
  ].join("\n");
  assert.equal(scanInlineStats(wrappedSingleBulletPaired).length, 0);

  const headingBleedShort = [
    "A total of 20 Control and 20 Treated participants completed the study.",
    "Paired t-test",
    "Control: M = 10.00, SD = 2.00; Treated: M = 12.00, SD = 2.00; t(38) = 8.45, p < .001.",
  ].join("\n");
  assert.ok(scanInlineStats(headingBleedShort).some((f) => f.detector === "inline_t_replay"));

  const headingBleedSection = [
    "A total of 20 Control and 20 Treated participants completed the study.",
    "3.2 Paired t-test Comparisons",
    "Control: M = 10.00, SD = 2.00; Treated: M = 12.00, SD = 2.00; t(38) = 8.45, p < .001.",
  ].join("\n");
  assert.ok(scanInlineStats(headingBleedSection).some((f) => f.detector === "inline_t_replay"));

  const blankLineCueBleed = [
    "A total of 20 Control and 20 Treated participants completed the study.",
    "A follow-up paired t-test was performed in Experiment 1",
    "",
    "Control: M = 10.00, SD = 2.00; Treated: M = 12.00, SD = 2.00; t(38) = 8.45, p < .001.",
  ].join("\n");
  assert.ok(scanInlineStats(blankLineCueBleed).some((f) => f.detector === "inline_t_replay"));

  const adjacentSentenceSameLine =
    "A total of 20 Control and 20 Treated participants completed the study. A paired t-test was conducted on Task 1. Groups differed on Task 2 (Control: M = 10.00, SD = 2.00; Treated: M = 12.00, SD = 2.00; t(38) = 8.45, p < .001).";
  assert.ok(scanInlineStats(adjacentSentenceSameLine).some((f) => f.detector === "inline_t_replay"));

  const adjacentSentenceUndeclared =
    "A paired t-test was conducted on Task 1. Groups differed on Task 2 (Control: M = 10.00, SD = 2.00; Treated: M = 12.00, SD = 2.00; t(38) = 8.45, p < .001).";
  assert.ok(
    scanInlineStats(adjacentSentenceUndeclared).some((f) => f.detector === "inline_t_replay"),
    "Adjacent sentence mentioning paired t-test must not suppress undeclared two-sample TP",
  );

  const adjacentSentenceParenStart =
    "A paired t-test was conducted on Task 1. (Control: M = 10.00, SD = 2.00; Treated: M = 12.00, SD = 2.00; t(38) = 8.45, p < .001).";
  assert.ok(scanInlineStats(adjacentSentenceParenStart).some((f) => f.detector === "inline_t_replay"));

  const adjacentSentenceWrapped = [
    "A paired t-test was conducted on Task 1.",
    "Groups differed on Task 2 (Control: M = 10.00, SD = 2.00; Treated: M = 12.00,",
    "SD = 2.00; t(38) = 8.45, p < .001).",
  ].join("\n");
  assert.ok(scanInlineStats(adjacentSentenceWrapped).some((f) => f.detector === "inline_t_replay"));
});

test("inline-stats.ts hygiene: zero inline comments, zero type escapes, zero CJK", () => {
  const srcPath = path.resolve(import.meta.dirname, "../src/lib/forensics/inline-stats.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  assert.equal(/^\s*\/\//m.test(src), false, "Inline // comments are disallowed");
  assert.equal(/\/\*/.test(src), false, "Inline /* */ comments are disallowed");
  assert.equal(/\bas\s+(?:any|unknown)\b|@ts-(?:ignore|expect-error)/.test(src), false, "Type escapes are disallowed");
  assert.equal(/[\u3000-\u9fff\uf900-\ufaff]/.test(src), false, "CJK characters are disallowed");
});
