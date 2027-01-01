import type { Proof, ProofMethod, ProofOperator } from "./proof";

export type CalculatorTool = {
  slug: string;
  label: string;
  title: string;
  seoTitle: string;
  summary: string;
  seoDescription: string;
  formula: string;
  method: ProofMethod;
  inputs: number[];
  reported: string;
  operator: ProofOperator;
  caseId: string;
  example: string;
  limits: string;
};

export const calculators: readonly CalculatorTool[] = [
  {
    slug: "percentage-checker",
    label: "Percentages",
    title: "Percentage and sample size checker",
    seoTitle: "Percentage & Sample Size Consistency Checker (Free Online)",
    summary:
      "Test whether a whole-number count can produce a reported percentage. Enter the group size and printed percentage.",
    seoDescription:
      "Free percentage checker for papers. Test whether a printed percentage can come from a whole-number count out of N.",
    formula:
      "Tests whether any integer k (0 ≤ k ≤ N) gives 100·k/N rounded to the printed decimal places.",
    method: "frequency",
    inputs: [52],
    reported: "99.7",
    operator: "=",
    caseId: "PB-003",
    example:
      "Out of 52 people, 51 give 98.1% and 52 give 100.0%. No integer count lands between them, so 99.7% needs another explanation.",
    limits:
      "Check exclusions, missing responses, and weights. Weighted figures or group averages can sit between integer percentages.",
  },
  {
    slug: "grim-test",
    label: "GRIM test",
    title: "GRIM test calculator",
    seoTitle: "GRIM Test Calculator · Check Integer Means & Sample Sizes",
    summary:
      "Test whether a rounded mean can come from N integer scores (GRIM: granularity-related inconsistency of means).",
    seoDescription:
      "Free GRIM test calculator. Check whether a reported mean can come from N whole-number scores.",
    formula:
      "Tests whether any integer sum S gives S/N rounded to the printed mean (Brown & Heathers GRIM test).",
    method: "grim",
    inputs: [12],
    reported: "3.43",
    operator: "=",
    caseId: "PB-003",
    example:
      "For 12 integer scores, a sum of 41 gives 3.42 and 42 gives 3.50 to two decimals. No integer sum rounds to 3.43.",
    limits:
      "Assumes one integer score per person. Multi-item scales, weights, and missing values allow finer means. Passing confirms possibility only.",
  },
  {
    slug: "p-value-checker",
    label: "P-values",
    title: "P-value checker for t, F, χ², r and z tests",
    seoTitle: "P-Value Checker for t, F, χ², r & z Tests (Statcheck Online)",
    summary:
      "Recalculate a p-value from a test statistic and degrees of freedom, and compare against a printed value or bound like p < 0.001.",
    seoDescription:
      "Free p-value checker for t, F, chi-square, r, and z tests. Recalculate printed p-values and catch mismatches in papers.",
    formula:
      "Computes exact tail probabilities for t, F, chi-square, Pearson's r, and z across the statistic's rounding interval.",
    method: "F",
    inputs: [11.36, 1, 58],
    reported: "0.001",
    operator: "<",
    caseId: "PB-002",
    example:
      "F(1, 58) = 11.36 gives p ≈ 0.00134. That stays below 0.05, but conflicts with a printed p < 0.001.",
    limits:
      "Uses two tails for t, r, and z, and the upper tail for F and chi-square. Check rounding, multiple-testing adjustments, one-sided tests, and df corrections.",
  },
  {
    slug: "f1-score-checker",
    label: "F1 score",
    title: "F1 score upper bound calculator",
    seoTitle: "F1 Score Upper Bound Calculator · Precision & Recall Check",
    summary:
      "Test whether a reported mean F1 fits reported mean precision and recall. Enter values from 0 to 1 and their printed decimal places.",
    seoDescription:
      "Check whether a reported F1 score fits reported precision and recall using the harmonic mean bound.",
    formula:
      "Mean F1 cannot exceed 2·P·R/(P + R) by harmonic mean concavity, allowing for rounding in P and R.",
    method: "f1Bound",
    inputs: [0.41, 0.87, 2],
    reported: "0.65",
    operator: "=",
    caseId: "PB-008",
    example:
      "Precision 0.41 and recall 0.87 cap mean F1 at about 0.563 after rounding, below a reported 0.65.",
    limits:
      "Holds only across the same classes, runs, and weights. Scores under the bound can still be wrong.",
  },
  {
    slug: "accuracy-checker",
    label: "Accuracy",
    title: "Binary accuracy range calculator",
    seoTitle: "Accuracy, Sensitivity & Specificity Bound Calculator",
    summary:
      "For one binary test table, accuracy must fall between sensitivity and specificity. Use one scale (0 to 1 or 0 to 100) for all three.",
    seoDescription:
      "Check whether a paper's reported accuracy falls between its sensitivity and specificity on the same sample.",
    formula:
      "Accuracy is a prevalence-weighted average of sensitivity and specificity, so it must lie between them after rounding.",
    method: "accuracyRange",
    inputs: [97.89, 98, 2],
    reported: "99.70",
    operator: "=",
    caseId: "PB-010",
    example:
      "With sensitivity 97.89% and specificity 98.00%, accuracy on the same dataset and threshold must fall between 97.885% and 98.005%. A reported 99.70% exceeds the bound.",
    limits:
      "This holds only on one dataset at one threshold. Separate resamples, multi-class averages, or different thresholds can break it.",
  },
  {
    slug: "ci-checker",
    label: "Confidence intervals",
    title: "Confidence interval bound checker",
    seoTitle: "Confidence Interval Containment & Odds Ratio Checker",
    summary:
      "Check that an odds ratio, hazard ratio, or mean falls inside its confidence interval. Enter the lower bound, upper bound, and estimate.",
    seoDescription:
      "Check whether a published odds ratio, hazard ratio, relative risk, or mean falls inside its reported 95% confidence interval.",
    formula:
      "Verifies that the estimate lies inside [lower, upper] and flags flipped bounds or out-of-range estimates.",
    method: "ciBound",
    inputs: [0.88, 1.53],
    reported: "2.24",
    operator: "=",
    caseId: "PB-012",
    example:
      "An odds ratio of 2.24 lies outside a 95% CI of 0.88 to 1.53, pointing to a mismatch between the estimate and interval.",
    limits:
      "Passing confirms containment only. Check symmetry (log scale for ratios) and the implied p-value as well.",
  },
  {
    slug: "table-2x2-checker",
    label: "2×2 Fisher & OR",
    title: "2×2 Fisher exact test and odds ratio checker",
    seoTitle: "2×2 Fisher Exact Test & Odds Ratio Checker for Papers",
    summary:
      "Recalculate a two-sided Fisher exact p-value or unadjusted odds ratio from event counts in two groups.",
    seoDescription:
      "Free 2×2 Fisher exact test and odds ratio calculator. Check printed p-values and odds ratios from raw trial counts.",
    formula:
      "Sums hypergeometric probabilities as extreme or more for two-sided Fisher's exact p, and computes OR = (a·d)/(b·c) from raw counts.",
    method: "fisher2x2",
    inputs: [86, 128, 45, 62],
    reported: "0.001",
    operator: "=",
    caseId: "PB-015",
    example:
      "Comparing 86/128 improved versus 45/62 improved gives a two-sided Fisher exact p-value of 0.506, far above a printed P = 0.001.",
    limits:
      "Checks unadjusted 2×2 counts only. Adjusted regressions, stratified tests, or survival models can differ from raw tables.",
  },
  {
    slug: "predictive-value-checker",
    label: "PPV & NPV",
    title: "Bayes PPV and NPV checker",
    seoTitle: "Bayes PPV & NPV Calculator · Sensitivity, Specificity & Prevalence",
    summary:
      "Check whether PPV or NPV matches sensitivity, specificity, and prevalence. Use one scale (0 to 1 or 0 to 100) for all inputs.",
    seoDescription:
      "Check published PPV and NPV against sensitivity, specificity, and prevalence with Bayes' rule. Runs in your browser.",
    formula:
      "Applies Bayes' rule: PPV = (Sens·Prev) / [Sens·Prev + (1 − Spec)·(1 − Prev)] and NPV = (Spec·(1 − Prev)) / [Spec·(1 − Prev) + (1 − Sens)·Prev].",
    method: "npv",
    inputs: [100, 97.7, 83.8],
    reported: "51.2",
    operator: "=",
    caseId: "PB-018",
    example:
      "With 100.0% sensitivity and 97.7% specificity, false negatives are zero, forcing NPV to 100.0% rather than 51.2%.",
    limits:
      "Bayes' rule holds only when all values come from the same sample and threshold. Check rounding of inputs.",
  },
];
export const testDefaults: Partial<Record<ProofMethod, Proof>> = {
  frequency: { method: "frequency", inputs: [52], operator: "=", reported: "99.7" },
  percent: { method: "percent", inputs: [3, 8], operator: "=", reported: "75.0" },
  t: { method: "t", inputs: [1.2, 28], operator: "=", reported: "0.004" },
  F: { method: "F", inputs: [11.36, 1, 58], operator: "<", reported: "0.001" },
  chi2: { method: "chi2", inputs: [3.84, 1], operator: "=", reported: "0.05" },
  r: { method: "r", inputs: [0.5, 10], operator: "=", reported: "0.098" },
  z: { method: "z", inputs: [1.96], operator: "=", reported: "0.05" },
  fisher2x2: {
    method: "fisher2x2",
    inputs: [86, 128, 45, 62],
    operator: "=",
    reported: "0.001",
  },
  oddsRatio2x2: {
    method: "oddsRatio2x2",
    inputs: [2444, 1127, 4946, 1971],
    operator: "=",
    reported: "1.43",
  },
  npv: {
    method: "npv",
    inputs: [100, 97.7, 83.8],
    operator: "=",
    reported: "51.2",
  },
  ppv: {
    method: "ppv",
    inputs: [84, 45, 32.2],
    operator: "=",
    reported: "81.1",
  },
};
export function initialProof(tool: (typeof calculators)[number]): Proof {
  const { method, inputs, reported, operator } = tool;
  return { method, inputs, reported, operator };
}
export const allowed = (tool: CalculatorTool): ProofMethod[] =>
  tool.method === "F"
    ? ["t", "F", "chi2", "r", "z"]
    : tool.method === "frequency"
      ? ["frequency", "percent"]
      : tool.method === "fisher2x2"
        ? ["fisher2x2", "oddsRatio2x2"]
        : tool.method === "npv"
          ? ["npv", "ppv"]
          : [tool.method];
