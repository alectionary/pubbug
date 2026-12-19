import test from "node:test";
import assert from "node:assert/strict";
import { require as tsReq } from "./load-engine.mjs";

const {
  nMoments,
  cfaDf,
  srmrToRmsea,
  rmseaToSrmr,
  computeRmsea,
  computeCfi,
  computeTli,
  isTriangularNumber,
  scanSemFitIndices,
} = tsReq("../src/lib/forensics/sem-fit.ts");
const { runLogicChecks } = tsReq("../src/lib/forensics/logic-checks.ts");

test("MIT cosminfit-py helpers compute exact CFA df, moments, and population SRMR-RMSEA mapping", () => {
  assert.equal(nMoments(10), 55);
  assert.equal(nMoments(10, "offdiag"), 45);
  assert.equal(cfaDf(4, 1), 2);
  assert.equal(cfaDf(10, 2), 34);
  assert.ok(Math.abs(srmrToRmsea(0.08, 4, 2) - 0.1788854) < 1e-5);
  assert.ok(Math.abs(rmseaToSrmr(0.06, 10, cfaDf(10, 1)) - 0.0478634) < 1e-5);
  assert.ok(Math.abs(computeRmsea(120, 50, 200) - 0.083876) < 1e-5);
  assert.equal(computeCfi(40, 50, 500, 66), 1);
  assert.ok(computeTli(40, 50, 500, 66) > 1);
});

test("sem-fit detects RMSEA mismatch from chi2, df, N and impossible CFI/SRMR/df bounds", () => {
  const badRmsea =
    "Confirmatory factor analysis (N = 200) showed acceptable fit: χ²(50) = 180.0, CFI = 0.94, RMSEA = 0.042, SRMR = 0.05.";
  // True ML RMSEA = sqrt((180 - 50) / (50 * 199)) = 0.1143 vs reported 0.042
  const hits = scanSemFitIndices(badRmsea);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detector, "sem_fit_algebra");
  assert.equal(hits[0].severity, "CRITICAL");
  assert.ok(hits[0].computed.includes("0.1143"));

  const impossibleBounds =
    "The structural equation model yielded CFI = 1.08, TLI = 1.03, RMSEA = -0.02, SRMR = 0.04, df = -3.";
  const boundHits = scanSemFitIndices(impossibleBounds);
  assert.equal(boundHits.length, 3);
  assert.ok(boundHits.some((h) => h.reported.includes("CFI = 1.08")));
  assert.ok(boundHits.some((h) => h.reported.includes("RMSEA = -0.02")));
  assert.ok(boundHits.some((h) => h.reported.includes("df = -3")));
  // TLI = 1.03 must NOT be flagged
  assert.ok(!boundHits.some((h) => h.reported.includes("TLI")));
});

test("sem-fit negative controls: skips valid ML, robust/WLSMV/MLR, multi-group invariance, and delta indices", () => {
  const validMl =
    "CFA (N = 200): χ²(50) = 120.0, CFI = 0.96, TLI = 1.02, RMSEA = 0.084, SRMR = 0.04.";
  assert.equal(scanSemFitIndices(validMl).length, 0);

  const robustWlsmv =
    "Ordinal CFA estimated with WLSMV (N = 200) yielded scaled χ²(50) = 180.0, CFI = 0.94, RMSEA = 0.042.";
  assert.equal(scanSemFitIndices(robustWlsmv).length, 0);

  const multiGroup =
    "Multi-group measurement invariance (configural model, N = 400): χ²(100) = 240.0, RMSEA = 0.084, ΔCFI = -0.008, ΔRMSEA = -0.004.";
  assert.equal(scanSemFitIndices(multiGroup).length, 0);

  // Must NOT parse "DF = 2" out of "CMIN/DF = 2.97" or "χ2/df = 1.51" (real clean control PMC11685486)
  const cminDfProse =
    "Confirmatory factor analysis (N = 408) yielded χ2 = 1036.92, RMSEA = 0.07, TLI = 0.905, CFI = 0.918, and CMIN/DF = 2.97.";
  assert.equal(scanSemFitIndices(cminDfProse).length, 0);
});

test("sem-fit Phase 1.5 detects RMSEA outside 90% CI, Bartlett non-triangular df, and tabular CMIN/DF, AGFI>GFI, NFI>CFI, and RMSEA mismatches", () => {
  assert.equal(isTriangularNumber(300), true); // 25 * 24 / 2
  assert.equal(isTriangularNumber(406), true); // 29 * 28 / 2
  assert.equal(isTriangularNumber(404), false);

  // 1. RMSEA outside its own 90% CI (PMC11218162) vs valid CI (PMC10653422)
  const badCi =
    "The SEM fit the data: RMSEA = 0.04, 90% CI [0.09; 0.16], SRMR = 0.03.";
  assert.equal(scanSemFitIndices(badCi).length, 1);
  assert.ok(scanSemFitIndices(badCi)[0].label.includes("confidence interval"));

  const validCi = "CFA fit: RMSEA = 0.02 (0.01–0.04), SRMR = 0.02.";
  assert.equal(scanSemFitIndices(validCi).length, 0);

  // 2. Bartlett's test of sphericity non-triangular df (PMC11371270 vs valid PMC9767661)
  const badBartlett =
    "Bartlett's Test of Sphericity\tApprox. Chi-Square\t76656.1\nDf\t404\nSig\t0.00";
  const bHits = scanSemFitIndices(badBartlett);
  assert.equal(bHits.length, 1);
  assert.equal(bHits[0].severity, "CRITICAL");
  assert.ok(bHits[0].computed.includes("378"));

  const validBartlett =
    "Bartlett's Test of Sphericity\tApprox. Chi-Square\t2623.895\nDf\t300\nSig.\t0.000";
  assert.equal(scanSemFitIndices(validBartlett).length, 0);

  // 3. Tabular χ²/df mismatch (PMC11163024)
  const badCminDf = [
    "Indices\tχ 2\tdf\tp-value\tCMIN/DF\tGFI\tRMSEA\tAGFI\tNFI\tIFI\tCFI",
    "98.72\t81\t0.05\t2.99\t0.97\t0.037\t0.96\t0.88\t0.98\t0.96",
  ].join("\n");
  const cminHits = scanSemFitIndices(badCminDf);
  assert.equal(cminHits.length, 1);
  assert.equal(cminHits[0].severity, "CRITICAL");
  assert.ok(cminHits[0].computed.includes("1.219"));

  // 4. Tabular AGFI > GFI impossibility (PMC10469053)
  const badAgfi = [
    "Model\tCMIN/DF\tGFI\tAGFI\tNFI\tIFI\tCFI\tRMSEA",
    "Hypothesis model\t2.0040\t0.8319\t0.8331\t0.8456\t0.8701\t0.8701\t0.0583",
    "Modified model\t1.9867\t0.9252\t0.9225\t0.9349\t0.9545\t0.9545\t0.0500",
  ].join("\n");
  const agfiHits = scanSemFitIndices(badAgfi);
  assert.equal(agfiHits.length, 1);
  assert.ok(agfiHits[0].label.includes("AGFI exceeds GFI"));

  // 5. Tabular NFI > CFI with impossible implied null df_0 (PMC10773059)
  const badNfiCfi = [
    "Fitting indexes\tχ 2\tdf\tχ 2 /df\tRMSEA\tGFI\tNFI\tCFI",
    "Cut value\t\t\t< 3\t< 0.1\t> 0.9\t> 0.9\t> 0.9",
    "Model 1\t655.60\t225\t2.914\t0.070\t0.930\t0.952\t0.948",
    "Model 2\t2640.61\t978\t2.700\t0.066\t0.943\t0.953\t0.962",
  ].join("\n");
  const nfiHits = scanSemFitIndices(badNfiCfi);
  assert.equal(nfiHits.length, 1);
  assert.ok(nfiHits[0].label.includes("NFI exceeds CFI"));

  // 6. Tabular RMSEA replay skips subgroup rows (Men/Women) but catches full-sample mismatch (PMC11218162 Table 1)
  const subgroupTable = [
    "Sample N = 526.",
    "Groups\tχ2\tdf\tTLI\tCFI\tRMSEA",
    "Men\t492.809\t206\t0.932\t0.944\t0.079",
    "Women\t588.138\t206\t0.928\t0.942\t0.079",
  ].join("\n");
  assert.equal(scanSemFitIndices(subgroupTable).length, 0);

  const badFullSampleTable = [
    "Study 2 (N = 379).",
    "Models\tχ2\tdf\tCFI\tTLI\tRMSEA\tSRMR",
    "Model 1\t235.500\t155\t0.99\t0.99\t0.04\t0.06",
    "Model 4\t5,224.882\t170\t0.88\t0.87\t0.31\t0.31",
  ].join("\n");
  const tblRmseaHits = scanSemFitIndices(badFullSampleTable);
  assert.ok(tblRmseaHits.some((h) => h.computed.includes("0.2805")));
  assert.ok(tblRmseaHits.some((h) => h.label.includes("incompatible null-model baselines")));
});

test("sem-fit completeness checks PCFI>CFI, nested CFA null-baseline consistency, Fornell-Larcker MSV/ASV, and WLSMV naive Δχ²", () => {
  // 1. PCFI > CFI and GFI > 1.0
  const badPcfi = [
    "Model\tCFI\tPCFI\tNFI\tPNFI\tGFI",
    "M1\t0.92\t0.96\t0.90\t0.70\t1.04",
  ].join("\n");
  const pcfiHits = scanSemFitIndices(badPcfi);
  assert.equal(pcfiHits.length, 2);
  assert.ok(pcfiHits.some((h) => h.label.includes("PCFI exceeds CFI")));
  assert.ok(pcfiHits.some((h) => h.label.includes("GFI exceeds 1.0")));

  // 2. Valid Mplus 6-model nested CFA table (PMC9548997) must NOT trigger nested null-baseline mismatch
  const validMplusNested = [
    "Model\tχ2\tdf\tχ2/df\tCFI\tTLI\tRMSEA\tSRMR",
    "6-factor\t199.81\t137\t1.46\t0.94\t0.92\t0.05\t0.06",
    "5-factor\t314.93\t142\t2.22\t0.83\t0.79\t0.08\t0.08",
    "1-factor\t596.77\t152\t3.93\t0.56\t0.50\t0.13\t0.11",
  ].join("\n");
  assert.equal(scanSemFitIndices(validMplusNested).length, 0);

  // 3. Fornell-Larcker ASV > MSV and cross-table MSV < r² (PMC11371270)
  const badFl = [
    "Constructs\tC.R\tAVE\tMSV\tASV",
    "eWOM\t0.822\t0.541\t0.289\t0.135",
    "TB\t0.930\t0.691\t0.120\t0.150",
    "FBI\t0.762\t0.518\t0.059\t0.039",
    "",
    "Constructs\teWOM\tTB\tFBI",
    "eWOM\t0.74",
    "TB\t0.254\t0.83",
    "FBI\t0.76\t0.273\t0.72",
  ].join("\n");
  const flHits = scanSemFitIndices(badFl);
  assert.ok(flHits.some((h) => h.label.includes("ASV exceeds MSV")));
  assert.ok(flHits.some((h) => h.label.includes("MSV contradicts squared correlation")));

  // 4. WLSMV naive Δχ² without DIFFTEST/Satorra-Bentler vs with DIFFTEST
  const naiveWlsmv =
    "Models were estimated with WLSMV in Mplus. Comparing nested models gave Δχ² = 14.2, df = 3, p < 0.01.";
  assert.equal(scanSemFitIndices(naiveWlsmv).length, 1);

  const properWlsmv =
    "Models were estimated with WLSMV in Mplus using DIFFTEST for nested comparisons (Δχ² = 14.2, df = 3, p < 0.01).";
  assert.equal(scanSemFitIndices(properWlsmv).length, 0);

  // 5. Shifted +1 JATS header omitting empty corner cell (PMC9239756) must NOT misalign χ2/df=1.44 onto GFI
  const shiftedCornerHeader = [
    "χ 2/df\tGFI\tAGFI\tRMSEA\tNFI\tRFI\tIFI\tTLI\tCFI",
    "Good standard\t<3\t>0.9\t>0.9\t<0.08\t>0.9\t>0.9\t>0.9\t>0.9\t>0.9",
    "Model\t1.44\t0.97\t0.97\t0.02\t0.97\t0.97\t0.99\t0.99\t0.99",
  ].join("\n");
  assert.equal(scanSemFitIndices(shiftedCornerHeader).length, 0);
});

test("sem-fit detects CAIC < BIC impossibility and cross-variable-set FIML BIC comparison (Fear et al. 2015)", () => {
  const fearTable1Valid = [
    "Table 1 Comparison of baseline models",
    "CAIC\t18196.00\t18137.85\t18152.94\t566.67\t562.75\t543.93",
    "BIC\t18140.00\t18102.85\t18114.94\t507.67\t524.75\t502.93",
  ].join("\n");
  assert.equal(scanSemFitIndices(fearTable1Valid).length, 0);

  const invertedCaicBic = [
    "Table 1 Comparison of baseline models",
    "CAIC\t498.10\t510.20",
    "BIC\t507.67\t524.75",
  ].join("\n");
  const icHits = scanSemFitIndices(invertedCaicBic);
  assert.equal(icHits.length, 2);
  assert.equal(icHits[0].detector, "sem_fit_algebra");

  const fearVarsetText =
    "In our structural equation modeling (SEM) framework, all expressed genes in the DSPR (7,411) and CEGS (8,810) datasets were added one at a time to all possible locations in the sex hierarchy GRN, and putative genes were identified by assessing model fit (BIC) compared to the baseline model.";
  const varsetHits = scanSemFitIndices(fearVarsetText);
  assert.equal(varsetHits.length, 1);
  assert.equal(varsetHits[0].detector, "sem_ic_comparability");
  assert.equal(varsetHits[0].severity, "HIGH");

  // Negative control: adding paths/edges among the SAME observed variables must NOT trigger sem_ic_comparability
  const nestedEdgesText =
    "In our SEM, all possible new paths between genes already in the baseline model were individually added and each model fit was compared to the baseline model using BIC.";
  assert.equal(scanSemFitIndices(nestedEdgesText).length, 0);
});

test("logic-checks detects Fear et al. (2015) FDR threshold contradiction and CAIC/AICc misdefinition without colliding distinct pipelines", () => {
  const fearText = [
    "Results: A gene was considered differentially expressed if an exonic region showed differential expression in the same direction for both control comparisons (Berlin and Canton S), with an FDR ≤ 0.05.",
    "Methods: CAIC is a small sample version of AIC which should be used when sample size is much smaller than the number of parameters being estimated.",
    "Methods: A gene was considered differentially expressed if it had an exonic region with a FDR ≤ 0.2 in both control comparisons.",
  ].join("\n\n");

  const hits = runLogicChecks(fearText);
  const detectors = new Set(hits.map((h) => h.detector));
  assert.ok(detectors.has("threshold_contradiction"));
  assert.ok(detectors.has("ic_definition_slip"));

  // Negative control: distinct pipelines (GGN FDR 0.2 vs differential expression FDR 0.05) must NOT trigger
  const distinctPipelines = [
    "Results: Differentially expressed genes in the dsx knockout were called at FDR ≤ 0.05.",
    "Methods: Graphical Gaussian network (GGN) edges were selected using an FDR cutoff of 0.2.",
  ].join("\n\n");
  const cleanHits = runLogicChecks(distinctPipelines).filter(
    (h) => h.detector === "threshold_contradiction",
  );
  assert.equal(cleanHits.length, 0);
});

test("parseTablesFromText terminates immediately on tab-only / whitespace-only empty table rows (PMC11053199 regression)", () => {
  const { parseTablesFromText, scanClinicalAndMatrixTables } = tsReq(
    "../src/lib/forensics/clinical-tables.ts",
  );
  const tabOnlyText = [
    "Table 1 Empty row regression",
    "\t\t",
    "ColA\tColB\tColC",
    "x\t1\t2",
    "   \t   ",
    "y\t3\t4",
  ].join("\n");
  const t0 = Date.now();
  const parsed = parseTablesFromText(tabOnlyText);
  const full = scanClinicalAndMatrixTables(tabOnlyText);
  assert.ok(Date.now() - t0 < 500, "parseTablesFromText should finish in <500ms");
  assert.equal(parsed.length, 1);
  assert.equal(full.tablesParsed, 1);
});
