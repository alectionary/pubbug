import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const {
  parseTablesFromText,
  scanClinicalAndMatrixTables,
  scanProseOverallVsSubgroupVarianceTables,
} = tsReq("../src/lib/forensics/clinical-tables.ts");

test("scanProseOverallVsSubgroupVarianceTables flags prose overall SD far below 3-subgroup table SDs (dropped leading digit)", () => {
  const doc = [
    "Results",
    "We analyzed 576 participants. The mean total score was 46.87 ± 6.13 for DHRQ.",
    "",
    "Table 5. DHRQ comparison in 3 potential classes of social network groups (score, Mean ± SD).",
    "Variable	Socially restricted	Moderately connected	Well-integrated	F/p",
    "DHRQ	40.28 ± 16.15	47.03 ± 15.60	52.24 ± 15.99	14.40/<0.001",
    "digital usability	4.85 ± 2.74	5.77 ± 2.62	7.05 ± 2.64	17.74/<0.001",
  ].join("\n");

  const tables = parseTablesFromText(doc);
  const hits = scanProseOverallVsSubgroupVarianceTables(tables, doc);
  assert.equal(hits.length, 1, "Expected 1 law-of-total-variance hit for DHRQ");
  assert.equal(hits[0].severity, "CRITICAL");
  assert.match(hits[0].reported, /46.87 ± 6.13/);
  assert.match(hits[0].computed, /15.60/);

  const wrapped = scanClinicalAndMatrixTables(doc).findings.filter((f) =>
    f.id.startsWith("prose-subgroup-sd-"),
  );
  assert.equal(wrapped.length, 1);
});

test("scanProseOverallVsSubgroupVarianceTables skips consistent pooled SD, SEM tables, and unbracketed means", () => {
  const consistentDoc = [
    "Results",
    "The mean total score was 46.87 ± 16.13 for DHRQ.",
    "",
    "Table 5. DHRQ comparison across 3 profiles (Mean ± SD).",
    "Variable	Profile 1	Profile 2	Profile 3	F/p",
    "DHRQ	40.28 ± 16.15	47.03 ± 15.60	52.24 ± 15.99	14.40/<0.001",
  ].join("\n");
  assert.equal(
    scanProseOverallVsSubgroupVarianceTables(parseTablesFromText(consistentDoc), consistentDoc).length,
    0,
  );

  const semDoc = [
    "Results",
    "The overall mean ± SEM for DHRQ was 46.87 ± 0.67.",
    "",
    "Table 5. DHRQ comparison across 3 profiles (Mean ± SD).",
    "Variable	Profile 1	Profile 2	Profile 3	F/p",
    "DHRQ	40.28 ± 16.15	47.03 ± 15.60	52.24 ± 15.99	14.40/<0.001",
  ].join("\n");
  assert.equal(
    scanProseOverallVsSubgroupVarianceTables(parseTablesFromText(semDoc), semDoc).length,
    0,
  );

  const unbracketedDoc = [
    "Results",
    "The mean total score was 12.50 ± 3.10 for DHRQ.",
    "",
    "Table 5. DHRQ comparison across 3 profiles (Mean ± SD).",
    "Variable	Profile 1	Profile 2	Profile 3	F/p",
    "DHRQ	40.28 ± 16.15	47.03 ± 15.60	52.24 ± 15.99	14.40/<0.001",
  ].join("\n");
  assert.equal(
    scanProseOverallVsSubgroupVarianceTables(parseTablesFromText(unbracketedDoc), unbracketedDoc).length,
    0,
  );
});

test("scanProseOverallVsSubgroupVarianceTables leaves 2-subgroup tables to scanPooledSdVarianceTables", () => {
  const twoGroupDoc = [
    "Results",
    "The mean total score was 46.87 ± 6.13 for DHRQ.",
    "",
    "Table 5. DHRQ comparison across 2 groups (Mean ± SD).",
    "Variable	Group A	Group B	P",
    "DHRQ	40.28 ± 16.15	52.24 ± 15.99	<0.001",
  ].join("\n");
  assert.equal(
    scanProseOverallVsSubgroupVarianceTables(parseTablesFromText(twoGroupDoc), twoGroupDoc).length,
    0,
  );
});
