import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeLgmInterceptSlopeR,
  computeLogisticIccFromTau2,
  computeMorFromTau2,
  computeTau2FromLogisticIcc,
  computePcvPercent,
  computeAicFromNeg2Ll,
  computeBicFromNeg2Ll,
  scanModeratedMediation,
  scanLgmCovariance,
  scanMlmVarianceR2,
  scanMlIcReplay,
  scanPsychometricsWave6,
} = tsReq("../src/lib/forensics/psychometrics-wave6.ts");

test("Pure psychometric wave-6 math helpers satisfy textbook identities", () => {
  assert.ok(Math.abs(computeLgmInterceptSlopeR(1.165, 0.328, -0.299) - -0.48369) < 1e-4);
  assert.ok(Number.isNaN(computeLgmInterceptSlopeR(-0.1, 0.3, 0.1)));

  const icc = computeLogisticIccFromTau2(0.779);
  assert.ok(Math.abs(icc - 0.19145) < 1e-4);
  assert.ok(Math.abs(computeTau2FromLogisticIcc(icc) - 0.779) < 1e-6);
  assert.ok(Math.abs(computeMorFromTau2(2.19) - 4.1025) < 1e-3);
  assert.ok(Math.abs(computePcvPercent(0.89, 0.61) - 31.4607) < 1e-3);

  assert.equal(computeAicFromNeg2Ll(8751.4, 2), 8755.4);
  assert.ok(Math.abs(computeBicFromNeg2Ll(730.0422, 2, 835) - 743.4971) < 1e-3);
});

test("psych_moderated_mediation: flags +-1 SD symmetry violations while skipping Effect (SE) CIs, percentiles, and Model 58/59", () => {
  const badModMed = [
    "Moderated mediation PROCESS Model 7 conditional indirect effect.",
    "\tβ\tBootS.E.\tBootLLCI\tBootULCI",
    "M – 1 SD\t0.05\t0.01\t0.04\t0.06",
    "M\t−0.01\t0.01\t−0.03\t0.01",
    "M + 1 SD\t0.04\t0.01\t0.03\t0.05",
  ].join("\n");
  const hits = scanModeratedMediation(badModMed);
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.detector, "psych_moderated_mediation");

  const validEffectSe = [
    "Moderated mediation Model 7 conditional indirect effects.",
    "\tSelf-Efficacy\tEffect (BootSE)\tBootstrapped 95% CI\t",
    "\t\t\tLower\tUpper",
    "Effect 1\tLow: 45.6 ( M − 1 SD )\t5.043 (1.957)\t1.391\t8.915",
    "Effect 2\tMedium: 64.7 ( M )\t2.091 (0.904)\t0.509\t3.963",
    "Effect 3\tHigh: 83.8 ( M + 1 SD )\t−0.861 (0.912)\t−3.030\t0.534",
  ].join("\n");
  assert.equal(scanModeratedMediation(validEffectSe).length, 0);

  const validModel58 = [
    "Dual-stage moderated mediation PROCESS Model 58.",
    "\tEffect\tBootSE",
    "M − 1 SD\t0.05\t0.01",
    "M\t−0.01\t0.01",
    "M + 1 SD\t0.04\t0.01",
  ].join("\n");
  assert.equal(scanModeratedMediation(validModel58).length, 0);
});

test("psych_lgm_covariance: flags |r|>1, Cov-to-r mismatch, and Heywood negative variances while passing valid LGM tables", () => {
  const badColLgm = [
    "Table 2. Latent growth curve model estimates",
    "Variable\tIntercept variance\tSlope variance\tIntercept-slope covariance",
    "Valid\t28.466\t5.485\t-5.987",
    "ImpossibleCov\t28.466\t5.485\t-18.987",
    "Heywood\t-0.450\t0.210\t0.050",
  ].join("\n");
  const hitsCol = scanLgmCovariance(badColLgm);
  assert.equal(hitsCol.length, 2);
  assert.ok(hitsCol.some((f) => f.label.includes("|r| > 1")));
  assert.ok(hitsCol.some((f) => f.label.includes("Heywood")));

  const badRowLgm = [
    "Table 3. Unconditional latent growth model",
    "\tIntercept variance\t1.165 [1.006, 1.324]\t0.081\t<0.001\t—",
    "\tSlope variance\t0.328 [0.259, 0.397]\t0.035\t<0.001\t—",
    "\tIntercept–slope covariance\t−0.299 [−0.384, −0.214]\t0.043\t<0.001\t−0.784 [−0.861, −0.708]",
  ].join("\n");
  const hitsRow = scanLgmCovariance(badRowLgm);
  assert.equal(hitsRow.length, 1);
  assert.ok(hitsRow[0]?.label.includes("correlation contradicts"));
});

test("psych_mlm_variance_r2: flags logistic ICC/MOR/tau2/PCV contradictions while passing exact tables", () => {
  const badMlm = [
    "Table 3. Multilevel logistic regression random-effects parameters",
    "Model\tRandom intercept variance\tICC (%)\tMOR\tPCV (%)",
    "Null model\t2.19\t40.0%\t3.34\t—",
    "Model I\t1.29\t28.3%\t2.87\t41.1%",
    "Model II\t0.61\t21.0%\t2.02\t31.0%",
  ].join("\n");
  const hits = scanMlmVarianceR2(badMlm);
  assert.ok(hits.some((f) => f.label.includes("Null model") && f.label.includes("MOR")));
  assert.ok(hits.some((f) => f.label.includes("Model II") && f.label.includes("ICC")));
  assert.ok(hits.some((f) => f.label.includes("Model II") && f.label.includes("PCV")));

  const validMlm = [
    "Table 2. Multilevel logistic model fit",
    "Model\tRandom intercept variance\tICC (%)\tMOR\tPCV (%)",
    "Null model\t0.779\t19.2\t2.32\t—",
    "Model I\t0.456\t12.2\t1.91\t41.5",
  ].join("\n");
  assert.equal(scanMlmVarianceR2(validMlm).length, 0);
});

test("psych_ml_ic_replay: flags Deviance != -2LL, AIC != -2LL + 2k, and non-even AIC - (-2LL) while skipping LRT df and AICc", () => {
  const badIc = [
    "Table 4. Multilevel model fit comparison",
    "Model\tLog-likelihood\tDeviance (−2LL)\tAIC\tBIC",
    "Null\t−4375.7\t8751.4\t8756.8\t8864.9",
    "Model I\t−3965.7\t7931.4\t7961.4\t8154.4",
    "Model II\t−10233.838\t20420.032\t20444.03\t20539.68",
  ].join("\n");
  const hits = scanMlIcReplay(badIc);
  assert.equal(hits.length, 2);
  assert.ok(hits.some((f) => f.label.includes("Null") && f.label.includes("even integer")));
  assert.ok(hits.some((f) => f.label.includes("Model II") && f.label.includes("Deviance")));

  const badK = [
    "Table 2. Latent profile ML fit",
    "Profiles\tLog(L)\tK\tAIC",
    "2\t−94,980.640\t48\t190,087.280",
  ].join("\n");
  assert.equal(scanMlIcReplay(badK).length, 1);

  const validLrtDf = [
    "Table 3. IRT model comparison with LRT",
    "Model\tLog-likelihood\tAIC\tBIC\tX2\tdf\tp",
    "2PL\t-112,132.8\t225065.5\t227120.8\t2524.7\t199\t<0.001",
  ].join("\n");
  assert.equal(scanMlIcReplay(validLrtDf).length, 0);

  const validAicc = [
    "Table 2. Small-sample AICc comparison",
    "Model\t−2LL\tAIC",
    "A\t734.85\t742.94",
  ].join("\n");
  assert.equal(scanMlIcReplay(validAicc).length, 0);
});

test("scanPsychometricsWave6 orchestrator and pure-MIT zero-dep source check", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "src/lib/forensics/psychometrics-wave6.ts"),
    "utf8",
  );
  const imports = [...src.matchAll(/^\s*import\s+[\s\S]*?from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  assert.deepEqual(imports, ["./advanced"]);
  assert.equal(scanPsychometricsWave6("").length, 0);
  assert.equal(scanPsychometricsWave6("short text").length, 0);
});
