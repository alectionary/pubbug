import test from "node:test";
import assert from "node:assert/strict";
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
