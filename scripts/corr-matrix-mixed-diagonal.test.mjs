import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { parseTablesFromText, scanCorrelationMatrices } = tsReq(
  "../src/lib/forensics/clinical-tables.ts",
);

test("scanCorrelationMatrices catches mixed unit/non-unit diagonal + off-diagonal asymmetry in wrapped-label PDF correlation matrices", () => {
  const wrappedCorrTable = [
    "Table 4",
    "Pearson Correlation Matrix for Analysis Variables",
    "CMF\tCMF\tDistrict Graduation Cohort\tStudent",
    "Absence cohort Pop.\tStaff\trate\tPop.\tAbsenteeism",
    "count",
    "CMF\t1.00\t-0.11\t0.55\t-0.33\t-0.08\t0.68",
    "Absence",
    "CMF cohort\t-0.11\t1.00\t0.03\t0.21\t0.71\t-0.07",
    "Population",
    "District\t0.55\t0.03\t1.00\t-0.44\t0.02\t0.38",
    "Staff count",
    "Grad. rate\t-0.33\t0.21\t-0.44\t1.00\t0.16\t0.08",
    "Cohort\t-0.08\t0.71\t0.02\t0.15\t0.15\t-0.43",
    "Population",
    "Student\t0.68\t-0.07\t0.38\t-0.43\t1.00\t-0.12",
    "Absenteeism",
  ].join("\n");

  const hits = scanCorrelationMatrices(parseTablesFromText(wrappedCorrTable), wrappedCorrTable);
  const diagHits = hits.filter((f) => f.id.startsWith("corr-mixed-diag-"));
  assert.equal(diagHits.length, 1, `Expected 1 mixed-diagonal hit, got ${JSON.stringify(hits)}`);
  assert.equal(diagHits[0]?.severity, "CRITICAL");
  assert.match(diagHits[0]?.excerpt ?? "", /0\.15/);
  assert.match(diagHits[0]?.excerpt ?? "", /-0\.12/);
});

test("scanCorrelationMatrices catches mixed diagonal corruption in clean tab-delimited correlation tables and stays quiet on valid/reliability/p-value/dual-triangle matrices", () => {
  const tabbedBroken = [
    "Table 2. Intercorrelations Among Study Variables",
    "Variable\t1\t2\t3\t4",
    "V1\t1.00\t0.40\t0.35\t0.20",
    "V2\t0.40\t1.00\t0.30\t0.10",
    "V3\t0.35\t0.30\t1.00\t0.25",
    "V4\t0.20\t0.10\t1.00\t-0.18",
  ].join("\n");
  const brokenHits = scanCorrelationMatrices(
    parseTablesFromText(tabbedBroken),
    tabbedBroken,
  ).filter((f) => f.id.startsWith("corr-mixed-diag-"));
  assert.equal(brokenHits.length, 1);

  const cleanSymmetric = [
    "Table 3. Pearson Correlation Matrix",
    "Variable\t1\t2\t3\t4",
    "V1\t1.00\t0.40\t0.35\t0.20",
    "V2\t0.40\t1.00\t0.30\t0.10",
    "V3\t0.35\t0.30\t1.00\t0.25",
    "V4\t0.20\t0.10\t0.25\t1.00",
  ].join("\n");
  assert.equal(
    scanCorrelationMatrices(parseTablesFromText(cleanSymmetric), cleanSymmetric).filter((f) =>
      f.id.startsWith("corr-mixed-diag-"),
    ).length,
    0,
  );

  const reliabilityDiag = [
    "Table 4. Correlation Matrix with Cronbach's alpha on the diagonal",
    "Variable\t1\t2\t3\t4",
    "V1\t1.00\t0.40\t0.35\t0.20",
    "V2\t0.40\t1.00\t0.30\t0.10",
    "V3\t0.35\t0.30\t0.82\t0.25",
    "V4\t0.20\t0.10\t0.41\t0.42",
  ].join("\n");
  assert.equal(
    scanCorrelationMatrices(parseTablesFromText(reliabilityDiag), reliabilityDiag).filter((f) =>
      f.id.startsWith("corr-mixed-diag-"),
    ).length,
    0,
  );

  const pValueMatrix = [
    "Table 5. Matrix of Pearson Correlation P-Values",
    "Variable\t1\t2\t3\t4",
    "V1\t1.00\t0.00\t0.04\t0.21",
    "V2\t0.00\t1.00\t0.12\t0.45",
    "V3\t0.04\t0.12\t0.01\t0.33",
    "V4\t0.21\t0.45\t0.88\t0.02",
  ].join("\n");
  assert.equal(
    scanCorrelationMatrices(parseTablesFromText(pValueMatrix), pValueMatrix).filter((f) =>
      f.id.startsWith("corr-mixed-diag-"),
    ).length,
    0,
  );

  const dualTriangle = [
    "Table 6. Correlation Matrix (Sample A above the diagonal, Sample B below the diagonal)",
    "Variable\t1\t2\t3\t4",
    "V1\t1.00\t0.40\t0.35\t0.20",
    "V2\t0.12\t1.00\t0.30\t0.10",
    "V3\t0.18\t0.22\t1.00\t0.25",
    "V4\t0.05\t0.09\t0.60\t0.41",
  ].join("\n");
  assert.equal(
    scanCorrelationMatrices(parseTablesFromText(dualTriangle), dualTriangle).filter((f) =>
      f.id.startsWith("corr-mixed-diag-"),
    ).length,
    0,
  );
});

test("mixed-diagonal checks respect notes attached to this matrix only", () => {
  for (const sep of [" ", "\t"]) {
    const text = [
      "Table 1. Correlation Matrix",
      "Name 1 2 3 4",
      "A 1.00 0.30 0.32 0.27",
      "B 0.12 1.00 0.30 0.18",
      "C 0.25 0.46 0.30 0.24",
      "D 0.40 0.33 0.38 0.40",
    ].map((line, i) => i ? line.replaceAll(" ", sep) : line).join("\n");
    const hits = (doc) => scanCorrelationMatrices(parseTablesFromText(doc), doc).filter((f) => f.id.startsWith("corr-mixed-diag-"));
    assert.equal(hits(text).length, 1);
    assert.equal(hits(text + "\nNote. SDs on the diagonal, Pearson above and Spearman below.").length, 0);
    assert.equal(hits(text + "\n\nNote. Pearson correlations above the diagonal,\nSpearman below the diagonal.").length, 0);
    assert.equal(hits(text + "\nTable 2. Correlation Matrix\nNote. SDs on the diagonal.").length, 1);
  }
});
