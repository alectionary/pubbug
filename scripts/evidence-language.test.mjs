import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { checkLanguage, concern } from "./evidence-language.mjs";

const load = name => JSON.parse(readFileSync(new URL(name, import.meta.url)));

test("a claim about how the data got there needs its own evidence", () => {
  for (const phrase of [
    "Keyboard digit runs", "Findings that expose a synthetic artifact.", "Keyboard mashing", "3 mice became 10", "Real harm was hidden", "Sculpted clones", "Genuine cohorts scatter randomly",
    "Printed plots hide copied columns", "Genuine early runs always jitter", "Hand-poked changes",
    "The team covered up the result.", "Why won’t the authors respond?",
    "FRAUD?", "They made the numbers up", "The authors manipulated the data",
    "They skipped counting Days 5 and 6", "No claim of intent. The lab hid the deaths.",
    "Tag their employer", "The authors harassed the reviewer", "Fraud. No evidence of fraud.",
    "No evidence of fraud. The authors invented patients.", "Fabricated measurements",
  ]) {
    assert.throws(() => checkLanguage({ alt: [phrase] }, "card"), /card.alt.0 unsupported/, phrase);
  }
});

test("precise limitations, technical terms, corrections and attributed records survive", () => {
  for (const phrase of [
    "We withdraw the allegation of fabrication.", "This discrepancy does not establish fraud.",
    "The lab fabricated a device.", "The workbook contains two hidden sheets.",
    "Fraud detection software", "The formulas reproduce 42 cells. Source counts could establish what was measured.",
    "The journal retracted the article.", "Both columns have the same 30 values.",
  ]) assert.equal(concern(phrase), null, phrase);
  const statement = "The tribunal found that A falsified Table 1.";
  assert.equal(concern(statement, [statement]), null);
  assert.ok(concern(statement + " The whole team cheated.", [statement]));
});

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("a new accusation fails before the importer can write any evidence", () => {
  const entry = load("../data/ledger.json").cases.find(c => c.editorialUpdate);
  for (const patch of [{headline: "3 mice became 10"}, {investigationPacket: {question: "Fraud?"}}, {triage: {impactNote: "Keyboard mashing"}}, {epistemicClass: "artifact-anomaly", triage: {structuralSeverity: "synthetic-artifact"}}]) {
    const result = spawnSync(process.execPath, [fileURLToPath(new URL("./check-articles.mjs", import.meta.url)), "--incoming"], {
      input: JSON.stringify([{...entry, ...patch}]), encoding: "utf8",
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /unsupported allegation/);
  }
});
