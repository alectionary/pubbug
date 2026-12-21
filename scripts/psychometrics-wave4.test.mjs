import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeOneFacetG,
  computeOneFacetPhi,
  computeIrt2PlMaxInfo,
  computeIrtSeFromInfo,
  computeBiserialFromPointBiserial,
  computeTScoreFromZ,
  computeIqFromZ,
  scanGTheory,
  scanIrtBounds,
  scanCttItemAnalysis,
  scanNormScales,
  scanPsychometricsWave4,
} = tsReq("../src/lib/forensics/psychometrics-wave4.ts");

test("Pure psychometric wave-4 math helpers satisfy textbook identities", () => {
  assert.ok(Math.abs(computeOneFacetG(0.8, 0.4, 2) - 0.8) < 1e-9);
  assert.ok(Math.abs(computeOneFacetPhi(0.8, 0.2, 0.4, 2) - 0.8 / 1.1) < 1e-9);
  assert.ok(computeOneFacetPhi(0.8, 0.2, 0.4, 2) <= computeOneFacetG(0.8, 0.4, 2));
  assert.ok(Number.isNaN(computeOneFacetG(-0.1, 0.4, 2)));
  assert.ok(Number.isNaN(computeOneFacetPhi(0.8, 0.2, 0.4, 0)));

  assert.ok(Math.abs(computeIrt2PlMaxInfo(2.0, 1.0) - 1.0) < 1e-9);
  assert.ok(Math.abs(computeIrt2PlMaxInfo(1.0, 1.702) - (1.702 * 1.702) / 4) < 1e-9);
  assert.ok(Number.isNaN(computeIrt2PlMaxInfo(0, 1.0)));

  assert.ok(Math.abs(computeIrtSeFromInfo(4.0) - 0.5) < 1e-9);
  assert.ok(Number.isNaN(computeIrtSeFromInfo(0)));

  const bis50 = computeBiserialFromPointBiserial(0.4, 0.5);
  assert.ok(Math.abs(bis50 - 0.4 * Math.sqrt(Math.PI / 2)) < 1e-6);
  assert.ok(Math.abs(bis50) > Math.abs(0.4) * 1.253);
  assert.ok(Number.isNaN(computeBiserialFromPointBiserial(0.4, 0)));

  assert.equal(computeTScoreFromZ(1.5), 65);
  assert.equal(computeTScoreFromZ(-2.0), 30);
  assert.equal(computeIqFromZ(1.0), 115);
  assert.equal(computeIqFromZ(-1.0), 85);
});

test("psych_g_theory: flags Phi > G across column tables, row tables, and prose (positive)", () => {
  const colTable = [
    "Table 2. Generalizability and Decision Study",
    "No. of Problems\tG-Coefficient\tPhi-Coefficient",
    "4\t0.72\t0.65",
    "6\t0.74\t0.81",
  ].join("\n");
  const hitsCol = scanGTheory(colTable);
  assert.equal(hitsCol.length, 1);
  assert.equal(hitsCol[0]?.detector, "psych_g_theory");
  assert.equal(hitsCol[0]?.severity, "CRITICAL");

  const rowTable = [
    "Table 3. D-Study summary",
    "G-coefficient\t0.793",
    "SEM relative\t3.55",
    "Phi-coefficient\t0.896",
  ].join("\n");
  const hitsRow = scanGTheory(rowTable);
  assert.equal(hitsRow.length, 1);
  assert.equal(hitsRow[0]?.detector, "psych_g_theory");

  const prose =
    "In the Generalizability Theory D-study, the 10-observation portfolio yielded a G coefficient of 0.77 and a Phi coefficient of 0.88.";
  const hitsProse = scanGTheory(prose);
  assert.equal(hitsProse.length, 1);
  assert.equal(hitsProse[0]?.detector, "psych_g_theory");
});

test("psych_g_theory: flags G-study variance % sum != 100% and VC/sum(VC) mismatch across panels (positive & negative)", () => {
  const badSum = [
    "Table 1. G-study Variance Components",
    "Effect\tVariance Component (VC)\tPercent Variance",
    "p (Person)\t180.529\t68.13",
    "i (Problem)\t0.248\t0.07",
    "c (Category)\t24.080\t6.40",
    "Residual (pic,e)\t114.500\t30.50",
    "Total\t319.357\t100.00",
  ].join("\n");
  const hitsSum = scanGTheory(badSum);
  assert.ok(hitsSum.some((f) => f.label.includes("do not sum to 100%")));

  const badRatio = [
    "Table 1. Generalizability Theory G-study",
    "Variance component\tVariance\tTotal variance (%)",
    "Resident\t0.80\t26.9",
    "Faculty rater\t0.13\t10.8",
    "EPA title\t0.05\t4.2",
    "Residual variance\t0.21\t58.1",
  ].join("\n");
  const hitsRatio = scanGTheory(badRatio);
  assert.ok(hitsRatio.some((f) => f.label.includes("contradicts variance component ratio")));

  const validMultiPanel = [
    "Table 2. G-study p x i x r design",
    "Source of Variation\tdf\tEstimated Variance Component\t% of Total Variance",
    "Student as raters\t\t\t",
    "Group (P)\t9\t0.093\t6.65",
    "Item (I)\t5\t0.119\t8.48",
    "Rater (R)\t9\t0.051\t3.67",
    "Residual (PIR, e)\t355\t1.139\t81.20",
    "Total\t378\t1.402\t100.00",
    "Teacher as raters\t\t\t",
    "Group (P)\t9\t0.157\t10.94",
    "Item (I)\t5\t0.036\t2.53",
    "Residual (PIR, e)\t180\t1.242\t86.53",
    "Total\t194\t1.435\t100.00",
  ].join("\n");
  assert.equal(scanGTheory(validMultiPanel).length, 0);

  const mixedAndNegVc = [
    "Table 4. Generalizability Theory G-study",
    "Effects\tVariance\t%VC",
    "i/individual\tMixed\t33.9",
    "r/rater\t0.090\t0.3",
    "i/item\t0.001\t3.0",
    "Residual, e\t0.180\t62.8",
    "",
    "Table 5. Generalizability Theory G-study negative VC clamp",
    "Effects\tVariance component (SE)\t%VC",
    "EPA (e)\t−0.002 (0.090)\t0.0",
    "Rater (r)\t0.044 (4.763)\t15.4",
    "Item (i)\t0.008 (0.308)\t2.8",
    "e × r\t0.011 (0.087)\t3.8",
    "e × i\t−0.006 (0.024)\t0.0",
    "r × i\t0.021 (0.083)\t7.3",
    "e × r × i, error\t0.210 (0.014)\t73.4",
  ].join("\n");
  assert.equal(scanGTheory(mixedAndNegVc).length, 0);

  const dStudyReplay = [
    "Table 6. p x i Generalizability Theory D-study results",
    "Domain\tItems\tσ 2 ( P )\tσ 2 (δ)\tσ 2 (Δ)\tEρ 2\tΦ",
    "Physical domain\t7\t0.218\t0.130\t0.182\t0.626\t0.545",
    "Psychological domain\t6\t0.431\t0.148\t0158\t0.744\t0.731",
  ].join("\n");
  const hitsReplay = scanGTheory(dStudyReplay);
  assert.equal(hitsReplay.length, 1);
  assert.ok(hitsReplay[0]?.label.includes("Psychological domain"));
});

test("psych_irt_bounds: flags GRM threshold inversions, out-of-range 3PL c, 2PL I_max, and SE(theta) (positive)", () => {
  const badGrm = [
    "Table 2. Samejima Graded Response Model (GRM) item parameters",
    "Item\tDiscrimination ( a )\tDifficulty 1 ( b 1 )\tDifficulty 2 ( b 2 )\tDifficulty 3 ( b 3 )",
    "Item 1\t2.10\t− 0.50\t0.40\t1.20",
    "Item 2\t1.95\t− 0.44\t− 0.99\t1.18",
  ].join("\n");
  const hitsGrm = scanIrtBounds(badGrm);
  assert.equal(hitsGrm.length, 1);
  assert.equal(hitsGrm[0]?.detector, "psych_irt_bounds");
  assert.equal(hitsGrm[0]?.severity, "CRITICAL");

  const bad3Pl = [
    "Table 3. 3PL IRT parameter estimates",
    "Item\ta\tb\tc",
    "Q1\t1.45\t-0.30\t0.21",
    "Q2\t1.20\t0.15\t1.25",
  ].join("\n");
  const hits3Pl = scanIrtBounds(bad3Pl);
  assert.equal(hits3Pl.length, 1);
  assert.ok(hits3Pl[0]?.label.includes("guessing parameter c"));

  const bad2PlInfo = [
    "Table 4. 2PL IRT peak item information",
    "Item\ta\tMax Info",
    "I1\t2.00\t1.00",
    "I2\t1.00\t0.724",
    "I3\t1.50\t2.40",
  ].join("\n");
  const hitsInfo = scanIrtBounds(bad2PlInfo);
  assert.equal(hitsInfo.length, 1);
  assert.ok(hitsInfo[0]?.label.includes("peak item information"));

  const badTifSe = [
    "Table 5. IRT Test Information and conditional SE",
    "Theta\tTest Information\tSE(θ)",
    "0.0\t16.00\t0.25",
    "1.0\t9.00\t0.55",
  ].join("\n");
  const hitsSe = scanIrtBounds(badTifSe);
  assert.equal(hitsSe.length, 1);
  assert.ok(hitsSe[0]?.label.includes("SE(θ) contradicts"));
});

test("psych_irt_bounds: skips PCM/RSM disordered thresholds, mirt intercepts, and alphabetical correlation matrices (negative)", () => {
  const pcmTable = [
    "Table 2. Generalized Partial Credit Model (GPCM) item thresholds",
    "Item\ta\tb1\tb2\tb3",
    "Item 1\t1.40\t0.65\t-0.20\t1.10",
  ].join("\n");
  assert.equal(scanIrtBounds(pcmTable).length, 0);

  const mirtIntercepts = [
    "Table 3. Graded Response Model (GRM) item parameters in mirt",
    "Item\ta\tb1\tb2\tb3",
    "Item 1\t1.80\t2.10\t0.55\t-1.40",
  ].join("\n");
  assert.equal(scanIrtBounds(mirtIntercepts).length, 0);

  const corrMatrix = [
    "Item Response Theory validation study. Table 4. Inter-item correlations.",
    "Var\tA\tB\tC\tD\tE",
    "H\t-0.68\t-0.67\t-0.70\t-0.68\t-0.72",
  ].join("\n");
  assert.equal(scanIrtBounds(corrMatrix).length, 0);

  const sideBySideGrm = [
    "Graded Response Model (GRM) item parameters across two scales.",
    "\tb 1\tb 2\tb 3\tb 4\tα\t\tb 1\tb 2\tb 3\tb 4\tα",
    "Item 1\t−2.25\t−0.78\t−0.06\t0.85\t2.19\tItem 1\t−2.25\t−1.01\t0.43\t1.55\t1.70",
    "Item 5\t−1.84\t−0.94\t−0.05\t0.91\t2.43\tItem 5\t−1.87\t−0.94\t−0.05\t−0.95\t2.99",
  ].join("\n");
  const hitsSide = scanIrtBounds(sideBySideGrm);
  assert.equal(hitsSide.length, 1);
  assert.ok(hitsSide[0]?.reported.includes("-0.95"));

  const regressionStepTable = [
    "Samejima Graded Response Model was estimated in supplement. Table 8. Predictive (criterion-related) validity; outcome: attitudes.",
    "\tStep 1\tStep 2\tStep 1\tStep 2",
    "Gender\t0.002\t−0.011\t−0.081\t−0.095*",
    "F\t29.164**\t34.300**\t9.837**\t8.810**",
  ].join("\n");
  assert.equal(scanIrtBounds(regressionStepTable).length, 0);
});

test("psych_ctt_item_analysis: flags D != P_upper - P_lower and biserial vs point-biserial contradictions (positive & negative)", () => {
  const badCtt = [
    "Table 1. Classical Test Theory MCQ difficulty index and discrimination index",
    "Item\tP_upper\tP_lower\tD\tDifficulty index (p)\tPoint-biserial\tBiserial",
    "Q1\t0.85\t0.45\t0.40\t0.65\t0.40\t0.51",
    "Q2\t0.80\t0.50\t0.55\t0.65\t0.40\t0.51",
    "Q3\t0.70\t0.30\t0.40\t0.50\t0.40\t0.35",
    "Q4\t0.70\t0.30\t0.40\t0.50\t0.40\t-0.50",
    "Q5\t0.70\t0.30\t0.40\t0.50\t0.40\t0.72",
  ].join("\n");
  const hits = scanCttItemAnalysis(badCtt);
  assert.equal(hits.length, 4);
  assert.ok(hits.every((f) => f.detector === "psych_ctt_item_analysis"));
  assert.ok(hits.some((f) => f.label.includes("Q2")));
  assert.ok(hits.some((f) => f.label.includes("Q3") && f.label.includes("1.253")));
  assert.ok(hits.some((f) => f.label.includes("Q4") && f.label.includes("opposite signs")));
  assert.ok(hits.some((f) => f.label.includes("Q5") && f.label.includes("difficulty p")));

  const validCtt = [
    "Table 1. MCQ difficulty index and discrimination index",
    "Item\tUpper group (%)\tLower group (%)\tDI\tDifficulty index (p)\tr_pb\tr_bis",
    "Q1\t84%\t44%\t0.40\t0.64\t0.35\t0.45",
  ].join("\n");
  assert.equal(scanCttItemAnalysis(validCtt).length, 0);
});

test("psych_norm_scales: flags T-score/z-score/IQ contradictions while skipping DXA BMD, SD=16, and normalized transforms (positive & negative)", () => {
  const badNormTable = [
    "Table 2. Neuropsychological normative scores (Wechsler M=100, SD=15)",
    "Subtest\tz-score\tT-score\tFSIQ",
    "Memory\t-1.50\t35.0\t77.5",
    "Attention\t1.00\t40.0\t115.0",
    "Speed\t-1.20\t48.0\t82.0",
    "Reasoning\t1.00\t60.0\t130.0",
  ].join("\n");
  const hits = scanNormScales(badNormTable);
  assert.equal(hits.length, 2);
  assert.ok(hits.every((f) => f.detector === "psych_norm_scales"));
  assert.ok(hits.some((f) => f.label.includes("Speed")));
  assert.ok(hits.some((f) => f.label.includes("Reasoning")));

  const badTiq = [
    "Table 3. Standard score summary",
    "Domain\tT-score\tFSIQ",
    "Composite\t65.0\t105.0",
  ].join("\n");
  assert.equal(scanNormScales(badTiq).length, 1);

  const badProse =
    "Participants averaged a T-score of 68.5 (z-score = 0.80) on the anxiety inventory.";
  assert.equal(scanNormScales(badProse).length, 1);

  const dxaPaper = [
    "Dual-energy X-ray absorptiometry (DXA) lumbar spine bone mineral density (BMD) in osteoporosis.",
    "Site\tz-score\tT-score",
    "Femoral neck\t-0.8\t-2.4",
  ].join("\n");
  assert.equal(scanNormScales(dxaPaper).length, 0);

  const areaNormalized = [
    "Table 4. Normalized area transformation from percentile ranks to T-scores",
    "Scale\tz-score\tT-score",
    "Raw\t1.20\t56.0",
  ].join("\n");
  assert.equal(scanNormScales(areaNormalized).length, 0);

  const cattellIq = [
    "Cattell Culture Fair IQ (SD = 16) scores.",
    "Group\tz-score\tIQ",
    "A\t2.00\t132",
  ].join("\n");
  assert.equal(scanNormScales(cattellIq).length, 0);

  const tStatDf = [
    "Table 3. Group comparison T-score and z-score statistics.",
    "Domain\tZ Score (Standard Deviation)\tT Score (degrees of freedom)\tProbability",
    "Emotion\t-1.20\t12.5 (45)\t0.001",
  ].join("\n");
  assert.equal(scanNormScales(tStatDf).length, 0);
});

test("scanPsychometricsWave4 orchestrator and pure-MIT zero-dep source check", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "src/lib/forensics/psychometrics-wave4.ts"),
    "utf8",
  );
  const imports = [...src.matchAll(/^\s*import\s+[\s\S]*?from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  assert.deepEqual(imports, ["./advanced"]);
  assert.equal(scanPsychometricsWave4("").length, 0);
  assert.equal(scanPsychometricsWave4("short text").length, 0);
});
