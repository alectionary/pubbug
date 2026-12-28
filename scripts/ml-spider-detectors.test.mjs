import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const {
  scanClinicalAndMatrixTables,
  scanMlClassificationTables,
  scanTabularOutOfRangePValues,
  parseTablesFromText,
} = tsReq("../src/lib/forensics/clinical-tables.ts");
const {
  scanFieldMlBenchmarks,
  scanMlMccGmeanFbeta,
  scanMlConfusionMatrix,
  scanMlBoundedMetricVariance,
} = tsReq("../src/lib/forensics/field-ml-benchmarks.ts");

test("MCP route exposes logicChecks in audit_paper and wires scanFieldMlBenchmarks into scan_tables", () => {
  const routeSrc = fs.readFileSync(
    path.resolve("src/app/api/mcp/route.ts"),
    "utf8",
  );
  assert.match(
    routeSrc,
    /advancedChecks:\s*report\.advancedChecks,\s*\n\s*logicChecks:\s*report\.logicChecks,/,
    "audit_paper MCP response must include logicChecks alongside advancedChecks",
  );
  assert.match(
    routeSrc,
    /\.\.\.scanFieldMlBenchmarks\(text\),/,
    "scan_tables MCP handler must invoke scanFieldMlBenchmarks(text)",
  );
});

test("scanMlMccGmeanFbeta catches prevalence-free MCC sign impossibility on abbreviated headers (10.3390/s20092649 Table 5)", () => {
  const tbl = [
    "Table 5. Performance comparison",
    "Model | Ac (%) | Sn (%) | Sp (%) | MCC (%)",
    "---|---|---|---|---",
    "Without GL | 97 | 75 | 82 | 64",
    "BP | 45 | 8 | 74 | 52",
    "Clean Good | 89 | 90 | 88 | 78",
    "Clean Neg | 42 | 40 | 45 | -15",
  ].join("\n");

  const hits = scanMlMccGmeanFbeta(tbl);
  const signHits = hits.filter((f) => /MCC sign contradicts/i.test(f.label));
  assert.equal(signHits.length, 1, `Expected 1 MCC sign violation, got: ${JSON.stringify(hits)}`);
  assert.match(signHits[0].excerpt, /\bBP\b/);
  assert.equal(signHits[0].severity, "CRITICAL");
});

test("scanMlConfusionMatrix catches exact zero-error counts contradicting sub-100% metrics on pipe tables (10.32604/csse.2023.025705 Table 1)", () => {
  const tbl = [
    "Table 1. Confusion matrix metrics",
    "| Model | TP | TN | FP | FN | Precision | F1 | Accuracy | Specificity |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    "| MSI-ResNet | 97 | 91 | 0 | 0 | 99.5 | 99.8 | 99.7 | 99.8 |",
    "| Exact-Zero | 97 | 91 | 0 | 0 | 100.0 | 100.0 | 100.0 | 100.0 |",
    "| Benign-Slack | 90 | 88 | 2 | 3 | 98.2 | 97.5 | 97.5 | 97.5 |",
  ].join("\n");

  const hits = scanMlConfusionMatrix(tbl);
  const msiHits = hits.filter((f) => f.excerpt.includes("MSI-ResNet"));
  assert.equal(msiHits.length, 4, `Expected 4 zero-error violations for MSI-ResNet, got ${msiHits.length}`);
  assert.ok(msiHits.every((f) => f.severity === "CRITICAL"));
  assert.equal(
    hits.filter((f) => f.excerpt.includes("Exact-Zero") || f.excerpt.includes("Benign-Slack")).length,
    0,
    "Clean exact-100% and within-slack rows must not be flagged",
  );
});

test("scanMlClassificationTables handles abbreviated headers, snake_case headers, >1 bounds, zero-recall+pos-precision, and Ac outside [Sn, Sp]", () => {
  // 10.3390/s20092649 Table 5 (Ac=97% > max(Sn=75%, Sp=82%))
  const s2009T5 = [
    "Table 5. Classification results",
    "Model\tAc (%)\tSn (%)\tSp (%)\tMCC (%)",
    "Without GL\t97\t75\t82\t64",
    "Clean\t80\t75\t85\t60",
  ].join("\n");
  const t5Hits = scanMlClassificationTables(parseTablesFromText(s2009T5));
  assert.equal(
    t5Hits.filter((f) => /accuracy outside \[Sens, Spec\]/i.test(f.label)).length,
    1,
    "Expected abbreviated Ac outside [Sn, Sp] to be caught",
  );

  // 10.3390/s20092649 Table 6 (Pre=95%, Rec=98%, F1=99% > 96.48%)
  const s2009T6 = [
    "Table 6. Classifiers",
    "Classifier\tPre (%)\tRec (%)\tF1 (%)",
    "RF\t95\t98\t99",
    "Clean\t95\t98\t96.5",
  ].join("\n");
  const t6Hits = scanMlClassificationTables(parseTablesFromText(s2009T6));
  assert.equal(t6Hits.filter((f) => /F1 exceeds harmonic/i.test(f.label)).length, 1);

  // 10.3390/s21248219 Table 3 (Pr=92.40, Sn/Re=80.25, F1S=95.09)
  const s2124T3 = [
    "Table 3. CDR performance",
    "Method | Pr (%) | Sn/Re (%) | F1S (%) | Sp (%)",
    "---|---|---|---|---",
    "CDR-orig | 92.40 | 80.25 | 95.09 | 96.10",
    "CDR-clean | 92.40 | 80.25 | 85.90 | 96.10",
  ].join("\n");
  const t3Hits = scanMlClassificationTables(parseTablesFromText(s2124T3));
  assert.equal(t3Hits.filter((f) => /F1 exceeds harmonic/i.test(f.label)).length, 1);

  // 10.56294/digi2026309 Fig 1 (avg_precision, avg_recall, avg_f1_score: >1 bounds & P>0 with R=0)
  const digi = [
    "Figure 1. Crawler summary",
    "crawler\tavg_precision\tavg_recall\tavg_f1_score",
    "Semantic-Best\t0.880\t2.650\t1.320",
    "Semantic-BFS\t0.6758\t0.0\t0.0",
    "Baseline\t0.750\t0.800\t0.774",
  ].join("\n");
  const digiHits = scanMlClassificationTables(parseTablesFromText(digi));
  assert.equal(
    digiHits.filter((f) => /outside valid \[0, 1\]/i.test(f.label)).length,
    2,
    "Expected avg_recall=2.650 and avg_f1_score=1.320 to be flagged as out-of-range",
  );
  assert.equal(
    digiHits.filter((f) => /positive Precision alongside zero Recall/i.test(f.label)).length,
    1,
    "Expected Semantic-BFS P=0.6758 with R=0.0 to be flagged",
  );

  // Chemistry anti-FP guard: short element symbols Ac/Pr/Sn without ML context or F1/MCC must not fire
  const chemTbl = [
    "Table 2. Trace element concentrations (ppm)",
    "Sample\tAc\tPr\tSn",
    "S1\t4.2\t12.5\t8.1",
  ].join("\n");
  assert.equal(scanMlClassificationTables(parseTablesFromText(chemTbl)).length, 0);
});

test("scanTabularOutOfRangePValues flags p-Value = 1.23 (10.3390/s20092649 Table 8) while ignoring -log10(p) and integer tables", () => {
  const s2009T8 = [
    "Table 8. Statistical significance",
    "Method\tAccuracy (%)\tp-Value",
    "Proposed\t98.2\t0.0002",
    "SVM\t94.1\t0.0003",
    "NaiveBayes\t88.0\t1.23",
  ].join("\n");
  const pHits = scanTabularOutOfRangePValues(parseTablesFromText(s2009T8));
  assert.equal(pHits.length, 1);
  assert.match(pHits[0].reported, /1\.23/);

  // Must also surface via top-level scanClinicalAndMatrixTables
  const topHits = scanClinicalAndMatrixTables(s2009T8).findings;
  assert.ok(topHits.some((f) => /p-value outside \[0, 1\]/i.test(f.label)));

  // Anti-FP: -log10(p-value), scientific notation, and valid [0,1] p-values must not fire
  const safeTables = [
    "Table A",
    "Gene\t-log10(p-value)\tp-Value",
    "G1\t4.52\t0.00003",
    "G2\t2.10\t1.23e-4",
    "G3\t0.50\t0.316",
  ].join("\n");
  assert.equal(scanTabularOutOfRangePValues(parseTablesFromText(safeTables)).length, 0);
});

test("scanMlBoundedMetricVariance catches Bhatia-Davis impossible SSIM = 0.999 +/- 0.075 (10.56294/mw2025838 Table 5)", () => {
  const mw = [
    "Table 5. Reconstruction quality",
    "Model | PSNR (dB) | SSIM | Dice",
    "---|---:|---|---",
    "SRDenseNet | 38.4 ± 1.2 | 0.999 ± 0.075 | 0.920 ± 0.030",
    "CleanNet | 36.1 ± 1.5 | 0.950 ± 0.050 | 0.995 ± 0.015",
  ].join("\n");

  const hits = scanMlBoundedMetricVariance(mw);
  assert.equal(hits.length, 1, `Expected 1 SSIM Bhatia-Davis violation, got: ${JSON.stringify(hits)}`);
  assert.match(hits[0].excerpt, /SRDenseNet/);
  assert.match(hits[0].reported, /0\.999 ± 0\.075/);

  // Must also surface via scanFieldMlBenchmarks
  const allMl = scanFieldMlBenchmarks(mw);
  assert.ok(allMl.some((f) => /Bhatia–Davis ceiling/i.test(f.label)));

  // Anti-FP: SEM table must be skipped
  const semTbl = [
    "Table 6. Mean ± SEM",
    "Model\tSSIM (Mean ± SEM)",
    "M1\t0.999 ± 0.075",
  ].join("\n");
  assert.equal(scanMlBoundedMetricVariance(semTbl).length, 0);
});
