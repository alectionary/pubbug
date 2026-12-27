import assert from "node:assert/strict";
import test from "node:test";
import { runLogicChecks } from "../src/lib/forensics/logic-checks.ts";

test("duplicate_numeric_row suppresses periodic factorial/simulation column subheaders while keeping real copy-pasted data rows", () => {
  const simulationTables = [
    "Table 17 Parameter Bias in Conditions with 10 Factor Indicators",
    "50\t150\t400\t50\t150\t400\t50\t150\t400",
    "a1\t0.13\t0.04\t0.01\t0.04\t0.01\t0.00\t0.02\t0.01\t0.00",
    "",
    "Table 20 Results for Standard Error Bias in Conditions with 20 Factor Indicators",
    "𝜃\t50\t150\t400\t50\t150\t400\t50\t150\t400",
    "b1\t0.09\t0.00\t0.00\t0.20\t0.22\t0.13\t0.22\t0.17\t0.25",
  ].join("\n");

  const simFindings = runLogicChecks(simulationTables).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(
    simFindings.length,
    0,
    `Periodic integer grid subheader must not false-flag duplicate_numeric_row, got ${JSON.stringify(simFindings)}`,
  );

  const realDuplicate = [
    "Group A\t0.48\t0.46\t0.42\t0.14\t0.07\t0.04",
    "Group B\t0.48\t0.46\t0.42\t0.14\t0.07\t0.04",
  ].join("\n");

  const dupFindings = runLogicChecks(realDuplicate).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(
    dupFindings.length,
    1,
    "True duplicated empirical decimal rows must still be flagged by duplicate_numeric_row",
  );
});

test("duplicate_numeric_row suppresses embedded R/lavaan model syntax while keeping real starred table duplicates", () => {
  const lavaanCode = [
    '"sp16 | (-1.387)*t1 + (-\t"cp24 | (-1.883)*t1 + (-1.1)*t2 + (-0.483)*t3 +',
    '.68)*t2 + (-0.05)*t3 +\t"cp26 | (-1.883)*t1 + (-1.1)*t2 + (-0.483)*t3 +',
    '"sp18 | (-1.387)*t1 + (-\t"cp27 | (-1.883)*t1 + (-1.1)*t2 + (-0.483)*t3 +',
    '.68)*t2 + (-0.05)*t3 +\t"cp29 | (-1.883)*t1 + (-1.1)*t2 + (-0.483)*t3 +',
    "tp1 | (-1.79)*t1\t+ (-.985)*t2\t+ (-0.54)*t3 +\t(0.49)*t4",
    "tp2 | (-1.79)*t1\t+ (-.985)*t2\t+ (-0.54)*t3 +\t(0.49)*t4",
    "f1 =~ 0.70*x1 + 0.65*x2 + 0.80*x3 + 0.75*x4",
    "f2 =~ 0.70*x1 + 0.65*x2 + 0.80*x3 + 0.75*x4",
  ].join("\n");

  const codeFindings = runLogicChecks(lavaanCode).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(
    codeFindings.length,
    0,
    `Embedded lavaan/R syntax must not false-flag duplicate_numeric_row, got ${JSON.stringify(codeFindings)}`,
  );

  const starredDuplicate = [
    "Factor A\t12.48 (0.12)*\t14.46 (0.09)**\t16.42 (0.11)\t18.14 (0.04)*\tHigh",
    "Factor B\t12.48 (0.12)*\t14.46 (0.09)**\t16.42 (0.11)\t18.14 (0.04)*\tHigh",
  ].join("\n");
  const starredFindings = runLogicChecks(starredDuplicate).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(
    starredFindings.length,
    1,
    "True duplicated empirical rows with significance stars must still be flagged",
  );
});

test("impossible_metric_bound suppresses IRT Persons/Items panel labels (P=500 I=20) while flagging impossible p-values", () => {
  const irtPlot =
    "r = 0.963 1 4 -0.5 0.0 2.0 True -0.5 -1 3 -1.0 0.4 P=500 I=20 -1.0 1.0 P=150 I=35 SD 2";
  const irtFindings = runLogicChecks(irtPlot).filter(
    (f) => f.detector === "impossible_metric_bound",
  );
  assert.equal(
    irtFindings.length,
    0,
    `IRT P=500 I=20 facet labels must not flag impossible p-value, got ${JSON.stringify(irtFindings)}`,
  );

  const realBadP = "Independent t-test showed t(48) = 2.41, p = 1.45 between groups.";
  const realFindings = runLogicChecks(realBadP).filter(
    (f) => f.detector === "impossible_metric_bound",
  );
  assert.equal(realFindings.length, 1, "Genuine impossible p = 1.45 must still be flagged");
});

test("duplicate_numeric_row suppresses unlabeled/SD 0.5-step scatter plot axis tick grids while keeping named table duplicates", () => {
  const plotTicks = [
    "−1.0\t−1.5\t1.5\t−2",
    "SD −1.0\t−1.5\t1.5\t−2",
  ].join("\n");
  const tickFindings = runLogicChecks(plotTicks).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(
    tickFindings.length,
    0,
    `Coarse 0.5-step scatter plot axis ticks must not false-flag duplicate_numeric_row, got ${JSON.stringify(tickFindings)}`,
  );

  const namedDup = [
    "Cohort A\t−1.0\t−1.5\t1.5\t−2.0",
    "Cohort B\t−1.0\t−1.5\t1.5\t−2.0",
  ].join("\n");
  const namedFindings = runLogicChecks(namedDup).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(
    namedFindings.length,
    1,
    "Named rows sharing identical values must still be flagged",
  );
});

test("duplicate_numeric_row suppresses Mplus 999.000 fixed-parameter sentinels and verbatim Mplus/lavaan console listings while preserving real table duplicates", () => {
  const mplusFixed = [
    "Table 4. Model Estimates",
    "ETA1\t1.000\t0.000\t999.000\t999.000",
    "NUE1\t1.000\t0.000\t999.000\t999.000",
  ].join("\n");
  assert.equal(
    runLogicChecks(mplusFixed).filter((f) => f.detector === "duplicate_numeric_row").length,
    0,
    "Mplus 999.000 fixed-parameter sentinel rows must not false-flag duplicate_numeric_row",
  );

  const verbatimAndRealTable = [
    "7.3.2 Scenario 1: Mplus results",
    "MODEL RESULTS",
    "X2\t0.700\t0.025\t27.786\t0.000",
    "X3\t0.700\t0.025\t27.786\t0.000",
    "7.3.4 Scenario 1: lavaan results",
    "Estimator\tML",
    "Optimization method\tNLMINB",
    "x2\t1.000\t0.064\t15.610\t0.000\t0.700\t0.700",
    "x3\t1.000\t0.064\t15.610\t0.000\t0.700\t0.700",
    "Table 9. Empirical cohort results",
    "Hospital A\t42.18\t11.34\t0.812\t19.45",
    "Hospital B\t42.18\t11.34\t0.812\t19.45",
  ].join("\n");
  const hits = runLogicChecks(verbatimAndRealTable).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(hits.length, 1, "Expected 0 hits inside Mplus/lavaan console blocks and 1 hit on Table 9");
  assert.match(hits[0].excerpt, /Hospital A/);
  assert.match(hits[0].excerpt, /Hospital B/);
});

test("duplicate_numeric_row suppresses glued-prefix fractional tails (ICC0.10) and periodic decimal grid subheaders", () => {
  const kesselsHeaders = [
    "Table 4.2: Admissible solution rates",
    "ICC0.10\t0.25\t0.10\t0.25",
    "Table 4.4: Power",
    "ICC0.10\t0.25\t0.10\t0.25\t= within-level residual variance; ICC = intraclass correlation;",
    "Table 4.5: Standard error",
    "ICC\t0.10\t0.25\t0.50\t0.10\t0.25\t0.50",
    "Table 4.6: Relative bias",
    "ICC\t0.10\t0.25\t0.50\t0.10\t0.25\t0.50\tNote. ML = Multilevel model",
  ].join("\n");
  const fpHits = runLogicChecks(kesselsHeaders).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(
    fpHits.length,
    0,
    `Glued-prefix decimal grid headers must not false-flag duplicate_numeric_row, got ${JSON.stringify(fpHits)}`,
  );

  const realDup = [
    "Model A\t0.10\t0.25\t0.50\t0.72",
    "Model B\t0.10\t0.25\t0.50\t0.72",
  ].join("\n");
  assert.equal(
    runLogicChecks(realDup).filter((f) => f.detector === "duplicate_numeric_row").length,
    1,
    "Non-periodic duplicated empirical decimal rows must still be flagged",
  );
});

test("duplicate_numeric_row suppresses whitespace-jittered repeated headers, arithmetic parameter grids, and narrow 2dp converged RMSE rows", () => {
  const hongSimulation = [
    "Table 4: Bias for Item Discrimination Parameters",
    "𝜌∙𝜂\tN Item\t(%)\tTreatment 0.750\t1.125\t1.500\t1.875\t2.250",
    "Table 6: SD for Item Discrimination Parameters",
    "𝜌∙𝜂\tN\tItem\t(%)\tTreatment\t0.750\t1.125\t1.500\t1.875\t2.250",
    "A.1: Bias for Omission Difficulty Parameters",
    "𝜌∙𝜂\tN Item Omitted (%) 2.00\t2.50\t3.00\t3.50\t4\t4.25\t4.75\t5.25\t5.75\t6.25",
    "A.2: RMSE for Omission Difficulty Parameters",
    "𝜌∙𝜂\tN\tItem Omitted (%)\t2.00\t2.50\t3.00\t3.50\t4\t4.25\t4.75\t5.25\t5.75\t6.25",
    "A.9: Bias for Omission Time Discrimination",
    "𝜌∙𝜂\tN\tItem Omitted (%)\t1.000\t1.625\t2.250\t2.875\t3.500",
    "A.10: RMSE for Omission Time Discrimination",
    "𝜌∙𝜂\tN\tItem\tOmitted (%)\t1.000\t1.625\t2.250\t2.875\t3.500",
    "Ignored\t0.13\t0.12\t0.11\t0.11\t0.13",
    "SA+O\t0.13\t0.12\t0.11\t0.11\t0.13",
  ].join("\n");
  const fpHits = runLogicChecks(hongSimulation).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(
    fpHits.length,
    0,
    `Repeated grid headers and ultra-narrow 2dp RMSE collisions must not false-flag, got ${JSON.stringify(fpHits)}`,
  );

  // Genuine copy-pasted empirical 5-value row with normal dispersion must still be flagged
  const realDup5 = [
    "Ignored\t0.59\t0.43\t0.37\t0.30\t0.30",
    "SA+O\t0.59\t0.43\t0.37\t0.30\t0.30",
  ].join("\n");
  assert.equal(
    runLogicChecks(realDup5).filter((f) => f.detector === "duplicate_numeric_row").length,
    1,
    "True duplicated empirical 5-value rows must still be flagged",
  );
});

test("duplicate_numeric_row suppresses SAS PROC LOGISTIC 1-df concordance rows and DF=1 2dp near-zero regression collisions while keeping real DF=1 duplicates", () => {
  const sasLogisticAndZeros = [
    "Model 12\t74.4\t25.6\t0.74",
    "Model 12.a\t74.4\t25.6\t0.74",
    "Model 12\t69.3\t30.7\t0.69",
    "Model 12.a\t69.3\t30.7\t0.69",
    "Commitment to School (CS)\t1\t-0.01\t0.01\t-0.01",
    "Thinking Before Acting (TA)\t1\t-0.01\t0.01\t-0.01",
    "CS* African American\t1\t-0.01\t-0.14\t0.00",
    "TA* Hispanic\t1\t-0.01\t-0.14\t0.00",
    "Academic Discipline (AD)\t1\t0.03\t0.00\t0.05",
    "Managing Feeling (MF)\t1\t0.03\t0.00\t0.05",
  ].join("\n");
  assert.equal(
    runLogicChecks(sasLogisticAndZeros).filter((f) => f.detector === "duplicate_numeric_row")
      .length,
    0,
    "SAS concordance 1-df summaries and DF=1 2dp near-zero rows must not false-flag",
  );

  const realDf1Dup = [
    "Predictor A\t1\t1.33\t0.84\t0.12",
    "Predictor B\t1\t1.33\t0.84\t0.12",
  ].join("\n");
  assert.equal(
    runLogicChecks(realDf1Dup).filter((f) => f.detector === "duplicate_numeric_row").length,
    1,
    "Genuine duplicated DF=1 regression rows with non-trivial estimates must still be flagged",
  );
});
