import test from "node:test";
import assert from "node:assert/strict";
import { require as tsRequire } from "./load-engine.mjs";

const {
  scanClinicalAndMatrixTables,
  scanEstimateSeZMismatch,
  scanProseTwoArmPValue,
  scanGranthamZeroScoreTables,
  parseTablesFromText,
} = tsRequire("../src/lib/forensics/clinical-tables.ts");
const { analyzeCsvText } = tsRequire("../src/lib/forensics/xray-sheet.ts");

test("Batch 12: estimate_se_z catches Reich 2010 Z-score mismatch and skips rounding-consistent SI or SD text", () => {
  const flaggedText = [
    "Standard errors (s.e.) were estimated by a weighted block jackknife.",
    "Non-Africans match the Neandertal sequence 3.4 ± 0.4% less often than other non-Africans ( Z = 10.8).",
  ].join("\n");
  const hits = scanEstimateSeZMismatch(flaggedText);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detector, "estimate_se_z");
  assert.match(hits[0].computed, /\[7\.44, 9\.86\]/);

  const consistentSiText = [
    "Standard errors (s.e.) were estimated by a weighted block jackknife.",
    "The same statistic in the SI is 3.4 ± 0.3% (Z = 10.8).",
  ].join("\n");
  assert.equal(scanEstimateSeZMismatch(consistentSiText).length, 0);

  const sdText = [
    "Standard errors were reported in Table S2.",
    "Mean age ± s.d. was 3.4 ± 0.4 years (Z = 10.8).",
  ].join("\n");
  assert.equal(scanEstimateSeZMismatch(sdText).length, 0);

  const twoClauseText = [
    "Standard errors (s.e.) were computed by block jackknife.",
    "Group A showed 1.2 ± 0.4% and Group B showed 3.4 ± 0.3% (Z = 10.8).",
  ].join("\n");
  assert.equal(scanEstimateSeZMismatch(twoClauseText).length, 0);
});

test("Batch 12: prose two-arm 2x2 p-value check catches Xia 2021 typo and respects negative controls", () => {
  const xiaProse =
    "The most common injection site adverse reaction in the vaccine recipient group was pain (53 [16%] of 336), and was higher than the placebo group (four [4%] of 112; p=0·008).";
  const hits = scanProseTwoArmPValue(xiaProse);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detector, "clinical_rct_2x2");
  assert.deepEqual(hits[0].proof?.inputs, [53, 336, 4, 112]);

  const xiaFixed =
    "Pain occurred in 53 [16%] of 336 vaccine recipients vs four [4%] of 112 placebo recipients; p=0·0008.";
  assert.equal(scanProseTwoArmPValue(xiaFixed).length, 0);

  const adjustedProse =
    "Adjusted multivariable logistic regression showed events in 53 (16%) of 336 treated vs 4 (4%) of 112 controls; p=0.008.";
  assert.equal(scanProseTwoArmPValue(adjustedProse).length, 0);

  const sameArmSplit =
    "Within the cohort, 80 (80%) of 100 were male and 20 (20%) of 100 were female; p=0.008.";
  assert.equal(scanProseTwoArmPValue(sameArmSplit).length, 0);

  const threeArmOmnibus =
    "Response occurred in 53 (16%) of 336 high-dose, 30 (15%) of 200 medium-dose, and 4 (4%) of 112 placebo patients; p=0.008.";
  assert.equal(scanProseTwoArmPValue(threeArmOmnibus).length, 0);
});

test("Batch 12: grantham_score catches zero-scored missense substitutions and skips stop-gain, synonymous, and non-Grantham tables", () => {
  const greenTableText = [
    "Table 2 Amino acid changes fixed in present-day humans sorted by Grantham scores (GS).",
    "ID\tPos\tAA\tGS\tDescription/function",
    "RPTN\t785\t*/R\t–\tMultifunctional epidermal matrix protein",
    "GREB1\t1164\tR/C\t180\tResponse gene in estrogen receptor pathway",
    "SPAG17\t431\tY/D\t160\tCentral apparatus axoneme",
    "ASCC1\t301\tE/D\t0\tEnhancer of NF-kappa-B",
    "PROM2\t458\tD/E\t0\tPlasma membrane protrusion",
    "CTRL1\t100\tE/E\t0\tSynonymous negative control",
  ].join("\n");

  const tables = parseTablesFromText(greenTableText);
  const hits = scanGranthamZeroScoreTables(tables);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].detector, "grantham_score");
  assert.match(hits[0].excerpt, /ASCC1.*E\/D/);
  assert.match(hits[1].excerpt, /PROM2.*D\/E/);

  const nonGranthamText = [
    "Table 4 Clinical cohort summary.",
    "ID\tPos\tAA\tScore\tNotes",
    "G1\t10\tR/C\t180\tHigh",
    "G2\t20\tY/D\t160\tHigh",
    "G3\t30\tE/D\t0\tBaseline",
  ].join("\n");
  assert.equal(
    scanGranthamZeroScoreTables(parseTablesFromText(nonGranthamText)).length,
    0,
  );

  const combined = scanClinicalAndMatrixTables(greenTableText);
  assert.equal(
    combined.findings.filter((f) => f.detector === "grantham_score").length,
    2,
  );
});

test("Batch 12: xray-sheet detects excessive duplicate tabular rows and contradictory binary labels without false positives", () => {
  const header = "age,sex,cp,trestbps,chol,thalach,target";
  const uniqueRows = [];
  for (let i = 0; i < 40; i++) {
    uniqueRows.push(
      `${35 + i},${i % 2},${i % 4},${110 + i * 2},${180 + i * 3},${120 + (i % 15) * 4},${i % 2}`,
    );
  }
  const dupCsv = [header, ...uniqueRows, ...uniqueRows, ...uniqueRows].join("\n");
  const dupRep = analyzeCsvText(dupCsv, "heart_merged.csv");
  const dupHits = dupRep.anomalies.filter((a) => a.kind === "duplicate_data_rows");
  assert.equal(dupHits.length, 1);
  assert.equal(dupHits[0].severity, "CRITICAL");
  assert.equal(
    dupRep.anomalies.filter((a) => a.kind === "contradictory_feature_labels").length,
    0,
  );

  const conflictRows = [header, ...uniqueRows];
  for (let i = 0; i < 20; i++) {
    const flipped = i < 5 ? 1 - (i % 2) : i % 2;
    conflictRows.push(
      `${35 + i},${i % 2},${i % 4},${110 + i * 2},${180 + i * 3},${120 + (i % 15) * 4},${flipped}`,
    );
  }
  const conflictRep = analyzeCsvText(conflictRows.join("\n"), "flipped_labels.csv");
  const conflictHits = conflictRep.anomalies.filter(
    (a) => a.kind === "contradictory_feature_labels",
  );
  assert.equal(conflictHits.length, 1);
  assert.match(conflictHits[0].title, /5 profiles/);

  const cleanRows = [header];
  for (let i = 0; i < 80; i++) {
    cleanRows.push(
      `${30 + i},${i % 2},${i % 4},${105 + i},${170 + i * 2},${115 + i},${i % 2}`,
    );
  }
  const cleanRep = analyzeCsvText(cleanRows.join("\n"), "clean_cohort.csv");
  assert.equal(
    cleanRep.anomalies.filter(
      (a) => a.kind === "duplicate_data_rows" || a.kind === "contradictory_feature_labels",
    ).length,
    0,
  );

  const zeroPaddedRows = ["t,ch1,ch2,ch3,ch4,ch5"];
  for (let i = 0; i < 30; i++) {
    zeroPaddedRows.push(`${i},${10 + i},${20 + i * 2},${30 + i * 3},${40 + i},${50 + i}`);
  }
  for (let i = 0; i < 70; i++) {
    zeroPaddedRows.push("0,0,0,0,0,0");
  }
  const zeroRep = analyzeCsvText(zeroPaddedRows.join("\n"), "zero_padded_trace.csv");
  assert.equal(
    zeroRep.anomalies.filter((a) => a.kind === "duplicate_data_rows").length,
    0,
  );

  const sweepRows = ["S1,S2,S3,S4,S5,S6"];
  for (let step = 0; step < 20; step++) {
    const line = `${(step * 0.05).toFixed(2)},${(0.9 - step * 0.02).toFixed(3)},${(step * 0.03).toFixed(3)},${(step * 0.04).toFixed(2)},${(0.88 - step * 0.015).toFixed(3)},${(step * 0.025).toFixed(3)}`;
    for (let dwell = 0; dwell < 8; dwell++) {
      sweepRows.push(line);
    }
  }
  const sweepRep = analyzeCsvText(sweepRows.join("\n"), "stepped_dwell_sweep.csv");
  assert.equal(
    sweepRep.anomalies.filter((a) => a.kind === "duplicate_data_rows").length,
    0,
  );
});
