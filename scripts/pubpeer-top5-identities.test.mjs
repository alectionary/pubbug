import test from "node:test";
import assert from "node:assert/strict";
import { require as tsReq } from "./load-engine.mjs";

const { scanSemAdvanced } = tsReq("../src/lib/forensics/sem-advanced.ts");
const { scanSemFitIndices } = tsReq("../src/lib/forensics/sem-fit.ts");
const { scanRegressionTables } = tsReq("../src/lib/forensics/stat-table.ts");
const { auditSemCodeFile } = tsReq("../src/lib/forensics/sem-code-audit.ts");

test("Check 1: PLS-SEM blindfolding Q² = 1 − SSE/SSO catches PMC11015661 contradictions while passing exact rows", () => {
  const badTable = [
    "Table 6. Construct cross validated redundancy",
    "SSO\tSSE\tQ² (= 1-SSE/SSO)",
    "AGE\t196\t196",
    "EW\t1176\t957.245\t0.295",
    "WE\t1568\t1142.182\t0.298",
    "SP\t854\t347.745\t0.305",
  ].join("\n");

  const hits = scanSemAdvanced(badTable).filter((f) => f.detector === "sem_pls_q2");
  assert.equal(hits.length, 3);
  assert.ok(hits.some((f) => f.label.includes("EW") && f.computed.includes("0.186")));
  assert.ok(hits.some((f) => f.label.includes("SP") && f.computed.includes("0.593")));

  const goodTable = [
    "Construct\tSSO\tSSE\tQ² (= 1-SSE/SSO)",
    "EW\t1176\t957.245\t0.186",
    "WE\t1568\t1142.182\t0.272",
    "SP\t854\t347.745\t0.593",
  ].join("\n");

  assert.equal(
    scanSemAdvanced(goodTable).filter((f) => f.detector === "sem_pls_q2").length,
    0,
  );
});

test("Check 2: Nested CFA factor-merge Δdf and Δχ²/Δdf/p catch contradictions while skipping scaled, ACE/covariate, and prose-merge false positives", () => {
  const badProse =
    "The five-factor model (χ² = 2,984.63, df = 1,293, CFI = .90) fit better than the one-factor model (χ² = 7,974.99, df = 1,325, CFI = .34).";
  const proseHits = scanSemFitIndices(badProse).filter((f) => f.detector === "sem_nested_ladder");
  assert.equal(proseHits.length, 1);
  assert.ok(proseHits[0].computed.includes("10"));

  const cleanProseCombine =
    "The five-factor model (χ² = 552.20, df = 395) outperformed alternatives combining X and Y into one factor model (χ² = 821.03, df = 399) and collapsing three factors into one factor model (χ² = 1,106.20, df = 402).";
  assert.equal(
    scanSemFitIndices(cleanProseCombine).filter((f) => f.detector === "sem_nested_ladder").length,
    0,
  );

  const cleanTwinAceTable = [
    "Model\tχ²\tdf\tCFI",
    "2. Six factors (Two A C and E)\t510.2\t402\t0.95",
    "1. Three factors (One A C and E)\t590.4\t417\t0.91",
    "6. Five factors with gender associations for overall A and overall E\t620.1\t517\t0.90",
  ].join("\n");
  assert.equal(
    scanSemFitIndices(cleanTwinAceTable).filter((f) => f.detector === "sem_nested_ladder").length,
    0,
  );

  const cleanScaledSbTable = [
    "Model\tχ²\tdf\tScaling\tΔχ²\tΔdf\tAIC",
    "Initial\t350.161\t181\t1.456\t—\t—\t52830.056",
    "Refined\t295.571\t178\t1.463\t74.389\t3\t52758.669",
  ].join("\n");
  assert.equal(
    scanSemFitIndices(cleanScaledSbTable).filter((f) => f.detector === "sem_nested_ladder").length,
    0,
  );

  const badDeltaTable = [
    "Model\tχ²\tdf\tΔχ²\tΔdf\tCFI",
    "Five-factor model\t410.0\t265\t—\t—\t0.95",
    "Four-factor model\t419.0\t269\t9.00*\t4\t0.94",
    "One-factor model\t980.0\t275\t420.00***\t10\t0.70",
  ].join("\n");
  const deltaHits = scanSemFitIndices(badDeltaTable).filter((f) => f.detector === "sem_nested_ladder");
  assert.ok(deltaHits.some((f) => f.label.includes("non-significant")));
  assert.ok(deltaHits.some((f) => f.label.includes("contradicts ML χ² subtraction")));
});

test("Check 3: Logistic regression OR = exp(β) and Wald = (β/SE)² ↔ p catch contradictions while passing coherent and unit-scaled tables", () => {
  const badLogistic = [
    "Predictor\tB\tSE\tWald\tdf\tp\tExp(B)",
    "Age\t0.693\t0.200\t12.006\t1\t0.001\t2.000",
    "Exposure\t1.099\t0.250\t1.500\t1\t0.002\t5.400",
    "Sex\t-0.405\t0.150\t7.290\t1\t0.007\t0.667",
  ].join("\n");
  const hits = scanRegressionTables(badLogistic).findings.filter((f) => f.detector === "logistic_table");
  assert.ok(hits.some((f) => f.label.includes("Exp(B)/OR contradicts exp(β)") && f.label.includes("Exposure")));
  assert.ok(hits.some((f) => f.label.includes("Wald χ² contradicts (β / SE)²") && f.label.includes("Exposure")));
  assert.ok(hits.some((f) => f.label.includes("Wald χ² contradicts reported p-value") && f.label.includes("Exposure")));

  const cleanLogistic = [
    "Predictor\tB\tSE\tWald\tdf\tp\tExp(B)",
    "Age\t0.693\t0.200\t12.006\t1\t0.001\t2.000",
    "Exposure\t1.099\t0.250\t19.325\t1\t0.001\t3.001",
    "Sex\t-0.405\t0.150\t7.290\t1\t0.007\t0.667",
  ].join("\n");
  assert.equal(
    scanRegressionTables(cleanLogistic).findings.filter((f) => f.detector === "logistic_table").length,
    0,
  );

  const linearZCol = [
    "Predictor\tB\tSE\tWald\tp",
    "Age\t0.693\t0.200\t3.465\t0.001",
    "Exposure\t1.099\t0.250\t4.396\t0.001",
    "Sex\t-0.405\t0.150\t2.700\t0.007",
  ].join("\n");
  assert.equal(
    scanRegressionTables(linearZCol).findings.filter((f) => f.detector === "logistic_table").length,
    0,
  );
});

test("Check 4: One-sample t-test μ₀-free consistency and nested model log-likelihood monotonicity", () => {
  const badOneSample = [
    "TABLE 2: One sample t-test of questionnaire.",
    "Item\tMean (1-5)\tStandard\tT\tDegree of\tSig",
    "deviation\tfreedom\tstatus",
    "1\tIncome reduced\t4.2126\t0.42125\t35.673\t4999\t0.000",
    "2\tJobs reduced\t4.145\t0.51515\t27.725\t4999\t0.000",
    "3\tCapital mobility\t4.0141\t0.57171\t23.634\t4999\t0.000",
    "4\tEmployment\t4.2518\t0.48227\t19.649\t4999\t0.000",
  ].join("\n");
  const tHits = scanRegressionTables(badOneSample).findings.filter((f) => f.detector === "one_sample_t_table");
  assert.equal(tHits.length, 1);

  const cleanOneSample = [
    "TABLE 2: One sample t-test of questionnaire.",
    "Item\tMean\tSD\tT\tdf\tSig",
    "1\tItem A\t4.20\t0.50\t24.00\t99\t0.000",
    "2\tItem B\t3.80\t0.60\t13.33\t99\t0.000",
    "3\tItem C\t3.50\t0.50\t10.00\t99\t0.000",
  ].join("\n");
  assert.equal(
    scanRegressionTables(cleanOneSample).findings.filter((f) => f.detector === "one_sample_t_table").length,
    0,
  );

  const badNestedLl = [
    "Variable\tModel 1\tModel 2",
    "X1\t0.42\t0.38",
    "X2\t0.19\t0.21",
    "X3\t\t0.55",
    "X4\t\t0.31",
    "Log-likelihood\t-412.5\t-435.8",
    "Observations\t293\t293",
  ].join("\n");
  const llHits = scanRegressionTables(badNestedLl).findings.filter(
    (f) => f.detector === "nested_ll_monotonicity",
  );
  assert.equal(llHits.length, 1);

  const diffNTable = [
    "Variable\tModel 1\tModel 2",
    "X1\t0.42\t0.38",
    "X2\t0.19\t0.21",
    "X3\t\t0.55",
    "Log-likelihood\t-412.5\t-435.8",
    "Observations\t293\t310",
  ].join("\n");
  assert.equal(
    scanRegressionTables(diffNTable).findings.filter((f) => f.detector === "nested_ll_monotonicity")
      .length,
    0,
  );
});

test("Check 5: lavaan total := ind + ind self-addition bug and generic Min/Max/Mean bounds", () => {
  const badLavaan = {
    name: "mediation.R",
    content: [
      "library(lavaan)",
      "model <- '",
      "  M ~ a*X",
      "  Y ~ b*M + c*X",
      "  ind := a*b",
      "  total := ind + ind",
      "'",
      "fit <- sem(model, data = df)",
    ].join("\n"),
  };
  const codeHits = auditSemCodeFile(badLavaan).filter((f) => f.rule === "lavaan_total_self_add");
  assert.equal(codeHits.length, 1);

  const cleanLavaan = {
    name: "mediation_clean.R",
    content: [
      "library(lavaan)",
      "model <- '",
      "  M ~ a*X",
      "  Y ~ b*M + c*X",
      "  ind := a*b",
      "  total := c + ind",
      "'",
      "fit <- sem(model, data = df)",
    ].join("\n"),
  };
  assert.equal(
    auditSemCodeFile(cleanLavaan).filter((f) => f.rule === "lavaan_total_self_add").length,
    0,
  );

  const badMinMaxNoSd = [
    "Item\tMean\tMin\tMax",
    "S1\t3.10\t1.00\t5.00",
    "S3\t5.56\t1.00\t5.00",
  ].join("\n");
  const mmHits = scanSemAdvanced(badMinMaxNoSd).filter((f) => f.detector === "sem_normality_bounds");
  assert.equal(mmHits.length, 1);

  const cleanIqrTable = [
    "Variable\tMean\tMin\tMax\tIQR",
    "Age\t55.0\t40.0\t50.0\t10.0",
  ].join("\n");
  assert.equal(
    scanSemAdvanced(cleanIqrTable).filter((f) => f.detector === "sem_normality_bounds").length,
    0,
  );
});
