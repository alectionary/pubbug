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
      "Can a whole number of people produce the percentage in a paper? Enter the group size and the percentage exactly as printed.",
    seoDescription:
      "Free percentage and sample size checker for scientific papers. Verify whether a printed percentage can come from an integer count out of N observations.",
    formula:
      "Tests whether any integer count k (0 ≤ k ≤ N) rounds to the printed percentage 100·k/N at the reported decimal precision.",
    method: "frequency",
    inputs: [52],
    reported: "99.7",
    operator: "=",
    caseId: "PB-003",
    example:
      "With 52 people, 51 responses give 98.1% and 52 give 100.0%. There is no whole count between them. A reported 99.7% needs a different explanation.",
    limits:
      "Check exclusions, missing responses and survey weights. A weighted estimate or an average across groups may fall between the two whole-count percentages.",
  },
  {
    slug: "grim-test",
    label: "GRIM test",
    title: "GRIM test calculator",
    seoTitle: "GRIM Test Calculator · Check Integer Means & Sample Sizes",
    summary:
      "Check whether a rounded mean can come from a given number of integer observations. GRIM stands for granularity-related inconsistency of means.",
    seoDescription:
      "Free online GRIM test calculator (granularity-related inconsistency of means). Check whether a reported mean is mathematically possible for sample size N.",
    formula:
      "Checks whether any integer sum S produces S/N that rounds to the reported mean at the printed decimal places (Brown & Heathers GRIM test).",
    method: "grim",
    inputs: [12],
    reported: "3.43",
    operator: "=",
    caseId: "PB-003",
    example:
      "For 12 integer scores, a total of 41 gives a mean of 3.42 to two decimals. A total of 42 gives 3.50. No integer total produces 3.43 at that precision.",
    limits:
      "Use one integer observation per participant. Multi-item averages, weighted data and missing observations can change the possible means. A match only establishes arithmetic compatibility.",
  },
  {
    slug: "p-value-checker",
    label: "P-values",
    title: "P-value checker for t, F, χ², r and z tests",
    seoTitle: "P-Value Checker for t, F, χ², r & z Tests (Statcheck Online)",
    summary:
      "Recalculate a reported p-value from the test statistic and degrees of freedom. Compare a printed value or a threshold such as p < 0.001.",
    seoDescription:
      "Free online p-value checker for t, F, chi-square, r, and z test statistics. Recalculate printed p-values and detect reporting inconsistencies in papers.",
    formula:
      "Computes exact survival probabilities for Student's t, Snedecor's F, chi-square, Pearson's r (via t transform), and standard normal z across the rounding interval of the reported statistic.",
    method: "F",
    inputs: [11.36, 1, 58],
    reported: "0.001",
    operator: "<",
    caseId: "PB-002",
    example:
      "An F statistic of 11.36 with 1 and 58 degrees of freedom gives p ≈ 0.00134. That clears 0.05, but the printed claim of p < 0.001 needs another look.",
    limits:
      "The t, r and z tests use two tails. F and chi-square use the upper tail. Check rounding of the test statistic, adjusted p-values, one-sided tests and any correction to the degrees of freedom.",
  },
  {
    slug: "f1-score-checker",
    label: "F1 score",
    title: "F1 score upper bound calculator",
    seoTitle: "F1 Score Upper Bound Calculator · Precision & Recall Check",
    summary:
      "Can the reported mean F1 score fit the reported mean precision and recall? Use fractions from 0 to 1 and enter the number of decimal places printed for both inputs.",
    seoDescription:
      "Check whether a reported F1 score is mathematically consistent with reported precision and recall using the harmonic mean upper bound.",
    formula:
      "By concavity of the harmonic mean, mean F1 ≤ 2·P·R/(P + R) across rounding intervals of printed precision P and recall R.",
    method: "f1Bound",
    inputs: [0.41, 0.87, 2],
    reported: "0.65",
    operator: "=",
    caseId: "PB-008",
    example:
      "Precision of 0.41 and recall of 0.87 give an upper bound of about 0.563 for mean F1 after allowing for rounding. A reported 0.65 exceeds it.",
    limits:
      "F1 is the harmonic mean of precision and recall. Its concavity gives this upper bound only for matching classes, runs and weights. Scores below the bound may still be wrong.",
  },
  {
    slug: "accuracy-checker",
    label: "Accuracy",
    title: "Binary accuracy range calculator",
    seoTitle: "Accuracy, Sensitivity & Specificity Bound Calculator",
    summary:
      "For a single binary confusion matrix, overall accuracy must lie between sensitivity and specificity. Use the same scale (either 0 to 1 or 0 to 100) for all three metrics.",
    seoDescription:
      "Verify whether a paper's reported classification accuracy lies mathematically between its printed sensitivity and specificity on the same cohort.",
    formula:
      "Because accuracy is a convex combination of sensitivity and specificity weighted by prevalence, min(Sens, Spec) ≤ Accuracy ≤ max(Sens, Spec) after accounting for decimal rounding.",
    method: "accuracyRange",
    inputs: [97.89, 98, 2],
    reported: "99.70",
    operator: "=",
    caseId: "PB-010",
    example:
      "With sensitivity 97.89% and specificity 98.00%, accuracy on the same dataset and threshold must fall between 97.885% and 98.005%. A reported 99.70% exceeds the bound.",
    limits:
      "Accuracy lies between sensitivity and specificity only on one dataset at a single decision threshold. Separate resamples, multi-class macro averages or different thresholds can break the bound.",
  },
  {
    slug: "ci-checker",
    label: "Confidence intervals",
    title: "Confidence interval bound checker",
    seoTitle: "Confidence Interval Containment & Odds Ratio Checker",
    summary:
      "Does a reported odds ratio, hazard ratio or mean sit inside its own confidence interval? Enter the printed lower and upper bounds and the point estimate.",
    seoDescription:
      "Check whether a published odds ratio, hazard ratio, relative risk, or mean falls inside its reported 95% confidence interval.",
    formula:
      "Verifies that the printed point estimate lies within [lower bound, upper bound] and flags impossible inversions or out-of-range estimates.",
    method: "ciBound",
    inputs: [0.88, 1.53],
    reported: "2.24",
    operator: "=",
    caseId: "PB-012",
    example:
      "An odds ratio of 2.24 cannot fall inside a 95% confidence interval of 0.88 to 1.53. Either the point estimate or the interval came from a different row or calculation.",
    limits:
      "Passing this check only verifies containment. Always check symmetry on the appropriate scale (log scale for ratios) and the implied p-value.",
  },
  {
    slug: "table-2x2-checker",
    label: "2×2 Fisher & OR",
    title: "2×2 Fisher exact test and odds ratio checker",
    seoTitle: "2×2 Fisher Exact Test & Odds Ratio Checker for Papers",
    summary:
      "Recompute a two-sided Fisher exact p-value or unadjusted odds ratio directly from printed event counts in two groups.",
    seoDescription:
      "Free 2×2 Fisher exact test and unadjusted odds ratio calculator. Verify printed p-values and odds ratios directly from published clinical trial counts.",
    formula:
      "Sums hypergeometric probabilities at least as extreme as the observed 2×2 table for two-sided Fisher's exact p, and computes OR = (a·d)/(b·c) from raw group event counts.",
    method: "fisher2x2",
    inputs: [86, 128, 45, 62],
    reported: "0.001",
    operator: "=",
    caseId: "PB-015",
    example:
      "Comparing 86/128 improved versus 45/62 improved gives a two-sided Fisher exact p-value of 0.506, far above a printed P = 0.001.",
    limits:
      "Checks unadjusted 2×2 counts. Adjusted regression models, stratified tests or time-to-event models can legitimately differ from raw count tables.",
  },
  {
    slug: "predictive-value-checker",
    label: "PPV & NPV",
    title: "Bayes PPV and NPV checker",
    seoTitle: "Bayes PPV & NPV Calculator · Sensitivity, Specificity & Prevalence",
    summary:
      "Check whether a diagnostic paper's positive or negative predictive value matches its printed sensitivity, specificity, and cohort prevalence. Use either 0 to 1 or 0 to 100 throughout.",
    seoDescription:
      "Verify published PPV and NPV against sensitivity, specificity, and cohort prevalence using Bayes' theorem. Browser-local diagnostic consistency checker.",
    formula:
      "Applies Bayes' rule: PPV = (Sens·Prev) / [Sens·Prev + (1 − Spec)·(1 − Prev)] and NPV = (Spec·(1 − Prev)) / [Spec·(1 − Prev) + (1 − Sens)·Prev].",
    method: "npv",
    inputs: [100, 97.7, 83.8],
    reported: "51.2",
    operator: "=",
    caseId: "PB-018",
    example:
      "With 100.0% sensitivity and 97.7% specificity, there are zero false negatives, so NPV is identically 100.0%, contradicting a printed 51.2%.",
    limits:
      "Bayes' rule applies when sensitivity, specificity, prevalence, and predictive values come from the same cohort at the same threshold. Check rounding of inputs.",
  },
];
export const testDefaults: Partial<Record<ProofMethod, Proof>> = {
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
    : tool.method === "fisher2x2"
      ? ["fisher2x2", "oddsRatio2x2"]
      : tool.method === "npv"
        ? ["npv", "ppv"]
        : [tool.method];
