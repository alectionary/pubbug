import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  scanSemPathTableCoherence,
  scanSemIndirectEffects,
  scanSemReliabilityBounds,
  scanPlsSemIdentities,
  scanEfaVarianceAlgebra,
  scanNormalityMomentBounds,
  scanCorrMatrixToPathReplay,
  scanCrossTablePartitionMoments,
  scanContingencySubBlockChi2,
  scanMixtureEnumerationTables,
  scanHarmanLowerBound,
  scanSemSmallIdentities,
} = tsReq("../src/lib/forensics/sem-advanced.ts");
const { scanSemFitIndices } = tsReq("../src/lib/forensics/sem-fit.ts");
const { auditMlCodeFiles } = tsReq("../src/lib/forensics/code-audit.ts");

test("Rank 1: Path-table coherence flags opposite sign, bad p, ratio outlier, and AMOS loop-closure failure while passing valid AMOS mixed tables", () => {
  const brokenLoop = [
    "Path estimate\tPath coefficient\tSE\tCR\tp",
    "X -> M\t0.45\t0.071\t8.72\t<0.001",
    "M -> Y\t0.38\t0.049\t6.35\t<0.001",
    "X -> Y\t0.21\t0.060\t9.80\t<0.001",
  ].join("\n");
  const loopHits = scanSemPathTableCoherence(brokenLoop);
  assert.equal(loopHits.length, 1);
  assert.ok(loopHits[0].label.includes("loop closure"));

  // Negative twin: exact same AMOS mixed standardized-beta / unstandardized-SE-CR with closing loop (C.R. = 3.93)
  const validLoop = [
    "Path estimate\tPath coefficient\tSE\tCR\tp",
    "X -> M\t0.45\t0.071\t8.72\t<0.001",
    "M -> Y\t0.38\t0.049\t6.35\t<0.001",
    "X -> Y\t0.21\t0.060\t3.93\t<0.001",
  ].join("\n");
  assert.equal(scanSemPathTableCoherence(validLoop).length, 0);

  // Opposite sign + bad p
  const signAndP = [
    "Path\tEstimate\tSE\tC.R.\tp",
    "A -> B\t-0.31\t0.074\t4.20\t0.001",
    "B -> C\t0.20\t0.165\t1.21\t0.003",
  ].join("\n");
  const spHits = scanSemPathTableCoherence(signAndP);
  assert.ok(spHits.some((h) => h.label.includes("opposite signs")));
  assert.ok(spHits.some((h) => h.label.includes("p-value inconsistent")));
});

test("Rank 2: Indirect-effect algebra flags CI-width/SE impossibility and CI-spanning-zero significance while passing valid BC bootstrap CI", () => {
  const badIndirect = [
    "Path estimate\tPath indirect\tSE.\t95% BC CI",
    "Lower\tUpper",
    "LT -> PWB -> TA\t0.12**\t0.01\t0.05\t0.18",
    "SOC -> PWB -> TA\t0.04*\t0.02\t-0.02\t0.10",
  ].join("\n");
  const hits = scanSemIndirectEffects(badIndirect);
  assert.ok(hits.some((h) => h.label.includes("CI width")));
  assert.ok(hits.some((h) => h.label.includes("CI spans zero")));

  const validIndirect = [
    "Path estimate\tPath indirect\tSE.\t95% BC CI",
    "Lower\tUpper",
    "LT -> PWB -> TA\t0.147**\t0.041\t0.078\t0.241",
  ].join("\n");
  assert.equal(scanSemIndirectEffects(validIndirect).length, 0);
});

test("Rank 3: Reliability bounds catch AVE>CR, Spearman-Brown ceiling, extreme k_min (PMC10561420), and Fornell-Larcker claim contradiction (PMC9239756)", () => {
  const badCrAve = [
    "Construct\tItems\tCR\tAVE",
    "BadFloor\t4\t0.60\t0.72",
    "BadCeil\t3\t0.92\t0.50",
    "ValidHS\t3\t0.626\t0.371",
  ].join("\n");
  const hits = scanSemReliabilityBounds(badCrAve);
  assert.equal(hits.length, 2);
  assert.ok(hits.some((h) => h.label.includes("AVE exceeds CR")));
  assert.ok(hits.some((h) => h.label.includes("k=3")));

  const pmc10561420 = [
    "CR\t0.903\t0.926\t0.838\t0.829\t0.902",
    "AVE\t0.70\t0.714\t0.52\t0.55\t0.070",
  ].join("\n");
  const kMinHits = scanSemReliabilityBounds(pmc10561420);
  assert.equal(kMinHits.length, 1);
  assert.ok(kMinHits[0].computed.includes("12"));

  const pmc9239756 = [
    "The results confirm that good discriminant validity was established.",
    "AVE\tPU\tTI\tOC",
    "PU\t0.860\t0.927",
    "TI\t0.702\t0.722\t0.838",
    "OC\t0.627\t0.750\t0.843\t0.792",
  ].join("\n");
  const flHits = scanSemReliabilityBounds(pmc9239756);
  assert.equal(flHits.length, 1);
  assert.ok(flHits[0].label.includes("Discriminant-validity claim contradicted"));
});

test("Rank 4 & 11: Estimator-robust Fit-Index Lattice (zero class, TLI>CFI, RFI>NFI, CFI>IFI, N-free baseline RMSEA) and monotone ML ladder", () => {
  const badLattice = [
    "Model\tχ2\tdf\tRFI\tNFI\tIFI\tCFI\tTLI\tRMSEA",
    "M1\t100.0\t50\t0.94\t0.92\t0.93\t0.95\t0.97\t0.000",
  ].join("\n");
  const hits = scanSemFitIndices(badLattice);
  assert.ok(hits.some((h) => h.label.includes("RMSEA = 0.000 requires CFI = 1.000")));
  assert.ok(hits.some((h) => h.label.includes("TLI exceeds CFI")));
  assert.ok(hits.some((h) => h.label.includes("RFI exceeds NFI")));
  assert.ok(hits.some((h) => h.label.includes("CFI exceeds IFI")));

  // Golden negative control: lavaan Holzinger-Swineford 3-factor CFA
  const hsGolden = [
    "CFA (N = 301).",
    "Model\tχ2\tdf\tCFI\tTLI\tRMSEA\tSRMR",
    "HS3\t85.306\t24\t0.931\t0.896\t0.092\t0.065",
  ].join("\n");
  assert.equal(scanSemFitIndices(hsGolden).length, 0);

  // Non-monotone ML factor ladder
  const badLadder = [
    "Model\tχ2\tdf\tCFI\tTLI\tRMSEA",
    "3-factor\t412.3\t120\t0.91\t0.89\t0.08",
    "2-factor\t398.7\t122\t0.91\t0.89\t0.08",
  ].join("\n");
  assert.ok(
    scanSemFitIndices(badLadder).some((h) => h.label.includes("Non-monotone ML χ²")),
  );
});

test("Ranks 5, 6, 7: PLS-SEM identities, EFA implied item count, and skewness-kurtosis moment bound", () => {
  const badPls = [
    "We analyzed the structural model using SmartPLS 4.",
    "Path\tOriginal sample (O)\tSTDEV\tT statistics\tR2\tf2\tVIF\tRMSE\tMAE",
    "A -> B\t0.312\t0.057\t9.21\t0.30\t0.85\t0.87\t0.61\t0.72",
  ].join("\n");
  const plsHits = scanPlsSemIdentities(badPls);
  assert.equal(plsHits.length, 4);

  const badEfa = [
    "Component\tEigenvalue\t% of Variance\tCumulative %",
    "1\t4.20\t35.0\t35.0",
    "2\t2.10\t12.0\t105.0",
  ].join("\n");
  const efaHits = scanEfaVarianceAlgebra(badEfa);
  assert.equal(efaHits.length, 2);

  // Negative twin: valid SPSS 2-row rowspan header ("Component" above "Total | % of Variance | Cumulative %")
  const validSpssEfa = [
    "Component\tInitial Eigenvalues\tExtraction Sums of Squared Loadings",
    "Total\t% of Variance\tCumulative %\tTotal\t% of Variance\tCumulative %",
    "1\t8.008\t27.614\t27.614\t8.008\t27.614\t27.614",
    "2\t3.332\t11.491\t39.105",
    "3\t2.170\t7.483\t46.588",
  ].join("\n");
  assert.equal(scanEfaVarianceAlgebra(validSpssEfa).length, 0);

  const badNorm = [
    "Item\tSkewness\tKurtosis",
    "Q1\t2.00\t1.50",
    "Q2\t0.50\t-0.40",
  ].join("\n");
  const normHits = scanNormalityMomentBounds(badNorm);
  assert.equal(normHits.length, 1);
});

test("Ranks 8, 9, 10: Correlation-matrix-to-path replay (PMC10711286), f(%) contingency χ² (PMC11053199), and partition pooled SD (PMC10911596)", () => {
  // Rank 8: PMC10711286 opposite-sign path vs correlation matrix
  const matAndPath = [
    "\t1\t2\t3\t4",
    "1. Light triad\t1",
    "2. Sense of coherence\t0.57**\t1",
    "3. Psychological well-being\t0.42**\t0.56**\t1",
    "4. Treatment adherence\t0.57**\t0.34**\t0.34**\t1",
    "",
    "Path estimate\tPath coefficient\tSE\tCR\tp",
    "Light triad -> Treatment adherence\t0.57\t0.09\t11.31\t<0.001",
    "Sense of coherence -> Treatment adherence\t0.23\t0.03\t4.02\t<0.001",
    "Psychological well-being -> Treatment adherence\t0.34\t0.01\t5.01\t<0.001",
  ].join("\n");
  const mpHits = scanCorrMatrixToPathReplay(matAndPath);
  assert.ok(mpHits.some((h) => h.label.includes("sense of coherence")));

  // Rank 9: PMC11053199 contingency sub-block
  const badCtg = [
    "Variables\tSatisfaction ≤ Median f (%)\t>Median f (%)\tX2(df)\tP",
    "Gender",
    "Male\t354 (51.33)\t342 (48.7)\t15.76 (2)\t0.001*",
    "Female\t218 (54)\t186 (46)",
  ].join("\n");
  const ctgHits = scanContingencySubBlockChi2(badCtg);
  assert.equal(ctgHits.length, 1);
  assert.ok(ctgHits[0].computed.includes("0.98"));

  // Negative twin: valid Yates-corrected 2x2
  const validYates = [
    "Variables\tLow f (%)\tHigh f (%)\tX2(df)\tP",
    "Gender",
    "Male\t30 (30)\t70 (70)\t0.57 (1)\t0.45",
    "Female\t36 (36)\t64 (64)",
  ].join("\n");
  assert.equal(scanContingencySubBlockChi2(validYates).length, 0);

  // Rank 10: PMC10911596 cross-table complete-partition pooled SD
  const badPooled = [
    "Table 2 Students' opinions (N = 400).",
    "Factors\tMean\tSD",
    "Environment\t3.35\t1.044",
    "",
    "Table 3 Gender split.",
    "Factors\tGender\tN\tMean\tStd. Deviation",
    "Environment\tMale\t200\t3.2595\t0.76606",
    "Female\t200\t3.4515\t0.64019",
  ].join("\n");
  const poolHits = scanCrossTablePartitionMoments(badPooled);
  assert.equal(poolHits.length, 1);
  assert.ok(poolHits[0].computed.includes("0.712"));

  // Negative twin: incomplete partition (150 + 200 != 400) must skip
  const incompletePool = badPooled.replace("Male\t200", "Male\t150");
  assert.equal(scanCrossTablePartitionMoments(incompletePool).length, 0);
});

test("Rank 15: Mplus USEVARIABLES extras, undeclared Likert missing code, R² mismatch, bare lavaan(), and naive fitMeasures() under MLR", () => {
  const mplusInp = `
VARIABLE:
  NAMES ARE y1 y2 y3 x1;
  USEVARIABLES ARE y1 y2 y3 x1;
MODEL:
  f1 BY y1 y2 y3;
`;
  const mplusInpAuxOk = `
VARIABLE:
  NAMES ARE y1 y2 y3 x1;
  USEVARIABLES ARE y1 y2 y3 x1;
  AUXILIARY = x1;
MODEL:
  f1 BY y1 y2 y3;
`;
  const mplusOut = `
Mplus VERSION 8.10
UNIVARIATE SAMPLE STATISTICS
Variable   Mean   Variance   Skewness   Kurtosis   Minimum   Maximum
ITEM1      3.120  1.040      -0.210     -0.500     -99.000   5.000
AGE        42.100 120.000     0.100     -0.300      18.000   99.000
STDYX Standardization
Residual Variances
    Y1       0.400   0.050   8.000   0.000
R-SQUARE
    Y1       0.850   0.040  21.250   0.000
`;
  const bareLavaan = `
library(lavaan)
model <- 'f1 =~ y1 + y2 + y3'
fit <- lavaan(model, data = df)
`;
  const naiveRobust = `
library(lavaan)
fit <- cfa("f1 =~ y1 + y2 + y3", data = df, estimator = "MLR")
fitMeasures(fit, c("cfi", "tli", "rmsea"))
`;
  const properRobust = `
library(lavaan)
fit <- cfa("f1 =~ y1 + y2 + y3", data = df, estimator = "MLR")
fitMeasures(fit, c("cfi.robust", "tli.robust", "rmsea.robust"))
`;

  const report = auditMlCodeFiles(
    [
      { name: "extra.inp", content: mplusInp },
      { name: "aux_ok.inp", content: mplusInpAuxOk },
      { name: "miss_r2.out", content: mplusOut },
      { name: "bare.R", content: bareLavaan },
      { name: "naive_mlr.R", content: naiveRobust },
      { name: "proper_mlr.R", content: properRobust },
    ],
    "test-rank15",
  );
  const rules = new Set(report.findings.map((f) => `${f.file}:${f.rule}`));
  assert.ok(rules.has("extra.inp:mplus_unused_usevariables"));
  assert.ok(!rules.has("aux_ok.inp:mplus_unused_usevariables"));
  assert.ok(rules.has("miss_r2.out:mplus_out_undeclared_missing"));
  // AGE with max=99 must NOT trigger undeclared missing
  assert.equal(
    report.findings.filter((f) => f.rule === "mplus_out_undeclared_missing").length,
    1,
  );
  assert.ok(rules.has("miss_r2.out:mplus_out_r2_resid_mismatch"));
  assert.ok(rules.has("bare.R:lavaan_bare_no_autovar"));
  assert.ok(rules.has("naive_mlr.R:lavaan_naive_fit_under_robust"));
  assert.ok(!rules.has("proper_mlr.R:lavaan_naive_fit_under_robust"));
});

test("Ranks 4, 7, 12, 13, 14: Parsimony ratio, AMOS normality c.r. & Bhatia-Davis SD, Mixture LPA, Harman bound, HTMT, PROCESS linearity, and ICC(2)/F", () => {
  // Rank 4: PNFI/NFI vs PCFI/CFI mismatch
  const badPars = [
    "Model\tNFI\tPNFI\tCFI\tPCFI",
    "M1\t0.900\t0.720\t0.920\t0.510",
  ].join("\n");
  assert.ok(scanSemFitIndices(badPars).some((h) => h.label.includes("Parsimony-ratio")));
  const goodPars = [
    "Model\tNFI\tPNFI\tCFI\tPCFI",
    "M1\t0.900\t0.720\t0.920\t0.736",
  ].join("\n");
  assert.equal(scanSemFitIndices(goodPars).length, 0);

  // Rank 7: AMOS normality c.r. ratio != 2 and Bhatia-Davis SD ceiling
  const badNormAmos = [
    "Variable\tskew\tc.r.\tkurtosis\tc.r.",
    "Q1\t-0.52\t-2.10\t0.80\t3.27",
    "",
    "Item\tMin\tMax\tMean\tSD",
    "S1\t1\t5\t4.50\t2.10",
  ].join("\n");
  const normAmosHits = scanNormalityMomentBounds(badNormAmos);
  assert.ok(normAmosHits.some((h) => h.label.includes("AMOS normality c.r.")));
  assert.ok(normAmosHits.some((h) => h.label.includes("Bhatia–Davis")));

  // Negative twin: valid AMOS normality at N=400 and valid Bhatia-Davis SD
  const validNormAmos = [
    "Variable\tskew\tc.r.\tkurtosis\tc.r.",
    "Q1\t-0.52\t-4.246\t0.80\t3.266",
    "",
    "Item\tMin\tMax\tMean\tSD",
    "S1\t1\t5\t3.00\t1.10",
  ].join("\n");
  assert.equal(scanNormalityMomentBounds(validNormAmos).length, 0);

  // Rank 12: Mixture / LPA enumeration (non-integer q, LL drop, entropy > 1)
  const badMix = [
    "Latent profile analysis results (N = 500).",
    "Classes\tLL\tAIC\tBIC\tEntropy",
    "1-class\t-4100.0\t8224.0\t8274.6\t—",
    "2-class\t-4010.2\t8058.4\t8138.5\t0.88",
    "3-class\t-4025.7\t8103.4\t8234.6\t1.08",
  ].join("\n");
  const mixHits = scanMixtureEnumerationTables(badMix);
  assert.ok(mixHits.some((h) => h.label.includes("entropy")));
  assert.ok(mixHits.some((h) => h.label.includes("log-likelihood decreased")));
  assert.ok(mixHits.some((h) => h.label.includes("non-integer parameter count")));

  // Negative twin: clean mixture ladder at N = 500 (q = 12, 19, 26)
  const validMix = [
    "Latent profile analysis results (N = 500).",
    "Classes\tLL\tAIC\tBIC\tEntropy",
    "1-class\t-4100.0\t8224.0\t8274.6\t—",
    "2-class\t-4010.2\t8058.4\t8138.5\t0.88",
    "3-class\t-3960.0\t7972.0\t8081.6\t0.84",
  ].join("\n");
  assert.equal(scanMixtureEnumerationTables(validMix).length, 0);

  // Rank 13: Harman single-factor lower bound (4 six-item scales, alpha=0.90, r=0.55 => PAF floor ~40%)
  const badHarman = [
    "Harman's single-factor test showed the first unrotated factor explained 21.4% of the total variance.",
    "Construct\tItems\tα\t1\t2\t3\t4",
    "C1\t6\t0.90\t1",
    "C2\t6\t0.90\t0.55\t1",
    "C3\t6\t0.90\t0.55\t0.55\t1",
    "C4\t6\t0.90\t0.55\t0.55\t0.55\t1",
  ].join("\n");
  assert.equal(scanHarmanLowerBound(badHarman).length, 1);

  // Negative twin: rotated factor mention or consistent Harman % (46%)
  assert.equal(
    scanHarmanLowerBound(badHarman.replace("21.4%", "46.0%")).length,
    0,
  );
  assert.equal(
    scanHarmanLowerBound(badHarman.replace("unrotated", "rotated")).length,
    0,
  );

  // Rank 14: HTMT claim contradiction, PROCESS conditional-effect linearity, and ICC(2) = 1 - 1/F
  const badSmall = [
    "All HTMT values were below 0.85, supporting discriminant validity.",
    "Table 3 HTMT matrix",
    "Construct\tA\tB",
    "A\t1.00",
    "B\t0.91\t1.00",
    "",
    "Conditional effect of X on Y via PROCESS Model 1:",
    "Moderator\tEffect\tSE",
    "-1 SD\t0.10\t0.04",
    "Mean\t0.18\t0.04",
    "+1 SD\t0.35\t0.04",
    "",
    "Variable\tICC(1)\tICC(2)\tF",
    "Climate\t0.12\t0.85\t2.00",
  ].join("\n");
  const smallHits = scanSemSmallIdentities(badSmall);
  assert.equal(smallHits.length, 3);

  // Negative twin: valid HTMT, linear midpoint 0.225, and ICC(2)=0.50 for F=2.00
  const validSmall = badSmall
    .replace("0.91", "0.72")
    .replace("Mean\t0.18", "Mean\t0.225")
    .replace("0.85\t2.00", "0.50\t2.00");
  assert.equal(scanSemSmallIdentities(validSmall).length, 0);
});

test("Calibration regression: JATS rowspan/colspan alignment, European decimal commas, SmartPLS rho_a/rho_c, Bartlett non-truncation, and SABIC N-recovery produce zero FPs", () => {
  // 1. European decimal commas + 2-label MIMIC rowspan in sem-fit
  const euroMimic = [
    "Covariates\tModel\tCFI\tTLI\tRMSEA\tSRMR\tΔ CFI\tΔ TLI\tΔ RMSEA",
    "Age\tSaturated MIMIC\t0,994\t0,991\t0,068\t0,027\t-\t-\t-",
    "MIMIC intercept invariance\t0,992\t0,992\t0,064\t0,027\t-0,002\t0,001\t-0,004",
  ].join("\n");
  assert.equal(scanSemFitIndices(euroMimic).length, 0);

  // 2. Corner-header +1 shift on Skewness/Kurtosis and colspan split ("Valid | Missing")
  const shiftedNorm = [
    "M\tSD\tSkewness\tKurtosis\tMinimum\tMaximum",
    "Sentence completion\t12.16\t3.65\t−0.52\t−0.19\t0.00\t20.00",
    "",
    "Items\tN\tMedian\tMode\tSkewness\tSkewness std. error\tKurtosis\tKurtosis std. error",
    "Valid\tMissing",
    "CATS_1\t1727\t131\t7.00\t7.00\t−5.17\t0.06\t36.40\t0.12",
  ].join("\n");
  assert.equal(scanNormalityMomentBounds(shiftedNorm).length, 0);

  // 3. SmartPLS corner-header +1 shift with rho_a & rho_c, multi-model colspan, and trailing empty VIF on outcome
  const cleanSmartPls = [
    "We used SmartPLS 4 for PLS-SEM analysis.",
    "Cronbach’s alpha\tComposite reliability (rho_a)\tComposite reliability (rho_c)\tAverage variance extracted (AVE)",
    "Coaching style\t0.886\t0.888\t0.921\t0.745",
    "",
    "Latent Variable\tCronbach's Alpha\tComposite reliability\tAVE",
    "Model 1\tModel 2\tModel 1\tModel 2\tModel 1\tModel 2",
    "Cost\t0.679\t0.679\t0.802\t0.802\t0.579\t0.579",
    "",
    "Construct\tItem\tLoadings\tCA\tCR\tAVE\tVIF",
    "OrgC\tOrgC1\t0.760\t0.923\t0.928\t0.769\t1.896",
    "EJoP\tEJoP1\t0.839\t0.903\t0.904\t0.720",
  ].join("\n");
  assert.equal(scanSemReliabilityBounds(cleanSmartPls).length, 0);
  assert.equal(scanPlsSemIdentities(cleanSmartPls).length, 0);

  // 4. Bartlett df = 1653 (p=58 triangular) beyond 220 chars from first mention
  const bartlettLong =
    "Assumptions used Bartlett's test of sphericity. " +
    "The KMO measure was 0.948, indicating excellent sampling adequacy for exploratory factor analysis across all items. " +
    "Bartlett's test of sphericity was statistically significant (χ2 = 10,430.414, df = 1653, p < 0.001).";
  assert.equal(scanSemFitIndices(bartlettLong).length, 0);

  // 5. Mixture LPA with SABIC auto-N recovery (N=2458) and Time|Solution rowspan
  const cleanLpaSabic = [
    "Table 1. Model fit indices of four LPA models.",
    "Model\tAIC\tBIC\tSABIC\tEntropy\tLMRT\tBLRT",
    "2 profiles\t2,694.629\t2,787.543\t2,736.707\t0.773\tp<0.001\tp<0.001",
    "3 profiles\t1,870.819\t1,998.575\t1,928.676\t0.790\tp<0.001\tp<0.001",
    "4 profiles\t1,666.427\t1,829.026\t1,740.063\t0.748\tp=0.324\tp<0.001",
    "",
    "Table 3 Model fit of LPA",
    "Time\tSolution\tAIC\tBIC\taBIC\tEntropy",
    "T1\t1-solution\t1412.819\t1428.911\t1409.953\t—",
    "2-solution\t1303.208\t1330.029\t1298.432\t0.825",
  ].join("\n");
  assert.equal(scanMixtureEnumerationTables(cleanLpaSabic).length, 0);
});

test("Next-wave Grade-A PLS/mediation/partition additions: Cauchy-Schwarz outer VIF, VAF/Direct+Indirect, standalone T<->P, AVE=CR=1 vs alpha, multi-row loadings, standalone Fornell-Larcker, M±SD mean containment, and prose gender %", () => {
  // 1. Cauchy-Schwarz Outer-VIF vs Factor Loadings (PMC10248343)
  const badVifLoad = [
    "SmartPLS 4 measurement model.",
    "Constructs\tItems\tLoadings\tVIF\tCA\tCR\tAVE",
    "PBEE\tPBEE1\t0.997\t1.381\t0.997\t0.998\t0.991",
    "PBEE2\t0.996\t1.924",
  ].join("\n");
  assert.ok(
    scanPlsSemIdentities(badVifLoad).some((h) => h.label.includes("Cauchy–Schwarz")),
  );
  // Negative twin: moderate loadings (0.78, 0.76) with VIF = 1.65
  const validVifLoad = [
    "SmartPLS 4 measurement model.",
    "Constructs\tItems\tLoadings\tVIF\tCA\tCR\tAVE",
    "PBEE\tPBEE1\t0.780\t1.650\t0.810\t0.870\t0.600",
    "PBEE2\t0.760\t1.650",
  ].join("\n");
  assert.equal(scanPlsSemIdentities(validVifLoad).length, 0);

  // 2. Mediation Direct + Indirect = Total & VAF = Indirect / Total (PMC9260598)
  const badVaf = [
    "Hypothesis\tDirect effect\tIndirect effect\tTotal effect\tVAF",
    "CSR -> EO -> SEP\t0.301 (4.219)\t0.062 (2.129)\t0.432 (11.34)\t72%",
  ].join("\n");
  const vafHits = scanSemIndirectEffects(badVaf);
  assert.ok(vafHits.some((h) => h.label.includes("Direct + Indirect")));
  assert.ok(vafHits.some((h) => h.label.includes("VAF")));
  const validVaf = [
    "Hypothesis\tDirect effect\tIndirect effect\tTotal effect\tVAF",
    "CSR -> EO -> SEP\t0.301 (4.219)\t0.062 (2.129)\t0.363 (11.34)\t17.1%",
  ].join("\n");
  assert.equal(scanSemIndirectEffects(validVaf).length, 0);

  // 3. Standalone T <-> P decision flip without SE column (PMC9344445)
  const badTp = [
    "Hypothesis\tPath\tβ coefficients\tT statistics\tP values",
    "H8\tA -> B\t0.14\t2.91\t0.401",
    "H10\tC -> D\t0.28\t4.22\t0.051",
  ].join("\n");
  assert.equal(scanSemPathTableCoherence(badTp).length, 2);
  const validTp = [
    "Hypothesis\tPath\tβ coefficients\tT statistics\tP values",
    "H8\tA -> B\t0.14\t2.91\t0.004",
    "H10\tC -> D\t0.28\t1.55\t0.121",
  ].join("\n");
  assert.equal(scanSemPathTableCoherence(validTp).length, 0);

  // 4. AVE = CR = 1.000 alongside Cronbach's alpha = 0.639 (PMC11109793) + multi-row PLS loadings -> AVE/CR
  const badRelExtra = [
    "Cronbach's alpha\tComposite reliability (rho_a)\tComposite reliability (rho_c)\tAverage variance extracted (AVE)",
    "GI\t0.639\t1.000\t1.000\t1.000",
    "",
    "Variable\tItem\tAlpha\tCR\tAVE\tLoadings",
    "Social awareness\tSA1\t0.810\t0.903\t0.651\t0.785",
    "SA2\t0.725",
    "SA3\t0.717",
  ].join("\n");
  const relExtraHits = scanSemReliabilityBounds(badRelExtra);
  assert.ok(relExtraHits.some((h) => h.label.includes("AVE = CR = 1.000")));
  assert.ok(relExtraHits.some((h) => h.label.includes("contradicts printed item loadings")));

  // 5. Standalone Fornell-Larcker claim contradiction (PMC9651572)
  const badFlStandalone = [
    "Discriminant validity was established under the Fornell-Larcker criterion.",
    "Table 2 Fornell-Larcker criterion.",
    "Variables\tA\tB\tC",
    "A\t0.738",
    "B\t0.846\t0.686",
    "C\t0.410\t0.380\t0.810",
  ].join("\n");
  assert.equal(scanSemReliabilityBounds(badFlStandalone).length, 1);
  assert.equal(
    scanSemReliabilityBounds(badFlStandalone.replace("0.846", "0.520")).length,
    0,
  );

  // 6. Bartlett Spherical Test vertical df=93 (PMC11042695)
  const badBart = "Bartlett Spherical Test\tApproximate chi-square\t2355.620\ndf\t93\nSig.\t.000";
  assert.equal(scanSemFitIndices(badBart).length, 1);

  // 7. M ± SD total mean strictly outside Male/Female binary partition (PMC9526596) + prose gender % (PMC10251321)
  const badPartMean = [
    "Table 2 Correlation",
    "M ± SD\tMental health\tSelf-efficacy",
    "Mental health",
    "1.9977 ± .68,873\t1.",
    "",
    "Table 3 Gender differences",
    "Male (N = 257)\tFemale (N = 343)",
    "Mental health\t2.0198 (.73983)\t2.0522 (.69288)",
  ].join("\n");
  assert.equal(scanCrossTablePartitionMoments(badPartMean).length, 1);
  assert.equal(
    scanCrossTablePartitionMoments(badPartMean.replace("1.9977", "2.0383")).length,
    0,
  );

  const badGenderProse =
    "Among 285 respondents, 164 (75.5%) are male, while 121 (42.5%) are female.";
  assert.equal(scanContingencySubBlockChi2(badGenderProse).length, 1);
  assert.equal(
    scanContingencySubBlockChi2(badGenderProse.replace("75.5%", "57.5%")).length,
    0,
  );
});

test("MIT / zero-dependency provenance: SEM forensics modules have zero external imports", () => {
  const forensicsDir = path.resolve(import.meta.dirname, "../src/lib/forensics");
  for (const fname of ["sem-fit.ts", "sem-advanced.ts", "sem-code-audit.ts"]) {
    const src = fs.readFileSync(path.join(forensicsDir, fname), "utf8");
    const imports = [...src.matchAll(/^import\s+[^\n]*?from\s+["']([^"']+)["']/gm)].map(
      (m) => m[1],
    );
    for (const spec of imports) {
      assert.ok(
        spec.startsWith("./") || spec.startsWith("../"),
        `${fname} must not import external package "${spec}"`,
      );
    }
  }
});
