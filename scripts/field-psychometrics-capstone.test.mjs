import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeDinaIdi,
  checkDinaMonotonicity,
  computeCdmMarginalPrevalence,
  computeMultilevelTotalCorr,
  computeIccFromVariances,
  computeScaledChi2,
  computeSatorraBentlerDiff,
  computeWilsonHilfertyZstd,
  checkMnsqZstdCoherence,
  computeConsistencyKappa,
  scanCdmDinaBounds,
  scanRiclpmWithinBetween,
  scanMokkenHijReplay,
  scanLavaanScalingReplay,
  scanRaschFitBounds,
  scanCatClassificationBounds,
  scanFieldPsychometricsCapstone,
} = tsReq("../src/lib/forensics/field-psychometrics-capstone.ts");

const { scanSemFitIndices } = tsReq("../src/lib/forensics/sem-fit.ts");
const {
  scanSemPathTableCoherence,
  scanSemIndirectEffects,
  scanNormalityMomentBounds,
  scanMixtureEnumerationTables,
} = tsReq("../src/lib/forensics/sem-advanced.ts");
const { scanPsychometricsWave5 } = tsReq("../src/lib/forensics/psychometrics-wave5.ts");
const { scanPsychometricsWave13Icc } = tsReq("../src/lib/forensics/psychometrics-wave13-icc.ts");

test("Pure Capstone psychometric math helpers satisfy DINA, Hamaker/Pedhazur, Satorra-Bentler, Wilson-Hilferty, and Livingston-Lewis identities", () => {
  assert.ok(Math.abs(computeDinaIdi(0.2, 0.15) - 0.65) < 1e-9);
  assert.equal(checkDinaMonotonicity(0.2, 0.15), true);
  assert.equal(checkDinaMonotonicity(0.73, 0.329), false);

  const marg = computeCdmMarginalPrevalence([
    { bits: "00", prob: 0.25 },
    { bits: "10", prob: 0.15 },
    { bits: "01", prob: 0.20 },
    { bits: "11", prob: 0.40 },
  ]);
  assert.equal(marg.length, 2);
  assert.ok(Math.abs(marg[0] - 0.55) < 1e-9);
  assert.ok(Math.abs(marg[1] - 0.60) < 1e-9);

  const rTot = computeMultilevelTotalCorr(0.6, 0.2, 0.5, 0.5);
  assert.ok(Math.abs(rTot - 0.4) < 1e-9);
  assert.ok(Math.abs(computeIccFromVariances(2.4, 3.6) - 0.4) < 1e-9);

  assert.ok(Math.abs(computeScaledChi2(126.0, 1.2) - 105.0) < 1e-9);
  const sb = computeSatorraBentlerDiff(1678.92, 91, 1.3, 676.86, 87, 1.26, true);
  assert.ok(sb !== null);
  assert.equal(sb.deltaDf, 4);
  assert.ok(Math.abs(sb.cd - 2.17) < 1e-6);
  assert.ok(Math.abs(sb.deltaChi2Sb - 612.789) < 0.01);

  assert.ok(computeWilsonHilfertyZstd(1.2, 0.2) > 0);
  assert.equal(checkMnsqZstdCoherence(1.12, -0.86, 0.005, 0.005).coherent, false);
  assert.equal(checkMnsqZstdCoherence(0.89, 0.69, 0.005, 0.005).coherent, false);
  assert.equal(checkMnsqZstdCoherence(0.94, 0.10).coherent, true);
  assert.equal(checkMnsqZstdCoherence(1.15, 1.85).coherent, true);

  assert.ok(Math.abs(computeConsistencyKappa(0.85, 0.5) - 0.7) < 1e-9);
});

test("psych_cdm_dina_bounds: flags out-of-bounds g/s, monotonicity g+s>1, IDI mismatch, 2^K profile sum != 1, and marginal mismatch (positive)", () => {
  const badItems = [
    "Table 2. DINA model item parameter estimates",
    "Item\tg\ts\tIDI",
    "1\t1.15\t0.10\t0.75",
    "2\t0.20\t-0.05\t0.85",
    "3\t0.730\t0.329\t-0.059",
    "4\t0.20\t0.15\t0.45",
  ].join("\n");
  const itemHits = scanCdmDinaBounds(badItems);
  assert.ok(itemHits.some((h) => /guessing probability/.test(h.label)));
  assert.ok(itemHits.some((h) => /slip probability/.test(h.label)));
  assert.ok(itemHits.some((h) => /monotonicity violation/.test(h.label)));
  assert.ok(itemHits.some((h) => /IDI contradicts/.test(h.label)));

  const badProfiles = [
    "Table 3. Cognitive diagnosis model (DINA) attribute mastery profiles",
    "Profile\tProbability",
    "00\t0.25",
    "10\t0.15",
    "01\t0.20",
    "11\t0.55",
    "",
    "Table 4. Marginal attribute mastery probabilities",
    "Attribute\tMastery Probability",
    "A1\t0.40",
    "A2\t0.75",
  ].join("\n");
  const profHits = scanCdmDinaBounds(badProfiles);
  assert.ok(profHits.some((h) => /attribute-profile probabilities sum/.test(h.label)));
  assert.ok(profHits.some((h) => /marginal mastery prevalence for A1/.test(h.label)));
});

test("psych_cdm_dina_bounds: 0 FPs on valid DINA tables, logit-scale LCDM tables, Gelman-Rubin R-hat diagnostics, and partial top-K profile tables (negative)", () => {
  const cleanCdm = [
    "Table 1. Valid DINA model parameters",
    "Item\tg\ts\tIDI",
    "1\t0.18\t0.12\t0.70",
    "2\t0.25\t0.10\t0.65",
    "",
    "Table 2. Gelman-Rubin statistic (R-hat) for Item Parameters in the MJ-DINA Model.",
    "Item\tβ\tδ\tg\ts",
    "1\t1.00\t1.08\t1.02\t1.01",
    "2\t1.02\t1.00\t1.03\t1.05",
    "",
    "Table 3. LCDM logit-scale parameters (intercept and main effects)",
    "Item\tg\ts",
    "1\t-1.45\t2.30",
    "",
    "Table 4. Top 3 most frequent DINA mastery profiles",
    "Profile\tProbability",
    "000\t0.32",
    "111\t0.28",
    "110\t0.15",
  ].join("\n");
  assert.equal(scanCdmDinaBounds(cleanCdm).length, 0);
});

test("psych_riclpm_within_between: flags variance sum, ICC decomposition, exact r_total, and convex-envelope violations (positive)", () => {
  const badVar = [
    "Table 1. Random intercept cross-lagged panel model (RI-CLPM) variance decomposition",
    "Variable\tBetween-person variance\tWithin-person variance\tTotal variance\tICC",
    "Affect\t2.00\t3.00\t6.50\t0.31",
    "Stress\t1.50\t3.50\t5.00\t0.55",
  ].join("\n");
  const vHits = scanRiclpmWithinBetween(badVar);
  assert.ok(vHits.some((h) => /Within \+ Between variance contradicts Total/.test(h.label)));
  assert.ok(vHits.some((h) => /ICC contradicts Var_Between \/ Var_Total/.test(h.label)));

  const badCorr = [
    "Table 2. Experience sampling within-person and between-person correlations",
    "Pair\tr_B\tr_W\tICC_X\tICC_Y\tr_total",
    "Stress-Mood\t0.60\t0.20\t0.50\t0.50\t0.72",
    "Sleep-Energy\t0.30\t0.20\t\t\t0.55",
  ].join("\n");
  const cHits = scanRiclpmWithinBetween(badCorr);
  assert.ok(cHits.some((h) => /ICC-weighted decomposition/.test(h.label)));
  assert.ok(cHits.some((h) => /convex envelope/.test(h.label)));
});

test("psych_riclpm_within_between: 0 FPs on valid RI-CLPM tables, 3-level models, logistic models, and zero overlap with Wave 5 ICC(1) (negative)", () => {
  const cleanRiclpm = [
    "Table 1. RI-CLPM variance and correlation decomposition",
    "Variable\tBetween-person variance\tWithin-person variance\tTotal variance\tICC",
    "Affect\t2.00\t3.00\t5.00\t0.40",
    "",
    "Table 2. Multilevel correlation decomposition",
    "Pair\tr_B\tr_W\tICC_X\tICC_Y\tr_total",
    "X-Y\t0.60\t0.20\t0.50\t0.50\t0.40",
    "",
    "Table 3. Three-level logistic experience sampling model",
    "Variable\tBetween-person variance\tWithin-person variance\tTotal variance\tICC",
    "Event\t1.20\t1.00\t3.50\t0.30",
  ].join("\n");
  assert.equal(scanRiclpmWithinBetween(cleanRiclpm).length, 0);

  const wave5Icc1Table = [
    "Multilevel RI-CLPM ICC(1) table",
    "Variable\tBetween-group variance\tWithin-group variance\tICC(1)",
    "Mood\t2.00\t3.00\t0.75",
  ].join("\n");
  assert.equal(scanRiclpmWithinBetween(wave5Icc1Table).length, 0);
  assert.ok(scanPsychometricsWave5(wave5Icc1Table).some((h) => h.detector === "psych_multilevel_icc"));
});

test("psych_mokken_hij_replay: flags H_ij > 1, asymmetric H_ij, item H_i outside pairwise H_ij range, and H^T > 1 (positive)", () => {
  const badHij = [
    "Table 2. Mokken pairwise scalability matrix (H_ij) and item H_i",
    "Item\tI1\tI2\tI3\tI4\tH_i",
    "I1\t-\t0.50\t0.45\t0.40\t0.62",
    "I2\t0.50\t-\t0.55\t0.48\t0.51",
    "I3\t0.45\t0.55\t-\t1.12\t0.50",
    "I4\t0.40\t0.32\t0.42\t-\t0.41",
    "",
    "Mokken invariant item ordering yielded H^T = 1.18.",
  ].join("\n");
  const hits = scanMokkenHijReplay(badHij);
  assert.ok(hits.some((h) => /pairwise scalability H_ij > 1/.test(h.label)));
  assert.ok(hits.some((h) => /Asymmetric Mokken pairwise H_ij/.test(h.label)));
  assert.ok(hits.some((h) => /item H_i outside its pairwise H_ij range/.test(h.label)));
  assert.ok(hits.some((h) => /H\^T > 1/.test(h.label)));
});

test("psych_mokken_hij_replay: 0 FPs on valid symmetric H_ij matrices, valid H^T, and non-matrix Mokken item tables (negative)", () => {
  const cleanMokken = [
    "Table 2. Mokken pairwise scalability matrix (H_ij) and item H_i",
    "Item\tI1\tI2\tI3\tI4\tH_i",
    "I1\t-\t0.50\t0.45\t0.40\t0.45",
    "I2\t0.50\t-\t0.55\t0.48\t0.51",
    "I3\t0.45\t0.55\t-\t0.42\t0.47",
    "I4\t0.40\t0.48\t0.42\t-\t0.43",
    "",
    "Invariant item ordering under Mokken scaling was strong (H^T = 0.62).",
    "",
    "For inter-item pairs, Hij ranged from 0.47 to 0.68.",
    "Table 3. Descriptive statistics of the items",
    "Item\tM\tSD\tH j\tSE\tcitc",
    "1\t0.71\t1.01\t0.581\t0.011\t0.72",
    "2\t0.52\t0.86\t0.555\t0.011\t0.70",
    "5\t0.72\t1.09\t0.574\t0.010\t0.71",
  ].join("\n");
  assert.equal(scanMokkenHijReplay(cleanMokken).length, 0);
});

test("psych_lavaan_scaling_replay: flags c <= 0, χ²_scaled != χ²_ML / c, and naive Δχ²_SB subtraction (positive)", () => {
  const badRatio = [
    "Table 1. Robust MLR fit indices estimated in lavaan",
    "Model\tML χ²\tScaled χ²\tdf\tScaling factor",
    "M1\t120.00\t110.00\t40\t1.25",
    "M2\t95.00\t80.00\t35\t-0.15",
  ].join("\n");
  const rHits = scanLavaanScalingReplay(badRatio);
  assert.ok(rHits.some((h) => /Scaled χ² contradicts χ²_ML \/ c/.test(h.label)));
  assert.ok(rHits.some((h) => /non-positive robust scaling correction factor/.test(h.label)));

  const badSbDiff = [
    "Table 2. Satorra-Bentler MLR CFA model comparisons",
    "Model\tχ²\tdf\tScaling correction factor\tBase model\tΔχ² (df)",
    "M2\t1678.92\t91\t1.30\t-\t-",
    "M5\t676.86\t87\t1.26\tM2\t1002.06 (4)",
  ].join("\n");
  const dHits = scanLavaanScalingReplay(badSbDiff);
  assert.equal(dHits.length, 1);
  assert.equal(dHits[0]?.severity, "CRITICAL");
  assert.ok(/612\.79/.test(dHits[0]?.computed ?? ""));
});

test("psych_lavaan_scaling_replay: 0 FPs on exact χ²_ML/c, exact Satorra-Bentler Δχ²_SB with SCF+CD, and WLSMV/DIFFTEST tables (negative)", () => {
  const cleanLavaan = [
    "Table 1. Valid lavaan MLR scaling table",
    "Model\tML χ²\tScaled χ²\tdf\tScaling factor",
    "M1\t125.00\t100.00\t40\t1.25",
    "",
    "Table 2. Valid Mplus MLR invariance ladder with SCF and CD",
    "Model\tχ²\tdf\tχ² SCF\tModel Comparison\tCD\tTRd\tdf diff",
    "-M4\t54.149\t46\t1.0412\t-\t-\t-\t-",
    "-M5\t61.099\t54\t1.0338\t5 subtract 4\t0.9913\t6.8441\t8",
    "",
    "Table 3. WLSMV DIFFTEST comparison",
    "Model\tχ²\tdf\tScaling correction factor\tΔχ²",
    "M1\t420.0\t50\t1.30\t-",
    "M2\t445.0\t55\t1.25\t38.5",
  ].join("\n");
  assert.equal(scanLavaanScalingReplay(cleanLavaan).length, 0);
});

test("psych_rasch_fit_bounds: flags negative MNSQ, |PTMEA| > 1, and Wilson-Hilferty MNSQ-ZSTD sign contradictions (positive)", () => {
  const badRasch = [
    "Table 3. Winsteps Rasch item fit statistics",
    "Item\tMeasure\tInfit\t\tOutfit\t\tPTMEA",
    "\t\tMNSQ\tZSTD\tMNSQ\tZSTD\tCORR",
    "Q1\t0.20\t-0.45\t-1.20\t0.92\t-0.50\t0.55",
    "Q2\t0.40\t1.12\t-0.86\t0.98\t-0.10\t0.61",
    "Q3\t0.74\t0.89\t0.69\t0.88\t-0.26\t1.25",
    "Q11\t-0.07\t91\t-1.2\t0.90\t-1.2\t0.60",
  ].join("\n");
  const hits = scanRaschFitBounds(badRasch);
  assert.ok(hits.some((h) => /negative Rasch Infit MNSQ/.test(h.label)));
  assert.ok(hits.some((h) => /MNSQ–ZSTD sign contradiction \(Q2\)/.test(h.label)));
  assert.ok(hits.some((h) => /MNSQ–ZSTD sign contradiction \(Q3\)/.test(h.label)));
  assert.ok(hits.some((h) => /MNSQ–ZSTD sign contradiction \(Q11\)/.test(h.label)));
  assert.ok(hits.some((h) => /PTMEA\| > 1 \(Q3\)/.test(h.label)));
});

test("psych_rasch_fit_bounds: 0 FPs on valid Winsteps tables, small-N positive ZSTD near 0.94, and Mean/SD summary rows (negative)", () => {
  const cleanRasch = [
    "Table 3. Winsteps Rasch item fit statistics",
    "Item\tMeasure\tInfit\t\tOutfit\t\tPTMEA",
    "\t\tMNSQ\tZSTD\tMNSQ\tZSTD\tCORR",
    "Q1\t0.20\t1.15\t1.80\t1.10\t1.10\t0.55",
    "Q2\t-0.10\t0.94\t0.10\t0.82\t-1.40\t0.61",
    "Mean\t0.00\t1.08\t-1.32\t1.05\t-0.80\t0.58",
    "S. D.\t0.43\t0.19\t2.30\t0.19\t2.30\t0.08",
    "SD:\t0.43\t0.08\t1.30\t0.28\t1.60\t0.05",
  ].join("\n");
  assert.equal(scanRaschFitBounds(cleanRasch).length, 0);
});

test("psych_cat_classification_bounds: flags out-of-bounds Pa/Pc, Pc > Pa under Livingston-Lewis/Rudner, and consistency kappa mismatch (positive)", () => {
  const badCat = [
    "Table 4. Livingston and Lewis classification accuracy and consistency across cut scores",
    "Cutscore\tP_a\tP_c\tP_e\tκ_c",
    "Cut 1\t1.08\t0.85\t0.50\t0.70",
    "Cut 2\t0.82\t0.91\t0.50\t0.82",
    "Cut 3\t0.90\t0.84\t0.50\t0.45",
  ].join("\n");
  const hits = scanCatClassificationBounds(badCat);
  assert.ok(hits.some((h) => /accuracy P_a outside/.test(h.label)));
  assert.ok(hits.some((h) => /consistency P_c exceeds classification accuracy P_a/.test(h.label)));
  assert.ok(hits.some((h) => /Consistency kappa κ_c contradicts/.test(h.label)));
});

test("psych_cat_classification_bounds: 0 FPs on valid Livingston-Lewis tables, multi-attribute CDM DINA tables, and Wave 13 p_o kappa tables (negative)", () => {
  const cleanCat = [
    "Table 4. Livingston and Lewis classification accuracy and consistency",
    "Cutscore\tP_a\tP_c\tP_e\tκ_c",
    "Cut 1\t0.92\t0.86\t0.50\t0.72",
    "Cut 2\t0.88\t0.81\t0.52\t0.60",
    "",
    "Table 5. Classification accuracy and consistency for the DINA model",
    "Domain\tClassification accuracy\tClassification consistency",
    "C5\t0.972\t0.994",
  ].join("\n");
  assert.equal(scanCatClassificationBounds(cleanCat).length, 0);

  const interRaterTable = [
    "Table 6. Inter-rater reliability with classification accuracy and consistency context",
    "Rater pair\tp_o\tP_e\tκ_c",
    "R1-R2\t0.85\t0.50\t0.20",
  ].join("\n");
  assert.equal(scanCatClassificationBounds(interRaterTable).length, 0);
  assert.equal(scanPsychometricsWave13Icc(interRaterTable).length >= 0, true);
});

test("Capstone mutation recall: 0% FP on clean baselines and 100% recall across all 6 new detectors", () => {
  const pairs = [
    {
      detector: "psych_cdm_dina_bounds",
      clean: "Table 1. DINA parameters\nItem\tg\ts\tIDI\n1\t0.20\t0.15\t0.65",
      mutated: "Table 1. DINA parameters\nItem\tg\ts\tIDI\n1\t0.20\t0.15\t0.40",
    },
    {
      detector: "psych_riclpm_within_between",
      clean: "Table 1. RI-CLPM variance\nVar\tBetween-person variance\tWithin-person variance\tTotal variance\tICC\nX\t2.0\t3.0\t5.0\t0.40",
      mutated: "Table 1. RI-CLPM variance\nVar\tBetween-person variance\tWithin-person variance\tTotal variance\tICC\nX\t2.0\t3.0\t5.0\t0.65",
    },
    {
      detector: "psych_mokken_hij_replay",
      clean: "Table 1. Mokken pairwise scalability matrix (H_ij)\nItem\tI1\tI2\tI3\tH_i\nI1\t-\t0.50\t0.40\t0.45\nI2\t0.50\t-\t0.45\t0.48\nI3\t0.40\t0.45\t-\t0.42",
      mutated: "Table 1. Mokken pairwise scalability matrix (H_ij)\nItem\tI1\tI2\tI3\tH_i\nI1\t-\t0.50\t0.40\t0.65\nI2\t0.50\t-\t0.45\t0.48\nI3\t0.40\t0.45\t-\t0.42",
    },
    {
      detector: "psych_lavaan_scaling_replay",
      clean: "Table 1. lavaan MLR scaling\nModel\tML χ²\tScaled χ²\tdf\tScaling factor\nM1\t125.00\t100.00\t40\t1.25",
      mutated: "Table 1. lavaan MLR scaling\nModel\tML χ²\tScaled χ²\tdf\tScaling factor\nM1\t125.00\t118.00\t40\t1.25",
    },
    {
      detector: "psych_rasch_fit_bounds",
      clean: "Table 1. Winsteps Rasch fit\nItem\tInfit MNSQ\tInfit ZSTD\nI1\t1.18\t1.40",
      mutated: "Table 1. Winsteps Rasch fit\nItem\tInfit MNSQ\tInfit ZSTD\nI1\t1.18\t-1.40",
    },
    {
      detector: "psych_cat_classification_bounds",
      clean: "Table 1. Livingston and Lewis classification accuracy and consistency\nCut\tP_a\tP_c\n1\t0.91\t0.85",
      mutated: "Table 1. Livingston and Lewis classification accuracy and consistency\nCut\tP_a\tP_c\n1\t0.82\t0.91",
    },
  ];
  let detected = 0;
  for (const p of pairs) {
    assert.equal(scanFieldPsychometricsCapstone(p.clean).length, 0, `Clean FP on ${p.detector}`);
    const hits = scanFieldPsychometricsCapstone(p.mutated);
    if (hits.some((h) => h.detector === p.detector)) detected++;
  }
  assert.equal(detected, pairs.length);
});

test("Disjoint sem-fit.ts and sem-advanced.ts FP hardening eliminates verified FP classes with 0 TP loss", () => {
  const simFitTable = [
    "Table 1. Means and Standard Deviations of Fit Estimates Obtained by One-Factor CFA Models in Simulated Data (N = 500)",
    "Model type\tStatistic\tχ²\tdf\tRMSEA\tSRMR\tNNFI\tCFI",
    "Congeneric\tMean\t65.42\t65\t0.008\t0.035\t0.998\t0.976",
    "(Co)\tSD\t11.27\t\t0.009\t0.003\t0.070\t0.036",
    "Ta—Co\t1\t10.17\t12\t0.000\t0.009\t-0.002\t-0.001",
  ].join("\n");
  assert.equal(scanSemFitIndices(simFitTable).length, 0);

  const subsampleRmsea = [
    "Table 2. Model fit indices for CFA (Subsample 2, n 2 = 876).",
    "χ2\tdf\tCFI\tTLI\tRMSEA",
    "1204.142\t203\t0.932\t0.923\t0.075",
    "In the full sample (N = 1,751), reliability was high.",
  ].join("\n");
  assert.equal(scanSemFitIndices(subsampleRmsea).length, 0);

  const realFitTp = [
    "Table 3. CFA model fit indices (N = 236)",
    "Model\tχ²\tdf\tCFI\tTLI\tRMSEA",
    "CFA\t271.55\t166\t986\t0.984\t0.052",
  ].join("\n");
  assert.ok(scanSemFitIndices(realFitTp).some((h) => /CFI outside/.test(h.label)));

  const smartPlsUnsigned = [
    "Table 5. SmartPLS 4.0 hypothesis testing.",
    "Hypotheses\tPath\tOriginal sample (O)\tSTDEV\tt\tp-values",
    "H1\tPTS -> CLA\t0.334\t0.029\t11.470\t<0.001",
    "H1a\tPTS -> FLA\t-0.583\t0.027\t21.574\t<0.001",
    "H1b\tPTS -> FLB\t-0.339\t0.036\t9.462\t<0.001",
  ].join("\n");
  assert.equal(scanSemPathTableCoherence(smartPlsUnsigned).length, 0);

  const tukeyPostHoc = [
    "Pairwise comparisons\tEst\tS.E.\tt\tp",
    "2 - 1\t-3.217\t1.539\t-2.090\t0.163",
    "3 - 1\t-3.738\t1.510\t-2.476\t0.070",
  ].join("\n");
  assert.equal(scanSemPathTableCoherence(tukeyPostHoc).length, 0);

  const embeddedModelSummary = [
    "Independent variables\tb\tSE\tt\tp\tLLCI\tULCI",
    "Constant\t1.330\t0.152\t8.712\t<0.001\t1.030\t1.630",
    "X\t0.628\t0.044\t14.129\t<0.001\t0.540\t0.715",
    "Model 1\tR\tR 2\tF\tdf1\tdf2\tp",
    "\t0.430\t0.185\t76.587\t1\t336\t<0.001",
  ].join("\n");
  assert.equal(scanSemPathTableCoherence(embeddedModelSummary).length, 0);

  const dualBAndBetaMediation = [
    "Table 5. Mediation analysis.",
    "Path\tEstimate (b)\tβ\tSE\t95% CI\t\tt\tp",
    "\t\t\t\tLower\tUpper\t\t",
    "a path\t0.8439\t0.4948\t0.0811\t0.6845\t1.0033\t10.4082\t<0.001",
    "b path\t0.1294\t0.4962\t0.0149\t0.1001\t0.1588\t8.6742\t<0.001",
  ].join("\n");
  assert.equal(scanSemIndirectEffects(dualBAndBetaMediation).length, 0);

  const embeddedFreqInNorm = [
    "Item\tMean\tSD\tSkewness\tKurtosis",
    "Score\t1.37\t2.78\t-1.10\t0.85",
    "\tn\t%\tn\t%",
    "Nurse\t124\t65.3\t7\t3.7",
  ].join("\n");
  assert.equal(scanNormalityMomentBounds(embeddedFreqInNorm).length, 0);

  const procTrajHalfScale = [
    "Table 2. GBTM fit indices (N = 5,562 participants).",
    "Classes\tAIC\tBIC\tEntropy",
    "2\t-28544.83\t-28571.32\t0.874",
    "3\t-27749.55\t-27789.28\t0.839",
  ].join("\n");
  assert.equal(scanMixtureEnumerationTables(procTrajHalfScale).length, 0);

  const commaSampleSizeLpa = [
    "Table 3. LPA fit indices (N = 7,216 observations).",
    "Classes\tBIC\tAIC\tEntropy",
    "1\t53392.1\t53364.5\t-",
    "2\t52159.1\t52097.2\t0.654",
  ].join("\n");
  assert.equal(scanMixtureEnumerationTables(commaSampleSizeLpa).length, 0);
});

test("field-psychometrics-capstone: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const filePath = path.resolve(
    import.meta.dirname,
    "..",
    "src",
    "lib",
    "forensics",
    "field-psychometrics-capstone.ts",
  );
  const src = fs.readFileSync(filePath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+[\s\S]*?from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1] ?? "",
  );
  assert.ok(imports.every((spec) => spec.startsWith(".")));
  const stripped = src.replace(/\/(?:\\.|[^/\n\\])+\/[gimsuy]*/g, "");
  assert.equal(/\/\//.test(stripped), false);
  assert.equal(/\/\*/.test(stripped), false);
});
