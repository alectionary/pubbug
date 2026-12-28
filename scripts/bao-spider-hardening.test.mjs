import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { runLogicChecks } = tsReq("../src/lib/forensics/logic-checks.ts");
const { scanClinicalAndMatrixTables } = tsReq("../src/lib/forensics/clinical-tables.ts");
const { scanPhysParticleFitStats } = tsReq("../src/lib/forensics/field-physics-astro.ts");
const { scanGenomicsAccessions } = tsReq("../src/lib/forensics/genomics-qc.ts");
const { scanNumbers } = tsReq("../src/lib/forensics/numbers.ts");

test("1. logic-checks: skips Cell Press CFF control-char scientific notation p-values while catching genuine p > 1", () => {
  const cellPressFpText = [
    "Fisher's exact test p = 1.02e\u000304; Pearson's Chi-squared test p = 1.26e\u000304.",
    "Immune desert was associated with CL (p = 2.15e\u000310; 1.69e\u000310).",
    "ALT+ phenotype in HR-NBL (p = 8.6e\u0000 3) and REM following MMT-GD2 (p = 1.4e\u0000 12).",
    "Survival probability association p=1.3-10 in outcomes.",
  ].join("\n");
  const fpHits = runLogicChecks(cellPressFpText).filter(
    (f) => f.detector === "impossible_metric_bound",
  );
  assert.equal(fpHits.length, 0, `Expected 0 FPs on CFF control-char sci notation, got: ${JSON.stringify(fpHits)}`);

  const tpHits = runLogicChecks("Wilcoxon rank-sum test yielded p = 1.45 between arms.").filter(
    (f) => f.detector === "impossible_metric_bound",
  );
  assert.equal(tpHits.length, 1, "Genuine out-of-range p = 1.45 must still be flagged");
});

test("2. clinical-tables: aligns multi-line (N=...) headers missing a leading label cell while preserving true count/percent mismatches", () => {
  const jamaTable1Clean = [
    "Table 1. Characteristics of the development and external validation populations.",
    "Characteristic",
    "(N=761)\t(N=468)\t(N=293)\t(N=743)\t(N=592)\t(N=151)",
    "African-American – no. (%)\t33 (4.3%)\t16 (3.4%)\t17 (5.8%)\t95 (13%)\t70 (12%)\t25 (17%)",
    "Positive family history – no. (%)\t206 (27%)\t116 (25%)\t90 (31%)\t212 (29%)\t164 (28%)\t48 (32%)",
    "Previous negative biopsy – no. (%)\t163 (21%)\t127 (27%)\t36 (12%)\t247 (33%)\t229 (39%)\t18 (12%)",
    "Abnormal DRE – no. (%)\t104 (14%)\t38 (8.1%)\t66 (23%)\t139 (19%)\t88 (15%)\t51 (34%)",
  ].join("\n");
  const cleanHits = scanClinicalAndMatrixTables(jamaTable1Clean).findings.filter(
    (f) => f.detector === "clinical_rct_2x2",
  );
  assert.equal(cleanHits.length, 0, `Expected 0 FPs on shifted multi-line N headers, got: ${JSON.stringify(cleanHits)}`);

  const jamaTable1Buggy = [
    "Table 1. Characteristics of the cohorts.",
    "Characteristic",
    "(N=761)\t(N=468)\t(N=293)",
    "African-American – no. (%)\t33 (4.3%)\t16 (3.4%)\t17 (5.8%)",
    "Abnormal DRE – no. (%)\t104 (14%)\t95 (8.1%)\t66 (23%)",
  ].join("\n");
  const buggyHits = scanClinicalAndMatrixTables(jamaTable1Buggy).findings.filter(
    (f) => f.detector === "clinical_rct_2x2",
  );
  assert.equal(buggyHits.length, 1, "True shifted-table mismatch 95/468 = 20.3% vs 8.1% must still be flagged");
});

test("3. field-physics-astro: suppresses biomedical Cancer Genome Atlas / Figure B tumor-volume FPs while preserving HEP branching-fraction TPs", () => {
  const cancerImmunoFp = [
    "The Cancer Genome Atlas (TCGA) RNA-seq cohort was analyzed for UBA1 and CD8+ T cells.",
    "Figure 4. UBA1 inhibition synergizes with anti-PD-1 therapy to control tumor growth.",
    "A\tB\tC",
    "700\t3,000\tVehicle",
    "600\t2,000\tα-PD-1",
    "500\t1,500\tTAK-243",
  ].join("\n");
  const fpHits = scanPhysParticleFitStats(cancerImmunoFp);
  assert.equal(fpHits.length, 0, `Expected 0 FPs on cancer immunology tumor plot, got: ${JSON.stringify(fpHits)}`);

  const hepTp = [
    "PDG branching fractions for B+ meson decay modes at LHCb (GeV):",
    "Decay Mode\tBR",
    "B+ -> J/psi K+\t1.35",
    "B+ -> D0 pi+\t0.42",
  ].join("\n");
  const tpHits = scanPhysParticleFitStats(hepTp);
  assert.ok(tpHits.length >= 1, "Genuine HEP branching fraction BR = 1.35 must still be flagged");
});

test("4. genomics-qc: ignores PDF Key Resources Table cell concatenation of valid GEO/SRA accessions while flagging genuine malformed accessions", () => {
  const pdfConcatText =
    "Deposited data\nGEO: GSE247951GSA database: HRA003419\nSRA: SRR12345678RRID: CVCL_1569";
  const fpHits = scanGenomicsAccessions(pdfConcatText);
  assert.equal(fpHits.length, 0, `Expected 0 FPs on PDF cell-concatenated valid accessions, got: ${JSON.stringify(fpHits)}`);

  const tpHits = scanGenomicsAccessions("Sequencing reads were deposited in GEO: GSX123456.");
  assert.equal(tpHits.length, 1, "Genuine malformed prefix GSX123456 must still be flagged");
});

test("5. numbers: catches header-level (%) table cells like 94.4 (134/144) with sibling-row consistency guard", () => {
  const table2Tp = [
    "Table 2. Performance of MPS2 and sMPS2 models in the validation cohort.",
    "Model\tSensitivity (%)\tSpecificity (%)\tNegative Predictive Value (%)\tPositive Predictive Value (%)",
    "MPS\t95.0\t23.0 (136/592)\t94.4 (134/144)\t23.9 (143/599)",
    "MPS2\t95.0\t37.0 (219/592)\t96.5 (219/227)\t27.7 (143/516)",
  ].join("\n");
  const tpHits = scanNumbers(table2Tp);
  assert.equal(tpHits.length, 1, `Expected 1 mismatch on 94.4 (134/144), got: ${JSON.stringify(tpHits)}`);
  assert.equal(tpHits[0].excerpt, "94.4 (134/144)");

  // Negative control: non-percentage table without consistent sibling pct (k/n) cells
  const nonPctTable = [
    "Table 1. Score summary (units: points).",
    "Group\tScore\tFraction",
    "Arm A\t42.0 (10/50)\t18.5 (3/40)",
  ].join("\n");
  const fpHits = scanNumbers(nonPctTable);
  assert.equal(fpHits.length, 0, "Tables without (%) header and sibling consistency must not fire");
});
