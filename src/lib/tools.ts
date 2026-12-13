import type { Proof } from "./proof";
export const calculators = [
  {
    slug: "percentage-checker",
    label: "Percentages",
    title: "Percentage and sample size checker",
    summary:
      "Can a whole number of people produce the percentage in a paper? Enter the group size and the percentage exactly as printed.",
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
    summary:
      "Check whether a rounded mean can come from a given number of integer observations. GRIM stands for granularity-related inconsistency of means.",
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
    summary:
      "Recalculate a reported p-value from the test statistic and degrees of freedom. Compare a printed value or a threshold such as p < 0.001.",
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
    summary:
      "Can the reported mean F1 score fit the reported mean precision and recall? Use fractions from 0 to 1 and enter the number of decimal places printed for both inputs.",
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
    summary:
      "For a single binary confusion matrix, overall accuracy must lie between sensitivity and specificity. Use the same scale (either 0–1 or 0–100) for all three metrics.",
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
];
export const testDefaults: Record<string, Proof> = {
  t: { method: "t", inputs: [1.2, 28], operator: "=", reported: "0.004" },
  F: { method: "F", inputs: [11.36, 1, 58], operator: "<", reported: "0.001" },
  chi2: { method: "chi2", inputs: [3.84, 1], operator: "=", reported: "0.05" },
  r: { method: "r", inputs: [0.5, 10], operator: "=", reported: "0.098" },
  z: { method: "z", inputs: [1.96], operator: "=", reported: "0.05" },
};
export function initialProof(tool: (typeof calculators)[number]): Proof {
  const { method, inputs, reported, operator } = tool;
  return { method, inputs, reported, operator };
}
export const allowed = (tool: (typeof calculators)[number]) =>
  tool.method === "F" ? ["t", "F", "chi2", "r", "z"] : [tool.method];
