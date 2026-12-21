import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeIrtBFromSlopeIntercept,
  computeMirtMdisc,
  computeMirtMdiff,
  computeIrtLoadingFromA,
  computeIrtAFromLoading,
  computeIrtConditionalRelFromInfo,
  computeIrtConditionalRelFromSe,
  computeIrtDifG2,
  classifyDifDeltaR2,
  scanIrtSlopeIntercept,
  scanIrtLoadingA,
  scanIrtMarginalRel,
  scanIrtDifLr,
  scanPsychometricsWave11Thissen,
} = tsReq("../src/lib/forensics/psychometrics-wave11-thissen.ts");

test("Pure Wave-11 modern IRT math helpers satisfy textbook identities", () => {
  assert.ok(Math.abs(computeIrtBFromSlopeIntercept(2.0, -1.5) - 0.75) < 1e-9);
  assert.ok(Number.isNaN(computeIrtBFromSlopeIntercept(0, 1.0)));

  assert.ok(Math.abs(computeMirtMdisc([3.0, 4.0]) - 5.0) < 1e-9);
  assert.ok(Math.abs(computeMirtMdiff(-2.5, 5.0) - 0.5) < 1e-9);
  assert.ok(Number.isNaN(computeMirtMdisc([])));
  assert.ok(Number.isNaN(computeMirtMdiff(1.0, 0)));

  const lam = computeIrtLoadingFromA(1.57, 1.702);
  assert.ok(Math.abs(lam - 0.6780286) < 1e-5);
  assert.ok(Math.abs(computeIrtAFromLoading(lam, 1.702) - 1.57) < 1e-6);
  assert.ok(Number.isNaN(computeIrtAFromLoading(1.0, 1.702)));

  assert.ok(Math.abs(computeIrtConditionalRelFromInfo(10) - 0.9) < 1e-9);
  assert.ok(Math.abs(computeIrtConditionalRelFromSe(0.3) - 0.91) < 1e-9);
  assert.ok(Number.isNaN(computeIrtConditionalRelFromInfo(0)));
  assert.ok(Number.isNaN(computeIrtConditionalRelFromSe(-0.1)));

  assert.ok(Math.abs(computeIrtDifG2(-1005.5, -1000.0) - 11.0) < 1e-9);
  assert.equal(classifyDifDeltaR2(0.05, "zumbo_thomas"), "negligible");
  assert.equal(classifyDifDeltaR2(0.18, "zumbo_thomas"), "moderate");
  assert.equal(classifyDifDeltaR2(0.31, "zumbo_thomas"), "large");
  assert.equal(classifyDifDeltaR2(0.02, "jodoin_gierl"), "negligible");
  assert.equal(classifyDifDeltaR2(0.05, "jodoin_gierl"), "moderate");
  assert.equal(classifyDifDeltaR2(0.09, "jodoin_gierl"), "large");
});

test("psych_irt_slope_intercept: flags unidimensional b != -d/a, MDISC != sqrt(sum a^2), and MDIFF != -d/MDISC (positive)", () => {
  const badUni = [
    "Table 1. Unidimensional mirt 2PL slope-intercept and difficulty parameters",
    "Item\ta\td\tb",
    "Item 1\t2.00\t-1.60\t0.80",
    "Item 2\t1.50\t0.90\t-0.60",
    "Item 3\t1.80\t-1.80\t1.00",
    "Item 4\t2.00\t-1.00\t-0.50",
    "Item 5\t2.50\t-2.50\t0.40",
  ].join("\n");
  const uniHits = scanIrtSlopeIntercept(badUni);
  assert.equal(uniHits.length, 2);
  assert.ok(uniHits.every((h) => h.detector === "psych_irt_slope_intercept"));
  assert.ok(uniHits.some((h) => /Item 4/.test(h.label)));
  assert.ok(uniHits.some((h) => /Item 5/.test(h.label) && /1\.000/.test(h.computed)));

  const badMirt = [
    "Table 2. Multidimensional IRT (mirt) item parameters",
    "Item\ta1\ta2\td\tMDISC\tMDIFF",
    "I1\t1.20\t0.90\t-1.50\t1.50\t1.00",
    "I2\t1.60\t1.20\t-2.00\t2.80\t1.00",
    "I3\t2.00\t0.00\t-1.00\t2.00\t-1.20",
    "I4\t1.00\t0.00\t0.50\t-1.00\t0.50",
  ].join("\n");
  const mirtHits = scanIrtSlopeIntercept(badMirt);
  assert.ok(mirtHits.some((h) => /MDISC contradicts/.test(h.label) && /I2/.test(h.label)));
  assert.ok(mirtHits.some((h) => /MDIFF contradicts/.test(h.label) && /I3/.test(h.label)));
  assert.ok(mirtHits.some((h) => /Negative MIRT MDISC/.test(h.label) && /I4/.test(h.label)));
});

test("psych_irt_slope_intercept: 0 FPs on valid MIRT tables, MCQ A/B/C/D distractor grids, and LGM tables (negative)", () => {
  const clean = [
    "Table 1. Estimation of MIRT parameters of the items of the scale.",
    "Items\tDiscrimination parameters\t\t\t\t\t\tDifficulty parameters",
    "\tGeneral factor\tCognition\tLocomotion\tMDISC\tMDIFF1\tMDIFF2",
    "Immediate recall\t3.22\t0.78\t\t3.31\t-1.01\t-0.26",
    "Delayed recall\t9.55\t3.95\t\t10.34\t-1.01\t-0.59",
    "",
    "Table 2. Response Frequencies for Each Question Options (A-E)",
    "Question\tKEY\tA\tB\tC\tD\tE\tDiscrimination Index",
    "Q1\tE\t3.88\t24.27\t3.88\t4.85\t62.14\t0.29",
    "",
    "Table 3. Linear growth curve model predictors",
    "Intercept\tSlope\tRegression path\tB\tSE\tEst./SE\tp",
    "31.16\t-0.928\tIntercept <- Age\t0.155\t0.202\t0.764\t0.445",
  ].join("\n");
  assert.equal(scanIrtSlopeIntercept(clean).length, 0);
});

test("psych_irt_loading_a: flags a <-> lambda contradictions across all D scalings and h2 != lambda^2 (positive)", () => {
  const badTable = [
    "Table 2. Unidimensional mirt GRM item parameters",
    "Item\ta\tb1\tb2\tλ\th2",
    "001\t1.57\t-1.08\t0.48\t0.68\t0.46",
    "002\t2.45\t0.47\t1.19\t0.82\t0.67",
    "003\t3.04\t0.03\t0.74\t0.87\t0.76",
    "004\t2.45\t0.10\t0.90\t0.51\t0.26",
    "005\t1.57\t-0.50\t0.50\t0.68\t0.81",
  ].join("\n");
  const hits = scanIrtLoadingA(badTable);
  assert.equal(hits.length, 2);
  assert.ok(hits.every((h) => h.detector === "psych_irt_loading_a"));
  assert.ok(hits.some((h) => /004/.test(h.label) && /contradicts discrimination/.test(h.label)));
  assert.ok(hits.some((h) => /005/.test(h.label) && /communality h²/.test(h.label)));

  const badDirectH2 = [
    "Table 3. Graded response model item parameters and communality",
    "Item\ta\tb1\tb2\th2",
    "1\t2.36\t-0.10\t0.59\t0.66",
    "2\t1.70\t-0.20\t0.60\t0.50",
    "3\t2.36\t-0.30\t0.70\t0.21",
    "4\t1.57\t-0.40\t0.80\t0.46",
  ].join("\n");
  const ahHits = scanIrtLoadingA(badDirectH2);
  assert.equal(ahHits.length, 1);
  assert.ok(/communality h² contradicts discrimination/.test(ahHits[0]?.label ?? ""));
});

test("psych_irt_loading_a: 0 FPs on D=1.702, D=pi/sqrt(3), D=1.0, 4-factor MIRT spanner, and separate EFA+GRM tables (negative)", () => {
  const clean = [
    "Table 1. Factor loadings (D=pi/sqrt(3)) and IRT parameters",
    "Item\tFactor loading\ta\tb",
    "Skip Med\t0.81\t2.54\t2.47",
    "Skip Doc\t0.82\t2.62\t2.18",
    "",
    "Table 2. Probit (D=1.0) IRT parameters",
    "Item\ta\tF1\th2",
    "P1\t1.00\t0.707\t0.500",
    "P2\t2.00\t0.894\t0.800",
    "",
    "Table 3. Multidimensional item response theory (MIRT) 4-factor model",
    "Item\tFactor loading\t\t\t\tCommonality\tTau parameters",
    "\tF1\tF2\tF3\tF4\th2\ta1\ta2\ta3\ta4",
    "1\t0.034\t-0.053\t0.706\t0.053\t0.539\t-0.768\t-0.633\t-0.228\t1.532",
    "",
    "Table 4. Factorial structure and IRT parameters",
    "Items\tRobust EFA\t\t\tGraduated Response Model (IRT)",
    "\tF1\tIC95%\ta\tb1",
    "I_3\t0.80\t0.67-0.88\t2.92\t-0.48",
  ].join("\n");
  assert.equal(scanIrtLoadingA(clean).length, 0);
});

test("psych_irt_marginal_rel: flags conditional reliability contradictions against I(theta), SE(theta), and [0,1] bounds (positive)", () => {
  const badTable = [
    "Table 4. Conditional IRT Test Information and Reliability across Theta",
    "Theta\tI(θ)\tSE(θ)\tConditional reliability",
    "-2.0\t5.00\t0.45\t0.80",
    "0.0\t10.00\t0.32\t0.61",
    "2.0\t4.00\t0.50\t1.15",
  ].join("\n");
  const hits = scanIrtMarginalRel(badTable);
  assert.ok(hits.some((h) => h.detector === "psych_irt_marginal_rel" && /contradicts I\(θ\)/.test(h.label)));
  assert.ok(hits.some((h) => h.detector === "psych_irt_marginal_rel" && /contradicts SE\(θ\)/.test(h.label)));
  assert.ok(hits.some((h) => h.detector === "psych_irt_marginal_rel" && /exceeds 1\.0/.test(h.label)));

  const badProse = "The mirt graded response model yielded a marginal reliability = 1.14 across the sample.";
  const proseHits = scanIrtMarginalRel(badProse);
  assert.equal(proseHits.length, 1);
  assert.equal(proseHits[0]?.severity, "CRITICAL");
});

test("psych_irt_marginal_rel: 0 FPs on valid 1-1/I, I/(I+1), and CAT Mean SE Jensen-bound tables like PMC13312520 (negative)", () => {
  const clean = [
    "Table 4. Conditional IRT reliability using both Green (1 - 1/I) and Nicewander (I/(I+1)) conventions",
    "Theta\tI(θ)\tSE(θ)\tConditional reliability",
    "-1.0\t5.00\t0.447\t0.800",
    "0.0\t5.00\t0.447\t0.833",
    "1.0\t10.00\t0.316\t0.900",
    "",
    "Table 5. CAT simulation stopping rules",
    "Stopping rule\tMean SE (θ)\tMarginal reliability",
    "None\t0.32\t0.87",
    "SE(θ) <= 0.3\t0.37\t0.85",
  ].join("\n");
  assert.equal(scanIrtMarginalRel(clean).length, 0);
});

test("psych_irt_dif_lr: flags G2 vs LL, chi2 p-value mismatches, lordif Delta-R2 telescoping, and Zumbo/Jodoin labels (positive)", () => {
  const badLr = [
    "Table 3. Likelihood-ratio DIF tests from mirt",
    "Item\tLL_constrained\tLL_free\tG2\tdf\tp",
    "I1\t-1020.0\t-1015.0\t10.00\t2\t0.0067",
    "I2\t-1020.0\t-1015.0\t2.50\t2\t0.2865",
    "I3\t-1020.0\t-1019.7\t577\t2\t0.749",
  ].join("\n");
  const lrHits = scanIrtDifLr(badLr);
  assert.ok(lrHits.some((h) => h.detector === "psych_irt_dif_lr" && /G² contradicts/.test(h.label) && /I2/.test(h.label)));
  assert.ok(lrHits.some((h) => h.detector === "psych_irt_dif_lr" && /p-value contradicts/.test(h.label) && /I3/.test(h.label)));

  const badLogistic = [
    "DIF effect size followed Zumbo and Thomas (1999) guidelines.",
    "Table 4. Ordinal logistic regression DIF (lordif)",
    "Item\tR2_12\tR2_23\tR2_13\tEffect Size",
    "Q1\t0.020\t0.015\t0.035\tNegligible",
    "Q2\t0.020\t0.015\t0.085\tLarge",
    "",
    "Table 5. Nested Model 2 vs Model 3 DIF",
    "Item\tR2_2\tR2_3\tΔR2",
    "Q3\t0.240\t0.295\t0.145",
  ].join("\n");
  const logHits = scanIrtDifLr(badLogistic);
  assert.ok(logHits.some((h) => /ΔR²_13 contradicts/.test(h.label) && /Q2/.test(h.label)));
  assert.ok(logHits.some((h) => /effect-size label contradicts/.test(h.label) && /Q2/.test(h.label)));
  assert.ok(logHits.some((h) => /R²_Model3 − R²_Model2/.test(h.label) && /Q3/.test(h.label)));
});

test("psych_irt_dif_lr: 0 FPs on Bonferroni-adjusted DIF tables, lordif p-value columns, and adjacent chi2+delta-chi2 tables (negative)", () => {
  const clean = [
    "Table 8. Evidence of differential item functioning using the likelihood ratio test",
    "Items\tAIC\tBIC\tX2\tdf\tP value",
    "Disrespected\t-0.94\t6.45\t4.94\t2\t0.254",
    "Excluded\t1.66\t9.05\t2.34\t2\t0.466",
    "P-value adjusted for multiple comparisons using Bonferroni correction.",
    "",
    "Table 1. lordif DIF analysis",
    "Item\tχ2 12\tχ2 13\tχ2 23\tMcFadden's pseudo R2 12\tMcFadden's pseudo R2 13\tMcFadden's pseudo R2 23",
    "1\t0.0101\t0.0018\t0.0143\t0.0020\t0.0038\t0.0018",
    "",
    "Table 2. Invariance / DIF model comparison",
    "Model\tχ2\tdf\tΔχ2 (Δdf)\tp\tCFI",
    "Thresholds + loadings\t27.40\t26\t4.88 (3)\t0.180\t1.000",
  ].join("\n");
  assert.equal(scanIrtDifLr(clean).length, 0);
});

test("psychometrics-wave11-thissen: pure MIT TypeScript with zero external package imports and zero inline comments", () => {
  const srcPath = path.resolve("src/lib/forensics/psychometrics-wave11-thissen.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+[^;]+from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  assert.ok(
    imports.every((spec) => spec?.startsWith("./") || spec?.startsWith("../")),
    `Unexpected non-local imports: ${imports.join(", ")}`,
  );
  assert.equal(/(^|\s)\/\//.test(src), false, "Inline // comments are disallowed");
  assert.equal(/\/\*/.test(src), false, "Block /* */ comments are disallowed");
  assert.equal(scanPsychometricsWave11Thissen("").length, 0);
});

test("IRT reliability distinguishes decimal percentages, marginal summaries and conditional rows", () => {
  assert.equal(scanIrtMarginalRel("The mirt model yielded a marginal reliability of 5.2%.").length, 0);
  assert.equal(scanIrtMarginalRel("IRT test information\nTheta\tI(θ)\tSE(θ)\tMarginal reliability\n0\t10.00\t0.32\t0.67").length, 0);
  assert.ok(scanIrtMarginalRel("Theta\tI(θ)\tConditional reliability\n0\t10.00\t0.61").length > 0);
});
