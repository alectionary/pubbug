import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeMplusLoglikScaledDiff,
  computeMultiGroupRmsea,
  scanMplusLoglikScaledDiff,
  scanMplusRobustFitTables,
  scanCfaDfCeiling,
} = tsReq("../src/lib/forensics/mplus-math.ts");
const { scanSemFitIndices } = tsReq("../src/lib/forensics/sem-fit.ts");
const {
  scanMixtureEnumerationTables,
  scanSemReliabilityBounds,
} = tsReq("../src/lib/forensics/sem-advanced.ts");
const { scanClinicalAndMatrixTables } = tsReq("../src/lib/forensics/clinical-tables.ts");
const { auditSemCodeFile } = tsReq("../src/lib/forensics/sem-code-audit.ts");

test("FP Fix 1: Mplus .out STDYX R-SQUARE scopes by Within/Between level, Group, and Latent Class", () => {
  const cleanTwoLevelOut = `
Mplus VERSION 8.10
STDYX Standardization
Within Level
Residual Variances
    Y1      0.400   0.040  10.000  0.000
Between Level
Residual Variances
    Y1      0.250   0.050   5.000  0.000
R-SQUARE
Within Level
    Y1      0.600   0.040  15.000  0.000
Between Level
    Y1      0.750   0.050  15.000  0.000
`;
  const badTwoLevelOut = cleanTwoLevelOut.replace("Y1      0.750", "Y1      0.500");

  const cleanGroupOut = `
Mplus VERSION 8.10
STDYX Standardization
Group G1
Residual Variances
    X1      0.300   0.040   7.500  0.000
Group G2
Residual Variances
    X1      0.650   0.050  13.000  0.000
R-SQUARE
Group G1
    X1      0.700   0.040  17.500  0.000
Group G2
    X1      0.350   0.050   7.000  0.000
`;
  assert.equal(
    auditSemCodeFile({ name: "twolevel.out", content: cleanTwoLevelOut }).filter(
      (f) => f.rule === "mplus_out_r2_resid_mismatch",
    ).length,
    0,
  );
  assert.equal(
    auditSemCodeFile({ name: "twolevel_bad.out", content: badTwoLevelOut }).filter(
      (f) => f.rule === "mplus_out_r2_resid_mismatch",
    ).length,
    1,
  );
  assert.equal(
    auditSemCodeFile({ name: "mgcfa.out", content: cleanGroupOut }).filter(
      (f) => f.rule === "mplus_out_r2_resid_mismatch",
    ).length,
    0,
  );
});

test("FP Fix 2 & 3: Bayesian SEM (PPP/BSEM) and multi-group sqrt(G) RMSEA skip false positives while catching real ML mismatches", () => {
  const bayesianSem =
    "Bayesian SEM (BSEM, N = 200, PPP = 0.28) gave posterior χ²(50) = 180.0, CFI = 0.94, RMSEA = 0.042.";
  assert.equal(scanSemFitIndices(bayesianSem).length, 0);

  const validMultiGroup =
    "Across 4 groups (N = 960), the model yielded χ²(40) = 80.0, RMSEA = 0.065, CFI = 0.97.";
  assert.ok(Math.abs(computeMultiGroupRmsea(80, 40, 960, 4) - 0.06468) < 0.001);
  assert.equal(scanSemFitIndices(validMultiGroup).length, 0);

  const validCorrResidOmega = [
    "To account for correlated residuals among reverse-worded items, Raykov composite reliability was computed.",
    "Construct\tItem\tFactor loadings\tCR\tAVE",
    "ScaleA\tA1\t0.80\t0.79\t0.64",
    "\tA2\t0.80",
    "\tA3\t0.80",
    "\tA4\t0.80",
  ].join("\n");
  assert.equal(
    scanClinicalAndMatrixTables(validCorrResidOmega).findings.filter((f) =>
      f.id.startsWith("sem-load-"),
    ).length,
    0,
  );
  assert.equal(scanSemReliabilityBounds(validCorrResidOmega).length, 0);

  const impossibleHighCrUnderCorrResid = validCorrResidOmega.replace("0.79", "0.97");
  assert.equal(
    scanClinicalAndMatrixTables(impossibleHighCrUnderCorrResid).findings.filter((f) =>
      f.id.startsWith("sem-load-"),
    ).length,
    1,
  );
});

test("TP 1: Mplus loglikelihood-form Satorra–Bentler TRd catches unscaled -2ΔLL, negative TRd, and wrong Δdf while passing exact TRd and SB-2010", () => {
  const exact = computeMplusLoglikScaledDiff(-1000, 10, 1.2, -980, 14, 1.3);
  assert.ok(exact);
  assert.equal(exact.dfDiff, 4);
  assert.ok(Math.abs(exact.cd - 1.55) < 1e-6);
  assert.ok(Math.abs(exact.tRd - 40 / 1.55) < 1e-6);

  const badTable = [
    "Mplus MLR nested comparison.",
    "Model\tLL\tFree Params\tScaling\tTRd\tΔdf",
    "Baseline\t-1000.000\t10\t1.200\t—\t—",
    "UnscaledErr\t-980.000\t14\t1.300\t40.000\t4",
    "NegErr\t-970.000\t16\t1.250\t-12.500\t2",
  ].join("\n");
  const hits = scanMplusLoglikScaledDiff(badTable);
  assert.equal(hits.length, 2);
  assert.ok(hits.some((h) => h.explanation.includes("omitting division by cd")));
  assert.ok(hits.some((h) => h.label.includes("Negative")));

  const goodTable = [
    "Mplus MLR nested comparison.",
    "Model\tLL\tFree Params\tScaling\tTRd\tΔdf",
    "Baseline\t-1000.000\t10\t1.200\t—\t—",
    "Exact\t-980.000\t14\t1.300\t25.806\t4",
  ].join("\n");
  assert.equal(scanMplusLoglikScaledDiff(goodTable).length, 0);

  const sb2010Guarded = badTable.replace(
    "Mplus MLR nested comparison.",
    "Mplus MLR nested comparison using Satorra & Bentler (2010) strictly positive correction.",
  );
  assert.equal(scanMplusLoglikScaledDiff(sb2010Guarded).length, 0);
});

test("TP 2: Mplus robust (MLR/MLM) scaled RMSEA, constant D0, and unscaled T·c monotonicity", () => {
  const badMplusMlr = [
    "CFA models were estimated in Mplus 8.8 using MLR (N = 296).",
    "Model\tχ²\tdf\tScaling\tCFI\tRMSEA",
    "2-factor\t295.571\t178\t1.463\t0.960\t0.047",
    "1-factor\t260.000\t181\t1.400\t0.700\t0.145",
  ].join("\n");
  const hits = scanMplusRobustFitTables(badMplusMlr);
  assert.ok(hits.some((h) => h.label.includes("Mplus robust RMSEA")));
  assert.ok(hits.some((h) => h.label.includes("Non-monotone recovered ML χ²")));
  assert.ok(hits.some((h) => h.label.includes("incompatible scaled null-model baselines")));

  const goodMplusMlr = [
    "CFA models were estimated in Mplus 8.8 using MLR (N = 296).",
    "Model\tχ²\tdf\tScaling\tCFI\tRMSEA",
    "2-factor\t295.571\t178\t1.463\t0.950\t0.047",
    "1-factor\t350.161\t181\t1.456\t0.928\t0.056",
  ].join("\n");
  assert.equal(scanMplusRobustFitTables(goodMplusMlr).length, 0);

  const cleanLavaanRobust = [
    "CFA models were estimated in R using lavaan with MLR (N = 296).",
    "Model\tχ²\tdf\tScaling\tCFI\tRMSEA",
    "2-factor\t295.571\t178\t1.463\t0.950\t0.057",
    "1-factor\t350.161\t181\t1.456\t0.928\t0.068",
  ].join("\n");
  assert.equal(scanMplusRobustFitTables(cleanLavaanRobust).length, 0);
});

test("TP 3: Mixture SABIC cross-row ratio, SABIC>BIC, N≷175 sign boundary, self-masking fix, and TECH11/TECH14 LRT checks", () => {
  const badMix = [
    "Latent profile analysis in Mplus (N = 500).",
    "Classes\tLL\tAIC\tBIC\tSABIC\tVLMR\tLMR",
    "1-class\t-4000.0\t8020.0\t8062.1\t8030.4\t—\t—",
    "2-class\t-3920.0\t7870.0\t7933.2\t7885.6\t160.0\t155.0",
    "3-class\t-3890.0\t7820.0\t7960.0\t7810.0\t420.0\t210.0",
  ].join("\n");
  const hits = scanMixtureEnumerationTables(badMix);
  assert.ok(hits.some((h) => h.label.includes("incompatible sample sizes N")));
  assert.ok(hits.some((h) => h.label.includes("SABIC < AIC despite N = 500")));
  assert.ok(hits.some((h) => h.label.includes("VLMR/BLRT statistic contradicts")));
  assert.ok(hits.some((h) => h.label.includes("Adjusted LMR statistic exceeds")));

  const badSabicGtBic = [
    "Latent profile analysis in Mplus (N = 300).",
    "Classes\tAIC\tBIC\tSABIC\tEntropy",
    "1-class\t5000.0\t5037.0\t5060.0\t—",
    "2-class\t4900.0\t4955.5\t4912.0\t0.85",
  ].join("\n");
  assert.ok(
    scanMixtureEnumerationTables(badSabicGtBic).some((h) => h.label.includes("SABIC exceeding BIC")),
  );

  const validMix = [
    "Latent profile analysis in Mplus (N = 500).",
    "Classes\tLL\tAIC\tBIC\tSABIC\tVLMR\tLMR",
    "1-class\t-4000.0\t8020.0\t8062.1\t8030.4\t—\t—",
    "2-class\t-3920.0\t7870.0\t7933.2\t7885.6\t160.0\t155.0",
    "3-class\t-3890.0\t7820.0\t7904.3\t7840.8\t60.0\t58.1",
  ].join("\n");
  assert.equal(scanMixtureEnumerationTables(validMix).length, 0);
});

test("TP 4: Mplus .out SABIC, H0/H1/χ²/c identity, and BAYES PPP/CI/pD/PSR checks", () => {
  const badMlrOut = `
Mplus VERSION 8.10
Number of observations                                         300
Loglikelihood
          H0 Value                       -1500.000
          H0 Scaling Correction Factor     1.2000
            for MLR
          H1 Value                       -1420.000
          H1 Scaling Correction Factor     1.3000
            for MLR
Information Criteria
          Number of Free Parameters             20
          Akaike (AIC)                    3040.000
          Bayesian (BIC)                  3114.076
          Sample-Size Adjusted BIC        3099.000
            (n* = (n + 2) / 24)
Chi-Square Test of Model Fit
          Value                             95.000
          Degrees of Freedom                    10
          P-Value                           0.0000
          Scaling Correction Factor         1.1000
            for MLR
`;
  const mlrHits = auditSemCodeFile({ name: "mlr_bad.out", content: badMlrOut });
  assert.ok(mlrHits.some((f) => f.rule === "mplus_out_ic_mismatch" && f.title.includes("SABIC")));
  assert.ok(mlrHits.some((f) => f.rule === "mplus_out_chi2_ll_mismatch" && f.title.includes("−2(H0 − H1)")));
  assert.ok(mlrHits.some((f) => f.rule === "mplus_out_chi2_ll_mismatch" && f.title.includes("(p1·c1 − p0·c0)")));

  const cleanMlrOut = `
Mplus VERSION 8.10
Number of observations                                         300
Loglikelihood
          H0 Value                       -1500.000
          H0 Scaling Correction Factor     1.2000
            for MLR
          H1 Value                       -1420.000
          H1 Scaling Correction Factor     1.3000
            for MLR
Information Criteria
          Number of Free Parameters             20
          Akaike (AIC)                    3040.000
          Bayesian (BIC)                  3114.076
          Sample-Size Adjusted BIC        3050.646
            (n* = (n + 2) / 24)
Chi-Square Test of Model Fit
          Value                            106.667
          Degrees of Freedom                    10
          P-Value                           0.0000
          Scaling Correction Factor         1.5000
            for MLR
`;
  assert.equal(auditSemCodeFile({ name: "mlr_ok.out", content: cleanMlrOut }).length, 0);

  const badBayesOut = `
Mplus VERSION 8.10
ESTIMATOR = BAYES;
Information Criteria
          Deviance (DIC)                  4120.500
          Estimated Number of Parameters (pD)   -4.200
Posterior Predictive Checking
          95% Confidence Interval for the Difference Between
          the Observed and the Replicated Chi-Square Values
                             18.500     64.200
          Posterior Predictive P-Value             0.310
TECHNICAL 8 OUTPUT
          Maximum PSR = 1.284
`;
  const bayesHits = auditSemCodeFile({ name: "bayes_bad.out", content: badBayesOut }).filter(
    (f) => f.rule === "mplus_out_bayes_contradiction",
  );
  assert.equal(bayesHits.length, 3);

  const cleanBayesOut = `
Mplus VERSION 8.10
ESTIMATOR = BAYES;
Information Criteria
          Deviance (DIC)                  4120.500
          Estimated Number of Parameters (pD)   24.200
Posterior Predictive Checking
          95% Confidence Interval for the Difference Between
          the Observed and the Replicated Chi-Square Values
                            -18.500     34.200
          Posterior Predictive P-Value             0.310
TECHNICAL 8 OUTPUT
          Maximum PSR = 1.012
`;
  assert.equal(auditSemCodeFile({ name: "bayes_ok.out", content: cleanBayesOut }).length, 0);
});

test("TP 5: CFA df moment ceiling, bow-pattern non-identification, and CR/AVE construct swap diagnostic", () => {
  const badDf =
    "A single-group CFA of the 6-item anxiety scale showed χ²(42) = 85.4, CFI = 0.94, RMSEA = 0.06.";
  assert.equal(scanCfaDfCeiling(badDf).length, 1);

  const validMultiGroupDf =
    "Multi-group invariance CFA of the 6-item anxiety scale across 4 groups showed χ²(42) = 85.4, CFI = 0.94.";
  assert.equal(scanCfaDfCeiling(validMultiGroupDf).length, 0);
  assert.equal(scanCfaDfCeiling(validMultiGroupDf.replace("Multi-group invariance ", "")).length, 0);
  assert.equal(scanCfaDfCeiling("CFA of the 6-item scale and the 8-item scale showed χ²(76) = 85.4.").length, 0);

  const bowInp = `
TITLE: Mi-style bow without instrument
MODEL:
  y2 ON y1;
  y3 ON y2;
  y2 WITH y1;
`;
  const ivInp = `
TITLE: Bow identified by instrument z1
MODEL:
  y1 ON z1;
  y2 ON y1;
  y2 WITH y1;
`;
  assert.equal(
    auditSemCodeFile({ name: "bow.inp", content: bowInp }).filter(
      (f) => f.rule === "sem_bow_nonidentified",
    ).length,
    1,
  );
  assert.equal(
    auditSemCodeFile({ name: "bow_iv.inp", content: ivInp }).filter(
      (f) => f.rule === "sem_bow_nonidentified",
    ).length,
    0,
  );

  const swappedTable = [
    "Table 4.2 Standardized loadings and composite reliability.",
    "Construct\tItem\tFactor loadings\tCR\tAVE",
    "Flexibility\tFL1\t0.85\t0.93\t0.72",
    "\tFL2\t0.84",
    "\tFL3\t0.85",
    "Originality\tOR1\t0.91\t0.88\t0.82",
    "\tOR2\t0.90",
    "\tOR3\t0.91",
  ].join("\n");
  const swapHits = scanClinicalAndMatrixTables(swappedTable).findings.filter((f) =>
    f.id.startsWith("sem-load-"),
  );
  assert.equal(swapHits.length, 2);
  assert.ok(swapHits.every((h) => h.explanation.includes("Possible row transposition")));
});

test("Zero-dependency provenance: mplus-math.ts imports only relative local modules", () => {
  const src = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/lib/forensics/mplus-math.ts"),
    "utf8",
  );
  const imports = [...src.matchAll(/^import\s+[^\n]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  for (const spec of imports) {
    assert.ok(spec.startsWith("./") || spec.startsWith("../"), `Disallowed external import ${spec}`);
  }
});
