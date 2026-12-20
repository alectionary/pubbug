import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { auditSemCodeFile } = tsReq("../src/lib/forensics/sem-code-audit.ts");
const { runLogicChecks } = tsReq("../src/lib/forensics/logic-checks.ts");
const {
  scanSemFitIndices,
  computeSatorraBentlerDiff,
} = tsReq("../src/lib/forensics/sem-fit.ts");
const { scanSemAdvanced } = tsReq("../src/lib/forensics/sem-advanced.ts");
const {
  runGrimScan,
  runGrimSummary,
  feasibleIntegerSums,
  minSampleSdForIntegerSum,
  checkGrimmerMinSd,
} = tsReq("../src/lib/forensics/grim.ts");
const {
  scanInlineStats,
  computeStudentT,
  computeWelchT,
  compute2x2Chi2Variants,
} = tsReq("../src/lib/forensics/inline-stats.ts");
const {
  scanAnovaOmega,
  scanSymmetricCiMidpoint,
} = tsReq("../src/lib/forensics/advanced.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");


test("FP Fix 1: sem-code-audit skips lavaan/simsem NA*var + num*var idiom while catching real cross-line duplicates", () => {
  const cleanSimsem = `
library(simsem)
library(lavaan)
pop_model <- "
eta =~ NA*i1 + 0.7*i1 + 0.7*i2 + 0.7*i3 + 0.7*i4
eta2 =~ 0.8*j1 + NA*j1 + 0.6*j2 + 0.6*j3
eta ~~ 0.5*eta
"
`;
  const cleanHits = auditSemCodeFile({ name: "sim.R", content: cleanSimsem }).filter(
    (f) => f.rule === "sem_duplicate_path_or_var",
  );
  assert.equal(cleanHits.length, 0);

  const realCrossLineDup = `
library(lavaan)
model <- "
eta =~ NA*i1 + 0.7*i1 + 0.7*i2 + 0.7*i3
eta =~ 0.9*i1
"
`;
  const crossHits = auditSemCodeFile({ name: "dup.R", content: realCrossLineDup }).filter(
    (f) => f.rule === "sem_duplicate_path_or_var",
  );
  assert.equal(crossHits.length, 1);

  const sameLineNonNaDup = `
library(lavaan)
model <- "
eta =~ 0.5*i1 + 0.7*i1 + 0.7*i2
"
`;
  const sameHits = auditSemCodeFile({ name: "dup2.R", content: sameLineNonNaDup }).filter(
    (f) => f.rule === "sem_duplicate_path_or_var",
  );
  assert.equal(sameHits.length, 1);
});

test("FP Fix 2: logic-checks guards p = <int> dimension notation (Agronomy 2021) while catching impossible p-values", () => {
  const cleanMatrixNotation =
    "where Y is a px 1 vector of endogenous variables (p = 4): yield (YLD), spikes per square meter, kernels per spike, and kernel weight; B is the pxp coefficient matrix. Also consider a p-dimensional model with p = 12 predictors.";
  const cleanHits = runLogicChecks(cleanMatrixNotation).filter(
    (f) => f.detector === "impossible_metric_bound",
  );
  assert.equal(cleanHits.length, 0);

  const badDecimalP = "Group comparison yielded t(46) = 2.15, p = 1.42.";
  const badDecHits = runLogicChecks(badDecimalP).filter(
    (f) => f.detector === "impossible_metric_bound",
  );
  assert.equal(badDecHits.length, 1);

  const badIntPWithStatTest = "The ANOVA showed F(2, 45) = 0.88, p = 2.";
  const badIntHits = runLogicChecks(badIntPWithStatTest).filter(
    (f) => f.detector === "impossible_metric_bound",
  );
  assert.equal(badIntHits.length, 1);
});

test("FP Fix 3: logic-checks guards PDF dual-layer duplicate blocks (Educ. Sci. 2024) while catching true duplicate rows", () => {
  const pdfDualLayer = [
    "Table 4. Standardized estimates for the indirect effects of Model 3.",
    "Total Indirect\tIndirect Effect Mediated by TB\tIndirect Effect Mediated by TJS",
    "[ − 0.220, − 0.207]\t[ − 0.116, − 0.109]\t[ − 0.104, − 0.099]",
    "NITL\t− 0.335 Table 4. Standardized estimates − 0.131 for the indirect effects of Model 3. − 0.204",
    "[ − 0.341, − 0.330]\t[ − 0.134, − 0.128]\t[ − 0.207, − 0.202]",
    "Total Indirect\tIndirect Effect Mediated by TB\tIndirect Effect Mediated by TJS",
    "5.1. Does TL Influence TJS in Rural Schools? [ − 0.220, − 0.207]\t[ − 0.116, − 0.109]\t[ − 0.104, − 0.099]",
    "practices, ITL and NITL, presented an impressive and positive effect on TJS. The findings [ − 0.341, − 0.330]\t[ − 0.134, − 0.128]\t[ − 0.207, − 0.202]",
  ].join("\n");
  const cleanHits = runLogicChecks(pdfDualLayer).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(cleanHits.length, 0);

  const realFabricatedDup = [
    "Table 2. Biochemical markers across treatment arms.",
    "Variable\tBaseline\tWeek 4\tWeek 8\tWeek 12",
    "CRP (mg/L)\t12.45\t10.82\t8.91\t6.34",
    "TNF-alpha (pg/mL)\t12.45\t10.82\t8.91\t6.34",
  ].join("\n");
  const realHits = runLogicChecks(realFabricatedDup).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(realHits.length, 1);
});


test("Identity 1: Satorra-Bentler scaled Δχ² replay catches Abbott (2010) erroneous (T0-T1)/cd, negative Δχ², wrong Δdf, and ΔAIC mismatch while passing exact SB", () => {
  const sb = computeSatorraBentlerDiff(350.161, 181, 1.456, 295.571, 178, 1.463);
  assert.ok(sb);
  assert.equal(sb.dfDiff, 3);
  assert.ok(Math.abs(sb.tSb - 74.3889) < 0.01);
  assert.ok(Math.abs(sb.tNaiveDivCd - 52.4568) < 0.01);
  assert.ok(Math.abs(sb.expectedDeltaAic - 71.414) < 0.02);

  const abbottProse =
    "Initial model: χ²(181) = 350.161, Scaling = 1.456, AIC = 52830.056. Refined model: χ²(178) = 295.571, Scaling = 1.463, AIC = 52758.669. Satorra-Bentler scaled chi-square difference χ²(3) = 52.457, p < .001.";
  const abbottHits = scanSemFitIndices(abbottProse);
  assert.ok(
    abbottHits.some(
      (f) =>
        f.label.includes("Satorra-Bentler") &&
        f.explanation.includes("(T₀ − T₁)/cd"),
    ),
    `Expected Satorra-Bentler naive-quotient diagnosis, got: ${JSON.stringify(abbottHits)}`,
  );

  const abbottNeg =
    "General-factor model: χ²(179) = 319.462, Scaling = 1.488. Refined model: χ²(178) = 295.571, Scaling = 1.463. Satorra-Bentler scaled difference χ²(2) = -21.803.";
  const negHits = scanSemFitIndices(abbottNeg);
  assert.ok(
    negHits.some((f) => f.label.includes("Negative Satorra-Bentler")),
    `Expected negative SB finding, got: ${JSON.stringify(negHits)}`,
  );

  const badAicTable = [
    "Model\tχ²\tdf\tScaling\tΔχ²\tΔdf\tAIC",
    "Initial\t350.161\t181\t1.456\t—\t—\t52830.056",
    "Refined\t295.571\t178\t1.463\t74.389\t3\t52790.000",
  ].join("\n");
  const aicHits = scanSemFitIndices(badAicTable);
  assert.ok(
    aicHits.some((f) => f.label.includes("ΔAIC")),
    `Expected ΔAIC mismatch, got: ${JSON.stringify(aicHits)}`,
  );

  const cleanSbTable = [
    "Model\tχ²\tdf\tScaling\tΔχ²\tΔdf\tAIC",
    "Initial\t350.161\t181\t1.456\t—\t—\t52830.056",
    "Refined\t295.571\t178\t1.463\t74.389\t3\t52758.669",
  ].join("\n");
  assert.equal(scanSemFitIndices(cleanSbTable).length, 0);
});

test("Identity 2: Inline two-sample t replay, between-group df mismatch, paired-t feasibility, and inline 2x2 chi2", () => {
  assert.ok(Math.abs(computeStudentT(5.33, 0.94, 24, 5.29, 1.01, 24) - 0.142) < 0.005);
  assert.ok(Math.abs(computeWelchT(5.33, 0.94, 24, 5.29, 1.01, 24) - 0.142) < 0.005);
  const chiVars = compute2x2Chi2Variants(14, 24, 13, 24);
  assert.ok(chiVars && Math.abs(chiVars.pearson - 0.0847) < 0.002 && chiVars.yates === 0);

  const sorensonSnippet = [
    "A total of 24 MDD and 24 CTL participants completed the study.",
    "Stimuli were 24 positive and 24 negative adjectives.",
    "Positive words did not differ from negative words in arousal (negative: M = 5.33, SD = 0.94; positive: M = 5.29, SD = 1.01; t(46) = 0.52, p = 0.60).",
    "Depressed participants obtained higher BDI scores (MDD: M = 30.33, SD = 8.08; CTL: M = 2.50, SD = 3.31; t(46) = 15.61, p < .001).",
    "Groups did not differ in word selection ratio (MDD: M = 1.01, SD = 0.173; CTL: M = 1.01, SD = 0.168; t(23) = 0.01, p = 0.99).",
    "Gender did not differ (MDD: 14 female; CTL: 13 female; χ²(1, 48) = 0.03, p > 0.1).",
  ].join(" ");
  const sHits = scanInlineStats(sorensonSnippet);
  assert.ok(
    sHits.some((f) => f.detector === "inline_t_replay" && f.reported.includes("0.52")),
    `Expected arousal t-replay hit, got: ${JSON.stringify(sHits)}`,
  );
  assert.ok(
    sHits.some((f) => f.label.includes("paired-sample df = 23")),
    `Expected between-group df=23 hit, got: ${JSON.stringify(sHits)}`,
  );
  assert.ok(!sHits.some((f) => f.reported.includes("15.61")));
  assert.ok(!sHits.some((f) => f.detector === "inline_prose_chi2"));

  const ancovaText =
    "A total of 24 MDD and 24 CTL participants completed the task. An ANCOVA controlling for age showed (MDD: M = 5.33, SD = 0.94; CTL: M = 5.29, SD = 1.01; t(46) = 0.95, p = 0.35).";
  assert.equal(scanInlineStats(ancovaText).length, 0);

  const impossiblePaired =
    "A paired-samples t-test showed a difference between pre and post (Pre: M = 10.00, SD = 2.00; Post: M = 8.00, SD = 2.00; t(24) = 1.10, p = 0.28).";
  const pHits = scanInlineStats(impossiblePaired);
  assert.equal(
    pHits.filter((f) => f.detector === "inline_paired_t_bounds").length,
    1,
  );

  const validPaired = [
    "A paired-samples t-test showed a difference between pre and post (Pre: M = 10.00, SD = 2.00; Post: M = 8.00, SD = 2.00; t(24) = 5.00, p < 0.001).",
    "In addition, post-hoc paired t-tests showed that controls matched more novel than practiced words (novel: M = 3.46, SD = 1.10; practiced: M = 2.04, SD = 1.30; t(23) = 4.10, p < .001), a difference not shown by depressed participants (novel: M = 2.75, SD = 1.03; practiced: M = 2.45, SD = 0.93; t(23) = 1.30, p > 0.1).",
  ].join("\n");
  assert.equal(scanInlineStats(validPaired).length, 0);

  const badChi2 =
    "A total of 24 MDD and 24 CTL participants enrolled. Gender differed across groups (MDD: 14 female; CTL: 13 female; χ²(1, 48) = 4.85, p = 0.028).";
  const cHits = scanInlineStats(badChi2);
  assert.equal(
    cHits.filter((f) => f.detector === "inline_prose_chi2").length,
    1,
  );

  const goodChi2 =
    "A total of 25 GroupA and 25 GroupB participants enrolled. Response differed (GroupA: 18/25; GroupB: 8/25; χ²(1, 50) = 8.01, p = 0.005).";
  assert.equal(scanInlineStats(goodChi2).length, 0);
});

test("Identity 3: Document-scoped GRIM catches Sorenson MDD M=2.45 (n=24) and GRIMMER minimum-SD floor catches impossible SD while skipping continuous/midpoint counts", () => {
  assert.deepEqual(feasibleIntegerSums(2.5, 24, 2), [60]);
  const minSd = minSampleSdForIntegerSum(60, 24);
  assert.ok(Math.abs(minSd - Math.sqrt((12 * 12) / (24 * 23))) < 1e-6);
  assert.equal(checkGrimmerMinSd(2.5, 0.2, 24, 2, 2).possible, false);
  assert.equal(checkGrimmerMinSd(2.5, 0.55, 24, 2, 2).possible, true);

  const sorensonGrimText = [
    "Exclusions yielded a total of 24 MDD and 24 CTL participants.",
    "Groups did not differ in the number of minutes (MDD: M = 11.43, SD = 3.25; CTL: M = 11.35, SD = 3.64; t(46) = 0.08).",
    "Groups did not differ in the number of turns prior to the mid-point (MDD: M = 70.79, SD = 14.08; CTL: M = 71.73, SD = 21.12; t(46) = 0.18).",
    "Groups did not differ in the total number of practiced positive words solved in the first half of the second grid (MDD: M = 2.45, SD = 0.93; CTL: M = 2.04, SD = 1.30; t(46) = 1.28).",
  ].join("\n");
  const grimHits = runGrimScan(sorensonGrimText);
  assert.equal(grimHits.length, 1);
  assert.ok(grimHits[0]?.rawMatch.includes("2.45"));

  const grimmerBad =
    "Total BDI score for the sample was M = 2.50, SD = 0.20, n = 24.";
  const grimmerHits = runGrimScan(grimmerBad);
  assert.equal(grimmerHits.length, 1);
  assert.ok(grimmerHits[0]?.explanation.includes("GRIMMER"));

  const grimmerOk =
    "Total BDI score for the sample was M = 2.50, SD = 0.55, n = 24.";
  assert.equal(runGrimScan(grimmerOk).length, 0);
  assert.equal(runGrimSummary("Mean = 2.23 (N = 3)").checked, 1);
});

test("Identity 4: Cross-table CFA loading -> CR/AVE join catches PMC9529283 Fluency (k=3, CR=.69 vs .659/ceiling .671) while passing Elaboration & Personality", () => {
  const pmc9529283Tables = [
    "Table 2",
    "Final EFA Pattern Matrix",
    "Factor\tItems\tLoading value\tCommonalities",
    "Fluency\t11\t0.46\t0.30",
    "\t12\t0.70\t0.45",
    "\t16\t0.73\t0.48",
    "\t19\t0.65\t0.49",
    "",
    "Table 5",
    "Final CFA Solution for the CASES - Standardized Regression Weights",
    "Factor\tOriginal Item\tFinal Item\tDescription\tStandardized Regression Weights",
    "Fluency\t11\t1\tMake up stories\t.58",
    "\t12\t2\tFirst to say game\t.75",
    "\t19\t3\tLove creating games\t.54",
    "Elaboration\t5\t4\tMany endings\t.61",
    "\t7\t5\tHeard stories\t.47",
    "\t9\t6\tStories from dreams\t.66",
    "Personality\t14\t7\tHard puzzle\t.53",
    "\t15\t8\tBuild LEGO\t.67",
    "\t21\t9\tEnjoy playing\t.38",
    "",
    "Table 6",
    "Construct Reliability and Validity of the CASES",
    "Factor\tCR\tAVE",
    "Fluency\t.69\t.40",
    "Elaboration\t.60\t.34",
    "Personality\t.54\t.29",
  ].join("\n");

  const hits = scanSemAdvanced(pmc9529283Tables);
  assert.equal(hits.length, 1, `Expected exactly 1 hit (Fluency), got: ${JSON.stringify(hits)}`);
  assert.ok(hits[0]?.label.includes("Fluency"));
  assert.ok(hits[0]?.explanation.includes("Spearman-Brown ceiling"));

  const fixedTables = pmc9529283Tables.replace("Fluency\t.69\t.40", "Fluency\t.66\t.40");
  assert.equal(scanSemAdvanced(fixedTables).length, 0);
});

test("Identity 5: Cross-block SEM fit assembly + baseline-χ²0 swap catches PMC9549451 while passing consistent cross-block MCFA", () => {
  const pmc9549451 = [
    "Assessment of latent scale structure",
    "The MCFA revealed that the two integrating conditions of common understanding and accountability were a good fit to the data, χ 2 (df = 90, N = 676 respondents, N = 212 teams) = 4335.45, p < 0.0001, CFI = 0.93, SRMR within teams = 0.05, SRMR between teams = 0.06 (see Fig. 1 ).",
    "Fig. 1",
    "Results of Multilevel Confirmatory Factor Analysis Note. χ 2 = 4335.45, p < 0.0001, CFI = 0.93, RMSEA = 0.08, SRMR within PACTs = 0.05, SRMR between PACTs = 0.06.",
  ].join("\n");

  const hits = scanSemFitIndices(pmc9549451);
  assert.ok(
    hits.some((f) => f.label.includes("Baseline independence-model")),
    `Expected baseline-model swap diagnosis, got: ${JSON.stringify(hits)}`,
  );

  const validMcfa = [
    "The MCFA showed good fit, χ 2 (df = 68, N = 676 respondents) = 365.20, p < 0.0001, CFI = 0.93, SRMR = 0.05.",
    "Fig. 1 Note. χ 2 = 365.20, CFI = 0.93, RMSEA = 0.08, SRMR = 0.05.",
  ].join("\n");
  assert.equal(scanSemFitIndices(validMcfa).length, 0);
});

test("Identity 6: ANOVA partial ω² flags impossible F/df/N mismatches (inline & table) while passing valid Olejnik-Algina values", () => {
  const badInline =
    "One-way ANOVA revealed a main effect of group, F(2, 97) = 8.50, p < .001, partial ω² = 0.38.";
  assert.equal(scanAnovaOmega(badInline).length, 1);

  const goodInline =
    "One-way ANOVA revealed a main effect of group, F(2, 97) = 8.50, p < .001, partial ω² = 0.13.";
  assert.equal(scanAnovaOmega(goodInline).length, 0);

  const badTable = [
    "Effect\tdf\tF\tpartial ω²",
    "dim\t1\t25.00\t0.42",
    "resp\t2\t4.00\t0.057",
    "residual\t96\t—\t—",
  ].join("\n");
  const tblHits = scanAnovaOmega(badTable);
  assert.equal(tblHits.length, 1);
  assert.ok(tblHits[0]?.label.includes("dim"));

  const goodTable = badTable.replace("0.42", "0.194");
  assert.equal(scanAnovaOmega(goodTable).length, 0);
});

test("Identity 7A: Symmetric CI midpoint catches Kupzyk Table D.1 two-SE off-center interval while skipping OR/HR/bootstrap CIs", () => {
  const kupzykTable = [
    "Condition\tEstimate\tTwo-SE Interval",
    "Cond 1\t0.05021\t(.04744, .05279)",
    "Cond 2\t0.05000\t(.04750, .05250)",
  ].join("\n");
  const hits = scanSymmetricCiMidpoint(kupzykTable);
  assert.equal(hits.length, 1);
  assert.ok(hits[0]?.reported.includes("0.05021"));

  const linearBad =
    "The mean difference = 4.20, 95% CI [2.00, 5.20] favored treatment.";
  assert.equal(scanSymmetricCiMidpoint(linearBad).length, 1);

  const negativeTwins = [
    "The indirect effect was b = 0.14, 95% CI [0.04, 0.38] via 5,000 bootstrap samples (BCa).",
    "Adjusted odds ratio OR = 2.10, 95% CI [1.20, 3.68].",
    "The mean difference = 4.20, 95% CI [3.10, 5.30] was symmetric.",
  ].join("\n");
  assert.equal(scanSymmetricCiMidpoint(negativeTwins).length, 0);
});

test("Identity 7B: Attrition-inflation arithmetic catches N*(1+r) error while passing exact ceil(N/(1-r))", () => {
  const badAttrition =
    "Power analysis required 200 completers. Accounting for 15% attrition, we will enroll 230 participants.";
  const hits = runLogicChecks(badAttrition).filter(
    (f) => f.detector === "attrition_inflation",
  );
  assert.equal(hits.length, 1);
  assert.ok(hits[0]?.expected.includes("236"));

  const goodAttrition =
    "Power analysis required 200 completers. Accounting for 15% attrition, we will enroll 236 participants.";
  const cleanHits = runLogicChecks(goodAttrition).filter(
    (f) => f.detector === "attrition_inflation",
  );
  assert.equal(cleanHits.length, 0);
});

test("End-to-end audit.ts wiring runs new detectors cleanly", async () => {
  const sample = [
    "A total of 24 MDD and 24 CTL participants enrolled.",
    "One-way ANOVA gave F(2, 97) = 8.50, p < .001, partial ω² = 0.38.",
    "Arousal comparison: negative: M = 5.33, SD = 0.94; positive: M = 5.29, SD = 1.01; t(46) = 0.52, p = 0.60.",
    "Power analysis required 200 completers; accounting for 15% attrition, we enrolled 230 participants.",
  ].join("\n");
  const report = await runDeterministicAudit(sample);
  const advDetectors = new Set(report.advancedChecks.map((f) => f.detector));
  const logicDetectors = new Set(report.logicChecks.map((f) => f.detector));
  assert.ok(advDetectors.has("anova_omega"));
  assert.ok(advDetectors.has("inline_t_replay"));
  assert.ok(logicDetectors.has("attrition_inflation"));
});
